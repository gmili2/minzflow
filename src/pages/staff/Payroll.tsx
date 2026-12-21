import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { csvMoney, downloadCsv } from '../../lib/docs';
import { dh, fdate, PAY_METHODS } from '../../lib/format';
import { curMonth, nfmt, PAY_TYPES, type PayCalc, shiftMonth } from '../../lib/staff';
import { Icon, PageHead, Pill, Spinner, useData } from '../../lib/ui';

type Row = { employee: { id: string; name: string; position: string | null; active: boolean }; pay: PayCalc; payslip: { id: string; paidAt: string; method: string } | null };

/** État de paie du mois : brut, primes, retenues, avances, net, et statut de chaque employé. */
export default function Payroll() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const month = sp.get('mois') ?? curMonth();
  const setMonth = (m: string) => setSp({ mois: m }, { replace: true });
  const { data, error, loading } = useData(() => api<{ month: string; monthLabel: string; rows: Row[] }>('/staff/payroll?month=' + month), [month]);
  const rows = data?.rows ?? [];
  const sum = (k: keyof Pick<PayCalc, 'gross' | 'bonuses' | 'deductions' | 'advances' | 'net'>) => rows.reduce((s, r) => s + r.pay[k], 0);
  const paid = rows.filter((r) => r.payslip);
  const toPay = rows.filter((r) => !r.payslip).reduce((s, r) => s + Math.max(0, r.pay.net), 0);
  const cols = '1.8fr .8fr 1fr .9fr .9fr .9fr 1fr 1.1fr';

  return (
    <>
      <button className="link-btn" onClick={() => nav('/personnel')}><Icon name="left" size={16} />Personnel</button>
      <PageHead title="Paie du mois" sub="Calcul automatique à partir du pointage, des primes, retenues et avances. Ouvrez un employé pour le payer.">
        <button className="btn btn-ghost" disabled={!rows.length} onClick={() => downloadCsv(`paie-${month}.csv`, [
          ['Employé', 'Type', 'Jours payés', 'Heures sup', 'Brut', 'Primes', 'Retenues', 'Avances', 'Net', 'Statut'],
          ...rows.map((r) => [r.employee.name, PAY_TYPES[r.pay.payType], nfmt(r.pay.paidDays), nfmt(r.pay.counts.overtime), csvMoney(r.pay.gross), csvMoney(r.pay.bonuses), csvMoney(r.pay.deductions), csvMoney(r.pay.advances), csvMoney(r.pay.net), r.payslip ? 'Payé le ' + fdate(r.payslip.paidAt) : 'À payer']),
        ])}><Icon name="download" size={18} />Exporter</button>
      </PageHead>
      <div className="month-bar">
        <button className="mini" aria-label="Mois précédent" onClick={() => setMonth(shiftMonth(month, -1))}><Icon name="left" size={16} /></button>
        <input className="inp" type="month" value={month} onChange={(x) => x.target.value && setMonth(x.target.value)} aria-label="Mois" style={{ width: 180 }} />
        <button className="mini" aria-label="Mois suivant" onClick={() => setMonth(shiftMonth(month, 1))}><Icon name="right" size={16} /></button>
        {month !== curMonth() && <button className="link-btn" onClick={() => setMonth(curMonth())}>Ce mois-ci</button>}
      </div>
      <div className="stats">
        <div className="stat"><span className="muted">Masse salariale brute</span><b>{dh(sum('gross') + sum('bonuses') - sum('deductions'))}</b></div>
        <div className="stat"><span className="muted">Avances déjà versées</span><b>{dh(sum('advances'))}</b></div>
        <div className="stat"><span className="muted">Reste à payer</span><b>{dh(toPay)}</b></div>
        <div className="stat"><span className="muted">Employés payés</span><b>{paid.length} / {rows.length}</b></div>
      </div>
      <section className="card">
        {error && <div className="err">{error}</div>}
        {loading && !data ? <Spinner /> : (
          <div className="tbl">
            <div className="tr th" style={{ gridTemplateColumns: cols }}><span>Employé</span><span className="num">Jours</span><span className="num">Brut</span><span className="num">Primes</span><span className="num">Retenues</span><span className="num">Avances</span><span className="num">Net</span><span>Statut</span></div>
            {rows.map((r) => (
              <div key={r.employee.id} className="tr clickable" style={{ gridTemplateColumns: cols, cursor: 'pointer' }} onClick={() => nav(`/personnel/${r.employee.id}?mois=${month}`)}>
                <span><b>{r.employee.name}</b><br /><span className="muted" style={{ fontSize: 13 }}>{[r.employee.position, PAY_TYPES[r.pay.payType]].filter(Boolean).join(' • ')}</span></span>
                <span className="num">{nfmt(r.pay.paidDays)}{r.pay.counts.overtime > 0 && <span className="muted" style={{ fontWeight: 500, fontSize: 12.5 }}><br />+{nfmt(r.pay.counts.overtime)} h</span>}</span>
                <span className="num">{dh(r.pay.gross)}</span><span className="num">{r.pay.bonuses ? dh(r.pay.bonuses) : '—'}</span>
                <span className="num">{r.pay.deductions ? dh(r.pay.deductions) : '—'}</span><span className="num">{r.pay.advances ? dh(r.pay.advances) : '—'}</span>
                <span className="num" style={r.pay.net < 0 ? { color: '#DC2626' } : undefined}>{dh(r.pay.net)}</span>
                <span>{r.payslip ? <Pill label={`Payé le ${fdate(r.payslip.paidAt)} • ${PAY_METHODS[r.payslip.method]}`} cls="p-green" /> : <Pill label={r.pay.counts.unmarked ? `À payer • ${r.pay.counts.unmarked} j non pointé${r.pay.counts.unmarked > 1 ? 's' : ''}` : 'À payer'} cls="p-orange" />}</span>
              </div>
            ))}
            {!rows.length && <div className="empty">Aucun employé sur ce mois.</div>}
            {rows.length > 1 && (
              <div className="tr" style={{ gridTemplateColumns: cols, fontWeight: 800, borderBottom: 0 }}>
                <span>Total</span><span /><span className="num">{dh(sum('gross'))}</span><span className="num">{dh(sum('bonuses'))}</span><span className="num">{dh(sum('deductions'))}</span><span className="num">{dh(sum('advances'))}</span><span className="num">{dh(sum('net'))}</span><span />
              </div>
            )}
          </div>
        )}
      </section>
    </>
  );
}
