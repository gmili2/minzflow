import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, del, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dh, fdate, PAY_METHODS, toCents, todayISO } from '../../lib/format';
import {
  ADJ, type AdjKind, ATT, ATT_ORDER, type AttStatus, curMonth, type EmployeeMonth, monthDays, nfmt, PAY_TYPES, type PayCalc, RATE_UNIT, restOf, shiftMonth,
  WEEK_ORDER, WEEKDAYS,
} from '../../lib/staff';
import { Icon, Modal, PageHead, Pill, Spinner, useData, useToast } from '../../lib/ui';
import { EmployeeModal, employeeForm } from './Employees';

/** Détail du calcul de la paie (fiche employé et état de paie). */
export function PayBreakdown({ p }: { p: PayCalc }) {
  const unit = RATE_UNIT[p.payType];
  const line = (l: string, v: string, strong?: boolean) => <div className="pay-line" style={strong ? { fontWeight: 800 } : undefined}><span>{l}</span><span>{v}</span></div>;
  return (
    <div className="pay-box">
      {line('Taux', `${dh(p.rate)} ${unit}`)}
      {p.payType === 'MOIS'
        ? line(`Salaire de base − ${nfmt(p.unpaidDays)} j non payé${p.unpaidDays >= 2 ? 's' : ''} (÷ 26)`, dh(p.basePay))
        : line(`${nfmt(p.paidDays)} jour${p.paidDays >= 2 ? 's' : ''} payé${p.paidDays >= 2 ? 's' : ''}${p.payType === 'HEURE' ? ` × ${p.hoursPerDay} h` : ''}`, dh(p.basePay))}
      {p.counts.overtime > 0 && line(`Heures supplémentaires (${nfmt(p.counts.overtime)} h)`, dh(p.overtimePay))}
      {line('Salaire brut', dh(p.gross), true)}
      {p.bonuses > 0 && line('+ Primes', dh(p.bonuses))}
      {p.deductions > 0 && line('− Retenues', dh(p.deductions))}
      {p.advances > 0 && line('− Avances déjà versées', dh(p.advances))}
      <div className={'pay-line pay-net' + (p.net < 0 ? ' neg' : '')}><span>Net à payer</span><span>{dh(p.net)}</span></div>
    </div>
  );
}

type DayForm = { date: string; status: AttStatus | null; overtime: string; note: string };

export default function EmployeeView() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const month = sp.get('mois') ?? curMonth();
  const setMonth = (m: string) => setSp({ mois: m }, { replace: true });
  const nav = useNavigate();
  const notify = useToast();
  const { can } = useAuth();
  const write = can('personnel', 'write');
  const { data, error, loading, reload } = useData(() => api<EmployeeMonth>(`/staff/employees/${id}/month?month=${month}`), [id, month]);
  const [dayF, setDayF] = useState<DayForm | null>(null);
  const [adj, setAdj] = useState<{ kind: AdjKind; amount: string; label: string; date: string; method: string } | null>(null);
  const [payF, setPayF] = useState<{ date: string; method: string } | null>(null);
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  if (error) return <div className="err">{error}</div>;
  if (loading && !data) return <Spinner />;
  if (!data) return null;
  const e = data.employee, p = data.pay, locked = !!data.payslip;
  const byDate = new Map(data.attendance.map((a) => [a.date, a]));
  const rest = restOf(e.restDays);
  const days = monthDays(month);
  const lead = WEEK_ORDER.indexOf(days[0].wd);
  const today = todayISO();
  const canEdit = write && !locked;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setErr('');
    try { await fn(); notify(ok); reload(); return true; } catch (x) { setErr((x as Error).message); notify((x as Error).message); return false; } finally { setBusy(false); }
  };
  const saveDay = async (f: DayForm) => {
    const overtime = Number(f.overtime.replace(',', '.')) || 0;
    if (await run(() => api('/staff/attendance', { method: 'PUT', body: { entries: [{ employeeId: e.id, date: f.date, status: f.status, overtime, note: f.note || null }] } }), f.status ? 'Pointage enregistré' : 'Pointage effacé')) setDayF(null);
  };
  /** Jours ouvrables passés sans pointage → présents. */
  const fillPresent = () => {
    const todo = days.filter((d) => d.date <= today && !rest.has(d.wd) && !byDate.has(d.date));
    if (!todo.length) return notify('Tous les jours ouvrables passés sont déjà pointés');
    if (!confirm(`Marquer ${todo.length} jour${todo.length > 1 ? 's' : ''} non pointé${todo.length > 1 ? 's' : ''} comme « Présent » ?`)) return;
    run(() => api('/staff/attendance', { method: 'PUT', body: { entries: todo.map((d) => ({ employeeId: e.id, date: d.date, status: 'PRESENT' })) } }), 'Jours marqués présents');
  };
  const saveAdj = async () => {
    if (!adj) return;
    const amount = toCents(adj.amount);
    if (!(amount > 0)) return setErr('Montant invalide');
    if (await run(() => post('/staff/adjusts', { employeeId: e.id, kind: adj.kind, amount, label: adj.label || null, date: adj.date, method: adj.method }), `${ADJ[adj.kind].label} enregistrée`)) setAdj(null);
  };
  const pay = async () => {
    if (!payF) return;
    if (await run(() => post('/staff/payroll/pay', { employeeId: e.id, month, date: payF.date, method: payF.method }), 'Paie versée et enregistrée en dépense')) setPayF(null);
  };
  const cancelPay = () => {
    if (!data.payslip || !confirm(`Annuler la paie de ${data.monthLabel} ? La dépense « Salaires » correspondante sera supprimée et le mois redeviendra modifiable.`)) return;
    run(() => del('/staff/payroll/' + data.payslip!.id), 'Paie annulée');
  };
  const c = p.counts;
  const defaultMonthDate = month === curMonth() ? today : days[days.length - 1].date;

  return (
    <>
      <button className="link-btn" onClick={() => nav('/personnel')}><Icon name="left" size={16} />Personnel</button>
      <PageHead title={e.name} sub={[e.position, PAY_TYPES[e.payType] + ' • ' + dh(e.rate) + ' ' + RATE_UNIT[e.payType], e.phone, e.cin && 'CIN ' + e.cin].filter(Boolean).join(' • ')}>
        {!e.active && <Pill label="Ne fait plus partie du personnel" cls="p-gray" />}
        {write && <button className="btn btn-ghost" onClick={() => setEdit(true)}><Icon name="edit" size={18} />Modifier la fiche</button>}
      </PageHead>

      <div className="month-bar">
        <button className="mini" aria-label="Mois précédent" onClick={() => setMonth(shiftMonth(month, -1))}><Icon name="left" size={16} /></button>
        <input className="inp" type="month" value={month} onChange={(x) => x.target.value && setMonth(x.target.value)} aria-label="Mois" style={{ width: 180 }} />
        <button className="mini" aria-label="Mois suivant" onClick={() => setMonth(shiftMonth(month, 1))}><Icon name="right" size={16} /></button>
        {month !== curMonth() && <button className="link-btn" onClick={() => setMonth(curMonth())}>Ce mois-ci</button>}
        {locked && <Pill label={`Paie versée le ${fdate(data.payslip!.paidAt)} : mois verrouillé`} cls="p-green" />}
      </div>

      <div className="att-stats">
        {([['PRESENT', c.present], ['DEMI', c.demi], ['ABSENT', c.absent], ['CONGE', c.conge], ['MALADIE', c.maladie], ['FERIE', c.ferie]] as [AttStatus, number][]).map(([s, n]) => (
          <div key={s} className={'att-stat ' + ATT[s].cls}><b>{n}</b><span>{ATT[s].label}</span></div>
        ))}
        <div className="att-stat p-gray"><b>{nfmt(c.overtime)} h</b><span>Heures sup.</span></div>
      </div>

      <section className="card">
        <div className="card-h">
          <h2>Pointage — {data.monthLabel}</h2>
          {canEdit && <button className="btn btn-ghost btn-sm" onClick={fillPresent} disabled={busy}><Icon name="check" size={16} />Jours non pointés → présents</button>}
        </div>
        {c.unmarked > 0 && !locked && <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>{c.unmarked} jour{c.unmarked > 1 ? 's' : ''} ouvrable{c.unmarked > 1 ? 's' : ''} passé{c.unmarked > 1 ? 's' : ''} sans pointage : {e.payType === 'MOIS' ? 'ils ne sont pas retirés du salaire.' : 'ils ne sont pas payés.'}</p>}
        <div className="cal" role="grid" aria-label={`Pointage de ${data.monthLabel}`}>
          {WEEK_ORDER.map((d) => <div key={d} className="cal-h" role="columnheader">{WEEKDAYS[d]}</div>)}
          {Array.from({ length: lead }, (_, i) => <div key={'x' + i} className="cal-d empty-d" aria-hidden="true" />)}
          {days.map((d) => {
            const a = byDate.get(d.date);
            const isRest = rest.has(d.wd);
            return (
              <button key={d.date} role="gridcell" className={'cal-d' + (isRest ? ' rest' : '') + (d.date === today ? ' today' : '') + (d.date > today ? ' future' : '')}
                disabled={!canEdit} aria-label={`${fdate(d.date)} : ${a ? ATT[a.status].label : isRest ? 'repos' : 'non pointé'}`}
                onClick={() => setDayF({ date: d.date, status: a?.status ?? 'PRESENT', overtime: a?.overtime ? String(a.overtime).replace('.', ',') : '', note: a?.note ?? '' })}>
                <span className="cal-n">{d.day}</span>
                {a ? <span className={'pill cal-p ' + ATT[a.status].cls} title={ATT[a.status].label}><span className="cal-long">{ATT[a.status].label}</span><span className="cal-short">{ATT[a.status].short}</span></span>
                  : isRest ? <span className="cal-rest">Repos</span> : null}
                {!!a?.overtime && <span className="cal-ot">+{nfmt(a.overtime)} h</span>}
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid-eq">
        <section className="card">
          <div className="card-h">
            <h2>Avances, primes et retenues</h2>
            {canEdit && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(Object.keys(ADJ) as AdjKind[]).map((k) => <button key={k} className="btn btn-ghost btn-sm" onClick={() => { setErr(''); setAdj({ kind: k, amount: '', label: '', date: defaultMonthDate, method: 'ESPECES' }); }}><Icon name="plus" size={15} />{ADJ[k].label}</button>)}
            </div>}
          </div>
          {data.adjusts.length ? (
            <div className="tbl">
              {data.adjusts.map((a) => (
                <div key={a.id} className="tr" style={{ gridTemplateColumns: '92px 90px minmax(0,1fr) 130px 44px', minWidth: 480 }}>
                  <span>{fdate(a.date)}</span><span><Pill label={ADJ[a.kind].label} cls={ADJ[a.kind].cls} /></span>
                  <span>{a.label || '—'}{a.kind === 'AVANCE' && <span className="muted" style={{ fontSize: 12.5 }}> • {PAY_METHODS[a.method]}</span>}</span>
                  <span className="num">{ADJ[a.kind].sign} {dh(a.amount)}</span>
                  <span className="row-act">{canEdit && <button className="mini del" aria-label="Supprimer" title="Supprimer" onClick={() => {
                    if (confirm(`Supprimer cette ${ADJ[a.kind].label.toLowerCase()} de ${dh(a.amount)} ?${a.kind === 'AVANCE' ? '\nLa dépense correspondante sera aussi supprimée.' : ''}`)) run(() => del('/staff/adjusts/' + a.id), 'Supprimé');
                  }}><Icon name="trash" size={15} /></button>}</span>
                </div>
              ))}
            </div>
          ) : <div className="empty">Aucune avance, prime ni retenue en {data.monthLabel}.</div>}
        </section>

        <section className="card">
          <div className="card-h">
            <h2>Paie de {data.monthLabel}</h2>
            {locked ? <Pill label={`Payée • ${PAY_METHODS[data.payslip!.method]}`} cls="p-green" /> : <Pill label="Non payée" cls="p-orange" />}
          </div>
          <PayBreakdown p={p} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14, justifyContent: 'flex-end' }}>
            <button className="btn btn-ghost" onClick={() => window.open(`/imprimer-paie/${e.id}/${month}`, '_blank')}><Icon name="print" size={18} />Imprimer la fiche</button>
            {write && locked && <button className="btn btn-red" onClick={cancelPay} disabled={busy}>Annuler la paie</button>}
            {write && !locked && <button className="btn btn-green" disabled={busy || p.net < 0} onClick={() => setPayF({ date: today, method: 'ESPECES' })}><Icon name="cash" size={18} />Payer {dh(p.net)}</button>}
          </div>
          {!locked && p.net < 0 && <p className="err" style={{ marginTop: 10 }}>Les avances et retenues dépassent le salaire : supprimez-en ou ajoutez une prime avant de payer.</p>}
        </section>
      </div>

      {dayF && (
        <Modal title={`Pointage du ${fdate(dayF.date)}`} onClose={() => setDayF(null)} footer={<>
          {byDate.has(dayF.date) && <button className="btn btn-ghost" style={{ marginRight: 'auto' }} disabled={busy} onClick={() => saveDay({ ...dayF, status: null })}>Effacer le pointage</button>}
          <button className="btn btn-ghost" onClick={() => setDayF(null)}>Annuler</button>
          <button className="btn btn-green" disabled={busy || !dayF.status} onClick={() => saveDay(dayF)}><Icon name="check" size={18} />Enregistrer</button>
        </>}>
          <div className="att-pick" role="radiogroup" aria-label="Statut du jour">
            {ATT_ORDER.map((s) => (
              <button key={s} role="radio" aria-checked={dayF.status === s} className={'att-opt ' + (dayF.status === s ? 'on ' + ATT[s].cls : '')} onClick={() => setDayF({ ...dayF, status: s })}>{ATT[s].label}</button>
            ))}
          </div>
          <div className="form" style={{ marginTop: 16 }}>
            <label className="fld">Heures supplémentaires<input className="inp" inputMode="decimal" value={dayF.overtime} onChange={(x) => setDayF({ ...dayF, overtime: x.target.value })} placeholder="0" /></label>
            <label className="fld">Note<input className="inp" value={dayF.note} onChange={(x) => setDayF({ ...dayF, note: x.target.value })} placeholder="ex. retard, motif…" /></label>
          </div>
        </Modal>
      )}

      {adj && (
        <Modal title={`${ADJ[adj.kind].label} — ${e.name}`} onClose={() => setAdj(null)} footer={<>
          <button className="btn btn-ghost" onClick={() => setAdj(null)}>Annuler</button>
          <button className="btn btn-green" disabled={busy || !adj.amount} onClick={saveAdj}><Icon name="check" size={18} />Enregistrer</button>
        </>}>
          {err && <div className="err" style={{ marginBottom: 12 }}>{err}</div>}
          <p className="muted" style={{ marginTop: 0 }}>{ADJ[adj.kind].help}</p>
          <div className="form">
            <label className="fld">Montant (DH) *<input className="inp" autoFocus inputMode="decimal" value={adj.amount} onChange={(x) => setAdj({ ...adj, amount: x.target.value })} /></label>
            <label className="fld">Date<input className="inp" type="date" value={adj.date} min={days[0].date} max={days[days.length - 1].date} onChange={(x) => setAdj({ ...adj, date: x.target.value })} /></label>
            {adj.kind === 'AVANCE' && <label className="fld">Payée en<select className="inp" value={adj.method} onChange={(x) => setAdj({ ...adj, method: x.target.value })}>{Object.entries(PAY_METHODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
            <label className={'fld' + (adj.kind === 'AVANCE' ? '' : ' full')}>Motif<input className="inp" value={adj.label} onChange={(x) => setAdj({ ...adj, label: x.target.value })} /></label>
          </div>
        </Modal>
      )}

      {payF && (
        <Modal title={`Payer ${e.name} — ${data.monthLabel}`} onClose={() => setPayF(null)} footer={<>
          <button className="btn btn-ghost" onClick={() => setPayF(null)}>Annuler</button>
          <button className="btn btn-green" disabled={busy} onClick={pay}><Icon name="cash" size={18} />Confirmer le paiement de {dh(p.net)}</button>
        </>}>
          {err && <div className="err" style={{ marginBottom: 12 }}>{err}</div>}
          <PayBreakdown p={p} />
          {c.unmarked > 0 && <p className="muted" style={{ fontSize: 13 }}>Attention : {c.unmarked} jour{c.unmarked > 1 ? 's' : ''} ouvrable{c.unmarked > 1 ? 's' : ''} non pointé{c.unmarked > 1 ? 's' : ''} ce mois-ci.</p>}
          <div className="form" style={{ marginTop: 14 }}>
            <label className="fld">Date du paiement<input className="inp" type="date" value={payF.date} onChange={(x) => setPayF({ ...payF, date: x.target.value })} /></label>
            <label className="fld">Payé en<select className="inp" value={payF.method} onChange={(x) => setPayF({ ...payF, method: x.target.value })}>{Object.entries(PAY_METHODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          </div>
          <p className="muted" style={{ fontSize: 13, marginBottom: 0 }}>{p.net > 0 ? `Une dépense « Salaires » de ${dh(p.net)} sera créée (trésorerie et bilan). ` : ''}Le mois sera verrouillé : pour le modifier, il faudra annuler la paie.</p>
        </Modal>
      )}

      {edit && <EmployeeModal initial={employeeForm(e)} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); reload(); }} />}
    </>
  );
}

