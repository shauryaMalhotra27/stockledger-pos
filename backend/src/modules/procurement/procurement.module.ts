import { Body, Controller, Get, Headers, Module, NotFoundException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.module';
import { JwtAuthGuard, type PosUser, Roles, RolesGuard } from '../auth/auth.module';

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class ProcurementAndReportsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('health')
  health() {
    return { status: 'ok', service: 'stockledger-api', timestamp: new Date().toISOString() };
  }

  @Get('suppliers')
  listSuppliers(@Req() req: { user: PosUser }) {
    return this.prisma.supplier.findMany({ where: { organizationId: req.user.organizationId } });
  }

  @Get('customers')
  listCustomers(@Req() req: { user: PosUser }) {
    return this.prisma.customer.findMany({ where: { organizationId: req.user.organizationId }, orderBy: { name: 'asc' } });
  }

  @Roles('OWNER', 'MANAGER', 'CASHIER')
  @Post('customers')
  createCustomer(@Req() req: { user: PosUser }, @Body() b: any) {
    return this.prisma.customer.create({
      data: {
        organizationId: req.user.organizationId,
        name: b.name,
        phone: b.phone,
        email: b.email || null,
        creditLimitCents: Number(b.creditLimitCents || 0),
      },
    });
  }

  @Get('purchase-orders')
  listPOs(@Req() req: { user: PosUser }) {
    return this.prisma.purchaseOrder.findMany({
      where: { organizationId: req.user.organizationId },
      include: { supplier: true, branch: true, items: { include: { product: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles('OWNER', 'MANAGER', 'INVENTORY_CLERK')
  @Post('purchase-orders')
  async createPO(
    @Req() req: { user: PosUser },
    @Headers('x-branch-id') headerBranch: string | undefined,
    @Body() b: { branchId?: string; supplierId: string; items: Array<{ productId: string; orderedQty: number; unitCostCents: number }> },
  ) {
    const branchId = headerBranch || b.branchId || req.user.branchIds[0];
    const subtotalCents = b.items.reduce((s, i) => s + Number(i.orderedQty) * Number(i.unitCostCents), 0);
    const taxCents = Math.round(subtotalCents * 0.05);
    return this.prisma.purchaseOrder.create({
      data: {
        organizationId: req.user.organizationId,
        branchId,
        supplierId: b.supplierId,
        poNumber: `PO-2026-${Math.floor(1000 + Math.random() * 8999)}`,
        status: 'ORDERED',
        subtotalCents,
        taxCents,
        totalCents: subtotalCents + taxCents,
        items: { create: b.items.map((i) => ({ productId: i.productId, orderedQty: Number(i.orderedQty), unitCostCents: Number(i.unitCostCents) })) },
      },
      include: { supplier: true, items: { include: { product: true } } },
    });
  }

  @Roles('OWNER', 'MANAGER', 'INVENTORY_CLERK')
  @Post('purchase-orders/:id/receive')
  async receivePO(
    @Req() req: { user: PosUser },
    @Param('id') id: string,
    @Body() b: { items: Array<{ purchaseOrderItemId: string; receivedNowQty: number }> },
  ) {
    return this.prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { items: true } });
      if (!po) throw new NotFoundException('PO not found');

      for (const rec of b.items) {
        const line = po.items.find((i) => i.id === rec.purchaseOrderItemId);
        if (!line) continue;
        const delta = Math.min(Number(rec.receivedNowQty), line.orderedQty - line.receivedQty);
        if (delta <= 0) continue;

        await tx.purchaseOrderItem.update({
          where: { id: line.id },
          data: { receivedQty: { increment: delta } },
        });
        const st = await tx.branchStock.upsert({
          where: { branchId_productId: { branchId: po.branchId, productId: line.productId } },
          update: { quantityOnHand: { increment: delta } },
          create: { branchId: po.branchId, productId: line.productId, quantityOnHand: delta },
        });
        await tx.stockMovement.create({
          data: {
            branchId: po.branchId,
            productId: line.productId,
            type: 'PURCHASE_RECEIPT',
            qtyDelta: delta,
            balanceAfter: st.quantityOnHand,
            unitCostCents: line.unitCostCents,
            referenceType: 'PURCHASE_ORDER',
            referenceId: po.id,
            createdById: req.user.sub,
          },
        });
        if (st.quantityOnHand > st.reorderPoint) {
          await tx.lowStockAlert.updateMany({
            where: { branchId: po.branchId, productId: line.productId, status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
            data: { status: 'RESOLVED', resolvedAt: new Date() },
          });
        }
      }

      const reloaded = await tx.purchaseOrderItem.findMany({ where: { purchaseOrderId: po.id } });
      const allDone = reloaded.every((i) => i.receivedQty >= i.orderedQty);
      const anyRec = reloaded.some((i) => i.receivedQty > 0);
      return tx.purchaseOrder.update({
        where: { id: po.id },
        data: { status: allDone ? 'RECEIVED' : anyRec ? 'PARTIALLY_RECEIVED' : po.status },
        include: { items: { include: { product: true } }, supplier: true },
      });
    });
  }

  @Get('reports/summary')
  async reportSummary(@Req() req: { user: PosUser }, @Headers('x-branch-id') headerBranch?: string) {
    const branchId = headerBranch || req.user.branchIds[0];
    const [sales, alerts, stocks] = await Promise.all([
      this.prisma.sale.findMany({
        where: { organizationId: req.user.organizationId, branchId, status: 'COMPLETED' },
        include: { items: true },
      }),
      this.prisma.lowStockAlert.count({ where: { branchId, status: 'OPEN' } }),
      this.prisma.branchStock.findMany({ where: { branchId }, include: { product: true } }),
    ]);

    const grossSalesCents = sales.reduce((s, x) => s + x.totalCents, 0);
    const cogsCents = sales.reduce(
      (s, sale) => s + sale.items.reduce((isum, i) => isum + i.costPriceSnapshotCents * i.quantity, 0),
      0,
    );
    const inventoryCostValuationCents = stocks.reduce((s, st) => s + st.quantityOnHand * st.product.costPriceCents, 0);

    return {
      grossSalesCents,
      cogsCents,
      grossMarginPct: grossSalesCents > 0 ? Number((((grossSalesCents - cogsCents) / grossSalesCents) * 100).toFixed(1)) : 0,
      invoicesCount: sales.length,
      openLowStockAlerts: alerts,
      inventoryCostValuationCents,
    };
  }
}

@Module({ controllers: [ProcurementAndReportsController] })
export class ProcurementAndReportsModule {}
