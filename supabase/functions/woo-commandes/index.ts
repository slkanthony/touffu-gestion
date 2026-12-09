// Edge Function « woo-commandes » (2026-12-09) — relais entre le site WooCommerce et Touffu Gestion.
//
// 1) POST du webhook WooCommerce (« Commande créée » / « Commande mise à jour ») :
//    signature vérifiée (en-tête X-WC-Webhook-Signature = HMAC-SHA256 base64 du corps, avec WOO_WEBHOOK_SECRET),
//    puis la commande (client, adresse, articles par SKU, port, code promo) est écrite dans la table woo_commandes.
// 2) POST { action: "rattraper", jours: 30 } envoyé PAR L'APPLI (compte admin connecté) :
//    relit les commandes récentes via l'API REST du site (au cas où un webhook se serait perdu) et les range de la même façon.
//
// Secrets à définir dans Supabase (Edge Functions → Secrets) :
//   WOO_WEBHOOK_SECRET  : le « Secret » saisi dans WooCommerce → Réglages → Avancé → Webhooks
//   WOO_URL             : https://touffu-shop.com   (pour le rattrapage seulement)
//   WOO_CK / WOO_CS     : clé client / secret client d'une clé API REST en LECTURE (rattrapage seulement)
// SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont fournis automatiquement par Supabase.
// Déploiement : la vérification JWT doit être DÉSACTIVÉE (WooCommerce n'envoie pas de jeton Supabase) — voir GUIDE_INSTALLATION.md §7.

import { createClient } from "npm:@supabase/supabase-js@2";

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
    })),
  };
}

// deno-lint-ignore no-explicit-any
async function store(o: any) {
  if (!o || !o.id) return;
  const data = slim(o);
  // upsert : met à jour statut et contenu ; la case « traite » n'est touchée que pour une annulation (l'appli la gère)
  const row: Record<string, unknown> = { id: data.id, status: data.status, data, updated_at: new Date().toISOString() };
  // annulée / remboursée : repasse « non traitée » pour que l'appli marque le panier en attente correspondant
  if (["cancelled", "refunded", "failed", "trash"].includes(data.status)) row.traite = false;
  const { error } = await admin.from("woo_commandes").upsert(row,
    { onConflict: "id" },
  );
  if (error) throw error;
}

async function rattraper(req: Request, jours: number) {
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u, error } = await admin.auth.getUser(jwt);
  const role = u?.user?.app_metadata?.role || "admin";
  if (error || !u?.user || role !== "admin") return json({ ok: false, error: "réservé à l'administrateur" }, 403);
  const url = Deno.env.get("WOO_URL"), ck = Deno.env.get("WOO_CK"), cs = Deno.env.get("WOO_CS");
  if (!url || !ck || !cs) return json({ ok: false, error: "WOO_URL / WOO_CK / WOO_CS non configurés dans Supabase" }, 400);
  const after = new Date(Date.now() - Math.min(90, Math.max(1, jours || 30)) * 86400000).toISOString();
  const auth = "Basic " + btoa(ck + ":" + cs);
  let n = 0;
  for (let page = 1; page <= 10; page++) {
    const r = await fetch(`${url.replace(/\/$/, "")}/wp-json/wc/v3/orders?after=${encodeURIComponent(after)}&per_page=50&page=${page}&orderby=date&order=asc`, { headers: { Authorization: auth } });
    if (!r.ok) return json({ ok: false, error: `WooCommerce a répondu ${r.status}` }, 502);
    const list = await r.json();
    for (const o of list) { await store(o); n++; }
    if (list.length < 50) break;
  }
  return json({ ok: true, n });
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
      await store(JSON.parse(raw));
      return json({ ok: true });
    }
    if (raw.startsWith("webhook_id=")) return json({ ok: true, ping: true });
    const body = raw ? JSON.parse(raw) : {};
    if (body.action === "rattraper") return await rattraper(req, Number(body.jours) || 30);
    return json({ ok: false, error: "requête non reconnue" }, 400);
  } catch (e) {
    console.error("woo-commandes", e);
    return json({ ok: false, error: String((e as Error)?.message || e) }, 500);
  }
});
