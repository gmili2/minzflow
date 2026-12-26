import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, del, patch, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { PAGE_OF_TYPE, TYPE_LABEL } from '../../lib/docs';
import { dh, fdate, fromCents, PAY_METHODS, qtyFmt, toCents, todayISO } from '../../lib/format';
import {
  gaugeColor, type Member, nfmt, pctOf, type ProjectDetail, PROJECT_STATUS, TASK_STATUS, type TaskStatus, UNIT_LABEL, UNIT_SHORT,
} from '../../lib/projects';
import type { Employee } from '../../lib/staff';
import { Icon, Modal, PageHead, Pill, Spinner, useData, useToast } from '../../lib/ui';
import { Gauge, ProjectModal, projectForm } from './Projects';

type Tab = 'synthese' | 'equipe' | 'matieres' | 'frais' | 'taches' | 'documents';
const TABS: [Tab, string][] = [['synthese', 'Synthèse'], ['equipe', 'Équipe & temps'], ['matieres', 'Matières premières'], ['frais', 'Frais'], ['taches', 'Tâches'], ['documents', 'Devis & factures']];
type Product = { id: string; ref: string; name: string; unit: string; isService: boolean; stock: number; purchasePrice: number };
type Warehouse = { id: string; name: string; isDefault: boolean };
const numIn = (s: string) => Number(s.replace(/\s/g, '').replace(',', '.'));

export default function ProjectView() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get('onglet') as Tab) || 'synthese';
  const nav = useNavigate();
  const notify = useToast();
  const { can } = useAuth();
  const write = can('projets', 'write');
  const { data, error, loading, reload } = useData(() => api<ProjectDetail>('/projects/' + id), [id]);
  const [edit, setEdit] = useState(false);

  if (error) return <div className="err">{error}</div>;
  if (loading && !data) return <Spinner />;
  if (!data) return null;
  const p = data, s = p.sums;
  const late = p.endDate && p.endDate < todayISO() && p.status !== 'TERMINE' && p.status !== 'ANNULE';
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); notify(ok); reload(); return true; } catch (x) { notify((x as Error).message); return false; }
  };
  const remove = async () => {
    if (!confirm(`Supprimer le projet ${p.code} — ${p.name} ?`)) return;
    try { await del('/projects/' + p.id); notify('Projet supprimé'); nav('/projets'); } catch (x) { notify((x as Error).message); }
  };
  const setStatus = (status: string) => run(() => patch('/projects/' + p.id, { ...bodyOf(p), status }), `Statut : ${PROJECT_STATUS[status as keyof typeof PROJECT_STATUS].label}`);

  return (
    <>
      <button className="link-btn" onClick={() => nav('/projets')}><Icon name="left" size={16} />Projets</button>
      <PageHead title={p.name} sub={[p.code, p.client?.name ?? 'Projet interne', p.location, p.manager && 'Chef de projet : ' + p.manager].filter(Boolean).join(' • ')}>
        {write ? (
          <select className="inp" style={{ width: 'auto' }} value={p.status} onChange={(e) => setStatus(e.target.value)} aria-label="Statut du projet">
            {Object.entries(PROJECT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        ) : <Pill label={PROJECT_STATUS[p.status].label} cls={PROJECT_STATUS[p.status].cls} />}
        {write && <button className="btn btn-ghost" onClick={() => setEdit(true)}><Icon name="edit" size={18} />Modifier</button>}
        {write && <button className="btn btn-ghost" onClick={remove} aria-label="Supprimer le projet" title="Supprimer le projet"><Icon name="trash" size={18} /></button>}
      </PageHead>

      <div className="stats">
        <div className="stat"><span className="muted">Coûts réels / budget</span><b>{dh(s.cost)}</b>
          <div style={{ marginTop: 8 }}><Gauge used={s.cost} budget={s.budget} /></div>
          <span className="muted" style={{ fontSize: 12.5 }}>{s.budget ? `${pctOf(s.cost, s.budget)} % de ${dh(s.budget)}` : 'Aucun budget saisi'}</span>
        </div>
        <div className="stat"><span className="muted">Facturé HT</span><b>{dh(s.invoiced)}</b><span className="muted" style={{ fontSize: 12.5 }}>{p.contractAmount ? `sur un marché de ${dh(p.contractAmount)}` : 'Encaissé : ' + dh(s.collected)}</span></div>
        <div className="stat"><span className="muted">Marge réelle</span><b style={{ color: s.invoiced ? (s.margin < 0 ? '#DC2626' : 'var(--pos)') : undefined }}>{s.invoiced ? dh(s.margin) : '—'}</b><span className="muted" style={{ fontSize: 12.5 }}>Facturé − coûts réels</span></div>
        <div className="stat"><span className="muted">Avancement des tâches</span><b>{s.tasks ? `${pctOf(s.tasksDone, s.tasks)} %` : '—'}</b><span className="muted" style={{ fontSize: 12.5 }}>{s.tasks ? `${s.tasksDone} sur ${s.tasks} terminée${s.tasksDone > 1 ? 's' : ''}` : 'Aucune tâche'}</span></div>
      </div>
      {late && <div className="err" style={{ background: '#FFF7ED', color: '#9A3412', borderColor: '#FED7AA' }}>Date de fin prévue dépassée ({fdate(p.endDate)}) : mettez à jour la date ou passez le projet en « Terminé ».</div>}

      <div className="tabs" role="tablist" aria-label="Sections du projet">
        {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={'tab' + (tab === k ? ' on' : '')} onClick={() => setSp({ onglet: k }, { replace: true })}>{l}</button>)}
      </div>

      {tab === 'synthese' && <Synthese p={p} />}
      {tab === 'equipe' && <Team p={p} write={write} run={run} />}
      {tab === 'matieres' && <Materials p={p} write={write} run={run} />}
      {tab === 'frais' && <Costs p={p} write={write} run={run} />}
      {tab === 'taches' && <Tasks p={p} write={write} run={run} />}
      {tab === 'documents' && <Docs p={p} />}

      {edit && <ProjectModal initial={projectForm(p)} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); reload(); }} />}
    </>
  );
}

type Run = (fn: () => Promise<unknown>, ok: string) => Promise<boolean>;
const bodyOf = (p: ProjectDetail) => ({
  name: p.name, clientId: p.clientId, status: p.status, manager: p.manager, location: p.location, description: p.description, startDate: p.startDate, endDate: p.endDate,
  contractAmount: p.contractAmount, budgetLabor: p.budgetLabor, budgetMaterial: p.budgetMaterial, budgetOther: p.budgetOther,
});

/* ───────────── Synthèse : budget prévu / réel par poste ───────────── */

function Synthese({ p }: { p: ProjectDetail }) {
  const s = p.sums;
  const rows: [string, number, number][] = [['Main-d’œuvre', p.budgetLabor, s.labor], ['Matières premières', p.budgetMaterial, s.material], ['Autres frais', p.budgetOther, s.other]];
  const cols = '1.4fr 1fr 1fr 1fr 1.4fr';
  return (
    <div className="grid-2" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', gap: 16 }}>
      <section className="card" style={{ gridColumn: '1/-1' }}>
        <div className="card-h"><h2>Budget prévu et coûts réels (HT)</h2></div>
        <div className="tbl">
          <div className="tr th" style={{ gridTemplateColumns: cols }}><span>Poste</span><span className="num">Budget</span><span className="num">Réel</span><span className="num">Reste</span><span>Consommé</span></div>
          {[...rows, ['Total des coûts', s.budget, s.cost] as [string, number, number]].map(([l, b, r], i) => {
            const pc = pctOf(r, b);
            return (
              <div key={l} className="tr" style={{ gridTemplateColumns: cols, fontWeight: i === 3 ? 800 : undefined }}>
                <span>{l}</span><span className="num">{b ? dh(b) : '—'}</span><span className="num">{dh(r)}</span>
                <span className="num" style={{ color: b && r > b ? '#DC2626' : undefined }}>{b ? dh(b - r) : '—'}</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}><Gauge used={r} budget={b} /><span style={{ fontSize: 12.5, minWidth: 42, textAlign: 'right', color: b ? gaugeColor(pc) : 'var(--muted)', fontWeight: 700 }}>{b ? pc + ' %' : ''}</span></span>
              </div>
            );
          })}
        </div>
      </section>
      <section className="card">
        <div className="card-h"><h2>Résultat</h2></div>
        {([
          ['Montant du marché (HT)', p.contractAmount ? dh(p.contractAmount) : '—'],
          ['Devis rattachés (HT)', dh(s.quoted)],
          ['Facturé (HT, avoirs déduits)', dh(s.invoiced)],
          ['Encaissé (TTC)', dh(s.collected)],
          ['Coûts réels (HT)', dh(s.cost)],
          ['Marge prévue (marché − budget)', p.contractAmount ? dh(s.plannedMargin) : '—'],
        ] as [string, string][]).map(([k, v]) => <div key={k} className="pay-line"><span>{k}</span><span>{v}</span></div>)}
        <div className={'pay-line pay-net' + (s.margin < 0 ? ' neg' : '')}><span>Marge réelle (facturé − coûts)</span><span>{dh(s.margin)}</span></div>
      </section>
      <section className="card">
        <div className="card-h"><h2>Informations</h2></div>
        {([
          ['Client', p.client ? [p.client.name, p.client.city, p.client.phone].filter(Boolean).join(' • ') : 'Projet interne'],
          ['Chef de projet', p.manager ?? '—'], ['Lieu / chantier', p.location ?? '—'],
          ['Début', fdate(p.startDate)], ['Fin prévue', fdate(p.endDate)],
          ['Équipe', `${p.members.length} membre${p.members.length > 1 ? 's' : ''}`],
        ] as [string, string][]).map(([k, v]) => <div key={k} className="pay-line"><span className="muted">{k}</span><span>{v}</span></div>)}
        {p.description && <p style={{ whiteSpace: 'pre-line', fontSize: 14, marginBottom: 0 }}>{p.description}</p>}
      </section>
    </div>
  );
}

/* ───────────── Équipe et temps passé ───────────── */

type MemberForm = { id?: string; employeeId: string; name: string; role: string; rateUnit: 'JOUR' | 'HEURE'; rate: string; locked?: boolean };

function Team({ p, write, run }: { p: ProjectDetail; write: boolean; run: Run }) {
  const { can } = useAuth();
  const emps = useData(() => (can('personnel') ? api<Employee[]>('/staff/employees') : Promise.resolve([] as Employee[])));
  const [mf, setMf] = useState<MemberForm | null>(null);
  const [tf, setTf] = useState({ memberId: '', date: todayISO(), qty: '', note: '' });
  const [err, setErr] = useState('');
  const byId = new Map(p.members.map((m) => [m.id, m]));
  const pickEmployee = (eid: string) => {
    const e = (emps.data ?? []).find((x) => x.id === eid);
    if (!e || !mf) return setMf(mf && { ...mf, employeeId: '' });
    // Coût proposé depuis la fiche : journalier tel quel, mensuel ÷ 26 jours, horaire tel quel.
    const rateUnit = e.payType === 'HEURE' ? 'HEURE' : 'JOUR';
    const rate = e.payType === 'MOIS' ? Math.round(e.rate / 26) : e.rate;
    setMf({ ...mf, employeeId: e.id, name: e.name, role: mf.role || e.position || '', rateUnit, rate: fromCents(rate) });
  };
  const saveMember = async () => {
    if (!mf) return;
    setErr('');
    const rate = toCents(mf.rate);
    if (!(rate >= 0)) return setErr('Coût invalide');
    const body = { employeeId: mf.employeeId || null, name: mf.name.trim(), role: mf.role || null, rateUnit: mf.rateUnit, rate };
    try {
      if (mf.id) await patch('/projects/members/' + mf.id, body); else await post(`/projects/${p.id}/members`, body);
      setMf(null); run(async () => undefined, mf.id ? 'Membre enregistré' : 'Membre ajouté à l’équipe');
    } catch (x) { setErr((x as Error).message); }
  };
  const addTime = async () => {
    const qty = numIn(tf.qty);
    if (!tf.memberId) return setErr('Choisissez le membre de l’équipe');
    if (!(qty > 0)) return setErr('Quantité de temps invalide');
    setErr('');
    if (await run(() => post(`/projects/${p.id}/times`, { memberId: tf.memberId, date: tf.date, qty, note: tf.note || null }), 'Temps enregistré')) setTf({ ...tf, qty: '', note: '' });
  };
  const cur = byId.get(tf.memberId);
  const mcols = '1.6fr 1.2fr 1fr 1fr 1fr 84px';
  const tcols = '.9fr 1.5fr .8fr 1fr 1.6fr 50px';
  return (
    <>
      <section className="card">
        <div className="card-h">
          <h2>Équipe du projet</h2>
          {write && <button className="btn btn-green" onClick={() => { setErr(''); setMf({ employeeId: '', name: '', role: '', rateUnit: 'JOUR', rate: '' }); }}><Icon name="plus" size={18} />Ajouter un membre</button>}
        </div>
        {!p.members.length ? <div className="empty">Aucun membre. Ajoutez les employés ou intervenants du projet avec leur coût par jour ou par heure.</div> : (
          <div className="tbl">
            <div className="tr th" style={{ gridTemplateColumns: mcols }}><span>Membre</span><span>Rôle</span><span className="num">Coût</span><span className="num">Temps passé</span><span className="num">Coût total</span><span /></div>
            {p.members.map((m) => (
              <div key={m.id} className="tr" style={{ gridTemplateColumns: mcols }}>
                <span><b>{m.name}</b>{!m.employeeId && <span className="muted" style={{ fontSize: 12.5 }}> • externe</span>}</span>
                <span>{m.role ?? '—'}</span>
                <span className="num">{dh(m.rate)} <span className="muted" style={{ fontWeight: 500 }}>/ {UNIT_LABEL[m.rateUnit]}</span></span>
                <span className="num">{nfmt(m.qty)} {UNIT_SHORT[m.rateUnit]}</span>
                <span className="num">{dh(m.cost)}</span>
                <span className="row-act">{write && <>
                  <button className="mini" aria-label={`Modifier ${m.name}`} title="Modifier" onClick={() => { setErr(''); setMf({ id: m.id, employeeId: m.employeeId ?? '', name: m.name, role: m.role ?? '', rateUnit: m.rateUnit, rate: fromCents(m.rate), locked: m.qty > 0 }); }}><Icon name="edit" size={15} /></button>
                  <button className="mini del" aria-label={`Retirer ${m.name}`} title="Retirer de l’équipe" onClick={() => confirm(`Retirer ${m.name} de l’équipe ?`) && run(() => del('/projects/members/' + m.id), 'Membre retiré')}><Icon name="trash" size={15} /></button>
                </>}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-h"><h2>Temps passé</h2><span className="muted" style={{ fontSize: 13 }}>Total main-d’œuvre : <b>{dh(p.sums.labor)}</b>{p.budgetLabor ? ` sur ${dh(p.budgetLabor)} prévus` : ''}</span></div>
        {write && p.members.length > 0 && (
          <div className="filters" style={{ alignItems: 'flex-end' }}>
            <label className="fld">Membre
              <select className="inp" value={tf.memberId} onChange={(e) => setTf({ ...tf, memberId: e.target.value })}>
                <option value="">— Choisir —</option>
                {p.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
            <label className="fld">Date<input className="inp" type="date" value={tf.date} onChange={(e) => setTf({ ...tf, date: e.target.value })} /></label>
            <label className="fld">{cur ? (cur.rateUnit === 'JOUR' ? 'Jours' : 'Heures') : 'Quantité'}<input className="inp" inputMode="decimal" style={{ width: 110, minWidth: 0 }} value={tf.qty} onChange={(e) => setTf({ ...tf, qty: e.target.value })} placeholder={cur?.rateUnit === 'HEURE' ? 'ex. 8' : 'ex. 1 ou 0,5'} /></label>
            <label className="fld" style={{ flex: 1 }}>Note<input className="inp" value={tf.note} onChange={(e) => setTf({ ...tf, note: e.target.value })} maxLength={200} placeholder="Travail réalisé…" /></label>
            <button className="btn btn-green" onClick={addTime}><Icon name="plus" size={18} />Enregistrer{cur && numIn(tf.qty) > 0 ? ` (${dh(Math.round(numIn(tf.qty) * cur.rate))})` : ''}</button>
          </div>
        )}
        {err && !mf && <div className="err" style={{ marginBottom: 10 }}>{err}</div>}
        {!p.times.length ? <div className="empty">{p.members.length ? 'Aucun temps saisi.' : 'Ajoutez d’abord un membre à l’équipe pour saisir son temps.'}</div> : (
          <div className="tbl">
            <div className="tr th" style={{ gridTemplateColumns: tcols }}><span>Date</span><span>Membre</span><span className="num">Temps</span><span className="num">Coût</span><span>Note</span><span /></div>
            {p.times.map((t) => {
              const m = byId.get(t.memberId) as Member;
              return (
                <div key={t.id} className="tr" style={{ gridTemplateColumns: tcols }}>
                  <span>{fdate(t.date)}</span><span>{m?.name}</span><span className="num">{nfmt(t.qty)} {m ? UNIT_SHORT[m.rateUnit] : ''}</span>
                  <span className="num">{dh(t.cost)}</span><span className="muted">{t.note ?? ''}</span>
                  <span className="row-act">{write && <button className="mini del" aria-label="Supprimer la saisie" title="Supprimer" onClick={() => confirm('Supprimer cette saisie de temps ?') && run(() => del('/projects/times/' + t.id), 'Saisie supprimée')}><Icon name="trash" size={15} /></button>}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {mf && (
        <Modal title={mf.id ? 'Modifier le membre' : 'Ajouter un membre à l’équipe'} onClose={() => setMf(null)} footer={<>
          <button className="btn btn-ghost" onClick={() => setMf(null)}>Annuler</button>
          <button className="btn btn-green" onClick={saveMember} disabled={mf.name.trim().length < 2 || !mf.rate}><Icon name="check" size={18} />{mf.id ? 'Enregistrer' : 'Ajouter'}</button>
        </>}>
          {err && <div className="err" style={{ marginBottom: 12 }}>{err}</div>}
          <div className="form">
            {(emps.data ?? []).length > 0 && (
              <label className="fld full">Employé (module Personnel)
                <select className="inp" value={mf.employeeId} onChange={(e) => pickEmployee(e.target.value)}>
                  <option value="">— Intervenant externe (saisir le nom) —</option>
                  {(emps.data ?? []).filter((e) => e.active || e.id === mf.employeeId).map((e) => <option key={e.id} value={e.id}>{e.name}{e.position ? ` — ${e.position}` : ''}</option>)}
                </select>
              </label>
            )}
            <label className="fld">Nom *<input className="inp" value={mf.name} onChange={(e) => setMf({ ...mf, name: e.target.value })} maxLength={120} /></label>
            <label className="fld">Rôle dans le projet<input className="inp" value={mf.role} onChange={(e) => setMf({ ...mf, role: e.target.value })} maxLength={80} placeholder="ex. Poseur, menuisier" /></label>
            <label className="fld">Coût compté par
              <select className="inp" value={mf.rateUnit} disabled={mf.locked} onChange={(e) => setMf({ ...mf, rateUnit: e.target.value as 'JOUR' | 'HEURE' })}>
                <option value="JOUR">Jour</option><option value="HEURE">Heure</option>
              </select>
            </label>
            <label className="fld">Coût (DH / {UNIT_LABEL[mf.rateUnit]}) *<input className="inp" inputMode="decimal" value={mf.rate} onChange={(e) => setMf({ ...mf, rate: e.target.value })} /></label>
            <p className="muted" style={{ margin: 0, fontSize: 12.5, gridColumn: '1/-1' }}>
              Le coût sert à calculer la main-d’œuvre du projet. Un nouveau coût s’applique au temps saisi ensuite : le temps déjà saisi garde son coût.
              {mf.employeeId && ' Salaire mensuel : coût proposé = salaire ÷ 26 jours.'}
            </p>
          </div>
        </Modal>
      )}
    </>
  );
}

/* ───────────── Matières premières ───────────── */

function Materials({ p, write, run }: { p: ProjectDetail; write: boolean; run: Run }) {
  const { can } = useAuth();
  const stockOk = can('stocks');
  const [f, setF] = useState<{ productId: string; designation: string; unit: string; qty: string; unitCost: string; fromStock: boolean; warehouseId: string; date: string; note: string } | null>(null);
  const [err, setErr] = useState('');
  const prods = useData(() => (f ? api<Product[]>('/products') : Promise.resolve(null)), [!!f]);
  const whs = useData(() => (f && stockOk ? api<Warehouse[]>('/warehouses').catch(() => [] as Warehouse[]) : Promise.resolve([] as Warehouse[])), [!!f]);
  const prod = (prods.data ?? []).find((x) => x.id === f?.productId);
  const open = () => { setErr(''); setF({ productId: '', designation: '', unit: 'u', qty: '', unitCost: '', fromStock: true, warehouseId: '', date: todayISO(), note: '' }); };
  const pick = (pid: string) => {
    if (!f) return;
    const x = (prods.data ?? []).find((y) => y.id === pid);
    setF({ ...f, productId: pid, designation: x?.name ?? '', unit: x?.unit ?? 'u', unitCost: x ? fromCents(x.purchasePrice) : f.unitCost, fromStock: !!x && !x.isService && stockOk });
  };
  const save = async () => {
    if (!f) return;
    setErr('');
    const qty = numIn(f.qty), unitCost = toCents(f.unitCost || '0');
    if (!(qty > 0)) return setErr('Quantité invalide');
    if (!(unitCost >= 0)) return setErr('Coût unitaire invalide');
    const fromStock = !!prod && !prod.isService && f.fromStock && stockOk;
    const body = { productId: f.productId || null, designation: f.designation.trim() || undefined, unit: f.unit || undefined, qty, unitCost, fromStock, warehouseId: f.warehouseId || null, date: f.date, note: f.note || null };
    try { await post(`/projects/${p.id}/materials`, body); setF(null); run(async () => undefined, fromStock ? 'Matière enregistrée et sortie du stock' : 'Matière enregistrée'); } catch (x) { setErr((x as Error).message); }
  };
  const cols = '.9fr 2fr 1fr 1fr 1fr 1.2fr 50px';
  return (
    <section className="card">
      <div className="card-h">
        <h2>Matières premières consommées</h2>
        <span style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="muted" style={{ fontSize: 13 }}>Total : <b>{dh(p.sums.material)}</b>{p.budgetMaterial ? ` sur ${dh(p.budgetMaterial)} prévus` : ''}</span>
          {write && <button className="btn btn-green" onClick={open}><Icon name="plus" size={18} />Ajouter une matière</button>}
        </span>
      </div>
      {!p.materials.length ? <div className="empty">Aucune matière enregistrée. Choisissez un article du stock (il sort automatiquement du dépôt) ou saisissez un achat direct.</div> : (
        <div className="tbl">
          <div className="tr th" style={{ gridTemplateColumns: cols }}><span>Date</span><span>Matière</span><span className="num">Quantité</span><span className="num">Coût unit.</span><span className="num">Total</span><span>Origine</span><span /></div>
          {p.materials.map((m) => (
            <div key={m.id} className="tr" style={{ gridTemplateColumns: cols }}>
              <span>{fdate(m.date)}</span>
              <span><b>{m.designation}</b>{m.ref && <span className="muted" style={{ fontSize: 12.5 }}> • {m.ref}</span>}{m.note && <><br /><span className="muted" style={{ fontSize: 12.5 }}>{m.note}</span></>}</span>
              <span className="num">{qtyFmt(m.qty)} {m.unit}</span><span className="num">{dh(m.unitCost)}</span><span className="num">{dh(m.total)}</span>
              <span>{m.fromStock ? <Pill label={'Stock' + (m.warehouse ? ' • ' + m.warehouse : '')} cls="p-blue" /> : <Pill label="Achat direct" cls="p-gray" />}</span>
              <span className="row-act">{write && <button className="mini del" aria-label={`Supprimer ${m.designation}`} title="Supprimer" onClick={() => confirm(m.fromStock ? `Supprimer « ${m.designation} » ? La quantité (${qtyFmt(m.qty)} ${m.unit}) revient dans le stock.` : `Supprimer « ${m.designation} » ?`) && run(() => del('/projects/materials/' + m.id), m.fromStock ? 'Matière supprimée, quantité remise en stock' : 'Matière supprimée')}><Icon name="trash" size={15} /></button>}</span>
            </div>
          ))}
        </div>
      )}
      {f && (
        <Modal title="Ajouter une matière première" onClose={() => setF(null)} footer={<>
          <button className="btn btn-ghost" onClick={() => setF(null)}>Annuler</button>
          <button className="btn btn-green" onClick={save} disabled={!(f.productId || f.designation.trim()) || !f.qty}><Icon name="check" size={18} />Enregistrer{numIn(f.qty) > 0 && f.unitCost ? ` (${dh(Math.round(numIn(f.qty) * toCents(f.unitCost)))})` : ''}</button>
        </>}>
          {err && <div className="err" style={{ marginBottom: 12 }}>{err}</div>}
          <div className="form">
            <label className="fld full">Article du stock
              <select className="inp" value={f.productId} onChange={(e) => pick(e.target.value)}>
                <option value="">— Achat direct (saisir la désignation) —</option>
                {(prods.data ?? []).filter((x) => !x.isService).map((x) => <option key={x.id} value={x.id}>{x.ref} — {x.name} ({qtyFmt(x.stock)} {x.unit} en stock)</option>)}
              </select>
            </label>
            {!f.productId && <label className="fld full">Désignation *<input className="inp" value={f.designation} onChange={(e) => setF({ ...f, designation: e.target.value })} maxLength={200} placeholder="ex. Profilés aluminium 6 m" /></label>}
            <label className="fld">Quantité *<input className="inp" inputMode="decimal" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></label>
            <label className="fld">Unité<input className="inp" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} maxLength={12} disabled={!!f.productId} /></label>
            <label className="fld">Coût unitaire HT (DH)<input className="inp" inputMode="decimal" value={f.unitCost} onChange={(e) => setF({ ...f, unitCost: e.target.value })} placeholder="0" /></label>
            <label className="fld">Date<input className="inp" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
            {prod && stockOk && (
              <>
                <label className="toggle full" style={{ gridColumn: '1/-1' }}><input type="checkbox" checked={f.fromStock} onChange={(e) => setF({ ...f, fromStock: e.target.checked })} />Sortir cette quantité du stock (bon de sortie automatique)</label>
                {f.fromStock && (whs.data ?? []).length > 1 && (
                  <label className="fld">Dépôt
                    <select className="inp" value={f.warehouseId} onChange={(e) => setF({ ...f, warehouseId: e.target.value })}>
                      <option value="">{(whs.data ?? []).find((w) => w.isDefault)?.name ?? 'Dépôt par défaut'} (par défaut)</option>
                      {(whs.data ?? []).filter((w) => !w.isDefault).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                    </select>
                  </label>
                )}
              </>
            )}
            <label className="fld full">Note<input className="inp" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={200} /></label>
          </div>
        </Modal>
      )}
    </section>
  );
}

/* ───────────── Frais (dépenses du projet) ───────────── */

function Costs({ p, write, run }: { p: ProjectDetail; write: boolean; run: Run }) {
  const { can } = useAuth();
  const [f, setF] = useState<{ label: string; category: string; amount: string; tva: string; method: string; date: string; reference: string } | null>(null);
  const [err, setErr] = useState('');
  const cats = useData(() => (f && can('depenses') ? api<{ name: string }[]>('/expense-categories').catch(() => []) : Promise.resolve([] as { name: string }[])), [!!f]);
  const save = async () => {
    if (!f) return;
    setErr('');
    const amount = toCents(f.amount), tvaAmount = f.tva ? toCents(f.tva) : 0;
    if (!(amount > 0)) return setErr('Montant invalide');
    if (!(tvaAmount >= 0) || tvaAmount >= amount) return setErr('La TVA doit être inférieure au montant TTC');
    try {
      await post(`/projects/${p.id}/expenses`, { label: f.label, category: f.category, amount, tvaAmount, method: f.method, date: f.date, reference: f.reference || null });
      setF(null); run(async () => undefined, 'Frais enregistré (visible aussi dans Dépenses)');
    } catch (x) { setErr((x as Error).message); }
  };
  const cols = '.9fr 2fr 1.1fr 1fr 1fr 1fr 50px';
  return (
    <section className="card">
      <div className="card-h">
        <h2>Autres frais</h2>
        <span style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="muted" style={{ fontSize: 13 }}>Total HT : <b>{dh(p.sums.other)}</b>{p.budgetOther ? ` sur ${dh(p.budgetOther)} prévus` : ''}</span>
          {write && <button className="btn btn-green" onClick={() => { setErr(''); setF({ label: '', category: 'Projets', amount: '', tva: '', method: 'ESPECES', date: todayISO(), reference: '' }); }}><Icon name="plus" size={18} />Ajouter un frais</button>}
        </span>
      </div>
      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>Transport, location de matériel, sous-traitance… Chaque frais est aussi enregistré dans les Dépenses (sortie de caisse ou de banque).</p>
      {!p.expenses.length ? <div className="empty">Aucun frais rattaché à ce projet.</div> : (
        <div className="tbl">
          <div className="tr th" style={{ gridTemplateColumns: cols }}><span>Date</span><span>Libellé</span><span>Catégorie</span><span>Paiement</span><span className="num">HT</span><span className="num">TTC</span><span /></div>
          {p.expenses.map((e) => (
            <div key={e.id} className="tr" style={{ gridTemplateColumns: cols }}>
              <span>{fdate(e.date)}</span><span><b>{e.label}</b></span><span>{e.category}</span><span>{PAY_METHODS[e.method] ?? e.method}</span>
              <span className="num">{dh(e.amount - e.tvaAmount)}</span><span className="num">{dh(e.amount)}</span>
              <span className="row-act">{write && <button className="mini" aria-label={`Retirer ${e.label} du projet`} title="Retirer du projet (la dépense reste dans Dépenses)" onClick={() => confirm(`Retirer « ${e.label} » du projet ? La dépense reste enregistrée dans Dépenses.`) && run(() => del(`/projects/${p.id}/expenses/${e.id}`), 'Frais retiré du projet')}><Icon name="x" size={15} /></button>}</span>
            </div>
          ))}
        </div>
      )}
      {f && (
        <Modal title="Ajouter un frais au projet" onClose={() => setF(null)} footer={<>
          <button className="btn btn-ghost" onClick={() => setF(null)}>Annuler</button>
          <button className="btn btn-green" onClick={save} disabled={!f.label.trim() || !f.category.trim() || !f.amount}><Icon name="check" size={18} />Enregistrer</button>
        </>}>
          {err && <div className="err" style={{ marginBottom: 12 }}>{err}</div>}
          <div className="form">
            <label className="fld full">Libellé *<input className="inp" autoFocus value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} maxLength={200} placeholder="ex. Location échafaudage" /></label>
            <label className="fld">Catégorie *
              <input className="inp" list="prj-cats" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} maxLength={60} />
              <datalist id="prj-cats">{(cats.data ?? []).map((c) => <option key={c.name} value={c.name} />)}</datalist>
            </label>
            <label className="fld">Date<input className="inp" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
            <label className="fld">Montant TTC (DH) *<input className="inp" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
            <label className="fld">Dont TVA (DH)<input className="inp" inputMode="decimal" value={f.tva} onChange={(e) => setF({ ...f, tva: e.target.value })} placeholder="0" /></label>
            <label className="fld">Mode de paiement
              <select className="inp" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{Object.entries(PAY_METHODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
            <label className="fld">Référence<input className="inp" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} maxLength={80} placeholder={p.code} /></label>
          </div>
        </Modal>
      )}
    </section>
  );
}

/* ───────────── Tâches ───────────── */

function Tasks({ p, write, run }: { p: ProjectDetail; write: boolean; run: Run }) {
  const [f, setF] = useState({ title: '', memberId: '', dueDate: '' });
  const names = new Map(p.members.map((m) => [m.id, m.name]));
  const today = todayISO();
  const add = async () => {
    if (f.title.trim().length < 2) return;
    if (await run(() => post(`/projects/${p.id}/tasks`, { title: f.title.trim(), memberId: f.memberId || null, dueDate: f.dueDate || null }), 'Tâche ajoutée')) setF({ title: '', memberId: f.memberId, dueDate: '' });
  };
  const setTask = (tid: string, body: Record<string, unknown>, ok: string) => run(() => patch('/projects/tasks/' + tid, body), ok);
  const order: TaskStatus[] = ['EN_COURS', 'A_FAIRE', 'FAIT'];
  const sorted = [...p.tasks].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));
  const cols = '44px 2.4fr 1.2fr 1fr 1fr 50px';
  return (
    <section className="card">
      <div className="card-h">
        <h2>Tâches</h2>
        {p.sums.tasks > 0 && <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 220 }}><span className="muted" style={{ fontSize: 13 }}>{p.sums.tasksDone}/{p.sums.tasks}</span><Gauge used={p.sums.tasksDone} budget={p.sums.tasks} /></span>}
      </div>
      {write && (
        <div className="filters">
          <label className="fld" style={{ flex: 2 }}>Nouvelle tâche<input className="inp" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && add()} maxLength={200} placeholder="ex. Prise de mesures sur site" /></label>
          {p.members.length > 0 && (
            <label className="fld">Responsable
              <select className="inp" value={f.memberId} onChange={(e) => setF({ ...f, memberId: e.target.value })}>
                <option value="">— Personne —</option>{p.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
          )}
          <label className="fld">Échéance<input className="inp" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></label>
          <button className="btn btn-green" onClick={add} disabled={f.title.trim().length < 2}><Icon name="plus" size={18} />Ajouter</button>
        </div>
      )}
      {!p.tasks.length ? <div className="empty">Aucune tâche. Découpez le projet en étapes pour suivre son avancement.</div> : (
        <div className="tbl">
          <div className="tr th" style={{ gridTemplateColumns: cols }}><span /><span>Tâche</span><span>Responsable</span><span>Échéance</span><span>Statut</span><span /></div>
          {sorted.map((t) => {
            const late = t.dueDate && t.dueDate < today && t.status !== 'FAIT';
            return (
              <div key={t.id} className="tr" style={{ gridTemplateColumns: cols, opacity: t.status === 'FAIT' ? 0.65 : 1 }}>
                <span><input type="checkbox" style={{ width: 20, height: 20, accentColor: 'var(--brand)' }} checked={t.status === 'FAIT'} disabled={!write} aria-label={`Marquer « ${t.title} » comme ${t.status === 'FAIT' ? 'à faire' : 'faite'}`} onChange={() => setTask(t.id, { status: t.status === 'FAIT' ? 'A_FAIRE' : 'FAIT' }, t.status === 'FAIT' ? 'Tâche rouverte' : 'Tâche terminée')} /></span>
                <span style={{ textDecoration: t.status === 'FAIT' ? 'line-through' : undefined }}><b>{t.title}</b></span>
                <span>{t.memberId ? names.get(t.memberId) : <span className="muted">—</span>}</span>
                <span style={{ color: late ? '#DC2626' : undefined, fontWeight: late ? 700 : undefined }}>{t.dueDate ? fdate(t.dueDate) : '—'}{late && ' • en retard'}</span>
                <span>{write ? (
                  <select className="inp sm" value={t.status} onChange={(e) => setTask(t.id, { status: e.target.value }, 'Statut de la tâche mis à jour')} aria-label={`Statut de « ${t.title} »`}>
                    {Object.entries(TASK_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                ) : <Pill label={TASK_STATUS[t.status].label} cls={TASK_STATUS[t.status].cls} />}</span>
                <span className="row-act">{write && <button className="mini del" aria-label={`Supprimer « ${t.title} »`} title="Supprimer" onClick={() => confirm(`Supprimer la tâche « ${t.title} » ?`) && run(() => del('/projects/tasks/' + t.id), 'Tâche supprimée')}><Icon name="trash" size={15} /></button>}</span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* ───────────── Devis, BL et factures rattachés ───────────── */

function Docs({ p }: { p: ProjectDetail }) {
  const nav = useNavigate();
  const { can } = useAuth();
  const cols = '1.2fr 1.4fr 1fr 1fr 1fr 1fr';
  return (
    <section className="card">
      <div className="card-h">
        <h2>Devis, bons de livraison et factures</h2>
        <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {can('devis', 'write') && <button className="btn btn-ghost" onClick={() => nav(`/devis/nouveau?projet=${p.id}`)}><Icon name="plus" size={16} />Devis</button>}
          {can('factures', 'write') && <button className="btn btn-ghost" onClick={() => nav(`/factures/nouveau?projet=${p.id}`)}><Icon name="plus" size={16} />Facture</button>}
        </span>
      </div>
      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>Les documents créés depuis ce projet, ou rattachés au projet dans leur formulaire, apparaissent ici. Les conversions (devis → BL → facture) restent rattachées.</p>
      {!p.documents.length ? <div className="empty">Aucun document rattaché.</div> : (
        <div className="tbl">
          <div className="tr th" style={{ gridTemplateColumns: cols }}><span>Document</span><span>Numéro</span><span>Date</span><span className="num">Total HT</span><span className="num">Total TTC</span><span className="num">Encaissé</span></div>
          {p.documents.map((d) => (
            <div key={d.id} className="tr clickable" style={{ gridTemplateColumns: cols, cursor: 'pointer' }} onClick={() => nav(`/${PAGE_OF_TYPE[d.type]}/${d.id}`)}>
              <span><b>{TYPE_LABEL[d.type]}</b></span><span>{d.number}</span><span>{fdate(d.date)}</span>
              <span className="num">{dh(d.totalHT)}</span><span className="num">{dh(d.totalTTC)}</span><span className="num">{d.type === 'FACTURE' ? dh(d.paidAmount) : '—'}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
