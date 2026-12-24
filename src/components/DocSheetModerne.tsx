import { fdate, PAY_METHODS } from '../lib/format';
import { amountInWords } from '../lib/words';
import { logoStyle, type Company, type FullDoc } from './DocSheet';

const TITLE: Record<string, string> = {
  DEVIS: 'DEVIS', BL: 'BON DE LIVRAISON', FACTURE: 'FACTURE', AVOIR: 'AVOIR', BC: 'BON DE COMMANDE',
  DP: 'DEMANDE DE PRIX', BR: 'BON DE RÉCEPTION', FA: 'FACTURE D’ACHAT', RF: 'BON DE RETOUR',
};
const WORDS: Record<string, string> = {
  FACTURE: 'Arrêté la présente facture', DEVIS: 'Arrêté le présent devis', AVOIR: 'Arrêté le présent avoir', FA: 'Arrêté la présente facture',
  BC: 'Arrêté le présent bon de commande', DP: 'Arrêté la présente demande', BR: 'Arrêté le présent bon', RF: 'Arrêté le présent bon',
};
const SUP = ['DP', 'BC', 'BR', 'FA', 'RF'];

/** Montant au format 1.100,00 (séparateur de milliers « . », décimales « , »). */
const num = (c: number) => (c / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const mad = (c: number) => num(c) + ' MAD';
const qty = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 3 });

/**
 * Modèle « moderne » (choisi par le super-administrateur pour une entreprise) : titre couleur à droite,
 * coordonnées société sous le logo, cadre « Adressé à », tableau en TTC, montant en lettres encadré,
 * « Signature & Cachet » et pied de page légal sur une ligne.
 */
export default function DocSheetModerne({ doc, co }: { doc: FullDoc; co: Company }) {
  const band = co.primaryColor || '#1D4ED8';
  const party = doc.client ?? doc.supplier;
  const showPrices = doc.type !== 'BL';
  const title = TITLE[doc.type];
  const methods = [...new Set(doc.payments.map((p) => PAY_METHODS[p.method] ?? p.method))];
  const rest = doc.totalTTC - doc.paidAmount;
  const cols = showPrices ? '74px minmax(0,1fr) 64px 50px 92px 98px' : '90px minmax(0,1fr) 90px 80px';
  const legal = [
    co.ice && `ICE: ${co.ice}`, co.rc && `RC: ${co.rc}`, co.ifiscal && `IF: ${co.ifiscal}`, co.patente && `TP: ${co.patente}`,
    co.cnss && `CNSS: ${co.cnss}`, co.capital && `Capital: ${co.capital}`,
  ].filter(Boolean);
  const address = [co.address, co.city && !co.address?.toUpperCase().includes(co.city.toUpperCase()) ? co.city : null].filter(Boolean).join(' ');

  return (
    <div className="sheet mo" style={{ ['--mo' as string]: band }}>
      <div className="mo-top">
        <div>
          {co.logoUrl ? <img className="mo-logo" src={co.logoUrl} alt={co.name} style={logoStyle(co.logoSize)} /> : <b className="mo-brand">{co.name}</b>}
        </div>
        <div className="mo-title">
          <h1>{title}</h1>
          <b>N° {doc.number}</b>
          <span>Date : <b>{fdate(doc.date)}</b></span>
          {doc.type === 'DEVIS' && doc.dueDate && <span>Valable jusqu’au : <b>{fdate(doc.dueDate)}</b></span>}
        </div>
      </div>

      <div className="mo-co">
        <b>{co.name.toUpperCase()}</b>
        {address && <div>{address.toUpperCase()}</div>}
        <small>{[co.phone, co.email].filter(Boolean).join(' | ')}</small>
      </div>

      <div className="mo-to">
        <small>{SUP.includes(doc.type) ? 'FOURNISSEUR' : doc.type === 'BL' ? 'LIVRÉ À' : 'ADRESSÉ À'}</small>
        <b>{party?.name ?? '—'}</b>
        {party?.address && <span>{party.address}</span>}
        {party?.city && <span>{party.city}</span>}
        {party?.ice && <span>ICE : {party.ice}</span>}
        {party?.phone && <span>Tél. : {party.phone}</span>}
      </div>

      <div className="mo-meta">
        {showPrices && methods.length > 0 && <div><b>Mode de paiement :</b> {methods.join(', ')}</div>}
        {doc.source && <div><b>Réf. {doc.source.type === 'BL' ? 'BL' : doc.source.type} :</b> {doc.source.number}</div>}
        {doc.reference && <div><b>{SUP.includes(doc.type) ? 'Réf. fournisseur' : 'N° BC'} :</b> {doc.reference}</div>}
        {doc.subject && <div><b>Objet :</b> {doc.subject}</div>}
      </div>

      <div className="mo-table">
        <div className="mo-tr mo-th" style={{ gridTemplateColumns: cols }}>
          <span>RÉF</span><span>DÉSIGNATION</span><span className="c">UNITÉ</span><span className="c">QTÉ</span>
          {showPrices && <><span className="r">P.U. TTC</span><span className="r">TOTAL TTC</span></>}
        </div>
        {doc.lines.map((l) => {
          const pu = Math.round(l.unitPrice * (1 - l.discount / 100) * (1 + l.tvaRate / 100));
          const tot = Math.round(l.totalHT * (1 + l.tvaRate / 100));
          return (
            <div key={l.id} className="mo-tr" style={{ gridTemplateColumns: cols }}>
              <span className="mo-ref">{l.ref ?? ''}</span>
              <span className="mo-des">{l.designation}</span>
              <span className="c mo-u">{l.unit ? l.unit.charAt(0).toUpperCase() + l.unit.slice(1) : 'Unité'}</span>
              <span className="c">{qty(l.qty)}</span>
              {showPrices && <><span className="r">{num(pu)}</span><span className="r"><b>{num(tot)}</b></span></>}
            </div>
          );
        })}
      </div>

      {showPrices ? (
        <div className="mo-sum">
          <div className="mo-left">
            {WORDS[doc.type] && (
              <div className="mo-words">
                <small>{WORDS[doc.type].toUpperCase()} À LA SOMME DE :</small>
                <i>{amountInWords(doc.totalTTC)}</i>
              </div>
            )}
            {doc.notes && <p className="mo-note">{doc.notes}</p>}
          </div>
          <div className="mo-tot">
            <div><span>Total HT</span><b>{mad(doc.totalHT)}</b></div>
            <div><span>Total TVA</span><span>{mad(doc.totalTVA)}</span></div>
            <div><span>Net à Payer</span><span>{mad(doc.totalTTC)}</span></div>
            <div className="mo-global"><span>Total Global</span><span>{mad(doc.totalTTC)}</span></div>
            {doc.paidAmount > 0 && (
              <div className="mo-paid">
                Déjà réglé : <b>{mad(doc.paidAmount)}</b>
                <div>{rest <= 0 ? 'Soldé' : <span className="mo-rest">Reste à payer : {mad(rest)}</span>}</div>
              </div>
            )}
          </div>
        </div>
      ) : doc.notes ? <p className="mo-note">{doc.notes}</p> : null}

      <hr className="mo-hr" />
      <div className="mo-sign">
        {doc.type === 'BL' && <span>Reçu conforme — Signature du client</span>}
        <span>Signature &amp; Cachet</span>
      </div>

      <div className="mo-foot">
        {co.footer && !SUP.includes(doc.type) && <div className="mo-footer-txt">{co.footer}</div>}
        {co.rib && doc.type === 'FACTURE' && <div>Règlement par virement : {co.bankName ? co.bankName + ' — ' : ''}RIB {co.rib}</div>}
        {address && <div>Adresse; {address}</div>}
        {legal.length > 0 && <div>{legal.join('  |  ')}</div>}
        <em>Page 1/1</em>
      </div>
    </div>
  );
}
