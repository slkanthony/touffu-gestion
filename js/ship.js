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
    const ok = (list || []).filter(m => m && this.refOk(String(m.v || '').trim()));
    const best = ok.find(m => /shipping.?order|shipment.?ref|tracking|reference|ref\b/i.test(m.k)) || ok[0];
    return best ? String(best.v).trim() : '';
  },
  refOk(ref) { return /^[A-Za-z0-9._:-]{3,80}$/.test(String(ref || '')); },
  /* Réponse brute de l'API Boxtal (forme tolérante : l'API peut renvoyer { content: … }, un tableau de colis, des « events » ou « trackingEvents »…)
     → { status, refs: [{ref, url}], events: [{ts, label, status}] } avec les événements du plus récent au plus ancien. */
  trackNorm(raw) {
    const out = { status: '', refs: [], events: [] };
    const seen = new Set();
    const str = v => (typeof v === 'string' || typeof v === 'number') ? String(v).trim() : '';
    const walk = (n, depth) => {
      if (!n || depth > 6) return;
      if (Array.isArray(n)) { n.forEach(x => walk(x, depth + 1)); return; }
      if (typeof n !== 'object') return;
      const ts = str(n.date || n.timestamp || n.occurredAt || n.eventDate || n.dateTime || n.createdAt);
      const label = str(n.label || n.message || n.description || n.statusLabel || n.name);
      const code = str(n.status || n.code || n.state || n.statusCode);
      if (ts && (label || code) && !Array.isArray(n.events) && !Array.isArray(n.trackingEvents)) {
        const key = ts + '|' + label + '|' + code;
        if (!seen.has(key)) { seen.add(key); out.events.push({ ts, label: label || code, status: code }); }
      }
      const ref = str(n.trackingNumber || n.parcelReference || n.reference || n.parcelId || n.packageId), url = str(n.trackingUrl || n.packageTrackingUrl || n.parcelTrackingUrl || n.url);
      if ((ref || url) && !out.refs.some(r => r.ref === ref && r.url === url)) out.refs.push({ ref, url });
      for (const k of Object.keys(n)) { if (n[k] && typeof n[k] === 'object') walk(n[k], depth + 1); }
    };
    walk(raw, 0);
    out.events.sort((a, b) => (Date.parse(b.ts) || 0) - (Date.parse(a.ts) || 0));
    out.refs = out.refs.filter(r => r.ref || r.url);
    out.status = out.events.length ? (out.events[0].label || out.events[0].status) : '';
    return out;
  },
  /* Même réponse brute → envois au format du site ([{ ref, colis: [{ ref, url, etapes }] }], voir WooCmd.trackNorm) : le suivi d'une expédition
     directe s'affiche dans le même bloc que celui d'une commande (2026-12-27). Un colis par n° de suivi ; [] si Boxtal n'a encore rien. */
  trackEnvois(ref, raw) {
    const body = raw && raw.content !== undefined ? raw.content : raw, colis = [];
    (Array.isArray(body) ? body : [body]).forEach(x => {
      const t = this.trackNorm(x), r = t.refs.find(y => y.ref) || t.refs[0] || { ref: '', url: '' };
      if (!t.refs.length && !t.events.length) return;
      let c = colis.find(y => y.ref === r.ref);
      if (!c) colis.push(c = { ref: r.ref, url: '', etapes: [] });
      c.url = c.url || (t.refs.find(y => y.url) || {}).url || '';
      c.etapes.push(...t.events.map(e => ({ date: e.ts, label: e.label })));
    });
    return colis.length ? [{ ref, colis }] : [];
  }
};
