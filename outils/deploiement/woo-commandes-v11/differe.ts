// Commande du site validée dans l'appli → « Terminée » sur WooCommerce EN DIFFÉRÉ hors des heures d'ouverture (Antho 2026-12-16).
// WooCommerce envoie au client l'email « commande terminée » au moment du passage : validée à 23 h, elle ne part qu'à 8 h le lendemain ;
// validée un dimanche, le lundi à 8 h. Heure de Paris (heure d'été comprise). Fonctions pures : testées dans tests/run.js (test 59).

export type Regles = { actif: boolean; debut: number; fin: number; jours: number[] };   // jours : 0 = dimanche … 6 = samedi

export const DEFAUT: Regles = { actif: true, debut: 8, fin: 17, jours: [1, 2, 3, 4, 5, 6] };

// Réglage de l'appli (settings.wooDiffere) borné : heures entières 0-24, début < fin, au moins un jour ouvert
// deno-lint-ignore no-explicit-any
export function regles(s: any): Regles {
  const x = s && typeof s === "object" ? s : {};
  const h = (v: unknown, d: number) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= 24 ? n : d; };
  let debut = h(x.debut, DEFAUT.debut), fin = h(x.fin, DEFAUT.fin);
  if (debut >= fin) { debut = DEFAUT.debut; fin = DEFAUT.fin; }
  const jours = Array.isArray(x.jours) ? [...new Set(x.jours.map(Number).filter((j: number) => Number.isInteger(j) && j >= 0 && j <= 6))].sort() as number[] : DEFAUT.jours;
  return { actif: x.actif !== false, debut, fin, jours: jours.length ? jours : DEFAUT.jours };
}

const PARIS = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
// Date et heure de Paris d'un instant
function paris(d: Date) {
  const p: Record<string, number> = {};
  for (const x of PARIS.formatToParts(d)) if (x.type !== "literal") p[x.type] = Number(x.value);
  return { y: p.year, m: p.month, j: p.day, h: p.hour, mi: p.minute, s: p.second };
}
// Instant (UTC) d'une heure de Paris donnée
function depuisParis(y: number, m: number, j: number, h: number): Date {
  let t = Date.UTC(y, m - 1, j, h);
  for (let i = 0; i < 2; i++) {   // l'écart Paris ↔ UTC (1 h ou 2 h) se lit à l'instant visé
    const p = paris(new Date(t));
    t += Date.UTC(y, m - 1, j, h) - Date.UTC(p.y, p.m - 1, p.j, p.h, p.mi, p.s);
  }
  return new Date(t);
}

// L'instant tombe-t-il dans les heures d'ouverture ?
export function ouvert(d: Date, r: Regles): boolean {
  const p = paris(d);
  const jour = new Date(Date.UTC(p.y, p.m - 1, p.j)).getUTCDay();
  return r.jours.includes(jour) && p.h >= r.debut && p.h < r.fin;
}

// Quand passer la commande en « Terminée » : tout de suite (null) si l'heure est ouverte ou le différé coupé,
// sinon le prochain début d'ouverture (8 h le jour ouvert suivant, ou ce matin s'il est avant 8 h).
export function quand(d: Date, r: Regles): Date | null {
  if (!r.actif || ouvert(d, r)) return null;
  const p = paris(d);
  for (let k = 0; k <= 7; k++) {
    const jr = new Date(Date.UTC(p.y, p.m - 1, p.j + k));
    if (!r.jours.includes(jr.getUTCDay())) continue;
    const t = depuisParis(jr.getUTCFullYear(), jr.getUTCMonth() + 1, jr.getUTCDate(), r.debut);
    if (t.getTime() > d.getTime()) return t;
  }
  return null;
}
