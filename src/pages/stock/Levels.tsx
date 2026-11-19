import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { csvMoney, downloadCsv } from '../../lib/docs';
import { dh, norm, qtyFmt } from '../../lib/format';
import { Icon, PageHead, Pill, Spinner, useData, usePager } from '../../lib/ui';
import { loadLevels } from './common';

/** « Mon stock » : quantités et valeur par dépôt (ou tous dépôts côte à côte). */
export default function Levels() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const w = sp.get('w') ?? '';
  const [q, setQ] = useState('');
  const [onlyStock, setOnlyStock] = useState(true);
  const { data, error, loading } = useData(loadLevels);
  const ws = data?.warehouses ?? [];
  const qtyOf = (p: { stock: number; by: Record<string, number> }) => (w ? p.by[w] ?? 0 : p.stock);
  const rows = (data?.products ?? []).filter((p) => (!onlyStock || qtyOf(p) !== 0) && (!q || norm(`${p.ref} ${p.name} ${p.category ?? ''}`).includes(norm(q))));
  const { slice, bar } = usePager(rows, 20);
  const value = rows.reduce((s, p) => s + Math.max(0, qtyOf(p)) * p.purchasePrice, 0);
  const saleValue = rows.reduce((s, p) => s + Math.max(0, qtyOf(p)) * p.salePrice, 0);
  const multi = !w && ws.length > 1;
  const cols = `.8fr 2.2fr ${multi ? ws.map(() => '1fr').join(' ') + ' ' : ''}1fr 1.2fr`;

  return (
    <>
      <PageHead title="Mon stock" sub="État du stock à l’instant, par dépôt, avec sa valeur au prix d’achat.">
        <button className="btn btn-ghost" disabled={!rows.length} onClick={() => downloadCsv('mon-stock.csv', [
          ['Réf.', 'Article', 'Catégorie', ...(multi ? ws.map((x) => x.name) : []), 'Quantité', 'Unité', 'Prix achat HT', 'Valeur'],
          ...rows.map((p) => [p.ref, p.name, p.category ?? '', ...(multi ? ws.map((x) => String(p.by[x.id] ?? 0).replace('.', ',')) : []), String(qtyOf(p)).replace('.', ','), p.unit, csvMoney(p.purchasePrice), csvMoney(Math.max(0, qtyOf(p)) * p.purchasePrice)]),
        ])}><Icon name="download" size={18} />Exporter</button>
        <button className="btn btn-green" onClick={() => nav('/stock/inventaire')}><Icon name="clipboard" size={18} />Faire un inventaire</button>
      </PageHead>
      <div className="stats">
        <div className="stat"><span className="muted">Articles en stock</span><b>{rows.filter((p) => qtyOf(p) > 0).length}</b></div>
        <div className="stat"><span className="muted">Valeur au prix d’achat</span><b>{dh(value)}</b></div>
        <div className="stat"><span className="muted">Valeur au prix de vente</span><b>{dh(saleValue)}</b></div>
        <div className="stat"><span className="muted">Ruptures</span><b className="neg">{(data?.products ?? []).filter((p) => p.active && qtyOf(p) <= 0).length}</b></div>
      </div>
      <section className="card">
        <div className="toolbar" style={{ marginBottom: 14 }}>
          <div className="tabs">
            <button className={'tab' + (!w ? ' on' : '')} onClick={() => setSp({}, { replace: true })}>Tous les dépôts</button>
            {ws.map((x) => <button key={x.id} className={'tab' + (w === x.id ? ' on' : '')} onClick={() => setSp({ w: x.id }, { replace: true })}>{x.name}</button>)}
          </div>
        </div>
        <div className="filters">
          <label className="fld">Recherche<input className="inp" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Réf., article, catégorie…" /></label>
          <div className="fld">Afficher<div className="chips">
            <button className={'chip' + (onlyStock ? ' on' : '')} onClick={() => setOnlyStock(true)}>Articles en stock</button>
            <button className={'chip' + (!onlyStock ? ' on' : '')} onClick={() => setOnlyStock(false)}>Tout le catalogue</button>
          </div></div>
        </div>
        {error && <div className="err">{error}</div>}
        {loading && !data ? <Spinner /> : (
          <div className="tbl">
            <div className="tr th" style={{ gridTemplateColumns: cols }}>
              <span>Réf.</span><span>Article</span>{multi && ws.map((x) => <span key={x.id} className="num">{x.name}</span>)}<span className="num">{multi ? 'Total' : 'Quantité'}</span><span className="num">Valeur</span>
            </div>
            {slice.map((p) => {
              const qty = qtyOf(p);
              return (
                <div key={p.id} className="tr clickable" style={{ gridTemplateColumns: cols }} onClick={() => nav('/stock/recherche?p=' + p.id)}>
                  <span className="muted">{p.ref}</span>
                  <span><b>{p.name}</b> {qty <= 0 ? <Pill label="Rupture" cls="p-red" /> : !w && qty <= p.alertThreshold ? <Pill label="Stock bas" cls="p-orange" /> : null}</span>
                  {multi && ws.map((x) => <span key={x.id} className="num" style={{ fontWeight: 500 }}>{p.by[x.id] ? qtyFmt(p.by[x.id]) : '—'}</span>)}
                  <span className={'num ' + (qty < 0 ? 'neg' : '')}>{qtyFmt(qty)} {p.unit}</span>
                  <span className="num">{dh(Math.max(0, qty) * p.purchasePrice)}</span>
                </div>
              );
            })}
            {!rows.length && <div className="empty">Aucun article pour ces filtres.</div>}
          </div>
        )}
        {bar}
      </section>
    </>
  );
}
