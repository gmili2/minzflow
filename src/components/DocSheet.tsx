import { useEffect, useState } from 'react';
import { totalsOf } from '../lib/totals';
import { TYPE_LABEL } from '../lib/docs';
import { dh, fdate, PAY_METHODS } from '../lib/format';
import { amountInWords } from '../lib/words';
import DocSheetModerne from './DocSheetModerne';

export type Company = {
  name: string; logoUrl: string | null; logoSize?: number; primaryColor: string; legalForm: string | null; ice: string | null; rc: string | null; ifiscal: string | null;
  patente: string | null; cnss: string | null; capital: string | null; address: string | null; city: string | null; phone: string | null; email: string | null;
  website: string | null; bankName: string | null; rib: string | null; footer: string | null; tvaDefault: number; paymentDays: number; quoteDays: number; openingCash: number;
  /** Modèle de mise en page choisi par le super-administrateur. */
  docLayout?: string;
};
/** Taille du logo d'en-tête : % de la taille standard (112 × 330 px max), réglable dans Paramètres. */
export const logoStyle = (pct = 100) => ({ maxHeight: Math.round(112 * pct / 100), maxWidth: Math.round(330 * pct / 100) });

export type Party = { id: string; name: string; ice: string | null; city: string | null; address: string | null; email: string | null; phone: string | null; contact: string | null };
/** Modes de paiement à imprimer : ceux des paiements reçus, sinon le mode prévu sur la facture. */
export const payModes = (doc: FullDoc) => {
  const used = doc.payments.length ? doc.payments.map((p) => p.method) : doc.payMethod ? [doc.payMethod] : [];
  return [...new Set(used)].map((m) => PAY_METHODS[m] ?? m).join(', ');
};

export type FullDoc = {
  id: string; type: string; number: string; status: string; displayStatus: string; date: string; dueDate: string | null; subject: string | null; notes: string | null;
  client: Party | null; supplier: Party | null; clientId: string | null; supplierId: string | null;
  totalHT: number; totalTVA: number; totalTTC: number; paidAmount: number; stockApplied: boolean; warehouse: { id: string; name: string } | null;
  reference: string | null; payMethod?: string | null; createdBy: string | null; project?: { id: string; code: string; name: string } | null;
  lines: { id: string; productId: string | null; designation: string; qty: number; unitPrice: number; discount: number; tvaRate: number; totalHT: number; ref: string | null; unit: string | null }[];
  payments: { id: string; date: string; amount: number; method: string; reference: string | null; note: string | null }[];
  source: { id: string; type: string; number: string } | null;
  children: { id: string; type: string; number: string; status: string }[];
};

const TITLE: Record<string, string> = {
  DEVIS: 'DEVIS', BL: 'BON DE LIVRAISON', FACTURE: 'FACTURE', AVOIR: 'AVOIR', BC: 'BON DE COMMANDE',
  DP: 'DEMANDE DE PRIX', BR: 'BON DE RÉCEPTION', FA: 'FACTURE D’ACHAT', RF: 'BON DE RETOUR',
};
const SUP = ['DP', 'BC', 'BR', 'FA', 'RF'];

/** Libellés des blocs selon le type de document. */
const PARTY_LBL: Record<string, string> = { BL: 'Livré à', DP: 'Fournisseur', BC: 'Fournisseur', BR: 'Fournisseur', FA: 'Fournisseur', RF: 'Fournisseur' };
const WORDS: Record<string, string> = {
  FACTURE: 'Arrêtée la présente facture', DEVIS: 'Arrêté le présent devis', AVOIR: 'Arrêté le présent avoir', FA: 'Arrêtée la présente facture',
  BC: 'Arrêté le présent bon de commande', DP: 'Arrêtée la présente demande', BR: 'Arrêté le présent bon', RF: 'Arrêté le présent bon',
};
/**
 * Vrai si les coins de l'image sont foncés (logo sur fond noir) : le filigrane est alors inversé,
 * sinon le fond donnerait un carré gris derrière le tableau.
 */
function useDarkBackground(src: string | null) {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    setDark(false);
    if (!src) return;
    const img = new Image();
    img.onload = () => {
      try {
        const n = 16, c = document.createElement('canvas');
        c.width = c.height = n;
        const g = c.getContext('2d', { willReadFrequently: true });
        if (!g) return;
        g.drawImage(img, 0, 0, n, n);
        const px = [[0, 0], [n - 1, 0], [0, n - 1], [n - 1, n - 1]].map(([x, y]) => g.getImageData(x, y, 1, 1).data);
        const opaque = px.filter((d) => d[3] > 200);
        setDark(opaque.length >= 3 && opaque.every((d) => 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2] < 70));
      } catch { /* image d'un autre domaine : on laisse le filigrane tel quel */ }
    };
    img.src = src;
  }, [src]);
  return dark;
}

const money = (c: number) => dh(c).replace(/\s?DH$/, '');
const pct = (n: number) => n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';

/**
 * Document au format papier A4 (toujours clair), utilisé à l'écran et à l'impression.
 * Mise en page : logo, n° et date, cadres « Information » / « Destinataire », tableau à en-tête couleur,
 * totaux encadrés, montant en lettres et pied de page société.
 */
export default function DocSheet({ doc, co }: { doc: FullDoc; co: Company }) {
  if (co.docLayout === 'moderne') return <DocSheetModerne doc={doc} co={co} />;
  return <DocSheetClassic doc={doc} co={co} />;
}

function DocSheetClassic({ doc, co }: { doc: FullDoc; co: Company }) {
  const darkLogo = useDarkBackground(co.logoUrl);
  const party = doc.client ?? doc.supplier;
  const showPrices = doc.type !== 'BL';
  const t = totalsOf(doc.lines);
  const gross = doc.lines.reduce((s, l) => s + Math.round(l.qty * l.unitPrice), 0);
  const discount = gross - t.ht;
  const rates = [...new Set(doc.lines.map((l) => l.discount))];
  const band = co.primaryColor || '#0A1172';
  const tint = band + '12';
  const paid = doc.displayStatus === 'PAYEE' || doc.displayStatus === 'PAYE';
  const title = TITLE[doc.type];
  const cols = showPrices ? '30px minmax(0,1fr) 60px 64px 64px 90px 84px 98px' : '34px minmax(0,1fr) 80px 90px';
  const info: [string, string | null | undefined][] = [
    ['Édité par', doc.createdBy],
    [doc.source ? (doc.source.type === 'BL' ? 'BL N°' : `${TYPE_LABEL[doc.source.type]} N°`) : '', doc.source?.number],
    [SUP.includes(doc.type) ? 'Réf. fournisseur' : 'Numéro BC', doc.reference],
    [doc.type === 'DEVIS' ? 'Valable jusqu’au' : doc.type === 'DP' ? 'Réponse avant le' : 'Échéance', doc.dueDate && doc.type !== 'AVOIR' ? fdate(doc.dueDate) : null],
    ['Mode de paiement', doc.type === 'FACTURE' ? payModes(doc) : null],
    ['Dépôt', doc.warehouse?.name],
    ['Objet', doc.subject],
  ];
  const dest: [string, string | null | undefined][] = [
    [SUP.includes(doc.type) ? 'Fournisseur' : 'Nom client', party?.name], ['Adresse', party?.address], ['Ville', party?.city],
    ['ICE', party?.ice], ['Téléphone', party?.phone],
  ];
  const kv = (rows: [string, string | null | undefined][]) => rows.filter(([k, v]) => k && v).map(([k, v]) => (
    <div key={k} className="fx-kv"><span>{k}</span><b>: {v}</b></div>
  ));

  return (
    <div className="sheet fx">
      {co.logoUrl && <img className={'fx-watermark' + (darkLogo ? ' dark' : '')} src={co.logoUrl} alt="" />}
      <div className="fx-top">
        {co.logoUrl ? <img className="fx-logo" src={co.logoUrl} alt={co.name} style={logoStyle(co.logoSize)} /> : <b className="fx-name" style={{ color: band }}>{co.name}</b>}
        {paid && <span className="stamp">{SUP.includes(doc.type) ? 'RÉGLÉE' : 'PAYÉE'}</span>}
        {doc.type === 'AVOIR' && <span className="stamp" style={{ borderColor: '#5B21B6', color: '#5B21B6' }}>AVOIR</span>}
      </div>

      <div className="fx-id">
        <div className="fx-kv"><span>{title} N°</span><b>: {doc.number}</b></div>
        <div className="fx-kv"><span>DATE</span><b>: {fdate(doc.date).replace(/\//g, '-')}</b></div>
      </div>

      <div className="fx-boxes">
        <div><div className="fx-box-h">INFORMATION</div>{kv(info)}</div>
        <div><div className="fx-box-h">{(PARTY_LBL[doc.type] ?? 'Destinataire').toUpperCase()}</div>{kv(dest)}</div>
      </div>

      <div className="fx-table">
        <div className="fx-tr fx-th" style={{ gridTemplateColumns: cols, background: band }}>
          <span className="c">#</span><span>DÉSIGNATION</span><span className="c">QTÉ</span><span className="c">UNITÉ</span>
          {showPrices && <><span className="c">TVA(%)</span><span className="c">PRIX U HT</span><span className="c">REMISE(%)</span><span className="c">TOTAL HT</span></>}
        </div>
        <div className="fx-body" style={{ background: tint, ['--fx-line' as string]: band + '33' }}>
          {doc.lines.map((l, i) => (
            <div key={l.id} className="fx-tr" style={{ gridTemplateColumns: cols }}>
              <span className="c">{i + 1}</span>
              <span className="fx-des">{l.designation}{l.ref && <span className="fx-ref"> — {l.ref}</span>}</span>
              <span className="c">{l.qty.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 3 })}</span>
              <span className="c">{(l.unit ?? 'u').toUpperCase()}</span>
              {showPrices && <><span className="c">{pct(l.tvaRate)}</span><span className="r">{money(l.unitPrice)}</span><span className="r">{pct(l.discount)}</span><span className="r">{money(l.totalHT)}</span></>}
            </div>
          ))}
          <div className="fx-tr fx-fill" style={{ gridTemplateColumns: cols }}>{Array.from({ length: showPrices ? 8 : 4 }, (_, i) => <span key={i} />)}</div>
        </div>
      </div>

      {showPrices && (
        <div className="fx-tot">
          {[
            ['TOTAL NET', money(gross), discount > 0],
            [`REMISE${rates.length === 1 && rates[0] ? ` (${pct(rates[0])})` : ''}`, money(discount), discount > 0],
            ['TOTAL HT', money(doc.totalHT), true],
            ...(t.rates.length > 1 ? t.rates.map((r) => [`TVA ${r.rate} %`, money(r.tva), true] as const) : [['TOTAL TVA', money(doc.totalTVA), true] as const]),
            ['TOTAL TTC', money(doc.totalTTC), true],
            ['DÉJÀ RÉGLÉ', money(doc.paidAmount), doc.paidAmount > 0 && doc.paidAmount < doc.totalTTC],
            ['RESTE À PAYER', money(doc.totalTTC - doc.paidAmount), doc.paidAmount > 0 && doc.paidAmount < doc.totalTTC],
          ].filter((r) => r[2]).map(([k, v]) => (
            <div key={k as string} style={{ background: band }}><span>{k}</span><span>{v}</span></div>
          ))}
        </div>
      )}

      {showPrices && WORDS[doc.type] && (
        <p className="fx-words"><u>{WORDS[doc.type]} à la somme de :</u><b>{amountInWords(doc.totalTTC).toUpperCase()}</b></p>
      )}

      {doc.type === 'FACTURE' && doc.payments.length > 0 && (
        <div className="fx-small"><b>Règlements :</b> {doc.payments.map((p) => `${fdate(p.date)} — ${PAY_METHODS[p.method]}${p.reference ? ` n° ${p.reference}` : ''} — ${dh(p.amount)}`).join(' ; ')}</div>
      )}
      {doc.notes && <div className="fx-small" style={{ whiteSpace: 'pre-line' }}><b>Notes :</b> {doc.notes}</div>}
      {doc.type === 'BL' && (
        <div className="fx-sign"><div>Signature et cachet de l'émetteur</div><div>Reçu conforme — signature du client</div></div>
      )}

      <div className="fx-foot">
        {co.footer && !SUP.includes(doc.type) && <div className="fx-small" style={{ whiteSpace: 'pre-line', marginBottom: 6 }}>{co.footer}</div>}
        {co.rib && doc.type === 'FACTURE' && <div className="fx-small" style={{ marginBottom: 6 }}>Règlement par virement : {co.bankName ? co.bankName + ' — ' : ''}RIB {co.rib}</div>}
        <div className="fx-company" style={{ borderColor: band }}>
          <div>
            <b>{co.name.toUpperCase()}</b>
            <div className="fx-grid">
              {co.ice && <span>ICE : {co.ice}</span>}{co.cnss && <span>CNSS : {co.cnss}</span>}
              {co.phone && <span>Téléphone : {co.phone}</span>}{co.ifiscal && <span>IF : {co.ifiscal}</span>}
            </div>
          </div>
          <div>
            {(co.address || co.city) && <div>{[co.address, co.city].filter(Boolean).join(' ')}</div>}
            <div className="fx-grid">
              {co.rc && <span>RC : {co.rc}</span>}{co.patente && <span>Patente : {co.patente}</span>}
              {co.email && <span>E-mail : {co.email}</span>}{co.legalForm && co.capital && <span>{co.legalForm} au capital de {co.capital}</span>}
            </div>
          </div>
        </div>
        <div className="fx-pg"><b>{title} N° : {doc.number}</b><b>PAGE : 1/1</b></div>
      </div>
    </div>
  );
}
