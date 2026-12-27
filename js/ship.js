/* ═══════════ Poids des variantes (2026-10-02) ═══════════
   Poids d'une variante (g) : v.wAvg (+ v.wMin / v.wMax) saisis dans « Modifier la variante » ; sinon calculé :
     - variante au poids (mode 'gram') = sa valeur ; déclinaison « lot de N » = N × la variante de référence ;
     - sinon poids moyen par pièce du dernier tri terminé de ce produit (page Achats).
   (L'estimation du poids / du coût d'un colis Boxtal a été retirée le 2026-10-02 à la demande d'Antho : le poids des cartons et des
   sachets varie trop, les tarifs se consultent sur Boxtal.) Ce poids sert à documenter les produits (site, statistiques à venir). */
const Ship = {
  /* { avg, min, max, src } en grammes, ou null si inconnu */
  variantW(p, v, depth) {
    if (!p || !v || (depth || 0) > 2) return null;
    if (U.num(v.wAvg) > 0) { const a = U.num(v.wAvg); return { avg: a, min: U.num(v.wMin) > 0 ? U.num(v.wMin) : a, max: U.num(v.wMax) > 0 ? U.num(v.wMax) : a, src: 'fiche' }; }
    if (v.mode === 'gram' && U.num(v.value) > 0) { const g = U.num(v.value); return { avg: g, min: g, max: g, src: 'poids' }; }
    if (v.parentId && U.num(v.packQty) >= 2) {
      const par = (p.variants || []).find(x => x.id === v.parentId), w = this.variantW(p, par, (depth || 0) + 1), n = U.num(v.packQty);
      if (w) return { avg: w.avg * n, min: w.min * n, max: w.max * n, src: 'lot' };
    }
    const pc = typeof Achats !== 'undefined' ? Achats.avgPieceG(p.id) : 0;
    if (pc > 0 && v.mode !== 'vrac') { const n = v.mode === 'piece' && U.num(v.value) > 0 ? U.num(v.value) : 1; return { avg: pc * n, min: pc * n * 0.85, max: pc * n * 1.15, src: 'tri' }; }
    return null;
  },

  /* ═══ Suivi Boxtal (2026-12-12) ═══
     Référence d'envoi probable parmi les champs Boxtal de la commande du site ([{k, v}]) : une valeur courte, sans espace, sur une clé qui parle
     de suivi / envoi / référence. Antho la corrige à la main dans la fiche vente si besoin. */
  boxtalPick(list) {
    const ok = (list || []).filter(m => m && /^[A-Za-z0-9._:-]{3,80}$/.test(String(m.v || '').trim()));
    const best = ok.find(m => /shipping.?order|shipment.?ref|tracking|reference|ref\b/i.test(m.k)) || ok[0];
    return best ? String(best.v).trim() : '';
  },
  /* N° de colis Mondial Relay saisi ou collé (2026-12-27) : espaces retirés ; lien de suivi collé → son numéro */
  colisNum(val) {
    const v = String(val || '').trim(), m = /^https?:/i.test(v) && v.match(/[?&](?:exp|numeroExpedition)=(\d{8,12})(?!\d)/i);
    return m ? m[1] : v.replace(/\s+/g, '');
  },
  colisUrl(num) { return /^\d{8}$/.test(String(num || '')) ? `https://www.mondialrelay.fr/suivi-de-colis?codeMarque=M1&numeroExpedition=${num}&language=FR` : ''; }
};
