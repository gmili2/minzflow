/** Configuration des types de documents côté interface (clé = segment d'URL de l'application). */
export type DocKind = 'devis' | 'bons' | 'factures' | 'avoirs' | 'demandes-prix' | 'achats' | 'receptions' | 'factures-achat' | 'retours';
export type DocRow = {
  id: string; type: string; number: string; status: string; displayStatus: string; date: string; dueDate: string | null;
  subject: string | null; party: { id: string; name: string } | null; totalHT: number; totalTVA: number; totalTTC: number; paidAmount: number; lines: number;
};
type Tab = { id: string; label: string; match: (s: string) => boolean };
type KindCfg = {
  seg: string; type: string; title: string; one: string; sub: string; newLabel: string; party: 'client' | 'fournisseur'; module: string;
  /** Suivi des règlements (factures). */ money?: boolean;
  /** Création directe possible (les avoirs naissent de l'annulation d'une facture). */ creatable?: boolean;
  /** Le document fait bouger le stock (choix du dépôt). */ stock?: boolean;
  /** Date d'échéance / de validité saisissable. */ due?: string;
  tabs: Tab[];
};

const all: Tab = { id: 'all', label: 'Tous', match: () => true };
const quoteTabs: Tab[] = [
  all, { id: 'BROUILLON', label: 'Brouillons', match: (s) => s === 'BROUILLON' },
  { id: 'ENVOYE', label: 'Envoyés', match: (s) => s === 'ENVOYE' }, { id: 'ACCEPTE', label: 'Acceptés', match: (s) => s === 'ACCEPTE' },
  { id: 'REFUSE', label: 'Refusés', match: (s) => s === 'REFUSE' }, { id: 'CONVERTI', label: 'Convertis', match: (s) => s === 'CONVERTI' },
];
const invoiceTabs = (fem = true): Tab[] => [
  { id: 'all', label: fem ? 'Toutes' : 'Tous', match: (s) => s !== 'ANNULEE' }, { id: 'PAYEE', label: 'Payées', match: (s) => s === 'PAYEE' },
  { id: 'IMPAYEES', label: 'Impayées', match: (s) => ['EN_ATTENTE', 'EN_RETARD', 'PARTIELLE'].includes(s) },
  { id: 'EN_RETARD', label: 'En retard', match: (s) => s === 'EN_RETARD' }, { id: 'ANNULEE', label: 'Annulées', match: (s) => s === 'ANNULEE' },
];

export const KIND: Record<DocKind, KindCfg> = {
  devis: {
    seg: 'devis', type: 'DEVIS', title: 'Devis', one: 'Devis', sub: 'Préparez vos offres et convertissez-les en bon de livraison ou en facture.', newLabel: 'Nouveau devis', party: 'client', module: 'devis',
    creatable: true, due: 'Valable jusqu’au', tabs: quoteTabs,
  },
  bons: {
    seg: 'bl', type: 'BL', title: 'Bons de livraison', one: 'Bon de livraison', sub: 'Livrez vos clients : la marchandise sort du stock à la livraison.', newLabel: 'Nouveau bon', party: 'client', module: 'bons',
    creatable: true, stock: true,
    tabs: [
      all, { id: 'PREPARE', label: 'À livrer', match: (s) => s === 'PREPARE' },
      { id: 'LIVRE', label: 'Livrés', match: (s) => s === 'LIVRE' }, { id: 'FACTURE', label: 'Facturés', match: (s) => s === 'FACTURE' }, { id: 'ANNULE', label: 'Annulés', match: (s) => s === 'ANNULE' },
    ],
  },
  factures: {
    seg: 'factures', type: 'FACTURE', title: 'Factures', one: 'Facture', sub: 'Suivez vos encaissements, imprimez et relancez les impayés.', newLabel: 'Nouvelle facture', party: 'client', module: 'factures',
    creatable: true, money: true, stock: true, due: 'Échéance', tabs: invoiceTabs(),
  },
  avoirs: {
    seg: 'avoirs', type: 'AVOIR', title: 'Avoirs', one: 'Avoir', sub: 'Les avoirs annulent une facture (la numérotation reste continue). Créez-les depuis la facture.', newLabel: '', party: 'client', module: 'factures',
    tabs: [all],
  },
  'demandes-prix': {
    seg: 'demandes-prix', type: 'DP', title: 'Demandes de prix', one: 'Demande de prix', sub: 'Consultez vos fournisseurs, puis transformez la meilleure offre en bon de commande.', newLabel: 'Nouvelle demande', party: 'fournisseur', module: 'achats',
    creatable: true, due: 'Réponse souhaitée avant le',
    tabs: quoteTabs.map((t) => ({ ...t, label: ({ all: 'Toutes', ENVOYE: 'Envoyées', ACCEPTE: 'Acceptées', REFUSE: 'Refusées', CONVERTI: 'Converties' } as Record<string, string>)[t.id] ?? t.label })),
  },
  achats: {
    seg: 'achats', type: 'BC', title: 'Bons de commande', one: 'Bon de commande', sub: 'Commandez à vos fournisseurs, puis réceptionnez la marchandise (bon de réception).', newLabel: 'Nouvelle commande', party: 'fournisseur', module: 'achats',
    creatable: true,
    tabs: [
      { id: 'all', label: 'Toutes', match: (s) => s !== 'ANNULE' }, { id: 'BROUILLON', label: 'Brouillons', match: (s) => s === 'BROUILLON' },
      { id: 'COMMANDE', label: 'À réceptionner', match: (s) => s === 'COMMANDE' }, { id: 'RECU', label: 'Réceptionnées', match: (s) => s === 'RECU' || s === 'PAYE' },
      { id: 'ANNULE', label: 'Annulées', match: (s) => s === 'ANNULE' },
    ],
  },
  receptions: {
    seg: 'receptions', type: 'BR', title: 'Bons de réception', one: 'Bon de réception', sub: 'Marchandise reçue des fournisseurs : elle entre en stock dès l’enregistrement du bon.', newLabel: 'Nouvelle réception', party: 'fournisseur', module: 'achats',
    creatable: true, stock: true,
    tabs: [
      all, { id: 'RECU', label: 'À facturer', match: (s) => s === 'RECU' }, { id: 'FACTURE', label: 'Facturés', match: (s) => s === 'FACTURE' }, { id: 'ANNULE', label: 'Annulés', match: (s) => s === 'ANNULE' },
    ],
  },
  'factures-achat': {
    seg: 'factures-achat', type: 'FA', title: 'Factures d’achat', one: 'Facture d’achat', sub: 'Factures de vos fournisseurs : règlements, échéances et reste à payer.', newLabel: 'Nouvelle facture d’achat', party: 'fournisseur', module: 'achats',
    creatable: true, money: true, stock: true, due: 'Échéance', tabs: invoiceTabs(),
  },
  retours: {
    seg: 'retours', type: 'RF', title: 'Bons de retour', one: 'Bon de retour', sub: 'Marchandise renvoyée au fournisseur : elle sort du stock.', newLabel: 'Nouveau retour', party: 'fournisseur', module: 'achats',
    creatable: true, stock: true, tabs: [all],
  },
};

/** Type d'API → segment d'URL de l'application. */
export const PAGE_OF_TYPE: Record<string, DocKind> = {
  DEVIS: 'devis', BL: 'bons', FACTURE: 'factures', AVOIR: 'avoirs', DP: 'demandes-prix', BC: 'achats', BR: 'receptions', FA: 'factures-achat', RF: 'retours',
};
export const TYPE_LABEL: Record<string, string> = {
  DEVIS: 'Devis', BL: 'Bon de livraison', FACTURE: 'Facture', AVOIR: 'Avoir', BC: 'Bon de commande', DP: 'Demande de prix', BR: 'Bon de réception', FA: 'Facture d’achat', RF: 'Bon de retour',
};
export const SUPPLIER_TYPES = ['DP', 'BC', 'BR', 'FA', 'RF'];

/** Périodes rapides des filtres. */
export function presets() {
  const t = new Date();
  const ym = (d: Date) => d.toISOString().slice(0, 7);
  const first = new Date(Date.UTC(t.getFullYear(), t.getMonth(), 1));
  const prev = new Date(Date.UTC(t.getFullYear(), t.getMonth() - 1, 1));
  const prevEnd = new Date(Date.UTC(t.getFullYear(), t.getMonth(), 0));
  const three = new Date(Date.UTC(t.getFullYear(), t.getMonth() - 2, 1));
  const lastDay = new Date(Date.UTC(t.getFullYear(), t.getMonth() + 1, 0));
  return [
    { id: 'all', label: 'Tout', from: '', to: '' },
    { id: 'm', label: 'Ce mois', from: ym(first) + '-01', to: lastDay.toISOString().slice(0, 10) },
    { id: 'pm', label: 'Mois dernier', from: ym(prev) + '-01', to: prevEnd.toISOString().slice(0, 10) },
    { id: '3m', label: '3 derniers mois', from: ym(three) + '-01', to: lastDay.toISOString().slice(0, 10) },
    { id: 'y', label: 'Cette année', from: `${t.getFullYear()}-01-01`, to: `${t.getFullYear()}-12-31` },
  ];
}

/** Export CSV (séparateur « ; », lisible par Excel en français). */
export function downloadCsv(name: string, rows: (string | number)[][]) {
  const csv = '﻿' + rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export const csvMoney = (c: number) => (c / 100).toFixed(2).replace('.', ',');
