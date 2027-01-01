// Edge Function « woo-commandes » (2026-12-09) — relais entre le site WooCommerce et Touffu Gestion.
//
// 1) POST du webhook WooCommerce (« Commande créée » / « Commande mise à jour ») :
//    signature vérifiée (en-tête X-WC-Webhook-Signature = HMAC-SHA256 base64 du corps, avec WOO_WEBHOOK_SECRET),
//    puis la commande (client, adresse, articles par SKU, port, code promo) est écrite dans la table woo_commandes.
// 2) POST { action: "rattraper", jours: 30 } envoyé PAR L'APPLI (compte admin connecté) :
//    relit les commandes récentes via l'API REST du site (au cas où un webhook se serait perdu) et les range de la même façon.
// 3) POST { action: "stock", items: [{ sku, stock }] } envoyé PAR L'APPLI (admin ou équipe) :
//    retrouve chaque produit / variation du site par son UGS (SKU) et met son stock à jour (gestion du stock activée).
// 5) POST { action: "suivi", ref } envoyé PAR L'APPLI (admin) : interroge l'API Boxtal (suivi d'un envoi) et renvoie la réponse brute (2026-12-12).
//    POST { action: "suivi-commande", id } envoyé PAR L'APPLI (admin) : suivi Boxtal d'une commande du site, demandé au site lui-même, où l'extension
//    Boxtal est déjà reliée (site/touffu-suivi-boxtal.php) : pas de clé API Boxtal à créer (2026-12-22).
// 7) Stock partagé (2026-12-15) : à l'arrivée d'une commande payée (ou à son annulation), si un article partage son stock avec d'autres variantes
//    (unité + lots sans stock propre dans l'appli, lu dans app_state « stockM »), les autres variantes sont recalculées et posées sur le site — voir partage.ts.
//    POST { action: "origines", depuis?, remboursements? } envoyé PAR L'APPLI (admin) : n°, date, total et origine (Google, Instagram…) des commandes, pour les statistiques.
// 6) POST { action: "commande", numero } envoyé PAR L'APPLI (admin) : relit UNE commande du site (par n° de commande) et la renvoie, sans la ranger
//    dans woo_commandes (sinon elle redeviendrait un panier en attente) — sert à compléter une vente saisie avant l'intégration (2026-12-12).
// 8) Promotions planifiées (2026-12-15, voir promo.ts) :
//    POST { action: "promos-catalogue" } (admin) : catégories + produits et variantes du site avec leur prix (pour composer une promo).
//    POST { action: "promos-envoyer", retirer?: [{ id, parent, sale }] } (admin) ou réveil quotidien (en-tête x-promo-reveil, jeton de la table
//    promo_reveil, voir supabase_promos_2026-12-15.sql) : lit les promos de l'appli (app_state « promos ») et pose sur le site le bon prix promo
//    et ses dates pour chaque article (une seule promo à la fois par article : la suivante part quand la précédente est terminée).
//    Promo avec un label de pastille (« promo de la semaine ») : 3 métadonnées _touffu_promo_label / _pct / _until sur le produit parent,
//    lues par le thème du site ; vidées quand la promo est annulée ou n'a plus de label.
// 10) Anti-gaspi (2026-12-28, voir gaspi.ts) :
//    POST { action: "gaspi-creer", ref, sku, qty, sale, dluo, fin } (admin) : duplique la fiche du site, n'y garde que la variante du SKU, stock = qty,
//    prix promo, catégorie Anti-gaspi, puis publie. POST { action: "gaspi-retirer", ref, id } (admin) : met cette copie à la corbeille.
//    Copie épuisée → corbeille dès l'arrivée de la commande ; épuisée ou date de retrait passée → corbeille au réveil de la nuit (celui des promos).
// 9) Notifications du téléphone et de l'ordinateur (Web Push, 2026-12-15, voir notif.ts / push.ts et supabase_notifications_2026-12-15.sql) :
//    une commande qui passe « payée » (ou « annulée ») prévient les appareils abonnés des comptes administrateur ;
//    POST { action: "push-cle" | "push-abonner" | "push-desabonner" | "push-appareils" | "push-test" | "push-envoyer" } envoyé PAR L'APPLI
//    (admin ou équipe connectés) : s'abonner sur cet appareil, voir / retirer ses appareils, recevoir un test,
//    prévenir l'équipe (demande d'étiquettes, tâche confiée ou terminée).
//    POST { action: "avoirs-synchro", ids? } (admin ou équipe) : recopie l'avoir des fiches client dans leur code du site (voir avoir.ts) ; refait tout seul
//    à chaque commande qui utilise un de ces codes. POST { action: "avoirs-retirer", id, code } (admin) : éteint le code.
// 4) POST { action: "terminer", id, maintenant? } envoyé PAR L'APPLI (admin) : passe la commande du site en « Terminée » (WooCommerce prévient le client par email).
//    Hors des heures d'ouverture (settings.wooDiffere, 2026-12-16, voir differe.ts), la commande attend dans la table woo_a_terminer
//    et le réveil (POST { action: "terminer-differes" }, jeton de promo_reveil, voir supabase_terminer_differe_2026-12-16.sql) la passe
//    « Terminée » au début de la plage suivante. { action: "differes" | "differes-annuler", id } (admin) : liste / retrait de l'attente.
//
// Secrets à définir dans Supabase (Edge Functions → Secrets) :
//   WOO_WEBHOOK_SECRET  : le « Secret » saisi dans WooCommerce → Réglages → Avancé → Webhooks
//   WOO_URL             : https://touffu-shop.com   (rattrapage + envoi du stock)
//   BOXTAL_KEY / BOXTAL_SECRET : clé et secret d'une application API Boxtal v3 (suivi des envois) ; BOXTAL_API (facultatif) = URL de base
//   WOO_CK / WOO_CS     : clé client / secret client d'une clé API REST en LECTURE/ÉCRITURE (rattrapage + envoi du stock)
// SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont fournis automatiquement par Supabase.
// Déploiement : la vérification JWT doit être DÉSACTIVÉE (WooCommerce n'envoie pas de jeton Supabase) — voir GUIDE_INSTALLATION.md §7.

import { createClient } from "npm:@supabase/supabase-js@2";
import { ajustements, familles, sensDuPassage, skusTouches } from "./partage.ts";
import { destinataires, messageAppli, messageCommande, TYPES, type Abonnement } from "./notif.ts";
import { clePublique, envoyer } from "./push.ts";
import { quand as quandTerminer, regles as reglesDiffere } from "./differe.ts";
import { aujourdhui, ecritures, ecrituresPastilles, pastilleDuSite, pastilles, plan, produitsSuivis, type Pastille, type Promo, type Site } from "./promo.ts";
import { aRetirer, bonneVariante, CATEGORIE, copiesCommandees, demande, estCategorie, fiche, finDe, prixStock, refDe, skuGaspi } from "./gaspi.ts";
import { cleCode, codeValide, detailCodes, META_AVOIR, pareil, refAvoir, restant, verdict, voulu, type Client as ClientAvoir, type Commande } from "./avoir.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-promo-reveil",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

async function hmacBase64(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}
function sameText(a: string, b: string): boolean {   // comparaison à temps constant
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// Champs personnalisés (meta_data) lisibles par Antho : réponses du questionnaire (allergies, préférences…), options d'un produit.
// Les champs techniques (clé commençant par « _ » ou venant d'une extension de paiement / suivi) sont ignorés. (2026-12-09)
const META_SKIP = /^(_|is_vat_exempt|wcpdf|ppcp|stripe|wc_|woocommerce|mailpoet|pys|ga_|fb|utm|wpml|order_attribution)/i;
// deno-lint-ignore no-explicit-any
function metaOf(list: any): { k: string; v: string }[] {
  if (!Array.isArray(list)) return [];
  const out: { k: string; v: string }[] = [];
  for (const m of list) {
    if (!m || typeof m.key !== "string" || META_SKIP.test(m.key)) continue;
    const raw = m.display_value ?? m.value;
    const v = typeof raw === "string" || typeof raw === "number" ? String(raw)
      // deno-lint-ignore no-explicit-any
      : Array.isArray(raw) ? raw.filter((x: any) => typeof x === "string" || typeof x === "number").join(", ") : "";
    const txt = v.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    if (txt) out.push({ k: String(m.display_key || m.key).replace(/<[^>]*>/g, "").trim().slice(0, 120), v: txt.slice(0, 1000) });
  }
  return out.slice(0, 40);
}

// Champs posés sur la commande par l'extension Boxtal / un suivi d'expédition : on garde les clés et valeurs courtes, telles quelles,
// pour que l'appli y retrouve la référence d'envoi à interroger (2026-12-12).
// deno-lint-ignore no-explicit-any
function boxtalOf(list: any): { k: string; v: string }[] {
  if (!Array.isArray(list)) return [];
  const out: { k: string; v: string }[] = [];
  for (const m of list) {
    if (!m || typeof m.key !== "string" || !/boxtal|^_?bw_|tracking|shipment|parcel/i.test(m.key)) continue;
    const raw = m.value;
    const v = typeof raw === "string" || typeof raw === "number" ? String(raw) : raw ? JSON.stringify(raw) : "";
    if (v) out.push({ k: m.key.slice(0, 80), v: v.slice(0, 400) });
  }
  return out.slice(0, 12);
}

// Origine de la commande, posée par l'« Attribution des commandes » de WooCommerce (colonne « Origine » de la liste des commandes) :
// _wc_order_attribution_source_type (utm | organic | referral | typein | admin | mobile_app | unknown), _utm_source (google, ig, bing.com…),
// _utm_medium, _utm_campaign, _referrer, _device_type. L'appli range ensuite en canaux (réseaux sociaux, Google…) — Stats._originOf (2026-12-20).
const ORIGIN_KEYS: Record<string, string> = { source_type: "type", utm_source: "source", utm_medium: "medium", utm_campaign: "campaign", referrer: "referrer", device_type: "device" };
// deno-lint-ignore no-explicit-any
function originOf(list: any): Record<string, string> | null {
  if (!Array.isArray(list)) return null;
  const o: Record<string, string> = {};
  for (const m of list) {
    if (!m || typeof m.key !== "string" || !m.key.startsWith("_wc_order_attribution_")) continue;
    const k = ORIGIN_KEYS[m.key.slice(22)];
    if (k && (typeof m.value === "string" || typeof m.value === "number") && String(m.value).trim()) o[k] = String(m.value).trim().slice(0, 300);
  }
  return Object.keys(o).length ? o : null;
}

// On ne garde que ce dont l'appli a besoin (pas de données de paiement).
// deno-lint-ignore no-explicit-any
function slim(o: any) {
  // deno-lint-ignore no-explicit-any
  const addr = (a: any) => a ? {
    first_name: a.first_name || "", last_name: a.last_name || "", company: a.company || "",
    address_1: a.address_1 || "", address_2: a.address_2 || "", postcode: a.postcode || "", city: a.city || "",
    country: a.country || "", email: a.email || "", phone: a.phone || "",
  } : null;
  return {
    id: o.id, number: String(o.number || o.id), status: o.status, date: o.date_created_gmt ? o.date_created_gmt + "Z" : o.date_created,
    currency: o.currency, total: Number(o.total) || 0,
    shipping_total: (Number(o.shipping_total) || 0) + (Number(o.shipping_tax) || 0),
    discount_total: (Number(o.discount_total) || 0) + (Number(o.discount_tax) || 0),
    payment: o.payment_method_title || o.payment_method || "", note: o.customer_note || "",
    meta: metaOf(o.meta_data),   // réponses du questionnaire passées avec la commande
    boxtal: boxtalOf(o.meta_data),   // références d'expédition posées par l'extension Boxtal (2026-12-12)
    origin: originOf(o.meta_data),   // d'où vient le client (Google, Instagram…), pour les statistiques (2026-12-20)
    billing: addr(o.billing), shipping: addr(o.shipping),
    // deno-lint-ignore no-explicit-any
    shipping_lines: (o.shipping_lines || []).map((s: any) => ({ method: s.method_title || "", total: (Number(s.total) || 0) + (Number(s.total_tax) || 0) })),
    // deno-lint-ignore no-explicit-any
    coupons: (o.coupon_lines || []).map((c: any) => c.code).filter(Boolean),
    coupons_det: detailCodes(o),   // montant de chaque code : distingue un avoir d'une réduction (2026-12-29)
    // deno-lint-ignore no-explicit-any
    items: (o.line_items || []).map((l: any) => ({
      name: l.name || "", sku: l.sku || "", qty: Number(l.quantity) || 0,
      // prix TTC avant code promo (subtotal) et après (total)
      subtotal: (Number(l.subtotal) || 0) + (Number(l.subtotal_tax) || 0),
      total: (Number(l.total) || 0) + (Number(l.total_tax) || 0),
      product_id: l.product_id, variation_id: l.variation_id || 0,
      meta: metaOf(l.meta_data),   // options / réponses attachées à l'article (ex. panier personnalisé)
    })),
  };
}

// deno-lint-ignore no-explicit-any
function rowOf(o: any): Record<string, unknown> {
  const data = slim(o);
  // annulée / remboursée : repasse « non traitée » pour que l'appli marque le panier en attente correspondant
  const row: Record<string, unknown> = { id: data.id, status: data.status, data, updated_at: new Date().toISOString() };
  if (["cancelled", "refunded", "failed", "trash"].includes(data.status)) row.traite = false;
  return row;
}

// Webhook : enregistre la commande et dit si CE passage de statut change le stock partagé (-1 payée, +1 annulée, 0 rien).
// Le passage est « réservé » par une écriture conditionnelle sur le statut : si WooCommerce envoie deux webhooks en même temps
// (commande créée + mise à jour), un seul des deux le voit. Aucune colonne en plus dans la table.
// deno-lint-ignore no-explicit-any
async function storeWebhook(o: any): Promise<-1 | 1 | 0> {
  if (!o || !o.id) return 0;
  const row = rowOf(o), st = String(row.status || "");
  const cand = sensDuPassage(null, st) === -1 ? -1 : sensDuPassage("processing", st) === 1 ? 1 : 0;
  if (cand) {
    const { id: _id, ...vals } = row;
    let q = admin.from("woo_commandes").update(vals).eq("id", row.id);
    q = cand === -1 ? q.not("status", "in", "(processing,on-hold,completed)") : q.in("status", ["processing", "on-hold", "completed"]);
    const { data: upd, error } = await q.select("id");
    if (error) throw error;
    if (upd && upd.length === 1) return cand;
    if (cand === -1) {   // commande jamais vue : la première insertion gagne
      const { error: insErr } = await admin.from("woo_commandes").insert(row);
      if (!insErr) return -1;
      if (insErr.code !== "23505") throw insErr;   // 23505 = déjà là (l'autre webhook est passé avant) : simple mise à jour ci-dessous
    }
  }
  await store(o);
  return 0;
}

// deno-lint-ignore no-explicit-any
async function store(o: any) {
  if (!o || !o.id) return;
  // upsert : met à jour statut et contenu ; la case « traite » n'est touchée que pour une annulation (l'appli la gère) — voir rowOf
  const { error } = await admin.from("woo_commandes").upsert(rowOf(o), { onConflict: "id" });
  if (error) throw error;
}

// Rôle de l'utilisateur connecté à l'appli (jeton Supabase envoyé par functions.invoke). Pas de rôle = administrateur.
async function userOf(req: Request): Promise<{ id: string; email: string; role: string } | null> {
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data: u, error } = await admin.auth.getUser(jwt);
  if (error || !u?.user) return null;
  return { id: u.user.id, email: String(u.user.email || "").toLowerCase(), role: u.user.app_metadata?.role || "admin" };
}
async function roleOf(req: Request): Promise<string | null> {
  return (await userOf(req))?.role ?? null;
}
function wooApi() {
  const url = Deno.env.get("WOO_URL"), ck = Deno.env.get("WOO_CK"), cs = Deno.env.get("WOO_CS");
  if (!url || !ck || !cs) return null;
  return { base: url.replace(/\/$/, "") + "/wp-json/wc/v3", auth: "Basic " + btoa(ck + ":" + cs) };
}
const NO_API = "WOO_URL / WOO_CK / WOO_CS non configurés dans Supabase";

async function rattraper(req: Request, jours: number) {
  if ((await roleOf(req)) !== "admin") return json({ ok: false, error: "réservé à l'administrateur" }, 403);
  const api = wooApi();
  if (!api) return json({ ok: false, error: NO_API }, 400);
  const after = new Date(Date.now() - Math.min(90, Math.max(1, jours || 30)) * 86400000).toISOString();
  let n = 0;
  for (let page = 1; page <= 10; page++) {
    const r = await fetch(`${api.base}/orders?after=${encodeURIComponent(after)}&per_page=50&page=${page}&orderby=date&order=asc`, { headers: { Authorization: api.auth } });
    if (!r.ok) return json({ ok: false, error: `WooCommerce a répondu ${r.status}` }, 502);
    const list = await r.json();
    for (const o of list) if (!estEnvoiDirect(o)) { await store(o); n++; }
    if (list.length < 50) break;
  }
  return json({ ok: true, n });
}

// Envoi du stock de l'appli vers le site, par UGS (SKU).
// L'API WooCommerce : GET /products?sku=A,B renvoie aussi les VARIATIONS (type "variation", parent_id) ;
// mise à jour groupée par POST /products/batch (produits simples) et /products/{parent}/variations/batch (≤ 100 par appel).
async function envoyerStock(req: Request, items: unknown) {
  const role = await roleOf(req);
  if (role !== "admin" && role !== "team") return json({ ok: false, error: "réservé à l'équipe connectée" }, 403);
  const api = wooApi();
  if (!api) return json({ ok: false, error: NO_API }, 400);
  const r = await poserStock(api, items);
  return "status" in r ? json({ ok: false, error: r.error }, r.status) : json(r);
}

type Api = { base: string; auth: string };
// Fiches du site par UGS (produits simples et variations), par paquets de 40
// deno-lint-ignore no-explicit-any
async function trouver(api: Api, keys: string[]): Promise<Map<string, any> | string> {
  // deno-lint-ignore no-explicit-any
  const found = new Map<string, any>();
  for (let i = 0; i < keys.length; i += 40) {
    const part = keys.slice(i, i + 40);
    const r = await fetch(`${api.base}/products?sku=${encodeURIComponent(part.join(","))}&per_page=100&status=any`, { headers: { Authorization: api.auth } });
    if (!r.ok) return `WooCommerce a répondu ${r.status} (lecture des produits)`;
    for (const p of await r.json()) if (p?.sku) found.set(String(p.sku).trim().toUpperCase(), p);
  }
  return found;
}

// deno-lint-ignore no-explicit-any
async function poserStock(api: Api, items: unknown, known?: Map<string, any>): Promise<{ ok: true; updated: string[]; unchanged: string[]; notFound: string[]; errors: { sku: string; error: string }[] } | { status: number; error: string }> {
  // Nettoyage : UGS non vide, stock entier ≥ 0 ; un UGS en double garde la dernière valeur
  const want = new Map<string, { sku: string; stock: number }>();
  for (const it of (Array.isArray(items) ? items : []) as { sku?: unknown; stock?: unknown }[]) {
    const sku = String(it?.sku ?? "").trim(), stock = Math.max(0, Math.round(Number(it?.stock)));
    if (sku && Number.isFinite(stock)) want.set(sku.toUpperCase(), { sku, stock });
  }
  if (!want.size) return { ok: true, updated: [], unchanged: [], notFound: [], errors: [] };
  if (want.size > 500) return { status: 400, error: "500 produits maximum par envoi" };
  const H = { Authorization: api.auth, "Content-Type": "application/json" };
  // 1) Recherche des fiches du site par UGS (déjà faite par l'appelant pour le stock partagé)
  const found = known || await trouver(api, [...want.values()].map((w) => w.sku));
  if (typeof found === "string") return { status: 502, error: found };
  const updated: string[] = [], unchanged: string[] = [], notFound: string[] = [], errors: { sku: string; error: string }[] = [];
  // 2) Regroupement : produits simples d'un côté, variations par produit parent
  const groups = new Map<string, { path: string; rows: { id: number; sku: string; stock: number }[] }>();
  for (const [k, w] of want) {
    const p = found.get(k);
    if (!p) { notFound.push(w.sku); continue; }
    if (p.manage_stock === true && Number(p.stock_quantity) === w.stock) { unchanged.push(w.sku); continue; }
    const isVar = p.type === "variation" && p.parent_id;
    const path = isVar ? `/products/${p.parent_id}/variations/batch` : "/products/batch";
    if (!groups.has(path)) groups.set(path, { path, rows: [] });
    groups.get(path)!.rows.push({ id: p.id, sku: w.sku, stock: w.stock });
  }
  // 3) Mises à jour groupées
  for (const g of groups.values()) {
    for (let i = 0; i < g.rows.length; i += 100) {
      const rows = g.rows.slice(i, i + 100);
      const r = await fetch(api.base + g.path, {
        method: "POST", headers: H,
        body: JSON.stringify({ update: rows.map((x) => ({ id: x.id, manage_stock: true, stock_quantity: x.stock })) }),
      });
      if (!r.ok) { rows.forEach((x) => errors.push({ sku: x.sku, error: `WooCommerce a répondu ${r.status}` })); continue; }
      const out = await r.json();
      // deno-lint-ignore no-explicit-any
      const res = new Map<number, any>((out?.update || []).map((u: any) => [Number(u.id), u]));
      for (const x of rows) {
        const u = res.get(x.id);
        if (u && !u.error) updated.push(x.sku);
        else errors.push({ sku: x.sku, error: u?.error?.message || "pas de réponse" });
      }
    }
  }
  return { ok: true, updated, unchanged, notFound, errors };
}

// Stock partagé : après une commande payée / annulée, recalcule les variantes de la même famille sur le site (voir partage.ts).
// Ne bloque jamais l'enregistrement de la commande : une erreur est seulement notée dans les journaux de la fonction.
// deno-lint-ignore no-explicit-any
async function partager(o: any, sens: -1 | 1) {
  const api = wooApi();
  if (!api) return;
  const items = slim(o).items;
  const { data: rows } = await admin.from("app_state").select("key,data").in("key", ["stockM", "settings"]);
  // deno-lint-ignore no-explicit-any
  const get = (k: string) => (rows || []).find((r: any) => r.key === k)?.data;
  const fam = familles(get("stockM"), get("settings")?.wooExclude);
  const skus = skusTouches(items, fam);
  if (!skus.length) return;
  const found = await trouver(api, skus);
  if (typeof found === "string") { console.error("stock partagé", found); return; }
  const site = new Map<string, number | null>();
  for (const k of skus) { const p = found.get(k); site.set(k, p && p.manage_stock === true && Number.isFinite(Number(p.stock_quantity)) ? Number(p.stock_quantity) : null); }
  const want = ajustements(items, sens, fam, site);
  if (!want.length) return;
  const r = await poserStock(api, want, found);
  console.log("stock partagé", o.id, sens, JSON.stringify(want), JSON.stringify(r));
}

// Commande du site vendue dans l'appli → « Terminée » sur WooCommerce (seulement depuis « En cours » ou « En attente »)
async function passerTerminee(api: Api, n: number): Promise<{ ok: boolean; status?: string; already?: boolean; definitif?: boolean; error?: string; number?: string }> {
  const H = { Authorization: api.auth, "Content-Type": "application/json" };
  const g = await fetch(`${api.base}/orders/${n}`, { headers: H });
  if (g.status === 404) return { ok: false, definitif: true, error: "commande introuvable sur le site" };
  if (!g.ok) return { ok: false, error: `WooCommerce a répondu ${g.status} (lecture de la commande)` };
  const cur = await g.json();
  const number = String(cur.number || cur.id || n);
  if (cur.status === "completed") return { ok: true, status: "completed", already: true, number };
  if (!["processing", "on-hold"].includes(cur.status)) return { ok: false, definitif: true, number, error: `commande au statut « ${cur.status} » : non modifiée` };
  const r = await fetch(`${api.base}/orders/${n}`, { method: "PUT", headers: H, body: JSON.stringify({ status: "completed" }) });
  if (!r.ok) return { ok: false, number, error: `WooCommerce a répondu ${r.status}` };
  const o = await r.json();
  await store(o);
  return { ok: true, status: o.status, number };
}

// Validée hors des heures d'ouverture (settings.wooDiffere, voir differe.ts) : la commande est mise en attente dans woo_a_terminer
// et passée « Terminée » par le réveil (supabase_terminer_differe_2026-12-16.sql) au début de la plage suivante. maintenant = sans attendre.
async function terminer(req: Request, id: unknown, maintenant = false) {
  if ((await roleOf(req)) !== "admin") return json({ ok: false, error: "réservé à l'administrateur" }, 403);
  const api = wooApi();
  if (!api) return json({ ok: false, error: NO_API }, 400);
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return json({ ok: false, error: "numéro de commande invalide" }, 400);
  if (!maintenant) {
    const { data: rows } = await admin.from("app_state").select("data").eq("key", "settings").limit(1);
    const a = quandTerminer(new Date(), reglesDiffere(rows?.[0]?.data?.wooDiffere));
    if (a) {
      const H = { Authorization: api.auth };
      const g = await fetch(`${api.base}/orders/${n}`, { headers: H });
      if (!g.ok) return json({ ok: false, error: `WooCommerce a répondu ${g.status} (lecture de la commande)` }, 502);
      const cur = await g.json();
      if (cur.status === "completed") return json({ ok: true, status: "completed", already: true });
      if (!["processing", "on-hold"].includes(cur.status)) return json({ ok: false, error: `commande au statut « ${cur.status} » : non modifiée` }, 409);
      const { error } = await admin.from("woo_a_terminer").upsert({ id: n, numero: String(cur.number || n), a: a.toISOString(), erreur: null }, { onConflict: "id" });
      if (error) return json({ ok: false, error: "mise en attente impossible (" + error.message + ") : as-tu lancé supabase_terminer_differe_2026-12-16.sql ?" }, 500);
      return json({ ok: true, differe: true, a: a.toISOString() });
    }
  }
  const r = await passerTerminee(api, n);
  if (r.ok || r.definitif) await admin.from("woo_a_terminer").delete().eq("id", n);
  if (!r.ok) return json({ ok: false, error: r.error }, r.definitif ? 409 : 502);
  return json({ ok: true, status: r.status, already: !!r.already });
}

// Commandes en attente de « Terminée » : liste (appli), retrait (appli), et passage de celles dont l'heure est venue (réveil ou appli)
// deno-lint-ignore no-explicit-any
async function differes(req: Request, body: any) {
  const reveil = body.action === "terminer-differes" && await reveilOK(req);
  if (!reveil && (await roleOf(req)) !== "admin") return json({ ok: false, error: "réservé à l'administrateur" }, 403);
  if (body.action === "differes-annuler") {
    const { error } = await admin.from("woo_a_terminer").delete().eq("id", Number(body.id));
    return error ? json({ ok: false, error: error.message }, 500) : json({ ok: true });
  }
  if (body.action === "differes") {
    const { data, error } = await admin.from("woo_a_terminer").select("id,numero,a,erreur,essais").order("a");
    return error ? json({ ok: false, error: error.message }, 500) : json({ ok: true, liste: data || [] });
  }
  const api = wooApi();
  if (!api) return json({ ok: false, error: NO_API }, 400);
  const { data, error } = await admin.from("woo_a_terminer").select("id,numero,essais").lte("a", new Date().toISOString()).order("a").limit(50);
  if (error) return json({ ok: false, error: error.message }, 500);
  const faites: string[] = [], ko: string[] = [];
  for (const row of data || []) {
    let r;
    try { r = await passerTerminee(api, Number(row.id)); } catch (e) { r = { ok: false, error: String((e as Error)?.message || e) }; }
    if (r.ok || r.definitif || (row.essais || 0) >= 20) {
      await admin.from("woo_a_terminer").delete().eq("id", row.id);
      if (r.ok) faites.push(row.numero); else { ko.push(row.numero); console.error("terminer différé abandonné", row.id, r.error); }
    } else {
      await admin.from("woo_a_terminer").update({ erreur: r.error, essais: (row.essais || 0) + 1 }).eq("id", row.id);
      ko.push(row.numero);
    }
  }
  if (faites.length || ko.length) console.log("terminer différé", JSON.stringify({ faites, ko }));
  return json({ ok: true, faites, ko });
}

// Une commande précise, par son numéro (= identifiant sur WooCommerce, sauf extension de numérotation : on cherche alors par numéro).
async function commande(req: Request, numero: unknown) {
  if ((await roleOf(req)) !== "admin") return json({ ok: false, error: "réservé à l'administrateur" }, 403);
  const api = wooApi();
  if (!api) return json({ ok: false, error: NO_API }, 400);
  const num = String(numero ?? "").trim().replace(/^#/, "");
  if (!/^\d{1,12}$/.test(num)) return json({ ok: false, error: "numéro de commande invalide" }, 400);
  const H = { Authorization: api.auth };
  const r = await fetch(`${api.base}/orders/${num}`, { headers: H });
  if (r.ok) {
    const o = await r.json();
    if (o && String(o.number || o.id) === num) return json({ ok: true, order: slim(o) });
  } else if (r.status !== 404) return json({ ok: false, error: `WooCommerce a répondu ${r.status}` }, 502);
  const s = await fetch(`${api.base}/orders?search=${encodeURIComponent(num)}&per_page=20`, { headers: H });
  if (!s.ok) return json({ ok: false, error: `WooCommerce a répondu ${s.status}` }, 502);
  // deno-lint-ignore no-explicit-any
  const o = ((await s.json()) || []).find((x: any) => String(x?.number || x?.id) === num);
  if (!o) return json({ ok: false, notFound: true, error: `commande n° ${num} introuvable sur le site` }, 404);
  return json({ ok: true, order: slim(o) });
}

// Suivi d'un envoi Boxtal (API v3) : l'appli envoie la référence, la fonction ajoute la clé secrète et renvoie la réponse brute.
async function suivi(req: Request, ref: unknown) {
  if ((await roleOf(req)) !== "admin") return json({ ok: false, error: "réservé à l'administrateur" }, 403);
  const key = Deno.env.get("BOXTAL_KEY"), secret = Deno.env.get("BOXTAL_SECRET");
  if (!key || !secret) return json({ ok: false, error: "BOXTAL_KEY / BOXTAL_SECRET non configurés dans Supabase" }, 400);
  const id = String(ref || "").trim();
  if (!/^[A-Za-z0-9._:-]{3,80}$/.test(id)) return json({ ok: false, error: "référence d'envoi invalide" }, 400);
  const base = (Deno.env.get("BOXTAL_API") || "https://api.boxtal.com/shipping/v3.1").replace(/\/$/, "");
  const r = await fetch(`${base}/shipping-order/${encodeURIComponent(id)}/tracking`, { headers: { Authorization: "Basic " + btoa(key + ":" + secret), Accept: "application/json" } });
  const txt = await r.text();
  // deno-lint-ignore no-explicit-any
  let data: any = null; try { data = JSON.parse(txt); } catch { /* réponse non JSON */ }
  if (!r.ok) return json({ ok: false, error: `Boxtal a répondu ${r.status}`, detail: txt.slice(0, 300) }, 502);
  return json({ ok: true, data });
}

// Suivi Boxtal d'une commande du site (2026-12-22). L'extension Boxtal ne range pas le suivi dans la commande (meta_data ne contient que le point
// relais) : elle le lit chez Boxtal à chaque affichage. Le site le renvoie par la route wc-touffu/v1/suivi/{id}, avec la clé WooCommerce habituelle.
async function suiviCommande(req: Request, idBrut: unknown) {
  if ((await roleOf(req)) !== "admin") return json({ ok: false, error: "réservé à l'administrateur" }, 403);
  const api = wooApi();
  if (!api) return json({ ok: false, error: NO_API }, 400);
  const id = String(idBrut ?? "").trim();
  if (!/^\d{1,12}$/.test(id)) return json({ ok: false, error: "numéro de commande invalide" }, 400);
  const r = await fetch(`${api.base.replace(/\/wc\/v3$/, "/wc-touffu/v1")}/suivi/${id}`, { headers: { Authorization: api.auth } });
  // deno-lint-ignore no-explicit-any
  const d: any = await r.json().catch(() => null);
  if (r.ok && d?.ok) return json({ ok: true, envois: Array.isArray(d.envois) ? d.envois : [] });
  if (d?.code === "rest_no_route") return json({ ok: false, error: "le fichier touffu-suivi-boxtal.php n'est pas installé sur le site" }, 501);
  return json({ ok: false, error: String(d?.message || `le site a répondu ${r.status}`).slice(0, 200) }, 502);
}

// Vente directe → Boxtal (2026-12-27). Boxtal ne lit que les commandes du site : la route wc-touffu/v1/envoi (site/touffu-envoi-boxtal.php) en crée
// une au statut « envoi-direct », que l'extension Boxtal Connect synchronise. La vente existe déjà dans l'appli : cette commande ne doit jamais
// revenir comme commande du site (voir estEnvoiDirect), ni toucher au stock.
const ENVOI_DIRECT = "envoi-direct";
// deno-lint-ignore no-explicit-any
function estEnvoiDirect(o: any): boolean {
  // deno-lint-ignore no-explicit-any
  return o?.status === ENVOI_DIRECT || (Array.isArray(o?.meta_data) && o.meta_data.some((m: any) => m?.key === "_touffu_vente"));
}
async function envoyerBoxtal(req: Request, envoi: unknown) {
  if ((await roleOf(req)) !== "admin") return json({ ok: false, error: "réservé à l'administrateur" }, 403);
  const api = wooApi();
  if (!api) return json({ ok: false, error: NO_API }, 400);
  const r = await fetch(`${api.base.replace(/\/wc\/v3$/, "/wc-touffu/v1")}/envoi`, {
    method: "POST", headers: { Authorization: api.auth, "Content-Type": "application/json" }, body: JSON.stringify(envoi || {}),
  });
  // deno-lint-ignore no-explicit-any
  const d: any = await r.json().catch(() => null);
  if (r.ok && d?.ok && d.id) return json({ ok: true, id: d.id, numero: String(d.numero || d.id), deja: !!d.deja });
  if (d?.code === "rest_no_route") return json({ ok: false, error: "le fichier touffu-envoi-boxtal.php n'est pas installé sur le site" }, 501);
  return json({ ok: false, error: String(d?.message || `le site a répondu ${r.status}`).slice(0, 200) }, r.status === 400 ? 400 : 502);
}

// ---------- Origine des commandes, pour les statistiques (2026-12-20) ----------
// POST { action: "origines", depuis?: "AAAA-MM-JJTHH:MM:SS" } (admin) : commandes du site (100 par page, 2 000 au plus par appel, des plus anciennes
// aux plus récentes) avec seulement n°, statut, date, total et origine. complet = false → rappeler avec depuis = date de la dernière reçue.
// remboursements = true (compte rendu URSSAF, 2027-01-01) : ajoute à chaque commande ses remboursements { id, date, total, items }, relus un par un car la
// liste des commandes n'en donne pas la date. Si l'un d'eux est illisible, il part sans date et la réponse porte remboursements: false.
// deno-lint-ignore no-explicit-any
async function remboursementsDe(api: Api, o: any): Promise<{ ok: boolean; list: unknown[] }> {
  const pos = (v: unknown) => Math.abs(num(v));
  try {
    const r = await fetch(`${api.base}/orders/${o.id}/refunds?per_page=100`, { headers: { Authorization: api.auth } });
    const l = r.ok ? await r.json() : null;
    // deno-lint-ignore no-explicit-any
    if (Array.isArray(l)) return { ok: true, list: l.map((x: any) => ({
      id: x.id, date: x.date_created_gmt ? x.date_created_gmt + "Z" : dateOf(x.date_created), total: pos(x.amount),
      // deno-lint-ignore no-explicit-any
      items: (x.line_items || []).map((i: any) => ({ name: i.name || "", sku: i.sku || "", qty: pos(i.quantity), total: pos(i.total) + pos(i.total_tax), product_id: i.product_id, variation_id: i.variation_id || 0 })).filter((i: any) => i.total > 0),
    })) };
  } catch { /* repli ci-dessous */ }
  // deno-lint-ignore no-explicit-any
  return { ok: false, list: o.refunds.map((x: any) => ({ id: x.id, date: "", total: pos(x.total), items: [] })) };
}
async function origines(req: Request, depuis: unknown, avecRemb = false) {
  if ((await roleOf(req)) !== "admin") return json({ ok: false, error: "réservé à l'administrateur" }, 403);
  const api = wooApi();
  if (!api) return json({ ok: false, error: NO_API }, 400);
  const after = typeof depuis === "string" && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2})?$/.test(depuis) ? depuis : "";
  const list = await toutes(api, "/orders?orderby=date&order=asc&_fields=id,number,status,date_created_gmt,date_created,total,meta_data" + (avecRemb ? ",refunds" : "") + (after ? "&after=" + encodeURIComponent(after) : ""));
  if (typeof list === "string") return json({ ok: false, error: list }, 502);
  // deno-lint-ignore no-explicit-any
  const remb = new Map<number, { ok: boolean; list: unknown[] }>();
  if (avecRemb) {
    const avec = list.filter((o) => Array.isArray(o.refunds) && o.refunds.length);
    for (let i = 0; i < avec.length; i += 5) await Promise.all(avec.slice(i, i + 5).map(async (o) => { remb.set(o.id, await remboursementsDe(api, o)); }));
  }
  // deno-lint-ignore no-explicit-any
  const orders = list.filter((o: any) => !estEnvoiDirect(o)).map((o: any) => ({
    id: o.id, number: String(o.number || o.id), status: o.status, total: num(o.total),
    date: o.date_created_gmt ? o.date_created_gmt + "Z" : dateOf(o.date_created), origin: originOf(o.meta_data),
    ...(remb.has(o.id) ? { refunds: remb.get(o.id)!.list } : {}),
  }));
  return json({ ok: true, orders, complet: list.length < 2000, ...(avecRemb ? { remboursements: [...remb.values()].every((x) => x.ok) } : {}) });
}

// ---------- Promotions planifiées (2026-12-15) ----------
// Toutes les pages d'une liste WooCommerce (100 par page, 20 pages au plus)
// deno-lint-ignore no-explicit-any
async function toutes(api: Api, path: string): Promise<any[] | string> {
  // deno-lint-ignore no-explicit-any
  const out: any[] = [];
  for (let page = 1; page <= 20; page++) {
    const r = await fetch(`${api.base}${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`, { headers: { Authorization: api.auth } });
    if (!r.ok) return `WooCommerce a répondu ${r.status} (${path.split("?")[0]})`;
    const list = await r.json();
    if (!Array.isArray(list)) break;
    out.push(...list);
    if (list.length < 100) break;
  }
  return out;
}
// Par petits groupes en parallèle (pour ne pas saturer le site)
async function parPaquets<T, R>(list: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < list.length; i += n) out.push(...await Promise.all(list.slice(i, i + n).map(f)));
  return out;
}
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const dateOf = (v: unknown) => (typeof v === "string" ? v : "");

async function promosCatalogue(req: Request) {
  if ((await roleOf(req)) !== "admin") return json({ ok: false, error: "réservé à l'administrateur" }, 403);
  const api = wooApi();
  if (!api) return json({ ok: false, error: NO_API }, 400);
  const cats = await toutes(api, "/products/categories?hide_empty=false");
  if (typeof cats === "string") return json({ ok: false, error: cats }, 502);
  const prods = await toutes(api, "/products?status=publish");
  if (typeof prods === "string") return json({ ok: false, error: prods }, 502);
  const normaux = prods.filter((p) => !refDe(p));   // les copies anti-gaspi ont déjà leur prix : jamais dans une autre promo
  // deno-lint-ignore no-explicit-any
  const items: any[] = [];
  // deno-lint-ignore no-explicit-any
  const base = (p: any) => ({ cats: (p.categories || []).map((c: any) => Number(c.id)), image: p.images?.[0]?.src || "" });
  const variables = normaux.filter((p) => p.type === "variable");
  for (const p of normaux) {
    if (p.type !== "simple") continue;
    items.push({ id: p.id, parent: 0, name: p.name, sku: p.sku || "", regular: num(p.regular_price), sale: p.sale_price || "",
      from: dateOf(p.date_on_sale_from), to: dateOf(p.date_on_sale_to), ...base(p) });
  }
  const erreurs: string[] = [];
  const vars = await parPaquets(variables, 6, async (p) => ({ p, v: await toutes(api, `/products/${p.id}/variations?status=publish`) }));
  for (const { p, v } of vars) {
    if (typeof v === "string") { erreurs.push(`${p.name} : ${v}`); continue; }
    for (const x of v) {
      // deno-lint-ignore no-explicit-any
      const opts = (x.attributes || []).map((a: any) => a.option).filter(Boolean).join(" · ");
      items.push({ id: x.id, parent: p.id, name: p.name + (opts ? " — " + opts : ""), sku: x.sku || "", regular: num(x.regular_price), sale: x.sale_price || "",
        from: dateOf(x.date_on_sale_from), to: dateOf(x.date_on_sale_to), ...base(p) });
    }
  }
  return json({
    ok: true, today: aujourdhui(), erreurs,
    // deno-lint-ignore no-explicit-any
    cats: cats.map((c: any) => ({ id: c.id, name: String(c.name || "").replace(/&amp;/g, "&").replace(/&rsquo;/g, "’"), parent: c.parent || 0, count: c.count || 0 })),
    items,
  });
}

// Qui peut lancer l'envoi des promos : l'administrateur, ou le réveil quotidien (jeton de la table promo_reveil)
async function reveilOK(req: Request): Promise<boolean> {
  const t = req.headers.get("x-promo-reveil") || "";
  if (t.length < 20) return false;
  const { data, error } = await admin.from("promo_reveil").select("token").limit(1);
  if (error || !data?.[0]?.token) return false;
  return sameText(String(data[0].token), t);
}

// deno-lint-ignore no-explicit-any
async function promosEnvoyer(req: Request, body: any) {
  const reveil = await reveilOK(req);
  if (!reveil && (await roleOf(req)) !== "admin") return json({ ok: false, error: "réservé à l'administrateur" }, 403);
  const api = wooApi();
  if (!api) return json({ ok: false, error: NO_API }, 400);
  const { data: rows, error } = await admin.from("app_state").select("data").eq("key", "promos").limit(1);
  if (error) return json({ ok: false, error: error.message }, 500);
  const promos = (Array.isArray(rows?.[0]?.data) ? rows![0].data : []) as Promo[];
  const today = aujourdhui();
  const voulu = plan(promos, today);
  const retirer = reveil ? [] : (Array.isArray(body?.retirer) ? body.retirer : []).slice(0, 2000)
    // deno-lint-ignore no-explicit-any
    .map((r: any) => ({ id: Number(r?.id), parent: Number(r?.parent) || 0, sale: Number(r?.sale) })).filter((r: { id: number }) => Number.isInteger(r.id) && r.id > 0);
  // 1) État actuel des articles concernés sur le site, regroupés par produit parent (0 = produits simples)
  const parParent = new Map<number, Set<number>>();
  const ajoute = (id: number, parent: number) => { if (!parParent.has(parent)) parParent.set(parent, new Set()); parParent.get(parent)!.add(id); };
  for (const v of voulu.values()) ajoute(v.id, v.parent);
  for (const r of retirer) ajoute(r.id, r.parent);
  const site = new Map<number, Site>();
  const erreurs: string[] = [];
  await parPaquets([...parParent.entries()], 6, async ([parent, ids]) => {
    const list = [...ids];
    for (let i = 0; i < list.length; i += 100) {
      const inc = list.slice(i, i + 100).join(",");
      const got = await toutes(api, parent ? `/products/${parent}/variations?include=${inc}` : `/products?include=${inc}`);
      if (typeof got === "string") { erreurs.push(got); continue; }
      for (const x of got) site.set(Number(x.id), { sale: String(x.sale_price ?? ""), from: dateOf(x.date_on_sale_from), to: dateOf(x.date_on_sale_to) });
    }
  });
  // 2) Écritures, groupées par produit parent (≤ 100 par appel)
  const w = ecritures(voulu, site, retirer);
  const groupes = new Map<number, Record<string, unknown>[]>();
  const range = (parent: number, row: Record<string, unknown>) => { if (!groupes.has(parent)) groupes.set(parent, []); groupes.get(parent)!.push(row); };
  for (const x of w.poser) range(x.parent, { id: x.id, sale_price: x.sale_price, date_on_sale_from: x.date_on_sale_from, date_on_sale_to: x.date_on_sale_to });
  for (const x of w.effacer) range(x.parent, { id: x.id, sale_price: "", date_on_sale_from: null, date_on_sale_to: null });
  let ok = 0;
  const H = { Authorization: api.auth, "Content-Type": "application/json" };
  await parPaquets([...groupes.entries()], 4, async ([parent, list]) => {
    for (let i = 0; i < list.length; i += 100) {
      const part = list.slice(i, i + 100);
      const r = await fetch(api.base + (parent ? `/products/${parent}/variations/batch` : "/products/batch"), { method: "POST", headers: H, body: JSON.stringify({ update: part }) });
      if (!r.ok) { erreurs.push(`WooCommerce a répondu ${r.status} (${part.length} article(s))`); continue; }
      const out = await r.json();
      // deno-lint-ignore no-explicit-any
      for (const u of out?.update || []) { if (u && !u.error) ok++; else erreurs.push(u?.error?.message || "pas de réponse"); }
    }
  });
  // 3) Pastille du thème sur les produits parents (ou simples) : relire leurs métadonnées, puis poser / vider (≤ 100 par appel)
  const suivis = produitsSuivis(promos, today);
  for (const v of voulu.values()) suivis.add(v.parent || v.id);
  for (const r of retirer) suivis.add(r.parent || r.id);
  const siteMeta = new Map<number, Pastille>();
  const listeSuivis = [...suivis];
  for (let i = 0; i < listeSuivis.length; i += 100) {
    const got = await toutes(api, `/products?include=${listeSuivis.slice(i, i + 100).join(",")}`);
    if (typeof got === "string") { erreurs.push(got + " (pastilles)"); continue; }
    for (const x of got) siteMeta.set(Number(x.id), pastilleDuSite(x.meta_data));
  }
  const wp = ecrituresPastilles(pastilles(promos, voulu, today), siteMeta);
  const metaRows = [...wp.poser, ...wp.effacer];
  let pastillesOk = 0;
  for (let i = 0; i < metaRows.length; i += 100) {
    const part = metaRows.slice(i, i + 100);
    const r = await fetch(api.base + "/products/batch", { method: "POST", headers: H, body: JSON.stringify({ update: part }) });
    if (!r.ok) { erreurs.push(`WooCommerce a répondu ${r.status} (pastille de ${part.length} produit(s))`); continue; }
    const out = await r.json();
    // deno-lint-ignore no-explicit-any
    for (const u of out?.update || []) { if (u && !u.error) pastillesOk++; else erreurs.push(u?.error?.message || "pas de réponse (pastille)"); }
  }
  const res = { ok: true, today, poses: w.poser.length, effaces: w.effacer.length, pareil: w.pareil, absents: [...voulu.keys()].filter((id) => !site.has(id)).length, ecrits: ok,
    pastilles: { posees: wp.poser.length, effacees: wp.effacer.length, ecrites: pastillesOk }, erreurs };
  if (reveil) {
    console.log("promos (réveil)", JSON.stringify(res));
    try { await gaspiMenage(api, today); } catch (e) { console.error("anti-gaspi (réveil)", e); }
  }
  return json(res);
}

// ---------- Anti-gaspi (2026-12-28, règles dans gaspi.ts) ----------
// deno-lint-ignore no-explicit-any
async function woo(api: Api, method: string, path: string, body?: unknown): Promise<any> {
  const r = await fetch(api.base + path, { method, headers: { Authorization: api.auth, "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`WooCommerce a répondu ${r.status}${d?.message ? " : " + String(d.message).replace(/<[^>]*>/g, "").slice(0, 160) : ""}`);
  return d;
}
async function categorieGaspi(api: Api, creer: boolean): Promise<number> {
  const cats = await toutes(api, "/products/categories?hide_empty=false");
  if (typeof cats === "string") throw new Error(cats);
  const c = cats.find(estCategorie);
  if (c) return Number(c.id);
  return creer ? Number((await woo(api, "POST", "/products/categories", { name: CATEGORIE, slug: "anti-gaspi" })).id) : 0;
}
// Stock restant d'une copie : celui du produit simple, ou la somme de ses variantes. null = pas géré / illisible.
// deno-lint-ignore no-explicit-any
async function stockCopie(api: Api, p: any): Promise<number | null> {
  // deno-lint-ignore no-explicit-any
  let rows: any[] = [p];
  if (p.type === "variable") {
    const v = await toutes(api, `/products/${p.id}/variations?status=any`);
    if (typeof v === "string" || !v.length) return null;
    rows = v;
  }
  if (rows.some((x) => x.manage_stock !== true || !Number.isFinite(Number(x.stock_quantity)))) return null;
  return rows.reduce((a, x) => a + Math.max(0, Number(x.stock_quantity)), 0);
}
// Corbeille (jamais de suppression définitive : récupérable dans WordPress, et la commande garde son article)
async function corbeille(api: Api, id: number) {
  const r = await fetch(`${api.base}/products/${id}?force=false`, { method: "DELETE", headers: { Authorization: api.auth } });
  if (!r.ok && r.status !== 404 && r.status !== 410) throw new Error(`WooCommerce a répondu ${r.status} (mise à la corbeille)`);
}

// deno-lint-ignore no-explicit-any
async function gaspiCreer(req: Request, body: any) {
  if ((await roleOf(req)) !== "admin") return json({ ok: false, error: "réservé à l'administrateur" }, 403);
  const api = wooApi();
  if (!api) return json({ ok: false, error: NO_API }, 400);
  const d = demande(body);
  if (typeof d === "string") return json({ ok: false, error: d }, 400);
  const agSku = skuGaspi(d.sku, d.ref);
  // deno-lint-ignore no-explicit-any
  const rep = (p: any, regular: number, deja = false) => json({ ok: true, deja, id: Number(p.id), sku: agSku, name: p.name || "", url: p.permalink || "", regular, sale: d.sale });
  const found = await trouver(api, [d.sku, agSku]);
  if (typeof found === "string") return json({ ok: false, error: found }, 502);
  const deja = found.get(agSku);
  if (deja) return rep(deja.type === "variation" ? await woo(api, "GET", `/products/${deja.parent_id}`) : deja, num(deja.regular_price), true);
  const art = found.get(d.sku.toUpperCase());
  if (!art) return json({ ok: false, error: `SKU ${d.sku} introuvable sur le site` }, 404);
  const estVar = art.type === "variation" && Number(art.parent_id) > 0, srcId = estVar ? Number(art.parent_id) : Number(art.id);
  const regular = num(art.regular_price);
  if (!(regular > 0)) return json({ ok: false, error: "cet article n'a pas de prix normal sur le site" }, 409);
  if (d.sale >= regular) return json({ ok: false, error: `le prix anti-gaspi doit être sous le prix normal du site (${regular.toFixed(2)} €)` }, 400);
  let copie = 0;
  try {
    const source = await woo(api, "GET", `/products/${srcId}?context=edit`);   // context=edit : textes bruts, sans les codes du constructeur de pages exécutés
    if (source.status !== "publish") return json({ ok: false, error: "ce produit n'est pas publié sur le site" }, 409);
    if (!["simple", "variable"].includes(source.type) || (source.type === "variable") !== estVar) return json({ ok: false, error: `type de produit non géré (${source.type})` }, 409);
    const catId = await categorieGaspi(api, true);
    const dup = await woo(api, "POST", `/products/${srcId}/duplicate`, {});   // brouillon : invisible tant que tout n'est pas prêt
    copie = Number(dup?.id) || 0;
    if (!copie || copie === srcId) { copie = 0; throw new Error("la copie de la fiche a échoué"); }
    if (estVar) {
      const vs = await toutes(api, `/products/${copie}/variations?status=any`);
      if (typeof vs === "string") throw new Error(vs);
      const keep = bonneVariante(art, vs);
      if (!keep) throw new Error("variante introuvable dans la copie");
      const autres = vs.map((v) => Number(v.id)).filter((id) => id !== keep);
      for (let i = 0; i < autres.length; i += 100) await woo(api, "POST", `/products/${copie}/variations/batch`, { delete: autres.slice(i, i + 100) });
      await woo(api, "PUT", `/products/${copie}/variations/${keep}`, { ...prixStock(d, regular), status: "publish" });
    }
    const p = await woo(api, "PUT", `/products/${copie}`, { ...fiche(d, source, estVar ? art : null, regular, catId), ...(estVar ? {} : prixStock(d, regular)) });
    console.log("anti-gaspi créé", copie, agSku, d.qty);
    return rep(p, regular);
  } catch (e) {
    // Copie incomplète : effacée tout de suite (c'est la nôtre, jamais publiée)
    if (copie) { try { await woo(api, "DELETE", `/products/${copie}?force=true`); } catch (x) { console.error("anti-gaspi : copie incomplète à supprimer", copie, x); } }
    return json({ ok: false, error: String((e as Error)?.message || e) }, 502);
  }
}

// deno-lint-ignore no-explicit-any
async function gaspiRetirer(req: Request, body: any) {
  if ((await roleOf(req)) !== "admin") return json({ ok: false, error: "réservé à l'administrateur" }, 403);
  const api = wooApi();
  if (!api) return json({ ok: false, error: NO_API }, 400);
  const id = Number(body?.id), ref = String(body?.ref || "");
  if (!Number.isInteger(id) || id <= 0 || !ref) return json({ ok: false, error: "demande incomplète" }, 400);
  const r = await fetch(`${api.base}/products/${id}`, { headers: { Authorization: api.auth } });
  if (r.status === 404) return json({ ok: true, deja: true });
  if (!r.ok) return json({ ok: false, error: `WooCommerce a répondu ${r.status}` }, 502);
  const p = await r.json();
  if (refDe(p) !== ref) return json({ ok: false, error: "ce produit n'est pas cette fiche anti-gaspi : rien n'a été supprimé" }, 409);
  if (p.status === "trash") return json({ ok: true, deja: true });
  await corbeille(api, id);
  return json({ ok: true });
}

// Commande payée avec un article anti-gaspi : plus de stock sur la copie → corbeille, sans attendre que l'appli soit ouverte
// deno-lint-ignore no-explicit-any
async function gaspiCommande(o: any) {
  const ids = copiesCommandees(o), api = wooApi();
  if (!ids.length || !api) return;
  for (const id of ids) {
    const p = await woo(api, "GET", `/products/${id}`);
    if (p.status === "publish" && aRetirer({ ref: refDe(p), fin: "", stock: await stockCopie(api, p) }, aujourdhui())) { await corbeille(api, id); console.log("anti-gaspi épuisé", id); }
  }
}

async function gaspiMenage(api: Api, today: string) {
  const cat = await categorieGaspi(api, false);
  if (!cat) return;
  const list = await toutes(api, `/products?category=${cat}&status=publish`);
  if (typeof list === "string") throw new Error(list);
  for (const p of list) {
    if (!refDe(p)) continue;   // produit rangé à la main dans la catégorie : pas à nous
    if (aRetirer({ ref: refDe(p), fin: finDe(p), stock: await stockCopie(api, p) }, today)) { await corbeille(api, Number(p.id)); console.log("anti-gaspi retiré", p.id); }
  }
}

// ---------- Codes d'avoir (2026-12-29) ----------
async function couponDe(api: Api, code: string) {
  const l = await woo(api, "GET", `/coupons?code=${encodeURIComponent(code)}`);
  // deno-lint-ignore no-explicit-any
  return (Array.isArray(l) ? l : []).find((c: any) => cleCode(c?.code) === cleCode(code)) || null;
}
// ids : fiches à recopier ; codes : seulement celles dont le code est cité (webhook) ; rien : toutes
async function poserAvoirs(api: Api, f: { ids?: string[]; codes?: string[] }) {
  const { data: st, error } = await admin.from("app_state").select("data").eq("key", "clients").maybeSingle();
  if (error) throw error;
  const liste = ((Array.isArray(st?.data) ? st!.data : []) as ClientAvoir[]).filter((c) => c?.avoir?.code
    && (!f.ids || f.ids.includes(c.id)) && (!f.codes || f.codes.includes(cleCode(c.avoir.code))));
  if (!liste.length) return [];
  const { data: rows, error: e2 } = await admin.from("woo_commandes").select("id,status,data").not("data->coupons_det", "is", null).order("id", { ascending: false }).limit(1000);
  if (e2) throw e2;   // sans les commandes, le montant pourrait être trop haut : on n'écrit rien
  const out: Record<string, unknown>[] = [];
  for (const c of liste) {
    const code = String(c.avoir!.code).trim();
    try {
      if (!codeValide(code)) { out.push({ id: c.id, state: "erreur", error: "code invalide" }); continue; }
      const cp = await couponDe(api, code), v = verdict(cp, c);
      if (v === "existe") { out.push({ id: c.id, state: v, amount: num(cp.amount) }); continue; }
      if (v === "autre" || v === "type") { out.push({ id: c.id, state: v }); continue; }
      const reste = restant(c, (rows || []) as Commande[]), want = voulu(c, reste, num(cp?.usage_count));
      if (v === "creer") {
        if (reste > 0) await woo(api, "POST", "/coupons", { code, ...want, description: "Avoir personnel, géré par Touffu Gestion", meta_data: [{ key: META_AVOIR, value: c.id }] });
      } else if (!refAvoir(cp) || !pareil(cp, want)) await woo(api, "PUT", `/coupons/${cp.id}`, { ...want, meta_data: [{ key: META_AVOIR, value: c.id }] });
      out.push({ id: c.id, state: reste > 0 ? "ok" : "vide", amount: reste });
    } catch (e) { out.push({ id: c.id, state: "erreur", error: String((e as Error)?.message || e) }); }
  }
  return out;
}
// deno-lint-ignore no-explicit-any
async function avoirsAction(req: Request, body: any) {
  const role = await roleOf(req), retirer = body.action === "avoirs-retirer";
  if (role !== "admin" && (retirer || role !== "team")) return json({ ok: false, error: "réservé à l'équipe connectée" }, 403);
  const api = wooApi();
  if (!api) return json({ ok: false, error: NO_API }, 400);
  if (!retirer) return json({ ok: true, list: await poserAvoirs(api, { ids: Array.isArray(body.ids) ? body.ids.map(String).slice(0, 200) : undefined }) });
  const id = String(body.id || ""), code = String(body.code || "");
  if (!id || !codeValide(code)) return json({ ok: false, error: "demande incomplète" }, 400);
  const cp = await couponDe(api, code);
  if (!cp || refAvoir(cp) !== id) return json({ ok: true, deja: true });   // jamais posé par nous : rien à éteindre
  await woo(api, "PUT", `/coupons/${cp.id}`, { ...voulu({ id }, 0, num(cp.usage_count)), email_restrictions: cp.email_restrictions || [] });
  return json({ ok: true });
}
// Commande qui utilise un avoir (payée, annulée…) : le code est remis tout de suite avec ce qui reste, même si l'appli est fermée
// deno-lint-ignore no-explicit-any
async function avoirCommande(o: any) {
  const codes = (detailCodes(o) || []).map((c) => cleCode(c.code)), api = wooApi();
  if (!codes.length || !api) return;
  const r = await poserAvoirs(api, { codes });
  if (r.length) console.log("avoir", o.id, JSON.stringify(r));
}

// ---------- Notifications (Web Push) ----------
const SUB_COLS = "endpoint,p256dh,auth,user_id,email,role,membre,appareil,prefs,created_at,last_ok";

// deno-lint-ignore no-explicit-any
async function pushCommande(o: any, sens: -1 | 1) {
  const m = messageCommande(slim(o), sens);
  const { data } = await admin.from("push_abonnements").select(SUB_COLS);
  const list = destinataires((data || []) as Abonnement[], { type: m.type, roles: ["admin"] });
  if (!list.length) return;
  console.log("push commande", o.id, sens, JSON.stringify(await envoyer(admin, list, m)));
}

// deno-lint-ignore no-explicit-any
function prefsOf(p: any): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const t of TYPES) out[t] = !(p && p[t] === false);
  return out;
}

// deno-lint-ignore no-explicit-any
async function pushAction(req: Request, body: any) {
  const u = await userOf(req);
  if (!u || (u.role !== "admin" && u.role !== "team")) return json({ ok: false, error: "réservé à l'équipe connectée" }, 403);
  const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
  const mine = async () => {
    if (!endpoint) return null;
    const { data } = await admin.from("push_abonnements").select(SUB_COLS).eq("endpoint", endpoint).maybeSingle();
    return data && (data.user_id === u.id || u.role === "admin") ? data as Abonnement : null;
  };
  switch (body.action) {
    case "push-cle":
      return json({ ok: true, cle: await clePublique(admin) });
    case "push-abonner": {
      const s = body.sub || {};
      const ep = String(s.endpoint || ""), p256dh = String(s.keys?.p256dh || ""), auth = String(s.keys?.auth || "");
      if (!/^https:\/\/[^\s]{10,2000}$/.test(ep) || !/^[\w-]{40,200}$/.test(p256dh) || !/^[\w-]{10,100}$/.test(auth)) return json({ ok: false, error: "abonnement invalide" }, 400);
      const row = {
        endpoint: ep, p256dh, auth, user_id: u.id, email: u.email, role: u.role,
        membre: String(body.membre || "").trim().toLowerCase().slice(0, 200) || null,
        appareil: String(body.appareil || "").replace(/\s+/g, " ").trim().slice(0, 80) || null,
        prefs: prefsOf(body.prefs), updated_at: new Date().toISOString(),
      };
      const { error } = await admin.from("push_abonnements").upsert(row, { onConflict: "endpoint" });
      if (error) throw error;
      return json({ ok: true, prefs: row.prefs });
    }
    case "push-desabonner": {
      if (!endpoint) return json({ ok: false, error: "appareil inconnu" }, 400);
      let q = admin.from("push_abonnements").delete().eq("endpoint", endpoint);
      if (u.role !== "admin") q = q.eq("user_id", u.id);
      const { error } = await q;
      if (error) throw error;
      return json({ ok: true });
    }
    case "push-appareils": {
      let q = admin.from("push_abonnements").select("endpoint,email,role,membre,appareil,prefs,created_at,last_ok").order("created_at");
      if (u.role !== "admin") q = q.eq("user_id", u.id);
      const { data, error } = await q;
      if (error) throw error;
      return json({ ok: true, appareils: data || [] });
    }
    case "push-test": {
      const a = await mine();
      if (!a) return json({ ok: false, error: "cet appareil n'est pas abonné" }, 404);
      const r = await envoyer(admin, [a], { type: "test", titre: "Touffu Gestion", texte: "Les notifications arrivent bien sur cet appareil.", url: "#/", tag: "test" });
      return json({ ok: r.envoyes === 1, ...r });
    }
    case "push-envoyer": {
      const m = messageAppli(body);
      if (!m) return json({ ok: false, error: "message incomplet" }, 400);
      const roles = Array.isArray(body.roles) ? body.roles.filter((r: unknown) => r === "admin" || r === "team") : [];
      const membres = Array.isArray(body.membres) ? body.membres.map((x: unknown) => String(x)).slice(0, 30) : [];
      const { data } = await admin.from("push_abonnements").select(SUB_COLS);
      const list = destinataires((data || []) as Abonnement[], { type: m.type, roles, membres, tous: body.tous === true, sauf: { membre: String(body.de || ""), endpoint } });
      return json({ ok: true, ...(await envoyer(admin, list, m)) });
    }
  }
  return json({ ok: false, error: "requête non reconnue" }, 400);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: true, info: "woo-commandes" });
  const raw = await req.text();
  try {
    const sig = req.headers.get("x-wc-webhook-signature");
    if (sig) {
      const secret = Deno.env.get("WOO_WEBHOOK_SECRET") || "";
      if (!secret || !sameText(await hmacBase64(secret, raw), sig)) return json({ ok: false, error: "signature invalide" }, 401);
      if (raw.startsWith("webhook_id=")) return json({ ok: true, ping: true });   // test envoyé par WooCommerce à la création du webhook
      const topic = req.headers.get("x-wc-webhook-topic") || "";
      if (!topic.startsWith("order.")) return json({ ok: true, ignored: topic });
      const o = JSON.parse(raw);
      if (estEnvoiDirect(o)) return json({ ok: true, ignored: ENVOI_DIRECT });   // vente de l'appli envoyée à Boxtal : pas une commande du site
      const sens = await storeWebhook(o);   // stock partagé : seulement au passage « payée » ou « annulée », une seule fois par commande
      if (sens) { try { await partager(o, sens); } catch (e) { console.error("stock partagé", o.id, e); } }
      if (sens) { try { await pushCommande(o, sens); } catch (e) { console.error("push commande", o.id, e); } }
      if (sens === -1) { try { await gaspiCommande(o); } catch (e) { console.error("anti-gaspi", o.id, e); } }
      try { await avoirCommande(o); } catch (e) { console.error("avoir", o.id, e); }
      return json({ ok: true });
    }
    if (raw.startsWith("webhook_id=")) return json({ ok: true, ping: true });
    const body = raw ? JSON.parse(raw) : {};
    if (body.action === "rattraper") return await rattraper(req, Number(body.jours) || 30);
    if (body.action === "stock") return await envoyerStock(req, body.items);
    if (body.action === "suivi") return await suivi(req, body.ref);
    if (body.action === "suivi-commande") return await suiviCommande(req, body.id);
    if (body.action === "envoyer-boxtal") return await envoyerBoxtal(req, body.envoi);
    if (body.action === "terminer") return await terminer(req, body.id, body.maintenant === true);
    if (["differes", "differes-annuler", "terminer-differes"].includes(body.action)) return await differes(req, body);
    if (body.action === "commande") return await commande(req, body.numero);
    if (body.action === "origines") return await origines(req, body.depuis, body.remboursements === true);
    if (body.action === "promos-catalogue") return await promosCatalogue(req);
    if (body.action === "promos-envoyer") return await promosEnvoyer(req, body);
    if (body.action === "gaspi-creer") return await gaspiCreer(req, body);
    if (body.action === "gaspi-retirer") return await gaspiRetirer(req, body);
    if (body.action === "avoirs-synchro" || body.action === "avoirs-retirer") return await avoirsAction(req, body);
    if (typeof body.action === "string" && body.action.startsWith("push-")) return await pushAction(req, body);
    return json({ ok: false, error: "requête non reconnue" }, 400);
  } catch (e) {
    console.error("woo-commandes", e);
    return json({ ok: false, error: String((e as Error)?.message || e) }, 500);
  }
});
