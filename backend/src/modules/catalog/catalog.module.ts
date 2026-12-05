import { Body, Controller, Get, Headers, Module, NotFoundException, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.module';
import { JwtAuthGuard, type PosUser, Roles, RolesGuard } from '../auth/auth.module';

export function computeEan13CheckDigit(twelveDigits: string): string {
  const digits = twelveDigits.replace(/\D/g, '').padStart(12, '0').slice(0, 12);
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return `${digits}${(10 - (sum % 10)) % 10}`;
}

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class CatalogController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('categories')
  listCategories(@Req() req: { user: PosUser }) {
    return this.prisma.category.findMany({ where: { organizationId: req.user.organizationId } });
  }

  @Get('products')
  async listProducts(
    @Req() req: { user: PosUser },
    @Headers('x-branch-id') headerBranch?: string,
    @Query('branchId') queryBranch?: string,
    @Query('categoryId') categoryId?: string,
    @Query('q') q?: string,
  ) {
    const branchId = headerBranch || queryBranch || req.user.branchIds[0];
    const items = await this.prisma.product.findMany({
      where: {
        organizationId: req.user.organizationId,
        isActive: true,
        ...(categoryId && categoryId !== 'all' ? { categoryId } : {}),
        ...(q?.trim()
          ? {
              OR: [
                { name: { contains: q.trim(), mode: 'insensitive' } },
                { sku: { contains: q.trim(), mode: 'insensitive' } },
                { barcode: { contains: q.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        category: true,
        branchStocks: { where: branchId ? { branchId } : undefined },
      },
      orderBy: { name: 'asc' },
    });
    return items.map((p) => ({
      ...p,
      branchStock: p.branchStocks[0] || { quantityOnHand: 0, reorderPoint: 10, binLocation: 'UNASSIGNED' },
    }));
  }

  @Get('products/barcode/:code')
  async findByBarcode(
    @Req() req: { user: PosUser },
    @Param('code') code: string,
    @Headers('x-branch-id') headerBranch?: string,
  ) {
    const branchId = headerBranch || req.user.branchIds[0];
    const p = await this.prisma.product.findFirst({
      where: {
        organizationId: req.user.organizationId,
        OR: [{ barcode: code }, { sku: code.toUpperCase() }],
      },
      include: { category: true, branchStocks: { where: branchId ? { branchId } : undefined } },
    });
    if (!p) throw new NotFoundException({ error: 'NOT_FOUND', message: `Barcode/SKU ${code} not found` });
    return {
      ...p,
      branchStock: p.branchStocks[0] || { quantityOnHand: 0, reorderPoint: 10, binLocation: 'A1-S1' },
    };
  }

  @Roles('OWNER', 'MANAGER', 'INVENTORY_CLERK')
  @Post('products')
  async createProduct(@Req() req: { user: PosUser }, @Body() b: any) {
    const barcode = b.barcode?.trim() || computeEan13CheckDigit(`890${Date.now().toString().slice(-9)}`);
    return this.prisma.$transaction(async (tx) => {
      const branches = await tx.branch.findMany({ where: { organizationId: req.user.organizationId } });
      const prod = await tx.product.create({
        data: {
          organizationId: req.user.organizationId,
          categoryId: b.categoryId,
          sku: b.sku.toUpperCase(),
          barcode,
          barcodeFormat: 'EAN13',
          name: b.name,
          unit: b.unit || 'PCS',
          costPriceCents: Number(b.costPriceCents),
          sellingPriceCents: Number(b.sellingPriceCents),
          taxRateBps: Number(b.taxRateBps ?? 500),
        },
        include: { category: true },
      });
      for (const br of branches) {
        const opening = br.id === (b.branchId || req.user.branchIds[0]) ? Number(b.openingQty ?? 20) : 0;
        await tx.branchStock.create({
          data: { branchId: br.id, productId: prod.id, quantityOnHand: opening, reorderPoint: Number(b.reorderPoint ?? 10) },
        });
        if (opening > 0) {
          await tx.stockMovement.create({
            data: {
              branchId: br.id,
              productId: prod.id,
              type: 'STOCK_IN',
              qtyDelta: opening,
              balanceAfter: opening,
              reason: 'Initial SKU registration',
              createdById: req.user.sub,
            },
          });
        }
      }
      return prod;
    });
  }
}

@Module({ controllers: [CatalogController] })
export class CatalogModule {}
