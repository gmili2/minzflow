import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, del, patch, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dh, qtyFmt } from '../../lib/format';
import { Icon, Modal, PageHead, Pill, Spinner, useData, useToast } from '../../lib/ui';
import type { Warehouse } from './common';

export default function Warehouses() {
  const { can } = useAuth();
  const nav = useNavigate();
  const notify = useToast();
  const write = can('stocks', 'write');
  const { data, error, loading, reload } = useData(() => api<Warehouse[]>('/warehouses'));
  const [form, setForm] = useState<{ id?: string; name: string; city: string; address: string; isDefault: boolean } | null>(null);
  const [err, setErr] = useState('');
  const cols = '2fr 1.2fr 1fr 1fr 1.2fr 130px';

  const save = async () => {
    if (!form) return;
    setErr('');
    const body = { name: form.name, city: form.city || null, address: form.address || null, isDefault: form.isDefault };
    try {
      if (form.id) await patch('/warehouses/' + form.id, body); else await post('/warehouses', body);
      notify('Dépôt enregistré'); setForm(null); reload();
    } catch (e) { setErr((e as Error).message); }
  };
  const remove = async (w: Warehouse) => {
    if (!confirm(`Supprimer le dépôt « ${w.name} » ?`)) return;
    try { await del('/warehouses/' + w.id); notify('Dépôt supprimé'); reload(); } catch (e) { notify((e as Error).message); }
  };

  return (
    <>
      <PageHead title="Dépôts" sub="Vos lieux de stockage (magasin, entrepôt, showroom…). Le dépôt par défaut reçoit les mouvements des documents.">
        {write && <button className="btn btn-green" onClick={() => { setErr(''); setForm({ name: '', city: '', address: '', isDefault: false }); }}><Icon name="plus" size={18} />Nouveau dépôt</button>}
      </PageHead>
      {data && (
        <div className="stats">
          <div className="stat"><span className="muted">Dépôts</span><b>{data.length}</b></div>
          <div className="stat"><span className="muted">Valeur totale du stock (prix d’achat)</span><b>{dh(data.reduce((s, w) => s + w.value, 0))}</b></div>
        </div>
      )}
      <section className="card">
        {error && <div className="err">{error}</div>}
        {loading && !data ? <Spinner /> : (
          <div className="tbl">
            <div className="tr th" style={{ gridTemplateColumns: cols }}><span>Dépôt</span><span>Ville</span><span className="num">Articles</span><span className="num">Quantité</span><span className="num">Valeur</span><span /></div>
            {(data ?? []).map((w) => (
              <div key={w.id} className="tr clickable" style={{ gridTemplateColumns: cols }} onClick={() => nav('/stock/etat?w=' + w.id)}>
                <span><b>{w.name}</b> {w.isDefault && <Pill label="Par défaut" cls="p-green" />}{w.address && <><br /><span className="muted" style={{ fontSize: 12.5 }}>{w.address}</span></>}</span>
                <span>{w.city ?? '—'}</span><span className="num" style={{ fontWeight: 500 }}>{w.items}</span><span className="num" style={{ fontWeight: 500 }}>{qtyFmt(w.qty)}</span><span className="num">{dh(w.value)}</span>
                <span className="row-act" onClick={(e) => e.stopPropagation()}>
                  <button className="mini" title="Voir le stock" aria-label={`Voir le stock de ${w.name}`} onClick={() => nav('/stock/etat?w=' + w.id)}><Icon name="eye" size={15} /></button>
                  {write && <button className="mini" title="Modifier" aria-label={`Modifier ${w.name}`} onClick={() => { setErr(''); setForm({ id: w.id, name: w.name, city: w.city ?? '', address: w.address ?? '', isDefault: w.isDefault }); }}><Icon name="edit" size={15} /></button>}
                  {write && !w.isDefault && <button className="mini del" title="Supprimer" aria-label={`Supprimer ${w.name}`} onClick={() => remove(w)}><Icon name="trash" size={15} /></button>}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
      {form && (
        <Modal title={form.id ? 'Modifier le dépôt' : 'Nouveau dépôt'} onClose={() => setForm(null)}
          footer={<><button className="btn btn-ghost" onClick={() => setForm(null)}>Annuler</button><button className="btn btn-green" onClick={save} disabled={!form.name.trim()}>Enregistrer</button></>}>
          {err && <div className="err" style={{ marginBottom: 12 }}>{err}</div>}
          <div className="form">
            <label className="fld full">Nom *<input className="inp" autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex. Magasin Derb Omar" /></label>
            <label className="fld">Ville<input className="inp" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></label>
            <label className="fld">Adresse<input className="inp" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></label>
            <label className="toggle full"><input type="checkbox" checked={form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} />Dépôt par défaut (utilisé par les ventes et achats sans dépôt précisé)</label>
          </div>
        </Modal>
      )}
    </>
  );
}
