import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, del, patch, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { dh } from '../lib/format';
import { Icon, Modal, PageHead, Spinner, useData, useToast } from '../lib/ui';

type Cat = { id: string; name: string; count: number; total: number };

export default function ExpenseCategories() {
  const { can } = useAuth();
  const nav = useNavigate();
  const notify = useToast();
  const write = can('depenses', 'write');
  const { data, error, loading, reload } = useData(() => api<Cat[]>('/expense-categories'));
  const [form, setForm] = useState<{ id?: string; name: string } | null>(null);
  const [err, setErr] = useState('');
  const total = (data ?? []).reduce((s, c) => s + c.total, 0);
  const cols = '2fr 1fr 1.2fr 1.4fr 96px';

  const save = async () => {
    if (!form) return;
    setErr('');
    try {
      if (form.id) await patch('/expense-categories/' + form.id, { name: form.name }); else await post('/expense-categories', { name: form.name });
      notify(form.id ? 'Catégorie renommée (dépenses mises à jour)' : 'Catégorie ajoutée'); setForm(null); reload();
    } catch (e) { setErr((e as Error).message); }
  };
  const remove = async (c: Cat) => {
    if (!confirm(`Supprimer la catégorie « ${c.name} » ?`)) return;
    try { await del('/expense-categories/' + c.id); notify('Catégorie supprimée'); reload(); } catch (e) { notify((e as Error).message); }
  };

  return (
    <>
      <PageHead title="Catégories de dépenses" sub="Classez vos dépenses (loyer, salaires, transport…) pour suivre où va l’argent.">
        {write && <button className="btn btn-green" onClick={() => { setErr(''); setForm({ name: '' }); }}><Icon name="plus" size={18} />Nouvelle catégorie</button>}
      </PageHead>
      <section className="card">
        {error && <div className="err">{error}</div>}
        {loading && !data ? <Spinner /> : (
          <div className="tbl">
            <div className="tr th" style={{ gridTemplateColumns: cols }}><span>Catégorie</span><span className="num">Dépenses</span><span className="num">Total TTC</span><span>Part</span><span /></div>
            {(data ?? []).map((c) => {
              const pct = total ? Math.round((c.total / total) * 100) : 0;
              return (
                <div key={c.id} className="tr" style={{ gridTemplateColumns: cols }}>
                  <b>{c.name}</b><span className="num" style={{ fontWeight: 500 }}>{c.count}</span><span className="num">{dh(c.total)}</span>
                  <span className="bar-row" style={{ margin: 0 }}><span className="bar-track"><span className="bar-fill" style={{ width: pct + '%' }} /></span><span className="muted" style={{ minWidth: 38, textAlign: 'right' }}>{pct} %</span></span>
                  <span className="row-act">
                    <button className="mini" title="Voir les dépenses" aria-label={`Voir les dépenses ${c.name}`} onClick={() => nav('/depenses?cat=' + encodeURIComponent(c.name))}><Icon name="eye" size={15} /></button>
                    {write && <button className="mini" title="Renommer" aria-label={`Renommer ${c.name}`} onClick={() => { setErr(''); setForm({ id: c.id, name: c.name }); }}><Icon name="edit" size={15} /></button>}
                    {write && !c.count && <button className="mini del" title="Supprimer" aria-label={`Supprimer ${c.name}`} onClick={() => remove(c)}><Icon name="trash" size={15} /></button>}
                  </span>
                </div>
              );
            })}
            {!data?.length && <div className="empty">Aucune catégorie.</div>}
          </div>
        )}
      </section>
      {form && (
        <Modal title={form.id ? 'Renommer la catégorie' : 'Nouvelle catégorie'} onClose={() => setForm(null)}
          footer={<><button className="btn btn-ghost" onClick={() => setForm(null)}>Annuler</button><button className="btn btn-green" onClick={save} disabled={!form.name.trim()}>Enregistrer</button></>}>
          {err && <div className="err" style={{ marginBottom: 12 }}>{err}</div>}
          <label className="fld">Nom<input className="inp" autoFocus maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && form.name.trim() && save()} /></label>
          {form.id && <p className="muted" style={{ fontSize: 12.5 }}>Les dépenses de cette catégorie seront reclassées sous le nouveau nom.</p>}
        </Modal>
      )}
    </>
  );
}
