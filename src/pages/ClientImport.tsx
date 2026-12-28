import { useMemo, useRef, useState } from 'react';
import { post } from '../lib/api';
import { check, type Checked, type Field, FIELDS, guessMapping, readFile } from '../lib/clientImport';
import { downloadCsv } from '../lib/docs';
import { Icon, Modal, Pill } from '../lib/ui';

type Existing = { name: string; city: string | null; phone: string | null };
const STATE: Record<Checked['state'], { label: string; cls: string }> = {
  new: { label: 'Nouveau', cls: 'p-green' },
  'dup-base': { label: 'Déjà client', cls: 'p-orange' },
  'dup-file': { label: 'En double', cls: 'p-gray' },
  error: { label: 'Erreur', cls: 'p-red' },
};

/** Modèle à remplir : mêmes colonnes que le fichier des commerciaux. */
export const downloadTemplate = () => downloadCsv('modele-import-clients.csv', [
  ['commercial', 'nom client', 'nom de boutique', 'ville', 'contact', 'ETAT', 'adresse', 'email', 'ICE', 'notes'],
  ['Mohamed Izeroual', 'ACHEKIF MOHAMED', 'phone city', 'hajeb', '06 61 38 01 97', 'Prospect', '', '', '', ''],
]);

/** Import de clients : choix du fichier → correspondance des colonnes → aperçu (doublons, erreurs) → import. */
export default function ClientImport({ existing, onClose, onDone }: { existing: Existing[]; onClose: () => void; onDone: (msg: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState('');
  const [data, setData] = useState<string[][] | null>(null);
  const [map, setMap] = useState<Record<Field, number> | null>(null);
  const [mode, setMode] = useState<'skip' | 'update'>('skip');
  const [show, setShow] = useState<'all' | Checked['state']>('all');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const pick = async (f?: File | null) => {
    if (!f) return;
    setErr(''); setData(null); setMap(null); setFile(f.name);
    try {
      const rows = await readFile(f);
      if (rows.length < 2) throw new Error('Le fichier ne contient pas de lignes sous les titres de colonnes.');
      setData(rows); setMap(guessMapping(rows[0]));
    } catch (e) { setErr((e as Error).message); }
  };
  const checked = useMemo(() => (data && map ? check(data, map, existing) : []), [data, map, existing]);
  const count = (s: Checked['state']) => checked.filter((c) => c.state === s).length;
  const toSend = checked.filter((c) => c.state === 'new' || (mode === 'update' && c.state === 'dup-base'));
  const nothingMapped = map && map.name < 0 && map.contact < 0;

  const run = async () => {
    setBusy(true); setErr('');
    try {
      const r = await post<{ created: number; updated: number; skipped: number }>('/clients/import', { mode, rows: toSend.map((c) => c.row) });
      onDone(`${r.created} client${r.created > 1 ? 's' : ''} ajouté${r.created > 1 ? 's' : ''}` + (r.updated ? `, ${r.updated} mis à jour` : '') + (r.skipped ? `, ${r.skipped} ignoré${r.skipped > 1 ? 's' : ''}` : ''));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const visible = checked.filter((c) => show === 'all' || c.state === show);
  const shownFields = FIELDS.filter((f) => map && map[f.key] >= 0);

  return (
    <Modal wide title="Importer des clients depuis Excel" onClose={onClose} footer={<>
      <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
      {data && <button className="btn btn-green" onClick={run} disabled={busy || !toSend.length || !!nothingMapped}><Icon name="upload" size={18} />{busy ? 'Import en cours…' : `Importer ${toSend.length} client${toSend.length > 1 ? 's' : ''}`}</button>}
    </>}>
      {err && <div className="err" style={{ marginBottom: 12 }}>{err}</div>}
      <div className="file-drop" role="button" tabIndex={0} onClick={() => input.current?.click()} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files[0]); }}>
        <Icon name="upload" size={22} />
        <div><b>{file || 'Choisir un fichier Excel (.xlsx) ou CSV'}</b><br /><span className="muted" style={{ fontSize: 13 }}>{file ? 'Cliquez pour choisir un autre fichier' : 'ou glissez-le ici. La première ligne doit contenir les titres des colonnes.'}</span></div>
        <input ref={input} type="file" hidden accept=".xlsx,.xlsm,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {!data && <p className="muted" style={{ fontSize: 13, marginBottom: 0 }}>Colonnes reconnues automatiquement : commercial, nom client, nom de boutique, ville, contact (téléphone), état, adresse, email, ICE, notes. <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={downloadTemplate}>Télécharger un modèle</button></p>}

      {data && map && (
        <>
          <h4 style={{ margin: '18px 0 8px' }}>Correspondance des colonnes</h4>
          <div className="form" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))' }}>
            {FIELDS.map((f) => (
              <label key={f.key} className="fld">{f.label}
                <select className="inp" value={map[f.key]} onChange={(e) => setMap({ ...map, [f.key]: Number(e.target.value) })}>
                  <option value={-1}>— Ne pas importer —</option>
                  {data[0].map((h, i) => <option key={i} value={i}>{h || `Colonne ${i + 1}`}</option>)}
                </select>
              </label>
            ))}
          </div>
          {nothingMapped && <div className="err" style={{ marginTop: 10 }}>Choisissez la colonne du nom du client (boutique) ou de la personne de contact.</div>}

          <div className="tabs" style={{ margin: '18px 0 10px' }} role="group" aria-label="Filtrer l’aperçu">
            {([['all', `Toutes (${checked.length})`], ['new', `Nouveaux (${count('new')})`], ['dup-base', `Déjà clients (${count('dup-base')})`], ['dup-file', `En double dans le fichier (${count('dup-file')})`], ['error', `Erreurs (${count('error')})`]] as [typeof show, string][]).map(([k, l]) => (
              <button key={k} className={'tab' + (show === k ? ' on' : '')} aria-pressed={show === k} onClick={() => setShow(k)}>{l}</button>
            ))}
          </div>
          {count('dup-base') > 0 && (
            <div className="chips" style={{ marginBottom: 10 }} role="radiogroup" aria-label="Clients déjà existants">
              <span className="muted" style={{ fontSize: 13, alignSelf: 'center' }}>Clients déjà enregistrés (même téléphone, ou même nom dans la même ville) :</span>
              <button className={'chip' + (mode === 'skip' ? ' on' : '')} role="radio" aria-checked={mode === 'skip'} onClick={() => setMode('skip')}>Les ignorer</button>
              <button className={'chip' + (mode === 'update' ? ' on' : '')} role="radio" aria-checked={mode === 'update'} onClick={() => setMode('update')}>Mettre à jour leur fiche</button>
            </div>
          )}
          <div className="tbl" style={{ maxHeight: 340, overflowY: 'auto', border: '1px solid var(--line)', borderRadius: 12 }}>
            <div className="tr th" style={{ gridTemplateColumns: `50px 110px repeat(${shownFields.length},minmax(110px,1fr))` }}>
              <span>Ligne</span><span>État</span>{shownFields.map((f) => <span key={f.key}>{f.label.replace(/ \(.*\)/, '')}</span>)}
            </div>
            {visible.slice(0, 300).map((c) => (
              <div key={c.line} className="tr" style={{ gridTemplateColumns: `50px 110px repeat(${shownFields.length},minmax(110px,1fr))`, fontSize: 13 }} title={c.why}>
                <span className="muted">{c.line}</span><span><Pill label={STATE[c.state].label} cls={STATE[c.state].cls} /></span>
                {shownFields.map((f) => <span key={f.key} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.row[f.key] ?? ''}</span>)}
              </div>
            ))}
            {visible.length > 300 && <div className="empty">… et {visible.length - 300} autres lignes</div>}
            {!visible.length && <div className="empty">Aucune ligne.</div>}
          </div>
          <p className="muted" style={{ fontSize: 12.5, marginBottom: 0 }}>
            Les numéros sont remis au format « 06 61 38 01 97 » (y compris quand Excel a supprimé le 0 du début). Les lignes « En double » et « Erreur » ne sont pas importées.
            {mode === 'update' && ' Mise à jour : seules les colonnes remplies dans le fichier remplacent la fiche existante.'}
          </p>
        </>
      )}
    </Modal>
  );
}
