// Promotions planifiées sur le site (2026-12-15) : prix promo WooCommerce (sale_price + dates de début / fin) posés par l'appli.
// WooCommerce ne garde qu'UN prix promo par produit / variante : quand deux promos se suivent sur le même article, on pose la première,
// puis la suivante quand la première est terminée (réveil quotidien + bouton « Envoyer au site » de l'appli).
// Calcul pur (aucun appel réseau) : testé par tests/run.js. La page Promotions (js/promos.js) reprend les mêmes règles.

export type Ligne = { id: number; parent: number; sku?: string; name?: string; regular: number; sale: number };
export type Promo = { id: string; name?: string; pct: number; from: string; to: string; cancelled?: boolean; lines: Ligne[] };
export type Voulu = { promo: string; id: number; parent: number; sale: number; from: string; to: string };
export type Site = { sale: string; from: string; to: string };   // état actuel de l'article sur le site (chaînes telles que lues)

// Prix promo arrondi au centime : la remise annoncée est exactement celle appliquée (−20 % sur 9,90 € = 7,92 €).
// Calcul en centimes pour éviter les erreurs d'arrondi des nombres à virgule.
export function prixPromo(regular: number, pct: number): number {
  const c = Math.round(Number(regular) * 100), p = Number(pct);
  if (!Number.isFinite(c) || c <= 0 || !Number.isFinite(p) || p <= 0 || p >= 100) return 0;
  return Math.max(1, Math.round(c * (100 - p) / 100)) / 100;
}

const jour = (s: unknown) => String(s ?? "").slice(0, 10);
const valide = (p: Promo) => !!p && !p.cancelled && /^\d{4}-\d{2}-\d{2}$/.test(jour(p.from)) && /^\d{4}-\d{2}-\d{2}$/.test(jour(p.to)) && jour(p.from) <= jour(p.to);

// Pour chaque article : la promo à poser MAINTENANT sur le site = celle, parmi les promos ni annulées ni terminées (fin ≥ aujourd'hui),
// qui commence le plus tôt (à égalité : la plus ancienne créée, donc la première de la liste).
export function plan(promos: Promo[], today: string): Map<number, Voulu> {
  const out = new Map<number, Voulu>();
  for (const p of Array.isArray(promos) ? promos : []) {
    if (!valide(p) || jour(p.to) < today) continue;
    for (const l of Array.isArray(p.lines) ? p.lines : []) {
      const id = Number(l?.id), sale = Number(l?.sale);
      if (!Number.isInteger(id) || id <= 0 || !(sale > 0)) continue;
      const cur = out.get(id);
      if (cur && cur.from <= jour(p.from)) continue;
      out.set(id, { promo: p.id, id, parent: Number(l.parent) || 0, sale, from: jour(p.from), to: jour(p.to) });
    }
  }
  return out;
}

// Promos qui touchent les mêmes articles sur des dates qui se chevauchent (WooCommerce ne peut en afficher qu'une) :
// renvoie, pour la promo « candidate », les articles déjà pris → { id → nom de l'autre promo }.
export function chevauchements(promos: Promo[], cand: Promo): Map<number, string> {
  const out = new Map<number, string>();
  if (!cand) return out;
  const ids = new Set((cand.lines || []).map((l) => Number(l.id)));
  for (const p of Array.isArray(promos) ? promos : []) {
    if (!valide(p) || p.id === cand.id || jour(p.to) < jour(cand.from) || jour(p.from) > jour(cand.to)) continue;
    for (const l of p.lines || []) if (ids.has(Number(l.id)) && !out.has(Number(l.id))) out.set(Number(l.id), p.name || "autre promo");
  }
  return out;
}

const prix = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
// Ce qu'il faut écrire sur le site. `site` = état lu sur WooCommerce pour les articles concernés ; `retirer` = articles d'une promo annulée
// ou modifiée, avec le prix promo qu'on y avait mis : on ne les remet au prix normal que si le site affiche encore CE prix promo
// (une promo faite à la main dans WordPress n'est jamais effacée).
export function ecritures(voulu: Map<number, Voulu>, site: Map<number, Site>, retirer: { id: number; parent: number; sale: number }[] = []) {
  const poser: { id: number; parent: number; sale_price: string; date_on_sale_from: string; date_on_sale_to: string }[] = [];
  const effacer: { id: number; parent: number }[] = [];
  let pareil = 0;
  for (const v of voulu.values()) {
    const s = site.get(v.id);
    if (!s) continue;   // article disparu du site : rien à faire
    if (Number(s.sale) === v.sale && jour(s.from) === v.from && jour(s.to) === v.to) { pareil++; continue; }
    poser.push({ id: v.id, parent: v.parent, sale_price: prix(v.sale), date_on_sale_from: v.from + "T00:00:00", date_on_sale_to: v.to + "T23:59:59" });
  }
  const vus = new Set<number>();
  for (const r of Array.isArray(retirer) ? retirer : []) {
    const id = Number(r?.id), s = site.get(id);
    if (!id || vus.has(id) || voulu.has(id) || !s) continue;
    vus.add(id);
    if (s.sale !== "" && Number(s.sale) === Number(r.sale)) effacer.push({ id, parent: Number(r.parent) || 0 });
  }
  return { poser, effacer, pareil };
}

// Date du jour en heure française (le réveil tourne en UTC)
export function aujourdhui(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
