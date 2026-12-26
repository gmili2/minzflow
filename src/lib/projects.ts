/* Module Projets : types et libellés partagés par les pages. */

export type ProjectStatus = 'PREPARATION' | 'EN_COURS' | 'EN_PAUSE' | 'TERMINE' | 'ANNULE';
export type TaskStatus = 'A_FAIRE' | 'EN_COURS' | 'FAIT';

export type Sums = {
  labor: number; material: number; other: number; cost: number; budget: number;
  invoiced: number; collected: number; quoted: number; margin: number; plannedMargin: number; tasks: number; tasksDone: number;
};
export type Project = {
  id: string; code: string; name: string; clientId: string | null; client: { id: string; name: string; city?: string | null; phone?: string | null } | null;
  status: ProjectStatus; manager: string | null; location: string | null; description: string | null; startDate: string | null; endDate: string | null;
  contractAmount: number; budgetLabor: number; budgetMaterial: number; budgetOther: number; sums: Sums;
};
export type Member = { id: string; employeeId: string | null; name: string; role: string | null; rateUnit: 'JOUR' | 'HEURE'; rate: number; qty: number; cost: number };
export type TimeEntry = { id: string; memberId: string; date: string; qty: number; rate: number; cost: number; note: string | null };
export type Material = {
  id: string; date: string; productId: string | null; ref: string | null; designation: string; unit: string; qty: number;
  unitCost: number; total: number; fromStock: boolean; warehouse: string | null; note: string | null;
};
export type Task = { id: string; title: string; memberId: string | null; dueDate: string | null; status: TaskStatus };
export type PExpense = { id: string; date: string; label: string; category: string; amount: number; tvaAmount: number; method: string; reference: string | null };
export type PDoc = { id: string; type: string; number: string; date: string; status: string; totalHT: number; totalTTC: number; paidAmount: number };
export type ProjectDetail = Project & { members: Member[]; times: TimeEntry[]; materials: Material[]; tasks: Task[]; expenses: PExpense[]; documents: PDoc[] };

export const PROJECT_STATUS: Record<ProjectStatus, { label: string; cls: string }> = {
  PREPARATION: { label: 'En préparation', cls: 'p-blue' },
  EN_COURS: { label: 'En cours', cls: 'p-green' },
  EN_PAUSE: { label: 'En pause', cls: 'p-orange' },
  TERMINE: { label: 'Terminé', cls: 'p-purple' },
  ANNULE: { label: 'Annulé', cls: 'p-gray' },
};
export const TASK_STATUS: Record<TaskStatus, { label: string; cls: string }> = {
  A_FAIRE: { label: 'À faire', cls: 'p-gray' },
  EN_COURS: { label: 'En cours', cls: 'p-blue' },
  FAIT: { label: 'Fait', cls: 'p-green' },
};
export const UNIT_LABEL = { JOUR: 'jour', HEURE: 'heure' } as const;
export const UNIT_SHORT = { JOUR: 'j', HEURE: 'h' } as const;

/** Part consommée d'un budget (0 si aucun budget). */
export const pctOf = (used: number, budget: number) => (budget > 0 ? Math.round((used / budget) * 100) : 0);
/** Couleur d'une jauge : vert, orange à 85 %, rouge au-delà du budget. */
export const gaugeColor = (pct: number) => (pct > 100 ? '#DC2626' : pct >= 85 ? '#F59E0B' : 'var(--brand)');
export const nfmt = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
