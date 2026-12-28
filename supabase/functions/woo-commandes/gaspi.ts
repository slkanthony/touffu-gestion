// Anti-gaspi (2026-12-28) : vendre à prix réduit QUELQUES sachets d'UN lot à date courte, sans mettre toute la fiche du site en promo.
// Le relais duplique la fiche WooCommerce, n'y garde que la variante concernée (ex. 100 g), fixe son stock à la quantité choisie, pose le prix promo,
// ajoute la catégorie « Anti-gaspi » et publie. Épuisée, ou date de retrait passée : la copie part à la corbeille du site (récupérable 30 jours).
// La fiche d'origine n'est jamais modifiée ici. Une copie se reconnaît à la métadonnée _touffu_gaspi : sans elle, le relais refuse de supprimer.
// Règles pures (aucun appel réseau) : testées par tests/run.js. L'appli correspondante : js/gaspi.js.

export const CATEGORIE = "Anti-gaspi";
export const META_REF = "_touffu_gaspi", META_FIN = "_touffu_gaspi_fin";

export type Demande = { ref: string; sku: string; qty: number; sale: number; dluo: string; fin: string };

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const plat = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Demande de l'appli, vérifiée. Renvoie le texte de l'erreur si elle est incomplète.
// deno-lint-ignore no-explicit-any
export function demande(b: any): Demande | string {
  const ref = String(b?.ref ?? "").trim(), sku = String(b?.sku ?? "").trim(), qty = Number(b?.qty), sale = Math.round(Number(b?.sale) * 100) / 100;
  if (!/^[\w-]{4,60}$/.test(ref)) return "référence invalide";
  if (!sku) return "SKU manquant";
  if (!Number.isInteger(qty) || qty < 1 || qty > 999) return "quantité invalide";
  if (!(sale > 0)) return "prix invalide";
  const dluo = JOUR.test(String(b?.dluo ?? "")) ? String(b.dluo) : "", fin = JOUR.test(String(b?.fin ?? "")) ? String(b.fin) : "";
  return { ref, sku, qty, sale, dluo, fin };
}

// SKU de la copie : jamais celui d'origine (l'envoi du stock normal ne doit pas la toucher). Toujours le même pour une même demande :
// si l'appli réessaie après une coupure, on retrouve la copie déjà faite au lieu d'en créer une deuxième.
export const PREFIXE = "AG-";
export function skuGaspi(sku: string, ref: string): string {
  return PREFIXE + String(sku).trim().toUpperCase() + "-" + ref.replace(/[^A-Za-z0-9]/g, "").slice(-5).toUpperCase();
}

// deno-lint-ignore no-explicit-any
const metaDe = (list: any, key: string) => { const m = (Array.isArray(list) ? list : []).find((x) => x && x.key === key); return m && m.value != null ? String(m.value) : ""; };
// deno-lint-ignore no-explicit-any
export const refDe = (p: any) => metaDe(p?.meta_data, META_REF);
// deno-lint-ignore no-explicit-any
export const finDe = (p: any) => metaDe(p?.meta_data, META_FIN);

// deno-lint-ignore no-explicit-any
export const estCategorie = (c: any) => plat(c?.name) === "anti gaspi" || plat(c?.slug) === "anti gaspi";

type Attr = { id?: number; name?: string; option?: string };
const cle = (list: Attr[] | undefined) => (list || []).map((a) => (a.id || plat(a.name)) + "=" + plat(a.option)).sort().join("|");
// Dans la copie, la variante qui correspond à celle d'origine (mêmes attributs : « 100g »). null si aucune ou plusieurs : on ne devine pas.
export function bonneVariante(source: { attributes?: Attr[] }, copies: { id: number; attributes?: Attr[] }[]): number | null {
  const k = cle(source?.attributes), hit = (copies || []).filter((c) => cle(c.attributes) === k);
  return k && hit.length === 1 ? Number(hit[0].id) : null;
}

const fr = (iso: string) => iso.split("-").reverse().join("/");
export const pctReel = (regular: number, sale: number) => Math.round((1 - sale / regular) * 100);

// Prix et stock : posés sur la variante gardée (ou sur le produit simple lui-même)
export function prixStock(d: Demande, regular: number) {
  return {
    sku: skuGaspi(d.sku, d.ref), regular_price: regular.toFixed(2), sale_price: d.sale.toFixed(2), date_on_sale_from: null, date_on_sale_to: null,
    manage_stock: true, stock_quantity: d.qty, backorders: "no",
  };
}

// Fiche de la copie : nom avec le grammage, date courte écrite noir sur blanc pour le client, catégories d'origine + Anti-gaspi, pastille du thème.
// `source` = produit parent (ou simple) d'origine, `variante` = null pour un produit simple.
// deno-lint-ignore no-explicit-any
export function fiche(d: Demande, source: any, variante: { attributes?: Attr[] } | null, regular: number, catId: number): Record<string, any> {
  const opts = (variante?.attributes || []).map((a) => a.option).filter(Boolean).join(" ");
  const note = `<p><strong>Anti-gaspi : date courte.</strong>${d.dluo ? ` À consommer de préférence avant le ${fr(d.dluo)}.` : ""} Quantité limitée.</p>`;
  // deno-lint-ignore no-explicit-any
  const out: Record<string, any> = {
    name: `${String(source.name || "").trim()}${opts ? " " + opts : ""} (anti-gaspi)`,
    slug: plat(`${source.slug || source.name} ${opts} anti gaspi`).replace(/ /g, "-"),
    status: "publish", featured: false, catalog_visibility: "visible",
    short_description: note + String(source.short_description || ""),
    // deno-lint-ignore no-explicit-any
    categories: [...new Set([...(source.categories || []).map((c: any) => Number(c.id)), catId])].map((id) => ({ id })),
    meta_data: [
      { key: META_REF, value: d.ref }, { key: META_FIN, value: d.fin },
      { key: "_touffu_promo_label", value: "Anti-gaspi" }, { key: "_touffu_promo_pct", value: String(pctReel(regular, d.sale)) }, { key: "_touffu_promo_until", value: d.fin },
    ],
  };
  if (variante) {
    out.manage_stock = false;   // le stock est sur la variante
    const choisi = new Map((variante.attributes || []).map((a) => [a.id || plat(a.name), a.option]));
    // deno-lint-ignore no-explicit-any
    out.attributes = (source.attributes || []).map((a: any) => {
      const o = a.variation ? choisi.get(a.id || plat(a.name)) : undefined;
      return { id: a.id || 0, name: a.name, position: a.position || 0, visible: !!a.visible, variation: !!a.variation, options: o ? [o] : a.options };
    });
    out.default_attributes = (variante.attributes || []).map((a) => ({ id: a.id || 0, name: a.name, option: a.option }));   // déjà choisie : le client n'a rien à sélectionner
  }
  return out;
}

// La copie doit-elle quitter le site ? stock null = inconnu (lecture incomplète) → on n'y touche pas.
export function aRetirer(p: { ref: string; fin: string; stock: number | null }, today: string): boolean {
  if (!p.ref) return false;
  return (p.stock !== null && p.stock <= 0) || (JOUR.test(p.fin) && p.fin < today);
}

// Produits d'une commande qui sont des copies anti-gaspi (d'après leur SKU)
// deno-lint-ignore no-explicit-any
export function copiesCommandees(o: any): number[] {
  // deno-lint-ignore no-explicit-any
  return [...new Set((o?.line_items || []).filter((l: any) => String(l?.sku || "").toUpperCase().startsWith(PREFIXE)).map((l: any) => Number(l.product_id)).filter((n: number) => n > 0))] as number[];
}
