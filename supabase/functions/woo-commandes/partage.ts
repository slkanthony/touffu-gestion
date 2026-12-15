// Stock partagé (2026-12-15, ex. sabot de bœuf : l'unité, le lot de 2 et le lot de 5 prennent leurs pièces sur le même stock).
// WooCommerce ne connaît pas de stock commun : une commande d'un lot de 5 ne retire que le lot de 5 sur le site.
// Dès que la commande arrive, le relais recalcule les autres variantes de la famille, sans attendre que l'appli soit ouverte.
// Calcul pur (aucun appel réseau) : testé par tests/run.js.

export type Membre = { sku: string; n: number };   // n = pièces par lot (1 = la variante qui porte le stock)
export type Familles = { bySku: Map<string, string>; byKey: Map<string, Membre[]> };

const up = (s: unknown) => String(s ?? "").trim().toUpperCase();

// Familles à partir du stock de l'appli (app_state « stockM ») : une variante + ses lots « sans stock propre » (virtual, parentId).
// Seules les familles d'au moins 2 SKU comptent ; les produits exclus du site (réglage wooExclude) et le vrac sont ignorés.
// deno-lint-ignore no-explicit-any
export function familles(stockM: any, exclude: unknown): Familles {
  const ex = new Set((Array.isArray(exclude) ? exclude : []).map(up));
  const bySku = new Map<string, string>(), byKey = new Map<string, Membre[]>();
  for (const p of Array.isArray(stockM) ? stockM : []) {
    const vs = Array.isArray(p?.variants) ? p.variants : [];
    // deno-lint-ignore no-explicit-any
    const byId = new Map<string, any>(vs.map((v: any) => [String(v?.id), v]));
    const groups = new Map<string, Membre[]>();
    for (const v of vs) {
      const sku = up(v?.sku);
      if (!sku || v.mode === "vrac" || ex.has(sku)) continue;
      const par = v.virtual && v.parentId ? byId.get(String(v.parentId)) : null;
      const root = par && !par.parentId ? par : v;   // même règle que Stock.stockVar : le lot prend le stock de sa principale
      const n = root === v ? 1 : Math.max(2, Math.round(Number(v.packQty)) || 2);
      const key = String(p.id) + "|" + String(root.id);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push({ sku, n });
    }
    for (const [key, list] of groups) {
      if (list.length < 2 || !list.some((m) => m.n > 1)) continue;
      byKey.set(key, list);
      list.forEach((m) => { if (!bySku.has(m.sku)) bySku.set(m.sku, key); });
    }
  }
  return { bySku, byKey };
}

// SKU de toutes les familles touchées par les articles d'une commande
export function skusTouches(items: { sku?: unknown; qty?: unknown }[], fam: Familles): string[] {
  const out = new Set<string>();
  for (const i of items || []) { const k = fam.bySku.get(up(i?.sku)); if (k) fam.byKey.get(k)!.forEach((m) => out.add(m.sku)); }
  return [...out];
}

// Nouveaux stocks à poser sur le site.
// sens = -1 : commande payée (le site a déjà retiré la variante commandée) ; +1 : commande annulée (le site l'a déjà remise).
// site = stock actuel du site par SKU (absent / null = SKU introuvable ou stock non géré).
// Pièces avant la commande = l'unité du site (remise dans son état d'avant la commande) ; sans unité sur le site, la plus prudente des estimations des lots.
export function ajustements(items: { sku?: unknown; qty?: unknown }[], sens: -1 | 1, fam: Familles, site: Map<string, number | null>): { sku: string; stock: number }[] {
  const q = new Map<string, number>();
  for (const i of items || []) { const k = up(i?.sku), n = Math.max(0, Math.round(Number(i?.qty)) || 0); if (k && n) q.set(k, (q.get(k) || 0) + n); }
  const out: { sku: string; stock: number }[] = [];
  const keys = new Set([...q.keys()].map((s) => fam.bySku.get(s)).filter(Boolean) as string[]);
  for (const key of keys) {
    const list = fam.byKey.get(key)!;
    const avant = (m: Membre) => { const s = site.get(m.sku); return typeof s === "number" ? s - sens * (q.get(m.sku) || 0) : null; };
    const unit = list.find((m) => m.n === 1 && avant(m) !== null);
    let p0: number | null = unit ? avant(unit) : null;
    if (p0 === null) { const est = list.map((m) => { const a = avant(m); return a === null ? null : a * m.n; }).filter((x) => x !== null) as number[]; p0 = est.length ? Math.max(...est) : null; }
    if (p0 === null) continue;   // aucun SKU de la famille sur le site
    const pieces = list.reduce((a, m) => a + (q.get(m.sku) || 0) * m.n, 0);
    const p = Math.max(0, p0 + sens * pieces);
    for (const m of list) if (typeof site.get(m.sku) === "number") out.push({ sku: m.sku, stock: Math.floor(p / m.n) });
  }
  return out;
}

// Passage de statut qui change le stock du site : payée (en cours / en attente) → -1 ; annulée après avoir été payée → +1.
const PAYEE = ["processing", "on-hold"], COMPTEE = ["processing", "on-hold", "completed"];
export function sensDuPassage(avant: string | null, apres: string): -1 | 1 | 0 {
  if (PAYEE.includes(apres) && !COMPTEE.includes(avant || "")) return -1;
  if (apres === "cancelled" && COMPTEE.includes(avant || "")) return 1;
  return 0;
}
