import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { type Ctx, Perm, TenantCtx } from '../common/decorators';
import { bad, notFound } from '../common/http';
import { day, iso, num, range, today } from '../common/util';
import { PrismaService } from '../prisma.service';
import { ActivityService } from './activity.service';
import { StockService } from './stock.service';

const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

class WarehouseDto {
  @trim() @IsString() @MinLength(1, { message: 'Le nom du dépôt est obligatoire' }) @MaxLength(120) name: string;
  @IsOptional() @trim() @IsString() @MaxLength(80) city?: string | null;
  @IsOptional() @trim() @IsString() @MaxLength(255) address?: string | null;
  @IsOptional() @IsBoolean() isDefault?: boolean;
}

class VoucherLineDto {
  @IsString() productId: string;
  @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) @Max(10_000_000) qty: number;
}

/** BE = bon d'entrée, BS = bon de sortie, BT = bon de transfert, INV = inventaire (quantités constatées). */
const VTYPES = ['BE', 'BS', 'BT', 'INV'] as const;
type VType = (typeof VTYPES)[number];
const VLABEL: Record<VType, string> = { BE: 'Bon d\'entrée', BS: 'Bon de sortie', BT: 'Bon de transfert', INV: 'Inventaire' };

class VoucherDto {
  @IsIn(VTYPES) type: VType;
  @IsOptional() @IsString() date?: string;
  @IsString() warehouseId: string;
  @IsOptional() @IsString() toWarehouseId?: string | null;
  @IsOptional() @trim() @IsString() @MaxLength(255) note?: string | null;
  @IsArray() @ArrayMinSize(1, { message: 'Ajoutez au moins un article' }) @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => VoucherLineDto) lines: VoucherLineDto[];
}

class Q {
  @IsOptional() @IsString() warehouseId?: string;
  @IsOptional() @IsString() productId?: string;
  @IsOptional() @IsString() kind?: string;
  @IsOptional() @IsString() type?: string;
  @IsOptional() @IsString() from?: string;
  @IsOptional() @IsString() to?: string;
}

@Controller()
export class StockController {
  constructor(private prisma: PrismaService, private stock: StockService, private activity: ActivityService) {}

  /* ───────────── Dépôts ───────────── */

  @Perm('stocks') @Get('warehouses')
  async warehouses(@TenantCtx() ctx: Ctx) {
    await this.prisma.$transaction((t) => this.stock.defaultWarehouse(t, ctx.tenantId));
    const [ws, levels] = await Promise.all([
      this.prisma.warehouse.findMany({ where: { tenantId: ctx.tenantId }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] }),
      this.prisma.productStock.findMany({ where: { warehouse: { tenantId: ctx.tenantId } }, include: { product: { select: { purchasePrice: true } } } }),
    ]);
    return {
      data: ws.map((w) => {
        const mine = levels.filter((l) => l.warehouseId === w.id && num(l.qty) !== 0);
        return { ...w, items: mine.length, qty: mine.reduce((s, l) => s + num(l.qty), 0), value: Math.round(mine.reduce((s, l) => s + Math.max(0, num(l.qty)) * l.product.purchasePrice, 0)) };
      }),
    };
  }

  @Perm('stocks', 'write') @Post('warehouses')
  async addWarehouse(@TenantCtx() ctx: Ctx, @Body() dto: WarehouseDto) {
    const w = await this.prisma.$transaction(async (t) => {
      await this.stock.defaultWarehouse(t, ctx.tenantId);
      if (await t.warehouse.findFirst({ where: { tenantId: ctx.tenantId, name: dto.name } })) throw bad('Un dépôt porte déjà ce nom');
      if (dto.isDefault) await t.warehouse.updateMany({ where: { tenantId: ctx.tenantId }, data: { isDefault: false } });
      return t.warehouse.create({ data: { tenantId: ctx.tenantId, name: dto.name, city: dto.city || null, address: dto.address || null, isDefault: !!dto.isDefault } });
    });
    await this.activity.log(ctx, 'stock', 'Dépôt ajouté', w.name);
    return { data: w };
  }

  @Perm('stocks', 'write') @Patch('warehouses/:id')
  async editWarehouse(@TenantCtx() ctx: Ctx, @Param('id') id: string, @Body() dto: WarehouseDto) {
    return {
      data: await this.prisma.$transaction(async (t) => {
        const w = await t.warehouse.findFirst({ where: { id, tenantId: ctx.tenantId } });
        if (!w) throw notFound('Dépôt introuvable');
        if (await t.warehouse.findFirst({ where: { tenantId: ctx.tenantId, name: dto.name, id: { not: id } } })) throw bad('Un dépôt porte déjà ce nom');
        if (dto.isDefault === false && w.isDefault) throw bad('Choisissez un autre dépôt par défaut plutôt que de retirer celui-ci');
        if (dto.isDefault) await t.warehouse.updateMany({ where: { tenantId: ctx.tenantId }, data: { isDefault: false } });
        return t.warehouse.update({ where: { id }, data: { name: dto.name, city: dto.city || null, address: dto.address || null, ...(dto.isDefault !== undefined && { isDefault: dto.isDefault || w.isDefault }) } });
      }),
    };
  }

  @Perm('stocks', 'write') @Delete('warehouses/:id') @HttpCode(204)
  async removeWarehouse(@TenantCtx() ctx: Ctx, @Param('id') id: string) {
    const w = await this.prisma.warehouse.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!w) throw notFound('Dépôt introuvable');
    if (w.isDefault) throw bad('Le dépôt par défaut ne peut pas être supprimé');
    const left = await this.prisma.productStock.count({ where: { warehouseId: id, qty: { not: 0 } } });
    if (left) throw bad('Ce dépôt contient encore du stock : transférez-le d\'abord');
    if (await this.prisma.stockVoucher.count({ where: { tenantId: ctx.tenantId, OR: [{ warehouseId: id }, { toWarehouseId: id }] } })) throw bad('Ce dépôt figure sur des bons de stock : renommez-le plutôt');
    if (await this.prisma.document.count({ where: { tenantId: ctx.tenantId, warehouseId: id } })) throw bad('Ce dépôt figure sur des documents : renommez-le plutôt');
    await this.prisma.warehouse.delete({ where: { id } });
  }

  /* ───────────── État du stock ───────────── */

  /** Quantités par article et par dépôt (« Mon stock »). */
  @Perm('stocks') @Get('stock/levels')
  async levels(@TenantCtx() ctx: Ctx) {
    const [ws, products, levels] = await Promise.all([
      this.prisma.warehouse.findMany({ where: { tenantId: ctx.tenantId }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }], select: { id: true, name: true, isDefault: true } }),
      this.prisma.product.findMany({ where: { tenantId: ctx.tenantId, isService: false }, orderBy: { ref: 'asc' } }),
      this.prisma.productStock.findMany({ where: { warehouse: { tenantId: ctx.tenantId } } }),
    ]);
    return {
      data: {
        warehouses: ws,
        products: products.map((p) => ({
          id: p.id, ref: p.ref, name: p.name, category: p.category, unit: p.unit, active: p.active, purchasePrice: p.purchasePrice, salePrice: p.salePrice,
          stock: num(p.stock), alertThreshold: num(p.alertThreshold),
          by: Object.fromEntries(levels.filter((l) => l.productId === p.id).map((l) => [l.warehouseId, num(l.qty)])),
        })),
      },
    };
  }

  /** Fiche rapide d'un article : stock par dépôt, prix, derniers mouvements et documents. */
  @Perm('stocks') @Get('stock/product/:id')
  async product(@TenantCtx() ctx: Ctx, @Param('id') id: string) {
    const p = await this.prisma.product.findFirst({ where: { id, tenantId: ctx.tenantId }, include: { levels: { include: { warehouse: { select: { id: true, name: true } } } } } });
    if (!p) throw notFound('Article introuvable');
    const [moves, lastIn, lastOut] = await Promise.all([
      this.prisma.stockMovement.findMany({ where: { tenantId: ctx.tenantId, productId: id }, orderBy: { date: 'desc' }, take: 15, include: { warehouse: { select: { name: true } } } }),
      this.prisma.stockMovement.findFirst({ where: { tenantId: ctx.tenantId, productId: id, qty: { gt: 0 } }, orderBy: { date: 'desc' } }),
      this.prisma.stockMovement.findFirst({ where: { tenantId: ctx.tenantId, productId: id, qty: { lt: 0 } }, orderBy: { date: 'desc' } }),
    ]);
    return {
      data: {
        ...p, stock: num(p.stock), alertThreshold: num(p.alertThreshold),
        levels: p.levels.map((l) => ({ warehouse: l.warehouse, qty: num(l.qty) })).sort((a, b) => a.warehouse.name.localeCompare(b.warehouse.name)),
        moves: moves.map((m) => ({ ...m, qty: num(m.qty) })),
        lastIn: lastIn?.date ?? null, lastOut: lastOut?.date ?? null,
      },
    };
  }

  @Perm('stocks') @Get('stock/movements')
  async movements(@TenantCtx() ctx: Ctx, @Query() q: Q) {
    const date = range(q.from, q.to);
    const kind = q.kind === 'IN' ? { qty: { gt: 0 } } : q.kind === 'OUT' ? { qty: { lt: 0 } } : q.kind === 'ADJUST' ? { kind: 'ADJUST' as const } : {};
    const rows = await this.prisma.stockMovement.findMany({
      where: {
        tenantId: ctx.tenantId, ...(q.productId && { productId: q.productId }), ...(q.warehouseId && { warehouseId: q.warehouseId }), ...kind,
        ...(date && { date: { gte: date.gte, ...(date.lte && { lt: new Date(date.lte.getTime() + 86_400_000) }) } }),
      },
      orderBy: { date: 'desc' }, take: 1000,
      include: { product: { select: { id: true, ref: true, name: true, unit: true } }, warehouse: { select: { id: true, name: true } } },
    });
    return { data: rows.map((m) => ({ ...m, qty: num(m.qty) })) };
  }

  /* ───────────── Bons de stock et inventaires ───────────── */

  @Perm('stocks') @Get('stock/vouchers')
  async vouchers(@TenantCtx() ctx: Ctx, @Query() q: Q) {
    const rows = await this.prisma.stockVoucher.findMany({
      where: { tenantId: ctx.tenantId, ...(q.type && { type: q.type }), ...(range(q.from, q.to) && { date: range(q.from, q.to) }) },
      orderBy: [{ date: 'desc' }, { number: 'desc' }], take: 1000, include: { lines: { select: { qty: true, delta: true } } },
    });
    const names = await this.warehouseNames(ctx.tenantId);
    return {
      data: rows.map((v) => ({
        id: v.id, type: v.type, number: v.number, date: iso(v.date), note: v.note,
        warehouse: names.get(v.warehouseId) ?? '—', toWarehouse: v.toWarehouseId ? names.get(v.toWarehouseId) ?? '—' : null,
        lines: v.lines.length, qty: v.lines.reduce((s, l) => s + num(l.qty), 0),
        gaps: v.type === 'INV' ? v.lines.filter((l) => num(l.delta) !== 0).length : null,
      })),
    };
  }

  @Perm('stocks') @Get('stock/vouchers/:id')
  async voucher(@TenantCtx() ctx: Ctx, @Param('id') id: string) {
    const v = await this.prisma.stockVoucher.findFirst({ where: { id, tenantId: ctx.tenantId }, include: { lines: { include: { product: { select: { ref: true, name: true, unit: true, purchasePrice: true } } } } } });
    if (!v) throw notFound('Bon introuvable');
    const names = await this.warehouseNames(ctx.tenantId);
    const user = v.userId ? await this.prisma.user.findUnique({ where: { id: v.userId }, select: { name: true } }) : null;
    return {
      data: {
        ...v, date: iso(v.date), label: VLABEL[v.type as VType], warehouse: names.get(v.warehouseId), toWarehouse: v.toWarehouseId ? names.get(v.toWarehouseId) : null, user: user?.name ?? null,
        lines: v.lines.map((l) => ({ ...l, qty: num(l.qty), before: l.before === null ? null : num(l.before), delta: num(l.delta) })),
      },
    };
  }

  @Perm('stocks', 'write') @Post('stock/vouchers')
  async createVoucher(@TenantCtx() ctx: Ctx, @Body() dto: VoucherDto) {
    const r = await this.prisma.$transaction(async (t) => {
      const w = await this.stock.warehouse(t, ctx.tenantId, dto.warehouseId);
      let to: { id: string; name: string } | null = null;
      if (dto.type === 'BT') {
        if (!dto.toWarehouseId) throw bad('Choisissez le dépôt de destination');
        to = await this.stock.warehouse(t, ctx.tenantId, dto.toWarehouseId);
        if (to.id === w.id) throw bad('Le dépôt de destination doit être différent du dépôt de départ');
      }
      // Regroupe les lignes par article (un article saisi deux fois = quantités additionnées ; inventaire = dernière saisie).
      const qty = new Map<string, number>();
      for (const l of dto.lines) qty.set(l.productId, dto.type === 'INV' ? l.qty : (qty.get(l.productId) ?? 0) + l.qty);
      const products = await t.product.findMany({ where: { tenantId: ctx.tenantId, id: { in: [...qty.keys()] } } });
      if (products.length !== qty.size) throw bad('Article introuvable dans votre catalogue');
      if (products.some((p) => p.isService)) throw bad('Une prestation n\'a pas de stock');
      if (dto.type !== 'INV' && [...qty.values()].some((q) => !(q > 0))) throw bad('Quantité invalide');

      const date = day(dto.date, today());
      const number = await this.nextNumber(t, ctx.tenantId, dto.type, date);
      const lines: { productId: string; qty: number; before: number | null; delta: number }[] = [];
      for (const p of products) {
        const q = qty.get(p.id)!;
        const have = await this.stock.level(t, p.id, w.id);
        if ((dto.type === 'BS' || dto.type === 'BT') && q > have + 1e-9) throw bad(`Stock insuffisant pour ${p.name} dans « ${w.name} » (${have} ${p.unit} disponibles)`);
        lines.push({ productId: p.id, qty: q, before: dto.type === 'INV' ? have : null, delta: dto.type === 'INV' ? q - have : dto.type === 'BE' ? q : -q });
      }
      const v = await t.stockVoucher.create({
        data: {
          tenantId: ctx.tenantId, type: dto.type, number, date, warehouseId: w.id, toWarehouseId: to?.id ?? null, note: dto.note || null, userId: ctx.userId,
          lines: { create: lines.map((l) => ({ productId: l.productId, qty: l.qty, before: l.before, delta: l.delta })) },
        },
      });
      const reason = `${VLABEL[dto.type]} ${number}${dto.note ? ' — ' + dto.note : ''}`;
      for (const l of lines) {
        const kind = dto.type === 'INV' ? 'ADJUST' : l.delta > 0 ? 'IN' : 'OUT';
        await this.stock.move(t, ctx, { productId: l.productId, warehouseId: w.id, delta: l.delta, kind, reason, voucherId: v.id });
        if (to) await this.stock.move(t, ctx, { productId: l.productId, warehouseId: to.id, delta: l.qty, kind: 'IN', reason, voucherId: v.id });
      }
      return { id: v.id, number, gaps: lines.filter((l) => l.delta !== 0).length };
    });
    await this.activity.log(ctx, 'stock', `${VLABEL[dto.type]} validé`, r.number);
    return { data: r };
  }

  /** Annule un bon : tous ses mouvements sont contre-passés, puis le bon est supprimé. */
  @Perm('stocks', 'write') @Delete('stock/vouchers/:id') @HttpCode(204)
  async removeVoucher(@TenantCtx() ctx: Ctx, @Param('id') id: string) {
    const number = await this.prisma.$transaction(async (t) => {
      const v = await t.stockVoucher.findFirst({ where: { id, tenantId: ctx.tenantId } });
      if (!v) throw notFound('Bon introuvable');
      const moves = await t.stockMovement.findMany({ where: { tenantId: ctx.tenantId, voucherId: v.id } });
      for (const m of moves) {
        const back = -num(m.qty);
        if (back < 0 && m.warehouseId && (await this.stock.level(t, m.productId, m.warehouseId)) + back < -1e-9) {
          const p = await t.product.findUnique({ where: { id: m.productId }, select: { name: true } });
          throw bad(`Annulation impossible : le stock de ${p?.name} a déjà été utilisé`);
        }
        await this.stock.move(t, ctx, { productId: m.productId, warehouseId: m.warehouseId, delta: back, kind: m.kind === 'ADJUST' ? 'ADJUST' : back > 0 ? 'IN' : 'OUT', reason: `Annulation ${v.number}` });
      }
      await t.stockVoucher.delete({ where: { id: v.id } });
      return v.number;
    });
    await this.activity.log(ctx, 'stock', 'Bon de stock annulé', number);
  }

  private async warehouseNames(tenantId: string) {
    return new Map((await this.prisma.warehouse.findMany({ where: { tenantId }, select: { id: true, name: true } })).map((w) => [w.id, w.name]));
  }

  private async nextNumber(t: Prisma.TransactionClient, tenantId: string, type: VType, date: Date) {
    const year = date.getUTCFullYear();
    const key = `${type}-${year}`;
    await t.counter.upsert({ where: { tenantId_key: { tenantId, key } }, create: { tenantId, key, value: 0 }, update: {} });
    const c = await t.counter.update({ where: { tenantId_key: { tenantId, key } }, data: { value: { increment: 1 } } });
    return `${type}-${year}-${String(c.value).padStart(3, '0')}`;
  }
}
