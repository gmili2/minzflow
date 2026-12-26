import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { PayMethod, Prisma } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { type Ctx, Perm, TenantCtx } from '../common/decorators';
import { bad, notFound } from '../common/http';
import { day, fmtDH, iso, num, opt, today } from '../common/util';
import { PrismaService } from '../prisma.service';
import { ActivityService } from './activity.service';
import { StockService } from './stock.service';

type Tx = Prisma.TransactionClient;
const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

export const PROJECT_STATUS = ['PREPARATION', 'EN_COURS', 'EN_PAUSE', 'TERMINE', 'ANNULE'] as const;
const TASK_STATUS = ['A_FAIRE', 'EN_COURS', 'FAIT'] as const;
const STATUS_LABEL: Record<string, string> = { PREPARATION: 'En préparation', EN_COURS: 'En cours', EN_PAUSE: 'En pause', TERMINE: 'Terminé', ANNULE: 'Annulé' };

class ProjectDto {
  @trim() @IsString() @MinLength(2, { message: 'Le nom du projet est obligatoire' }) @MaxLength(160) name: string;
  @IsOptional() @IsString() clientId?: string | null;
  @IsOptional() @IsIn(PROJECT_STATUS, { message: 'Statut inconnu' }) status?: string;
  @IsOptional() @IsString() @MaxLength(120) manager?: string | null;
  @IsOptional() @IsString() @MaxLength(160) location?: string | null;
  @IsOptional() @IsString() @MaxLength(5000) description?: string | null;
  @IsOptional() @ValidateIf((_, v) => !!v) @IsString() startDate?: string | null;
  @IsOptional() @ValidateIf((_, v) => !!v) @IsString() endDate?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) contractAmount?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) budgetLabor?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) budgetMaterial?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) budgetOther?: number;
}
class StatusQuery { @IsOptional() @IsString() status?: string; }

class MemberDto {
  @IsOptional() @IsString() employeeId?: string | null;
  @IsOptional() @trim() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(80) role?: string | null;
  @IsIn(['JOUR', 'HEURE'], { message: 'Unité : jour ou heure' }) rateUnit: string;
  @IsInt() @Min(0, { message: 'Coût invalide' }) @Max(100_000_000) rate: number;
}
class TimeDto {
  @IsString() memberId: string;
  @IsOptional() @IsString() date?: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.25, { message: 'Quantité invalide' }) @Max(10_000) qty: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string | null;
}
class MaterialDto {
  @IsOptional() @IsString() date?: string;
  @IsOptional() @IsString() productId?: string | null;
  @IsOptional() @trim() @IsString() @MaxLength(200) designation?: string;
  @IsOptional() @IsString() @MaxLength(12) unit?: string;
  @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001, { message: 'Quantité invalide' }) @Max(10_000_000) qty: number;
  @IsInt() @Min(0, { message: 'Coût invalide' }) @Max(1_000_000_000) unitCost: number;
  @IsOptional() @IsBoolean() fromStock?: boolean;
  @IsOptional() @IsString() warehouseId?: string | null;
  @IsOptional() @IsString() @MaxLength(200) note?: string | null;
}
class TaskDto {
  @IsOptional() @trim() @IsString() @MinLength(2, { message: 'Intitulé de la tâche obligatoire' }) @MaxLength(200) title?: string;
  @IsOptional() @IsString() memberId?: string | null;
  @IsOptional() @ValidateIf((_, v) => !!v) @IsString() dueDate?: string | null;
  @IsOptional() @IsIn(TASK_STATUS) status?: string;
}
class ExpenseDto {
  @IsOptional() @IsString() date?: string;
  @trim() @IsString() @MinLength(1, { message: 'Le libellé est obligatoire' }) @MaxLength(200) label: string;
  @trim() @IsString() @MinLength(1, { message: 'La catégorie est obligatoire' }) @MaxLength(60) category: string;
  @IsInt() @Min(1, { message: 'Montant invalide' }) amount: number;
  @IsOptional() @IsInt() @Min(0) tvaAmount?: number;
  @IsOptional() @IsEnum(PayMethod) method?: PayMethod;
  @IsOptional() @IsString() @MaxLength(80) reference?: string | null;
}

type Sums = {
  labor: number; material: number; other: number; cost: number; budget: number;
  invoiced: number; collected: number; quoted: number; margin: number; plannedMargin: number; tasks: number; tasksDone: number;
};

/** Synthèse d'un projet : coûts réels par poste, facturé, encaissé, marges et avancement des tâches. */
function summarize(
  p: { contractAmount: number; budgetLabor: number; budgetMaterial: number; budgetOther: number },
  times: { cost: number }[], mats: { total: number }[], exps: { amount: number; tvaAmount: number }[],
  docs: { type: string; status: string; totalHT: number; paidAmount: number }[], tasks: { status: string }[],
): Sums {
  const labor = times.reduce((s, t) => s + t.cost, 0);
  const material = mats.reduce((s, m) => s + m.total, 0);
  const other = exps.reduce((s, e) => s + e.amount - e.tvaAmount, 0);
  // Une facture annulée l'est par un avoir : on compte la facture et on retire l'avoir (net nul), comme pour un avoir partiel.
  const fac = docs.filter((d) => d.type === 'FACTURE');
  const invoiced = fac.reduce((s, d) => s + d.totalHT, 0) - docs.filter((d) => d.type === 'AVOIR').reduce((s, d) => s + d.totalHT, 0);
  const cost = labor + material + other, budget = p.budgetLabor + p.budgetMaterial + p.budgetOther;
  return {
    labor, material, other, cost, budget, invoiced,
    collected: fac.reduce((s, d) => s + d.paidAmount, 0),
    quoted: docs.filter((d) => d.type === 'DEVIS' && d.status !== 'REFUSE').reduce((s, d) => s + d.totalHT, 0),
    margin: invoiced - cost, plannedMargin: p.contractAmount - budget,
    tasks: tasks.length, tasksDone: tasks.filter((t) => t.status === 'FAIT').length,
  };
}

const PROJECT_FIELDS = (dto: ProjectDto) => ({
  name: dto.name, manager: opt(dto.manager), location: opt(dto.location), description: opt(dto.description),
  startDate: dto.startDate ? day(dto.startDate) : null, endDate: dto.endDate ? day(dto.endDate) : null,
  ...(dto.status && { status: dto.status }),
  contractAmount: dto.contractAmount ?? 0, budgetLabor: dto.budgetLabor ?? 0, budgetMaterial: dto.budgetMaterial ?? 0, budgetOther: dto.budgetOther ?? 0,
});
const DOC_SELECT = { id: true, type: true, number: true, date: true, status: true, totalHT: true, totalTTC: true, paidAmount: true, projectId: true } as const;
const EXP_SELECT = { id: true, date: true, label: true, category: true, amount: true, tvaAmount: true, method: true, reference: true, projectId: true } as const;

/** Module Projets : budget prévu / réel, équipe et temps passé, matières premières, frais, tâches et documents liés. */
@Controller('projects')
export class ProjectsController {
  constructor(private prisma: PrismaService, private activity: ActivityService, private stock: StockService) {}

  /* ───────────── Projets ───────────── */

  @Perm('projets') @Get()
  async list(@TenantCtx() ctx: Ctx, @Query() q: StatusQuery) {
    const where = { tenantId: ctx.tenantId, ...(q.status && { status: q.status }) };
    const list = await this.prisma.project.findMany({ where, orderBy: [{ createdAt: 'desc' }], include: { client: { select: { id: true, name: true } } } });
    const ids = list.map((p) => p.id);
    const by = <T extends { projectId: string | null }>(rows: T[], id: string) => rows.filter((r) => r.projectId === id);
    const [times, mats, exps, docs, tasks] = ids.length ? await Promise.all([
      this.prisma.projectTime.findMany({ where: { projectId: { in: ids } }, select: { projectId: true, cost: true } }),
      this.prisma.projectMaterial.findMany({ where: { projectId: { in: ids } }, select: { projectId: true, total: true } }),
      this.prisma.expense.findMany({ where: { tenantId: ctx.tenantId, projectId: { in: ids } }, select: { projectId: true, amount: true, tvaAmount: true } }),
      this.prisma.document.findMany({ where: { tenantId: ctx.tenantId, projectId: { in: ids }, type: { in: ['DEVIS', 'FACTURE', 'AVOIR'] } }, select: { projectId: true, type: true, status: true, totalHT: true, paidAmount: true } }),
      this.prisma.projectTask.findMany({ where: { projectId: { in: ids } }, select: { projectId: true, status: true } }),
    ]) : [[], [], [], [], []];
    return {
      data: list.map((p) => ({
        ...this.out(p), sums: summarize(p, by(times, p.id), by(mats, p.id), by(exps, p.id), by(docs, p.id), by(tasks, p.id)),
      })),
    };
  }

  /** Liste courte (sélecteurs des devis, factures et dépenses) : projets non clôturés + celui demandé. */
  @Perm('projets') @Get('options')
  async options(@TenantCtx() ctx: Ctx) {
    const rows = await this.prisma.project.findMany({
      where: { tenantId: ctx.tenantId, status: { notIn: ['ANNULE'] } }, orderBy: { createdAt: 'desc' },
      select: { id: true, code: true, name: true, clientId: true, status: true },
    });
    return { data: rows };
  }

  @Perm('projets', 'write') @Post()
  async create(@TenantCtx() ctx: Ctx, @Body() dto: ProjectDto) {
    const p = await this.prisma.$transaction(async (t) => {
      await this.checkClient(t, ctx, dto.clientId);
      const code = await this.nextCode(t, ctx.tenantId);
      return t.project.create({ data: { ...PROJECT_FIELDS(dto), clientId: dto.clientId || null, tenantId: ctx.tenantId, code } });
    });
    await this.activity.log(ctx, 'projet', 'Projet créé', `${p.code} • ${p.name}`);
    return { data: { id: p.id, code: p.code } };
  }

  @Perm('projets') @Get(':id')
  async detail(@TenantCtx() ctx: Ctx, @Param('id') id: string) {
    const p = await this.prisma.project.findFirst({
      where: { id, tenantId: ctx.tenantId },
      include: {
        client: { select: { id: true, name: true, city: true, phone: true } },
        members: { orderBy: { createdAt: 'asc' }, include: { employee: { select: { id: true, active: true } } } },
        times: { orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] },
        materials: { orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], include: { product: { select: { ref: true } } } },
        tasks: { orderBy: [{ status: 'asc' }, { dueDate: 'asc' }, { createdAt: 'asc' }] },
      },
    });
    if (!p) throw notFound('Projet introuvable');
    const [exps, docs] = await Promise.all([
      this.prisma.expense.findMany({ where: { tenantId: ctx.tenantId, projectId: id }, orderBy: { date: 'desc' }, select: EXP_SELECT }),
      this.prisma.document.findMany({ where: { tenantId: ctx.tenantId, projectId: id }, orderBy: { date: 'desc' }, select: DOC_SELECT }),
    ]);
    const used = new Map<string, { qty: number; cost: number }>();
    for (const t of p.times) { const u = used.get(t.memberId) ?? { qty: 0, cost: 0 }; u.qty += num(t.qty); u.cost += t.cost; used.set(t.memberId, u); }
    const whs = [...new Set(p.materials.map((m) => m.warehouseId).filter(Boolean))] as string[];
    const wnames = whs.length ? new Map((await this.prisma.warehouse.findMany({ where: { tenantId: ctx.tenantId, id: { in: whs } }, select: { id: true, name: true } })).map((w) => [w.id, w.name])) : new Map();
    return {
      data: {
        ...this.out(p),
        sums: summarize(p, p.times, p.materials, exps, docs, p.tasks),
        members: p.members.map((m) => ({ id: m.id, employeeId: m.employeeId, name: m.name, role: m.role, rateUnit: m.rateUnit, rate: m.rate, qty: used.get(m.id)?.qty ?? 0, cost: used.get(m.id)?.cost ?? 0 })),
        times: p.times.map((t) => ({ id: t.id, memberId: t.memberId, date: iso(t.date), qty: num(t.qty), rate: t.rate, cost: t.cost, note: t.note })),
        materials: p.materials.map((m) => ({
          id: m.id, date: iso(m.date), productId: m.productId, ref: m.product?.ref ?? null, designation: m.designation, unit: m.unit, qty: num(m.qty),
          unitCost: m.unitCost, total: m.total, fromStock: m.fromStock, warehouse: m.warehouseId ? wnames.get(m.warehouseId) ?? null : null, note: m.note,
        })),
        tasks: p.tasks.map((t) => ({ id: t.id, title: t.title, memberId: t.memberId, dueDate: iso(t.dueDate), status: t.status, doneAt: t.doneAt })),
        expenses: exps.map((e) => ({ ...e, date: iso(e.date) })),
        documents: docs.map((d) => ({ ...d, date: iso(d.date) })),
      },
    };
  }

  @Perm('projets', 'write') @Patch(':id')
  async update(@TenantCtx() ctx: Ctx, @Param('id') id: string, @Body() dto: ProjectDto) {
    const before = await this.project(ctx, id);
    await this.checkClient(this.prisma, ctx, dto.clientId);
    const p = await this.prisma.project.update({ where: { id }, data: { ...PROJECT_FIELDS(dto), clientId: dto.clientId || null } });
    if (dto.status && dto.status !== before.status) await this.activity.log(ctx, 'projet', `Projet ${STATUS_LABEL[dto.status].toLowerCase()}`, `${p.code} • ${p.name}`);
    return { data: { id: p.id } };
  }

  /** Suppression d'un projet encore vide ; sinon, le passer en « Annulé » ou « Terminé ». */
  @Perm('projets', 'write') @Delete(':id') @HttpCode(204)
  async remove(@TenantCtx() ctx: Ctx, @Param('id') id: string) {
    const p = await this.project(ctx, id);
    const [t, m, e, d] = await Promise.all([
      this.prisma.projectTime.count({ where: { projectId: id } }), this.prisma.projectMaterial.count({ where: { projectId: id } }),
      this.prisma.expense.count({ where: { projectId: id } }), this.prisma.document.count({ where: { projectId: id } }),
    ]);
    if (t || m || e || d) throw bad('Ce projet contient déjà du temps, des matières, des frais ou des documents : passez-le en « Annulé » ou « Terminé » plutôt que de le supprimer');
    await this.prisma.project.delete({ where: { id } });
    await this.activity.log(ctx, 'projet', 'Projet supprimé', `${p.code} • ${p.name}`);
  }

  /* ───────────── Équipe ───────────── */

  @Perm('projets', 'write') @Post(':id/members')
  async addMember(@TenantCtx() ctx: Ctx, @Param('id') id: string, @Body() dto: MemberDto) {
    await this.project(ctx, id);
    const name = await this.memberName(ctx, dto);
    const m = await this.prisma.projectMember.create({ data: { projectId: id, employeeId: dto.employeeId || null, name, role: opt(dto.role), rateUnit: dto.rateUnit, rate: dto.rate } });
    return { data: { id: m.id } };
  }

  /** Le nouveau coût s'applique au temps saisi ensuite ; le temps déjà saisi garde son coût. */
  @Perm('projets', 'write') @Patch('members/:mid')
  async editMember(@TenantCtx() ctx: Ctx, @Param('mid') mid: string, @Body() dto: MemberDto) {
    const m = await this.member(ctx, mid);
    const hasTime = await this.prisma.projectTime.count({ where: { memberId: mid } });
    if (hasTime && dto.rateUnit !== m.rateUnit) throw bad('Du temps est déjà saisi pour ce membre : son unité (jour ou heure) ne peut plus changer');
    const name = await this.memberName(ctx, dto);
    await this.prisma.projectMember.update({ where: { id: mid }, data: { employeeId: dto.employeeId || null, name, role: opt(dto.role), rateUnit: dto.rateUnit, rate: dto.rate } });
    return { data: { id: mid } };
  }

  @Perm('projets', 'write') @Delete('members/:mid') @HttpCode(204)
  async removeMember(@TenantCtx() ctx: Ctx, @Param('mid') mid: string) {
    await this.member(ctx, mid);
    if (await this.prisma.projectTime.count({ where: { memberId: mid } })) throw bad('Du temps est saisi pour ce membre : supprimez d’abord ses saisies de temps');
    await this.prisma.projectMember.delete({ where: { id: mid } });
  }

  /* ───────────── Temps passé ───────────── */

  @Perm('projets', 'write') @Post(':id/times')
  async addTime(@TenantCtx() ctx: Ctx, @Param('id') id: string, @Body() dto: TimeDto) {
    await this.project(ctx, id);
    const m = await this.prisma.projectMember.findFirst({ where: { id: dto.memberId, projectId: id } });
    if (!m) throw bad('Membre introuvable dans ce projet');
    const t = await this.prisma.projectTime.create({
      data: { projectId: id, memberId: m.id, date: day(dto.date, today()), qty: dto.qty, rate: m.rate, cost: Math.round(dto.qty * m.rate), note: opt(dto.note) },
    });
    return { data: { id: t.id, cost: t.cost } };
  }

  @Perm('projets', 'write') @Delete('times/:tid') @HttpCode(204)
  async removeTime(@TenantCtx() ctx: Ctx, @Param('tid') tid: string) {
    const t = await this.prisma.projectTime.findFirst({ where: { id: tid, project: { tenantId: ctx.tenantId } } });
    if (!t) throw notFound('Saisie introuvable');
    await this.prisma.projectTime.delete({ where: { id: tid } });
  }

  /* ───────────── Matières premières ───────────── */

  /** Consommation de matière ; « fromStock » fait sortir la quantité du dépôt choisi (bon de sortie implicite). */
  @Perm('projets', 'write') @Post(':id/materials')
  async addMaterial(@TenantCtx() ctx: Ctx, @Param('id') id: string, @Body() dto: MaterialDto) {
    const p = await this.project(ctx, id);
    const m = await this.prisma.$transaction(async (t) => {
      const prod = dto.productId ? await t.product.findFirst({ where: { id: dto.productId, tenantId: ctx.tenantId } }) : null;
      if (dto.productId && !prod) throw bad('Article introuvable');
      const designation = dto.designation || prod?.name;
      if (!designation) throw bad('Indiquez la matière (article du stock ou désignation)');
      let warehouseId: string | null = null;
      const fromStock = !!dto.fromStock && !!prod;
      if (fromStock) {
        if (prod!.isService) throw bad(`${prod!.name} est une prestation : elle n’a pas de stock`);
        const w = await this.stock.warehouse(t, ctx.tenantId, dto.warehouseId);
        const have = await this.stock.level(t, prod!.id, w.id);
        if (dto.qty > have + 1e-9) throw bad(`Stock insuffisant pour ${prod!.name} dans « ${w.name} » (${have} ${prod!.unit} disponibles)`);
        warehouseId = w.id;
        await this.stock.move(t, ctx, { productId: prod!.id, warehouseId: w.id, delta: -dto.qty, kind: 'OUT', reason: `Projet ${p.code} — ${p.name}`, date: day(dto.date, today()) });
      }
      return t.projectMaterial.create({
        data: {
          projectId: id, date: day(dto.date, today()), productId: prod?.id ?? null, designation, unit: dto.unit || prod?.unit || 'u',
          qty: dto.qty, unitCost: dto.unitCost, total: Math.round(dto.qty * dto.unitCost), fromStock, warehouseId, note: opt(dto.note),
        },
      });
    });
    if (m.fromStock) await this.activity.log(ctx, 'stock', 'Sortie de stock pour un projet', `${p.code} • ${m.designation} × ${num(m.qty)}`);
    return { data: { id: m.id, total: m.total } };
  }

  /** Supprime la consommation ; si elle était sortie du stock, la quantité y revient. */
  @Perm('projets', 'write') @Delete('materials/:mid') @HttpCode(204)
  async removeMaterial(@TenantCtx() ctx: Ctx, @Param('mid') mid: string) {
    const m = await this.prisma.projectMaterial.findFirst({ where: { id: mid, project: { tenantId: ctx.tenantId } }, include: { project: { select: { code: true } } } });
    if (!m) throw notFound('Matière introuvable');
    await this.prisma.$transaction(async (t) => {
      if (m.fromStock && m.productId) {
        await this.stock.move(t, ctx, { productId: m.productId, warehouseId: m.warehouseId, delta: num(m.qty), kind: 'IN', reason: `Projet ${m.project.code} — retour de ${m.designation}` });
      }
      await t.projectMaterial.delete({ where: { id: mid } });
    });
  }

  /* ───────────── Tâches ───────────── */

  @Perm('projets', 'write') @Post(':id/tasks')
  async addTask(@TenantCtx() ctx: Ctx, @Param('id') id: string, @Body() dto: TaskDto) {
    await this.project(ctx, id);
    if (!dto.title) throw bad('Intitulé de la tâche obligatoire');
    await this.checkMember(id, dto.memberId);
    const status = dto.status ?? 'A_FAIRE';
    const t = await this.prisma.projectTask.create({
      data: { projectId: id, title: dto.title, memberId: dto.memberId || null, dueDate: dto.dueDate ? day(dto.dueDate) : null, status, doneAt: status === 'FAIT' ? new Date() : null },
    });
    return { data: { id: t.id } };
  }

  @Perm('projets', 'write') @Patch('tasks/:tid')
  async editTask(@TenantCtx() ctx: Ctx, @Param('tid') tid: string, @Body() dto: TaskDto) {
    const t = await this.prisma.projectTask.findFirst({ where: { id: tid, project: { tenantId: ctx.tenantId } } });
    if (!t) throw notFound('Tâche introuvable');
    if (dto.memberId !== undefined) await this.checkMember(t.projectId, dto.memberId);
    await this.prisma.projectTask.update({
      where: { id: tid },
      data: {
        ...(dto.title !== undefined && { title: dto.title }),
        ...(dto.memberId !== undefined && { memberId: dto.memberId || null }),
        ...(dto.dueDate !== undefined && { dueDate: dto.dueDate ? day(dto.dueDate) : null }),
        ...(dto.status !== undefined && { status: dto.status, doneAt: dto.status === 'FAIT' ? (t.doneAt ?? new Date()) : null }),
      },
    });
    return { data: { id: tid } };
  }

  @Perm('projets', 'write') @Delete('tasks/:tid') @HttpCode(204)
  async removeTask(@TenantCtx() ctx: Ctx, @Param('tid') tid: string) {
    const t = await this.prisma.projectTask.findFirst({ where: { id: tid, project: { tenantId: ctx.tenantId } } });
    if (!t) throw notFound('Tâche introuvable');
    await this.prisma.projectTask.delete({ where: { id: tid } });
  }

  /* ───────────── Frais (dépenses rattachées) ───────────── */

  /** Crée une dépense (visible aussi dans Dépenses et en trésorerie) rattachée au projet. */
  @Perm('projets', 'write') @Post(':id/expenses')
  async addExpense(@TenantCtx() ctx: Ctx, @Param('id') id: string, @Body() dto: ExpenseDto) {
    const p = await this.project(ctx, id);
    if ((dto.tvaAmount ?? 0) >= dto.amount) throw bad('La TVA doit être inférieure au montant TTC');
    const e = await this.prisma.$transaction(async (t) => {
      await t.expenseCategory.createMany({ data: [{ tenantId: ctx.tenantId, name: dto.category }], skipDuplicates: true });
      return t.expense.create({
        data: {
          tenantId: ctx.tenantId, projectId: id, date: day(dto.date, today()), label: dto.label, category: dto.category, amount: dto.amount,
          tvaAmount: dto.tvaAmount ?? 0, method: dto.method ?? 'ESPECES', reference: opt(dto.reference) ?? p.code,
        },
      });
    });
    await this.activity.log(ctx, 'depense', 'Dépense de projet', `${p.code} • ${e.label} • ${fmtDH(e.amount)}`);
    return { data: { id: e.id } };
  }

  /** Retire la dépense du projet (elle reste dans la liste des dépenses). */
  @Perm('projets', 'write') @Delete(':id/expenses/:eid') @HttpCode(204)
  async unlinkExpense(@TenantCtx() ctx: Ctx, @Param('id') id: string, @Param('eid') eid: string) {
    await this.project(ctx, id);
    const r = await this.prisma.expense.updateMany({ where: { id: eid, tenantId: ctx.tenantId, projectId: id }, data: { projectId: null } });
    if (!r.count) throw notFound('Dépense introuvable dans ce projet');
  }

  /* ───────────── Outils ───────────── */

  private out<T extends { startDate: Date | null; endDate: Date | null }>(p: T) {
    const { startDate, endDate, ...rest } = p;
    return { ...rest, startDate: iso(startDate), endDate: iso(endDate) };
  }

  private async project(ctx: Ctx, id: string) {
    const p = await this.prisma.project.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!p) throw notFound('Projet introuvable');
    return p;
  }

  private async member(ctx: Ctx, mid: string) {
    const m = await this.prisma.projectMember.findFirst({ where: { id: mid, project: { tenantId: ctx.tenantId } } });
    if (!m) throw notFound('Membre introuvable');
    return m;
  }

  private async memberName(ctx: Ctx, dto: MemberDto) {
    if (dto.employeeId) {
      const e = await this.prisma.employee.findFirst({ where: { id: dto.employeeId, tenantId: ctx.tenantId }, select: { name: true } });
      if (!e) throw bad('Employé introuvable');
      return dto.name || e.name;
    }
    if (!dto.name || dto.name.length < 2) throw bad('Le nom du membre est obligatoire');
    return dto.name;
  }

  private async checkMember(projectId: string, memberId?: string | null) {
    if (memberId && !(await this.prisma.projectMember.findFirst({ where: { id: memberId, projectId } }))) throw bad('Membre introuvable dans ce projet');
  }

  private async checkClient(t: Tx | PrismaService, ctx: Ctx, clientId?: string | null) {
    if (clientId && !(await t.client.findFirst({ where: { id: clientId, tenantId: ctx.tenantId } }))) throw bad('Client introuvable');
  }

  private async nextCode(t: Tx, tenantId: string) {
    const year = today().getUTCFullYear();
    const key = `PRJ-${year}`;
    await t.counter.upsert({ where: { tenantId_key: { tenantId, key } }, create: { tenantId, key, value: 0 }, update: {} });
    const c = await t.counter.update({ where: { tenantId_key: { tenantId, key } }, data: { value: { increment: 1 } } });
    return `PRJ-${year}-${String(c.value).padStart(3, '0')}`;
  }
}
