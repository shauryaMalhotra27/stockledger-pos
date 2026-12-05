import { Body, Controller, Get, Headers, Module, NotFoundException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.module';
import { JwtAuthGuard, type PosUser, Roles, RolesGuard } from '../auth/auth.module';

@Controller('inventory')
@UseGuards(JwtAuthGuard, RolesGuard)
export class InventoryController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('stock')
  listStock(@Req() req: { user: PosUser }, @Headers('x-branch-id') headerBranch?: string) {
    const branchId = headerBranch || req.user.branchIds[0];
    return this.prisma.branchStock.findMany({
      where: { branchId, product: { organizationId: req.user.organizationId } },
      include: { product: { include: { category: true } }, branch: true },
      orderBy: { quantityOnHand: 'asc' },
    });
  }

  @Get('movements')
  listMovements(@Req() req: { user: PosUser }, @Headers('x-branch-id') headerBranch?: string) {
    const branchId = headerBranch || req.user.branchIds[0];
    return this.prisma.stockMovement.findMany({
      where: { branchId, product: { organizationId: req.user.organizationId } },
      include: { product: { select: { name: true, sku: true } }, createdBy: { select: { fullName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 60,
    });
  }

  @Roles('OWNER', 'MANAGER', 'INVENTORY_CLERK')
  @Post('movements')
  async recordMovement(
    @Req() req: { user: PosUser },
    @Headers('x-branch-id') headerBranch: string | undefined,
    @Body() b: { productId: string; type: 'STOCK_IN' | 'STOCK_OUT' | 'ADJUSTMENT'; qtyDelta: number; reason: string; branchId?: string },
  ) {
    const branchId = headerBranch || b.branchId || req.user.branchIds[0];
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.branchStock.findUnique({ where: { branchId_productId: { branchId, productId: b.productId } } });
      if (!existing) throw new NotFoundException('Branch stock entry not found');
      const nextQty = existing.quantityOnHand + Number(b.qtyDelta);
      const updated = await tx.branchStock.update({
        where: { id: existing.id },
        data: { quantityOnHand: nextQty },
      });
      const mv = await tx.stockMovement.create({
        data: {
          branchId,
          productId: b.productId,
          type: b.type,
          qtyDelta: Number(b.qtyDelta),
          balanceAfter: nextQty,
          reason: b.reason,
          createdById: req.user.sub,
        },
      });
      if (nextQty > existing.reorderPoint) {
        await tx.lowStockAlert.updateMany({
          where: { branchId, productId: b.productId, status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
          data: { status: 'RESOLVED', resolvedAt: new Date() },
        });
      }
      return { movement: mv, stock: updated };
    });
  }

  @Get('alerts')
  listAlerts(@Req() req: { user: PosUser }, @Headers('x-branch-id') headerBranch?: string) {
    const branchId = headerBranch || req.user.branchIds[0];
    return this.prisma.lowStockAlert.findMany({
      where: { branchId, status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
      include: { product: true, branch: true },
      orderBy: { triggeredAt: 'desc' },
    });
  }

  @Get('transfers')
  listTransfers(@Req() req: { user: PosUser }) {
    return this.prisma.stockTransfer.findMany({
      where: { organizationId: req.user.organizationId },
      include: { fromBranch: true, toBranch: true, items: { include: { product: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Roles('OWNER', 'MANAGER', 'INVENTORY_CLERK')
  @Post('transfers')
  async initiateTransfer(
    @Req() req: { user: PosUser },
    @Body() b: { fromBranchId: string; toBranchId: string; items: Array<{ productId: string; quantity: number }> },
  ) {
    return this.prisma.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.create({
        data: {
          organizationId: req.user.organizationId,
          fromBranchId: b.fromBranchId,
          toBranchId: b.toBranchId,
          transferNumber: `TRF-2026-${Math.floor(1000 + Math.random() * 8999)}`,
          status: 'IN_TRANSIT',
          items: { create: b.items },
        },
        include: { items: true },
      });
      for (const line of b.items) {
        const st = await tx.branchStock.update({
          where: { branchId_productId: { branchId: b.fromBranchId, productId: line.productId } },
          data: { quantityOnHand: { decrement: Number(line.quantity) } },
        });
        await tx.stockMovement.create({
          data: {
            branchId: b.fromBranchId,
            productId: line.productId,
            type: 'TRANSFER_OUT',
            qtyDelta: -Number(line.quantity),
            balanceAfter: st.quantityOnHand,
            referenceType: 'TRANSFER',
            referenceId: transfer.id,
            createdById: req.user.sub,
          },
        });
      }
      return transfer;
    });
  }

  @Roles('OWNER', 'MANAGER', 'INVENTORY_CLERK')
  @Post('transfers/:id/receive')
  async receiveTransfer(@Req() req: { user: PosUser }, @Param('id') id: string) {
    return this.prisma.$transaction(async (tx) => {
      const tr = await tx.stockTransfer.findUnique({ where: { id }, include: { items: true } });
      if (!tr || tr.status === 'RECEIVED') throw new NotFoundException('Transfer not found or received');
      for (const line of tr.items) {
        const st = await tx.branchStock.upsert({
          where: { branchId_productId: { branchId: tr.toBranchId, productId: line.productId } },
          update: { quantityOnHand: { increment: line.quantity } },
          create: { branchId: tr.toBranchId, productId: line.productId, quantityOnHand: line.quantity },
        });
        await tx.stockMovement.create({
          data: {
            branchId: tr.toBranchId,
            productId: line.productId,
            type: 'TRANSFER_IN',
            qtyDelta: line.quantity,
            balanceAfter: st.quantityOnHand,
            referenceType: 'TRANSFER',
            referenceId: tr.id,
            createdById: req.user.sub,
          },
        });
      }
      return tx.stockTransfer.update({ where: { id: tr.id }, data: { status: 'RECEIVED' } });
    });
  }
}

@Module({ controllers: [InventoryController] })
export class InventoryModule {}
