import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import type { DocType } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { type Ctx, Perm, TenantCtx } from '../common/decorators';
import { bad, notFound } from '../common/http';
import { iso, today } from '../common/util';
import { PrismaService } from '../prisma.service';
import { ActivityService } from './activity.service';
import { payStatus, PURCHASE_WHERE } from './documents.service';

const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
const DEFAULT_CATS = ['Loyer', 'Salaires', 'Services', 'Transport', 'Énergie', 'Télécom', 'Impôts et taxes', 'Banque', 'Marketing', 'Fournitures', 'Autres'];

class CategoryDto { @trim() @IsString() @MinLength(1, { message: 'Le nom est obligatoire' }) @MaxLength(60) name: string; }
class PartyQuery { @IsOptional() @IsString() partyId?: string; }

/** Catégories de dépenses (renommer une catégorie met à jour ses dépenses). */
@Controller('expense-categories')
export class ExpenseCategoriesController {
  constructor(private prisma: PrismaService, private activity: ActivityService) {}

  @Perm('depenses') @Get()
  async list(@TenantCtx() ctx: Ctx) {
    const tenantId = ctx.tenantId;
    if (!(await this.prisma.expenseCategory.count({ where: { tenantId } }))) {
      await this.prisma.expenseCategory.createMany({ data: DEFAULT_CATS.map((name) => ({ tenantId, name })), skipDuplicates: true });
    }
    // Une catégorie utilisée par une dépense mais absente de la liste y est ajoutée.
    const used = await this.prisma.expense.groupBy({ by: ['category'], where: { tenantId }, _sum: { amount: true }, _count: true });
    const cats = await this.prisma.expenseCategory.findMany({ where: { tenantId }, orderBy: { name: 'asc' } });
    const missing = used.filter((u) => !cats.some((c) => c.name === u.category));
    if (missing.length) {
      await this.prisma.expenseCategory.createMany({ data: missing.map((m) => ({ tenantId, name: m.category })), skipDuplicates: true });
      cats.push(...(await this.prisma.expenseCategory.findMany({ where: { tenantId, name: { in: missing.map((m) => m.category) } } })));
    }
    const by = new Map(used.map((u) => [u.category, u]));
    return {
      data: cats.sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ id: c.id, name: c.name, count: by.get(c.name)?._count ?? 0, total: by.get(c.name)?._sum.amount ?? 0 })),
    };
  }

  @Perm('depenses', 'write') @Post()
  async create(@TenantCtx() ctx: Ctx, @Body() dto: CategoryDto) {
    if (await this.prisma.expenseCategory.findFirst({ where: { tenantId: ctx.tenantId, name: dto.name } })) throw bad('Cette catégorie existe déjà');
    const c = await this.prisma.expenseCategory.create({ data: { tenantId: ctx.tenantId, name: dto.name } });
    await this.activity.log(ctx, 'depense', 'Catégorie de dépense ajoutée', c.name);
    return { data: c };
  }

  @Perm('depenses', 'write') @Patch(':id')
  async rename(@TenantCtx() ctx: Ctx, @Param('id') id: string, @Body() dto: CategoryDto) {
    return {
      data: await this.prisma.$transaction(async (t) => {
        const c = await t.expenseCategory.findFirst({ where: { id, tenantId: ctx.tenantId } });
        if (!c) throw notFound('Catégorie introuvable');
        if (await t.expenseCategory.findFirst({ where: { tenantId: ctx.tenantId, name: dto.name, id: { not: id } } })) throw bad('Cette catégorie existe déjà');
        await t.expense.updateMany({ where: { tenantId: ctx.tenantId, category: c.name }, data: { category: dto.name } });
        return t.expenseCategory.update({ where: { id }, data: { name: dto.name } });
      }),
    };
  }

  @Perm('depenses', 'write') @Delete(':id') @HttpCode(204)
  async remove(@TenantCtx() ctx: Ctx, @Param('id') id: string) {
    const c = await this.prisma.expenseCategory.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!c) throw notFound('Catégorie introuvable');
    const n = await this.prisma.expense.count({ where: { tenantId: ctx.tenantId, category: c.name } });
    if (n) throw bad(`${n} dépense${n > 1 ? 's utilisent' : ' utilise'} cette catégorie : renommez-la ou reclassez ces dépenses`);
    await this.prisma.expenseCategory.delete({ where: { id } });
  }
}

type Open = { date: Date; dueDate: Date | null; totalTTC: number; paidAmount: number; type: DocType; status: string; party: { id: string; name: string; phone?: string | null; city?: string | null } | null };

/** Crédits : ce que les clients doivent (factures) et ce qui reste dû aux fournisseurs (factures d'achat). */
@Controller('credits')
export class CreditsController {
  constructor(private prisma: PrismaService) {}

  @Perm('factures') @Get('clients')
  async clients(@TenantCtx() ctx: Ctx) {
    const docs = await this.prisma.document.findMany({ where: { tenantId: ctx.tenantId, type: 'FACTURE', status: { not: 'ANNULEE' } }, include: { client: { select: { id: true, name: true, phone: true, city: true } } } });
    return { data: this.group(docs.map((d) => ({ ...d, party: d.client }))) };
  }

  @Perm('achats') @Get('fournisseurs')
  async suppliers(@TenantCtx() ctx: Ctx) {
    const docs = await this.prisma.document.findMany({ where: { tenantId: ctx.tenantId, ...PURCHASE_WHERE }, include: { supplier: { select: { id: true, name: true, phone: true, city: true } } } });
    return { data: this.group(docs.map((d) => ({ ...d, party: d.supplier }))) };
  }

  /** Factures clients non soldées, une ligne par facture (crédit client en détail). */
  @Perm('factures') @Get('clients/detail')
  async detail(@TenantCtx() ctx: Ctx, @Query() { partyId }: PartyQuery) {
    const docs = await this.prisma.document.findMany({
      where: { tenantId: ctx.tenantId, type: 'FACTURE', status: { not: 'ANNULEE' }, ...(partyId && { clientId: partyId }) },
      include: { client: { select: { id: true, name: true, phone: true } } }, orderBy: [{ dueDate: 'asc' }, { date: 'asc' }],
    });
    const t = today().getTime();
    return {
      data: docs.filter((d) => d.paidAmount < d.totalTTC).map((d) => ({
        id: d.id, number: d.number, date: iso(d.date), dueDate: iso(d.dueDate), client: d.client, totalTTC: d.totalTTC, paidAmount: d.paidAmount,
        rest: d.totalTTC - d.paidAmount, displayStatus: payStatus(d), late: d.dueDate && d.dueDate.getTime() < t ? Math.floor((t - d.dueDate.getTime()) / 86_400_000) : 0,
      })),
    };
  }

  private group(docs: Open[]) {
    const m = new Map<string, { id: string; name: string; phone: string | null; city: string | null; invoices: number; open: number; total: number; paid: number; rest: number; overdue: number; oldestDue: string | null }>();
    for (const d of docs) {
      if (!d.party) continue;
      const r = m.get(d.party.id) ?? { id: d.party.id, name: d.party.name, phone: d.party.phone ?? null, city: d.party.city ?? null, invoices: 0, open: 0, total: 0, paid: 0, rest: 0, overdue: 0, oldestDue: null };
      const rest = d.totalTTC - d.paidAmount;
      r.invoices++; r.total += d.totalTTC; r.paid += d.paidAmount; r.rest += rest;
      if (rest > 0) {
        r.open++;
        if (payStatus(d) === 'EN_RETARD') r.overdue += rest;
        const due = iso(d.dueDate ?? d.date)!;
        if (!r.oldestDue || due < r.oldestDue) r.oldestDue = due;
      }
      m.set(d.party.id, r);
    }
    return [...m.values()].sort((a, b) => b.rest - a.rest || a.name.localeCompare(b.name));
  }
}
