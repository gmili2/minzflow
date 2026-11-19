import { useNavigate } from 'react-router-dom';
import type { Company as Co } from '../components/DocSheet';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { dh } from '../lib/format';
import { Icon, PageHead, Spinner, useData } from '../lib/ui';

/** Fiche de l'entreprise (lecture) : identité, mentions légales, coordonnées et banque. */
export default function Company() {
  const nav = useNavigate();
  const { can } = useAuth();
  const { data: co, error, loading } = useData(() => api<Co>('/company'));
  if (loading && !co) return <Spinner />;
  if (error || !co) return <div className="err">{error || 'Fiche introuvable'}</div>;

  const row = (label: string, value: string | number | null | undefined) => (value || value === 0) && (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '10px 0', borderBottom: '1px solid var(--line)', fontSize: 14.5 }}>
      <span className="muted">{label}</span><b style={{ textAlign: 'right', wordBreak: 'break-word' }}>{value}</b>
    </div>
  );

  return (
    <>
      <PageHead title="Entreprise" sub="Identité de votre société, reprise sur tous vos documents.">
        {can('parametres', 'write') && <button className="btn btn-green" onClick={() => nav('/parametres')}><Icon name="edit" size={18} />Modifier la fiche</button>}
      </PageHead>
      <section className="card" style={{ textAlign: 'center', padding: '40px 20px' }}>
        {co.logoUrl
          ? <img src={co.logoUrl} alt={`Logo ${co.name}`} style={{ maxWidth: 260, maxHeight: 120, objectFit: 'contain' }} />
          : <span className="logo-badge" style={{ width: 84, height: 84, fontSize: 36, margin: '0 auto', background: co.primaryColor }}>{co.name.slice(0, 1)}</span>}
        <h2 style={{ margin: '18px 0 4px', fontSize: 24, letterSpacing: '.02em' }}>{co.name.toUpperCase()}</h2>
        <p className="muted" style={{ margin: 0 }}>{[co.legalForm, co.capital && `au capital de ${co.capital}`].filter(Boolean).join(' ')}</p>
        <p className="muted" style={{ margin: '4px 0 0' }}>{[co.address, co.city].filter(Boolean).join(', ')}</p>
      </section>
      <div className="grid2b">
        <section className="card">
          <div className="card-h"><h2><Icon name="shield" color="var(--brand)" />Mentions légales</h2></div>
          {row('Forme juridique', co.legalForm)}{row('Capital', co.capital)}{row('ICE', co.ice)}{row('Registre de commerce (RC)', co.rc)}
          {row('Identifiant fiscal (IF)', co.ifiscal)}{row('Patente', co.patente)}{row('CNSS', co.cnss)}
          {!co.ice && !co.rc && !co.ifiscal && <div className="empty">Mentions légales non renseignées.</div>}
        </section>
        <section className="card">
          <div className="card-h"><h2><Icon name="phone" color="var(--brand)" />Coordonnées et banque</h2></div>
          {row('Adresse', [co.address, co.city].filter(Boolean).join(', '))}{row('Téléphone', co.phone)}{row('Email', co.email)}{row('Site web', co.website)}
          {row('Banque', co.bankName)}{row('RIB', co.rib)}
          {row('TVA par défaut', `${co.tvaDefault} %`)}{row('Délai de paiement', `${co.paymentDays} jours`)}{row('Validité des devis', `${co.quoteDays} jours`)}
          {row('Solde d’ouverture de caisse', dh(co.openingCash))}
        </section>
      </div>
    </>
  );
}
