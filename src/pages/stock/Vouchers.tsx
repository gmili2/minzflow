import { useEffect, useState } from 'react';
import { api, del, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { presets } from '../../lib/docs';
import { dh, fdate, norm, qtyFmt, todayISO } from '../../lib/format';
import { Icon, Modal, PageHead, Spinner, useData, usePager, useToast } from '../../lib/ui';
import { loadLevels, numIn, ProductSearch, VOUCHER, type Levels, type Voucher, type VoucherRow } from './common';

/** Détail d'un bon de stock ou d'un inventaire, avec annulation (contre-passation des mouvements). */
export function VoucherView({ id, onClose, onCancelled }: { id: string; onClose: () => void; onCancelled: () => void }) {
  const { can } = useAuth();
  const notify = useToast();
  const { data: v, error, loading } = useData(() => api<Voucher>('/stock/vouchers/' + id), [id]);
  const [busy, setBusy] = useState(false);
  const inv = v?.type === 'INV';
  const cols = inv ? '.8fr 2.2fr 1fr 1fr 1fr' : '.8fr 2.4fr 1fr 1.2fr';
  const cancel = async () => {
    if (!v || !confirm(`Annuler ${v.number} ? Tous ses mouvements de stock seront contre-passés.`)) return;
    setBusy(true);
    try { await del('/stock/vouchers/' + v.id); notify(`${v.number} annulé — stock rétabli`); onCancelled(); } catch (e) { notify((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal wide title={v ? `${v.label} ${v.number}` : 'Bon de stock'} onClose={onClose}
      footer={<>
        {v && can('stocks', 'write') && <button className="btn btn-red" style={{ marginRight: 'auto' }} onClick={cancel} disabled={busy}><Icon name="undo" size={18} />Annuler ce bon</button>}
        <button className="btn btn-ghost" onClick={() => window.print()}><Icon name="print" size={18} />Imprimer</button>
        <button className="btn btn-green" onClick={onClose}>Fermer</button>
      </>}>
      {error && <div className="err">{error}</div>}
      {loading && !v ? <Spinner /> : v && (
        <>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 14, fontSize: 14 }}>
            <span><span className="muted">Date</span><br /><b>{fdate(v.date)}</b></span>
            <span><span className="muted">{v.type === 'BT' ? 'De' : 'Dépôt'}</span><br /><b>{v.warehouse}</b></span>
            {v.toWarehouse && <span><span className="muted">Vers</span><br /><b>{v.toWarehouse}</b></span>}
            {v.user && <span><span className="muted">Saisi par</span><br /><b>{v.user}</b></span>}
            {v.note && <span><span className="muted">Motif</span><br /><b>{v.note}</b></span>}
          </div>
          <div className="tbl">
            <div className="tr th" style={{ gridTemplateColumns: cols }}>
              <span>Réf.</span><span>Article</span>
              {inv ? <><span className="num">Théorique</span><span className="num">Compté</span><span className="num">Écart</span></> : <><span className="num">Quantité</span><span className="num">Valeur (achat)</span></>}
            </div>
            {v.lines.map((l) => (
              <div key={l.id} className="tr" style={{ gridTemplateColumns: cols }}>
                <span className="muted">{l.product.ref}</span><b>{l.product.name}</b>
                {inv ? <>
                  <span className="num" style={{ fontWeight: 500 }}>{qtyFmt(l.before ?? 0)}</span><span className="num">{qtyFmt(l.qty)} {l.product.unit}</span>
                  <span className={'num ' + (l.delta < 0 ? 'neg' : l.delta > 0 ? 'pos' : '')}>{l.delta > 0 ? '+' : ''}{qtyFmt(l.delta)}</span>
                </> : <>
                  <span className="num">{qtyFmt(l.qty)} {l.product.unit}</span><span className="num" style={{ fontWeight: 500 }}>{dh(Math.round(l.qty * l.product.purchasePrice))}</span>
                </>}
              </div>
            ))}
          </div>
          {inv && <p className="muted" style={{ fontSize: 13 }}>Écart valorisé : <b>{dh(Math.round(v.lines.reduce((s, l) => s + l.delta * l.product.purchasePrice, 0)))}</b></p>}
        </>
      )}
    </Modal>
  );
}

type Line = { productId: string; name: string; ref: string; unit: string; qty: string };

function VoucherForm({ type, levels, onClose, onSaved }: { type: 'BE' | 'BS' | 'BT'; levels: Levels; onClose: () => void; onSaved: (id: string, number: string) => void }) {
  const ws = levels.warehouses;
  const [warehouseId, setWarehouseId] = useState(ws.find((w) => w.isDefault)?.id ?? ws[0]?.id ?? '');
  const [toWarehouseId, setTo] = useState('');
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (type === 'BT' && (!toWarehouseId || toWarehouseId === warehouseId)) setTo(ws.find((w) => w.id !== warehouseId)?.id ?? ''); }, [type, warehouseId]); // eslint-disable-line react-hooks/exhaustive-deps
  const have = (pid: string) => levels.products.find((p) => p.id === pid)?.by[warehouseId] ?? 0;
  const out = type !== 'BE';
  const add = (p: Levels['products'][number]) => setLines((ls) => (ls.some((l) => l.productId === p.id) ? ls : [...ls, { productId: p.id, name: p.name, ref: p.ref, unit: p.unit, qty: '1' }]));

  const save = async () => {
    setErr('');
    if (!lines.length) return setErr('Ajoutez au moins un article');
    const body = lines.map((l) => ({ productId: l.productId, qty: numIn(l.qty) }));
    const bad = body.findIndex((l) => !(l.qty > 0));
    if (bad >= 0) return setErr(`Quantité invalide pour ${lines[bad].name}`);
    setBusy(true);
    try {
      const r = await post<{ id: string; number: string }>('/stock/vouchers', { type, warehouseId, toWarehouseId: type === 'BT' ? toWarehouseId : null, date, note: note || null, lines: body });
      onSaved(r.id, r.number);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Modal wide title={`Nouveau ${VOUCHER[type].one.toLowerCase()}`} onClose={onClose}
      footer={<><button className="btn btn-ghost" onClick={onClose}>Annuler</button><button className="btn btn-green" onClick={save} disabled={busy || !lines.length}><Icon name="check" size={18} />{busy ? 'Validation…' : 'Valider le bon'}</button></>}>
      {err && <div className="err" style={{ marginBottom: 12 }}>{err}</div>}
      <div className="form">
        <label className="fld">{type === 'BT' ? 'Dépôt de départ' : 'Dépôt'}<select className="inp" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>{ws.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
        {type === 'BT' && <label className="fld">Dépôt d’arrivée<select className="inp" value={toWarehouseId} onChange={(e) => setTo(e.target.value)}><option value="">— Choisir —</option>{ws.filter((w) => w.id !== warehouseId).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>}
        <label className="fld">Date<input className="inp" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className={'fld' + (type === 'BT' ? ' full' : '')}>Motif<input className="inp" value={note} maxLength={255} onChange={(e) => setNote(e.target.value)} placeholder={type === 'BE' ? 'Ex. Retour client, production…' : type === 'BS' ? 'Ex. Casse, usage interne…' : 'Ex. Réassort du showroom'} /></label>
      </div>
      {type === 'BT' && ws.length < 2 && <div className="err" style={{ marginTop: 12 }}>Créez d’abord un deuxième dépôt (Stock → Liste des dépôts).</div>}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', margin: '18px 0 10px' }}>
        <ProductSearch products={levels.products} onPick={add} extra={(p) => `${qtyFmt(p.by[warehouseId] ?? 0)} ${p.unit} ici`} />
      </div>
      <div className="tbl">
        <div className="tr th" style={{ gridTemplateColumns: '.8fr 2.2fr 1fr 1fr 40px' }}><span>Réf.</span><span>Article</span><span className="num">{out ? 'Disponible' : 'En stock'}</span><span>Quantité</span><span /></div>
        {lines.map((l, i) => {
          const avail = have(l.productId);
          const over = out && numIn(l.qty) > avail;
          return (
            <div key={l.productId} className="tr" style={{ gridTemplateColumns: '.8fr 2.2fr 1fr 1fr 40px' }}>
              <span className="muted">{l.ref}</span><b>{l.name}</b>
              <span className={'num ' + (over ? 'neg' : '')} style={{ fontWeight: 500 }}>{qtyFmt(avail)} {l.unit}</span>
              <input className="inp" inputMode="decimal" value={l.qty} autoFocus={i === lines.length - 1} onChange={(e) => setLines(lines.map((x) => (x.productId === l.productId ? { ...x, qty: e.target.value } : x)))} aria-label={`Quantité ${l.name}`} style={over ? { borderColor: 'var(--red, #DC2626)' } : undefined} />
              <button type="button" className="mini del" onClick={() => setLines(lines.filter((x) => x.productId !== l.productId))} aria-label={`Retirer ${l.name}`}><Icon name="trash" size={15} /></button>
            </div>
          );
        })}
        {!lines.length && <div className="empty">Recherchez un article ci-dessus pour l’ajouter au bon.</div>}
      </div>
    </Modal>
  );
}

/** Bons d'entrée (BE), de sortie (BS) ou de transfert (BT). */
export default function Vouchers({ type }: { type: 'BE' | 'BS' | 'BT' }) {
  const { can } = useAuth();
  const notify = useToast();
  const cfg = VOUCHER[type];
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const [view, setView] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const { data, error, loading, reload } = useData(() => api<VoucherRow[]>('/stock/vouchers?' + new URLSearchParams({ type, ...(from && { from }), ...(to && { to }) })), [type, from, to]);
  const levels = useData(loadLevels, [data]);
  const rows = (data ?? []).filter((v) => !q || norm(`${v.number} ${v.note ?? ''} ${v.warehouse} ${v.toWarehouse ?? ''}`).includes(norm(q)));
  const { slice, bar } = usePager(rows, 15);
  const pr = presets();
  const cur = pr.find((p) => p.from === from && p.to === to)?.id;
  const cols = type === 'BT' ? '1.1fr .9fr 1.3fr 1.3fr 2fr .8fr 44px' : '1.1fr .9fr 1.4fr 2.4fr .8fr .8fr 44px';
  useEffect(() => { setView(null); setForm(false); }, [type]);

  return (
    <>
      <PageHead title={cfg.title} sub={cfg.sub}>
        {can('stocks', 'write') && <button className="btn btn-green" onClick={() => setForm(true)} disabled={!levels.data}><Icon name="plus" size={18} />Nouveau {cfg.one.toLowerCase()}</button>}
      </PageHead>
      <section className="card">
        <div className="filters">
          <div className="fld">Période<div className="chips">{pr.map((p) => <button key={p.id} className={'chip' + (cur === p.id ? ' on' : '')} onClick={() => { setFrom(p.from); setTo(p.to); }}>{p.label}</button>)}</div></div>
          <label className="fld">Du<input className="inp" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="fld">Au<input className="inp" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <label className="fld">Recherche<input className="inp" value={q} onChange={(e) => setQ(e.target.value)} placeholder="N°, motif, dépôt…" /></label>
        </div>
        {error && <div className="err">{error}</div>}
        {loading && !data ? <Spinner /> : (
          <div className="tbl">
            <div className="tr th" style={{ gridTemplateColumns: cols }}>
              <span>N°</span><span>Date</span>{type === 'BT' ? <><span>De</span><span>Vers</span></> : <span>Dépôt</span>}<span>Motif</span><span className="num">Articles</span>{type !== 'BT' && <span className="num">Qté</span>}<span />
            </div>
            {slice.map((v) => (
              <div key={v.id} className="tr clickable" style={{ gridTemplateColumns: cols }} onClick={() => setView(v.id)}>
                <b>{v.number}</b><span>{fdate(v.date)}</span>
                {type === 'BT' ? <><span>{v.warehouse}</span><span>{v.toWarehouse}</span></> : <span>{v.warehouse}</span>}
                <span className="muted">{v.note ?? '—'}</span><span className="num" style={{ fontWeight: 500 }}>{v.lines}</span>{type !== 'BT' && <span className="num" style={{ fontWeight: 500 }}>{qtyFmt(v.qty)}</span>}
                <span className="row-act"><Icon name="right" size={16} /></span>
              </div>
            ))}
            {!rows.length && <div className="empty">Aucun {cfg.one.toLowerCase()}{data?.length ? ' pour ces filtres' : ''}.</div>}
          </div>
        )}
        {bar}
      </section>
      {form && levels.data && <VoucherForm type={type} levels={levels.data} onClose={() => setForm(false)} onSaved={(id, n) => { setForm(false); notify(`${cfg.one} ${n} validé — stock mis à jour`); reload(); setView(id); }} />}
      {view && <VoucherView id={view} onClose={() => setView(null)} onCancelled={() => { setView(null); reload(); }} />}
    </>
  );
}
