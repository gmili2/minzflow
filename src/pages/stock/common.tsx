import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { norm, qtyFmt } from '../../lib/format';

export type Warehouse = { id: string; name: string; city: string | null; address: string | null; isDefault: boolean; items: number; qty: number; value: number };
export type LevelProduct = {
  id: string; ref: string; name: string; category: string | null; unit: string; active: boolean; purchasePrice: number; salePrice: number;
  stock: number; alertThreshold: number; by: Record<string, number>;
};
export type Levels = { warehouses: { id: string; name: string; isDefault: boolean }[]; products: LevelProduct[] };
export type VoucherRow = { id: string; type: string; number: string; date: string; note: string | null; warehouse: string; toWarehouse: string | null; lines: number; qty: number; gaps: number | null };
export type Voucher = {
  id: string; type: string; number: string; date: string; note: string | null; label: string; warehouse: string; toWarehouse: string | null; user: string | null; createdAt: string;
  lines: { id: string; productId: string; qty: number; before: number | null; delta: number; product: { ref: string; name: string; unit: string; purchasePrice: number } }[];
};

export const VOUCHER: Record<string, { title: string; one: string; sub: string; icon: string }> = {
  BE: { title: 'Bons d’entrée', one: 'Bon d’entrée', sub: 'Entrées de marchandise hors achats : retour client, production, stock trouvé, don…', icon: 'login' },
  BS: { title: 'Bons de sortie', one: 'Bon de sortie', sub: 'Sorties hors ventes : casse, perte, consommation interne, échantillons…', icon: 'logout' },
  BT: { title: 'Bons de transfert', one: 'Bon de transfert', sub: 'Déplacez du stock d’un dépôt à un autre.', icon: 'swap' },
  INV: { title: 'Inventaires', one: 'Inventaire', sub: 'Comptez le stock réel d’un dépôt : les écarts sont corrigés à la validation.', icon: 'clipboard' },
};

export const loadLevels = () => api<Levels>('/stock/levels');

/** Champ de recherche d'article (catalogue stocké) avec liste déroulante. */
export function ProductSearch({ products, onPick, placeholder = 'Rechercher un article (réf., désignation)…', extra, autoFocus }: {
  products: LevelProduct[]; onPick: (p: LevelProduct) => void; placeholder?: string; extra?: (p: LevelProduct) => string; autoFocus?: boolean;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const c = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', c); return () => document.removeEventListener('mousedown', c);
  }, []);
  const n = norm(q);
  const list = products.filter((p) => p.active && (!n || norm(`${p.ref} ${p.name} ${p.category ?? ''}`).includes(n))).slice(0, 40);
  return (
    <div className="pick" ref={ref} style={{ flex: 1, minWidth: 220 }}>
      <input className="inp" value={q} autoFocus={autoFocus} placeholder={placeholder} onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }} aria-label="Article" style={{ width: '100%' }} />
      {open && list.length > 0 && (
        <div className="pick-list">
          {list.map((p) => (
            <button type="button" key={p.id} className="pick-item" onMouseDown={(e) => { e.preventDefault(); onPick(p); setQ(''); setOpen(false); }}>
              <span><b>{p.name}</b><br /><span className="muted" style={{ fontSize: 12 }}>{p.ref}{p.category ? ` • ${p.category}` : ''}</span></span>
              <span style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>{extra ? extra(p) : `${qtyFmt(p.stock)} ${p.unit}`}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export const numIn = (s: string) => Number(String(s).replace(/\s/g, '').replace(',', '.'));
