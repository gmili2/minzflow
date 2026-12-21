import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { AttendanceStatus, PayAdjustKind, PayMethod, PayType, Prisma } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested,
} from 'class-validator';
import { type Ctx, Perm, TenantCtx } from '../common/decorators';
import { bad, notFound } from '../common/http';
import { day, fmtDH, iso, num, opt, today } from '../common/util';
import { PrismaService } from '../prisma.service';
import { ActivityService } from './activity.service';

const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
/** Base de calcul d'un salaire mensuel : 26 jours ouvrables. */
const MONTH_DAYS = 26;
const SALARY_CAT = 'Salaires';

class EmployeeDto {
  @trim() @IsString() @MinLength(2, { message: 'Le nom est obligatoire' }) @MaxLength(120) name: string;
  @IsOptional() @IsString() @MaxLength(20) cin?: string | null;
  @IsOptional() @IsString() @MaxLength(40) phone?: string | null;
  @IsOptional() @IsString() @MaxLength(80) position?: string | null;
  @IsOptional() @ValidateIf((_, v) => !!v) @IsString() hiredAt?: string | null;
  @IsEnum(PayType) payType: PayType;
  @IsInt() @Min(0, { message: 'Taux invalide' }) @Max(100_000_000) rate: number;
  @IsOptional() @IsInt() @Min(1) @Max(24) hoursPerDay?: number;
  @IsOptional() @Matches(/^([0-6](,[0-6])*)?$/, { message: 'Jours de repos invalides' }) restDays?: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsString() @MaxLength(500) note?: string | null;
}

class AttendanceEntry {
  @IsString() employeeId: string;
  @IsString() date: string;
  /** null = effacer le pointage du jour. */
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsEnum(AttendanceStatus) status: AttendanceStatus | null;
  @IsOptional() @IsNumber() @Min(0) @Max(24) overtime?: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string | null;
}
class AttendanceDto {
  @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => AttendanceEntry) entries: AttendanceEntry[];
}

class AdjustDto {
  @IsString() employeeId: string;
  @IsOptional() @IsString() date?: string;
  @IsEnum(PayAdjustKind) kind: PayAdjustKind;
  @IsInt() @Min(1, { message: 'Montant invalide' }) amount: number;
  @IsOptional() @IsString() @MaxLength(200) label?: string | null;
  @IsOptional() @IsEnum(PayMethod) method?: PayMethod;
}

class PayDto {
  @IsString() employeeId: string;
  @Matches(MONTH, { message: 'Mois invalide (AAAA-MM)' }) month: string;
  @IsOptional() @IsString() date?: string;
  @IsOptional() @IsEnum(PayMethod) method?: PayMethod;
}

class MonthQuery { @IsOptional() @Matches(MONTH, { message: 'Mois invalide (AAAA-MM)' }) month?: string; }
class DayQuery { @IsOptional() @IsString() date?: string; }

type Emp = { id: string; name: string; payType: PayType; rate: number; hoursPerDay: number; restDays: string };
type Att = { date: Date; status: AttendanceStatus; overtime: Prisma.Decimal | number };
type Adj = { kind: PayAdjustKind; amount: number };

export type Counts = { present: number; demi: number; absent: number; conge: number; maladie: number; ferie: number; overtime: number; unmarked: number };
export type PayCalc = {
  month: string; payType: PayType; rate: number; hoursPerDay: number; counts: Counts;
  paidDays: number; unpaidDays: number; basePay: number; overtimePay: number;
  gross: number; bonuses: number; deductions: number; advances: number; net: number;
};

/** Premier et dernier jour d'un mois AAAA-MM (minuit UTC). */
export function monthBounds(m: string) {
  const [y, mo] = m.split('-').map(Number);
  return { gte: new Date(Date.UTC(y, mo - 1, 1)), lte: new Date(Date.UTC(y, mo, 0)) };
}
const restSet = (s: string) => new Set(s.split(',').filter(Boolean).map(Number));

/**
 * Calcul de la paie d'un mois.
 * - JOUR  : (présences + ½ demi-journées + congés payés + fériés) × taux journalier ; heures sup au taux horaire (taux ÷ heures/jour).
 * - HEURE : mêmes jours × heures/jour × taux horaire, plus les heures sup.
 * - MOIS  : salaire − (absences + maladie + ½ demi-journées) × salaire ÷ 26 ; heures sup au taux horaire (salaire ÷ 26 ÷ heures/jour).
 * Puis : + primes − retenues − avances du mois. Les heures sup sont payées au taux normal (sans majoration).
 */
export function computePay(e: Emp, month: string, att: Att[], adj: Adj[]): PayCalc {
  const c: Counts = { present: 0, demi: 0, absent: 0, conge: 0, maladie: 0, ferie: 0, overtime: 0, unmarked: 0 };
  const marked = new Set<string>();
  for (const a of att) {
    marked.add(iso(a.date)!);
    c.overtime += num(a.overtime);
    c[({ PRESENT: 'present', DEMI: 'demi', ABSENT: 'absent', CONGE: 'conge', MALADIE: 'maladie', FERIE: 'ferie' } as const)[a.status]]++;
  }
  // Jours ouvrables sans pointage, jusqu'à aujourd'hui (ou la fin du mois s'il est passé).
  const { gte, lte } = monthBounds(month);
  const end = Math.min(lte.getTime(), today().getTime());
  const rest = restSet(e.restDays);
  for (let t = gte.getTime(); t <= end; t += 86_400_000) {
    const d = new Date(t);
    if (!rest.has(d.getUTCDay()) && !marked.has(iso(d)!)) c.unmarked++;
  }
  const h = Math.max(1, e.hoursPerDay);
  const paid = c.present + c.demi / 2 + c.conge + c.ferie;
  let basePay: number, overtimePay: number, paidDays: number, unpaidDays: number;
  if (e.payType === 'MOIS') {
    unpaidDays = c.absent + c.maladie + c.demi / 2;
    paidDays = Math.max(0, MONTH_DAYS - unpaidDays);
    basePay = Math.max(0, Math.round(e.rate - unpaidDays * (e.rate / MONTH_DAYS)));
    overtimePay = Math.round(c.overtime * (e.rate / MONTH_DAYS / h));
  } else {
    paidDays = paid;
    unpaidDays = c.absent + c.maladie + c.demi / 2;
    basePay = Math.round(e.payType === 'HEURE' ? paid * h * e.rate : paid * e.rate);
    overtimePay = Math.round(c.overtime * (e.payType === 'HEURE' ? e.rate : e.rate / h));
  }
  const sum = (k: PayAdjustKind) => adj.filter((a) => a.kind === k).reduce((s, a) => s + a.amount, 0);
  const gross = basePay + overtimePay, bonuses = sum('PRIME'), deductions = sum('RETENUE'), advances = sum('AVANCE');
  return {
    month, payType: e.payType, rate: e.rate, hoursPerDay: h, counts: c, paidDays, unpaidDays, basePay, overtimePay,
    gross, bonuses, deductions, advances, net: gross + bonuses - deductions - advances,
  };
}

const EMP_FIELDS = (dto: EmployeeDto) => ({
  name: dto.name, cin: opt(dto.cin), phone: opt(dto.phone), position: opt(dto.position),
  hiredAt: dto.hiredAt ? day(dto.hiredAt) : null, payType: dto.payType, rate: dto.rate,
  ...(dto.hoursPerDay !== undefined && { hoursPerDay: dto.hoursPerDay }), ...(dto.restDays !== undefined && { restDays: dto.restDays }),
  ...(dto.active !== undefined && { active: dto.active }), note: opt(dto.note),
});
const empOut = <T extends { hiredAt: Date | null }>(e: T) => ({ ...e, hiredAt: iso(e.hiredAt) });

/** Module Personnel : fiches employés, pointage, avances et primes, paie mensuelle. */
@Controller('staff')
export class StaffController {
  constructor(private prisma: PrismaService, private activity: ActivityService) {}

  /* ───────────── Employés ───────────── */

  @Perm('personnel') @Get('employees')
  async employees(@TenantCtx() ctx: Ctx, @Query() q: MonthQuery) {
    const month = q.month ?? iso(today())!.slice(0, 7);
    const [list, att] = await Promise.all([
      this.prisma.employee.findMany({ where: { tenantId: ctx.tenantId }, orderBy: [{ active: 'desc' }, { name: 'asc' }] }),
      this.prisma.attendance.groupBy({ by: ['employeeId', 'status'], where: { tenantId: ctx.tenantId, date: monthBounds(month) }, _count: true }),
    ]);
    return {
      data: list.map((e) => {
        const mine = att.filter((a) => a.employeeId === e.id);
        const n = (s: AttendanceStatus) => mine.find((a) => a.status === s)?._count ?? 0;
        return { ...empOut(e), month: { present: n('PRESENT') + n('DEMI') / 2, absent: n('ABSENT'), conge: n('CONGE') + n('MALADIE') } };
      }),
    };
  }

  @Perm('personnel', 'write') @Post('employees')
  async createEmployee(@TenantCtx() ctx: Ctx, @Body() dto: EmployeeDto) {
    const e = await this.prisma.employee.create({ data: { ...EMP_FIELDS(dto), tenantId: ctx.tenantId } });
    await this.activity.log(ctx, 'personnel', 'Employé ajouté', e.name);
    return { data: empOut(e) };
  }

  @Perm('personnel', 'write') @Patch('employees/:id')
  async editEmployee(@TenantCtx() ctx: Ctx, @Param('id') id: string, @Body() dto: EmployeeDto) {
    await this.emp(ctx, id);
    return { data: empOut(await this.prisma.employee.update({ where: { id }, data: EMP_FIELDS(dto) })) };
  }

  /** Suppression possible tant qu'aucune paie n'a été versée ; sinon, désactiver l'employé. */
  @Perm('personnel', 'write') @Delete('employees/:id') @HttpCode(204)
  async removeEmployee(@TenantCtx() ctx: Ctx, @Param('id') id: string) {
    const e = await this.emp(ctx, id);
    const [slips, adv] = await Promise.all([
      this.prisma.payslip.count({ where: { employeeId: id } }),
      this.prisma.payAdjust.count({ where: { employeeId: id, kind: 'AVANCE' } }),
    ]);
    if (slips || adv) throw bad('Cet employé a déjà des paies ou des avances : désactivez-le plutôt que de le supprimer');
    await this.prisma.employee.delete({ where: { id } });
    await this.activity.log(ctx, 'personnel', 'Employé supprimé', e.name);
  }

  /** Fiche du mois : pointages, avances et primes, calcul de la paie et paie versée. */
  @Perm('personnel') @Get('employees/:id/month')
  async employeeMonth(@TenantCtx() ctx: Ctx, @Param('id') id: string, @Query() q: MonthQuery) {
    const e = await this.emp(ctx, id);
    const month = q.month ?? iso(today())!.slice(0, 7);
    const { att, adj, slip } = await this.monthData(ctx.tenantId, id, month);
    return {
      data: {
        employee: empOut(e), month, monthLabel: monthLabel(month),
        attendance: att.map((a) => ({ date: iso(a.date), status: a.status, overtime: num(a.overtime), note: a.note })),
        adjusts: adj.map((a) => ({ id: a.id, date: iso(a.date), kind: a.kind, amount: a.amount, label: a.label, method: a.method })),
        pay: slip ? (slip.detail as unknown as PayCalc) : computePay(e, month, att, adj),
        payslip: slip && { id: slip.id, paidAt: iso(slip.paidAt), method: slip.method, net: slip.net },
      },
    };
  }

  /* ───────────── Pointage ───────────── */

  /** Pointage d'une journée : tous les employés actifs et leur statut du jour. */
  @Perm('personnel') @Get('day')
  async dayView(@TenantCtx() ctx: Ctx, @Query() q: DayQuery) {
    const d = day(q.date, today());
    const month = iso(d)!.slice(0, 7);
    const [emps, att, slips] = await Promise.all([
      this.prisma.employee.findMany({ where: { tenantId: ctx.tenantId, active: true }, orderBy: { name: 'asc' } }),
      this.prisma.attendance.findMany({ where: { tenantId: ctx.tenantId, date: d } }),
      this.prisma.payslip.findMany({ where: { tenantId: ctx.tenantId, month }, select: { employeeId: true } }),
    ]);
    const paid = new Set(slips.map((s) => s.employeeId));
    return {
      data: {
        date: iso(d),
        rows: emps.map((e) => {
          const a = att.find((x) => x.employeeId === e.id);
          return {
            id: e.id, name: e.name, position: e.position, rest: restSet(e.restDays).has(d.getUTCDay()), locked: paid.has(e.id),
            status: a?.status ?? null, overtime: a ? num(a.overtime) : 0, note: a?.note ?? null,
          };
        }),
      },
    };
  }

  /** Enregistre des pointages (un ou plusieurs employés, un ou plusieurs jours). status null = effacer. */
  @Perm('personnel', 'write') @Put('attendance')
  async saveAttendance(@TenantCtx() ctx: Ctx, @Body() dto: AttendanceDto) {
    if (!dto.entries.length) return { data: { saved: 0 } };
    const ids = [...new Set(dto.entries.map((x) => x.employeeId))];
    const emps = await this.prisma.employee.findMany({ where: { tenantId: ctx.tenantId, id: { in: ids } }, select: { id: true, name: true } });
    if (emps.length !== ids.length) throw bad('Employé introuvable');
    const entries = dto.entries.map((x) => ({ ...x, d: day(x.date) }));
    await this.assertOpen(ctx.tenantId, entries.map((x) => ({ employeeId: x.employeeId, month: iso(x.d)!.slice(0, 7) })));
    await this.prisma.$transaction(entries.map((x) => (x.status
      ? this.prisma.attendance.upsert({
        where: { employeeId_date: { employeeId: x.employeeId, date: x.d } },
        create: { tenantId: ctx.tenantId, employeeId: x.employeeId, date: x.d, status: x.status, overtime: x.overtime ?? 0, note: opt(x.note) },
        update: { status: x.status, overtime: x.overtime ?? 0, note: opt(x.note) },
      })
      : this.prisma.attendance.deleteMany({ where: { tenantId: ctx.tenantId, employeeId: x.employeeId, date: x.d } }))));
    return { data: { saved: entries.length } };
  }

  /* ───────────── Avances, primes, retenues ───────────── */

  /** Une avance est une sortie d'argent : elle crée aussitôt une dépense « Salaires » (caisse ou banque). */
  @Perm('personnel', 'write') @Post('adjusts')
  async addAdjust(@TenantCtx() ctx: Ctx, @Body() dto: AdjustDto) {
    const e = await this.emp(ctx, dto.employeeId);
    const d = day(dto.date, today());
    await this.assertOpen(ctx.tenantId, [{ employeeId: e.id, month: iso(d)!.slice(0, 7) }]);
    const method = dto.method ?? 'ESPECES';
    const a = await this.prisma.$transaction(async (t) => {
      let expenseId: string | null = null;
      if (dto.kind === 'AVANCE') {
        await this.ensureSalaryCategory(t, ctx.tenantId);
        const x = await t.expense.create({
          data: { tenantId: ctx.tenantId, date: d, label: `Avance sur salaire — ${e.name}`, category: SALARY_CAT, amount: dto.amount, method, reference: 'Personnel' },
        });
        expenseId = x.id;
      }
      return t.payAdjust.create({ data: { tenantId: ctx.tenantId, employeeId: e.id, date: d, kind: dto.kind, amount: dto.amount, label: opt(dto.label), method, expenseId } });
    });
    const what = { AVANCE: 'Avance versée', PRIME: 'Prime ajoutée', RETENUE: 'Retenue ajoutée' }[dto.kind];
    await this.activity.log(ctx, 'personnel', what, `${e.name} • ${fmtDH(a.amount)}`);
    return { data: { ...a, date: iso(a.date) } };
  }

  @Perm('personnel', 'write') @Delete('adjusts/:id') @HttpCode(204)
  async removeAdjust(@TenantCtx() ctx: Ctx, @Param('id') id: string) {
    const a = await this.prisma.payAdjust.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!a) throw notFound('Opération introuvable');
    await this.assertOpen(ctx.tenantId, [{ employeeId: a.employeeId, month: iso(a.date)!.slice(0, 7) }]);
    await this.prisma.$transaction(async (t) => {
      await t.payAdjust.delete({ where: { id } });
      if (a.expenseId) await t.expense.deleteMany({ where: { id: a.expenseId, tenantId: ctx.tenantId } });
    });
  }

  /* ───────────── Paie ───────────── */

  /** État de paie du mois : chaque employé actif (ou payé ce mois-ci), son calcul et sa paie éventuelle. */
  @Perm('personnel') @Get('payroll')
  async payroll(@TenantCtx() ctx: Ctx, @Query() q: MonthQuery) {
    const month = q.month ?? iso(today())!.slice(0, 7);
    const b = monthBounds(month);
    const [emps, att, adj, slips] = await Promise.all([
      this.prisma.employee.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { name: 'asc' } }),
      this.prisma.attendance.findMany({ where: { tenantId: ctx.tenantId, date: b } }),
      this.prisma.payAdjust.findMany({ where: { tenantId: ctx.tenantId, date: b } }),
      this.prisma.payslip.findMany({ where: { tenantId: ctx.tenantId, month } }),
    ]);
    const rows = emps
      .filter((e) => e.active || slips.some((s) => s.employeeId === e.id) || att.some((a) => a.employeeId === e.id))
      .map((e) => {
        const slip = slips.find((s) => s.employeeId === e.id);
        const pay = slip ? (slip.detail as unknown as PayCalc) : computePay(e, month, att.filter((a) => a.employeeId === e.id), adj.filter((a) => a.employeeId === e.id));
        return { employee: { id: e.id, name: e.name, position: e.position, active: e.active }, pay, payslip: slip && { id: slip.id, paidAt: iso(slip.paidAt), method: slip.method } };
      });
    return { data: { month, monthLabel: monthLabel(month), rows } };
  }

  /** Verse la paie du mois : fige le calcul et crée la dépense « Salaires » du net payé. */
  @Perm('personnel', 'write') @Post('payroll/pay')
  async pay(@TenantCtx() ctx: Ctx, @Body() dto: PayDto) {
    const e = await this.emp(ctx, dto.employeeId);
    const method = dto.method ?? 'ESPECES';
    const paidAt = day(dto.date, today());
    const slip = await this.prisma.$transaction(async (t) => {
      if (await t.payslip.findUnique({ where: { employeeId_month: { employeeId: e.id, month: dto.month } } })) throw bad(`La paie de ${monthLabel(dto.month)} est déjà versée`);
      const b = monthBounds(dto.month);
      const [att, adj] = await Promise.all([
        t.attendance.findMany({ where: { employeeId: e.id, date: b } }),
        t.payAdjust.findMany({ where: { employeeId: e.id, date: b } }),
      ]);
      const calc = computePay(e, dto.month, att, adj);
      if (calc.net < 0) throw bad(`Les avances et retenues (${fmtDH(calc.advances + calc.deductions)}) dépassent le salaire du mois : supprimez-en ou ajoutez une prime`);
      let expenseId: string | null = null;
      if (calc.net > 0) {
        await this.ensureSalaryCategory(t, ctx.tenantId);
        const x = await t.expense.create({
          data: { tenantId: ctx.tenantId, date: paidAt, label: `Salaire ${monthLabel(dto.month)} — ${e.name}`, category: SALARY_CAT, amount: calc.net, method, reference: 'Paie ' + dto.month },
        });
        expenseId = x.id;
      }
      return t.payslip.create({
        data: {
          tenantId: ctx.tenantId, employeeId: e.id, month: dto.month, gross: calc.gross, bonuses: calc.bonuses, deductions: calc.deductions,
          advances: calc.advances, net: calc.net, detail: calc as unknown as Prisma.InputJsonValue, paidAt, method, expenseId,
        },
      });
    });
    await this.activity.log(ctx, 'personnel', 'Paie versée', `${e.name} • ${monthLabel(dto.month)} • ${fmtDH(slip.net)}`);
    return { data: { id: slip.id, net: slip.net } };
  }

  /** Annule une paie versée : supprime la dépense associée et rouvre le mois. */
  @Perm('personnel', 'write') @Delete('payroll/:id') @HttpCode(204)
  async cancelPay(@TenantCtx() ctx: Ctx, @Param('id') id: string) {
    const s = await this.prisma.payslip.findFirst({ where: { id, tenantId: ctx.tenantId }, include: { employee: { select: { name: true } } } });
    if (!s) throw notFound('Paie introuvable');
    await this.prisma.$transaction(async (t) => {
      await t.payslip.delete({ where: { id } });
      if (s.expenseId) await t.expense.deleteMany({ where: { id: s.expenseId, tenantId: ctx.tenantId } });
    });
    await this.activity.log(ctx, 'personnel', 'Paie annulée', `${s.employee.name} • ${monthLabel(s.month)}`);
  }

  /* ───────────── Outils ───────────── */

  private async emp(ctx: Ctx, id: string) {
    const e = await this.prisma.employee.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!e) throw notFound('Employé introuvable');
    return e;
  }

  private async monthData(tenantId: string, employeeId: string, month: string) {
    const b = monthBounds(month);
    const [att, adj, slip] = await Promise.all([
      this.prisma.attendance.findMany({ where: { tenantId, employeeId, date: b }, orderBy: { date: 'asc' } }),
      this.prisma.payAdjust.findMany({ where: { tenantId, employeeId, date: b }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.payslip.findUnique({ where: { employeeId_month: { employeeId, month } } }),
    ]);
    return { att, adj, slip: slip?.tenantId === tenantId ? slip : null };
  }

  /** Un mois déjà payé est verrouillé : il faut annuler la paie pour modifier pointages, avances ou primes. */
  private async assertOpen(tenantId: string, keys: { employeeId: string; month: string }[]) {
    const uniq = [...new Map(keys.map((k) => [k.employeeId + k.month, k])).values()];
    const paid = await this.prisma.payslip.findFirst({
      where: { tenantId, OR: uniq.map((k) => ({ employeeId: k.employeeId, month: k.month })) }, include: { employee: { select: { name: true } } },
    });
    if (paid) throw bad(`La paie de ${monthLabel(paid.month)} de ${paid.employee.name} est déjà versée : annulez-la pour modifier ce mois`);
  }

  private async ensureSalaryCategory(t: Prisma.TransactionClient, tenantId: string) {
    await t.expenseCategory.createMany({ data: [{ tenantId, name: SALARY_CAT }], skipDuplicates: true });
  }
}
