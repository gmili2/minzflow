import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { dh, fdate, norm, qtyFmt } from '../../lib/format';
import { Icon, PageHead, Pill, Spinner, useData } from '../../lib/ui';
import type { Product } from '../DocEdit';

type Detail = Product & {
  category: string | null; alertThreshold: number; lastIn: string | null; lastOut: string | null;
  levels: { warehouse: { id: string; name: string }; qty: number }[];
  moves: { id: string; date: string; kind: string; qty: number; reason: string; warehouse: { name: string } | null }[];
};

/** Recherche rapide : on tape une référence ou un nom, on voit tout de suite le stock par dépôt et les prix. */
export default function QuickSearch() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState('');
  const id = sp.get('p') ?? '';
  const list = useData(() => api<(Product & { category: string | null })[]>('/products'));
  const detail = useData(() => (id ? api<Detail>('/stock/product/' + id) : Promise.resolve(null)), [id]);
  const n = norm(q);
  const hits = (list.data ?? []).filter((p) => !n || norm(`${p.ref} ${p.name} ${p.category ?? ''}`).includes(n)).slice(0, n ? 30 : 12);
  const pick = (pid: string) => setSp({ p: pid }, { replace: true });
  useEffect(() => { if (!id && hits.length === 1 && n.length >= 2) pick(hits[0].id); }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  const d = detail.data;

  return (
    <>
      <PageHead title="Recherche rapide" sub="Retrouvez un article en un instant : stock par dépôt, prix et derniers mouvements." />
      <section className="card">
        <div className="search" style={{ maxWidth: 'none', margin: 0 }}>
          <Icon name="search" size={18} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Référence, désignation ou catégorie…" aria-label="Rechercher un article" />
        </div>
        {list.loading && !list.data ? <Spinner /> : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
            {hits.map((p) => (
              <button key={p.id} className={'chip' + (p.id === id ? ' on' : '')} onClick={() => pick(p.id)} title={p.name}>
                <b>{p.ref}</b>&nbsp;{p.name}{!p.isService && <span className="muted">&nbsp;• {qtyFmt(p.stock)} {p.unit}</span>}
              </button>
            ))}
            {!hits.length && <div className="empty" style={{ width: '100%' }}>Aucun article ne correspond.</div>}
          </div>
        )}
      </section>

      {id && (detail.loading && !d ? <Spinner /> : d && (
        <>
          <div className="stats">
            <div className="stat"><span className="muted">{d.ref} • {d.category ?? 'Sans catégorie'}</span><b>{d.name}</b></div>
            <div className="stat"><span className="muted">Stock total</span><b className={d.isService ? '' : d.stock <= 0 ? 'neg' : d.stock <= d.alertThreshold ? 'warn' : 'pos'}>{d.isService ? 'Prestation' : `${qtyFmt(d.stock)} ${d.unit}`}</b>{!d.isService && <span className="muted" style={{ fontSize: 12.5 }}>seuil d’alerte : {qtyFmt(d.alertThreshold)}</span>}</div>
            <div className="stat"><span className="muted">Prix d’achat HT</span><b>{dh(d.purchasePrice)}</b></div>
            <div className="stat"><span className="muted">Prix de vente HT</span><b>{dh(d.salePrice)}</b><span className="muted" style={{ fontSize: 12.5 }}>TVA {d.tvaRate} % • marge {dh(d.salePrice - d.purchasePrice)}</span></div>
          </div>
          <div className="grid2b">
            <section className="card">
              <div className="card-h"><h2><Icon name="warehouse" color="var(--brand)" />Stock par dépôt</h2></div>
              {d.levels.filter((l) => l.qty !== 0).length ? d.levels.filter((l) => l.qty !== 0).map((l) => (
                <div key={l.warehouse.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--line)', fontSize: 14.5 }}>
                  <span>{l.warehouse.name}</span><b className={l.qty < 0 ? 'neg' : ''}>{qtyFmt(l.qty)} {d.unit}</b>
                </div>
              )) : <div className="empty">{d.isService ? 'Une prestation n’a pas de stock.' : 'Aucun stock dans vos dépôts.'}</div>}
              <div style={{ display: 'flex', gap: 18, marginTop: 14, fontSize: 13.5 }} className="muted">
                <span>Dernière entrée : <b>{d.lastIn ? fdate(d.lastIn) : '—'}</b></span><span>Dernière sortie : <b>{d.lastOut ? fdate(d.lastOut) : '—'}</b></span>
              </div>
            </section>
            <section className="card">
              <div className="card-h"><h2><Icon name="history" color="var(--brand)" />Derniers mouvements</h2><button className="link-btn" onClick={() => nav('/stock/mouvements?p=' + d.id)}>Tout l’historique <Icon name="right" size={16} /></button></div>
              {d.moves.length ? d.moves.map((m) => (
                <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '9px 0', borderBottom: '1px solid var(--line)', fontSize: 13.5 }}>
                  <span><b>{m.reason}</b><br /><span className="muted">{new Date(m.date).toLocaleDateString('fr-FR')} • {m.warehouse?.name ?? '—'}</span></span>
                  <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{m.kind === 'ADJUST' && <Pill label="Inventaire" cls="p-blue" />}<b className={m.qty < 0 ? 'neg' : 'pos'}>{m.qty > 0 ? '+' : ''}{qtyFmt(m.qty)}</b></span>
                </div>
              )) : <div className="empty">Aucun mouvement.</div>}
            </section>
          </div>
        </>
      ))}
    </>
  );
}
