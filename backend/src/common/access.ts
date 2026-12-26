import type { Role } from '@prisma/client';

/** Modules de l'ERP (une page de l'application chacun). */
export const MODULES = [
  'dashboard', 'devis', 'bons', 'factures', 'achats', 'stocks', 'clients', 'fournisseurs',
  'caisse', 'depenses', 'rapports', 'utilisateurs', 'assistant', 'parametres', 'personnel', 'projets',
] as const;
/** Modules optionnels, activés entreprise par entreprise par le super-administrateur. */
export const OPTIONAL: Partial<Record<Module, keyof TenantFlags>> = { personnel: 'staffEnabled', projets: 'projectsEnabled' };
export type Module = (typeof MODULES)[number];
export type TenantRole = Exclude<Role, 'SUPERADMIN'>;

const ALL = [...MODULES];
const notUsers = ALL.filter((m) => m !== 'utilisateurs');
/** Salaires et pointage : réservés à l'administrateur et au comptable. */
const notStaff = notUsers.filter((m) => m !== 'personnel');

/**
 * Pages visibles par rôle. La gestion des utilisateurs est réservée au super-administrateur
 * (/super → fiche entreprise) : aucun rôle d'entreprise n'a le module « utilisateurs ».
 */
export const READ: Record<TenantRole, Module[]> = {
  ADMIN: notUsers,
  COMPTABLE: notUsers,
  COMMERCIAL: ['dashboard', 'devis', 'bons', 'factures', 'stocks', 'clients', 'assistant', 'parametres'],
  LECTURE: notStaff,
};

/** Modules modifiables par rôle. « parametres » = fiche société (le profil personnel reste modifiable par chacun). */
export const WRITE: Record<TenantRole, Module[]> = {
  ADMIN: notUsers,
  COMPTABLE: notUsers.filter((m) => m !== 'parametres'),
  COMMERCIAL: ['devis', 'bons', 'factures', 'clients'],
  LECTURE: [],
};

export const ROLE_LABEL: Record<Role, string> = {
  SUPERADMIN: 'Super-administrateur', ADMIN: 'Administrateur', COMPTABLE: 'Comptable', COMMERCIAL: 'Commercial', LECTURE: 'Lecture seule',
};

export type TenantFlags = { staffEnabled: boolean; projectsEnabled: boolean };

export const can = (role: Role, module: Module, mode: 'read' | 'write', flags?: TenantFlags) =>
  role !== 'SUPERADMIN' && (mode === 'read' ? READ : WRITE)[role].includes(module) && (!OPTIONAL[module] || !!flags?.[OPTIONAL[module]]);

/** Modules accessibles, compte tenu des modules optionnels activés pour l'entreprise. */
export const modulesFor = (role: TenantRole, mode: 'read' | 'write', flags: TenantFlags) =>
  (mode === 'read' ? READ : WRITE)[role].filter((m) => !OPTIONAL[m] || flags[OPTIONAL[m]]);
