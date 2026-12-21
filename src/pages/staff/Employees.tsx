import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, del, patch, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dh, fdate, fromCents, initials, norm, toCents } from '../../lib/format';
import { curMonth, type Employee, monthLabel, nfmt, PAY_TYPES, type PayType, RATE_UNIT, restOf, WEEK_ORDER, WEEKDAYS } from '../../lib/staff';
import { Icon, Modal, PageHead, Pill, Spinner, useData, useToast } from '../../lib/ui';

type Form = {
  id?: string; name: string; cin: string; phone: string; position: string; hiredAt: string; payType: PayType; rate: string;
  hoursPerDay: string; rest: number[]; active: boolean; note: string;
};
const blank = (): Form => ({ name: '', cin: '', phone: '', position: '', hiredAt: '', payType: 'JOUR', rate: '', hoursPerDay: '8', rest: [0], active: true, note: '' });
const toFormE = (e: Employee): Form => ({
  id: e.id, name: e.name, cin: e.cin ?? '', phone: e.phone ?? '', position: e.position ?? '', hiredAt: e.hiredAt ?? '', payType: e.payType,
  rate: fromCents(e.rate), hoursPerDay: String(e.hoursPerDay), rest: [...restOf(e.restDays)], active: e.active, note: e.note ?? '',
});

/** Formulaire d'un employé (création et modification), partagé avec la fiche. */
export function EmployeeModal({ initial, onClose, onSaved }: { initial: Form; onClose: () => void; onSaved: (id: string) => void }) {
  const notify = useToast();
  const [f, setF] = useState(initial);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setErr('');
    const rate = toCents(f.rate);
    if (!(rate >= 0)) return setErr('Taux invalide');
    const h = parseInt(f.hoursPerDay, 10);
    if (!(h >= 1 && h <= 24)) return setErr('Heures par jour : entre 1 et 24');
    const body = {
      name: f.name, cin: f.cin || null, phone: f.phone || null, position: f.position || null, hiredAt: f.hiredAt || null,
      payType: f.payType, rate, hoursPerDay: h, restDays: [...f.rest].sort().join(','), active: f.active, note: f.note || null,
    };
    setBusy(true);
    try {
      const x = f.id ? await patch<Employee>('/staff/employees/' + f.id, body) : await post<Employee>('/staff/employees', body);
      notify(f.id ? 'Employé enregistré' : 'Employé ajouté'); onSaved(x.id);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const toggleRest = (d: number) => setF({ ...f, rest: f.rest.includes(d) ? f.rest.filter((x) => x !== d) : [...f.rest, d] });
  return (
    <Modal title={f.id ? 'Modifier l’employé' : 'Nouvel employé'} onClose={onClose} footer={<>
      <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
      <button className="btn btn-green" onClick={save} disabled={busy || f.name.trim().length < 2 || !f.rate}><Icon name="check" size={18} />{f.id ? 'Enregistrer' : 'Ajouter l’employé'}</button>
    </>}>
      {err && <div className="err" style={{ marginBottom: 12 }}>{err}</div>}
      <div className="form">
        <label className="fld full">Nom complet *<input className="inp" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label className="fld">Poste<input className="inp" value={f.position} onChange={(e) => setF({ ...f, position: e.target.value })} placeholder="ex. Magasinier" /></label>
        <label className="fld">Date d’embauche<input className="inp" type="date" value={f.hiredAt} onChange={(e) => setF({ ...f, hiredAt: e.target.value })} /></label>
        <label className="fld">CIN<input className="inp" value={f.cin} onChange={(e) => setF({ ...f, cin: e.target.value })} /></label>
        <label className="fld">Téléphone<input className="inp" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
        <label className="fld">Type de paie
          <select className="inp" value={f.payType} onChange={(e) => setF({ ...f, payType: e.target.value as PayType })}>
            {Object.entries(PAY_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label className="fld">Taux (DH {RATE_UNIT[f.payType]}) *<input className="inp" inputMode="decimal" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></label>
        <label className="fld">Heures par jour<input className="inp" inputMode="numeric" value={f.hoursPerDay} onChange={(e) => setF({ ...f, hoursPerDay: e.target.value })} /></label>
        <div className="fld">Jours de repos
          <div className="chips">{WEEK_ORDER.map((d) => <button type="button" key={d} className={'chip' + (f.rest.includes(d) ? ' on' : '')} aria-pressed={f.rest.includes(d)} onClick={() => toggleRest(d)}>{WEEKDAYS[d]}</button>)}</div>
        </div>
        <p className="muted full" style={{ margin: 0, fontSize: 12.5, gridColumn: '1/-1' }}>
          {f.payType === 'MOIS' ? 'Mensuel : chaque absence retire 1/26 du salaire. Les heures supplémentaires sont payées au taux horaire (salaire ÷ 26 ÷ heures par jour).'
            : f.payType === 'HEURE' ? 'Horaire : chaque jour payé compte « heures par jour » heures, plus les heures supplémentaires.'
              : 'Journalier : présence = 1 jour, demi-journée = ½ jour, congé payé et férié comptés. Heures sup au taux horaire (taux ÷ heures par jour).'}
        </p>
        <label className="fld full">Note<input className="inp" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
        {f.id && <label className="toggle full" style={{ gridColumn: '1/-1' }}><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Employé actif (décocher s’il a quitté l’entreprise)</label>}
      </div>
    </Modal>
  );
}
export { blank as blankEmployee, toFormE as employeeForm };

export default function Employees() {
  const { can } = useAuth();
  const nav = useNavigate();
  const notify = useToast();
  const month = curMonth();
  const { data, error, loading, reload } = useData(() => api<Employee[]>('/staff/employees?month=' + month));
  const [q, setQ] = useState('');
  const [showOld, setShowOld] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const write = can('personnel', 'write');
  const all = data ?? [];
  const rows = all.filter((e) => (showOld || e.active) && (!q || norm(`${e.name} ${e.position ?? ''} ${e.cin ?? ''} ${e.phone ?? ''}`).includes(norm(q))));
  const actives = all.filter((e) => e.active);
  const cols = '2fr 1.1fr 1.2fr .9fr .9fr .9fr 84px';

  return (
    <>
      <PageHead title="Personnel" sub="Fiches des employés, pointage, avances et paie.">
        <button className="btn btn-ghost" onClick={() => nav('/personnel/pointage')}><Icon name="clipboard" size={18} />Pointage du jour</button>
        <button className="btn btn-ghost" onClick={() => nav('/personnel/paie')}><Icon name="cash" size={18} />Paie du mois</button>
        {write && <button className="btn btn-green" onClick={() => setForm(blank())}><Icon name="plus" size={18} />Nouvel employé</button>}
      </PageHead>
      <div className="stats">
        <div className="stat"><span className="muted">Employés actifs</span><b>{actives.length}</b></div>
        <div className="stat"><span className="muted">Présences en {monthLabel(month)}</span><b>{nfmt(actives.reduce((s, e) => s + (e.month?.present ?? 0), 0))} j</b></div>
        <div className="stat"><span className="muted">Absences en {monthLabel(month)}</span><b>{actives.reduce((s, e) => s + (e.month?.absent ?? 0), 0)} j</b></div>
      </div>
      <section className="card">
        <div className="filters">
          <label className="fld">Recherche<input className="inp" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom, poste, CIN…" /></label>
          {all.length > actives.length && <label className="toggle"><input type="checkbox" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} />Afficher les anciens employés ({all.length - actives.length})</label>}
        </div>
        {error && <div className="err">{error}</div>}
        {loading && !data ? <Spinner /> : !all.length ? (
          <div className="empty" style={{ padding: 32 }}>
            <p style={{ marginTop: 0 }}>Aucun employé pour l’instant. Ajoutez votre personnel pour commencer le pointage.</p>
            {write && <button className="btn btn-green" onClick={() => setForm(blank())}><Icon name="plus" size={18} />Ajouter le premier employé</button>}
          </div>
        ) : (
          <div className="tbl">
            <div className="tr th" style={{ gridTemplateColumns: cols }}><span>Employé</span><span>Type de paie</span><span className="num">Taux</span><span className="num">Présences</span><span className="num">Absences</span><span className="num">Congés</span><span /></div>
            {rows.map((e) => (
              <div key={e.id} className="tr clickable" style={{ gridTemplateColumns: cols, cursor: 'pointer' }} onClick={() => nav('/personnel/' + e.id)}>
                <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <span className="avatar">{initials(e.name)}</span>
                  <span><b>{e.name}</b><br /><span className="muted" style={{ fontSize: 13 }}>{[e.position, e.hiredAt && 'depuis le ' + fdate(e.hiredAt)].filter(Boolean).join(' • ') || '—'}</span></span>
                </span>
                <span>{PAY_TYPES[e.payType]}{!e.active && <> <Pill label="Parti" cls="p-gray" /></>}</span>
                <span className="num">{dh(e.rate)} <span className="muted" style={{ fontWeight: 500 }}>{RATE_UNIT[e.payType]}</span></span>
                <span className="num">{nfmt(e.month?.present ?? 0)}</span><span className="num">{e.month?.absent ?? 0}</span><span className="num">{e.month?.conge ?? 0}</span>
                <span className="row-act" onClick={(ev) => ev.stopPropagation()}>{write && <>
                  <button className="mini" aria-label={`Modifier ${e.name}`} title="Modifier" onClick={() => setForm(toFormE(e))}><Icon name="edit" size={15} /></button>
                  <button className="mini del" aria-label={`Supprimer ${e.name}`} title="Supprimer" onClick={async () => {
                    if (!confirm(`Supprimer ${e.name} et tout son pointage ?`)) return;
                    try { await del('/staff/employees/' + e.id); notify('Employé supprimé'); reload(); } catch (x) { notify((x as Error).message); }
                  }}><Icon name="trash" size={15} /></button>
                </>}</span>
              </div>
            ))}
            {!rows.length && <div className="empty">Aucun employé ne correspond à la recherche.</div>}
          </div>
        )}
      </section>
      {form && <EmployeeModal initial={form} onClose={() => setForm(null)} onSaved={(id) => { const isNew = !form.id; setForm(null); if (isNew) nav('/personnel/' + id); else reload(); }} />}
    </>
  );
}
