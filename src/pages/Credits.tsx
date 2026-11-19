import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { csvMoney, downloadCsv } from '../lib/docs';
import { dh, fdate, norm, todayISO } from '../lib/format';
import { Icon, PageHead, Pill, Spinner, useData, usePager } from '../lib/ui';

type Row = { id: string; name: string; phone: string | null; city: string | null; invoices: number; open: number; total: number; paid: number; rest: number; overdue: number; oldestDue: string | null };

/** Crédit clients (ce qu'on nous doit) ou crédit fournisseurs (ce que nous devons), par tiers. */
export default function Credits({ kind }: { kind: 'clients' | 'fournisseurs' }) {
  const nav = useNavigate();
  const cli = kind === 'clients';
  const [q, setQ] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(true);
  const { data, error, loading } = useData(() => api<Row[]>('/credits/' + kind), [kind]);
  const rows = (data ?? []).filter((r) => (!onlyOpen || r.rest > 0) && (!q || norm(`${r.name} ${r.city ?? ''} ${r.phone ?? ''}`).includes(norm(q))));
  const { slice, bar } = usePager(rows, 15);
  const sum = (k: 'total' | 'paid' | 'rest' | 'overdue') => rows.reduce((s, r) => s + r[k], 0);
  const cols = '2fr 1fr 1.1fr 1.1fr 1.1fr 1fr 1fr 44px';
  const t = todayISO();

  return (
    <>
      <PageHead title={cli ? 'Crédit clients' : 'Crédit fournisseurs'} sub={cli ? 'Ce que vos clients vous doivent : factures non soldées, par client.' : 'Ce que vous devez à vos fournisseurs : factures d’achat non réglées.'}>
        <button className="btn btn-ghost" disabled={!rows.length} onClick={() => downloadCsv(`credit-${kind}.csv`, [
          [cli ? 'Client' : 'Fournisseur', 'Ville', 'Téléphone', 'Factures', 'Non soldées', 'Total TTC', 'Réglé', 'Reste dû', 'dont en retard', 'Plus ancienne échéance'],
          ...rows.map((r) => [r.name, r.city ?? '', r.phone ?? '', r.invoices, r.open, csvMoney(r.total), csvMoney(r.paid), csvMoney(r.rest), csvMoney(r.overdue), r.oldestDue ? fdate(r.oldestDue) : '']),
        ])}><Icon name="download" size={18} />Exporter</button>
        {cli && <button className="btn btn-green" onClick={() => nav('/credit/detail')}><Icon name="list" size={18} />Détail par facture</button>}
      </PageHead>
      <div className="stats">
        <div className="stat"><span className="muted">{cli ? 'Clients' : 'Fournisseurs'} avec un solde</span><b>{(data ?? []).filter((r) => r.rest > 0).length}</b></div>
        <div className="stat"><span className="muted">Total facturé (TTC)</span><b>{dh(sum('total'))}</b></div>
        <div className="stat"><span className="muted">Reste {cli ? 'à encaisser' : 'à payer'}</span><b className="warn">{dh(sum('rest'))}</b></div>
        <div className="stat"><span className="muted">dont en retard</span><b className="neg">{dh(sum('overdue'))}</b></div>
      </div>
      <section className="card">
        <div className="filters">
          <label className="fld">Recherche<input className="inp" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom, ville, téléphone…" /></label>
          <div className="fld">Afficher<div className="chips">
            <button className={'chip' + (onlyOpen ? ' on' : '')} onClick={() => setOnlyOpen(true)}>Soldes non nuls</button>
            <button className={'chip' + (!onlyOpen ? ' on' : '')} onClick={() => setOnlyOpen(false)}>Tous</button>
          </div></div>
        </div>
        {error && <div className="err">{error}</div>}
        {loading && !data ? <Spinner /> : (
          <div className="tbl">
            <div className="tr th" style={{ gridTemplateColumns: cols }}>
              <span>{cli ? 'Client' : 'Fournisseur'}</span><span className="num">Factures</span><span className="num">Total TTC</span><span className="num">Réglé</span><span className="num">Reste dû</span><span className="num">En retard</span><span>Échéance</span><span />
            </div>
            {slice.map((r) => (
              <div key={r.id} className="tr clickable" style={{ gridTemplateColumns: cols }} onClick={() => nav(cli ? `/credit/detail?client=${r.id}` : `/fournisseurs/${r.id}`)}>
                <span><b>{r.name}</b><br /><span className="muted" style={{ fontSize: 12.5 }}>{[r.city, r.phone].filter(Boolean).join(' • ') || '—'}</span></span>
                <span className="num" style={{ fontWeight: 500 }}>{r.open} / {r.invoices}</span>
                <span className="num" style={{ fontWeight: 500 }}>{dh(r.total)}</span>
                <span className="num pos">{dh(r.paid)}</span>
                <span className="num warn">{dh(r.rest)}</span>
                <span className="num neg">{r.overdue ? dh(r.overdue) : '—'}</span>
                <span>{r.oldestDue ? <Pill label={fdate(r.oldestDue)} cls={r.oldestDue < t ? 'p-red' : 'p-gray'} /> : '—'}</span>
                <span className="row-act"><Icon name="right" size={16} /></span>
              </div>
            ))}
            {!rows.length && <div className="empty">{data?.length ? 'Aucun solde pour ces filtres.' : `Aucune facture${cli ? '' : ' d’achat'} pour l’instant.`}</div>}
            {rows.length > 0 && (
              <div className="tr" style={{ gridTemplateColumns: cols, fontWeight: 700 }}>
                <span>Total</span><span /><span className="num">{dh(sum('total'))}</span><span className="num pos">{dh(sum('paid'))}</span><span className="num warn">{dh(sum('rest'))}</span><span className="num neg">{dh(sum('overdue'))}</span><span /><span />
              </div>
            )}
          </div>
        )}
        {bar}
      </section>
    </>
  );
}
