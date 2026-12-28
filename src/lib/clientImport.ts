/* Import de clients depuis Excel (.xlsx) ou CSV : lecture, reconnaissance des colonnes, nettoyage, doublons. */

export type Field = 'name' | 'contact' | 'city' | 'phone' | 'email' | 'address' | 'ice' | 'salesRep' | 'status' | 'notes';
export const FIELDS: { key: Field; label: string; max: number; words: string[] }[] = [
  // L'ordre compte : « nom de boutique » doit être reconnu avant « nom client ».
  { key: 'name', label: 'Nom du client (boutique, société)', max: 160, words: ['nom de boutique', 'boutique', 'magasin', 'raison sociale', 'societe', 'enseigne', 'nom commercial'] },
  { key: 'contact', label: 'Personne de contact', max: 120, words: ['nom client', 'nom du client', 'gerant', 'proprietaire', 'responsable', 'personne', 'nom'] },
  { key: 'city', label: 'Ville', max: 80, words: ['ville', 'city', 'localite', 'region'] },
  { key: 'phone', label: 'Téléphone', max: 40, words: ['contact', 'telephone', 'tel', 'gsm', 'mobile', 'portable', 'phone', 'numero', 'whatsapp'] },
  { key: 'email', label: 'Email', max: 254, words: ['email', 'e mail', 'mail', 'courriel'] },
  { key: 'address', label: 'Adresse', max: 255, words: ['adresse', 'address', 'quartier', 'rue'] },
  { key: 'ice', label: 'ICE', max: 30, words: ['ice'] },
  { key: 'salesRep', label: 'Commercial', max: 120, words: ['commercial', 'vendeur', 'representant', 'agent', 'commerciale'] },
  { key: 'status', label: 'État', max: 60, words: ['etat', 'statut', 'status', 'situation'] },
  { key: 'notes', label: 'Notes', max: 4000, words: ['note', 'notes', 'remarque', 'remarques', 'observation', 'commentaire'] },
];

export const fold = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Associe chaque colonne du fichier à un champ (titre exact d'abord, puis mot contenu). -1 = colonne ignorée. */
export function guessMapping(headers: string[]): Record<Field, number> {
  const h = headers.map(fold);
  const map = Object.fromEntries(FIELDS.map((f) => [f.key, -1])) as Record<Field, number>;
  const used = new Set<number>();
  for (const pass of ['exact', 'contains'] as const) {
    for (const f of FIELDS) {
      if (map[f.key] >= 0) continue;
      for (const w of f.words) {
        const i = h.findIndex((x, j) => !used.has(j) && (pass === 'exact' ? x === w : x.includes(w)));
        if (i >= 0) { map[f.key] = i; used.add(i); break; }
      }
    }
  }
  return map;
}

/** Téléphone marocain lisible : « 0661380197 », « 661380197 » (zéro perdu par Excel), « +212 661… » → « 06 61 38 01 97 ». */
export function cleanPhone(v: unknown) {
  const raw = String(v ?? '').trim();
  if (!raw) return '';
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('00212')) d = '0' + d.slice(5);
  else if (d.startsWith('212') && d.length === 12) d = '0' + d.slice(3);
  else if (d.length === 9 && /^[5-8]/.test(d)) d = '0' + d;
  return d.length === 10 && d.startsWith('0') ? d.replace(/(\d{2})(?=\d)/g, '$1 ').trim() : raw;
}

const cell = (v: unknown) => {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).replace(/\s+/g, ' ').trim();
};

/** Lecture du fichier : tableau de lignes (la 1re ligne non vide = titres). */
export async function readFile(file: File): Promise<string[][]> {
  let rows: unknown[][];
  if (/\.(xlsx|xlsm)$/i.test(file.name)) {
    const { readSheet } = await import('read-excel-file/browser');
    rows = (await readSheet(file)) as unknown[][];
  } else if (/\.(csv|txt)$/i.test(file.name)) {
    rows = parseCsv(await file.text());
  } else if (/\.xls$/i.test(file.name)) {
    throw new Error('Ancien format Excel (.xls) : dans Excel, faites « Enregistrer sous » → « Classeur Excel (.xlsx) », puis réessayez.');
  } else throw new Error('Format non reconnu : choisissez un fichier Excel (.xlsx) ou CSV.');
  const out = rows.map((r) => r.map(cell));
  while (out.length && out[0].every((c) => !c)) out.shift();
  return out.filter((r) => r.some((c) => c));
}

/** CSV simple : séparateur « ; » ou « , » (détecté), guillemets doubles. */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '');
  const first = t.split(/\r?\n/, 1)[0] ?? '';
  const sep = (first.match(/;/g)?.length ?? 0) >= (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}

export type Row = Partial<Record<Field, string>>;
export type Checked = { line: number; row: Row; state: 'new' | 'dup-base' | 'dup-file' | 'error'; why?: string };

const phoneKey = (s?: string) => { const d = (s ?? '').replace(/\D/g, ''); return d.length >= 9 ? 'p:' + d.slice(-9) : null; };
const nameKey = (name?: string, city?: string) => 'n:' + fold(name) + '|' + fold(city);

/** Transforme les lignes selon la correspondance des colonnes, et repère erreurs et doublons (même règle que le serveur). */
export function check(data: string[][], map: Record<Field, number>, existing: { name: string; city: string | null; phone: string | null }[]): Checked[] {
  const base = new Set<string>();
  for (const c of existing) { const p = phoneKey(c.phone ?? ''); if (p) base.add(p); base.add(nameKey(c.name, c.city ?? '')); }
  const seen = new Set<string>();
  return data.slice(1).map((r, i) => {
    const row: Row = {};
    for (const f of FIELDS) {
      const idx = map[f.key];
      if (idx < 0) continue;
      let v = r[idx] ?? '';
      if (f.key === 'phone') v = cleanPhone(v);
      if (v) row[f.key] = v.slice(0, f.max);
    }
    // Sans nom de boutique, on prend le nom de la personne.
    if (!row.name && row.contact) row.name = row.contact.slice(0, 160);
    const line = i + 2;
    if (!row.name) return { line, row, state: 'error' as const, why: 'Nom manquant' };
    const keys = [phoneKey(row.phone), nameKey(row.name, row.city)].filter(Boolean) as string[];
    if (keys.some((k) => seen.has(k))) return { line, row, state: 'dup-file' as const, why: 'Déjà plus haut dans le fichier' };
    keys.forEach((k) => seen.add(k));
    if (keys.some((k) => base.has(k))) return { line, row, state: 'dup-base' as const, why: 'Déjà dans vos clients' };
    return { line, row, state: 'new' as const };
  });
}
