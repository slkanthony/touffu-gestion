// Notifications du téléphone et de l'ordinateur (Web Push, 2026-12-15) — partie « calcul », sans réseau (testée par tests/run.js).
//
// Un appareil abonné = une ligne de la table push_abonnements (voir supabase_notifications_2026-12-15.sql) :
//   endpoint, p256dh, auth (fournis par le navigateur), user_id / email / role (posés par le relais d'après le compte connecté),
//   membre (personne de l'équipe choisie sur l'appareil, « c'est moi »), appareil (libellé), prefs { commandes, annulations, etiquettes, taches }.
// Une préférence absente vaut « oui ».

export type TypeNotif = "commandes" | "annulations" | "etiquettes" | "taches" | "test";
export const TYPES: TypeNotif[] = ["commandes", "annulations", "etiquettes", "taches"];

export interface Abonnement {
  endpoint: string;
  p256dh: string;
  auth: string;
  user_id?: string | null;
  email?: string | null;
  role?: string | null;
  membre?: string | null;
  appareil?: string | null;
  prefs?: Record<string, unknown> | null;
}

export interface Cible {
  type: TypeNotif;
  roles?: string[];     // ex. ["admin"]
  membres?: string[];   // ids de l'équipe (email en minuscules ou « m_… »)
  tous?: boolean;       // toute l'équipe (admin + équipe ; jamais le compte visite)
  sauf?: { membre?: string; endpoint?: string };   // l'auteur de l'action ne se prévient pas lui-même
}

export interface Message {
  titre: string;
  texte: string;
  url: string;     // route de l'appli, ex. « #/paniers »
  tag: string;     // une notification du même tag remplace la précédente sur l'appareil
  type: TypeNotif;
}

const low = (s: unknown) => String(s ?? "").trim().toLowerCase();

// Appareils à prévenir pour une cible. Les commandes du site (données clients) ne partent que vers les comptes administrateur.
export function destinataires(list: Abonnement[], c: Cible): Abonnement[] {
  const roles = new Set((c.roles || []).map(low)), membres = new Set((c.membres || []).map(low).filter(Boolean));
  const sautM = low(c.sauf?.membre), sautE = String(c.sauf?.endpoint || "");
  return (list || []).filter((a) => {
    if (!a || !a.endpoint) return false;
    const role = low(a.role) || "admin";
    if (role === "viewer") return false;
    if (c.type === "commandes" || c.type === "annulations") { if (role !== "admin") return false; }
    if (c.type !== "test" && a.prefs && a.prefs[c.type] === false) return false;
    if (sautE && a.endpoint === sautE) return false;
    const m = low(a.membre), e = low(a.email);
    if (sautM && (m ? m === sautM : e === sautM)) return false;
    if (c.tous) return true;
    if (roles.has(role)) return true;
    return (m && membres.has(m)) || (!!e && membres.has(e));
  });
}

const eur = (n: number) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2).replace(".", ",") + " €";

// Message pour une commande du site qui vient d'être payée (sens -1) ou annulée (sens +1). Reçoit la commande « allégée » (slim).
// deno-lint-ignore no-explicit-any
export function messageCommande(d: any, sens: -1 | 1): Message {
  const b = d?.billing || {}, s = d?.shipping || {};
  const nom = [b.first_name || s.first_name, b.last_name || s.last_name].filter(Boolean).join(" ").trim() || "Client du site";
  // deno-lint-ignore no-explicit-any
  const nb = (d?.items || []).reduce((a: number, i: any) => a + (Number(i?.qty) || 0), 0);
  const num = String(d?.number || d?.id || "");
  const ville = String(s.city || b.city || "").trim();
  if (sens === 1) {
    return { type: "annulations", titre: "Commande annulée sur le site", texte: `${nom} · n° ${num} · à retirer des paniers en attente`, url: "#/paniers", tag: "woo-" + (d?.id ?? num) };
  }
  const attente = d?.status === "on-hold" ? " · paiement en attente" : "";
  return {
    type: "commandes",
    titre: `Nouvelle commande · ${eur(d?.total)}`,
    texte: `${nom}${ville ? " (" + ville + ")" : ""} · n° ${num} · ${nb} article${nb > 1 ? "s" : ""}${attente}`,
    url: "#/paniers",
    tag: "woo-" + (d?.id ?? num),
  };
}

// Message envoyé par l'appli (équipe) : on borne les longueurs et on n'accepte qu'une route interne.
// deno-lint-ignore no-explicit-any
export function messageAppli(b: any): Message | null {
  const type = b?.type === "etiquettes" || b?.type === "taches" ? b.type as TypeNotif : null;
  const titre = String(b?.titre || "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!type || !titre) return null;
  const url = typeof b?.url === "string" && /^#\/[\w\-/]*$/.test(b.url) ? b.url : "#/";
  return { type, titre, texte: String(b?.texte || "").replace(/\s+/g, " ").trim().slice(0, 240), url, tag: String(b?.tag || type).slice(0, 80) };
}
