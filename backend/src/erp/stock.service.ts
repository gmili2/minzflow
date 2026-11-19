import { Injectable } from '@nestjs/common';
import type { MoveKind, Prisma } from '@prisma/client';
import type { Ctx } from '../common/decorators';
import { bad } from '../common/http';
import { num } from '../common/util';

type Tx = Prisma.TransactionClient;

export type Move = {
  productId: string; warehouseId?: string | null; delta: number; kind: MoveKind; reason: string;
  documentId?: string | null; voucherId?: string | null; date?: Date;
};

/**
 * Seul point d'écriture du stock : quantité par dépôt (ProductStock), total de l'article (Product.stock)
 * et mouvement tracé. À appeler dans une transaction.
 */
@Injectable()
export class StockService {
  /** Dépôt par défaut de l'entreprise (créé au premier besoin). */
  async defaultWarehouse(t: Tx, tenantId: string) {
    const w = await t.warehouse.findFirst({ where: { tenantId, isDefault: true } });
    if (w) return w;
    const any = await t.warehouse.findFirst({ where: { tenantId }, orderBy: { createdAt: 'asc' } });
    if (any) return t.warehouse.update({ where: { id: any.id }, data: { isDefault: true } });
    return t.warehouse.create({ data: { tenantId, name: 'Dépôt principal', isDefault: true } });
  }

  /** Dépôt demandé (vérifié dans l'entreprise) ou dépôt par défaut. */
  async warehouse(t: Tx, tenantId: string, id?: string | null) {
    if (!id) return this.defaultWarehouse(t, tenantId);
    const w = await t.warehouse.findFirst({ where: { id, tenantId } });
    if (!w) throw bad('Dépôt introuvable');
    return w;
  }

  async level(t: Tx, productId: string, warehouseId: string) {
    const l = await t.productStock.findUnique({ where: { productId_warehouseId: { productId, warehouseId } } });
    return l ? num(l.qty) : 0;
  }

  async move(t: Tx, ctx: Ctx, m: Move) {
    if (!m.delta) return;
    const w = await this.warehouse(t, ctx.tenantId, m.warehouseId);
    const delta = Math.round(m.delta * 1000) / 1000;
    await t.productStock.upsert({
      where: { productId_warehouseId: { productId: m.productId, warehouseId: w.id } },
      create: { productId: m.productId, warehouseId: w.id, qty: delta },
      update: { qty: { increment: delta } },
    });
    await t.product.update({ where: { id: m.productId }, data: { stock: { increment: delta } } });
    await t.stockMovement.create({
      data: {
        tenantId: ctx.tenantId, productId: m.productId, warehouseId: w.id, kind: m.kind, qty: delta, reason: m.reason.slice(0, 200),
        documentId: m.documentId ?? null, voucherId: m.voucherId ?? null, userId: ctx.userId, ...(m.date && { date: m.date }),
      },
    });
  }
}
