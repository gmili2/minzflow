import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { type Ctx, Perm, TenantCtx } from '../common/decorators';
import { bad, notFound } from '../common/http';
import { Prisma } from '@prisma/client';
import { iso } from '../common/util';
import { PrismaService } from '../prisma.service';
import { ActivityService } from './activity.service';
import { payStatus, PURCHASE_WHERE } from './documents.service';

const emptyToNull = () => Transform(({ value }) => (typeof value === 'string' ? (value.trim() || null) : value));

class PartyDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MinLength(1, { message: 'Le nom est obligatoire' }) @MaxLength(160) name: string;
  @IsOptional() @emptyToNull() @IsString() @MaxLength(80) category?: string | null;
  @IsOptional() @emptyToNull() @IsString() @MaxLength(30) ice?: string | null;
  @IsOptional() @emptyToNull() @IsString() @MaxLength(120) contact?: string | null;
  @IsOptional() @emptyToNull() @IsString() @MaxLength(80) city?: string | null;
  @IsOptional() @emptyToNull() @IsString() @MaxLength(255) address?: string | null;
  @IsOptional() @emptyToNull() @ValidateIf((_, v) => v != null) @IsEmail({}, { message: 'Email invalide' }) email?: string | null;
  @IsOptional() @emptyToNull() @IsString() @MaxLength(40) phone?: string | null;
  @IsOptional() @emptyToNull() @IsString() @MaxLength(4000) notes?: string | null;
}

/** Client : en plus, le commercial qui le suit et son état (textes libres). */
class ClientDto extends PartyDto {
  @IsOptional() @emptyToNull() @IsString() @MaxLength(120) salesRep?: string | null;
  @IsOptional() @emptyToNull() @IsString() @MaxLength(60) status?: string | null;
}

/** Ligne d'import (fichier Excel / CSV). Les champs trop longs sont coupés côté navigateur. */
class ImportRow {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MinLength(1, { message: 'Nom manquant' }) @MaxLength(160) name: string;
  @IsOptional() @emptyToNull() @IsString() @MaxLength(120) contact?: string | null;
  @IsOptional() @emptyToNull() @IsString() @MaxLength(80) city?: string | null;
  @IsOptional() @emptyToNull() @IsString() @MaxLength(40) phone?: string | null;
  @IsOptional() @emptyToNull() @IsString() @MaxLength(254) email?: string | null;
  @IsOptional() @emptyToNull() @IsString() @MaxLength(255) address?: string | null;
  @IsOptional() @emptyToNull() @IsString() @MaxLength(30) ice?: string | null;
  @IsOptional() @emptyToNull() @IsString() @MaxLength(120) salesRep?: string | null;
  @IsOptional() @emptyToNull() @IsString() @MaxLength(60) status?: string | null;
  @IsOptional() @emptyToNull() @IsString() @MaxLength(4000) notes?: string | null;
}
class ImportDto {
  @IsArray() @ArrayMinSize(1, { message: 'Le fichier ne contient aucune ligne' }) @ArrayMaxSize(5000, { message: '5 000 lignes maximum par import' })
  @ValidateNested({ each: true }) @Type(() => ImportRow) rows: ImportRow[];
  /** Doublons (même téléphone, ou même nom dans la même ville) : ignorer ou mettre à jour la fiche existante. */
  @IsIn(['skip', 'update']) mode: 'skip' | 'update';
}

/** Clés de rapprochement d'un client : 9 derniers chiffres du téléphone, ou nom + ville normalisés. */
const fold = (s: string | null | undefined) => (s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const phoneKey = (s: string | null | undefined) => { const d = (s ?? '').replace(/\D/g, ''); return d.length >= 9 ? 'p:' + d.slice(-9) : null; };
const nameKey = (name: string, city: string | null | undefined) => 'n:' + fold(name) + '|' + fold(city);

class SearchQuery { @IsOptional() @IsString() @MaxLength(100) q?: string; }

@Controller('clients')
export class ClientsController {
  constructor(private prisma: PrismaService, private activity: ActivityService) {}

  @Perm('clients') @Get()
  async list(@TenantCtx() ctx: Ctx, @Query() { q }: SearchQuery) {
    const clients = await this.prisma.client.findMany({
      where: { tenantId: ctx.tenantId, ...(q && { OR: [{ name: { contains: q } }, { city: { contains: q } }, { email: { contains: q } }, { phone: { contains: q } }] }) },
      orderBy: { name: 'asc' },
    });
    // Chiffre d'affaires et reste dû par client (factures non annulées).
    const agg = await this.prisma.document.groupBy({
      by: ['clientId'], where: { tenantId: ctx.tenantId, type: 'FACTURE', status: { not: 'ANNULEE' } }, _sum: { totalTTC: true, paidAmount: true }, _count: true,
    });
    const m = new Map(agg.map((a) => [a.clientId, a]));
    return {
      data: clients.map((c) => {
        const a = m.get(c.id);
        return { ...c, invoiced: a?._sum.totalTTC ?? 0, due: (a?._sum.totalTTC ?? 0) - (a?._sum.paidAmount ?? 0), invoices: a?._count ?? 0 };
      }),
    };
  }

  /** Valeurs déjà utilisées (suggestions des champs Commercial et État). */
  @Perm('clients') @Get('values')
  async values(@TenantCtx() ctx: Ctx) {
    const rows = await this.prisma.client.findMany({ where: { tenantId: ctx.tenantId }, select: { salesRep: true, status: true } });
    const uniq = (k: 'salesRep' | 'status') => [...new Set(rows.map((r) => r[k]).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, 'fr'));
    return { data: { salesReps: uniq('salesRep'), statuses: uniq('status') } };
  }

  /**
   * Import en masse (Excel / CSV converti par le navigateur). Tout ou rien : une transaction.
   * Doublons dans la base ou dans le fichier : même téléphone, ou même nom dans la même ville.
   */
  @Perm('clients', 'write') @Post('import')
  async import(@TenantCtx() ctx: Ctx, @Body() dto: ImportDto) {
    const existing = await this.prisma.client.findMany({ where: { tenantId: ctx.tenantId }, select: { id: true, name: true, city: true, phone: true } });
    const index = new Map<string, string>();
    for (const c of existing) {
      const pk = phoneKey(c.phone); if (pk && !index.has(pk)) index.set(pk, c.id);
      const nk = nameKey(c.name, c.city); if (!index.has(nk)) index.set(nk, c.id);
    }
    const seen = new Set<string>();
    const toCreate: Prisma.ClientCreateManyInput[] = [];
    const toUpdate = new Map<string, ImportRow>();
    let skipped = 0;
    for (const r of dto.rows) {
      const keys = [phoneKey(r.phone), nameKey(r.name, r.city)].filter(Boolean) as string[];
      if (keys.some((k) => seen.has(k))) { skipped++; continue; } // doublon à l'intérieur du fichier : 1re ligne gardée
      keys.forEach((k) => seen.add(k));
      const match = keys.map((k) => index.get(k)).find(Boolean);
      const data = {
        name: r.name, contact: r.contact ?? null, city: r.city ?? null, phone: r.phone ?? null, email: r.email ?? null, address: r.address ?? null,
        ice: r.ice ?? null, salesRep: r.salesRep ?? null, status: r.status ?? null, notes: r.notes ?? null,
      };
      if (!match) toCreate.push({ ...data, tenantId: ctx.tenantId });
      else if (dto.mode === 'update' && !toUpdate.has(match)) toUpdate.set(match, r);
      else skipped++;
    }
    await this.prisma.$transaction(async (t) => {
      if (toCreate.length) await t.client.createMany({ data: toCreate });
      // Mise à jour : seules les colonnes remplies dans le fichier remplacent la fiche (les vides ne l'effacent pas).
      for (const [id, r] of toUpdate) {
        const data = Object.fromEntries(Object.entries({ ...r }).filter(([, v]) => v != null && v !== ''));
        await t.client.update({ where: { id }, data });
      }
    }, { timeout: 60_000 });
    await this.activity.log(ctx, 'client', 'Import de clients', `${toCreate.length} ajouté(s), ${toUpdate.size} mis à jour, ${skipped} ignoré(s)`);
    return { data: { created: toCreate.length, updated: toUpdate.size, skipped } };
  }

  /** Fiche client : coordonnées, documents et relevé. */
  @Perm('clients') @Get(':id')
  async get(@TenantCtx() ctx: Ctx, @Param('id') id: string) {
    const c = await this.prisma.client.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!c) throw notFound('Client introuvable');
    const docs = await this.prisma.document.findMany({ where: { tenantId: ctx.tenantId, clientId: id }, orderBy: [{ date: 'desc' }, { number: 'desc' }] });
    const invoices = docs.filter((d) => d.type === 'FACTURE' && d.status !== 'ANNULEE');
    return {
      data: {
        ...c,
        invoiced: invoices.reduce((s, d) => s + d.totalTTC, 0),
        paid: invoices.reduce((s, d) => s + d.paidAmount, 0),
        documents: docs.map((d) => ({ id: d.id, type: d.type, number: d.number, date: iso(d.date), dueDate: iso(d.dueDate), totalTTC: d.totalTTC, paidAmount: d.paidAmount, status: d.status, displayStatus: payStatus(d), subject: d.subject })),
      },
    };
  }

  @Perm('clients', 'write') @Post()
  async create(@TenantCtx() ctx: Ctx, @Body() dto: ClientDto) {
    const { category: _c, ...data } = dto;
    const c = await this.prisma.client.create({ data: { ...data, tenantId: ctx.tenantId } });
    await this.activity.log(ctx, 'client', 'Nouveau client ajouté', c.name);
    return { data: c };
  }

  @Perm('clients', 'write') @Patch(':id')
  async update(@TenantCtx() ctx: Ctx, @Param('id') id: string, @Body() dto: ClientDto) {
    const { category: _c, ...data } = dto;
    const { count } = await this.prisma.client.updateMany({ where: { id, tenantId: ctx.tenantId }, data });
    if (!count) throw notFound('Client introuvable');
    return { data: await this.prisma.client.findUnique({ where: { id } }) };
  }

  @Perm('clients', 'write') @Delete(':id') @HttpCode(204)
  async remove(@TenantCtx() ctx: Ctx, @Param('id') id: string) {
    if (await this.prisma.document.count({ where: { tenantId: ctx.tenantId, clientId: id } })) throw bad('Ce client a des documents : il ne peut pas être supprimé');
    const { count } = await this.prisma.client.deleteMany({ where: { id, tenantId: ctx.tenantId } });
    if (!count) throw notFound('Client introuvable');
  }
}

@Controller('suppliers')
export class SuppliersController {
  constructor(private prisma: PrismaService, private activity: ActivityService) {}

  @Perm('fournisseurs') @Get()
  async list(@TenantCtx() ctx: Ctx, @Query() { q }: SearchQuery) {
    const rows = await this.prisma.supplier.findMany({
      where: { tenantId: ctx.tenantId, ...(q && { OR: [{ name: { contains: q } }, { category: { contains: q } }, { email: { contains: q } }] }) },
      orderBy: { name: 'asc' },
    });
    const agg = await this.prisma.document.groupBy({ by: ['supplierId'], where: { tenantId: ctx.tenantId, ...PURCHASE_WHERE }, _sum: { totalTTC: true, paidAmount: true }, _count: true });
    const exp = await this.prisma.expense.groupBy({ by: ['supplierId'], where: { tenantId: ctx.tenantId }, _sum: { amount: true } });
    const m = new Map(agg.map((a) => [a.supplierId, a]));
    const e = new Map(exp.map((a) => [a.supplierId, a._sum.amount ?? 0]));
    return {
      data: rows.map((s) => {
        const a = m.get(s.id);
        return { ...s, purchased: (a?._sum.totalTTC ?? 0) + (e.get(s.id) ?? 0), due: (a?._sum.totalTTC ?? 0) - (a?._sum.paidAmount ?? 0), orders: a?._count ?? 0 };
      }),
    };
  }

  @Perm('fournisseurs') @Get(':id')
  async get(@TenantCtx() ctx: Ctx, @Param('id') id: string) {
    const s = await this.prisma.supplier.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!s) throw notFound('Fournisseur introuvable');
    const [docs, expenses] = await Promise.all([
      this.prisma.document.findMany({ where: { tenantId: ctx.tenantId, supplierId: id }, orderBy: { date: 'desc' } }),
      this.prisma.expense.findMany({ where: { tenantId: ctx.tenantId, supplierId: id }, orderBy: { date: 'desc' } }),
    ]);
    return {
      data: {
        ...s,
        documents: docs.map((d) => ({ id: d.id, type: d.type, number: d.number, date: iso(d.date), totalTTC: d.totalTTC, paidAmount: d.paidAmount, status: d.status, displayStatus: payStatus(d), subject: d.subject, stockApplied: d.stockApplied })),
        expenses: expenses.map((x) => ({ ...x, date: iso(x.date) })),
      },
    };
  }

  @Perm('fournisseurs', 'write') @Post()
  async create(@TenantCtx() ctx: Ctx, @Body() dto: PartyDto) {
    const s = await this.prisma.supplier.create({ data: { ...dto, tenantId: ctx.tenantId } });
    await this.activity.log(ctx, 'client', 'Nouveau fournisseur ajouté', s.name);
    return { data: s };
  }

  @Perm('fournisseurs', 'write') @Patch(':id')
  async update(@TenantCtx() ctx: Ctx, @Param('id') id: string, @Body() dto: PartyDto) {
    const { count } = await this.prisma.supplier.updateMany({ where: { id, tenantId: ctx.tenantId }, data: dto });
    if (!count) throw notFound('Fournisseur introuvable');
    return { data: await this.prisma.supplier.findUnique({ where: { id } }) };
  }

  @Perm('fournisseurs', 'write') @Delete(':id') @HttpCode(204)
  async remove(@TenantCtx() ctx: Ctx, @Param('id') id: string) {
    if (await this.prisma.document.count({ where: { tenantId: ctx.tenantId, supplierId: id } })) throw bad('Ce fournisseur a des commandes : il ne peut pas être supprimé');
    const { count } = await this.prisma.supplier.deleteMany({ where: { id, tenantId: ctx.tenantId } });
    if (!count) throw notFound('Fournisseur introuvable');
  }
}
