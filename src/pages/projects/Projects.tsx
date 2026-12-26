import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, patch, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dh, fdate, fromCents, norm, toCents } from '../../lib/format';
import { gaugeColor, pctOf, type Project, PROJECT_STATUS, type ProjectStatus } from '../../lib/projects';
import { Icon, Modal, PageHead, Pill, Spinner, useData, useToast } from '../../lib/ui';

export type ProjectForm = {
  id?: string; name: string; clientId: string; status: ProjectStatus; manager: string; location: string; description: string;
  startDate: string; endDate: string; contractAmount: string; budgetLabor: string; budgetMaterial: string; budgetOther: string;
};
export const blankProject = (): ProjectForm => ({
  name: '', clientId: '', status: 'PREPARATION', manager: '', location: '', description: '', startDate: '', endDate: '',
  contractAmount: '', budgetLabor: '', budgetMaterial: '', budgetOther: '',
});
export const projectForm = (p: Project): ProjectForm => ({
  id: p.id, name: p.name, clientId: p.clientId ?? '', status: p.status, manager: p.manager ?? '', location: p.location ?? '', description: p.description ?? '',
  startDate: p.startDate ?? '', endDate: p.endDate ?? '', contractAmount: p.contractAmount ? fromCents(p.contractAmount) : '',
  budgetLabor: p.budgetLabor ? fromCents(p.budgetLabor) : '', budgetMaterial: p.budgetMaterial ? fromCents(p.budgetMaterial) : '', budgetOther: p.budgetOther ? fromCents(p.budgetOther) : '',
});

/** Formulaire d'un projet (création et modification) : informations, dates et budget prévisionnel. */
export function ProjectModal({ initial, onClose, onSaved }: { initial: ProjectForm; onClose: () => void; onSaved: (id: string) => void }) {
  const notify = useToast();
  const { can } = useAuth();
  const clients = useData(() => (can('clients') ? api<{ id: string; name: string }[]>('/clients') : Promise.resolve([])));
  const [f, setF] = useState(initial);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof ProjectForm) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const money = (s: string) => (s.trim() ? toCents(s) : 0);
  const total = [f.budgetLabor, f.budgetMaterial, f.budgetOther].map(money).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
  const save = async () => {
    setErr('');
    const amounts = { contractAmount: money(f.contractAmount), budgetLabor: money(f.budgetLabor), budgetMaterial: money(f.budgetMaterial), budgetOther: money(f.budgetOther) };
    if (Object.values(amounts).some((v) => !(v >= 0))) return setErr('Montant invalide');
    if (f.startDate && f.endDate && f.endDate < f.startDate) return setErr('La date de fin doit être après la date de début');
    const body = {
      name: f.name, clientId: f.clientId || null, status: f.status, manager: f.manager || null, location: f.location || null, description: f.description || null,
      startDate: f.startDate || null, endDate: f.endDate || null, ...amounts,
    };
    setBusy(true);
    try {
      const x = f.id ? await patch<{ id: string }>('/projects/' + f.id, body) : await post<{ id: string }>('/projects', body);
      notify(f.id ? 'Projet enregistré' : 'Projet créé'); onSaved(x.id);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal wide title={f.id ? 'Modifier le projet' : 'Nouveau projet'} onClose={onClose} footer={<>
      <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
      <button className="btn btn-green" onClick={save} disabled={busy || f.name.trim().length < 2}><Icon name="check" size={18} />{f.id ? 'Enregistrer' : 'Créer le projet'}</button>
    </>}>
      {err && <div className="err" style={{ marginBottom: 12 }}>{err}</div>}
      <div className="form">
        <label className="fld full">Nom du projet *<input className="inp" autoFocus value={f.name} onChange={set('name')} placeholder="ex. Aménagement magasin — Résidence El Mehdi" maxLength={160} /></label>
        <label className="fld">Client
          <select className="inp" value={f.clientId} onChange={set('clientId')}>
            <option value="">— Aucun (projet interne) —</option>
            {(clients.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="fld">Statut
          <select className="inp" value={f.status} onChange={set('status')}>
            {Object.entries(PROJECT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
        <label className="fld">Chef de projet<input className="inp" value={f.manager} onChange={set('manager')} maxLength={120} /></label>
        <label className="fld">Lieu / chantier<input className="inp" value={f.location} onChange={set('location')} maxLength={160} placeholder="ex. El Jadida" /></label>
        <label className="fld">Date de début<input className="inp" type="date" value={f.startDate} onChange={set('startDate')} /></label>
        <label className="fld">Date de fin prévue<input className="inp" type="date" value={f.endDate} onChange={set('endDate')} /></label>
        <label className="fld full">Description<textarea className="inp" style={{ height: 76, paddingTop: 10 }} value={f.description} onChange={set('description')} maxLength={5000} /></label>
      </div>
      <h4 style={{ margin: '20px 0 10px' }}>Budget prévisionnel (HT)</h4>
      <div className="form">
        <label className="fld">Montant du marché (prix de vente HT)<input className="inp" inputMode="decimal" value={f.contractAmount} onChange={set('contractAmount')} placeholder="0" /></label>
        <span />
        <label className="fld">Main-d’œuvre<input className="inp" inputMode="decimal" value={f.budgetLabor} onChange={set('budgetLabor')} placeholder="0" /></label>
        <label className="fld">Matières premières<input className="inp" inputMode="decimal" value={f.budgetMaterial} onChange={set('budgetMaterial')} placeholder="0" /></label>
        <label className="fld">Autres frais (transport, sous-traitance…)<input className="inp" inputMode="decimal" value={f.budgetOther} onChange={set('budgetOther')} placeholder="0" /></label>
        <div className="fld">Budget total des coûts<b style={{ fontSize: 18, color: 'var(--text)', paddingTop: 8 }}>{dh(total)}</b></div>
      </div>
    </Modal>
  );
}

/** Jauge « réel / budget ». */
export function Gauge({ used, budget }: { used: number; budget: number }) {
  const p = pctOf(used, budget);
  return (
    <div className="bar-track" title={budget ? `${p} % du budget` : 'Pas de budget'} style={{ height: 8 }}>
      <span className="bar-fill" style={{ width: Math.min(100, budget ? p : used ? 100 : 0) + '%', background: budget ? gaugeColor(p) : 'var(--muted)' }} />
    </div>
  );
}

export default function Projects() {
  const { can } = useAuth();
  const nav = useNavigate();
  const [status, setStatus] = useState<'' | ProjectStatus | 'ACTIFS'>('ACTIFS');
  const { data, error, loading, reload } = useData(() => api<Project[]>('/projects'));
  const [q, setQ] = useState('');
  const [form, setForm] = useState<ProjectForm | null>(null);
  const write = can('projets', 'write');
  const all = data ?? [];
  const rows = all.filter((p) => (status === 'ACTIFS' ? p.status !== 'TERMINE' && p.status !== 'ANNULE' : !status || p.status === status)
    && (!q || norm(`${p.code} ${p.name} ${p.client?.name ?? ''} ${p.location ?? ''} ${p.manager ?? ''}`).includes(norm(q))));
  const live = all.filter((p) => p.status === 'EN_COURS');
  const sum = (k: 'budget' | 'cost' | 'invoiced') => live.reduce((s, p) => s + p.sums[k], 0);
  const cols = '1.9fr 1.2fr .9fr 1.5fr 1fr 1fr .8fr';

  return (
    <>
      <PageHead title="Projets" sub="Budget prévu et réel, équipe, temps passé, matières premières, frais et tâches de chaque projet.">
        {write && <button className="btn btn-green" onClick={() => setForm(blankProject())}><Icon name="plus" size={18} />Nouveau projet</button>}
      </PageHead>
      <div className="stats">
        <div className="stat"><span className="muted">Projets en cours</span><b>{live.length}</b></div>
        <div className="stat"><span className="muted">Budget des projets en cours</span><b>{dh(sum('budget'))}</b></div>
        <div className="stat"><span className="muted">Coûts réels engagés</span><b>{dh(sum('cost'))}</b></div>
        <div className="stat"><span className="muted">Facturé (HT)</span><b>{dh(sum('invoiced'))}</b></div>
      </div>
      <section className="card">
        <div className="filters">
          <label className="fld">Recherche<input className="inp" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Code, nom, client, lieu…" /></label>
          <div className="tabs" role="group" aria-label="Filtrer par statut">
            {([['ACTIFS', 'Actifs'], ['', 'Tous'], ...Object.entries(PROJECT_STATUS).map(([k, v]) => [k, v.label])] as [string, string][]).map(([k, l]) => (
              <button key={k || 'all'} className={'tab' + (status === k ? ' on' : '')} aria-pressed={status === k} onClick={() => setStatus(k as typeof status)}>{l}</button>
            ))}
          </div>
        </div>
        {error && <div className="err">{error}</div>}
        {loading && !data ? <Spinner /> : !all.length ? (
          <div className="empty" style={{ padding: 32 }}>
            <p style={{ marginTop: 0 }}>Aucun projet pour l’instant. Créez un projet pour suivre son budget, son équipe et ses matières.</p>
            {write && <button className="btn btn-green" onClick={() => setForm(blankProject())}><Icon name="plus" size={18} />Créer le premier projet</button>}
          </div>
        ) : (
          <div className="tbl">
            <div className="tr th" style={{ gridTemplateColumns: cols }}>
              <span>Projet</span><span>Client</span><span>Statut</span><span>Coûts / budget</span><span className="num">Facturé HT</span><span className="num">Marge</span><span className="num">Tâches</span>
            </div>
            {rows.map((p) => (
              <div key={p.id} className="tr clickable" style={{ gridTemplateColumns: cols, cursor: 'pointer' }} onClick={() => nav('/projets/' + p.id)}>
                <span><b>{p.name}</b><br /><span className="muted" style={{ fontSize: 13 }}>{[p.code, p.location, p.endDate && 'fin ' + fdate(p.endDate)].filter(Boolean).join(' • ')}</span></span>
                <span>{p.client?.name ?? <span className="muted">Interne</span>}</span>
                <span><Pill label={PROJECT_STATUS[p.status].label} cls={PROJECT_STATUS[p.status].cls} /></span>
                <span style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={{ fontSize: 13 }}><b>{dh(p.sums.cost)}</b> <span className="muted">/ {p.sums.budget ? dh(p.sums.budget) : 'sans budget'}</span></span>
                  <Gauge used={p.sums.cost} budget={p.sums.budget} />
                </span>
                <span className="num">{dh(p.sums.invoiced)}</span>
                <span className="num" style={{ color: p.sums.invoiced ? (p.sums.margin < 0 ? '#DC2626' : 'var(--pos)') : 'var(--muted)' }}>{p.sums.invoiced ? dh(p.sums.margin) : '—'}</span>
                <span className="num">{p.sums.tasks ? `${p.sums.tasksDone}/${p.sums.tasks}` : '—'}</span>
              </div>
            ))}
            {!rows.length && <div className="empty">Aucun projet ne correspond à ce filtre.</div>}
          </div>
        )}
      </section>
      {form && <ProjectModal initial={form} onClose={() => setForm(null)} onSaved={(id) => { const isNew = !form.id; setForm(null); if (isNew) nav('/projets/' + id); else reload(); }} />}
    </>
  );
}
