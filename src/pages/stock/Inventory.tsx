import { useMemo, useState } from 'react';
import { api, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dh, fdate, norm, qtyFmt, todayISO } from '../../lib/format';
import { Icon, PageHead, Pill, Spinner, useData, usePager, useToast } from '../../lib/ui';
import { loadLevels, numIn, type Levels, type VoucherRow } from './common';
import { VoucherView } from './Vouchers';

/** Saisie d'un inventaire : quantités comptées par article ; seules les lignes renseignées sont prises en compte. */
function Count({ levels, onDone, onCancel }: { levels: Levels; onDone: (id: string, n: string, gaps: number) => void; onCancel: () => void }) {
  const ws = levels.warehouses;
  const [warehouseId, setWarehouseId] = useState(ws.find((w) => w.isDefault)?.id ?? ws[0]?.id ?? '');
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState('');
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const products = levels.products.filter((p) => p.active);
  const cats = [...new Set(products.map((p) => p.category).filter(Boolean))] as string[];
  const rows = products.filter((p) => (!cat || p.category === cat) && (!q || norm(`${p.ref} ${p.name}`).includes(norm(q))));
  const filled = Object.entries(counted).filter(([, v]) => v.trim() !== '');
  const theo = (pid: string) => products.find((p) => p.id === pid)?.by[warehouseId] ?? 0;
  const gaps = filled.filter(([pid, v]) => numIn(v) !== theo(pid));
  const gapValue = useMemo(() => gaps.reduce((s, [pid, v]) => s + (numIn(v) - theo(pid)) * (products.find((p) => p.id === pid)?.purchasePrice ?? 0), 0), [gaps]); // eslint-disable-line react-hooks/exhaustive-deps
  const cols = '.8fr 2.4fr 1fr 1fr 1.1fr 1fr';

  const save = async () => {
    setErr('');
    const bad = filled.find(([, v]) => !(numIn(v) >= 0));
    if (bad) return setErr(`Quantité invalide pour ${products.find((p) => p.id === bad[0])?.name}`);
    if (!filled.length) return setErr('Saisissez au moins une quantité comptée');
    if (!confirm(`Valider l'inventaire ? ${gaps.length} écart(s) seront corrigés dans le stock.`)) return;
    setBusy(true);
    try {
      const r = await post<{ id: string; number: string; gaps: number }>('/stock/vouchers', { type: 'INV', warehouseId, date, note: note || null, lines: filled.map(([productId, v]) => ({ productId, qty: numIn(v) })) });
      onDone(r.id, r.number, r.gaps);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHead title="Nouvel inventaire" sub="Comptez le stock réel du dépôt. Laissez vide un article non compté : il ne sera pas modifié.">
        <button className="btn btn-ghost" onClick={onCancel}>Annuler</button>
        <button className="btn btn-green" onClick={save} disabled={busy || !filled.length}><Icon name="check" size={18} />{busy ? 'Validation…' : 'Valider l’inventaire'}</button>
      </PageHead>
      {err && <div className="err" role="alert">{err}</div>}
      <div className="stats">
        <div className="stat"><span className="muted">Articles comptés</span><b>{filled.length} / {products.length}</b></div>
        <div className="stat"><span className="muted">Écarts</span><b className={gaps.length ? 'warn' : ''}>{gaps.length}</b></div>
        <div className="stat"><span className="muted">Écart valorisé (achat)</span><b className={gapValue < 0 ? 'neg' : gapValue > 0 ? 'pos' : ''}>{dh(Math.round(gapValue))}</b></div>
      </div>
      <section className="card">
        <div className="filters">
          <label className="fld">Dépôt<select className="inp" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>{ws.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
          <label className="fld">Date<input className="inp" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="fld">Commentaire<input className="inp" value={note} maxLength={255} onChange={(e) => setNote(e.target.value)} placeholder="Ex. Inventaire annuel" /></label>
          <label className="fld">Catégorie<select className="inp" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Toutes</option>{cats.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className="fld">Recherche<input className="inp" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Réf., article…" /></label>
          <button className="btn btn-ghost" onClick={() => setCounted({ ...counted, ...Object.fromEntries(rows.filter((p) => !(counted[p.id] ?? '').trim()).map((p) => [p.id, String(p.by[warehouseId] ?? 0)])) })} title="Reprend le stock théorique pour les articles affichés non encore saisis">Reprendre le théorique</button>
        </div>
        <div className="tbl">
          <div className="tr th" style={{ gridTemplateColumns: cols }}><span>Réf.</span><span>Article</span><span className="num">Théorique</span><span>Compté</span><span className="num">Écart</span><span className="num">Valeur écart</span></div>
          {rows.map((p) => {
            const v = counted[p.id] ?? '';
            const t = p.by[warehouseId] ?? 0;
            const d = v.trim() === '' ? null : numIn(v) - t;
            return (
              <div key={p.id} className="tr" style={{ gridTemplateColumns: cols }}>
                <span className="muted">{p.ref}</span><b>{p.name}</b>
                <span className="num" style={{ fontWeight: 500 }}>{qtyFmt(t)} {p.unit}</span>
                <input className="inp" inputMode="decimal" value={v} onChange={(e) => setCounted({ ...counted, [p.id]: e.target.value })} aria-label={`Quantité comptée ${p.name}`} placeholder="—" />
                <span className={'num ' + (d === null || Number.isNaN(d) ? '' : d < 0 ? 'neg' : d > 0 ? 'pos' : '')}>{d === null || Number.isNaN(d) ? '—' : `${d > 0 ? '+' : ''}${qtyFmt(d)}`}</span>
                <span className="num" style={{ fontWeight: 500 }}>{d ? dh(Math.round(d * p.purchasePrice)) : '—'}</span>
              </div>
            );
          })}
          {!rows.length && <div className="empty">Aucun article stocké.</div>}
        </div>
      </section>
    </>
  );
}

export default function Inventory() {
  const { can } = useAuth();
  const notify = useToast();
  const [counting, setCounting] = useState(false);
  const [view, setView] = useState<string | null>(null);
  const { data, error, loading, reload } = useData(() => api<VoucherRow[]>('/stock/vouchers?type=INV'));
  const levels = useData(loadLevels, [data, counting]);
  const { slice, bar } = usePager(data ?? [], 15);
  const cols = '1.1fr .9fr 1.4fr 2.2fr .9fr .9fr 44px';

  if (counting) {
    return levels.data ? <Count levels={levels.data} onCancel={() => setCounting(false)} onDone={(id, n, g) => { setCounting(false); notify(`Inventaire ${n} validé — ${g} écart(s) corrigé(s)`); reload(); setView(id); }} /> : <Spinner />;
  }
  return (
    <>
      <PageHead title="Inventaires" sub="Comptez le stock réel d’un dépôt : les écarts avec le stock théorique sont corrigés à la validation.">
        {can('stocks', 'write') && <button className="btn btn-green" onClick={() => setCounting(true)}><Icon name="plus" size={18} />Nouvel inventaire</button>}
      </PageHead>
      <section className="card">
        {error && <div className="err">{error}</div>}
        {loading && !data ? <Spinner /> : (
          <div className="tbl">
            <div className="tr th" style={{ gridTemplateColumns: cols }}><span>N°</span><span>Date</span><span>Dépôt</span><span>Commentaire</span><span className="num">Comptés</span><span>Écarts</span><span /></div>
            {slice.map((v) => (
              <div key={v.id} className="tr clickable" style={{ gridTemplateColumns: cols }} onClick={() => setView(v.id)}>
                <b>{v.number}</b><span>{fdate(v.date)}</span><span>{v.warehouse}</span><span className="muted">{v.note ?? '—'}</span>
                <span className="num" style={{ fontWeight: 500 }}>{v.lines}</span><span>{v.gaps ? <Pill label={`${v.gaps} écart${v.gaps > 1 ? 's' : ''}`} cls="p-orange" /> : <Pill label="Conforme" cls="p-green" />}</span>
                <span className="row-act"><Icon name="right" size={16} /></span>
              </div>
            ))}
            {!data?.length && <div className="empty">Aucun inventaire pour l’instant.</div>}
          </div>
        )}
        {bar}
      </section>
      {view && <VoucherView id={view} onClose={() => setView(null)} onCancelled={() => { setView(null); reload(); }} />}
    </>
  );
}
