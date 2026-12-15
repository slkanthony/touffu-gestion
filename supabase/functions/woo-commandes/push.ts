// Notifications du téléphone et de l'ordinateur (Web Push, 2026-12-15) — partie « envoi ».
// Clés VAPID : créées toutes seules au premier usage et gardées dans la table push_cles (lisible seulement par la clé de service).
// Rien à configurer dans Supabase : seul le script SQL supabase_notifications_2026-12-15.sql est à passer une fois.

import * as webpush from "jsr:@negrel/webpush@0.5.0";
// deno-lint-ignore no-explicit-any
type Db = any;
import { type Abonnement, type Message } from "./notif.ts";

// Identité de l'expéditeur demandée par les services de push (Google, Mozilla, Microsoft) : une adresse du site suffit.
const CONTACT = Deno.env.get("PUSH_CONTACT") || "https://touffu-shop.com";

let cache: { cle: string; keys: CryptoKeyPair } | null = null;

async function cles(db: Db): Promise<{ cle: string; keys: CryptoKeyPair }> {
  if (cache) return cache;
  let { data } = await db.from("push_cles").select("public_jwk,private_jwk,cle").eq("id", 1).maybeSingle();
  if (!data) {
    const pair = await webpush.generateVapidKeys({ extractable: true });
    const exp = await webpush.exportVapidKeys(pair);
    const cle = await webpush.exportApplicationServerKey(pair);
    // si deux appels créent les clés en même temps, la première écriture gagne et tout le monde relit la même
    await db.from("push_cles").upsert({ id: 1, public_jwk: exp.publicKey, private_jwk: exp.privateKey, cle }, { onConflict: "id", ignoreDuplicates: true });
    ({ data } = await db.from("push_cles").select("public_jwk,private_jwk,cle").eq("id", 1).single());
  }
  const keys = await webpush.importVapidKeys({ publicKey: data.public_jwk, privateKey: data.private_jwk });
  cache = { cle: data.cle, keys };
  return cache;
}

// Clé publique à donner au navigateur pour s'abonner
export async function clePublique(db: Db): Promise<string> {
  return (await cles(db)).cle;
}

// Envoie un message à une liste d'appareils. Les abonnements disparus (désinstallé, permission retirée) sont supprimés de la table.
export async function envoyer(db: Db, list: Abonnement[], m: Message): Promise<{ envoyes: number; echecs: number; retires: number }> {
  const res = { envoyes: 0, echecs: 0, retires: 0 };
  if (!list.length) return res;
  const { keys } = await cles(db);
  const server = await webpush.ApplicationServer.new({ contactInformation: CONTACT, vapidKeys: keys });
  const payload = JSON.stringify({ titre: m.titre, texte: m.texte, url: m.url, tag: m.tag, type: m.type });
  const morts: string[] = [], vivants: string[] = [];
  await Promise.all(list.map(async (a) => {
    try {
      await server.subscribe({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } })
        .pushTextMessage(payload, { urgency: m.type === "commandes" ? webpush.Urgency.High : webpush.Urgency.Normal, ttl: 2 * 86400 });
      res.envoyes++; vivants.push(a.endpoint);
    } catch (e) {
      res.echecs++;
      const st = (e as { response?: Response })?.response?.status;
      if (st === 404 || st === 410) morts.push(a.endpoint);
      else console.error("push", st || "", String((e as Error)?.message || e));
    }
  }));
  if (morts.length) { await db.from("push_abonnements").delete().in("endpoint", morts); res.retires = morts.length; }
  if (vivants.length) await db.from("push_abonnements").update({ last_ok: new Date().toISOString() }).in("endpoint", vivants);
  return res;
}
