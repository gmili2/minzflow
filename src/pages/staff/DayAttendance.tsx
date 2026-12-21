import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fdate, todayISO } from '../../lib/format';
import { ATT, ATT_ORDER, ATT_PLURAL, type AttStatus } from '../../lib/staff';
import { Icon, PageHead, Pill, Spinner, useData, useToast } from '../../lib/ui';

type Row = { id: string; name: string; position: string | null; rest: boolean; locked: boolean; status: AttStatus | null; overtime: number; note: string | null };
type Edit = { status: AttStatus | null; overtime: string };

const shiftDay = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

/** Pointage rapide : tous les employés actifs pour une journée, présents par défaut. */
export default function DayAttendance() {
  const nav = useNavigate();
  const notify = useToast();
  const { can } = useAuth();
  const write = can('personnel', 'write');
  const [date, setDate] = useState(todayISO());
  const { data, error, loading, reload } = useData(() => api<{ date: string; rows: Row[] }>('/staff/day?date=' + date), [date]);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [busy, setBusy] = useState(false);

  // Statut proposé : celui déjà enregistré, sinon « Présent » (sauf jour de repos).
  useEffect(() => {
    if (!data) return;
    setEdits(Object.fromEntries(data.rows.map((r) => [r.id, { status: r.status ?? (r.rest ? null : 'PRESENT'), overtime: r.overtime ? String(r.overtime).replace('.', ',') : '' }])));
  }, [data]);

  const rows = data?.rows ?? [];
  const changed = rows.filter((r) => {
    const e = edits[r.id];
    return e && !r.locked && (e.status !== r.status || (Number(e.overtime.replace(',', '.')) || 0) !== r.overtime);
  });
  const unsaved = rows.some((r) => !r.status && edits[r.id]?.status);
  const set = (id: string, patch: Partial<Edit>) => setEdits((x) => ({ ...x, [id]: { ...x[id], ...patch } }));
  const allTo = (s: AttStatus) => setEdits((x) => Object.fromEntries(rows.map((r) => [r.id, r.locked ? x[r.id] : { ...x[r.id], status: s }])));

  const save = async () => {
    setBusy(true);
    try {
      await api('/staff/attendance', {
        method: 'PUT',
        body: { entries: changed.map((r) => ({ employeeId: r.id, date, status: edits[r.id].status, overtime: Number(edits[r.id].overtime.replace(',', '.')) || 0, note: r.note })) },
      });
      notify(`Pointage du ${fdate(date)} enregistré (${changed.length} employé${changed.length > 1 ? 's' : ''})`); reload();
    } catch (e) { notify((e as Error).message); } finally { setBusy(false); }
  };
  const count = (s: AttStatus) => rows.filter((r) => edits[r.id]?.status === s).length;

  return (
    <>
      <button className="link-btn" onClick={() => nav('/personnel')}><Icon name="left" size={16} />Personnel</button>
      <PageHead title="Pointage du jour" sub="Tout le monde est présent par défaut : corrigez seulement les absents, puis enregistrez.">
        {write && <button className="btn btn-green" disabled={busy || !changed.length} onClick={save}><Icon name="check" size={18} />Enregistrer{changed.length ? ` (${changed.length})` : ''}</button>}
      </PageHead>
      <div className="month-bar">
        <button className="mini" aria-label="Jour précédent" onClick={() => setDate(shiftDay(date, -1))}><Icon name="left" size={16} /></button>
        <input className="inp" type="date" value={date} max={todayISO()} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Date" style={{ width: 180 }} />
        <button className="mini" aria-label="Jour suivant" disabled={date >= todayISO()} onClick={() => setDate(shiftDay(date, 1))}><Icon name="right" size={16} /></button>
        {date !== todayISO() && <button className="link-btn" onClick={() => setDate(todayISO())}>Aujourd’hui</button>}
        {unsaved && <Pill label="Pas encore enregistré" cls="p-orange" />}
      </div>
      <section className="card">
        {write && rows.length > 0 && (
          <div className="card-h">
            <span className="muted" style={{ fontSize: 14 }}>{ATT_ORDER.filter((s) => count(s)).map((s) => `${count(s)} ${ATT_PLURAL[s][count(s) > 1 ? 1 : 0]}`).join(' • ') || 'Aucun pointage'}</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button className="btn btn-ghost btn-sm" onClick={() => allTo('PRESENT')}>Tous présents</button>
              <button className="btn btn-ghost btn-sm" onClick={() => allTo('FERIE')}>Jour férié pour tous</button>
            </div>
          </div>
        )}
        {error && <div className="err">{error}</div>}
        {loading && !data ? <Spinner /> : !rows.length ? (
          <div className="empty" style={{ padding: 32 }}>Aucun employé actif. <button className="link-btn" onClick={() => nav('/personnel')}>Ajouter des employés</button></div>
        ) : (
          <div className="day-list">
            {rows.map((r) => {
              const e = edits[r.id] ?? { status: null, overtime: '' };
              return (
                <div key={r.id} className="day-row">
                  <button className="day-who link-btn" onClick={() => nav('/personnel/' + r.id)}>
                    <b>{r.name}</b>
                    <span className="muted" style={{ fontSize: 12.5, fontWeight: 500 }}>{[r.position, r.rest && 'jour de repos', r.locked && 'mois payé (verrouillé)'].filter(Boolean).join(' • ') || ' '}</span>
                  </button>
                  <div className="att-pick" role="radiogroup" aria-label={`Statut de ${r.name}`}>
                    {ATT_ORDER.map((s) => (
                      <button key={s} role="radio" aria-checked={e.status === s} disabled={!write || r.locked} title={ATT[s].label}
                        className={'att-opt sm ' + (e.status === s ? 'on ' + ATT[s].cls : '')} onClick={() => set(r.id, { status: e.status === s && r.rest ? null : s })}>{ATT[s].label}</button>
                    ))}
                  </div>
                  <label className="day-ot">H. sup<input className="inp sm" inputMode="decimal" disabled={!write || r.locked} value={e.overtime} onChange={(x) => set(r.id, { overtime: x.target.value })} placeholder="0" style={{ width: 64 }} /></label>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
