import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { type Company, logoStyle } from '../../components/DocSheet';
import { api } from '../../lib/api';
import { dh, fdate, PAY_METHODS } from '../../lib/format';
import { ADJ, ATT, type AttStatus, type EmployeeMonth, nfmt, PAY_TYPES, RATE_UNIT } from '../../lib/staff';
import { amountInWords } from '../../lib/words';
import { Icon, Spinner, useData } from '../../lib/ui';
import { PayBreakdown } from './EmployeeView';

/** Fiche de paie imprimable (nouvel onglet) : « Imprimer » → « Enregistrer au format PDF ». */
export default function PrintPayslip() {
  const { id, month } = useParams();
  const { data, error } = useData(() => Promise.all([api<EmployeeMonth>(`/staff/employees/${id}/month?month=${month}`), api<Company>('/company')]), [id, month]);
  useEffect(() => {
    const st = document.createElement('style');
    st.textContent = '@page{size:A4;margin:12mm}';
    document.head.appendChild(st);
    return () => st.remove();
  }, []);
  useEffect(() => {
    if (!data) return;
    document.title = `Fiche de paie ${data[0].monthLabel} — ${data[0].employee.name}`;
    const t = window.setTimeout(() => window.print(), 600);
    return () => window.clearTimeout(t);
  }, [data]);
  if (error) return <div className="print-page"><div className="err">{error}</div></div>;
  if (!data) return <Spinner />;
  const [m, co] = data;
  const e = m.employee, p = m.pay, c = p.counts;
  const legal = [co.ice && `ICE ${co.ice}`, co.rc && `RC ${co.rc}`, co.ifiscal && `IF ${co.ifiscal}`, co.cnss && `CNSS ${co.cnss}`].filter(Boolean).join(' • ');

  return (
    <div className="print-page">
      <div className="print-bar">
        <button className="btn btn-ghost" onClick={() => window.close()}>Fermer</button>
        <button className="btn btn-green" onClick={() => window.print()}><Icon name="print" size={18} />Imprimer / Enregistrer en PDF</button>
      </div>
      <div className="sheet slip">
        <div className="slip-head">
          <div>
            {co.logoUrl ? <img src={co.logoUrl} alt="" style={logoStyle(co.logoSize)} /> : <b style={{ fontSize: 20 }}>{co.name}</b>}
            <div className="slip-co"><b>{co.name}</b>{co.address && <div>{co.address}{co.city && `, ${co.city}`}</div>}{co.phone && <div>Tél. {co.phone}</div>}{legal && <div>{legal}</div>}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="slip-title">FICHE DE PAIE</div>
            <div style={{ fontSize: 15, fontWeight: 700, textTransform: 'capitalize' }}>{m.monthLabel}</div>
            {m.payslip ? <div className="stamp" style={{ marginTop: 10, fontSize: 15 }}>PAYÉ</div> : <div style={{ marginTop: 8, color: '#B45309', fontWeight: 700 }}>Non payée — calcul provisoire</div>}
          </div>
        </div>

        <div className="slip-box">
          <div><div className="sheet-lbl">Employé</div><b style={{ fontSize: 15 }}>{e.name}</b>{e.position && <div>{e.position}</div>}</div>
          <div><div className="sheet-lbl">CIN</div>{e.cin ?? '—'}</div>
          <div><div className="sheet-lbl">Embauche</div>{e.hiredAt ? fdate(e.hiredAt) : '—'}</div>
          <div><div className="sheet-lbl">Rémunération</div>{PAY_TYPES[p.payType]} • {dh(p.rate)} {RATE_UNIT[p.payType]}</div>
        </div>

        <div className="sheet-lbl" style={{ marginTop: 18 }}>Pointage du mois</div>
        <div className="slip-kpis">
          {([['PRESENT', c.present], ['DEMI', c.demi], ['ABSENT', c.absent], ['CONGE', c.conge], ['MALADIE', c.maladie], ['FERIE', c.ferie]] as [AttStatus, number][]).map(([s, n]) => (
            <div key={s}><span>{ATT[s].label}</span><b>{n}</b></div>
          ))}
          <div><span>Heures sup.</span><b>{nfmt(c.overtime)} h</b></div>
        </div>

        {m.adjusts.length > 0 && <>
          <div className="sheet-lbl" style={{ marginTop: 18 }}>Avances, primes et retenues</div>
          <div className="slip-adj">
            {m.adjusts.map((a) => <div key={a.id}><span>{fdate(a.date)}</span><span>{ADJ[a.kind].label}{a.label && ` — ${a.label}`}</span><span className="r">{ADJ[a.kind].sign} {dh(a.amount)}</span></div>)}
          </div>
        </>}

        <div className="sheet-lbl" style={{ marginTop: 18 }}>Calcul</div>
        <PayBreakdown p={p} />
        {p.net > 0 && <p style={{ fontSize: 12.5, margin: '10px 0 0' }}>Arrêtée la présente fiche à la somme de : <b>{amountInWords(p.net)}</b>.</p>}
        {m.payslip && <p style={{ fontSize: 12.5, margin: '6px 0 0' }}>Payé le {fdate(m.payslip.paidAt)} en {PAY_METHODS[m.payslip.method].toLowerCase()}.</p>}

        <div className="slip-sign">
          <div>Signature de l’employé<br /><span>(lu et approuvé)</span></div>
          <div>Cachet et signature de l’employeur</div>
        </div>
        <p className="slip-note">Document interne de suivi des salaires. Il ne remplace pas le bulletin de paie légal (CNSS, AMO, IR).</p>
      </div>
    </div>
  );
}
