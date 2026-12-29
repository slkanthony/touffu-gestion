// Codes d'avoir personnels (2026-12-29) : l'avoir d'un client ou d'un partenaire (solde de sa fiche dans l'appli) recopié dans UN code promo du site.
// Le solde de la fiche (app_state « clients » : balance / balanceLog) est la seule référence ; le site n'en est qu'une copie, recalculée ici à chaque envoi :
// le relais lit lui-même la fiche, il ne croit jamais un montant envoyé par le navigateur.
// Un code « montant fixe » de WooCommerce ne garde pas le reste après usage : il n'est donc valable que pour UN usage de plus (usage_limit = usage_count + 1),
// puis il est remis avec ce qui reste. Règles pures (aucun appel réseau) : testées par tests/run.js. L'appli correspondante : js/avoirs.js.

export const META_AVOIR = "_touffu_avoir";
const EXPIRE = "2020-01-01T00:00:00";   // code éteint : date passée (usage_limit à 0 voudrait dire « illimité » pour WooCommerce)
const PRIS = ["pending", "on-hold", "processing", "completed"];   // commande qui bloque ou a consommé l'avoir (pending = paiement en cours)

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const cts = (v: number) => Math.round(v * 100) / 100;
export const cleCode = (c: unknown) => String(c ?? "").trim().toLowerCase();
export const codeValide = (c: unknown) => /^[a-z0-9_-]{4,30}$/i.test(String(c ?? "").trim());

// Montant de chaque code promo d'une commande (TTC), pour distinguer l'avoir d'une réduction. undefined = aucun code.
// deno-lint-ignore no-explicit-any
export function detailCodes(o: any): { code: string; amount: number }[] | undefined {
  // deno-lint-ignore no-explicit-any
  const l = (o?.coupon_lines || []).filter((c: any) => c?.code).map((c: any) => ({ code: String(c.code), amount: cts(num(c.discount) + num(c.discount_tax)) }));
  return l.length ? l : undefined;
}

type Ligne = { amount?: unknown; woo?: unknown };
export type Client = { id: string; email?: string; balance?: unknown; balanceLog?: Ligne[]; avoir?: { code?: string; since?: number; adopt?: boolean } };
// deno-lint-ignore no-explicit-any
export type Commande = { id: number | string; status: string; data: any };

// Ce qui reste vraiment à dépenser : solde de la fiche, corrigé des commandes du site que l'appli n'a pas encore reprises (elle est peut-être fermée).
export function restant(c: Client, commandes: Commande[]): number {
  const code = cleCode(c.avoir?.code), since = num(c.avoir?.since), vu = new Map<string, number>();
  for (const l of c.balanceLog || []) if (l.woo) vu.set(String(l.woo), (vu.get(String(l.woo)) || 0) - num(l.amount));   // déjà déduit sur la fiche, par commande
  let r = num(c.balance);
  for (const o of commandes) {
    const id = String(o.id), mien = (o.data?.coupons_det || []).filter((x: { code: string }) => cleCode(x.code) === code);
    if (!mien.length) continue;
    if (!vu.has(id) && since && Date.parse(o.data?.date) < since) continue;   // commande d'avant la liaison : déjà comptée à la main
    const pris = PRIS.includes(o.status) ? mien.reduce((a: number, x: { amount: number }) => a + num(x.amount), 0) : 0;
    r += (vu.get(id) || 0) - pris;
  }
  return Math.max(0, cts(r));
}

// deno-lint-ignore no-explicit-any
export const refAvoir = (cp: any) => String(((cp?.meta_data || []).find((m: any) => m?.key === META_AVOIR) || {}).value || "");

// Que faire du code trouvé (ou non) sur le site ? « refus » : jamais toucher au code de quelqu'un d'autre, ni à une réduction en %.
// deno-lint-ignore no-explicit-any
export function verdict(cp: any, c: Client): "creer" | "ok" | "existe" | "autre" | "type" {
  if (!cp) return "creer";
  const ref = refAvoir(cp);
  if (ref) return ref === c.id ? "ok" : "autre";
  if (cp.discount_type !== "fixed_cart") return "type";
  return c.avoir?.adopt ? "ok" : "existe";
}

// Contenu voulu du code. usage = nombre d'usages déjà faits sur le site.
export function voulu(c: Client, amount: number, usage: number) {
  const mail = String(c.email || "").trim().toLowerCase(), actif = amount > 0;
  return {
    discount_type: "fixed_cart", amount: amount.toFixed(2), individual_use: false,
    usage_limit: Math.max(0, usage) + 1, email_restrictions: mail ? [mail] : [] as string[],
    date_expires: actif ? null : EXPIRE,
  };
}
// Déjà à jour ? (évite une écriture inutile sur le site)
// deno-lint-ignore no-explicit-any
export function pareil(cp: any, v: ReturnType<typeof voulu>): boolean {
  return cp.discount_type === v.discount_type && cts(num(cp.amount)) === cts(num(v.amount)) && !cp.individual_use && num(cp.usage_limit) === v.usage_limit &&
    JSON.stringify((cp.email_restrictions || []).map((e: string) => e.toLowerCase())) === JSON.stringify(v.email_restrictions) &&
    (v.date_expires ? !!cp.date_expires && Date.parse(cp.date_expires) < Date.now() : !cp.date_expires);
}
