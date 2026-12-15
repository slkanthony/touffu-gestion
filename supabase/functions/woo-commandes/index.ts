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
// 7) Stock partagé (2026-12-15) : à l'arrivée d'une commande payée (ou à son annulation), si un article partage son stock avec d'autres variantes
//    (unité + lots sans stock propre dans l'appli, lu dans app_state « stockM »), les autres variantes sont recalculées et posées sur le site — voir partage.ts.
// 6) POST { action: "commande", numero } envoyé PAR L'APPLI (admin) : relit UNE commande du site (par n° de commande) et la renvoie, sans la ranger
//    dans woo_commandes (sinon elle redeviendrait un panier en attente) — sert à compléter une vente saisie avant l'intégration (2026-12-12).
// 4) POST { action: "terminer", id } envoyé PAR L'APPLI (admin) : passe la commande du site en « Terminée » (WooCommerce prévient le client par email).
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

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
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
    billing: addr(o.billing), shipping: addr(o.shipping),
    // deno-lint-ignore no-explicit-any
    shipping_lines: (o.shipping_lines || []).map((s: any) => ({ method: s.method_title || "", total: (Number(s.total) || 0) + (Number(s.total_tax) || 0) })),
    // deno-lint-ignore no-explicit-any
    coupons: (o.coupon_lines || []).map((c: any) => c.code).filter(Boolean),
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
async function roleOf(req: Request): Promise<string | null> {
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data: u, error } = await admin.auth.getUser(jwt);
  if (error || !u?.user) return null;
  return u.user.app_metadata?.role || "admin";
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
    for (const o of list) { await store(o); n++; }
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
async function terminer(req: Request, id: unknown) {
  if ((await roleOf(req)) !== "admin") return json({ ok: false, error: "réservé à l'administrateur" }, 403);
  const api = wooApi();
  if (!api) return json({ ok: false, error: NO_API }, 400);
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return json({ ok: false, error: "numéro de commande invalide" }, 400);
  const H = { Authorization: api.auth, "Content-Type": "application/json" };
  const g = await fetch(`${api.base}/orders/${n}`, { headers: H });
  if (!g.ok) return json({ ok: false, error: `WooCommerce a répondu ${g.status} (lecture de la commande)` }, 502);
  const cur = await g.json();
  if (cur.status === "completed") return json({ ok: true, status: "completed", already: true });
  if (!["processing", "on-hold"].includes(cur.status)) return json({ ok: false, error: `commande au statut « ${cur.status} » : non modifiée` }, 409);
  const r = await fetch(`${api.base}/orders/${n}`, { method: "PUT", headers: H, body: JSON.stringify({ status: "completed" }) });
  if (!r.ok) return json({ ok: false, error: `WooCommerce a répondu ${r.status}` }, 502);
  const o = await r.json();
  await store(o);
  return json({ ok: true, status: o.status });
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
      const sens = await storeWebhook(o);   // stock partagé : seulement au passage « payée » ou « annulée », une seule fois par commande
      if (sens) { try { await partager(o, sens); } catch (e) { console.error("stock partagé", o.id, e); } }
      return json({ ok: true });
    }
    if (raw.startsWith("webhook_id=")) return json({ ok: true, ping: true });
    const body = raw ? JSON.parse(raw) : {};
    if (body.action === "rattraper") return await rattraper(req, Number(body.jours) || 30);
    if (body.action === "stock") return await envoyerStock(req, body.items);
    if (body.action === "suivi") return await suivi(req, body.ref);
    if (body.action === "terminer") return await terminer(req, body.id);
    if (body.action === "commande") return await commande(req, body.numero);
    return json({ ok: false, error: "requête non reconnue" }, 400);
  } catch (e) {
    console.error("woo-commandes", e);
    return json({ ok: false, error: String((e as Error)?.message || e) }, 500);
  }
});
