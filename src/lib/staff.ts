/* Module Personnel : types et libellés partagés par les pages. */

export type PayType = 'JOUR' | 'MOIS' | 'HEURE';
export type AttStatus = 'PRESENT' | 'DEMI' | 'ABSENT' | 'CONGE' | 'MALADIE' | 'FERIE';
export type AdjKind = 'AVANCE' | 'PRIME' | 'RETENUE';

export type Employee = {
  id: string; name: string; cin: string | null; phone: string | null; position: string | null; hiredAt: string | null;
  payType: PayType; rate: number; hoursPerDay: number; restDays: string; active: boolean; note: string | null;
  month?: { present: number; absent: number; conge: number };
};
export type Counts = { present: number; demi: number; absent: number; conge: number; maladie: number; ferie: number; overtime: number; unmarked: number };
export type PayCalc = {
  month: string; payType: PayType; rate: number; hoursPerDay: number; counts: Counts;
  paidDays: number; unpaidDays: number; basePay: number; overtimePay: number;
  gross: number; bonuses: number; deductions: number; advances: number; net: number;
};
export type Adjust = { id: string; date: string; kind: AdjKind; amount: number; label: string | null; method: string };
export type Att = { date: string; status: AttStatus; overtime: number; note: string | null };
export type Payslip = { id: string; paidAt: string; method: string; net?: number } | null;
export type EmployeeMonth = { employee: Employee; month: string; monthLabel: string; attendance: Att[]; adjusts: Adjust[]; pay: PayCalc; payslip: Payslip };

export const PAY_TYPES: Record<PayType, string> = { JOUR: 'Journalier', MOIS: 'Mensuel', HEURE: 'Horaire' };
export const RATE_UNIT: Record<PayType, string> = { JOUR: '/ jour', MOIS: '/ mois', HEURE: '/ heure' };

/** Statuts de pointage : libellé, abréviation (calendrier), couleur. */
export const ATT: Record<AttStatus, { label: string; short: string; cls: string }> = {
  PRESENT: { label: 'Présent', short: 'P', cls: 'p-green' },
  DEMI: { label: 'Demi-journée', short: '½', cls: 'p-orange' },
  ABSENT: { label: 'Absent', short: 'A', cls: 'p-red' },
  CONGE: { label: 'Congé payé', short: 'C', cls: 'p-blue' },
  MALADIE: { label: 'Maladie / justifié', short: 'M', cls: 'p-purple' },
  FERIE: { label: 'Férié', short: 'F', cls: 'p-gray' },
};
/** « 3 présents », « 1 absent »… */
export const ATT_PLURAL: Record<AttStatus, [string, string]> = {
  PRESENT: ['présent', 'présents'], DEMI: ['demi-journée', 'demi-journées'], ABSENT: ['absent', 'absents'], CONGE: ['en congé', 'en congé'], MALADIE: ['maladie / justifié', 'maladie / justifié'], FERIE: ['férié', 'fériés'],
};
export const ATT_ORDER: AttStatus[] = ['PRESENT', 'DEMI', 'ABSENT', 'CONGE', 'MALADIE', 'FERIE'];

export const ADJ: Record<AdjKind, { label: string; cls: string; sign: string; help: string }> = {
  AVANCE: { label: 'Avance', cls: 'p-orange', sign: '−', help: 'Argent remis maintenant : enregistré tout de suite en dépense, puis déduit de la paie du mois.' },
  PRIME: { label: 'Prime', cls: 'p-green', sign: '+', help: 'Ajoutée au salaire du mois.' },
  RETENUE: { label: 'Retenue', cls: 'p-red', sign: '−', help: 'Déduite du salaire du mois (casse, retard…).' },
};

export const WEEKDAYS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
/** Lundi en premier, comme les calendriers marocains et français. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
export const curMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca' }).format(new Date()).slice(0, 7);
export function shiftMonth(m: string, n: number) {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
/** Jours du mois : { date 'AAAA-MM-JJ', jour du mois, jour de semaine (0 = dimanche) }. */
export function monthDays(m: string) {
  const [y, mo] = m.split('-').map(Number);
  const n = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, mo - 1, i + 1));
    return { date: d.toISOString().slice(0, 10), day: i + 1, wd: d.getUTCDay() };
  });
}
export const restOf = (s: string) => new Set(s.split(',').filter(Boolean).map(Number));
/** 2.5 → « 2,5 ». */
export const nfmt = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
