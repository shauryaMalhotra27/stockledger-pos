import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  Module,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import PDFDocument from 'pdfkit';
import { PrismaService } from '../../core/prisma/prisma.module';
import { JwtAuthGuard, type PosUser, Roles, RolesGuard } from '../auth/auth.module';

export function calculatePosLineTotals(lines: Array<{ unitPriceCents: number; quantity: number; discountCents?: number; taxRateBps: number }>, invoiceDiscountCents = 0) {
  let subtotalCents = 0;
  let lineDiscountSum = 0;
  const computedLines = lines.map((l) => {
    const gross = l.unitPriceCents * l.quantity;
    const disc = Math.min(l.discountCents || 0, gross);
    const netBeforeTax = gross - disc;
    const taxCents = Math.round((netBeforeTax * l.taxRateBps) / 10000);
    subtotalCents += gross;
    lineDiscountSum += disc;
    return { ...l, taxCents, lineTotalCents: netBeforeTax + taxCents };
  });
  const totalDiscount = Math.min(lineDiscountSum + invoiceDiscountCents, subtotalCents);
  const taxCents = computedLines.reduce((s, l) => s + l.taxCents, 0);
  const totalCents = Math.max(0, subtotalCents - totalDiscount) + taxCents;
  return { subtotalCents, discountCents: totalDiscount, taxCents, totalCents, lines: computedLines };
}

export function buildTaxInvoicePdf(sale: any): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 42 });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(19).text('STOCKLEDGER POS — TAX INVOICE');
    doc.moveDown(0.3);
    doc.fontSize(10).text(`Invoice #: ${sale.invoiceNumber}`);
    doc.text(`Branch: ${sale.branch?.name || ''} (${sale.branch?.code || ''})`);
    doc.text(`Cashier: ${sale.cashier?.fullName || ''}`);
    doc.text(`Customer: ${sale.customer?.name || 'Walk-In Retail Customer'}`);
    doc.text(`Status: ${sale.status} · Method: ${sale.paymentMethod}`);
    doc.moveDown(0.8);
    for (const item of sale.items || []) {
      doc.text(`${item.nameSnapshot} (${item.skuSnapshot}) × ${item.quantity} @ $${(item.unitPriceCents / 100).toFixed(2)} = $${(item.lineTotalCents / 100).toFixed(2)}`);
    }
    doc.moveDown(0.8);
    doc.text(`Subtotal: $${(sale.subtotalCents / 100).toFixed(2)}`);
    doc.text(`Discount: -$${(sale.discountCents / 100).toFixed(2)}`);
    doc.text(`Tax: $${(sale.taxCents / 100).toFixed(2)}`);
    doc.fontSize(12).text(`Grand Total: $${(sale.totalCents / 100).toFixed(2)}`);
    doc.end();
  });
}

@Controller('sales')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PosController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  listSales(@Req() req: { user: PosUser }, @Headers('x-branch-id') headerBranch?: string) {
    const branchId = headerBranch || req.user.branchIds[0];
    return this.prisma.sale.findMany({
      where: { organizationId: req.user.organizationId, ...(branchId ? { branchId } : {}) },
      include: { items: true, payments: true, customer: true, cashier: { select: { fullName: true } }, branch: true },
      orderBy: { soldAt: 'desc' },
    });
  }

  @Roles('OWNER', 'MANAGER', 'CASHIER')
  @Post()
  async createSale(
    @Req() req: { user: PosUser },
    @Headers('x-branch-id') headerBranch: string | undefined,
    @Body()
    b: {
      branchId?: string;
      status?: 'COMPLETED' | 'HELD';
      customerId?: string;
      discountCents?: number;
      notes?: string;
      items: Array<{ productId: string; quantity: number; discountCents?: number }>;
      payments?: Array<{ method: 'CASH' | 'CARD' | 'UPI' | 'CREDIT'; amountCents: number; referenceCode?: string }>;
    },
  ) {
    const branchId = headerBranch || b.branchId || req.user.branchIds[0];
    if (!branchId || !b.items?.length) throw new BadRequestException('Branch and line items required');

    return this.prisma.$transaction(async (tx) => {
      const products = await tx.product.findMany({
        where: { id: { in: b.items.map((i) => i.productId) }, organizationId: req.user.organizationId },
      });
      const prodMap = new Map(products.map((p) => [p.id, p]));

      const calc = calculatePosLineTotals(
        b.items.map((line) => {
          const p = prodMap.get(line.productId);
          if (!p) throw new NotFoundException(`Product ${line.productId} not found`);
          return {
            unitPriceCents: p.sellingPriceCents,
            quantity: Number(line.quantity),
            discountCents: Number(line.discountCents || 0),
            taxRateBps: p.taxRateBps,
          };
        }),
        Number(b.discountCents || 0),
      );

      const isHeld = b.status === 'HELD';
      const paidCents = (b.payments || []).reduce((s, p) => s + Number(p.amountCents), 0);
      if (!isHeld && paidCents < calc.totalCents) {
        throw new BadRequestException(`Insufficient tender: received ${paidCents}, required ${calc.totalCents}`);
      }

      if (!isHeld) {
        for (const line of b.items) {
          const stockRow = await tx.branchStock.findUnique({
            where: { branchId_productId: { branchId, productId: line.productId } },
          });
          if (!stockRow || stockRow.quantityOnHand < line.quantity) {
            const p = prodMap.get(line.productId)!;
            throw new ConflictException({
              error: 'INSUFFICIENT_STOCK',
              message: `Insufficient stock for SKU ${p.sku} (available: ${stockRow?.quantityOnHand || 0}, requested: ${line.quantity})`,
            });
          }
          const updated = await tx.branchStock.update({
            where: { id: stockRow.id },
            data: { quantityOnHand: { decrement: Number(line.quantity) } },
          });
          await tx.stockMovement.create({
            data: {
              branchId,
              productId: line.productId,
              type: 'SALE',
              qtyDelta: -Number(line.quantity),
              balanceAfter: updated.quantityOnHand,
              reason: 'POS Sale Deduction',
              createdById: req.user.sub,
            },
          });
          if (updated.quantityOnHand <= updated.reorderPoint) {
            const openAlert = await tx.lowStockAlert.findFirst({
              where: { branchId, productId: line.productId, status: 'OPEN' },
            });
            if (!openAlert) {
              await tx.lowStockAlert.create({
                data: { branchId, productId: line.productId, currentQty: updated.quantityOnHand, reorderPoint: updated.reorderPoint },
              });
            }
          }
        }
      }

      const branch = await tx.branch.findUnique({ where: { id: branchId } });
      const invNumber = `${branch?.code || 'HQ'}-INV-2026-${Math.floor(10000 + Math.random() * 89999)}`;
      const method = (b.payments || []).length > 1 ? 'SPLIT' : b.payments?.[0]?.method || 'CASH';

      const sale = await tx.sale.create({
        data: {
          organizationId: req.user.organizationId,
          branchId,
          cashierId: req.user.sub,
          customerId: b.customerId || null,
          invoiceNumber: invNumber,
          status: isHeld ? 'HELD' : 'COMPLETED',
          paymentMethod: method as any,
          subtotalCents: calc.subtotalCents,
          discountCents: calc.discountCents,
          taxCents: calc.taxCents,
          totalCents: calc.totalCents,
          paidCents: isHeld ? 0 : paidCents,
          changeCents: isHeld ? 0 : Math.max(0, paidCents - calc.totalCents),
          notes: b.notes || null,
          items: {
            create: b.items.map((line, idx) => {
              const p = prodMap.get(line.productId)!;
              const lCalc = calc.lines[idx];
              return {
                productId: p.id,
                skuSnapshot: p.sku,
                nameSnapshot: p.name,
                quantity: Number(line.quantity),
                unitPriceCents: p.sellingPriceCents,
                costPriceSnapshotCents: p.costPriceCents,
                discountCents: Number(line.discountCents || 0),
                taxRateBps: p.taxRateBps,
                taxCents: lCalc.taxCents,
                lineTotalCents: lCalc.lineTotalCents,
              };
            }),
          },
          payments: {
            create: (b.payments || []).map((p) => ({
              method: p.method,
              amountCents: Number(p.amountCents),
              referenceCode: p.referenceCode || null,
            })),
          },
        },
        include: { items: true, payments: true, branch: true, customer: true },
      });

      if (!isHeld && b.customerId) {
        const creditAdd = (b.payments || []).filter((p) => p.method === 'CREDIT').reduce((s, p) => s + Number(p.amountCents), 0);
        await tx.customer.update({
          where: { id: b.customerId },
          data: {
            loyaltyPoints: { increment: Math.max(1, Math.floor(calc.totalCents / 500)) },
            currentBalanceCents: { increment: creditAdd },
          },
        });
      }

      return sale;
    });
  }

  @Roles('OWNER', 'MANAGER')
  @Post(':id/void')
  async voidSale(@Req() req: { user: PosUser }, @Param('id') id: string) {
    return this.prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findUnique({ where: { id }, include: { items: true } });
      if (!sale || sale.status === 'VOIDED') throw new NotFoundException('Sale not found or already voided');
      if (sale.status === 'COMPLETED') {
        for (const item of sale.items) {
          const st = await tx.branchStock.update({
            where: { branchId_productId: { branchId: sale.branchId, productId: item.productId } },
            data: { quantityOnHand: { increment: item.quantity } },
          });
          await tx.stockMovement.create({
            data: {
              branchId: sale.branchId,
              productId: item.productId,
              type: 'SALE_VOID',
              qtyDelta: item.quantity,
              balanceAfter: st.quantityOnHand,
              reason: `Void ${sale.invoiceNumber}`,
              createdById: req.user.sub,
            },
          });
        }
      }
      await tx.auditLog.create({
        data: {
          organizationId: req.user.organizationId,
          branchId: sale.branchId,
          actorId: req.user.sub,
          action: 'SALE_VOID',
          entityType: 'Sale',
          entityId: sale.id,
        },
      });
      return tx.sale.update({ where: { id: sale.id }, data: { status: 'VOIDED' } });
    });
  }

  @Get(':id/invoice.pdf')
  async invoicePdf(@Req() req: { user: PosUser }, @Param('id') id: string, @Res() res: Response) {
    const sale = await this.prisma.sale.findFirst({
      where: { id, organizationId: req.user.organizationId },
      include: { branch: true, cashier: { select: { fullName: true } }, customer: true, items: true },
    });
    if (!sale) throw new NotFoundException('Invoice not found');
    const pdf = await buildTaxInvoicePdf(sale);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${sale.invoiceNumber}.pdf"`);
    res.send(pdf);
  }
}

@Module({ controllers: [PosController] })
export class PosModule {}
