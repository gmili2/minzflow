import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { csvMoney, downloadCsv } from '../lib/docs';
import { dh, fdate } from '../lib/format';
import { Icon, PageHead, Pill, Spinner, useData } from '../lib/ui';

type Row = {
  id: string; number: string; date: string; dueDate: string | null; client: { id: string; name: string; phone: string | null } | null;
  totalTTC: number; paidAmount: number; rest: number; displayStatus: string; late: number;
};

/** Crédit client en détail : chaque facture non soldée, regroupée par client, avec l'ancienneté du retard. */
export default function CreditDetail() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const client = sp.get('client') ?? '';
  const all = useData(() => api<Row[]>('/credits/clients/detail'));
  const rows = (all.data ?? []).filter((r) => !client || r.client?.id === client);
  const clients = useMemo(() => [...new Map((all.data ?? []).filter((r) => r.client).map((r) => [r.client!.id, r.client!.name])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [all.data]);
  const groups = useMemo(() => {
    const m = new Map<string, { name: string; phone: string | null; rows: Row[] }>();
    for (const r of rows) {
      const k = r.client?.id ?? '—';
      const g = m.get(k) ?? { name: r.client?.name ?? '—', phone: r.client?.phone ?? null, rows: [] };
      g.rows.push(r); m.set(k, g);
    }
    return [...m.entries()].sort((a, b) => b[1].rows.reduce((s, r) => s + r.rest, 0) - a[1].rows.reduce((s, r) => s + r.rest, 0));
  }, [rows]);
  const age = (late: number) => (late <= 0 ? ['À échoir', 'p-gray'] : late <= 30 ? [`${late} j`, 'p-orange'] : [`${late} j`, 'p-red']) as [string, string];
  const buckets = [
    ['À échoir', rows.filter((r) => r.late <= 0)], ['1 à 30 jours', rows.filter((r) => r.late > 0 && r.late <= 30)],
    ['31 à 90 jours', rows.filter((r) => r.late > 30 && r.late <= 90)], ['Plus de 90 jours', rows.filter((r) => r.late > 90)],
  ] as const;
  const cols = '1.1fr 1fr 1fr 1.1fr 1.1fr 1.1fr .9fr';

  return (
    <>
      <PageHead title="Crédit client en détail" sub="Toutes les factures non soldées, client par client, avec leur retard.">
        <button className="btn btn-ghost" disabled={!rows.length} onClick={() => downloadCsv('credit-clients-detail.csv', [
          ['Client', 'Facture', 'Date', 'Échéance', 'Total TTC', 'Réglé', 'Reste', 'Jours de retard'],
          ...rows.map((r) => [r.client?.name ?? '', r.number, fdate(r.date), fdate(r.dueDate), csvMoney(r.totalTTC), csvMoney(r.paidAmount), csvMoney(r.rest), Math.max(0, r.late)]),
        ])}><Icon name="download" size={18} />Exporter</button>
      </PageHead>
      <div className="stats">
        {buckets.map(([l, list]) => <div key={l} className="stat"><span className="muted">{l} ({list.length})</span><b className={l === 'À échoir' || !list.length ? '' : 'neg'}>{dh(list.reduce((s, r) => s + r.rest, 0))}</b></div>)}
      </div>
      <section className="card">
        <div className="filters">
          <label className="fld">Client
            <select className="inp" value={client} onChange={(e) => setSp(e.target.value ? { client: e.target.value } : {}, { replace: true })} style={{ minWidth: 220 }}>
              <option value="">Tous les clients</option>{clients.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
            </select>
          </label>
        </div>
        {all.error && <div className="err">{all.error}</div>}
        {all.loading && !all.data ? <Spinner /> : !rows.length ? <div className="empty">Aucune facture impayée 👌</div> : groups.map(([id, g]) => (
          <div key={id} style={{ marginBottom: 22 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', padding: '6px 0' }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>{g.name} {g.phone && <span className="muted" style={{ fontWeight: 500, fontSize: 13 }}>• {g.phone}</span>}</h3>
              <b className="warn">Reste : {dh(g.rows.reduce((s, r) => s + r.rest, 0))}</b>
            </div>
            <div className="tbl">
              <div className="tr th" style={{ gridTemplateColumns: cols }}><span>Facture</span><span>Date</span><span>Échéance</span><span className="num">Total TTC</span><span className="num">Réglé</span><span className="num">Reste</span><span>Retard</span></div>
              {g.rows.map((r) => {
                const [l, c] = age(r.late);
                return (
                  <div key={r.id} className="tr clickable" style={{ gridTemplateColumns: cols }} onClick={() => nav('/factures/' + r.id)}>
                    <b>{r.number}</b><span>{fdate(r.date)}</span><span>{fdate(r.dueDate)}</span>
                    <span className="num" style={{ fontWeight: 500 }}>{dh(r.totalTTC)}</span><span className="num pos">{dh(r.paidAmount)}</span><span className="num warn">{dh(r.rest)}</span>
                    <span><Pill label={l} cls={c} /></span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </section>
    </>
  );
}
