import { ForbiddenException, Injectable } from '@nestjs/common';
import { DocType, PayMethod, Prisma } from '@prisma/client';
import type { Ctx } from '../common/decorators';
import { bad, notFound } from '../common/http';
import { addDays, day, fmtDH, iso, num, range, today } from '../common/util';
import { PrismaService } from '../prisma.service';
import { StockService } from './stock.service';

type Tx = Prisma.TransactionClient;

export type LineInput = { productId?: string | null; designation: string; qty: number; unitPrice: number; discount?: number; tvaRate: number };
export type DocInput = {
  clientId?: string | null; supplierId?: string | null; date?: string; dueDate?: string | null;
  subject?: string | null; reference?: string | null; notes?: string | null; warehouseId?: string | null; projectId?: string | null; payMethod?: PayMethod | null; lines: LineInput[];
};

const PREFIX: Record<DocType, string> = { DEVIS: 'DEV', BL: 'BL', FACTURE: 'FAC', AVOIR: 'AV', BC: 'BC', DP: 'DP', BR: 'BR', FA: 'FA', RF: 'BRF' };
export const DOC_LABEL: Record<DocType, string> = {
  DEVIS: 'Devis', BL: 'Bon de livraison', FACTURE: 'Facture', AVOIR: 'Avoir', BC: 'Bon de commande',
  DP: 'Demande de prix', BR: 'Bon de réception', FA: 'Facture d\'achat', RF: 'Bon de retour',
};
const INITIAL: Record<DocType, string> = { DEVIS: 'BROUILLON', BL: 'PREPARE', FACTURE: 'EMISE', AVOIR: 'EMIS', BC: 'COMMANDE', DP: 'BROUILLON', BR: 'RECU', FA: 'EMISE', RF: 'EMIS' };

/** Documents fournisseurs (le tiers est un fournisseur). */
export const SUPPLIER_TYPES: DocType[] = ['DP', 'BC', 'BR', 'FA', 'RF'];
export const isSupplierDoc = (t: DocType) => SUPPLIER_TYPES.includes(t);
/** Documents qui font entrer la marchandise (sinon : sortie). */
const INBOUND: DocType[] = ['BC', 'AVOIR', 'BR', 'FA'];

/**
 * Achats comptabilisés (charges, TVA déductible, dettes fournisseurs) : factures d'achat non annulées,
 * plus les anciennes commandes réceptionnées directement (avant l'arrivée des bons de réception).
 */
export const PURCHASE_WHERE: Prisma.DocumentWhereInput = { OR: [{ type: 'FA', status: { not: 'ANNULEE' } }, { type: 'BC', stockApplied: true }] };

/** Conversions autorisées : type d'origine → types créés possibles. */
const CONVERSIONS: Partial<Record<DocType, DocType[]>> = { DEVIS: ['BL', 'FACTURE'], BL: ['FACTURE'], DP: ['BC'], BC: ['BR', 'FA'], BR: ['FA'], FA: ['RF'] };

/** Transitions de statut autorisées à la main (les autres passent par les actions : conversion, annulation…). */
const TRANSITIONS: Partial<Record<DocType, Record<string, string[]>>> = {
  DEVIS: { BROUILLON: ['ENVOYE', 'ACCEPTE', 'REFUSE'], ENVOYE: ['ACCEPTE', 'REFUSE', 'BROUILLON'], ACCEPTE: ['ENVOYE', 'REFUSE'], REFUSE: ['BROUILLON', 'ENVOYE'] },
  BL: { PREPARE: ['LIVRE', 'ANNULE'], LIVRE: ['PREPARE', 'ANNULE'], ANNULE: ['PREPARE'] },
  DP: { BROUILLON: ['ENVOYE', 'ACCEPTE', 'REFUSE'], ENVOYE: ['ACCEPTE', 'REFUSE', 'BROUILLON'], ACCEPTE: ['ENVOYE', 'REFUSE'], REFUSE: ['BROUILLON', 'ENVOYE'] },
  BC: { BROUILLON: ['COMMANDE', 'ANNULE'], COMMANDE: ['BROUILLON', 'ANNULE'], RECU: ['COMMANDE'], ANNULE: ['BROUILLON'] },
  BR: { RECU: ['ANNULE'], ANNULE: ['RECU'] },
};

/** Statut affiché d'une facture ou d'une commande, selon les paiements et l'échéance. */
export function payStatus(d: { type: DocType; status: string; totalTTC: number; paidAmount: number; dueDate: Date | null }) {
  if (d.type === 'FACTURE' || d.type === 'FA') {
    if (d.status === 'ANNULEE') return 'ANNULEE';
    if (d.totalTTC > 0 && d.paidAmount >= d.totalTTC) return 'PAYEE';
    if (d.paidAmount > 0) return 'PARTIELLE';
    if (d.dueDate && d.dueDate < today()) return 'EN_RETARD';
    return 'EN_ATTENTE';
  }
  if (d.type === 'BC' && d.status === 'RECU' && d.totalTTC > 0 && d.paidAmount >= d.totalTTC) return 'PAYE';
  return d.status;
}

/** Arrondi au centime d'un montant HT de ligne. */
function lineHT(l: LineInput) {
  return Math.round(l.qty * l.unitPrice * (1 - (l.discount ?? 0) / 100));
}

export function computeTotals(lines: LineInput[]) {
  let ht = 0, tva = 0;
  const byRate = new Map<number, number>();
  for (const l of lines) {
    const h = lineHT(l);
    ht += h;
    byRate.set(l.tvaRate, (byRate.get(l.tvaRate) ?? 0) + h);
  }
  // TVA calculée par taux (et non ligne à ligne) : une seule règle d'arrondi, comme sur la facture imprimée.
  for (const [rate, base] of byRate) tva += Math.round((base * rate) / 100);
  return { totalHT: ht, totalTVA: tva, totalTTC: ht + tva };
}

const LIST_INCLUDE = { client: { select: { id: true, name: true } }, supplier: { select: { id: true, name: true } }, _count: { select: { lines: true } } } as const;

@Injectable()
export class DocumentsService {
  constructor(private prisma: PrismaService, private stock: StockService) {}

  /* ───────────── Lecture ───────────── */

  async list(ctx: Ctx, type: DocType, q: { from?: string; to?: string; partyId?: string; search?: string; status?: string }) {
    const where: Prisma.DocumentWhereInput = {
      tenantId: ctx.tenantId, type,
      ...(range(q.from, q.to) && { date: range(q.from, q.to) }),
      ...(q.partyId && (isSupplierDoc(type) ? { supplierId: q.partyId } : { clientId: q.partyId })),
      ...(q.search && {
        OR: [
          { number: { contains: q.search } }, { subject: { contains: q.search } },
          { client: { name: { contains: q.search } } }, { supplier: { name: { contains: q.search } } },
        ],
      }),
    };
    const docs = await this.prisma.document.findMany({ where, include: LIST_INCLUDE, orderBy: [{ date: 'desc' }, { number: 'desc' }], take: 2000 });
    const rows = docs.map((d) => this.row(d));
    return q.status ? rows.filter((r) => r.displayStatus === q.status) : rows;
  }

  private row(d: Prisma.DocumentGetPayload<{ include: typeof LIST_INCLUDE }>) {
    return {
      id: d.id, type: d.type, number: d.number, status: d.status, displayStatus: payStatus(d),
      date: iso(d.date), dueDate: iso(d.dueDate), subject: d.subject,
      party: d.client ?? d.supplier, totalHT: d.totalHT, totalTVA: d.totalTVA, totalTTC: d.totalTTC, paidAmount: d.paidAmount,
      lines: d._count.lines, sourceId: d.sourceId,
    };
  }

  async get(ctx: Ctx, id: string) {
    const d = await this.prisma.document.findFirst({
      where: { id, tenantId: ctx.tenantId },
      include: {
        client: true, supplier: true, project: { select: { id: true, code: true, name: true } },
        lines: { orderBy: { position: 'asc' }, include: { product: { select: { ref: true, unit: true } } } },
        payments: { orderBy: { date: 'asc' } },
      },
    });
    if (!d) throw notFound('Document introuvable');
    const [source, children] = await Promise.all([
      d.sourceId ? this.prisma.document.findFirst({ where: { id: d.sourceId, tenantId: ctx.tenantId }, select: { id: true, type: true, number: true } }) : null,
      this.prisma.document.findMany({ where: { sourceId: d.id, tenantId: ctx.tenantId }, select: { id: true, type: true, number: true, status: true } }),
    ]);
    const createdBy = d.createdById ? (await this.prisma.user.findFirst({ where: { id: d.createdById, tenantId: ctx.tenantId }, select: { name: true } }))?.name ?? null : null;
    const warehouse = d.warehouseId ? await this.prisma.warehouse.findFirst({ where: { id: d.warehouseId, tenantId: ctx.tenantId }, select: { id: true, name: true } }) : null;
    return {
      ...d, date: iso(d.date), dueDate: iso(d.dueDate), displayStatus: payStatus(d), source, children, warehouse, createdBy,
      lines: d.lines.map((l) => ({ ...l, qty: num(l.qty), discount: num(l.discount), ref: l.product?.ref ?? null, unit: l.product?.unit ?? null })),
      payments: d.payments.map((p) => ({ ...p, date: iso(p.date) })),
    };
  }

  /* ───────────── Création / modification ───────────── */

  async create(ctx: Ctx, type: DocType, input: DocInput, sourceId?: string, tx?: Tx): Promise<{ id: string; number: string }> {
    const run = async (t: Tx) => {
      const tenant = await t.tenant.findUniqueOrThrow({ where: { id: ctx.tenantId } });
      await this.checkParty(t, ctx, type, input);
      const lines = await this.checkLines(t, ctx, input.lines);
      const date = day(input.date, today());
      const dueDate = input.dueDate ? day(input.dueDate)
        : type === 'FACTURE' || type === 'FA' ? addDays(date, tenant.paymentDays)
        : type === 'DEVIS' ? addDays(date, tenant.quoteDays) : null;
      const warehouseId = input.warehouseId ? (await this.stock.warehouse(t, ctx.tenantId, input.warehouseId)).id : null;
      const projectId = await this.checkProject(t, ctx, input.projectId);
      const number = await this.nextNumber(t, ctx.tenantId, type, date);
      const doc = await t.document.create({
        data: {
          tenantId: ctx.tenantId, type, number, status: INITIAL[type], date, dueDate, projectId, payMethod: type === 'FACTURE' ? input.payMethod ?? null : null,
          clientId: isSupplierDoc(type) ? null : input.clientId, supplierId: isSupplierDoc(type) ? input.supplierId : null, warehouseId,
          subject: input.subject?.trim() || null, reference: input.reference?.trim() || null, notes: input.notes?.trim() || null, sourceId: sourceId ?? null, createdById: ctx.userId,
          ...computeTotals(lines),
          lines: { create: lines.map((l, i) => ({ ...this.lineData(l), position: i })) },
        },
      });
      // Facture directe (sans bon de livraison) : les articles sortent du stock à l'émission.
      if (type === 'FACTURE' && !(await this.fromDelivery(t, sourceId))) await this.applyStock(t, ctx, doc.id, -1, `Facture ${number}`);
      // Avoir : les articles reviennent en stock.
      if (type === 'AVOIR') await this.applyStock(t, ctx, doc.id, +1, `Avoir ${number}`);
      // Bon de réception : entrée en stock immédiate ; facture d'achat directe (sans réception) : idem.
      if (type === 'BR') await this.applyStock(t, ctx, doc.id, +1, `Réception ${number}`);
      if (type === 'FA' && !(await this.fromReception(t, sourceId))) await this.applyStock(t, ctx, doc.id, +1, `Facture d'achat ${number}`);
      // Bon de retour fournisseur : la marchandise sort du stock.
      if (type === 'RF') await this.applyStock(t, ctx, doc.id, -1, `Retour fournisseur ${number}`);
      return { id: doc.id, number };
    };
    return tx ? run(tx) : this.prisma.$transaction(run);
  }

  async update(ctx: Ctx, id: string, input: DocInput) {
    return this.prisma.$transaction(async (t) => {
      const d = await this.load(t, ctx, id);
      const editable =
        (d.type === 'DEVIS' && d.status !== 'CONVERTI') || (d.type === 'BL' && d.status === 'PREPARE') ||
        (d.type === 'BC' && (d.status === 'BROUILLON' || d.status === 'COMMANDE')) ||
        (d.type === 'DP' && d.status !== 'CONVERTI') || (d.type === 'BR' && d.status === 'RECU') || d.type === 'RF' ||
        ((d.type === 'FACTURE' || d.type === 'FA') && d.status === 'EMISE' && d.paidAmount === 0);
      if (!editable) throw bad(`${DOC_LABEL[d.type]} ${d.number} n'est plus modifiable (statut ou paiements)`);
      await this.checkParty(t, ctx, d.type, input);
      const lines = await this.checkLines(t, ctx, input.lines);
      const reapply = d.stockApplied;
      if (reapply) await this.unapply(t, ctx, d, `Modification ${d.number} (annulation des lignes précédentes)`);
      await t.documentLine.deleteMany({ where: { documentId: d.id } });
      await t.document.update({
        where: { id: d.id },
        data: {
          ...(isSupplierDoc(d.type) ? { supplierId: input.supplierId } : { clientId: input.clientId }),
          ...(input.warehouseId !== undefined && { warehouseId: input.warehouseId ? (await this.stock.warehouse(t, ctx.tenantId, input.warehouseId)).id : null }),
          date: input.date ? day(input.date) : d.date,
          dueDate: input.dueDate === undefined ? d.dueDate : input.dueDate ? day(input.dueDate) : null,
          subject: input.subject?.trim() || null, notes: input.notes?.trim() || null,
          ...(input.reference !== undefined && { reference: input.reference?.trim() || null }),
          ...(d.type === 'FACTURE' && input.payMethod !== undefined && { payMethod: input.payMethod }),
          ...(input.projectId !== undefined && { projectId: await this.checkProject(t, ctx, input.projectId) }),
          ...computeTotals(lines),
          lines: { create: lines.map((l, i) => ({ ...this.lineData(l), position: i })) },
        },
      });
      if (reapply) await this.applyStock(t, ctx, d.id, INBOUND.includes(d.type) ? +1 : -1, `Modification ${d.number}`);
      return { id: d.id, number: d.number };
    });
  }

  async setStatus(ctx: Ctx, id: string, status: string) {
    return this.prisma.$transaction(async (t) => {
      const d = await this.load(t, ctx, id);
      const allowed = TRANSITIONS[d.type]?.[d.status] ?? [];
      if (!allowed.includes(status)) throw bad(`Passage de « ${d.status} » à « ${status} » impossible pour ${d.number}`);
      if (d.type === 'BL') {
        if (status === 'LIVRE') await this.applyStock(t, ctx, d.id, -1, `Livraison ${d.number}`);
        if (d.status === 'LIVRE') await this.applyStock(t, ctx, d.id, +1, `Retour ${d.number}`);
      }
      if (d.type === 'BC') {
        if (d.status === 'RECU') {
          if (d.paidAmount > 0) throw bad('Commande déjà réglée : supprimez d\'abord les paiements');
          const kids = await t.document.count({ where: { sourceId: d.id, tenantId: ctx.tenantId } });
          if (kids) throw bad('Commande déjà réceptionnée ou facturée : supprimez d\'abord le bon de réception ou la facture');
          // Ancienne réception directe (sans bon de réception) : le stock est retiré.
          await this.applyStock(t, ctx, d.id, -1, `Annulation réception ${d.number}`);
        }
        if (status === 'ANNULE' && d.paidAmount > 0) throw bad('Commande déjà réglée : supprimez d\'abord les paiements');
      }
      if (d.type === 'BR') {
        if (status === 'ANNULE') await this.applyStock(t, ctx, d.id, -1, `Annulation réception ${d.number}`);
        if (status === 'RECU') await this.applyStock(t, ctx, d.id, +1, `Réception ${d.number}`);
      }
      await t.document.update({ where: { id: d.id }, data: { status } });
      return { id: d.id, number: d.number, status };
    });
  }

  /** Ventes : devis → BL ou facture, BL → facture. Achats : demande de prix → commande → réception → facture d'achat → retour. */
  async convert(ctx: Ctx, id: string, target: DocType, date?: string) {
    return this.prisma.$transaction(async (t) => {
      const d = await this.load(t, ctx, id, true);
      if (!CONVERSIONS[d.type]?.includes(target)) throw bad(`Conversion ${DOC_LABEL[d.type]} → ${DOC_LABEL[target]} impossible`);
      if ((d.type === 'DEVIS' || d.type === 'DP') && (d.status === 'CONVERTI' || d.status === 'REFUSE')) throw bad(`${DOC_LABEL[d.type]} ${d.number} ${d.status === 'CONVERTI' ? 'déjà converti(e)' : 'refusé(e)'}`);
      if (d.type === 'BL' && (d.status === 'FACTURE' || d.status === 'ANNULE')) throw bad(`Le bon ${d.number} est ${d.status === 'FACTURE' ? 'déjà facturé' : 'annulé'}`);
      if (d.type === 'BC' && d.status !== 'COMMANDE') throw bad(d.status === 'RECU' ? `La commande ${d.number} est déjà réceptionnée` : `Validez d'abord la commande ${d.number}`);
      if (d.type === 'BR' && d.status !== 'RECU') throw bad(`Le bon ${d.number} est ${d.status === 'FACTURE' ? 'déjà facturé' : 'annulé'}`);
      if (d.type === 'FA' && d.status === 'ANNULEE') throw bad(`La facture ${d.number} est annulée`);
      const sup = isSupplierDoc(d.type);
      const created = await this.create(ctx, target, {
        ...(sup ? { supplierId: d.supplierId } : { clientId: d.clientId }), date,
        subject: target === 'RF' ? `Retour sur ${DOC_LABEL[d.type].toLowerCase()} ${d.number}` : d.subject, reference: d.reference, notes: d.notes, warehouseId: d.warehouseId, projectId: d.projectId,
        lines: d.lines.map((l) => ({ productId: l.productId, designation: l.designation, qty: num(l.qty), unitPrice: l.unitPrice, discount: num(l.discount), tvaRate: l.tvaRate })),
      }, d.id, t);
      if (d.type === 'BL' && d.status === 'PREPARE') {
        // Facturer un bon encore « préparé » vaut livraison : la marchandise sort du stock à ce moment.
        await this.applyStock(t, ctx, d.id, -1, `Livraison ${d.number}`);
      }
      const next: Partial<Record<DocType, string>> = { DEVIS: 'CONVERTI', DP: 'CONVERTI', BL: 'FACTURE', BC: 'RECU', BR: 'FACTURE' };
      if (next[d.type]) await t.document.update({ where: { id: d.id }, data: { status: next[d.type] } });
      return created;
    });
  }

  /** Annule une facture : crée l'avoir correspondant (numérotation continue, rien n'est supprimé). */
  async cancelInvoice(ctx: Ctx, id: string) {
    return this.prisma.$transaction(async (t) => {
      const d = await this.load(t, ctx, id, true);
      if (d.type === 'FA') return this.cancelPurchase(t, ctx, d);
      if (d.type !== 'FACTURE') throw bad('Seule une facture peut être annulée par avoir');
      if (d.status === 'ANNULEE') throw bad(`La facture ${d.number} est déjà annulée`);
      if (d.paidAmount > 0) throw bad('Facture déjà (partiellement) payée : supprimez d\'abord les paiements ou remboursez le client');
      const fromBL = await this.fromDelivery(t, d.sourceId);
      let avoir: { id: string; number: string };
      if (fromBL) {
        // Facture issue d'un BL : la marchandise a bien été livrée, le stock ne bouge pas ; le BL redevient « livré ».
        avoir = await this.createRaw(t, ctx, d, 'AVOIR');
        await t.document.update({ where: { id: d.sourceId! }, data: { status: 'LIVRE' } });
      } else {
        avoir = await this.create(ctx, 'AVOIR', {
          clientId: d.clientId, projectId: d.projectId, subject: `Annulation de la facture ${d.number}`,
          lines: d.lines.map((l) => ({ productId: l.productId, designation: l.designation, qty: num(l.qty), unitPrice: l.unitPrice, discount: num(l.discount), tvaRate: l.tvaRate })),
        }, d.id, t);
      }
      await t.document.update({ where: { id: d.id }, data: { status: 'ANNULEE' } });
      return avoir;
    });
  }

  /** Annule une facture d'achat : la marchandise ressort si elle était entrée avec la facture ; le bon de réception redevient « reçu ». */
  private async cancelPurchase(t: Tx, ctx: Ctx, d: Prisma.DocumentGetPayload<{ include: { lines: true } }>) {
    if (d.status === 'ANNULEE') throw bad(`La facture ${d.number} est déjà annulée`);
    if (d.paidAmount > 0) throw bad('Facture déjà (partiellement) réglée : supprimez d\'abord les règlements');
    if (await t.document.count({ where: { sourceId: d.id, tenantId: ctx.tenantId, type: 'RF' } })) throw bad('Des bons de retour sont liés à cette facture : supprimez-les d\'abord');
    if (d.stockApplied) await this.applyStock(t, ctx, d.id, -1, `Annulation facture d'achat ${d.number}`);
    if (d.sourceId) {
      await t.document.updateMany({ where: { id: d.sourceId, tenantId: ctx.tenantId, type: 'BR' }, data: { status: 'RECU' } });
      await t.document.updateMany({ where: { id: d.sourceId, tenantId: ctx.tenantId, type: 'BC' }, data: { status: 'COMMANDE' } });
    }
    await t.document.update({ where: { id: d.id }, data: { status: 'ANNULEE' } });
    return { id: d.id, number: d.number };
  }

  /** Avoir sans mouvement de stock (annulation d'une facture issue d'un BL). */
  private async createRaw(t: Tx, ctx: Ctx, d: Prisma.DocumentGetPayload<{ include: { lines: true } }>, type: DocType) {
    const date = today();
    const number = await this.nextNumber(t, ctx.tenantId, type, date);
    const doc = await t.document.create({
      data: {
        tenantId: ctx.tenantId, type, number, status: INITIAL[type], date, clientId: d.clientId, projectId: d.projectId, subject: `Annulation de la facture ${d.number}`,
        sourceId: d.id, createdById: ctx.userId, totalHT: d.totalHT, totalTVA: d.totalTVA, totalTTC: d.totalTTC,
        lines: { create: d.lines.map((l, i) => ({ productId: l.productId, designation: l.designation, qty: l.qty, unitPrice: l.unitPrice, discount: l.discount, tvaRate: l.tvaRate, totalHT: l.totalHT, position: i })) },
      },
    });
    return { id: doc.id, number };
  }

  async remove(ctx: Ctx, id: string) {
    return this.prisma.$transaction(async (t) => {
      const d = await this.load(t, ctx, id);
      if (d.type === 'AVOIR') throw bad('Un avoir ne se supprime pas');
      const invoice = d.type === 'FACTURE' || d.type === 'FA';
      if (invoice && ctx.role !== 'ADMIN') throw new ForbiddenException('Seul l\'administrateur peut supprimer une facture');
      // Facture : supprimable par l'administrateur dans tous les états. Ses paiements partent avec elle (cascade),
      // et les avoirs / bons de retour qui en découlent sont supprimés aussi (stock rétabli).
      if (!invoice && d.paidAmount > 0) throw bad('Document réglé : supprimez d\'abord les paiements');
      if (invoice) {
        const children = await t.document.findMany({ where: { sourceId: d.id, tenantId: ctx.tenantId }, orderBy: { number: 'desc' } });
        for (const c of children) {
          if (c.stockApplied) await this.unapply(t, ctx, c, `Suppression ${c.number} (facture ${d.number} supprimée)`);
          await t.document.delete({ where: { id: c.id } });
          await this.releaseNumber(t, ctx, c);
        }
      }
      if (d.type === 'BL' && d.status === 'FACTURE') throw bad('Bon déjà facturé');
      if ((d.type === 'DEVIS' || d.type === 'DP') && d.status === 'CONVERTI') throw bad(`${DOC_LABEL[d.type]} déjà converti(e)`);
      if (d.type === 'BR' && d.status === 'FACTURE') throw bad('Bon déjà facturé');
      if (d.type === 'BC' && (await t.document.count({ where: { sourceId: d.id, tenantId: ctx.tenantId } }))) throw bad('Commande déjà réceptionnée ou facturée');
      if (d.stockApplied) await this.unapply(t, ctx, d, `Suppression ${d.number}`);
      // Le document d'origine redevient disponible (commande ← réception supprimée).
      if (d.type === 'BR' && d.sourceId) await t.document.updateMany({ where: { id: d.sourceId, tenantId: ctx.tenantId, type: 'BC', status: 'RECU' }, data: { status: 'COMMANDE' } });
      // Facture supprimée : le document d'origine redevient facturable.
      if (invoice && d.sourceId) {
        const back: Partial<Record<DocType, string>> = d.type === 'FACTURE' ? { DEVIS: 'ACCEPTE', BL: 'LIVRE' } : { BR: 'RECU', BC: 'COMMANDE' };
        const src = await t.document.findFirst({ where: { id: d.sourceId, tenantId: ctx.tenantId }, select: { type: true } });
        if (src && back[src.type]) await t.document.update({ where: { id: d.sourceId }, data: { status: back[src.type] } });
      }
      await t.document.delete({ where: { id: d.id } });
      // Si c'était la dernière facture numérotée, son numéro est réutilisé : pas de trou dans la numérotation.
      if (invoice) await this.releaseNumber(t, ctx, d);
      return { number: d.number };
    });
  }

  /** Document supprimé : si c'était le dernier numéro attribué, il sera réutilisé (pas de trou dans la numérotation). */
  private async releaseNumber(t: Tx, ctx: Ctx, d: { type: DocType; number: string; date: Date }) {
    const key = `${d.type}-${d.date.getUTCFullYear()}`;
    const n = Number(d.number.split('-').pop());
    await t.counter.updateMany({ where: { tenantId: ctx.tenantId, key, value: n }, data: { value: { decrement: 1 } } });
  }

  /* ───────────── Paiements ───────────── */

  async addPayment(ctx: Ctx, id: string, p: { date?: string; amount: number; method: PayMethod; reference?: string | null; note?: string | null }) {
    return this.prisma.$transaction(async (t) => {
      const d = await this.load(t, ctx, id);
      if (!(d.type === 'FACTURE' || d.type === 'FA' || (d.type === 'BC' && d.stockApplied))) throw bad('Paiement possible uniquement sur une facture (client ou fournisseur)');
      if (d.status === 'ANNULEE' || d.status === 'ANNULE') throw bad('Document annulé');
      if (!Number.isInteger(p.amount) || p.amount <= 0) throw bad('Montant invalide');
      const rest = d.totalTTC - d.paidAmount;
      if (p.amount > rest) throw bad(`Le montant dépasse le reste à payer (${fmtDH(rest)})`);
      await t.payment.create({
        data: { tenantId: ctx.tenantId, documentId: d.id, date: day(p.date, today()), amount: p.amount, method: p.method, reference: p.reference?.trim() || null, note: p.note?.trim() || null },
      });
      const updated = await t.document.update({ where: { id: d.id }, data: { paidAmount: { increment: p.amount } } });
      return { number: d.number, type: d.type, paid: updated.paidAmount, total: updated.totalTTC };
    });
  }

  async paymentDoc(ctx: Ctx, paymentId: string) {
    const p = await this.prisma.payment.findFirst({ where: { id: paymentId, tenantId: ctx.tenantId }, include: { document: { select: { type: true, number: true } } } });
    if (!p) throw notFound('Paiement introuvable');
    return { type: p.document.type, number: p.document.number, amount: p.amount };
  }

  async removePayment(ctx: Ctx, paymentId: string) {
    return this.prisma.$transaction(async (t) => {
      const p = await t.payment.findFirst({ where: { id: paymentId, tenantId: ctx.tenantId } });
      if (!p) throw notFound('Paiement introuvable');
      await t.payment.delete({ where: { id: p.id } });
      await t.document.update({ where: { id: p.documentId }, data: { paidAmount: { decrement: p.amount } } });
      return p;
    });
  }

  /* ───────────── Outils internes ───────────── */

  private async load(t: Tx, ctx: Ctx, id: string, withLines = false) {
    const d = await t.document.findFirst({ where: { id, tenantId: ctx.tenantId }, include: { lines: withLines } });
    if (!d) throw notFound('Document introuvable');
    return d as Prisma.DocumentGetPayload<{ include: { lines: true } }>;
  }

  private async fromReception(t: Tx, sourceId: string | null | undefined) {
    if (!sourceId) return false;
    const s = await t.document.findUnique({ where: { id: sourceId }, select: { type: true } });
    return s?.type === 'BR';
  }

  /** Retire l'effet sur le stock d'un document (entrée annulée = sortie, et inversement). */
  private unapply(t: Tx, ctx: Ctx, d: { id: string; type: DocType }, reason: string) {
    return this.applyStock(t, ctx, d.id, INBOUND.includes(d.type) ? -1 : +1, reason);
  }

  private async fromDelivery(t: Tx, sourceId: string | null | undefined) {
    if (!sourceId) return false;
    const s = await t.document.findUnique({ where: { id: sourceId }, select: { type: true } });
    return s?.type === 'BL';
  }

  private async checkParty(t: Tx, ctx: Ctx, type: DocType, input: DocInput) {
    if (isSupplierDoc(type)) {
      if (!input.supplierId || !(await t.supplier.findFirst({ where: { id: input.supplierId, tenantId: ctx.tenantId }, select: { id: true } }))) throw bad('Choisissez un fournisseur');
    } else if (!input.clientId || !(await t.client.findFirst({ where: { id: input.clientId, tenantId: ctx.tenantId }, select: { id: true } }))) {
      throw bad('Choisissez un client');
    }
  }

  private async checkLines(t: Tx, ctx: Ctx, lines: LineInput[]) {
    if (!lines?.length) throw bad('Ajoutez au moins une ligne');
    const ids = [...new Set(lines.map((l) => l.productId).filter((x): x is string => !!x))];
    if (ids.length) {
      const found = await t.product.count({ where: { id: { in: ids }, tenantId: ctx.tenantId } });
      if (found !== ids.length) throw bad('Article introuvable dans votre catalogue');
    }
    return lines.map((l, i) => {
      if (!l.designation?.trim()) throw bad(`Ligne ${i + 1} : désignation manquante`);
      if (!(l.qty > 0)) throw bad(`Ligne ${i + 1} : quantité invalide`);
      if (!Number.isInteger(l.unitPrice) || l.unitPrice < 0) throw bad(`Ligne ${i + 1} : prix invalide`);
      if (![0, 7, 10, 14, 20].includes(l.tvaRate)) throw bad(`Ligne ${i + 1} : taux de TVA invalide`);
      const discount = l.discount ?? 0;
      if (discount < 0 || discount > 100) throw bad(`Ligne ${i + 1} : remise invalide`);
      return { ...l, designation: l.designation.trim().slice(0, 255), qty: Math.round(l.qty * 1000) / 1000, discount, productId: l.productId || null };
    });
  }

  private lineData(l: LineInput) {
    return { productId: l.productId || null, designation: l.designation, qty: l.qty, unitPrice: l.unitPrice, discount: l.discount ?? 0, tvaRate: l.tvaRate, totalHT: lineHT(l) };
  }

  /** Numéro suivant par type et par année : FAC-2026-001… (compteur verrouillé dans la transaction). */
  /** Projet de rattachement : doit appartenir à l'entreprise. */
  private async checkProject(t: Tx, ctx: Ctx, projectId?: string | null) {
    if (!projectId) return null;
    if (!(await t.project.findFirst({ where: { id: projectId, tenantId: ctx.tenantId }, select: { id: true } }))) throw bad('Projet introuvable');
    return projectId;
  }

  private async nextNumber(t: Tx, tenantId: string, type: DocType, date: Date) {
    const year = date.getUTCFullYear();
    const key = `${type}-${year}`;
    await t.counter.upsert({ where: { tenantId_key: { tenantId, key } }, create: { tenantId, key, value: 0 }, update: {} });
    const c = await t.counter.update({ where: { tenantId_key: { tenantId, key } }, data: { value: { increment: 1 } } });
    return `${PREFIX[type]}-${year}-${String(c.value).padStart(3, '0')}`;
  }

  /**
   * Mouvemente le stock des articles (hors prestations) d'un document : sign = -1 sortie, +1 entrée.
   * Le drapeau stockApplied indique si les quantités du document sont actuellement déduites/ajoutées.
   */
  private async applyStock(t: Tx, ctx: Ctx, documentId: string, sign: 1 | -1, reason: string) {
    const doc = await t.document.findUniqueOrThrow({ where: { id: documentId }, include: { lines: { include: { product: true } } } });
    // Entrée (achat, avoir) ou sortie (vente, retour fournisseur) « appliquée » ; l'opération inverse retire l'application.
    const applying = INBOUND.includes(doc.type) ? sign === 1 : sign === -1;
    if (applying === doc.stockApplied) return;
    for (const l of doc.lines) {
      if (!l.product || l.product.isService) continue;
      await this.stock.move(t, ctx, { productId: l.product.id, warehouseId: doc.warehouseId, delta: num(l.qty) * sign, kind: sign > 0 ? 'IN' : 'OUT', reason, documentId: doc.id });
    }
    await t.document.update({ where: { id: doc.id }, data: { stockApplied: applying } });
  }
}
