import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { downloadCsv, presets } from '../../lib/docs';
import { norm, qtyFmt } from '../../lib/format';
import { Icon, PageHead, Pill, Spinner, useData, usePager } from '../../lib/ui';
import type { Warehouse } from './common';

type Move = {
  id: string; date: string; kind: string; qty: number; reason: string; documentId: string | null; voucherId: string | null;
  product: { id: string; ref: string; name: string; unit: string }; warehouse: { id: string; name: string } | null;
};

export default function Movements() {
  const [sp] = useSearchParams();
  const [warehouseId, setWarehouseId] = useState('');
  const [kind, setKind] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const productId = sp.get('p') ?? '';
  const ws = useData(() => api<Warehouse[]>('/warehouses'));
  const { data, error, loading } = useData(() => api<Move[]>('/stock/movements?' + new URLSearchParams({
    ...(warehouseId && { warehouseId }), ...(kind && { kind }), ...(from && { from }), ...(to && { to }), ...(productId && { productId }),
  })), [warehouseId, kind, from, to, productId]);
  const rows = (data ?? []).filter((m) => !q || norm(`${m.product.ref} ${m.product.name} ${m.reason}`).includes(norm(q)));
  const { slice, bar } = usePager(rows, 20);
  const pr = presets();
  const cur = pr.find((p) => p.from === from && p.to === to)?.id;
  const cols = '1.1fr 2fr 1.2fr .9fr 1fr 2.2fr';
  const label = (m: Move) => (m.kind === 'ADJUST' ? ['Inventaire', 'p-blue'] : m.qty > 0 ? ['Entrée', 'p-green'] : ['Sortie', 'p-orange']) as [string, string];

  return (
    <>
      <PageHead title="Historique des mouvements" sub={productId && data?.[0] ? `Article : ${data[0].product.name}` : 'Toutes les entrées et sorties de stock : documents, bons de stock et inventaires.'}>
        <button className="btn btn-ghost" disabled={!rows.length} onClick={() => downloadCsv('mouvements-stock.csv', [
          ['Date', 'Réf.', 'Article', 'Dépôt', 'Type', 'Quantité', 'Unité', 'Motif'],
          ...rows.map((m) => [new Date(m.date).toLocaleString('fr-FR'), m.product.ref, m.product.name, m.warehouse?.name ?? '', label(m)[0], String(m.qty).replace('.', ','), m.product.unit, m.reason]),
        ])}><Icon name="download" size={18} />Exporter</button>
      </PageHead>
      <section className="card">
        <div className="filters">
          <div className="fld">Période<div className="chips">{pr.map((p) => <button key={p.id} className={'chip' + (cur === p.id ? ' on' : '')} onClick={() => { setFrom(p.from); setTo(p.to); }}>{p.label}</button>)}</div></div>
          <label className="fld">Du<input className="inp" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="fld">Au<input className="inp" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <label className="fld">Dépôt<select className="inp" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}><option value="">Tous</option>{(ws.data ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
          <label className="fld">Type<select className="inp" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Tous</option><option value="IN">Entrées</option><option value="OUT">Sorties</option><option value="ADJUST">Inventaires</option></select></label>
          <label className="fld">Recherche<input className="inp" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Article, n° de document…" /></label>
        </div>
        {error && <div className="err">{error}</div>}
        {loading && !data ? <Spinner /> : (
          <div className="tbl">
            <div className="tr th" style={{ gridTemplateColumns: cols }}><span>Date</span><span>Article</span><span>Dépôt</span><span>Type</span><span className="num">Quantité</span><span>Motif</span></div>
            {slice.map((m) => {
              const [l, c] = label(m);
              return (
                <div key={m.id} className="tr" style={{ gridTemplateColumns: cols }}>
                  <span>{new Date(m.date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</span>
                  <span><b>{m.product.name}</b> <span className="muted">{m.product.ref}</span></span>
                  <span>{m.warehouse?.name ?? '—'}</span>
                  <span><Pill label={l} cls={c} /></span>
                  <span className={'num ' + (m.qty < 0 ? 'neg' : 'pos')}>{m.qty > 0 ? '+' : ''}{qtyFmt(m.qty)} {m.product.unit}</span>
                  <span className="muted">{m.reason}</span>
                </div>
              );
            })}
            {!rows.length && <div className="empty">Aucun mouvement pour ces filtres.</div>}
          </div>
        )}
        {bar}
      </section>
    </>
  );
}
