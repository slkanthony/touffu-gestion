/* ============================================================
   VENTES & SORTIES DE STOCK — terminal guidé
   Sert à déclarer une sortie de stock : vente du site, commande,
   marché, ou ajustement. Sélection guidée avec filtres rapides
   dynamiques (poids / dim. / taille / autres) construits à partir
   du stock réellement disponible, et champs Produit/Catégorie en
   autocomplete. FEFO : à défaut de lot choisi, le plus proche de
   la DLUO part d'abord. Chaque sortie est annulable (re-crédite
   le stock) ; "Restaurer Tout" annule toutes les sorties actives.
   ============================================================ */
const Ventes = {
  source: 'event',   // 'general' (site/boutique) | 'event' (marché) — événement par défaut, comme l'ancienne appli
  q: '', qOpen: false, qFreshOpen: false,
  catQ: '', cat: 'all', catOpen: false, catFreshOpen: false, custOpen: false, custFresh: false,
  variant: 'all',
  selKey: '', lotId: '', qty: 1,
  consoId: '', consoQty: 1,
  cart: [],
  _pro: false,         // le ticket vient d'un devis pro (prix remisés) → sale.pro
  _basketId: null,     // panier en attente d'où vient le ticket en cours (supprimé de la liste à la validation)
  _basketOthers: [],   // autres versions du même devis à supprimer aussi à la validation (choix d'Antho à « Envoyer en vente »)
  _fromComposer: false, // le ticket vient du panier composé (vidé à la validation)
  customerName: '',
  // Historique des sorties : filtres (persistés), pagination, dépliage, sélection (2026-09-29)
  histF: { period: 'year', from: '', to: '', src: 'all', origin: 'all', q: '', sort: 'date', dir: 'desc', page: 1 },
  _histOpen: {}, _histSel: {}, _pendingDel: null,
  retourOpen: false,   // panneau "Retour d'événement" (import CSV SumUp) ouvert ?
  retourData: null,    // données analysées de l'import en attente de validation
  retourDeduct: true,  // coché par défaut = déduire le stock ; décoché = import HISTORIQUE (stats sans toucher au stock)
  cashQ: '', cashOpen: false, cashSelKey: '', cashQty: 1, cashPrice: '', // saisie d'une vente en liquide dans le retour
  cashFType: 'all', cashFVariant: 'all', // filtres rapides (type/poids/dim/taille) de la recherche produit "vente en liquide" — partagés entre les 2 endroits où elle apparaît (jamais affichés en même temps)
  retourConsoId: '', retourConsoQty: 1, // saisie des consommables (sacs…) utilisés pendant l'événement
  kind: 'M',           // 'M' mastication (défaut) | 'A' accessoires — bascule le sélecteur de produit à sortir
  accWidth: 'all',     // filtre largeur de sangle en mode Accessoires
  balOn: true,   // déduire l'avoir / ajouter la dette du client (fiche client)
  thanksOn: true,   // case « carte de remerciement incluse » du ticket (cochée par défaut ; remise à true après chaque vente)
  discCode: '', _discAuto: false, _discFor: '',   // code de la réduction (info), remplie par la fiche client (_discAuto) ; _discFor = dernier client traité
  discOn: false, discPct: 5,   // réduction sur le ticket (clients partenaires…), 5 % par défaut, modifiable
  editTicketId: '', ticketConsoId: '', ticketConsoQty: 1,
  edRepl: -1, edKey: '', edQ: '', edOpen: false, edQty: 1, edPrice: '', edLotId: '', // « Modifier la vente » : ajout / remplacement d'un produit sur une vente déjà enregistrée
  ticketCashQ: '', ticketCashOpen: false, ticketCashSelKey: '', ticketCashQty: 1, ticketCashPrice: '', // vente en liquide ajoutée après coup sur un ticket événement déjà validé
  todoOpen: false, todoFilter: 'all', todoShowDone: false, _tt: {}, _todoBanner: null, _memOpen: false, // page « 🧩 Articles à traiter » // édition d'un ticket d'événement déjà validé (frais de stand + consommables)

  units() {
    const out = [];
    Store.state.stockM.forEach(p => p.variants.forEach(v => {
      if (v.mode === 'vrac') return;
      if (Stock.isVirtual(p, v)) {
        const vq = Stock.virtualQty(p, v);
        out.push({ key: 'M|' + p.id + '|' + v.id, kind: 'M', mode: 'piece', pId: p.id, vId: v.id, name: p.name, label: Pricing.labelVariant(v), type: p.meatType || 'Autre', sku: v.sku || '', value: v.value, price: U.num(v.priceTTC), availG: vq.g, availE: vq.e, lots: [], vLots: vq.n });
        return;
      }
      const availG = v.lots.reduce((a, l) => a + U.num(l.qtyGeneral), 0);
      const availE = v.lots.reduce((a, l) => a + U.num(l.qtyEvent), 0);
      const lots = v.lots.map(l => ({ id: l.id, lotNumber: l.lotNumber, dluo: l.dluo, qtyG: U.num(l.qtyGeneral), qtyE: U.num(l.qtyEvent) }));
      out.push({ key: 'M|' + p.id + '|' + v.id, kind: 'M', mode: v.mode || 'size', pId: p.id, vId: v.id, name: p.name, label: Pricing.labelVariant(v), type: p.meatType || 'Autre', sku: v.sku || '', value: v.value, price: U.num(v.priceTTC), availG, availE, lots });
    }));
    Store.state.catalogA.forEach(a => {
      const width = a.mainWidth || (Array.isArray(a.strapWidths) && a.strapWidths[0]) || '';
      // famille (type + largeur : « Longe 20mm ») et libellé de la déclinaison (« 5 m », « L ») : utilisés par Synchro pour ranger les accessoires comme dans SumUp
      const len = Accessoires._lenOf(a), vlabel = a.sizeLabel ? String(a.sizeLabel) : len > 0 ? U.qty(len) + 'm' : '';
      out.push({ key: 'A|' + a.id, kind: 'A', mode: 'acc', pId: a.id, vId: '', name: a.name, label: a.category || '', type: a.category || 'Accessoire', width, sku: a.sku || '', price: Pricing.accCalc(a).priceTTC, availG: U.num(a.stockGeneral), availE: U.num(a.stockEvent), lots: [],
        gid: a.groupId || '', gname: a.groupName || '', vlabel, sized: !!a.sizeLabel, srank: Accessoires._sizeRank(a), len, perso: Accessoires._persoRank(a) });
    });
    return out.sort((a, b) => {
      const key = U.sortFr(a.type + a.name, b.type + b.name);
      return key || this._labelCmp(a.label, b.label);
    });
  },
  /* Tri « naturel » d'une étiquette de variante (poids/dim/taille), pour classer les variantes
     d'un même produit dans l'ordre logique (S < M < L…) plutôt qu'alphabétique (L, M, S, XL, XS,
     XXL) — demande d'Antho, plus facile à repérer dans une liste de recherche (fromage à
     croquer S/M/L/XL/XS/XXL…). Même patron de reconnaissance que classifyBuckets. */
  _labelCmp(a, b) { return U.sortFr(a, b); },   // tri « alphabétique puis taille » commun à toute l'appli (U.sortFr gère poids, dimensions et S/M/L)
  avail(u) { return this.source === 'event' ? u.availE : u.availG; },
  lotQty(l) { return this.source === 'event' ? l.qtyE : l.qtyG; },
  lotQtyS(l, src) { return (src || this.source) === 'event' ? l.qtyE : l.qtyG; },

  match(u) {
    // Le produit déjà sélectionné reste "match" même si le texte affiché (avec
    // son " · variante ") ne correspond plus littéralement au filtre de recherche.
    if (this.selKey && u.key === this.selKey) return true;
    // Le sélecteur est basculé par le bouton Mastication / Accessoires (this.kind).
    const wantKind = this.kind === 'A' ? 'A' : 'M';
    if (u.kind !== wantKind) return false;
    // Mastication : une ligne à dispo 0 dans le stock concerné n'est pas affichée (périssable,
    // lots/DLUO, on ne veut pas survendre). Accessoires : TOUJOURS affichés même à 0 — ils sont
    // souvent faits à la commande (pas de stock fini d'avance), et leur coût est calculé depuis
    // le template (matières + main d'œuvre + UV), donc la marge reste juste même sans stock.
    if (wantKind !== 'A' && this.avail(u) <= 0) return false;
    return (this.cat === 'all' || u.type === this.cat) &&
      (wantKind !== 'A' || this.accWidth === 'all' || u.width === this.accWidth) &&
      (this.variant === 'all' || u.label === this.variant) &&
      // qFreshOpen : le champ vient d'être rouvert (clic) sans que rien n'ait été retapé —
      // on montre tout, plutôt que de filtrer sur le texte de l'ancienne sélection (voir setQ).
      (this.qFreshOpen || !this.q || U.has(u.name + ' ' + u.label + ' ' + u.sku, this.q));
  },

  /* Classement des étiquettes de variantes en 4 familles pour les filtres rapides */
  classifyBuckets(labels) {
    const weightRe = /^(\d+(?:[.,]\d+)?)\s*(g|kg|mg)$/i;
    const dimRe = /^(\d+(?:[.,]\d+)?)\s*(cm|mm|m)$/i;
    const sizeRe = /^(XXS|XS|S|M|L|XL|XXL|3XL|4XL|5XL)$/i;
    const weights = [], dims = [], sizes = [], others = [];
    [...new Set(labels)].filter(Boolean).forEach(l => {
      const s = String(l).trim();
      if (weightRe.test(s)) weights.push(s);
      else if (dimRe.test(s)) dims.push(s);
      else if (sizeRe.test(s)) sizes.push(s);
      else others.push(s);
    });
    const numSort = re => (a, b) => parseFloat(String(a).match(re)[1].replace(',', '.')) - parseFloat(String(b).match(re)[1].replace(',', '.'));
    weights.sort(numSort(weightRe));
    dims.sort(numSort(dimRe));
    sizes.sort((a, b) => Stock.SIZE_ORDER.indexOf(a.toUpperCase()) - Stock.SIZE_ORDER.indexOf(b.toUpperCase()));
    others.sort(U.sortFr);
    return { weights, dims, sizes, others };
  },

  /* ── Ticket en cours mémorisé sur cet appareil (Antho 2026-10-13) : un F5 / une coupure ne fait plus perdre le panier envoyé en vente
     ni les lots déjà choisis. Effacé dès que le ticket est vide (validé ou vidé). Jamais envoyé à Supabase. ── */
  _DRAFT_KEY: 'touffu_ticketDraft',
  _DRAFT_FIELDS: ['source', 'kind', 'cart', '_pro', '_basketId', '_basketOthers', '_fromComposer', 'customerName', 'balOn', 'thanksOn', 'discOn', 'discPct', 'discCode', '_discAuto', '_discFor', '_devisNo', '_woo'],
  _saveDraft() {
    try {
      if (!this.cart.length) { localStorage.removeItem(this._DRAFT_KEY); return; }
      const d = { ts: Date.now() }; this._DRAFT_FIELDS.forEach(k => { d[k] = this[k]; });
      localStorage.setItem(this._DRAFT_KEY, JSON.stringify(d));
    } catch (e) { /* stockage indisponible : sans conséquence */ }
  },
  _restoreDraft() {
    try {
      if (this.cart.length) return;
      const raw = localStorage.getItem(this._DRAFT_KEY); if (!raw) return;
      const d = JSON.parse(raw);
      if (!d || !Array.isArray(d.cart) || !d.cart.length || Date.now() - U.num(d.ts) > 7 * 86400000) { localStorage.removeItem(this._DRAFT_KEY); return; }
      // lignes dont le produit n'existe plus : ignorées ; lot disparu : à rechoisir
      const cart = d.cart.filter(l => l.kind === 'A' ? (Store.state.catalogA || []).some(a => a.id === l.pId) : (Store.state.stockM || []).some(p => p.id === l.pId && (p.variants || []).some(v => v.id === l.vId))).map(l => {
        if (l.kind === 'A' || !l.lotId) return l;
        const v = Store.state.stockM.find(p => p.id === l.pId).variants.find(x => x.id === l.vId);
        return (v.lots || []).some(x => x.id === l.lotId) ? l : { ...l, lotId: '', lotLabel: '', needLot: true };
      });
      if (!cart.length) { localStorage.removeItem(this._DRAFT_KEY); return; }
      this._DRAFT_FIELDS.forEach(k => { if (d[k] !== undefined) this[k] = d[k]; });
      this.cart = cart; this._draftRestored = true;
    } catch (e) { console.error(e); }
  },

  render() {
    this._saveDraft();
    if (this._draftRestored) { this._draftRestored = false; U.toast('Ticket de vente en cours retrouvé : lots déjà choisis conservés.'); }
    if (this.editTicketId) { this.renderTicketEditor(); return; }
    if (this.todoOpen) { this.renderTodo(); return; }
    const units = this.units();
    const wantKind = this.kind === 'A' ? 'A' : 'M';
    // Catégories proposées = celles du type sélectionné uniquement (viandes pour la mastication,
    // catégories d'accessoire pour les accessoires — pas de mélange).
    const types = [...new Set(units.filter(u => u.kind === wantKind).map(u => u.type))].sort(U.sortFr);
    const accWidths = [...new Set(units.filter(u => u.kind === 'A' && u.width).map(u => u.width))].sort(U.sortFr);
    // Les filtres rapides poids/dim/taille ne concernent que la mastication → ne classer que ses libellés
    // (sinon les catégories d'accessoire — Laisse, Collier… — polluent le menu « Autres »).
    const buckets = this.classifyBuckets(units.filter(u => u.kind === 'M').map(u => u.label));
    if (this.variant !== 'all' && !units.some(u => u.label === this.variant)) this.variant = 'all';

    const filtered = units.filter(u => this.match(u));
    if (this.selKey && !filtered.some(u => u.key === this.selKey)) this.selKey = '';
    const sel = units.find(u => u.key === this.selKey) || null;

    // suggestions autocomplete catégorie (catFreshOpen : réouverture par clic, on montre tout — voir setCatQ)
    const catSuggestions = this.catOpen ? types.filter(t => this.catFreshOpen || !this.catQ || U.has(t, this.catQ)).slice(0, 20) : [];
    // suggestions autocomplete produit (déjà filtré par cat/variante/q)
    const prodSuggestions = this.qOpen ? filtered.slice(0, 30) : [];

    let lotSelect = '';
    if (sel && sel.kind === 'M' && sel.vLots) {
      lotSelect = `<div class="fg"><label>Stock</label><div class="muted" style="padding:9px 11px;border:1px solid var(--input-border);border-radius:9px;">Lot de ${sel.vLots} sans stock propre : pris sur la variante principale (DLUO la plus courte d'abord) · <b>${U.qty(this.avail(sel))}</b> lot(s) dispo</div></div>`;
    } else if (sel && sel.kind === 'M') {
      // Seuls les lots avec du stock réel dans le stock concerné sont listés — un lot à 0 dispo
      // (ex: tout au général alors qu'on vend en événement) n'a rien à faire dans la liste, sur
      // demande explicite d'Antho. Le garde-fou pour "je me trompe" reste l'alerte péremption
      // (pickLot, si on choisit un lot dispo moins urgent qu'un autre) et l'alerte stock
      // insuffisant (addLine, si la quantité demandée dépasse ce que CE lot a de dispo) —
      // toutes deux confirmables, jamais bloquantes.
      const lots = sel.lots.filter(l => this.lotQty(l) > 0).sort((a, b) => (a.dluo || '9999').localeCompare(b.dluo || '9999'));
      // Un seul lot en stock → présélectionné (gain de temps). Plusieurs lots → RIEN de présélectionné : on doit choisir
      // (et vérifier le n° de lot qu'on a en main) — sinon risque de valider le mauvais sans y penser.
      if (!lots.some(l => l.id === this.lotId)) this.lotId = lots.length === 1 ? lots[0].id : '';
      lotSelect = `<div class="fg"><label>Lot (plus proche DLUO d'abord)</label>
        ${lots.length ? U.customSelect({ value: this.lotId, options: (lots.length > 1 ? [{v:'', l:'— choisis le lot (vérifie le n° en main) —'}] : []).concat(lots.map(l => ({v:l.id, l:(l.lotNumber||'sans n°')+' · '+(l.dluo?U.frDate(l.dluo):'sans DLUO')+' · dispo '+U.qty(this.lotQty(l))}))), onPick: 'Ventes.pickLot' })
        : '<div class="muted" style="padding:9px 11px;border:1px solid var(--input-border);border-radius:9px;">Aucun lot en stock '+(this.source === 'event' ? 'événement' : 'général')+'</div>'}
        </div>`;
    }

    App.mount(`
      <div class="view-title" style="justify-content:space-between;align-items:flex-start;gap:12px;"><div><h1>Ventes</h1><span class="sub">déclare une sortie · le stock se met à jour</span></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">${this.todoCount() ? `<button class="btn-ghost" style="white-space:nowrap;" onclick="Ventes.openTodo()">🧩 À traiter (${this.todoCount()})</button>` : ''}
        <button class="btn-cta" style="flex:0 0 auto;white-space:nowrap;" onclick="Ventes.toggleRetour()">${this.retourOpen ? '← Vente manuelle' : '📥 Retour d\'événement'}</button></div></div>

      ${this.retourOpen ? this.retourPanel() : `
      <div class="seg-stack">
        ${U.seg([{ l: '🥩 Mastication', on: this.kind === 'M', js: "Ventes.setKind('M')" }, { l: '🦮 Accessoires', on: this.kind === 'A', js: "Ventes.setKind('A')" }], { full: true, label: 'Type de produit' })}
        ${U.seg([{ l: '🏬 Vente Général', on: this.source === 'general', js: "Ventes.setSource('general')" }, { l: '🎪 Vente Événement', on: this.source === 'event', js: "Ventes.setSource('event')" }], { full: true, label: 'Stock utilisé' })}
      </div>

      <div class="card">
        <h2>➕ Sélectionner ${this.kind === 'A' ? 'un accessoire' : 'un produit'} à sortir</h2>
        <div class="fg"><label>Catégorie / type</label>
          ${U.autocomplete({ id: 'v_cat', value: this.catQ, placeholder: 'toutes catégories…', options: catSuggestions, open: this.catOpen, onInput: 'Ventes.setCatQ', onPick: 'Ventes.pickCat', onClose: 'Ventes.closeCatMenu' })}
        </div>
        ${this.kind === 'A' ? (accWidths.length ? `<div class="fg"><label>Largeur de sangle (optionnel)</label>
          ${U.customSelect({ value: this.accWidth === 'all' ? '' : this.accWidth, options: [{v:'',l:'📏 Largeur — toutes'}].concat(accWidths.map(w => ({v:w,l:w}))), onPick: 'Ventes._setAccWidth' })}
        </div>` : '') : `<div class="fg"><label>Filtres rapides (optionnel)</label>
          <div class="grid c4">
            ${U.customSelect({ value: buckets.weights.includes(this.variant) ? this.variant : '', options: [{v:'',l:'⚖️ Poids — tous'}].concat(buckets.weights.map(w => ({v:w,l:w}))), onPick: 'Ventes._setVariant' })}
            ${U.customSelect({ value: buckets.dims.includes(this.variant) ? this.variant : '', options: [{v:'',l:'📏 Dim. — tous'}].concat(buckets.dims.map(w => ({v:w,l:w}))), onPick: 'Ventes._setVariant' })}
            ${U.customSelect({ value: buckets.sizes.includes(this.variant) ? this.variant : '', options: [{v:'',l:'📐 Taille — tous'}].concat(buckets.sizes.map(w => ({v:w,l:w}))), onPick: 'Ventes._setVariant' })}
            ${U.customSelect({ value: buckets.others.includes(this.variant) ? this.variant : '', options: [{v:'',l:'🔢 Autres — tous'}].concat(buckets.others.map(w => ({v:w,l:w}))), onPick: 'Ventes._setVariant' })}
          </div>
        </div>`}
        <div class="fg" data-onclose="Ventes.closeQMenu"><label>Produit (${filtered.length})</label>
          ${U.autocomplete({ id: 'v_prod', value: this.q, placeholder: 'tape ou choisis dans la liste…', options: [], open: false, onInput: 'Ventes.setQ', onPick: 'Ventes.pickProduct' })}
          ${this.qOpen && prodSuggestions.length ? `<div class="ac-list" style="position:static;margin-top:4px;">${prodSuggestions.map(u => `<div class="ac-item pp-row" onmousedown="event.preventDefault();Ventes.pickProduct('${u.key}')"><span class="pp-a">${U.esc(u.name)}${u.label ? ` <span class="pp-v">${U.esc(u.label)}</span>` : ''}</span><span class="pp-b">dispo ${U.qty(this.avail(u))}</span><span class="pp-c">${U.eur(u.price)}</span></div>`).join('')}</div>` : ''}
        </div>
        ${sel ? `<div class="grid c2">
          ${sel.kind === 'M' ? lotSelect : `<div class="fg"><label>Disponible</label><input disabled value="${U.qty(this.avail(sel))} pièce(s)"></div>`}
          <div class="fg"><label>${sel.vLots ? `Nombre de lots de ${sel.vLots}` : 'Quantité'}</label><input id="v_qty" type="number" step="1" min="1" value="${this.qty || 1}" onchange="Ventes.qty=Math.max(1,Math.round(U.num(this.value)))"></div>
        </div>
        <span class="muted">${U.esc(sel.name)}${sel.label ? ' · ' + U.esc(sel.label) : ''} — ${U.eur(sel.price)} — dispo ${U.qty(this.avail(sel))}</span>`
        : `<p class="muted">${filtered.length === 0 ? 'Aucun produit pour ce filtre — vérifie le stock concerné (général / événement) ou tes filtres.' : 'Tape un nom ou choisis un produit ci-dessus.'}</p>`}
      </div>

      ${this.consoSection()}

      ${sel || this.consoId ? `<div style="text-align:center;margin:12px 0;">
        <button class="btn-cta" style="min-width:260px;" onclick="Ventes.addLine()">Ajouter au ticket</button>
      </div>` : ''}

      ${this.cart.length ? this.ticketCard() : ''}
      `}

      <div class="card">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
          <h2 class="mb0">🧾 Historique des sorties</h2>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <button class="btn-ghost btn-sm" title="Exporte les ventes affichées par les filtres" onclick="Ventes.exportSales()">⬇️ Exporter (CSV)</button>
            <button class="btn-danger btn-sm" onclick="Ventes.restoreAll()">↩️ Restaurer Tout</button>
          </div>
        </div>
        ${this.historyTable()}
      </div>`);
  },

  setSource(s) { this.source = s; this.lotId = ''; this.render(); },
  setKind(k) { this.kind = (k === 'A' ? 'A' : 'M'); this.selKey = ''; this.cat = 'all'; this.catQ = ''; this.catFreshOpen = false; this.variant = 'all'; this.accWidth = 'all'; this.q = ''; this.qFreshOpen = false; this.lotId = ''; this.render(); },
  _setAccWidth(w) { this.accWidth = w || 'all'; this.selKey = ''; this.render(); },
  _setVariant(v) { this.variant = v || 'all'; this.selKey = ''; this.render(); },
  _setConso(v) { this.consoId = v; this.render(); },

  /* setQ/setCatQ sont appelés à la fois par la frappe (oninput) ET par le simple clic pour
     rouvrir le champ (onfocus, voir U.autocomplete) — avec la MÊME valeur (celle déjà affichée)
     dans ce 2e cas. Sans distinction, rouvrir un champ déjà rempli (produit/catégorie déjà
     choisi) effaçait aussitôt la sélection (selKey/cat) et ne proposait plus que l'élément déjà
     choisi (filtré sur son propre texte) — impossible de choisir autre chose sans tout effacer à
     la main. On détecte cette réouverture « à l'identique » (champ fermé + texte inchangé) pour
     juste montrer toute la liste sans toucher à la sélection en cours ; un VRAI changement de
     texte (frappe) redevient normal dès le caractère suivant. */
  setQ(v) {
    const freshOpen = !this.qOpen && v === this.q;
    this.qFreshOpen = freshOpen;
    this.catOpen = false; this.catFreshOpen = false;   // un seul menu ouvert à la fois (et pas de re-rendu qui ferait perdre le focus au 1er clic)
    this.q = v; this.qOpen = true;
    if (!freshOpen) this.selKey = '';
    this.render();
  },
  setCatQ(v) {
    const freshOpen = !this.catOpen && v === this.catQ;
    this.catFreshOpen = freshOpen;
    this.qOpen = false; this.qFreshOpen = false;
    this.catQ = v; this.catOpen = true;
    if (!freshOpen) {
      const types = [...new Set(this.units().map(u => u.type))];
      const exact = types.find(t => t.toLowerCase() === v.trim().toLowerCase());
      this.cat = v.trim() === '' ? 'all' : (exact || 'all');
      this.selKey = '';
    }
    this.render();
  },
  pickCat(t) { this.catQ = t; this.cat = t; this.catOpen = false; this.catFreshOpen = false; this.selKey = ''; this.render(); },
  // Fermeture au blur (voir U.autocomplete) — un mousedown sur une suggestion empêche
  // le blur de se déclencher avant le pick, donc pas de conflit avec closeCatMenu/closeQMenu.
  closeCatMenu() { if (this.catOpen) { this.catOpen = false; this.catFreshOpen = false; this.render(); } },
  /* Client du ticket : menu de suggestions (clients de la fiche Clients + noms déjà vus dans les ventes), recherche par mots comme partout.
     Tant que le champ est rempli par un nom qu'on vient de choisir, un clic dans le champ montre toute la liste (custFresh). */
  _custSuggestions() {
    const seen = new Set();
    return Clients.names().map(n => Clients.show(n)).filter(n => n && !seen.has(n) && seen.add(n))
      .filter(n => this.custFresh || !this.customerName || U.has(n, this.customerName)).slice(0, 20);
  },
  setCust(v) {
    this.custFresh = !this.custOpen && v === (this.customerName || '');
    this.customerName = v; this.custOpen = true;
    this.render();
  },
  /* Réduction habituelle de la fiche client → remplit le ticket (une seule fois par client choisi ; modifiable ensuite) */
  _clientDisc(name) {
    const key = Clients.key(name); if (key === this._discFor) return; this._discFor = key;
    const d = Clients.discountOf(name);
    if (d) { this.discOn = true; this.discPct = d.pct; this.discCode = d.code; this._discAuto = true; U.toast(`🏷️ Réduction habituelle de ${U.qty(d.pct)} %${d.code ? ' (code ' + d.code + ')' : ''} appliquée.`); }
    else if (this._discAuto) { this.discOn = false; this.discCode = ''; this._discAuto = false; }
  },
  pickCust(n) { this.customerName = n; this.custOpen = false; this.custFresh = false; this._clientDisc(n); this.render(); },
  closeCustMenu() { if (this.custOpen) { this.custOpen = false; this.custFresh = false; if (Clients.find(this.customerName)) this._clientDisc(this.customerName); this.render(); } },
  closeQMenu() { if (this.qOpen) { this.qOpen = false; this.qFreshOpen = false; this.render(); } },

  pickProduct(key) {
    const u = this.units().find(x => x.key === key);
    this.selKey = key; this.q = u ? u.name + (u.label ? ' · ' + u.label : '') : this.q;
    this.qOpen = false; this.qFreshOpen = false; this.lotId = ''; this.qty = 1; this.render();
  },

  /* Alerte péremption FEFO : si l'utilisateur choisit manuellement un lot alors qu'un autre,
     disponible dans le même stock (gén./évén.), a une DLUO plus proche, on prévient avant
     de valider le changement — reproduit le comportement de l'ancienne appli. */
  pickLot(lotId) {
    const u = this.units().find(x => x.key === this.selKey);
    if (!u || u.kind !== 'M') { this.lotId = lotId; this.render(); return; }
    const lots = u.lots.filter(l => this.lotQty(l) > 0).sort((a, b) => (a.dluo || '9999').localeCompare(b.dluo || '9999'));
    const suggested = lots[0];
    const picked = u.lots.find(l => l.id === lotId);
    if (suggested && picked && suggested.id !== picked.id && (suggested.dluo || '9999') < (picked.dluo || '9999')) {
      U.modal({
        title: '⚠️ Attention Péremption',
        okLabel: 'Confirmer',
        body: `<p>Un lot avec une date de péremption plus courte est disponible en Stock ${this.source === 'event' ? 'Événement' : 'Général'}.</p>
          <p>Lot actuel : <b>${U.esc(picked.lotNumber || 'sans n°')}</b> (${picked.dluo ? U.frDate(picked.dluo) : 'sans DLUO'})<br>
          Lot suggéré : <b>${U.esc(suggested.lotNumber || 'sans n°')}</b> (${suggested.dluo ? U.frDate(suggested.dluo) : 'sans DLUO'})<br>
          Stock dispo : <b>${U.qty(this.lotQty(suggested))}</b></p>
          <p>Voulez-vous continuer avec le lot sélectionné ?</p>`,
        onOk: () => { this.lotId = lotId; U.closeModal(); this.render(); },
        onCancel: () => { this.render(); }
      });
    } else {
      this.lotId = lotId; this.render();
    }
  },

  addLine() {
    // Alerte intolérance : le client choisi a un chien qui évite / est allergique à ce produit (jamais bloquant).
    const u0 = this.units().find(x => x.key === this.selKey);
    const cf = u0 ? Clients.conflicts(this.customerName, u0) : [];
    if (cf.length) {
      U.ask({ title: '⚠️ Allergie / intolérance', okLabel: 'Ajouter quand même', cancelLabel: 'Annuler', danger: true,
        html: `<p><b>${U.esc(u0.name)}</b> ${u0.label ? '(' + U.esc(u0.label) + ') ' : ''}pose problème pour un chien de <b>${U.esc(Clients.show(this.customerName))}</b> :</p><ul>${cf.map(x => `<li>${U.esc(x)}</li>`).join('')}</ul>` })
        .then(ok => { if (ok) this._addLineCore(); });
      return;
    }
    this._addLineCore();
  },
  _addLineCore() {
    const u = this.units().find(x => x.key === this.selKey);
    if (!u && !this.consoId) { U.toast('Choisis un produit ou un consommable.', true); return; }
    if (!u && this.consoId) { if (this._pushConsoIfSelected()) { this.render(); U.toast('Ajouté au ticket.'); } return; }
    let qty = Math.round(U.num(this.qty) || U.numVal('v_qty'));
    if (qty <= 0) { U.toast('Quantité invalide.', true); return; }
    if (u.kind === 'M' && u.vLots) {
      // Lot sans stock propre : pris sur la variante principale (DLUO la plus courte d'abord) à la validation.
      const lbl = 'pris sur la variante principale';
      if (this.avail(u) < qty) {
        U.modal({ title: '⚠️ Stock insuffisant', okLabel: 'Ajouter quand même',
          body: `<p>Il ne reste que <b>${U.qty(this.avail(u))}</b> lot(s) de ${u.vLots} en stock ${this.source === 'event' ? 'événement' : 'général'} — tu en sors <b>${U.qty(qty)}</b>.</p><p>Continuer quand même ?</p>`,
          onOk: () => { U.closeModal(); this._pushLine(u, qty, '', lbl); } });
        return;
      }
      this._pushLine(u, qty, '', lbl); return;
    }
    if (u.kind === 'M') {
      let lotId = this.lotId;
      if (!lotId) {
        const avail = u.lots.filter(l => this.lotQty(l) > 0);
        if (avail.length > 1) { U.toast('Choisis le lot : vérifie le n° de lot / la DLUO du produit que tu as en main.', true); return; }
        lotId = (avail[0] || u.lots[0])?.id || '';
      }
      const lot = u.lots.find(l => l.id === lotId);
      if (!lot) { U.toast('Aucun lot pour cette variante.', true); return; }
      const lotLabel = (lot.lotNumber || 'sans n°') + (lot.dluo ? ' · ' + U.frDate(lot.dluo) : '');
      if (this.lotQty(lot) < qty) {
        // Pas de blocage strict : Antho garde la main pour vendre sur un lot que la fiche dit
        // insuffisant (produit retrouvé ailleurs, écart de saisie...) — juste prévenu avant.
        U.modal({
          title: '⚠️ Stock insuffisant sur ce lot',
          okLabel: 'Ajouter quand même',
          body: `<p>Le lot <b>${U.esc(lotLabel)}</b> n'a que <b>${U.qty(this.lotQty(lot))}</b> en stock ${this.source === 'event' ? 'événement' : 'général'} — tu es sur le point d'en sortir <b>${U.qty(qty)}</b>.</p>
            <p>Continuer quand même ?</p>`,
          onOk: () => { U.closeModal(); this._pushLine(u, qty, lotId, lotLabel); }
        });
        return;
      }
      this._pushLine(u, qty, lotId, lotLabel);
    } else if (u.kind === 'A' && this.avail(u) < qty) {
      // Accessoire fait à la commande : pas de blocage, juste un rappel (le stock fini est optionnel).
      U.modal({
        title: 'ℹ️ Accessoire — stock fini insuffisant',
        okLabel: 'Ajouter quand même',
        body: `<p><b>${U.esc(u.name)}</b> n'a que <b>${U.qty(this.avail(u))}</b> en stock ${this.source === 'event' ? 'événement' : 'général'}, tu en vends <b>${U.qty(qty)}</b>.</p>
          <p class="muted">Normal si tu le fabriques à la commande — la vente est enregistrée avec son coût de revient (matières + main d'œuvre + UV), le stock fini reste à 0.</p>`,
        onOk: () => { U.closeModal(); this._pushLine(u, qty, '', ''); }
      });
      return;
    }
    else if (this.avail(u) < qty) { U.toast(`Stock insuffisant : dispo ${U.qty(this.avail(u))}.`, true); return; }
    else { this._pushLine(u, qty, '', ''); }
  },

  _pushLine(u, qty, lotId, lotLabel) {
    const pk = u.vLots ? { vLots: u.vLots } : {};   // variante lot sans stock propre : converti en pièces à la validation
    this.cart.push({ key: u.key, kind: u.kind, pId: u.pId, vId: u.vId, lotId, lotLabel, name: u.name, label: u.label, sku: u.sku, price: u.price, qty, ...pk });
    this._pushConsoIfSelected();
    this.qty = 1; this.selKey = ''; this.q = ''; this.qFreshOpen = false; this.lotId = '';
    // Filtres remis à zéro pour choisir le prochain produit depuis une liste complète
    this.cat = 'all'; this.catQ = ''; this.catFreshOpen = false; this.variant = 'all'; this.accWidth = 'all';
    this.render();
    U.toast('Ajouté au ticket.');
  },

  _shipLabelConso() { const id = Store.state.settings.shipLabelConsoId; return id ? (Store.state.consumables.find(x => x.id === id) || null) : null; },   // étiquette d'envoi : ajoutée toute seule à chaque livraison (Réglages → Étiquette d'envoi)
  _thanksConso() { const id = Store.state.settings.thanksConsoId; return id ? (Store.state.consumables.find(x => x.id === id) || null) : null; },
  _pushConsoIfSelected() {
    if (!this.consoId) return false;
    const c = Store.state.consumables.find(x => x.id === this.consoId);
    if (!c) return false;
    const qty = U.num(this.consoQty) || U.numVal('v_conso_qty');
    if (qty <= 0) return false;
    if (U.num(c.qty) < qty) { U.toast(`Consommable "${c.name}" : stock insuffisant (dispo ${U.qty(c.qty)}).`, true); return false; }
    this.cart.push({ key: 'C|' + c.id, kind: 'C', pId: c.id, vId: '', lotId: '', lotLabel: '', name: c.name, label: (!c.unit || c.unit === 'pc') ? 'PCS' : c.unit, sku: '', price: 0, qty });
    this.consoId = ''; this.consoQty = 1;
    return true;
  },

  /* Consommables (cartons d'envoi, étiquettes...) consommés en même temps qu'une vente —
     sur demande d'Antho : un colis expédié utilise aussi du carton, à déduire du stock au
     moment de la vente plutôt que séparément dans Stock. Pas de prix (ce n'est pas vendu),
     pas de séparation gén./évén. (les consommables n'ont qu'un seul stock, contrairement
     à Mastication/Accessoires). */
  consoSection() {
    const avail = this._saleConsos(Store.state.consumables.filter(c => U.num(c.qty) > 0)).sort((a, b) => Ventes._consoCmp(a, b));
    return `<div class="card">
      <h2>📦 Consommable utilisé</h2>
      <div class="grid c2">
        <div class="fg"><label>Article</label>
          ${U.customSelect({ value: this.consoId, options: [{v:'',l:'— choisir —'}].concat(avail.map(c => ({v:c.id,l:Ventes._consoLabel(c)}))), onPick: 'Ventes._setConso', cls: 'conso-pick' })}
        </div>
        <div class="fg"><label>Quantité</label><input id="v_conso_qty" type="number" step="1" min="1" value="${this.consoQty || 1}" onchange="Ventes.consoQty=U.num(this.value)"></div>
      </div>
      ${!avail.length ? '<p class="muted">Aucun consommable en stock.</p>' : ''}
    </div>`;
  },

  /* Panier / devis en attente → ticket. Le lot choisi dans le panier (ex. bouton 🧺 de Péremptions) est repris s'il a du stock dans la source de la ligne ;
     sinon c'est toi qui choisis, ligne par ligne (le lot à la DLUO la plus courte est seulement suggéré). Rien n'est déduit ni compté en stats tant que
     le ticket n'est pas validé. */
  loadFromBasket(rec, lines) {
    this.source = lines.some(l => l.src === 'event') ? 'event' : 'general'; this.kind = 'M';
    this.cart = lines.map(({ u, qty, price, src, lotId, det }) => { const lot = lotId && !u.vLots ? (u.lots || []).find(l => l.id === lotId && this.lotQtyS(l, src) > 0) : null; return ({ key: u.key, kind: u.kind || 'M', pId: u.pId, vId: u.vId, lotId: lot ? lot.id : '', lotLabel: lot ? (lot.lotNumber || 'sans n°') + (lot.dluo ? ' · ' + U.frDate(lot.dluo) : '') : (u.vLots ? 'pris sur la variante principale' : ''), name: u.name, label: u.label, sku: u.sku, price, qty, src, needLot: u.kind !== 'A' && !u.vLots, ...(u.vLots ? { vLots: u.vLots } : {}), ...(det && det.length ? { det } : {}) }); });
    this._basketOthers = rec.others || []; this._fromComposer = !!rec.fromComposer;
    this._woo = rec.woo && !rec.woo.cancelled ? { id: rec.woo.id, number: rec.woo.number, boxtal: rec.woo.boxtal || [], avoir: U.num(rec.woo.avoir), ship: U.num(rec.livraison), delivery: rec.mode === 'clickcollect' ? 'clickcollect' : 'livraison',
      pay: /virement|bacs|transfer/i.test(rec.woo.payment || '') ? 'virement' : /esp[eè]ces|cash|cod/i.test(rec.woo.payment || '') ? 'cash' : 'stripe' } : null;   // commande du site (2026-12-09) : port réellement payé + n° de commande
    this.customerName = rec.name; this._basketId = rec.id; this._pro = rec.kind === 'pro'; this.balOn = rec.balOn !== false; this._devisNo = Devis.no(rec.dv);
    const rp = U.num(rec.reduction); this.discOn = rp > 0; if (rp > 0) this.discPct = rp; this.discCode = rec.reductionCode || ''; this._discAuto = false; this._discFor = Clients.key(rec.name);   // réduction (+ code) du panier → réduction du ticket
    this.retourOpen = false; this.todoOpen = false; this.editTicketId = '';
    if (/^#\/ventes\/?$/.test(location.hash)) this.render(); else location.hash = '#/ventes';
    U.toast(rec.kind === 'pro' ? 'Devis pro chargé dans le ticket (prix pro) — vérifie le lot de chaque ligne (pré-rempli s\'il n\'y en a qu\'un), puis valide.' : 'Panier chargé dans le ticket — vérifie le lot de chaque ligne (pré-rempli s\'il n\'y en a qu\'un), puis valide.');
  },
  /* Libellé de lot (« n° · jj/mm/aaaa », plusieurs lots séparés par « / ») → deux colonnes du ticket : Lot et DLUO. */
  _lotParts(label) {
    const parts = String(label || '').split(' / ').map(x => x.trim()).filter(Boolean);
    if (!parts.length) return { lots: '', dluos: '' };
    const split = x => { const k = x.lastIndexOf(' · '); return k >= 0 ? [x.slice(0, k), x.slice(k + 3)] : [x, '']; };
    const tag = t => t ? `<span class="tag">${U.esc(t)}</span>` : '';
    return { lots: parts.map(x => tag(split(x)[0])).join('<br>'), dluos: parts.map(x => tag(split(x)[1])).filter(Boolean).join('<br>') };
  },
  _shortestLot(c) {
    const u = this.units().find(x => x.key === c.key);
    const lots = u ? u.lots.filter(l => this.lotQtyS(l, c.src) > 0).sort((a, b) => (a.dluo || '9999').localeCompare(b.dluo || '9999')) : [];
    return { u, lots, shortest: lots[0] };
  },
  /* Ligne sans lot choisi (ex. venant d'un panier) : s'il n'y a qu'UN lot en stock dans la source de la ligne, il est pré-rempli ;
     avec plusieurs lots, c'est toujours toi qui choisis (2026-12-12). */
  _autoLots() {
    this.cart.forEach(c => {
      if (!c.needLot || c.lotId) return;
      const { lots } = this._shortestLot(c);
      if (lots.length !== 1) return;
      const lot = lots[0];
      c.lotId = lot.id; c.lotLabel = (lot.lotNumber || 'sans n°') + (lot.dluo ? ' · ' + U.frDate(lot.dluo) : '');
    });
  },
  _lotPicker(c, i) {
    const { lots, shortest } = this._shortestLot(c);
    if (!lots.length) return '<span class="warn-txt">aucun lot en stock</span>';
    const lab = l => (l.lotNumber || 'sans n°') + (l.dluo ? ' · ' + U.frDate(l.dluo) : ' · sans DLUO') + ' · dispo ' + U.qty(this.lotQtyS(l, c.src)) + (l === shortest ? ' · ⭐ DLUO la plus courte' : '');
    return `<select onchange="Ventes.setCartLot(${i},this.value)" style="min-width:min(220px,100%);max-width:100%;"><option value="">⚠ Choisir le lot…</option>${lots.map(l => `<option value="${l.id}" ${c.lotId === l.id ? 'selected' : ''}>${U.esc(lab(l))}</option>`).join('')}</select>`;
  },
  setCartLot(i, lotId) {
    const c = this.cart[i]; if (!c) return;
    const apply = () => {
      const { u } = this._shortestLot(c); const lot = u && u.lots.find(l => l.id === lotId);
      c.lotId = lot ? lot.id : ''; c.lotLabel = lot ? (lot.lotNumber || 'sans n°') + (lot.dluo ? ' · ' + U.frDate(lot.dluo) : '') : '';
      this.render();
      if (lot && this.lotQtyS(lot, c.src) < c.qty) U.toast(`Ce lot n'a que ${U.qty(this.lotQtyS(lot, c.src))} : le reste sera pris sur le lot suivant (DLUO la plus courte).`);
    };
    if (!lotId) { apply(); return; }
    const { lots, shortest } = this._shortestLot(c); const lot = lots.find(l => l.id === lotId);
    if (shortest && lot && shortest.id !== lot.id && (shortest.dluo || '9999') < (lot.dluo || '9999')) {
      U.ask({ title: '⚠️ Attention péremption', okLabel: 'Garder ce lot', cancelLabel: 'Annuler',
        html: `<p>Un lot avec une DLUO plus courte est disponible :</p><p>Lot choisi : <b>${U.esc(lot.lotNumber || 'sans n°')}</b> (${lot.dluo ? U.frDate(lot.dluo) : 'sans DLUO'})<br>Lot suggéré : <b>${U.esc(shortest.lotNumber || 'sans n°')}</b> (${shortest.dluo ? U.frDate(shortest.dluo) : 'sans DLUO'}) — dispo ${U.qty(this.lotQtyS(shortest, c.src))}</p>` })
        .then(ok => { if (ok) apply(); else this.render(); });
    } else apply();
  },

  /* Cadeau (Antho 2026-12-21 : produit à date courte offert) : la ligne passe à 0 €, le stock est déduit comme une vente et le coût reste compté.
     Mêmes champs que « Offert » sur une vente passée (free / origPrice, voir toggleItemFree). */
  toggleCartGift(i) {
    const c = this.cart[i]; if (!c || c.kind === 'C') return;
    if (c.free) { c.price = U.num(c.origPrice); delete c.free; delete c.origPrice; }
    else { c.origPrice = U.num(c.price); c.price = 0; c.free = true; }
    this.render();
  },
  setCartPrice(i, val) {
    const c = this.cart[i]; if (!c) return;
    c.price = U.num(val);
    if (c.free && c.price > 0) { delete c.free; delete c.origPrice; }
    this.render();
  },
  _balApplied(total) {   // > 0 : avoir déduit ; < 0 : dette réglée (ajoutée au ticket)
    if (this._woo && U.num(this._woo.avoir) > 0) return U.num(this._woo.avoir);   // avoir déjà utilisé sur le site : montant de la commande
    const b = Clients.balanceOf(this.customerName);
    if (!this.balOn || !b) return 0;
    return b > 0 ? Math.round(Math.min(b, Math.max(0, total)) * 100) / 100 : b;
  },
  /* Ticket venant d'un panier / d'une commande : lignes affichées par viande (Antho 2026-12-31). Affichage seulement : l'ordre de this.cart ne change pas. */
  _cartRows(row) {
    if (!this._basketId && !this._woo && !this._fromComposer) return this.cart.map(row).join('');
    return U.byMeat(this.cart.map((c, i) => i), i => ({ meat: Stock.meatGroup(this.cart[i].kind, this.cart[i].pId), name: this.cart[i].name + ' ' + (this.cart[i].label || '') }))
      .map(g => `<tr class="meat-row"><th colspan="7">${U.esc(g.meat)} <span>${U.qty(g.rows.reduce((a, i) => a + U.num(this.cart[i].qty), 0))} art.</span></th></tr>` + g.rows.map(i => row(this.cart[i], i)).join('')).join('');
  },
  ticketCard() {
    this._autoLots();
    const gross = this.cart.reduce((a, c) => a + c.price * c.qty, 0);
    const pct = Math.min(100, Math.max(0, U.num(this.discPct)));
    const disc = this.discOn ? Math.round(gross * pct) / 100 : 0;
    const total = gross - disc;
    const bal = Clients.balanceOf(this.customerName), ba = this._balApplied(total);
    return `<div class="card" style="border-left:4px solid var(--caramel);">
      <h2>🛒 Ticket en cours (${this.cart.length}) — stock ${this.source === 'event' ? 'événement' : 'général'}</h2>
      ${this.cart.some(c => c.needLot) ? `<div class="badge warn" style="margin-bottom:8px;white-space:normal;">📋 Venant d'un panier — choisis le lot de chaque ligne (vérifie le n° de lot / la DLUO du produit que tu as en main). La validation est bloquée tant qu'un lot manque.</div>` : ''}
      <div class="table-wrap"><table><thead><tr><th class="col-name">Produit</th><th>Lot</th><th>DLUO</th><th class="num">Prix</th><th class="num">Qté</th><th class="num">Total</th><th></th></tr></thead>
        <tbody>${this._cartRows((c, i) => `<tr>
          <td class="col-name"><b>${U.esc(c.name)}</b> <span class="muted">${U.esc(c.label)}</span>${c.det && c.det.length ? `<div class="muted" style="font-size:.8rem;">${c.det.map(U.esc).join(' · ')}</div>` : ''}${c.kind === 'C' ? this._consoDimsTxt(c.pId) + ' <span class="badge info">conso</span>' : ''}${c.src && c.src !== this.source ? ` <span class="badge warn" title="Cette ligne sera déduite d'un autre stock que le reste du ticket">stock ${c.src === 'event' ? 'événement' : 'général'}</span>` : ''}${U.num(c.vLots) >= 2 ? ` <span class="badge info">lot de ${c.vLots} · ${U.qty(c.qty * c.vLots)} pièces</span>` : ''}</td>
          ${(() => { const lp = this._lotParts(c.lotLabel); return `<td>${c.needLot ? this._lotPicker(c, i) : (lp.lots ? lp.lots : '—')}</td><td>${lp.dluos || '—'}</td>`; })()}
          <td class="num"><input type="number" step="0.01" value="${c.price.toFixed(2)}" style="width:80px;" onchange="Ventes.setCartPrice(${i},this.value)">${c.kind === 'C' ? '' : `<div class="tk-gift"><button type="button" class="badge woo-link ${c.free ? 'ok' : 'info'}" aria-pressed="${!!c.free}" title="${c.free ? 'Cliquer pour remettre le prix' : 'Offrir ce produit : prix à 0 €, le stock est quand même déduit'}" onclick="Ventes.toggleCartGift(${i})">🎁 ${c.free ? 'Offert' : 'Cadeau'}</button></div>`}</td>
          <td class="num"><input type="number" step="1" min="1" value="${c.qty}" style="width:74px;" onchange="Ventes.cart[${i}].qty=Math.max(1,Math.round(U.num(this.value)));Ventes.render()"></td>
          <td class="num"><b>${U.eur(c.price * c.qty)}</b>${c.free && U.num(c.origPrice) > 0 ? `<br><s class="muted" title="Valeur du cadeau">${U.eur(c.origPrice * c.qty)}</s>` : ''}</td>
          <td><button class="btn-icon" onclick="Ventes.cart.splice(${i},1);Ventes.render()">🗑️</button></td></tr>`)}</tbody>
        <tfoot>${this.discOn ? `<tr><th colspan="5">Sous-total</th><th class="num">${U.eur(gross)}</th><th></th></tr><tr><th colspan="5">Réduction (${U.qty(pct)} %)</th><th class="num">− ${U.eur(disc)}</th><th></th></tr>` : ''}<tr><th colspan="5">Total</th><th class="num">${U.eur(total)}</th><th></th></tr>${ba ? `<tr><th colspan="5">${ba > 0 ? 'Avoir déduit' : 'Solde à régler'}</th><th class="num">${ba > 0 ? '−' : '+'} ${U.eur(Math.abs(ba))}</th><th></th></tr><tr><th colspan="5">À payer</th><th class="num">${U.eur(total - ba)}</th><th></th></tr>` : ''}</tfoot></table></div>
      <div class="fg mt" style="max-width:420px;"><label style="display:flex;align-items:center;gap:8px;cursor:pointer;"><input type="checkbox" ${this.discOn ? 'checked' : ''} onchange="Ventes.discOn=this.checked;Ventes.render()"> 🏷️ Réduction sur la commande (client partenaire…)</label>
        ${this.discOn ? `<div class="frow" style="align-items:center;gap:6px;margin-top:6px;"><input id="v_disc" type="number" step="0.5" min="0" max="100" value="${U.esc(String(this.discPct))}" style="width:90px;" onchange="Ventes.discPct=U.num(this.value);Ventes.render()"> <span>% sur tout le ticket</span><input id="v_disc_code" type="text" value="${U.esc(this.discCode || '')}" placeholder="code (option)" data-clcombo="codes" autocomplete="off" style="width:170px;" onchange="Ventes.setDiscCode(this.value)" title="Code utilisé (information : gardé dans l'historique de la vente)"></div>` : `<div class="frow" style="margin-top:6px;"><input id="v_disc_code" type="text" value="${U.esc(this.discCode || '')}" placeholder="🏷️ code partenaire / réduction…" data-clcombo="codes" autocomplete="off" style="width:240px;" onchange="Ventes.setDiscCode(this.value)" title="Un code de partenaire applique tout seul sa réduction"></div>`}</div>
      <div class="fg mt" style="max-width:320px;"><label>Client (optionnel)</label>${U.autocomplete({ id: 'v_customer', value: this.customerName || '', placeholder: 'nom du client…', options: this.custOpen ? this._custSuggestions() : [], open: this.custOpen, onInput: 'Ventes.setCust', onPick: 'Ventes.pickCust', onClose: 'Ventes.closeCustMenu' })}</div>
      ${bal && !(this._woo && this._woo.avoir) ? `<label class="mt" style="display:flex;align-items:center;gap:8px;cursor:pointer;max-width:420px;padding:8px 10px;border:1px solid var(--caramel);border-radius:8px;"><input type="checkbox" ${this.balOn ? 'checked' : ''} onchange="Ventes.balOn=this.checked;Ventes.render()"> 💶 ${bal > 0 ? 'Déduire l\'avoir de ' + U.eur(bal) : 'Ajouter le solde dû de ' + U.eur(-bal)}</label>` : ''}
      ${(() => { const co = this._thanksConso(); return co ? `<label class="mt" style="display:flex;align-items:center;gap:8px;cursor:pointer;max-width:420px;padding:8px 10px;border:1px solid var(--card-border);border-radius:8px;"><input type="checkbox" ${this.thanksOn ? 'checked' : ''} onchange="Ventes.thanksOn=this.checked"> 💌 Carte de remerciement incluse <span class="muted">(coût ${U.eur(U.num(co.costUnit) * Pricing.vatK())})</span></label>` : '<p class="muted mt" style="font-size:.82rem;">💌 Pour compter ta carte de remerciement dans chaque commande, relie-la à un consommable : Paramètres → Réglages financiers → Consommables.</p>'; })()}
      <div class="frow mt">
        <button class="btn-ok" onclick="Ventes.validate()">✅ Valider la sortie de stock</button>
        <button class="btn-ghost" onclick="Ventes.cart=[];Ventes.discOn=false;Ventes.discCode='';Ventes._discFor='';Ventes._discAuto=false;Ventes._basketId=null;Ventes._woo=null;Ventes._basketOthers=[];Ventes._fromComposer=false;Ventes._pro=false;Ventes._devisNo='';Ventes.render()">Vider le ticket</button>
      </div>
    </div>`;
  },

  validate() {
    if (!this.cart.length) return;
    this._autoLots();
    const miss = this.cart.filter(c => c.needLot && !c.lotId);
    if (miss.length) { U.alert('Choisis le lot de chaque ligne avant de valider :\n• ' + miss.map(c => c.name + (c.label ? ' ' + c.label : '')).join('\n• '), '⚠️ Lot manquant'); return; }
    // Commande du site (2026-12-09) : origine, mode de remise et paiement viennent de la commande → aucune question
    if (this._woo) { this._finalizeSale('online', this._woo.pay, this._woo.delivery); return; }
    U.modal({
      title: '🧾 Origine de la vente',
      hideOk: true,
      body: `<p class="muted mt-0">D'où vient cette vente ?</p>
        <div class="frow" style="gap:10px;">
          <button type="button" class="btn-cta" style="flex:1;padding:18px 10px;" onclick="Ventes._askDelivery('online')">🌐 Vente en ligne</button>
          <button type="button" class="btn-cta" style="flex:1;padding:18px 10px;" onclick="Ventes._askDelivery('direct')">🏪 Vente directe</button>
        </div>`
    });
  },

  _askDelivery(channel) {
    U.modal({
      title: '📦 Mode de remise',
      hideOk: true,
      body: `<p class="muted mt-0">Livraison ou Click & Collect ?</p>
        <div class="frow" style="gap:10px;">
          <button type="button" class="btn-cta" style="flex:1;padding:18px 10px;" onclick="Ventes._afterDelivery('${channel}','livraison')">📦 Livraison</button>
          <button type="button" class="btn-cta" style="flex:1;padding:18px 10px;" onclick="Ventes._afterDelivery('${channel}','clickcollect')">🏬 Click &amp; Collect</button>
        </div>
        <button type="button" class="btn-ghost btn-sm mt" onclick="Ventes.validate()">← Retour</button>`
    });
  },

  _afterDelivery(channel, delivery) {
    // Vente en ligne = site WordPress = Stripe (pas SumUp). Vente directe : on demande le mode.
    if (channel === 'online') this._finalizeSale('online', 'stripe', delivery);
    else this._askDirectPayment(delivery);
  },

  _askDirectPayment(delivery) {
    U.modal({
      title: '💳 Paiement — vente directe',
      hideOk: true,
      body: `<p class="muted mt-0">Comment le client a-t-il payé ?</p>
        <div class="frow" style="gap:10px;">
          <button type="button" class="btn-cta" style="flex:1;padding:18px 10px;" onclick="Ventes._finalizeSale('direct','virement','${delivery}')">🏦 Virement</button>
          <button type="button" class="btn-cta" style="flex:1;padding:18px 10px;" onclick="Ventes._finalizeSale('direct','sumup','${delivery}')">💳 SumUp</button>
          <button type="button" class="btn-cta" style="flex:1;padding:18px 10px;" onclick="Ventes._finalizeSale('direct','cash','${delivery}')">💵 Espèces</button>
        </div>
        <button type="button" class="btn-ghost btn-sm mt" onclick="Ventes._askDelivery('direct')">← Retour</button>`
    });
  },

  _finalizeSale(channel, payment, delivery) {
    U.closeModal();
    if (!this.cart.length) return;
    Clients.ensure(this.customerName);
    const sale = { id: U.uid(), ts: Date.now(), source: this.source, channel, payment, delivery, customerName: (this.customerName || '').trim(), ...(this._devisNo ? { devisNo: this._devisNo } : {}), ...(this._basketId ? { fromBasket: true, origin: channel === 'online' ? 'online' : 'direct' } : {}), ...(this._pro ? { pro: true } : {}), items: [], total: 0, cancelled: false, undoOps: [] };
    // Réduction : appliquée sur le prix de chaque article (les stats et le CA restent justes)
    const pct = this.discOn ? Math.min(100, Math.max(0, U.num(this.discPct))) : 0;
    let lines = pct > 0 ? this.cart.map(c => c.kind === 'C' ? c : { ...c, price: U.num(c.price) * (1 - pct / 100), ...(c.free ? { origPrice: U.num(c.origPrice) * (1 - pct / 100) } : {}) }) : this.cart;
    // Carte de remerciement (case cochée par défaut) : 1 carte = 1 ligne consommable, coût compté même si le stock est à 0 (alerte pour recommander)
    const thanks = this.thanksOn ? this._thanksConso() : null;
    if (thanks && !lines.some(c => c.kind === 'C' && c.pId === thanks.id)) lines = lines.concat([{ key: 'C|' + thanks.id, kind: 'C', pId: thanks.id, vId: '', lotId: '', lotLabel: '', name: thanks.name, label: (!thanks.unit || thanks.unit === 'pc') ? 'PCS' : thanks.unit, sku: '', price: 0, qty: 1 }]);
    // Étiquette d'envoi : 1 par vente en livraison (en ligne ou en direct), même sans carton saisi ; modifiable ensuite dans la vente. Pas d'alerte « stock insuffisant » pour elle (simple rappel de recommander).
    const shipLbl = delivery === 'livraison' ? this._shipLabelConso() : null;
    if (shipLbl && !lines.some(c => c.kind === 'C' && c.pId === shipLbl.id)) lines = lines.concat([{ key: 'C|' + shipLbl.id, kind: 'C', pId: shipLbl.id, vId: '', lotId: '', lotLabel: '', name: shipLbl.name, label: (!shipLbl.unit || shipLbl.unit === 'pc') ? 'PCS' : shipLbl.unit, sku: '', price: 0, qty: 1, auto: 'shipLabel' }]);
    const shortfalls = this._deductSale(sale, lines, this.source).filter(sf => !(shipLbl && sf.name === shipLbl.name));
    if (pct > 0) { const gross = this.cart.reduce((a, c) => a + c.price * c.qty, 0); sale.total = Math.round(sale.total * 100) / 100; sale.discountPct = pct; sale.discountAmount = Math.round((gross - sale.total) * 100) / 100; if (String(this.discCode || '').trim()) sale.discountCode = String(this.discCode).trim(); }
    Partners.stamp(sale);   // code partenaire reconnu → lien et % de reversement figés sur la vente
    const ba = this._balApplied(sale.total);
    if (ba && this._woo && this._woo.avoir) { sale.balanceApplied = ba; sale.avoirWoo = true; }   // déjà retiré de la fiche à l'arrivée de la commande
    else if (ba) { sale.balanceApplied = ba; Clients.adjustBalance(sale.customerName, -ba, (ba > 0 ? 'Avoir utilisé' : 'Solde réglé') + ' — vente du ' + U.frDate(U.today())); }
    if (this._woo) { sale.wooOrder = this._woo.number; if (this._woo.id) sale.wooId = this._woo.id; }   // wooId : lien « Voir sur WooCommerce » (2026-12-12)
    if (this._woo && this._woo.boxtal) { const bx = Ship.boxtalPick(this._woo.boxtal); if (bx) sale.boxtalRef = bx; }   // référence d'envoi Boxtal posée sur la commande du site (2026-12-12)
    if (delivery === 'livraison' && this._woo) {   // commande du site : le port vient de la commande, pas du forfait des réglages
      sale.shippingChargedToCustomer = this._woo.ship > 0;
      sale.shippingFeeCollected = this._woo.ship;
    } else if (delivery === 'livraison') {
      const S = Store.state.settings;
      sale.shippingChargedToCustomer = sale.total < U.num(S.freeShippingThreshold ?? 69);
      sale.shippingFeeCollected = sale.shippingChargedToCustomer ? U.num(S.shippingCost ?? 6.8) : 0;
    }
    Store.state.sales.unshift(sale);
    const entry = Store.log('vente', `Sortie ${U.eur(sale.total)} — ${sale.items.map(i => U.qty(i.qty) + '× ' + i.name).join(', ')}`, { type: 'sale', data: { saleId: sale.id } });
    Store.save('sales', 'stockM', 'catalogA', 'consumables');
    // Vente en ligne : le site a déjà déduit ce qu'il a vendu, mais pas les cadeaux ajoutés ici
    const toSync = channel !== 'online' ? sale.items : sale.items.filter(i => i.free);
    if (toSync.length && typeof Woo !== 'undefined') Woo.trackSale(toSync);
    this.cart = [];
    this.customerName = '';
    this.discOn = false; this.discCode = ''; this._discFor = ''; this._discAuto = false; this.balOn = true; this._devisNo = ''; this._pro = false; this.thanksOn = true;
    // le panier en attente est maintenant une vraie vente : il quitte la liste (avec les autres versions du devis si Antho l'a demandé), et le panier composé qui y correspond est vidé
    const gone = new Set([this._basketId, ...(this._basketOthers || [])].filter(Boolean)), fromComposer = this._fromComposer;
    if (gone.size) { Store.state.baskets = (Store.state.baskets || []).filter(x => !gone.has(x.id)); Store.save('baskets'); }
    if (typeof Paniers !== 'undefined' && (fromComposer && !Paniers._pendId || gone.has(Paniers._pendId))) Paniers.resetWork();
    const wooDone = this._woo && this._woo.id ? { id: this._woo.id, number: this._woo.number } : null;
    this._basketId = null; this._basketOthers = []; this._fromComposer = false; this._woo = null;
    if (wooDone && typeof WooCmd !== 'undefined') WooCmd.askComplete(wooDone.id, wooDone.number, delivery === 'livraison');
    else if (delivery === 'livraison' && typeof WooCmd !== 'undefined') WooCmd.queueBoxtal(sale.wooOrder, sale.customerName, sale.id);   // toute livraison = un envoi Boxtal, quelle que soit l'origine (Antho 2026-12-21)
    this.render();
    U.toast(`Sortie enregistrée : ${U.eur(sale.total)} · stock à jour.`, false, entry.id);
    if (shortfalls.length) this._alertShortfalls(shortfalls);
    if (delivery === 'livraison' && !shipLbl) {   // lien cassé (étiquette supprimée) → toast à chaque livraison ; aucun lien → une seule fois par session
      if (Store.state.settings.shipLabelConsoId) setTimeout(() => U.toast('📦 Étiquette d\'envoi introuvable : aucune étiquette ajoutée à cette livraison. Relie-en une dans Paramètres.', true), 1500);
      else if (!this._shipLblWarned) { this._shipLblWarned = true; setTimeout(() => U.toast('📦 Aucune étiquette d\'envoi reliée : son coût n\'est pas compté (Paramètres → Réglages financiers → Consommables).'), 1500); }
    }
    if (shipLbl) { const t3 = Store.state.consumables.find(x => x.id === shipLbl.id); if (t3 && U.num(t3.qty) <= 0) setTimeout(() => U.toast('📦 Plus d\'étiquettes d\'envoi en stock : pense à en recommander.', true), 1500); }
    if (thanks) { const t2 = Store.state.consumables.find(x => x.id === thanks.id); if (t2 && U.num(t2.qty) <= 0) setTimeout(() => U.toast('💌 Plus de cartes de remerciement en stock : pense à en recommander.', true), 900); }
  },

  /* Déduit une liste de lignes du stock (source 'general'|'event') et remplit sale.items/total/undoOps.
     ⚠️ Jamais de négatif : ce qui ne peut pas être déduit est renvoyé dans `shortfalls` (pour alerte),
     jamais retranché sous 0. Nettoie les lots épuisés (0 en général ET en événement) des variantes
     touchées — la variante, elle, reste (rupture visible + config/SKU conservés). Méthode partagée
     entre la vente manuelle (_finalizeSale) et l'import d'un retour d'événement. */
  _deductSale(sale, lines, source) {
    const shortfalls = [];
    const touched = [];
    for (let c of lines) {
      let missing = 0, fromGen = 0;
      const srcL = c.src || source;   // une ligne peut venir d'un autre stock que le ticket (panier : événement d'abord, général en repli)
      // Coût de revient FIGÉ sur la ligne au moment de la vente (pour la vraie marge) :
      // mastication = coût réel des lots consommés (FEFO) ; accessoire = coût calculé (matières+main d'œuvre) ; consommable = coût unitaire.
      let lineCost = 0;
      if (c.kind === 'M' && U.num(c.vLots) >= 2) {
        // Vente manuelle d'une variante « lot » sans stock propre : qty = nb de lots → pièces.
        c = { ...c, pack: U.num(c.vLots), packs: U.num(c.qty), qty: U.num(c.qty) * U.num(c.vLots), price: U.num(c.price) / U.num(c.vLots), ...(c.free ? { origPrice: U.num(c.origPrice) / U.num(c.vLots) } : {}) };
      }
      if (c.kind === 'M') {
        const p = Store.state.stockM.find(x => x.id === c.pId);
        const v = p && Stock.stockVar(p, c.vId);   // variante sans stock propre → stock de sa principale
        if (v) {
          const field = srcL === 'event' ? 'qtyEvent' : 'qtyGeneral';
          let remaining = c.qty;
          const ordered = [...v.lots].sort((a, b) => (a.id === c.lotId ? -1 : b.id === c.lotId ? 1 : (a.dluo || '9999').localeCompare(b.dluo || '9999')));
          for (const l of ordered) {
            if (remaining <= 0) break;
            const take = Math.min(U.num(l[field]), remaining);
            if (take > 0) { l[field] = U.num(l[field]) - take; remaining -= take; lineCost += take * Stock.lotCost(p, v, l); sale.undoOps.push({ kind: 'M', pId: p.id, vId: v.id, lId: l.id, field, qty: take, lotMeta: { lotNumber: l.lotNumber, dluo: l.dluo, costUnit: l.costUnit } }); }
          }
          // Stock événement insuffisant : le reste part du stock GÉNÉRAL (Antho 2026-11-14 : si c'est vendu, c'est que la pièce existait — oubli de transfert ou erreur de stock). « Manquant » = général aussi épuisé.
          if (remaining > 0 && field === 'qtyEvent') {
            for (const l of ordered) {
              if (remaining <= 0) break;
              const take = Math.min(U.num(l.qtyGeneral), remaining);
              if (take > 0) { l.qtyGeneral = U.num(l.qtyGeneral) - take; remaining -= take; fromGen += take; lineCost += take * Stock.lotCost(p, v, l); sale.undoOps.push({ kind: 'M', pId: p.id, vId: v.id, lId: l.id, field: 'qtyGeneral', qty: take, lotMeta: { lotNumber: l.lotNumber, dluo: l.dluo, costUnit: l.costUnit } }); }
            }
          }
          if (remaining > 0) { missing = remaining; shortfalls.push({ name: c.name, label: c.label, sold: c.qty, missing: remaining, src: srcL }); lineCost += remaining * U.num(v.costUnit); }
          if (!touched.includes(v)) touched.push(v);
        }
      } else if (c.kind === 'A') {
        const a = Store.state.catalogA.find(x => x.id === c.pId);
        if (a) {
          lineCost = U.num(Pricing.accCalc(a).costBase) * c.qty;
          const field = srcL === 'event' ? 'stockEvent' : 'stockGeneral';
          const take = Math.min(U.num(a[field]), c.qty);
          if (take > 0) { a[field] = U.num(a[field]) - take; sale.undoOps.push({ kind: 'A', pId: a.id, field, qty: take }); }
          // Pas d'alerte "manque" pour un accessoire : fait à la commande, le stock fini est optionnel
          // (le coût de revient est déjà figé ci-dessus, la marge reste juste).
        }
      } else if (c.kind === 'C') {
        const co = Store.state.consumables.find(x => x.id === c.pId);
        if (co) {
          lineCost = U.num(co.costUnit) * Pricing.vatK() * c.qty;   // consommable vendu : coût TTC tant que non assujetti
          const take = Math.min(U.num(co.qty), c.qty);
          if (take > 0) { co.qty = U.num(co.qty) - take; sale.undoOps.push({ kind: 'C', pId: co.id, qty: take }); }
          if (c.qty - take > 0) missing = c.qty - take;
          if (c.qty - take > 0) shortfalls.push({ name: c.name, label: c.label, sold: c.qty, missing: c.qty - take, src: source });
        }
      }
      sale.items.push({ kind: c.kind, pId: c.pId, vId: c.vId, name: c.name, label: c.label, sku: c.sku, lotLabel: c.lotLabel, qty: c.qty, price: c.price, cost: lineCost, ...(c.free ? { free: true, origPrice: U.num(c.origPrice) } : {}), ...(c.det && c.det.length ? { det: c.det } : {}), ...(c.auto ? { auto: c.auto } : {}), ...(missing > 0 ? { missing } : {}), ...(fromGen > 0 ? { fromGeneral: fromGen } : {}), ...(U.num(c.pack) >= 2 ? { pack: U.num(c.pack), packs: U.num(c.packs) } : {}) });
      sale.total += c.price * c.qty;
    }
    touched.forEach(v => { v.lots = v.lots.filter(l => U.num(l.qtyGeneral) > 0 || U.num(l.qtyEvent) > 0); });
    return shortfalls;
  },

  _alertShortfalls(shortfalls) {
    const rows = shortfalls.map(s => `<li><b>${U.esc(s.name)}</b>${s.label ? ' ' + U.esc(s.label) : ''} — vendu ${U.qty(s.sold)}, <b class="warn-txt">${U.qty(s.missing)} non déduit(s)</b> (stock ${s.src === 'event' ? 'événement ET général' : 'général'} épuisé)</li>`).join('');
    U.modal({
      title: '⚠️ Stock insuffisant — mis à 0',
      hideOk: true,
      body: `<p>La vente est bien enregistrée, mais le stock ne peut pas passer en négatif. Ces articles ont été mis à <b>0</b> (il en manquait) — sans doute un stock pas encore saisi avant l'événement :</p>
        <ul style="margin:8px 0;padding-left:20px;line-height:1.6;">${rows}</ul>
        <p class="muted">Ajuste ces variantes dans Stock si besoin.</p>`
    });
  },

  applyUndoOp(op) {
    if (op.kind === 'M') {
      const f = Stock.findLot(op.pId, op.vId, op.lId);
      if (f) { f.lot[op.field] = U.num(f.lot[op.field]) + op.qty; }
      else {
        // Le lot a pu être nettoyé (épuisé) après la vente : on le recrée pour re-créditer.
        const p = Store.state.stockM.find(x => x.id === op.pId);
        const v = p?.variants.find(x => x.id === op.vId);
        if (v) { const m = op.lotMeta || {}; v.lots.push({ id: op.lId, lotNumber: m.lotNumber || '', dluo: m.dluo || '', costUnit: U.num(m.costUnit), qtyGeneral: op.field === 'qtyGeneral' ? op.qty : 0, qtyEvent: op.field === 'qtyEvent' ? op.qty : 0 }); }
      }
    }
    else if (op.kind === 'A') { const a = Store.state.catalogA.find(x => x.id === op.pId); if (a) a[op.field] = U.num(a[op.field]) + op.qty; }
    else if (op.kind === 'C') { const co = Store.state.consumables.find(x => x.id === op.pId); if (co) co.qty = U.num(op.qty) + U.num(co.qty); }
  },

  async cancelSale(id) {
    const s = Store.state.sales.find(x => x.id === id);
    if (!s || s.cancelled) return;
    if (!await U.confirm((s.invoice ? 'Cette vente a déjà une facture émise (n° ' + s.invoice.no + ') : elle reste numérotée et ne disparaît pas, mais pense à régulariser avec le client (l\'appli ne gère pas encore les avoirs).\n\n' : '') + 'Annuler cette sortie et re-créditer le stock ?')) return;
    (s.undoOps || []).forEach(op => this.applyUndoOp(op));
    s.cancelled = true;
    if (s.balanceApplied && !s.avoirWoo) Clients.adjustBalance(s.customerName, s.balanceApplied, 'Vente annulée — solde remis');
    Store.log('vente', `Sortie annulée — ${U.eur(s.total)} du ${U.frDateTime(s.ts)}`);
    Store.save('sales', 'stockM', 'catalogA', 'consumables');
    this.render();
    U.toast('Sortie annulée, stock re-crédité.');
  },

  async restoreAll() {
    // Les ventes HISTORIQUES (import stats, jamais déduites) sont exclues : rien à re-créditer,
    // et il ne faut surtout pas les marquer annulées (elles disparaîtraient des statistiques).
    const active = Store.state.sales.filter(s => !s.cancelled && !s.historical);
    if (!active.length) { U.toast('Aucune sortie active à restaurer.', true); return; }
    if (!await U.confirm(`Annuler TOUTES les ${active.length} sortie(s) actives et re-créditer le stock ?`)) return;
    active.forEach(s => {
      (s.undoOps || []).forEach(op => this.applyUndoOp(op));
      s.cancelled = true;
    });
    Store.log('vente', `Restauration totale — ${active.length} sortie(s) annulée(s), stock re-crédité`);
    Store.save('sales', 'stockM', 'catalogA', 'consumables');
    this.render();
    U.toast('Toutes les sorties ont été restaurées.');
  },

  paymentLabel(s) {
    if (s.payment === 'cash') return '💵 Espèces';
    if (s.payment === 'stripe') return '🌐 En ligne (Stripe)';
    if (s.payment === 'virement') return '🏦 Virement';
    if (s.payment === 'sumup') return s.channel === 'online' ? '🌐 En ligne (SumUp)' : '💳 SumUp';
    if (!s.channel) return '—';
    return s.channel === 'online' ? '🌐 En ligne' : '💳 SumUp';
  },

  deliveryLabel(s) {
    if (!s.delivery) return '—';
    return s.delivery === 'livraison' ? '📦 Livraison' : '🏬 Click & Collect';
  },

  /* Libellé d'un consommable dans les menus : nom — dimensions — dispo · coût/u (les dimensions permettent de reconnaître le bon carton). */
  /* Tri des consommables : par nom, puis par dimensions croissantes (1re valeur, puis 2e, puis 3e) ; sans dimensions en dernier. */
  _consoCmp(a, b) {
    const n = U.sortFr(a.name, b.name); if (n) return n;
    const dims = c => { const m = String(Stock.consoDims(c) || '').match(/\d+(?:[.,]\d+)?/g); return m ? m.map(x => parseFloat(x.replace(',', '.'))) : null; };
    const x = dims(a), y = dims(b);
    if (!x && !y) return 0; if (!x) return 1; if (!y) return -1;
    for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? -1) - (y[i] ?? -1); if (d) return d; }
    return 0;
  },
  /* Consommables proposés pendant une vente : seulement les catégories Carton(s) et Sac(s) (pas les blisters, sachets, cartes…) ;
     s'il n'y en a aucun (catégories autrement nommées), tout reste proposé. */
  _saleConsos(list) {
    const ok = c => /^(cartons?|sacs?)(\s|$)/.test(U.normSearch(c.category || '').trim());
    return list.some(ok) ? list.filter(ok) : list;
  },
  /* Dimensions d'un consommable (ex. carton 30×20×10) à côté de son nom dans les tickets et l'historique, pour vérifier le bon emballage (Antho 2026-10-14). */
  _consoDimsTxt(pId) {
    const c = pId ? Store.state.consumables.find(x => x.id === pId) : null, d = c ? Stock.consoDims(c) : '';
    return d ? ` <span class="muted" style="font-size:.85rem;">· ${U.esc(d)}</span>` : '';
  },
  _consoLabel(c) {
    const d = Stock.consoDims(c);
    return c.name + (d ? ' — ' + d : '') + ' — dispo ' + U.qty(c.qty) + (U.num(c.costUnit) ? ' · ' + U.eur(c.costUnit) + '/u' : '');
  },
  /* Détail d'une ligne de vente dans l'historique (Antho 2026-10-13) : coût de revient par unité et marge de la ligne, pour repérer un coût anormal. */
  _costRo() { return !!(App.isViewer || App.isTeam || App.visitMode); },
  _itemCostCell(i, sid, ix) {
    const q = U.num(i.qty), c = Pricing.saleItemCost(i);
    if (i.deducted === false && i.todo !== 'caOnly' && !c) return '<span class="muted">—</span>';
    const miss = !c && U.num(i.price) > 0, u = q ? c / q : 0;
    if (!sid || this._costRo()) return miss ? '<span class="badge warn" title="Coût de revient inconnu (0) : la marge de cette ligne est faussée">0,00 €</span>' : (q ? U.eur(u) : '—');
    // modifiable sur place (coût figé à la vente) + ↻ = recalculer au coût actuel de la fiche
    return `<input type="number" step="0.01" min="0" class="acc-inline-input" style="width:74px;${miss ? 'border-color:var(--warn);' : ''}" value="${Math.round(u * 100) / 100}" title="${miss ? 'Coût inconnu (0) : tape-le ou clique ↻' : 'Coût de revient par unité, figé à la vente — modifiable'}" onclick="event.stopPropagation()" onchange="Ventes.setItemCost('${sid}',${ix},this.value)"> <button class="btn-icon" title="Recalculer au coût ACTUEL de la fiche" onclick="event.stopPropagation();Ventes.recalcItemCost('${sid}',${ix})">↻</button>`;
  },
  /* Coût TOTAL actuel d'une ligne de vente (fiche Prix mastication / fiche accessoire / consommable), ou null si introuvable. */
  _currentLineCost(i) {
    const q = U.num(i.qty);
    if (i.kind === 'A') { const a = Store.state.catalogA.find(x => x.id === i.pId); return a ? U.num(Pricing.accCalc(a).costBase) * q : null; }
    if (i.kind === 'C') { const co = Store.state.consumables.find(x => x.id === i.pId); return co ? U.num(co.costUnit) * Pricing.vatK() * q : null; }
    const p = Store.state.stockM.find(x => x.id === i.pId), v = p && (p.variants || []).find(x => x.id === i.vId); if (!v) return null;
    const unit = x => { const rc = Stock.refCalc(p, x); return rc ? U.num(rc.calc.costBase) : U.num(x.costUnit); };
    const virt = Stock.isVirtual(p, v), base = virt ? Stock.parentOf(p, v) : v;
    const pieces = U.num(i.pack) >= 2 && U.num(i.packs) > 0 ? U.num(i.pack) * U.num(i.packs) : (virt ? Stock.packQtyOf(v) * q : q);
    return unit(base) * pieces;
  },
  _setLineCost(sid, ix, total, label) {
    const s = Store.state.sales.find(x => x.id === sid), i = s && s.items[ix]; if (!i) return;
    const snap = Store.snapshot('sales', s);
    i.cost = Math.round(U.num(total) * 10000) / 10000;
    const entry = Store.commitSnapshot(snap, 'vente', `Coût de revient modifié — ${i.name}${i.label ? ' ' + i.label : ''} (${U.frDateTime(s.ts)}) : ${U.eur(i.cost)}`);
    Store.save('sales'); App.rerender();
    U.toast(label, false, entry.id);
  },
  setItemCost(sid, ix, val) {
    if (this._costRo()) return;
    const s = Store.state.sales.find(x => x.id === sid), i = s && s.items[ix]; if (!i) return;
    this._setLineCost(sid, ix, Math.max(0, U.num(val)) * U.num(i.qty), 'Coût de revient de la ligne mis à jour.');
  },
  recalcItemCost(sid, ix) {
    if (this._costRo()) return;
    const s = Store.state.sales.find(x => x.id === sid), i = s && s.items[ix]; if (!i) return;
    const c = this._currentLineCost(i);
    if (c === null) { U.toast('Produit introuvable (supprimé ?) : tape le coût à la main.', true); return; }
    if (!c) { U.toast('Le coût actuel de la fiche est aussi à 0 : renseigne d\'abord le prix d\'achat (fiche Prix mastication).', true); return; }
    this._setLineCost(sid, ix, c, 'Coût recalculé au coût actuel de la fiche.');
  },
  _itemMarginCell(i) {
    const rev = U.num(i.price) * U.num(i.qty), c = Pricing.saleItemCost(i);
    if (!rev && !c) return '<span class="muted">—</span>';
    const m = rev - c, pct = rev > 0 ? ' <span class="muted" style="font-size:.78rem;">· ' + U.pct(m / rev * 100) + '</span>' : '';
    return '<span class="' + (m < 0 ? 'neg' : '') + '" style="' + (m < 0 ? 'color:var(--alerte);' : '') + '">' + (m >= 0 ? '+' : '−') + U.eur(Math.abs(m)) + '</span>' + pct;
  },
  /* Résumé de rentabilité d'UNE commande : ce qu'elle a rapporté, ce qu'elle a coûté, le bénéfice net. */
  saleSummaryHTML(s) {
    const r = Pricing.saleProfit(s);
    const line = (l, v, cls, tip) => `<tr${tip ? ` title="${U.esc(tip)}"` : ''}><td>${l}</td><td class="num ${cls || ''}">${v}</td></tr>`;
    const neg = v => (U.num(v) ? '− ' + U.eur(v) : '—');
    const netCls = r.net >= 0 ? 'pos' : 'neg';
    return `<table class="sale-sum"><tbody>
      ${line('Ventes (articles)', U.eur(r.ca))}
      ${r.shipFee ? line('+ Port payé par le client', U.eur(r.shipFee)) : ''}
      ${line('− Coût de revient des produits', neg(r.cogs), '', 'Coût réel des lots sortis (figé à la vente)')}
      ${line('= Marge brute', U.eur(r.marge + r.shipFee), 'muted')}
      ${line('− Frais de paiement (SumUp / Stripe)', neg(r.fee))}
      ${line('− Frais d\'envoi réels (transporteur)', neg(r.shipping))}
      ${line('− Cartons & consommables', neg(r.box))}
      ${r.eventFee ? line('− Stand, repas & déplacement', neg(r.eventFee)) : ''}
      ${r.partner ? (pl => line('− Reversement partenaire' + (pl ? ' · ' + U.esc(pl.name) + ' ' + U.qty(pl.pct) + ' %' : ''), neg(r.partner)))(Partners.link(s)) : ''}
      ${line('− Cotisations URSSAF', neg(r.cotis))}
      ${r.tvaActive && r.tva ? line('− TVA reversée', neg(r.tva)) : ''}
      <tr class="sale-sum-net"><td><b>Bénéfice net de cette commande</b></td><td class="num ${netCls}"><b>${U.eur(r.net)}</b></td></tr>
    </tbody></table>`;
  },
  _retotal(s) { s.total = (s.items || []).reduce((a, i) => a + U.num(i.price) * U.num(i.qty), 0); },
  setItemPrice(id, idx, val) {
    const s = Store.state.sales.find(x => x.id === id), it = s && s.items[idx]; if (!it) return;
    const snap = Store.snapshot('sales', s);
    it.price = Math.max(0, U.num(val)); if (it.free && it.price > 0) { it.free = false; delete it.origPrice; }
    this._retotal(s);
    const entry = Store.commitSnapshot(snap, 'vente', `Prix modifié — ${it.name} : ${U.eur(it.price)}`);
    Store.save('sales'); U.toast('Prix mis à jour.', false, entry.id); this.render();
  },
  toggleItemFree(id, idx, on) {
    const s = Store.state.sales.find(x => x.id === id), it = s && s.items[idx]; if (!it) return;
    const snap = Store.snapshot('sales', s);
    if (on) { it.origPrice = U.num(it.price); it.price = 0; it.free = true; }
    else { it.price = U.num(it.origPrice); delete it.origPrice; it.free = false; }
    this._retotal(s);
    const entry = Store.commitSnapshot(snap, 'vente', `${on ? 'Offert' : 'Prix rétabli'} — ${it.name}`);
    Store.save('sales'); U.toast(on ? 'Produit offert : valeur de vente 0 € (le stock reste sorti).' : 'Prix rétabli.', false, entry.id); this.render();
  },
  _rowClick(e, id) {
    if (e.target.closest('button,input,select,a,label,textarea,.badge[onclick]')) return;
    this.toggleHistOpen(id);
  },
  setCustomerName(id, val) {
    const s = Store.state.sales.find(x => x.id === id); if (!s) return;
    const snap = Store.snapshot('sales', s);
    s.customerName = String(val || '').trim(); Clients.ensure(s.customerName);
    const entry = Store.commitSnapshot(snap, 'vente', `Client — ${U.frDateTime(s.ts)} : ${s.customerName || '(aucun)'}`);
    Store.save('sales'); U.toast('Client enregistré.', false, entry.id);
    this.render();
  },
  /* Réduction ajoutée / corrigée / retirée après coup : les prix des articles (hors consommables) sont
     recalculés depuis leur prix avant réduction ; total et stats suivent. Le stock n'est pas touché. */
  /* Code saisi sur le ticket : s'il correspond à un partenaire, sa réduction se remplit toute seule. */
  setDiscCode(v) {
    this.discCode = String(v || '').trim(); this._discAuto = false;
    const m = Partners.byCode(this.discCode); if (m) this.discCode = m.c.code;   // orthographe du code telle que créée
    if (m && U.num(m.c.discPct) > 0) { this.discOn = true; this.discPct = U.num(m.c.discPct); U.toast(`🤝 Code ${m.p.name} : −${U.qty(this.discPct)} %${U.num(m.c.affPct) > 0 ? ' (reversement ' + U.qty(m.c.affPct) + ' % au partenaire)' : ''}.`); this.render(); }
    else if (this.discCode && !this.discOn) U.toast('Code inconnu : aucune réduction appliquée. Coche « Réduction sur la commande » pour saisir un % à la main.', true);
  },
  setDiscountCode(id, val) {
    const s = Store.state.sales.find(x => x.id === id); if (!s || s.cancelled) return;
    const v = String(val || '').trim(); if (v === String(s.discountCode || '')) return;
    if (!s.discountPct) {   // vente sans réduction : le code d'un partenaire applique SA réduction (prix recalculés, annulable)
      if (!v) return;
      const m = Partners.byCode(v);
      if (!m || !(U.num(m.c.discPct) > 0)) { U.toast('Code inconnu : aucune réduction appliquée. Saisis le % à la main dans « Réduction % ».', true); this.render(); return; }
      this.setDiscount(id, m.c.discPct);
      if (!s.discountPct) return;
    }
    const mc = Partners.byCode(v), code = mc ? mc.c.code : v;   // orthographe du code telle que créée
    const snap = Store.snapshot('sales', s);
    if (code) s.discountCode = code; else delete s.discountCode;
    Partners.stamp(s);
    const entry = Store.commitSnapshot(snap, 'vente', `Code de réduction — ${U.frDateTime(s.ts)} : ${code || '(retiré)'}`);
    Store.save('sales'); U.toast('Code enregistré.', false, entry.id);
    this.render();
  },
  setDiscount(id, val) {
    const s = Store.state.sales.find(x => x.id === id); if (!s || s.cancelled) return;
    const nw = Math.min(99, Math.max(0, U.num(val))), old = U.num(s.discountPct);
    if (nw === old) return;
    const snap = Store.snapshot('sales', s);
    const f = (1 - nw / 100) / (1 - old / 100);
    const gross = s.items.reduce((a, i) => a + (i.kind === 'C' ? 0 : U.num(i.price) * U.num(i.qty)), 0) / (1 - old / 100);
    s.items.forEach(i => { if (i.kind !== 'C') { i.price = U.num(i.price) * f; if (i.free) i.origPrice = U.num(i.origPrice) * f; } });
    s.total = Math.round(s.items.reduce((a, i) => a + U.num(i.price) * U.num(i.qty), 0) * 100) / 100;
    if (nw > 0) { s.discountPct = nw; s.discountAmount = Math.round((gross - s.total) * 100) / 100; }
    else { delete s.discountPct; delete s.discountAmount; }
    const entry = Store.commitSnapshot(snap, 'vente', `Réduction — ${U.frDateTime(s.ts)} : ${nw} % → ${U.eur(s.total)}`);
    U.toast('Réduction mise à jour · total ' + U.eur(s.total) + '.', false, entry.id);
    Store.save('sales');
    this.render();
  },
  /* Frais d'envoi réels : stockés TTC (tu ne récupères pas la TVA). Le bouton TTC ⇄ HT (par vente, TTC par défaut, comme les consommables) sert à saisir un montant HT
     (ex. depuis un relevé de transporteur) : il est converti en TTC avec le taux de TVA des réglages. */
  _shipHT: {},
  /* Le bouton ne prend PAS le focus (mousedown annulé) : la valeur tapée n'est donc pas « validée » au milieu du clic (ce qui redessinait la page et perdait le clic) ;
     on l'enregistre ici, dans le mode COURANT (TTC ou HT), puis on bascule. */
  toggleShipTax(id, btn) {
    const inp = btn && btn.closest('.tax-in') ? btn.closest('.tax-in').querySelector('input') : null;
    if (inp) this.setShippingCost(id, inp.value, !!this._shipHT[id], true);
    this._shipHT[id] = !this._shipHT[id]; this.render();
  },
  _shipHint(s) { const v = U.num(s.shippingCost); return this._shipHT[s.id] && v ? `= ${U.eur(v)} TTC` : ''; },
  _shipField(s, style) {
    const ht = !!this._shipHT[s.id], k = 1 + U.num(Store.state.settings.vatRate ?? 20) / 100, v = U.num(s.shippingCost), shown = ht ? Math.round(v / k * 100) / 100 : v;
    return `<div class="tax-in" ${style ? `style="${style}"` : ''}><input type="number" step="0.01" min="0" placeholder="0" value="${shown || ''}" onchange="Ventes.setShippingCost('${s.id}',this.value,${ht})"><button type="button" class="tax-tag" data-tax="${ht ? 'HT' : 'TTC'}" title="Clique pour basculer TTC ⇄ HT (le montant est toujours enregistré en TTC)" onmousedown="event.preventDefault()" onclick="event.stopPropagation();Ventes.toggleShipTax('${s.id}',this)">${ht ? 'HT' : 'TTC'}</button></div><div class="muted ship-hint" data-sid="${s.id}" style="font-size:.74rem;margin-top:2px;">${this._shipHint(s)}</div>`;
  },
  /* ---------- Suivi Boxtal (2026-12-12) : n° de colis (ou réf. Boxtal) gardé sur la vente ---------- */
  /* Numéro de commande WooCommerce saisi à la main (ventes en ligne anciennes ou créées sans lien) : sert au bouton « Voir sur WooCommerce » (2026-12-12). */
  setWooOrder(id, val) {
    const s = Store.state.sales.find(x => x.id === id); if (!s) return;
    const v = String(val || '').trim().replace(/^#/, '');
    if (v === (s.wooOrder || '')) return;
    if (v && !/^\d+$/.test(v)) { U.toast('Numéro de commande : chiffres seulement (ex. 115316).', true); return; }
    const snap = Store.snapshot('sales', s);
    if (v) { s.wooOrder = v; s.wooId = v; } else { delete s.wooOrder; delete s.wooId; }
    const entry = Store.commitSnapshot(snap, 'vente', `Commande du site — ${U.frDateTime(s.ts)} : ${v || 'retirée'}`);
    Store.save('sales');
    if (v && typeof WooCmd !== 'undefined' && WooCmd._can()) this.syncWooOrder(id);   // n° saisi → synchro de la commande (2026-12-12)
    else U.toast('Numéro de commande du site enregistré.', false, entry.id);
  },
  /* Relit la commande du site de la vente et complète la fiche (client, port payé, réf. Boxtal, code) : à la saisie du n° ou par le bouton 🔄 (2026-12-12). */
  _wooSyncing: {},
  async syncWooOrder(id) {
    const s0 = Store.state.sales.find(x => x.id === id); if (!s0 || !s0.wooOrder || this._wooSyncing[id]) return;
    const num = s0.wooOrder;
    this._wooSyncing[id] = true;
    const tag = document.querySelector(`[data-woo-sync="${id}"]`);
    if (tag) { tag.innerHTML = '⏳ Synchro…'; tag.classList.add('muted'); }
    let r;
    try { r = await WooCmd.fetchOrder(num); } catch (e) { r = { error: String(e && e.message || e) }; }
    finally { delete this._wooSyncing[id]; }
    const s = Store.state.sales.find(x => x.id === id);
    if (!s || s.wooOrder !== num) { this.render(); return; }   // vente supprimée ou n° changé pendant la lecture
    if (!r.order) {
      this.render();
      U.toast(r.notFound ? `Commande n° ${num} introuvable sur le site : vérifie le numéro (il reste enregistré).` : `Numéro enregistré, mais synchro impossible : ${r.error}`, true);
      return;
    }
    const o = r.order, snap = Store.snapshot('sales', s);
    const done = WooCmd.applyToSale(s, o);
    const entry = Store.commitSnapshot(snap, 'vente', `Commande du site n° ${s.wooOrder} synchronisée — ${U.frDateTime(s.ts)}${done.length ? ' : ' + done.join(', ') : ''}`);
    Store.save('sales', 'clients');
    this.render();
    const other = Store.state.sales.find(x => x !== s && !x.cancelled && String(x.wooOrder || '') === String(s.wooOrder));
    const pend = WooCmd._recOf(o.id);
    U.toast(`✓ Commande n° ${s.wooOrder} trouvée sur le site (${U.eur(U.num(o.total))}${o.status ? ', ' + ({ completed: 'terminée', processing: 'en cours', 'on-hold': 'en attente', cancelled: 'annulée', refunded: 'remboursée', pending: 'paiement en attente', failed: 'échouée' }[o.status] || o.status) : ''})` + (done.length ? ' : ' + done.join(', ') + '.' : ' : rien à compléter.'), false, entry.id);
    if (other) setTimeout(() => U.toast(`⚠️ Cette commande est déjà liée à une autre vente (${U.frDateTime(other.ts)}) : doublon ?`, true), 1500);
    else if (pend) setTimeout(() => U.toast(`⚠️ Un panier en attente existe aussi pour cette commande (${pend.name}) : supprime-le s'il fait doublon.`, true), 1500);
  },
  setBoxtalRef(id, val) {
    const s = Store.state.sales.find(x => x.id === id); if (!s) return;
    const v = Ship.colisNum(val); if (v === (s.boxtalRef || '')) return;
    const snap = Store.snapshot('sales', s);
    if (v) s.boxtalRef = v; else delete s.boxtalRef;
    const entry = Store.commitSnapshot(snap, 'vente', `N° de colis — ${U.frDateTime(s.ts)} : ${v || 'retiré'}`);
    U.toast(!v ? 'Numéro de colis retiré.' : Ship.colisUrl(v) ? 'Numéro de colis enregistré.' : 'Enregistré, mais sans lien de suivi : il faut la « réf. transporteur » de Boxtal (8 chiffres).', !!v && !Ship.colisUrl(v), entry.id);
    Store.save('sales');
    this.render();   // le bouton Suivi apparaît à côté du numéro
  },
  /* Vente liée à une commande du site, ou envoyée vers Boxtal (boxtalOrder, 2026-12-27) → id de la commande : son suivi est lu par le site, sans référence à saisir */
  _trackId(s) {
    const id = String(s.wooId || s.wooOrder || (s.boxtalOrder && s.boxtalOrder.id) || '');
    return /^\d+$/.test(id) && typeof WooCmd !== 'undefined' && WooCmd._can() ? id : '';
  },
  showTracking(id) {
    const s = Store.state.sales.find(x => x.id === id); if (!s) return;
    const site = this._trackId(s); if (!site) return;
    U.modal({ title: s.wooId || s.wooOrder ? 'Commande du site n° ' + U.esc(s.wooOrder || site) : 'Envoi Boxtal n° ' + U.esc(s.boxtalOrder.number || site), body: `<div class="bx-card" data-bx-card="${site}">${WooCmd.trackCard(site)}</div><div class="mt">${WooCmd.linkBtn(site)}</div>`, hideOk: true });
    WooCmd.track(site);
  },
  /* Suivi dans la fiche : étapes Boxtal pour une commande du site ; sinon n° de colis saisi à la main → page de suivi Mondial Relay.
     (Boxtal refuse de lire les envois faits directement sur boxtal.com avec la clé du site : vérifié le 2026-12-27, réponse 403.) */
  _trackField(s, site) {
    const url = site ? '' : Ship.colisUrl(s.boxtalRef);
    return (site ? (WooCmd.trackSoon(site), `<span data-bx-chip="${site}">${WooCmd.trackChip(site)}</span><button class="btn-ghost btn-sm" onclick="Ventes.showTracking('${s.id}')" title="Étapes du colis, statut et référence, lus chez Boxtal">📦 Suivi</button>`)
      : (!s.boxtalRef && WooCmd.envoiPossible(s) ? `<button class="btn-ghost btn-sm" onclick="WooCmd.envoiForm('${s.id}')" title="Créer l'envoi dans Boxtal avec l'adresse du client ; le suivi s'affichera ici tout seul">${U.icon('send')} Envoyer vers Boxtal</button>` : '')
        + `<input type="text" value="${U.esc(s.boxtalRef || '')}" placeholder="n° de colis" aria-label="Numéro de colis Mondial Relay" title="Envoi fait directement sur Boxtal : colle la « réf. transporteur » (8 chiffres), page Envois expédiés" style="width:190px;" onchange="Ventes.setBoxtalRef('${s.id}',this.value)">`
        + (url ? `<a class="btn-ghost btn-sm" href="${U.esc(url)}" target="_blank" rel="noopener" title="Ouvrir le suivi du colis chez Mondial Relay">📦 Suivi</a>` : ''))
      + `<button class="btn-ghost btn-sm" onclick="WooCmd.openBoxtal()" title="Ouvrir la centrale d'expéditions Boxtal (envois à traiter) pour faire l'envoi">↗ Boxtal</button>`;
  },
  setShippingCost(id, val, ht, quiet) {
    const s = Store.state.sales.find(x => x.id === id); if (!s) return;
    const nw = ht ? Math.round(U.num(val) * (1 + U.num(Store.state.settings.vatRate ?? 20) / 100) * 100) / 100 : U.num(val);
    if (Math.abs(nw - U.num(s.shippingCost)) < 0.005) return;   // rien de changé (ex. valeur déjà enregistrée juste avant)
    const snap = Store.snapshot('sales', s);
    s.shippingCost = nw;
    const entry = Store.commitSnapshot(snap, 'vente', `Frais d'envoi — ${U.frDateTime(s.ts)} : ${U.eur(s.shippingCost)}`);
    U.toast('Frais d\'envoi mis à jour.', false, entry.id);
    Store.save('sales');
    document.querySelectorAll(`.ship-hint[data-sid="${id}"]`).forEach(h => { h.textContent = this._shipHint(s); });   // le « = x € TTC » suit la nouvelle valeur sans redessiner
    if (this.editTicketId && !quiet) this.render();
  },

  /* Frais de stand (coût de l'emplacement d'un marché) — saisi au retour d'événement,
     modifiable après coup ici. Imputé au bénéfice de cette vente/événement. */
  setEventFee(id, val) {
    const s = Store.state.sales.find(x => x.id === id); if (!s) return;
    const snap = Store.snapshot('sales', s);
    s.eventFee = U.num(val);
    const entry = Store.commitSnapshot(snap, 'vente', `Frais de stand — ${U.frDateTime(s.ts)} : ${U.eur(s.eventFee)}`);
    U.toast('Frais de stand mis à jour.', false, entry.id);
    Store.save('sales');
    if (this.editTicketId) this.render();
  },
  /* « Frais payés en espèces » (2026-10-03) : stand + repas + déplacement de cet événement payés en liquide → ils ne sortent pas de la banque (pointage bancaire de la Compta). */
  setEventFeeCash(id, on) {
    const s = Store.state.sales.find(x => x.id === id); if (!s) return;
    const snap = Store.snapshot('sales', s);
    s.eventFeeCash = !!on;
    const entry = Store.commitSnapshot(snap, 'vente', `Frais d'événement ${on ? 'payés en espèces' : 'payés par la banque'} — ${U.frDateTime(s.ts)}`);
    U.toast(on ? 'Frais payés en espèces : ils ne comptent plus dans la banque.' : 'Frais payés par la banque.', false, entry.id);
    Store.save('sales');
    if (this.editTicketId) this.render();
  },
  setDayFeeCash(key, on) { if (this.retourData) { (this.retourData.feeCash = this.retourData.feeCash || {})[key] = !!on; } },
  setCashFeeCash(on) { if (this.retourData) this.retourData.cashFeeCash = !!on; },
  /* Frais de repas de midi (2026-09-30, Antho paie à manger pour lui + sa compagne qui l'aide sur
     les événements) — saisi au retour d'événement, modifiable après coup ici. Même patron que
     setEventFee (frais de stand). */
  setMealFee(id, val) {
    const s = Store.state.sales.find(x => x.id === id); if (!s) return;
    const snap = Store.snapshot('sales', s);
    s.mealFee = U.num(val);
    const entry = Store.commitSnapshot(snap, 'vente', `Frais de repas — ${U.frDateTime(s.ts)} : ${U.eur(s.mealFee)}`);
    U.toast('Frais de repas mis à jour.', false, entry.id);
    Store.save('sales');
    if (this.editTicketId) this.render();
  },

  /* ─── Nom d'événement (2026-09-27) : sale.eventName, pour les stats par événement ───
     Suggestions = noms déjà utilisés (datalist), pour taper toujours le même nom. */
  eventNames() { return Store.eventList(); },
  eventNamesDatalist() { return ''; },
  /* Menu déroulant d'événement (référentiel Paramètres → Événements) + « ＋ Nouvel événement… »
     qui l'ajoute au référentiel sans quitter l'écran. `cb` = code JS appelé avec la valeur (v). */
  eventSelect(cur, cb, style, after) {
    const names = this.eventNames();
    if (cur && !names.includes(cur)) names.unshift(cur);
    return `<select style="${style || ''}" onchange="Ventes._pickEvent(this, v => { ${cb} }${after ? `, () => { ${after} }` : ''})"><option value="">— choisir —</option>${names.map(n => `<option ${n === cur ? 'selected' : ''} value="${U.esc(n)}">${U.esc(n)}</option>`).join('')}<option value="__new">＋ Nouvel événement…</option></select>`;
  },
  _pickEvent(sel, cb, after) {
    let v = sel.value;
    if (v === '__new') {
      /* Fenêtre de l'appli (DA caramel) au lieu du prompt() natif du navigateur. */
      sel.value = '';
      const ok = () => {
        const n = U.val('new_event_name').trim();
        if (!n) { U.toast('Donne un nom à l\'événement.', true); return false; }
        U.closeModal();
        const name = Params.addEvent(n) || n;
        cb(name);
        if (after) after(); else this.render();   // le nouvel événement apparaît aussitôt dans les autres menus (autres journées, espèces)
      };
      U.modal({
        title: '🎪 Nouvel événement', okLabel: 'Créer',
        body: `<div class="fg"><label>Nom de l'événement</label><input id="new_event_name" placeholder="ex : Marché de Noël Lyon" onkeydown="if(event.key==='Enter')document.getElementById('modalOk').click()"></div>
          <p class="muted" style="margin:0;">Ajouté à ta liste (Paramètres → Référentiels → Événements), où tu pourras compléter sa fiche : stand, km, péages…</p>`,
        onOk: ok
      });
      setTimeout(() => document.getElementById('new_event_name')?.focus(), 30);
      return;
    }
    cb(v);
  },
  setEventName(id, val) {
    const s = Store.state.sales.find(x => x.id === id); if (!s) return;
    const snap = Store.snapshot('sales', s);
    s.eventName = String(val || '').trim();
    const entry = Store.commitSnapshot(snap, 'vente', `Nom d'événement — ${U.frDateTime(s.ts)} : ${s.eventName || '(aucun)'}`);
    U.toast('Nom de l\'événement enregistré.', false, entry.id);
    Store.save('sales');
  },
  /* Choix d'un événement sur une journée → pré-remplit stand + déplacement depuis sa fiche
     (Paramètres → Événements). Si l'événement est déjà sur une autre journée de ce retour
     (marché sur 2 jours), on ne double pas : stand et trajet restent sur la 1re journée. */
  /* Touffu Agenda (2026-11-16, LECTURE SEULE) : si l'agenda a un événement ce jour-là, on propose son nom.
     Jamais appliqué tout seul ; rien n'est écrit dans Agenda. */
  _agenda: { list: null, busy: false },
  _loadAgenda() {
    const a = this._agenda;
    if (a.list !== null || a.busy || !Store.sb || !Store.session || App.isViewer || App.isTeam) return;
    a.busy = true;
    Store.sb.functions.invoke('agenda-evenements').then(({ data, error }) => {
      a.busy = false; a.list = (!error && data && data.ok && Array.isArray(data.evenements)) ? data.evenements : [];
      if (a.list.length && this.retourOpen) this.render();
    }).catch(() => { a.busy = false; a.list = []; });
  },
  /* Événements connus à proposer (2026-12-09) : d'abord l'agenda FUSIONNÉ dans Gestion (StoreAg, même appli depuis le 2026-12-04),
     puis l'ancien Touffu Agenda (Edge Function, pour les événements qui n'y auraient pas été recopiés). Même date + même nom = une seule fois. */
  _agendaEvents() {
    const loc = (typeof StoreAg !== 'undefined' ? StoreAg.actifs() : []).filter(e => (!e.kind || e.kind === 'evenement') && e.date && e.nom)
      .map(e => ({ date: e.date, nom: String(e.nom).trim(), partenaire: e.partenaire || '' }));
    const seen = new Set(loc.map(e => e.date + '|' + e.nom.toLowerCase()));
    return loc.concat((this._agenda.list || []).filter(e => e && e.nom && !seen.has(e.date + '|' + String(e.nom).trim().toLowerCase())));
  },
  _agendaHint(key) {
    this._loadAgenda();
    const cur = ((this.retourData && this.retourData.eventNames) || {})[key] || '';
    const l = this._agendaEvents().filter(e => e.date === key && e.nom && e.nom !== cur);
    return l.map(e => `<button class="btn-ghost btn-sm fit" title="Événement trouvé dans l\'agenda à cette date${e.partenaire ? ' (partenaire : ' + U.esc(e.partenaire) + ')' : ''}" onclick="Ventes.useAgendaName('${key}','${encodeURIComponent(e.nom)}')">📅 Agenda : ${U.esc(e.nom)} — utiliser</button>`).join('');
  },
  /* Emplacement et km notés sur l'événement de l'agenda (même date, même nom) → frais du retour (Antho 2026-12-28). Prioritaires sur la fiche habituelle
     du marché : c'est le vrai montant de CETTE édition. L'agenda compte l'emplacement en centimes. null = rien de noté pour ce champ ('0' noté = 0, gratuit). */
  _agendaFees(day, name) {
    const n = Ventes._evKey(name), out = { stand: null, km: null };
    if (!n || typeof StoreAg === 'undefined') return out;
    StoreAg.actifs().filter(e => (!e.kind || e.kind === 'evenement') && e.date === day && Ventes._evKey(e.nom) === n).forEach(e => {
      if (out.stand === null && CalcCaisse.rempli(e.emplacement)) out.stand = Number(e.emplacement) / 100;
      if (out.km === null && CalcCaisse.rempli(e.km)) out.km = Number(e.km);
    });
    return out;
  },
  _evKey(s) { return U.normSearch(String(s || '')).trim().replace(/\s+/g, ' '); },
  /* Frais proposés pour un événement ce jour-là : l'agenda d'abord, la fiche pour le reste (péages, champs vides) */
  _eventFees(day, name) {
    const a = this._agendaFees(day, name), det = this._travelFromFiche(name);
    if (a.km !== null) det.km = a.km || '';
    return { stand: a.stand !== null ? a.stand : U.num(Store.eventInfo(name).stand), det, agenda: [a.stand !== null ? 'emplacement' : '', a.km !== null ? 'km' : ''].filter(Boolean) };
  },
  _saidAgenda(what) { if (what.length) U.toast(`Repris de l'agenda : ${what.join(' et ')}.`); },
  useAgendaName(key, enc) {
    const name = decodeURIComponent(enc);
    if (!(Store.state.settings.events || []).includes(name)) Params.addEvent(name);
    this.setDayEventName(key, name);
  },
  setDayEventName(key, val) {
    const d = this.retourData; if (!d) return;
    const name = String(val || '').trim();
    d.eventNames = d.eventNames || {}; d.standFees = d.standFees || {}; d.travel = d.travel || {};
    d.eventNames[key] = name;
    const already = name && Object.keys(d.eventNames).some(k => k !== key && d.eventNames[k] === name);
    if (name && !already) {
      const e = this._eventFees(key, name), said = [];
      if (!U.num(d.standFees[key])) { if (e.stand) d.standFees[key] = e.stand; if (e.agenda.includes('emplacement')) said.push('emplacement'); }
      if (!U.num(d.travel[key])) {
        d.travelDet = d.travelDet || {};
        d.travelDet[key] = e.det;
        d.travel[key] = this.travelOf(d.travelDet[key]);
        if (e.agenda.includes('km')) said.push('km');
      }
      this._saidAgenda(said);
    }
    this.render();
  },
  /* Déplacement détaillé (2026-09-27, retour d'Antho) : on saisit km aller-retour, prix du litre et
     péages/parking — l'appli fait le calcul avec la consommation du véhicule (Réglages financiers).
     det = {km, cons (L/100 km), fuel (€/L), tolls (€)}. Le montant en € (travelCost) reste ce qui est compté.
     Coût carburant = km × conso/100 × prix du litre (la conso est visible et modifiable, défaut = réglages). */
  _defDet() { const S = Store.state.settings; return { km: '', cons: U.num(S.fuelConsumption ?? 7), fuel: U.num(S.fuelPrice ?? 1.85), tolls: '' }; },
  travelOf(det) {
    if (!det) return 0;
    const cons = det.cons === '' || det.cons == null ? U.num(Store.state.settings.fuelConsumption ?? 7) : U.num(det.cons);
    return Math.round((U.num(det.km) * cons / 100 * U.num(det.fuel) + U.num(det.tolls)) * 100) / 100;
  },
  _travelFromFiche(name) {
    const e = name ? Store.eventInfo(name) : {};
    return Object.assign(this._defDet(), { km: U.num(e.km) || '', tolls: (U.num(e.tolls) + U.num(e.other)) || '' });
  },
  /* target : 'd:<journée>' (retour), 'cash' (ventes espèces), 's:<id vente>' (ticket déjà validé). */
  travelWidget(det, target, fallbackTotal) {
    det = det || this._defDet();
    const tid = 'tw_' + target.replace(/[^\w-]/g, '_');
    const empty = !U.num(det.km) && !U.num(det.tolls);
    const total = empty && U.num(fallbackTotal) ? U.num(fallbackTotal) : this.travelOf(det);
    if (det.cons === '' || det.cons == null) det = Object.assign({}, det, { cons: this._defDet().cons });
    const inp = (f, w, step) => `<input type="number" min="0" step="${step}" value="${det[f] === '' || det[f] == null ? '' : U.num(det[f])}" placeholder="0" style="width:${w}px;text-align:center;" onchange="Ventes.setTravelPart('${target}','${f}',this.value)">`;
    return `<span class="travel-split">
      ${inp('km', 70, 1)}<span class="muted">km A/R ·</span>${inp('cons', 58, 0.1)}<span class="muted">L/100 km ×</span>${inp('fuel', 64, 0.01)}<span class="muted">€/L +</span>${inp('tolls', 64, 0.01)}<span class="muted">€ péages</span>
      <span style="white-space:nowrap;"><span class="muted">=</span> <b class="sensitive" id="${tid}">${U.eur(total)}</b></span></span>`;
  },
  setTravelPart(target, field, val) {
    const v = val === '' ? '' : U.num(val);
    let cost;
    if (target.startsWith('s:')) {
      const s = Store.state.sales.find(x => x.id === target.slice(2)); if (!s) return;
      const snap = Store.snapshot('sales', s);
      s.travelDet = s.travelDet || this._defDet();
      s.travelDet[field] = v;
      s.travelCost = cost = this.travelOf(s.travelDet);
      const entry = Store.commitSnapshot(snap, 'vente', `Frais de déplacement — ${U.frDateTime(s.ts)} : ${U.eur(cost)}`);
      U.toast('Frais de déplacement mis à jour.', false, entry.id);
      Store.save('sales');
    } else {
      const d = this.retourData; if (!d) return;
      d.travelDet = d.travelDet || {};
      const k = target === 'cash' ? '__cash' : target.slice(2);
      d.travelDet[k] = d.travelDet[k] || this._defDet();
      d.travelDet[k][field] = v;
      cost = this.travelOf(d.travelDet[k]);
      if (target === 'cash') d.cashTravel = cost; else (d.travel = d.travel || {})[k] = cost;
    }
    const el = document.getElementById('tw_' + target.replace(/[^\w-]/g, '_'));
    if (el) el.textContent = U.eur(cost);
  },
  setCashEventName(val) {
    const d = this.retourData; if (!d) return;
    d.cashEventName = String(val || '').trim();
    const onDay = d.cashEventName && Object.values(d.eventNames || {}).includes(d.cashEventName);
    if (d.cashEventName && !onDay) {
      const e = this._eventFees(d.cashDate, d.cashEventName), said = [];
      if (!U.num(d.cashStandFee)) { if (e.stand) d.cashStandFee = e.stand; if (e.agenda.includes('emplacement')) said.push('emplacement'); }
      if (!U.num(d.cashTravel)) {
        d.travelDet = d.travelDet || {};
        d.travelDet.__cash = e.det;
        d.cashTravel = this.travelOf(d.travelDet.__cash);
        if (e.agenda.includes('km')) said.push('km');
      }
      this._saidAgenda(said);
    }
    this.render();
  },

  toggleShippingCharged(id) {
    const s = Store.state.sales.find(x => x.id === id); if (!s || s.delivery !== 'livraison') return;
    const snap = Store.snapshot('sales', s);
    s.shippingChargedToCustomer = !s.shippingChargedToCustomer;
    s.shippingFeeCollected = s.shippingChargedToCustomer ? U.num(Store.state.settings.shippingCost ?? 6.8) : 0;
    const entry = Store.commitSnapshot(snap, 'vente', `Port client — ${U.frDateTime(s.ts)} : ${s.shippingChargedToCustomer ? 'facturé' : 'offert'}`);
    U.toast(s.shippingChargedToCustomer ? 'Frais de port marqués facturés au client.' : 'Frais de port marqués offerts.', false, entry.id);
    Store.save('sales');
    this.render();
  },

  /* ══════════ HISTORIQUE DES SORTIES (2026-09-29, refonte demandée par Antho) ══════════
     Une ligne par vente (repliée), filtres période / stock / origine / recherche, tri, 25 par page,
     suppression ciblée (une vente ou une sélection) et changement d'origine d'une vente. */
  _saleOrigin(s) { return s.historical ? 'import' : s.fromImport ? 'retour' : 'manual'; },
  /* Nature d'une vente : 'event' (marché / salon), 'direct' (commande d'un client, retrait ou livraison) ou 'online'.
     ≠ stock utilisé (s.source) : une commande de client peut très bien être prise dans le stock événement.
     Explicite si s.origin existe ; sinon déduit : vente tirée du stock événement MAIS avec un nom de client, sans nom d'événement,
     sans import ni frais de stand / déplacement = commande de client (donc « directe »). */
  _saleKind(s) {
    if (s.origin) return s.origin;
    if (s.channel === 'online') return 'online';
    if ((s.historical || s.fromImport) && !s.eventName && this._isOrderTicket(s)) return 'direct';
    if (s.source === 'event') return (s.customerName && !s.eventName && !s.fromImport && !s.historical && !U.num(s.eventFee) && !U.num(s.travelCost) && !U.num(s.mealFee)) ? 'direct' : 'event';
    return 'direct';
  },
  /* Ticket importé de SumUp qui n'encaisse qu'une commande de client (2026-12-20, stats « d'où vient ton CA ») : toutes ses lignes sont
     « commande … » (ex. « commande Touffu pour Boss du 17.04 »), éventuellement avec un « Montant personnalisé ». Une journée de marché
     a des lignes de produits : elle reste un événement. */
  _isOrderTicket(s) {
    const names = (s.items || []).map(i => String(i.name || '').trim().toLowerCase()).filter(Boolean);
    return names.some(n => /^commande\b/.test(n)) && names.every(n => /^commande\b/.test(n) || /^montant personnalis/.test(n));
  },
  PAYMENTS: [['sumup', '💳 SumUp'], ['stripe', '🌐 En ligne (Stripe)'], ['virement', '🏦 Virement'], ['cash', '💵 Espèces']],
  setPayment(id, v) {   // le client change d'avis après coup (virement → espèces…) : les frais de paiement se recalculent tout seuls
    const s = Store.state.sales.find(x => x.id === id); if (!s || !this.PAYMENTS.some(p => p[0] === v) || s.payment === v) return;
    const snap = Store.snapshot('sales', s), old = this.paymentLabel(s);
    s.payment = v;
    const entry = Store.commitSnapshot(snap, 'vente', `Paiement — ${U.frDateTime(s.ts)} : ${old} → ${this.paymentLabel(s)}`);
    Store.save('sales'); this.render(); U.toast('Moyen de paiement mis à jour.', false, entry.id);
  },
  paySelect(s) { return `<select onchange="Ventes.setPayment('${s.id}',this.value)">${(this.PAYMENTS.some(p => p[0] === s.payment) ? [] : [['', '—']]).concat(this.PAYMENTS).map(p => `<option value="${p[0]}" ${p[0] === (s.payment || '') ? 'selected' : ''}>${p[1]}</option>`).join('')}</select>`; },
  /* Vrai événement (marché) = stock événement ET pas une vente en ligne. */
  _isEventSale(s) { return this._saleKind(s) === 'event'; },
  histFiltered() {
    const f = this.histF, now = new Date(), y = now.getFullYear();
    let lo = -Infinity, hi = Infinity;
    if (f.period === '30') lo = Date.now() - 30 * 864e5;
    else if (f.period === 'year') lo = new Date(y, 0, 1).getTime();
    else if (f.period === 'lastyear') { lo = new Date(y - 1, 0, 1).getTime(); hi = new Date(y, 0, 1).getTime() - 1; }
    else if (f.period === 'custom') { if (f.from) lo = new Date(f.from + 'T00:00:00').getTime(); if (f.to) hi = new Date(f.to + 'T23:59:59').getTime(); }
    const q = (f.q || '').trim().toLowerCase();
    const list = Store.state.sales.filter(s => {
      if (s.ts < lo || s.ts > hi) return false;
      if (f.src !== 'all' && this._saleKind(s) !== f.src) return false;
      if (f.origin !== 'all' && this._saleOrigin(s) !== f.origin) return false;
      if (q) {
        const hay = [Clients.show(s.customerName), s.devisNo, s.discountCode, s.eventName, ...(s.items || []).flatMap(i => [i.name, i.label, i.sku, i.desc])].filter(Boolean).join(' ').toLowerCase();
        if (!U.has(hay, q)) return false;
      }
      return true;
    });
    const dir = f.dir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      if (f.sort === 'total') return dir * (U.num(a.total) - U.num(b.total)) || b.ts - a.ts;
      if (f.sort === 'name') return dir * U.sortFr(a.items[0]?.name || '', b.items[0]?.name || '') || b.ts - a.ts;
      if (f.sort === 'payment') return dir * U.sortFr(this.paymentLabel(a), this.paymentLabel(b)) || b.ts - a.ts;
      return dir * (a.ts - b.ts);
    });
    return list;
  },
  setHistF(k, val) { this.histF[k] = val; if (k !== 'page') this.histF.page = 1; this.render(); if (k === 'q') U.refocus('hist_q'); },
  setHistorySort(key) {
    const f = this.histF;
    if (f.sort === key) f.dir = f.dir === 'asc' ? 'desc' : 'asc';
    else { f.sort = key; f.dir = key === 'date' || key === 'total' ? 'desc' : 'asc'; }
    f.page = 1; this.render();
  },
  toggleHistOpen(id, keepInView) {
    this._histOpen[id] = !this._histOpen[id]; this.render();
    // Replié depuis le bas d'une longue liste : on remet la vente à l'écran (sinon on se retrouve plus bas).
    if (keepInView) { const el = document.getElementById('hist-' + id); if (el) window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + window.scrollY - 140)); }
  },
  histOpenAll(open) { if (open) this.histFiltered().slice((this.histF.page - 1) * 25, this.histF.page * 25).forEach(s => { this._histOpen[s.id] = true; }); else this._histOpen = {}; this.render(); },
  toggleHistSel(id, on) { if (on) this._histSel[id] = true; else delete this._histSel[id]; this.render(); },
  histSelectList(ids, on) { ids.forEach(id => { if (on) this._histSel[id] = true; else delete this._histSel[id]; }); this.render(); },
  histSelectPeriod() { this.histSelectList(this.histFiltered().map(s => s.id), true); },
  _selIds() { return Object.keys(this._histSel).filter(id => Store.state.sales.some(s => s.id === id)); },

  /* Changer l'origine d'une vente (ou de la sélection) : 🌐 en ligne / 🏪 directe / 🎪 événement.
     Ne touche pas au stock : c'est une étiquette pour les statistiques. Quitter « événement »
     retire le nom d'événement (sinon la vente resterait comptée dans les stats par événement). */
  setSaleOrigin(ids, o) {
    ids = [].concat(ids);
    const sales = Store.state.sales.filter(s => ids.includes(s.id));
    if (!sales.length || !['online', 'direct', 'event'].includes(o)) return;
    const snaps = sales.map(s => Store.snapshot('sales', s));
    sales.forEach(s => {
      if (o === 'event') { s.source = 'event'; s.channel = 'direct'; }
      else { s.source = 'general'; s.channel = o; if (s.eventName) { s.eventName = ''; } }
      s.origin = o;   // choix explicite : prime sur la déduction automatique
    });
    const lbl = { online: 'En ligne', direct: 'Directe', event: 'Événement' }[o];
    const entry = Store.log('vente', `Origine changée → ${lbl} (${sales.length} vente(s))`, { type: 'restoreBatch', data: snaps });
    Store.save('sales'); this.render();
    U.toast(`${sales.length} vente(s) passée(s) en « ${lbl} ».`, false, entry.id);
  },

  /* Suppression ciblée. Import historique / vente annulée / sans mouvement de stock : simple retrait.
     Vraie vente qui avait retiré du stock : on demande « remettre le stock » ou « supprimer seulement ». */
  async deleteSales(ids) {
    ids = [].concat(ids).filter(id => Store.state.sales.some(s => s.id === id));
    if (!ids.length) return;
    const sales = Store.state.sales.filter(s => ids.includes(s.id));
    const invd = sales.filter(s => s.invoice);
    if (invd.length) { U.alert('Une facture a été émise pour ' + (invd.length > 1 ? 'ces ventes' : 'cette vente') + ' (' + invd.map(s => s.invoice.no).join(', ') + ') : une facture se conserve (10 ans), on ne la supprime pas. Tu peux annuler la vente si besoin.', '🧾 Suppression impossible'); return; }
    const withStock = sales.filter(s => !s.historical && !s.cancelled && (s.undoOps || []).length);
    const tot = sales.reduce((a, s) => a + (s.cancelled ? 0 : U.num(s.total)), 0);
    const what = sales.length === 1 ? `la vente du ${U.frDateTime(sales[0].ts)} (${U.eur(sales[0].total)})` : `${sales.length} ventes (${U.eur(tot)})`;
    if (!withStock.length) {
      if (!await U.confirm(`Supprimer ${what} de l'historique ? Elle(s) disparai(ssen)t aussi des statistiques. Le stock n'est pas modifié. (Annulable depuis le Journal.)`)) return;
      this._doDelete(ids, false); return;
    }
    this._pendingDel = ids;
    U.modal({
      title: '🗑️ Supprimer ' + (sales.length === 1 ? 'cette vente' : 'ces ventes'), hideOk: true,
      body: `<p>${what.charAt(0).toUpperCase() + what.slice(1)} — dont <b>${withStock.length}</b> qui ${withStock.length > 1 ? 'avaient' : 'avait'} retiré du stock.</p>
        <p class="muted">Que faire du stock retiré par ${withStock.length > 1 ? 'ces ventes' : 'cette vente'} ?</p>
        <div style="display:flex;flex-direction:column;gap:8px;margin-top:10px;">
          <button class="btn-cta" onclick="Ventes._doDelete(Ventes._pendingDel,true)">↩️ Supprimer et remettre le stock</button>
          <button class="btn-ghost" onclick="Ventes._doDelete(Ventes._pendingDel,false)">🗑️ Supprimer seulement (le stock ne bouge pas)</button>
        </div>`
    });
  },
  _doDelete(ids, restock) {
    if (!ids || !ids.length) return;
    const sales = Store.state.sales.filter(s => ids.includes(s.id));
    const snaps = sales.map(s => Store.snapshot('sales', s));
    const domains = new Set(['sales']);
    if (restock) {
      const seen = new Set();
      sales.filter(s => !s.historical && !s.cancelled).forEach(s => (s.undoOps || []).forEach(op => {
        const dom = op.kind === 'A' ? 'catalogA' : op.kind === 'C' ? 'consumables' : 'stockM';
        const it = Store.state[dom].find(x => x.id === op.pId);
        if (it && !seen.has(dom + op.pId)) { seen.add(dom + op.pId); snaps.push(Store.snapshot(dom, it)); domains.add(dom); }
      }));
      sales.filter(s => !s.historical && !s.cancelled).forEach(s => (s.undoOps || []).forEach(op => this.applyUndoOp(op)));
    }
    Store.state.sales = Store.state.sales.filter(s => !ids.includes(s.id));
    ids.forEach(id => { delete this._histSel[id]; delete this._histOpen[id]; });
    this._pendingDel = null;
    const entry = Store.log('vente', `${sales.length} vente(s) supprimée(s) de l'historique` + (restock ? ' — stock remis' : ''), { type: 'restoreBatch', data: snaps });
    Store.save(...domains);
    if (document.getElementById('modalBg')) U.closeModal();
    this.render();
    U.toast(`${sales.length} vente(s) supprimée(s)` + (restock ? ', stock remis' : '') + '.', false, entry.id);
  },

  _isRealEvent(s) { return this._isEventSale(s) && !!(s.eventName || s.fromImport || U.num(s.eventFee) || U.num(s.travelCost) || U.num(s.mealFee)); },
  historyTable() {
    const f = U.syncFilters('ventes_hist', this.histF) || this.histF;
    const all = this.histFiltered();
    const PER = 25;
    const pages = Math.max(1, Math.ceil(all.length / PER));
    if (f.page > pages) f.page = pages;
    const pageList = all.slice((f.page - 1) * PER, f.page * PER);
    const active = all.filter(s => !s.cancelled);
    const caTot = active.reduce((a, s) => a + U.num(s.total), 0);
    const today = Store.state.sales.filter(s => !s.cancelled && new Date(s.ts).toDateString() === new Date().toDateString());
    const caJour = today.reduce((a, s) => a + s.total, 0);
    const sel = this._selIds();
    const pageIds = pageList.map(s => s.id);
    const allPageSel = pageIds.length && pageIds.every(id => this._histSel[id]);
    const pBtn = (k, l) => `<button class="${f.period === k ? 'btn-cta' : 'btn-ghost'} btn-sm" onclick="Ventes.setHistF('period','${k}')">${l}</button>`;
    const sortBtn = (key, label) => `<button class="${f.sort === key ? 'btn-cta' : 'btn-ghost'} btn-sm" onclick="Ventes.setHistorySort('${key}')">${label} ${f.sort === key ? (f.dir === 'asc' ? '▲' : '▼') : ''}</button>`;
    const originBadge = s => s.historical ? '<span class="badge" title="Import historique : n\'a pas touché au stock">📚 historique</span>' : s.fromImport ? '<span class="badge" title="Import d\'un retour d\'événement SumUp">📥 retour</span>' : '';
    const kindLbl = s => ({ online: 'En ligne', event: 'Événement', direct: 'Directe' })[this._saleKind(s)];
    const field = (label, html) => `<span class="sh-field"><span class="sh-lbl">${label}</span>${html}</span>`;
    // Regroupement visuel (2026-09-30) : Antho a fait un retour d'événement avec ventes SumUp +
    // espèces → même événement, même journée de marché, mais 2 tickets séparés (frais de
    // paiement corrects, cf. la remarque plus haut sur les frais SumUp) donc 2 totaux distincts,
    // pénible à additionner à la main. On garde les 2 tickets tels quels (actions individuelles
    // Modifier/Annuler/🗑 conservées) mais on les rapproche visuellement (fond légèrement teinté
    // commun) et on affiche UN sous-total combiné juste après, dès que ≥2 tickets ADJACENTS dans
    // la liste triée/affichée partagent le même nom d'événement et la même « journée de marché »
    // (frontière à 5h, comme _marketDay — un marché nocturne ne casse pas le groupe à minuit).
    // Le vrai total tous tickets confondus, agrégé sur tout l'historique (pas seulement 2
    // tickets adjacents), existe déjà dans Statistiques → 🎪 Événements.
    const rowHtml = (s, grouped) => {
      const open = !!this._histOpen[s.id];
      const nTodo = s.items.filter(i => i.todo === 'open').length;
      // Colonnes FIXES (grille .hist-row) alignées sur la ligne de titres (2026-09-29).
      const head = `<tr id="hist-${s.id}" class="sale-head hist-click${open ? ' sale-open sale-first' : ''}${grouped ? ' hist-grouped' : ''} ${s.cancelled ? 'dim' : ''}${this._histSel[s.id] ? ' is-sel' : ''}" title="${open ? 'Cliquer pour replier' : 'Cliquer pour déplier'}" onclick="Ventes._rowClick(event,'${s.id}')"><td colspan="9"><div class="hist-row">
          <span class="hc-cb"><input type="checkbox" class="hist-cb" ${this._histSel[s.id] ? 'checked' : ''} title="Sélectionner" onclick="event.stopPropagation();Ventes.toggleHistSel('${s.id}',this.checked)"></span>
          <span class="hc-tg"><button class="btn-icon hist-tg" title="${open ? 'Replier' : 'Voir les articles'}">${open ? '▾' : '▸'}</button></span>
          <span class="hc-date sh-date">${U.frDateTime(s.ts)}</span>
          <span class="hc-kind"><span class="badge info">${kindLbl(s)}</span>${originBadge(s) ? ' ' + originBadge(s) : ''}</span>
          <span class="hc-ev">${s.eventName ? `<span class="sh-event" title="${U.esc(s.eventName)}${s.customerName ? ' — client : ' + U.esc(Clients.show(s.customerName)) : ''}">🎪 ${U.esc(s.eventName)}</span>` : s.customerName ? `<span title="Client">👤 ${U.esc(Clients.show(s.customerName))}</span>` : '<span class="muted">—</span>'}</span>
          <span class="hc-pay">${this.paymentLabel(s)}</span>
          <span class="hc-prod muted" title="${U.esc(s.items.map(i => i.name).join(', '))}">${nTodo && !s.cancelled ? `<button class="btn-ghost btn-sm hc-todo" title="${nTodo} article(s) pas encore déduit(s) du stock" onclick="Ventes.openTodo()">🧩 ${nTodo}</button> ` : ''}${s.items.length ? U.esc(s.items[0].name) + (s.items.length > 1 ? ` <b>+${s.items.length - 1}</b>` : '') : '—'}</span>
          <span class="hc-n">${s.items.length}</span>
          <span class="hc-tot"><b>${U.eur(s.total)}</b>${s.cancelled || s.historical ? '' : `<br><span class="sensitive ${Pricing.saleProfit(s).net >= 0 ? 'pos' : 'neg'}" style="font-size:.72rem;" title="Bénéfice net de cette commande (après coûts, frais et cotisations)">net ${U.eur(Pricing.saleProfit(s).net)}</span>`}</span>
          <span class="hc-act"><span class="a1">${!s.cancelled ? `<button class="btn-ghost btn-sm" title="${this._isEventSale(s) ? 'Événement, frais de stand, consommables, prix' : 'Frais d envoi, consommables (carton), prix'}" onclick="Ventes.editEventTicket('${s.id}')">${this._isEventSale(s) ? '🎪' : '✏️'} <span class="bt-l">Modifier</span></button>` : ''}</span><span class="a2">${s.cancelled ? '<span class="badge bad">annulée</span>' : s.historical ? '' : `<button class="btn-ghost btn-sm" title="Annuler la sortie et remettre le stock (la vente reste, marquée annulée)" onclick="Ventes.cancelSale('${s.id}')">Annuler</button>`}</span><span class="a3"><button class="btn-ghost btn-sm" title="Supprimer de l'historique" onclick="Ventes.deleteSales('${s.id}')">🗑</button></span></span>
        </div></td></tr>`;
      if (!open) return head;
      const kind = this._saleKind(s), site = s.delivery === 'livraison' && !s.cancelled ? this._trackId(s) : '';
      const summaryRow = s.cancelled ? '' : `<tr class="sale-detail sale-open"><td colspan="9"><details class="fold" ${this._sumOpen && this._sumOpen[s.id] ? 'open' : ''} ontoggle="Ventes._sumOpen=Ventes._sumOpen||{};Ventes._sumOpen['${s.id}']=this.open"><summary><b>🧮 Résumé de cette commande</b> <span class="sensitive ${Pricing.saleProfit(s).net >= 0 ? 'pos' : 'neg'}">bénéfice net ${U.eur(Pricing.saleProfit(s).net)}</span></summary><div class="fold-body sensitive">${this.saleSummaryHTML(s)}</div></details></td></tr>`;
      const detail = `<tr class="sale-detail sale-open ${s.cancelled ? 'dim' : ''}"><td colspan="9"><div class="sh-info">
          <button class="btn-ghost btn-sm" title="Replier cette vente" onclick="Ventes.toggleHistOpen('${s.id}')">▴ Replier</button>
          ${!s.cancelled && !s.historical && kind !== 'online' ? `<button class="btn-ghost btn-sm" title="Ajouter les SKU de cette vente à la liste Synchro WooCommerce" onclick="Woo.addSaleToSync('${s.id}')">📤 Synchro WooCommerce</button>` : ''}
          ${field('Origine', `<select class="hist-origin" onchange="Ventes.setSaleOrigin('${s.id}',this.value)"><option value="online" ${kind === 'online' ? 'selected' : ''}>🌐 En ligne</option><option value="direct" ${kind === 'direct' ? 'selected' : ''}>🏪 Directe</option><option value="event" ${kind === 'event' ? 'selected' : ''}>🎪 Événement</option></select>`)}
          ${field('Client', `<input type="text" data-clcombo autocomplete="off" placeholder="client ou chien…" value="${U.esc(Clients.show(s.customerName || ''))}" style="width:170px;" onchange="Ventes.setCustomerName('${s.id}',this.value)">`)}
          ${s.devisNo ? field('Devis n°', U.esc(s.devisNo)) : ''}${s.invoice || (!s.cancelled && !s.historical && !Clients.ro()) ? field('Facture', `<button class="btn-ghost btn-sm" onclick="Facture.open('${s.id}')" title="${s.invoice ? 'Revoir / réimprimer la facture émise' : 'Créer la facture de cette vente (coordonnées du client, numéro attribué à l\'émission)'}">${s.invoice ? '🧾 ' + U.esc(s.invoice.no) : '🧾 Créer la facture'}</button>`) : ''}${s.pro ? field('Vente', '🏢 pro (revente)') : ''}
          ${s.cancelled ? '' : field('Paiement', this.paySelect(s))}
          ${field('Remise', this.deliveryLabel(s))}
          ${s.balanceApplied ? field(s.balanceApplied > 0 ? 'Avoir déduit' : 'Solde réglé', U.eur(Math.abs(s.balanceApplied))) : ''}
          ${s.cancelled ? (s.discountPct ? field('Réduction', '−' + U.qty(s.discountPct) + ' %' + (s.discountCode ? ' · code ' + U.esc(s.discountCode) : '')) : '') : field('Réduction %', `<input type="number" step="0.5" min="0" max="99" value="${U.num(s.discountPct) || ''}" placeholder="0" style="width:70px;" onchange="Ventes.setDiscount('${s.id}',this.value)">${s.discountAmount ? ` <span class="muted">(−${U.eur(s.discountAmount)})</span>` : ''}`)}${!s.cancelled ? field('Code', `<input type="text" value="${U.esc(s.discountCode || '')}" placeholder="code" data-clcombo="codes" autocomplete="off" style="width:120px;" onchange="Ventes.setDiscountCode('${s.id}',this.value)">`) : ''}
          ${s.delivery === 'livraison' ? field('Port client', `<span class="badge ${s.shippingChargedToCustomer ? 'info' : 'warn'}" style="cursor:pointer;" title="Cliquer pour changer" onclick="Ventes.toggleShippingCharged('${s.id}')">${s.shippingChargedToCustomer ? `✅ Facturé (${U.eur(s.shippingFeeCollected)})` : '❌ Offert'}</span>`) : ''}
          ${s.delivery === 'livraison' ? field('Frais d\'envoi', this._shipField(s, 'width:130px;')) : ''}
          ${s.delivery === 'livraison' && !s.cancelled ? field('Suivi du colis', `<span class="bx-field">${this._trackField(s, site)}</span>`) : ''}
          ${s.wooOrder || this._saleKind(s) === 'online' ? field('Commande du site', `<input type="text" inputmode="numeric" value="${U.esc(s.wooOrder || '')}" placeholder="n° commande" style="width:110px;" onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur();}" onchange="Ventes.setWooOrder('${s.id}',this.value)" title="Numéro de commande WooCommerce (ex. 115316) : à la validation, la commande est relue sur le site et complète la vente (client, port, réf. Boxtal, code). Vide = retirer le lien.">${s.wooOrder ? ' ' + WooCmd.linkBtn(s.wooId || s.wooOrder) + (WooCmd._can() ? ` <button class="btn-ghost btn-sm" onclick="Ventes.syncWooOrder('${s.id}')" title="Relire cette commande sur le site et compléter la vente">🔄</button>` : '') : ''}<span data-woo-sync="${s.id}" style="font-size:.8rem;margin-left:6px;">${this._wooSyncing[s.id] ? '⏳ Synchro…' : ''}</span>`) : ''}
          ${this._isRealEvent(s) ? field('Frais stand', `<input type="number" step="0.01" min="0" value="${U.num(s.eventFee)}" style="width:80px;" onchange="Ventes.setEventFee('${s.id}',this.value)">`) : ''}
          ${this._isRealEvent(s) ? field('Repas', `<input type="number" step="0.01" min="0" value="${U.num(s.mealFee)}" style="width:80px;" onchange="Ventes.setMealFee('${s.id}',this.value)">`) : ''}
          ${this._isRealEvent(s) ? field('Déplacement', `<span class="sensitive" title="Détail km / carburant / péages : bouton 🎪 Modifier">${U.eur(s.travelCost)}</span>`) : ''}
          ${this._isRealEvent(s) ? field('Frais en espèces', `<input type="checkbox" ${s.eventFeeCash ? 'checked' : ''} title="Coché : stand, repas et déplacement payés en liquide (ne sortent pas de la banque)" onchange="Ventes.setEventFeeCash('${s.id}',this.checked)">`) : ''}
        </div></td></tr>`;
      const items = s.items.map((i, ix) => `<tr class="sale-open hist-item ${s.cancelled ? 'dim' : ''}">
        <td class="col-name hi-name" style="text-align:left;"><b>${U.esc(i.name)}</b>${i.kind === 'C' ? this._consoDimsTxt(i.pId) : ''}${U.num(i.pack) >= 2 ? ` <span class="badge info">${U.qty(i.packs)} lot${i.packs > 1 ? 's' : ''} de ${i.pack}</span>` : ''}${i.free ? ' <span class="badge ok">🎁 Offert</span>' : ''}</td>
        <td class="hi-var" data-l="Variante">${i.label ? U.esc(i.label) : '—'}</td>
        <td class="hi-sku" data-l="SKU">${i.sku ? `<span class="tag">${U.esc(i.sku)}</span>` : '—'}</td>
        <td class="hi-lot" data-l="Lot / DLUO">${i.todo === 'open' ? `<span class="badge warn">🧩 à traiter</span>` : i.deducted === false ? `<span class="badge info">${i.todo === 'caOnly' ? '💶 CA seul' : '✔ fait à la main'}</span>` : i.lotLabel ? `<span class="tag">${U.esc(i.lotLabel)}</span>` : '—'}</td>
        <td class="num hi-q" data-l="Qté">${U.qty(i.qty)}</td>
        <td class="num hi-pu" data-l="Prix U.">${U.eur(i.price)}</td>
        <td class="num sensitive hi-cu" data-l="Coût U." style="white-space:nowrap;">${this._itemCostCell(i, s.cancelled ? '' : s.id, ix)}</td>
        <td class="num hi-tot" data-l="Total"><b>${U.eur(i.price * i.qty)}</b></td>
        <td class="num sensitive hi-mg" data-l="Marge">${this._itemMarginCell(i)}</td>
      </tr>`).join('');
      return head + detail + summaryRow + `<tr class="hist-items-h sale-open"><th class="col-name" style="text-align:left;">Produit</th><th>Variante</th><th>SKU</th><th>Lot / DLUO</th><th class="num">Qté</th><th class="num">Prix U.</th><th class="num sensitive" title="Coût de revient par unité vendue (figé à la vente)">Coût U.</th><th class="num">Total</th><th class="num sensitive" title="Marge brute de la ligne : prix de vente − coût de revient (et en % du prix)">Marge</th></tr>` + items + `<tr class="hist-fold-foot sale-open sale-last"><td colspan="9"><button class="btn-ghost btn-sm" onclick="Ventes.toggleHistOpen('${s.id}',true)">▴ Replier cette vente (${s.items.length} article(s))</button></td></tr><tr class="sale-gap"><td colspan="9"></td></tr>`;
    };
    const rowsArr = [];
    for (let gi = 0; gi < pageList.length;) {
      const s0 = pageList[gi];
      let gj = gi;
      if (s0.eventName) {
        const dayKey = this._marketDay(s0.ts);
        while (gj + 1 < pageList.length && pageList[gj + 1].eventName === s0.eventName && this._marketDay(pageList[gj + 1].ts) === dayKey) gj++;
      }
      const group = pageList.slice(gi, gj + 1);
      const grouped = group.length > 1;
      group.forEach(gs => rowsArr.push(rowHtml(gs, grouped)));
      if (grouped) {
        const sum = group.filter(x => !x.cancelled).reduce((a, x) => a + U.num(x.total), 0);
        rowsArr.push(`<tr class="hist-group-sub"><td colspan="9"><div class="hist-row">
          <span class="hc-cb"></span><span class="hc-tg"></span><span class="hc-date"></span><span class="hc-kind"></span>
          <span class="hc-ev">🎪 Total ${U.esc(s0.eventName)}</span><span class="hc-pay muted">${group.length} tickets</span><span class="hc-prod"></span><span class="hc-n"></span>
          <span class="hc-tot"><b>${U.eur(sum)}</b></span><span class="hc-act"></span>
        </div></td></tr>`);
      }
      gi = gj + 1;
    }
    const rowsHtml = rowsArr.join('');
    const pager = pages > 1 ? `<div class="hist-pager"><button class="btn-ghost btn-sm" ${f.page <= 1 ? 'disabled' : ''} onclick="Ventes.setHistF('page',${f.page - 1})">◀</button>
      ${Array.from({ length: pages }, (_, i) => i + 1).filter(n => n === 1 || n === pages || Math.abs(n - f.page) <= 2).map((n, i, arr) => (i && n - arr[i - 1] > 1 ? '<span class="muted">…</span>' : '') + `<button class="${n === f.page ? 'btn-cta' : 'btn-ghost'} btn-sm" onclick="Ventes.setHistF('page',${n})">${n}</button>`).join('')}
      <button class="btn-ghost btn-sm" ${f.page >= pages ? 'disabled' : ''} onclick="Ventes.setHistF('page',${f.page + 1})">▶</button></div>` : '';
    return `<p class="muted">Aujourd'hui : <b>${U.eur(caJour)}</b> (${today.length} sorties)</p>
      <div class="hist-filters">
        <div class="hist-periods"><span class="muted">Période :</span>${pBtn('30', '30 derniers jours')}${pBtn('year', 'Cette année')}${pBtn('lastyear', 'Année dernière')}${pBtn('all', 'Tout')}${pBtn('custom', 'Du… au…')}
          ${f.period === 'custom' ? `<input type="date" value="${f.from}" onchange="Ventes.setHistF('from',this.value)"> <span class="muted">au</span> <input type="date" value="${f.to}" onchange="Ventes.setHistF('to',this.value)">` : ''}</div>
        <div class="grid c3">
          <div class="fg mb0"><label>Stock / canal</label><select onchange="Ventes.setHistF('src',this.value)"><option value="all" ${f.src === 'all' ? 'selected' : ''}>Tous</option><option value="event" ${f.src === 'event' ? 'selected' : ''}>🎪 Événement</option><option value="direct" ${f.src === 'direct' ? 'selected' : ''}>🏪 Général — directe</option><option value="online" ${f.src === 'online' ? 'selected' : ''}>🌐 En ligne</option></select></div>
          <div class="fg mb0"><label>Origine</label><select onchange="Ventes.setHistF('origin',this.value)"><option value="all" ${f.origin === 'all' ? 'selected' : ''}>Toutes</option><option value="manual" ${f.origin === 'manual' ? 'selected' : ''}>Ventes manuelles</option><option value="retour" ${f.origin === 'retour' ? 'selected' : ''}>Retours d'événement</option><option value="import" ${f.origin === 'import' ? 'selected' : ''}>Imports historiques</option></select></div>
          <div class="fg mb0"><label>Recherche</label><input id="hist_q" value="${U.esc(f.q)}" placeholder="produit, client, événement…" oninput="Ventes.setHistF('q',this.value)"></div>
        </div>
      </div>
      <div class="hist-summary"><span><b>${all.length}</b> vente(s) · <b class="sensitive">${U.eur(caTot)}</b>${all.length !== active.length ? ` <span class="muted">(${all.length - active.length} annulée(s) non comptée(s))</span>` : ''}</span>
        <span class="hist-sorts"><span class="muted">Trier :</span>${sortBtn('date', 'Date')}${sortBtn('total', 'Total')}${sortBtn('name', 'Produit')}${sortBtn('payment', 'Paiement')}</span></div>
      <div class="hist-tools">
        <label class="hist-selall"><input type="checkbox" ${allPageSel ? 'checked' : ''} onclick="Ventes.histSelectList(${U.esc(JSON.stringify(pageIds))},this.checked)"> Tout cocher (page)</label>
        ${all.length > pageList.length ? `<button class="btn-ghost btn-sm" onclick="Ventes.histSelectPeriod()">☑ Cocher les ${all.length} de la période</button>` : ''}
        ${U.seg([{ l: '📂 Tout déplier', js: 'Ventes.histOpenAll(true)' }, { l: '📁 Tout replier', js: 'Ventes.histOpenAll(false)' }], { sm: true })}
        ${typeof WooCmd !== 'undefined' && WooCmd._can() ? `<button class="btn-ghost btn-sm" onclick="WooCmd.relier()" title="Relie chaque vente en ligne sans n° de commande à sa commande du site : même client, même montant, vente saisie jusqu'à 30 jours après la commande. Plusieurs possibilités → tu choisis.">🔗 Relier aux commandes du site</button>` : ''}
      </div>
      ${sel.length ? `<div class="hist-selbar"><b>${sel.length} vente(s) sélectionnée(s)</b>
        <span class="muted">Origine :</span><select onchange="if(this.value){Ventes.setSaleOrigin(Ventes._selIds(),this.value)}"><option value="">— changer —</option><option value="online">🌐 En ligne</option><option value="direct">🏪 Directe</option><option value="event">🎪 Événement</option></select>
        <button class="btn-danger btn-sm" onclick="Ventes.deleteSales(Ventes._selIds())">🗑 Supprimer la sélection</button>
        <button class="btn-ghost btn-sm" onclick="Ventes._histSel={};Ventes.render()">✕ Désélectionner</button></div>` : ''}
      <div class="table-wrap"><table class="sales-hist"><tbody>${pageList.length ? (() => { const hs = (key, label, cls) => `<span class="${cls}${key ? ' sortable' + (f.sort === key ? ' active' : '') : ''}"${key ? ` onclick="Ventes.setHistorySort('${key}')"` : ''}>${label}${key ? (f.sort === key ? (f.dir === 'asc' ? ' ▲' : ' ▼') : ' ⇕') : ''}</span>`; return `<tr class="hist-head"><td colspan="9"><div class="hist-row"><span class="hc-cb"></span><span class="hc-tg"></span>${hs('date', 'Date', 'hc-date')}${hs('', 'Canal', 'hc-kind')}${hs('', 'Événement', 'hc-ev')}${hs('payment', 'Paiement', 'hc-pay')}${hs('name', 'Produits', 'hc-prod')}${hs('', 'Art.', 'hc-n')}${hs('total', 'Total', 'hc-tot')}<span class="hc-act"></span></div></td></tr>`; })() : ''}${rowsHtml || '<tr><td colspan="9" class="muted">Aucune vente pour ces filtres.</td></tr>'}</tbody></table></div>
      ${pager}`;
  },

  exportSales() {
    const rows = [['Date', 'Stock', 'Canal', 'Paiement', 'Remise', 'Client', 'Port_facture_client', 'Frais_port_encaisses', 'Frais_envoi', 'Frais_stand', 'Frais_repas', 'Frais_deplacement', 'Evenement', 'Cout_conso', 'Produit', 'Variante', 'SKU', 'Lot', 'Quantite', 'Prix_unitaire', 'Total', 'Annulee']];
    const list = this.histFiltered();
    list.forEach(s => s.items.forEach((i, idx) => {
      rows.push([U.frDateTime(s.ts), s.source === 'event' ? 'Evenement' : 'General',
        s.channel === 'online' ? 'En ligne' : s.channel === 'direct' ? 'Directe' : '', s.payment || '',
        s.delivery === 'livraison' ? 'Livraison' : s.delivery === 'clickcollect' ? 'Click and Collect' : '', Clients.show(s.customerName) || '',
        s.delivery === 'livraison' ? (s.shippingChargedToCustomer ? 'oui' : 'non') : '',
        idx === 0 && s.delivery === 'livraison' ? U.num(s.shippingFeeCollected).toFixed(2) : '',
        idx === 0 ? U.num(s.shippingCost).toFixed(2) : '',
        idx === 0 ? U.num(s.eventFee).toFixed(2) : '',
        idx === 0 ? U.num(s.mealFee).toFixed(2) : '',
        idx === 0 ? U.num(s.travelCost).toFixed(2) : '',
        s.eventName || '',
        idx === 0 ? U.num(s.items.filter(x => x.kind === 'C').reduce((a, x) => a + U.num(x.cost), 0)).toFixed(2) : '',
        i.name, i.label || '', i.sku || '', i.lotLabel || '',
        U.num(i.qty), U.num(i.price).toFixed(2), (U.num(i.price) * U.num(i.qty)).toFixed(2), s.cancelled ? 'oui' : 'non']);
    }));
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    U.download(`ventes-touffu-${U.today()}.csv`, '﻿' + csv, 'text/csv');
    U.toast(`${list.length} vente(s) exportée(s) (CSV) — celles affichées par les filtres.`);
  },

  /* ═══════════ RETOUR D'ÉVÉNEMENT — import des ventes SumUp (CSV) ═══════════
     Regroupe les ventes par journée de marché (frontière 5h du matin pour ne pas
     couper un marché nocturne à minuit), relie chaque ligne à une variante de stock
     par SON SKU EXACT (jamais par ressemblance de nom), et crée une sortie par
     journée retenue qui déduit le stock ÉVÉNEMENT. Anti-doublon par Réf. transaction.
     Rien n'est déduit sans validation manuelle ; les lignes sans SKU ou à SKU inconnu
     sont listées à part pour traitement à la main. */
  toggleRetour() {
    this.retourOpen = !this.retourOpen; if (!this.retourOpen) this.retourData = null;
    else { this.cashFType = 'all'; this.cashFVariant = 'all'; }
    // L'état ouvert/fermé est porté par l'URL (#/ventes/retour) → un F5 garde le panneau ouvert.
    history.replaceState(null, '', '#/ventes' + (this.retourOpen ? '/retour' : ''));
    this.render();
  },
  resetRetour() { this.retourData = null; this.render(); },
  setRetourMerge(b) { if (this.retourData) { this.retourData.mergeOne = b; this.render(); } },
  setRetourDeduct(b) { this.retourDeduct = b; this.render(); },
  /* Regroupe TOUTES les lignes vendues d'un bucket par produit (nom, ou SKU si présent) —
     pour l'import HISTORIQUE : on enregistre tout (même sans SKU) pour les stats, sans déduire. */
  _groupAllForHistory(lines) {
    const map = {};
    lines.forEach(l => {
      const name = l.target ? l.target.name : (l.desc || 'Sans nom');
      const k = (l.sku || '') + '||' + name + '||' + (l.target ? l.target.label || '' : '');
      const g = map[k] || (map[k] = {
        kind: l.target ? l.target.kind : 'M', pId: l.target ? l.target.pId : '', vId: l.target ? l.target.vId : '',
        name, label: l.target ? l.target.label || '' : '', sku: l.sku || '', qty: 0, ttc: 0
      });
      g.qty += l.qty; g.ttc += l.ttc;
    });
    return Object.values(map).map(g => ({ ...g, unit: g.qty > 0 ? g.ttc / g.qty : g.ttc }));
  },
  toggleRetourDay(key) { const g = this.retourData?.days.find(d => d.key === key); if (g) { g.include = !g.include; this.render(); } },

  /* Regroupe les lignes reconnues identiques (même variante) en une seule : qté sommée,
     prix unitaire = total TTC / qté totale (moyenne pondérée, garde le vrai encaissé). */
  _groupOk(lines) {
    const map = {};
    lines.forEach(l => {
      const pk = U.num(l.target.pack) >= 2 ? U.num(l.target.pack) : 1;
      const k = l.target.kind + '|' + l.target.pId + '|' + l.target.vId + '|' + pk;
      const g = map[k] || (map[k] = { kind: l.target.kind, pId: l.target.pId, vId: l.target.vId, name: l.target.name, label: l.target.label, sku: l.target.sku || l.sku, mapped: false, qty: 0, ttc: 0, pack: pk, packs: 0 });
      if (l.status === 'mapped') g.mapped = true;
      g.qty += l.qty * pk; g.packs += l.qty; g.ttc += l.ttc;
    });
    return Object.values(map).map(g => ({ ...g, unit: g.qty > 0 ? g.ttc / g.qty : g.ttc }));
  },
  /* Regroupe les lignes à traiter à la main par (SKU + libellé). */
  _groupProblems(lines) {
    const map = {};
    lines.forEach(l => {
      const k = l.status + '||' + (l.sku || '') + '||' + l.desc;
      const g = map[k] || (map[k] = { desc: l.desc, sku: l.sku, status: l.status, qty: 0, ttc: 0 });
      g.qty += l.qty; g.ttc += l.ttc;
    });
    return Object.values(map).map(g => ({ ...g, unit: g.qty > 0 ? g.ttc / g.qty : g.ttc }));
  },

  /* ⚠️ Ambiguïté de lot à l'IMPORT (jamais en vente manuelle, où le lot est choisi) :
     si la variante a ≥2 lots avec du stock événement et qu'on n'en vend qu'une PARTIE
     (qty < total des lots), impossible de savoir quel lot est parti → déduction interdite,
     à faire à la main. Si qty ≥ total, tout part (aucune ambiguïté) → déduction OK. */
  _isAmbiguousEvent(v, qty) {
    if (!v) return false;
    const stocked = (v.lots || []).filter(l => U.num(l.qtyEvent) > 0);
    if (stocked.length <= 1) return false;
    const total = stocked.reduce((a, l) => a + U.num(l.qtyEvent), 0);
    return qty < total;
  },

  /* Buckets = tickets à créer (un par journée retenue, ou un seul si fusion). */
  _retourBuckets(d, imported) {
    const groups = d.days.filter(g => g.include && g.lines.some(l => !imported.has(l.ref)));
    return d.mergeOne
      ? [{ label: 'Retour événement (journées fusionnées)', ts: groups.length ? Math.max(...groups.map(g => g.ts)) : Date.now(), keys: groups.map(g => g.key), lines: groups.flatMap(g => g.lines) }]
      : groups.map(g => ({ label: g.label, ts: g.ts, keys: [g.key], lines: g.lines }));
  },

  /* Sépare les lignes reconnues (déjà regroupées par variante) en "safe" (déductibles
     sans ambiguïté) et "ambiguous" (multi-lots, vente partielle → à faire à la main). */
  _retourSplit(okLines) {
    const grouped = this._groupOk(okLines);
    const safe = [], ambiguous = [];
    grouped.forEach(g => {
      if (g.kind === 'M') {
        const p = Store.state.stockM.find(x => x.id === g.pId);
        const v = p && Stock.stockVar(p, g.vId);
        if (this._isAmbiguousEvent(v, g.qty)) {
          const stocked = v.lots.filter(l => U.num(l.qtyEvent) > 0).sort((a, b) => (a.dluo || '9999').localeCompare(b.dluo || '9999'));
          ambiguous.push({ ...g, total: stocked.reduce((a, l) => a + U.num(l.qtyEvent), 0), nLots: stocked.length, lots: stocked.map(l => ({ n: l.lotNumber || 'sans n°', dluo: l.dluo, q: U.num(l.qtyEvent) })) });
          return;
        }
      }
      safe.push(g);
    });
    return { safe, ambiguous };
  },

  /* Filtres rapides (catégorie/type + poids/dim/taille) de la recherche produit « vente en
     liquide » — même patron que le sélecteur de la vente manuelle (classifyBuckets), pour
     retrouver vite un produit dans les 100+ fiches sans dérouler toute la liste. Partagés entre
     les 2 endroits où cette recherche apparaît (retour d'événement / ticket déjà validé) : jamais
     affichés en même temps, donc aucun risque de confusion entre les deux. */
  _cashFTypes() { return [...new Set(this.units().filter(u => u.kind === 'M').map(u => u.type))].sort(U.sortFr); },
  _cashFBuckets() { return this.classifyBuckets(this.units().filter(u => u.kind === 'M').map(u => u.label)); },
  setCashFType(t) { this.cashFType = t || 'all'; this.render(); },
  setCashFVariant(v) { this.cashFVariant = v || 'all'; this.render(); },
  _cashFMatch(u) { return (this.cashFType === 'all' || u.type === this.cashFType) && (this.cashFVariant === 'all' || u.label === this.cashFVariant); },
  _cashFilterRow() {
    const types = this._cashFTypes(), buckets = this._cashFBuckets();
    return `<div class="fg"><label>Catégorie / type</label>
        ${U.customSelect({ value: this.cashFType === 'all' ? '' : this.cashFType, options: [{ v: '', l: 'Toutes catégories' }].concat(types.map(t => ({ v: t, l: t }))), onPick: 'Ventes.setCashFType' })}</div>
      <div class="fg"><label>Filtres rapides (optionnel)</label><div class="grid c4">
        ${U.customSelect({ value: buckets.weights.includes(this.cashFVariant) ? this.cashFVariant : '', options: [{ v: '', l: '⚖️ Poids — tous' }].concat(buckets.weights.map(w => ({ v: w, l: w }))), onPick: 'Ventes.setCashFVariant' })}
        ${U.customSelect({ value: buckets.dims.includes(this.cashFVariant) ? this.cashFVariant : '', options: [{ v: '', l: '📏 Dim. — tous' }].concat(buckets.dims.map(w => ({ v: w, l: w }))), onPick: 'Ventes.setCashFVariant' })}
        ${U.customSelect({ value: buckets.sizes.includes(this.cashFVariant) ? this.cashFVariant : '', options: [{ v: '', l: '📐 Taille — tous' }].concat(buckets.sizes.map(w => ({ v: w, l: w }))), onPick: 'Ventes.setCashFVariant' })}
        ${U.customSelect({ value: buckets.others.includes(this.cashFVariant) ? this.cashFVariant : '', options: [{ v: '', l: '🔢 Autres — tous' }].concat(buckets.others.map(w => ({ v: w, l: w }))), onPick: 'Ventes.setCashFVariant' })}
      </div></div>`;
  },

  /* ── Ventes en liquide (espèces) rattachées à la journée, absentes de SumUp ──
     Prix/quantité arrondis (2 décimales / entier) dès la sélection — évite les flottants du
     genre 5,500036799999999 hérités tels quels du prix de vente calculé. Ajouter un produit déjà
     présent dans la liste CUMULE sa quantité (moyenne pondérée du prix) au lieu de dupliquer la
     ligne — Antho saisit ses ventes au fil de l'eau, pas triées, donc un même produit revient
     souvent à plusieurs reprises. */
  setCashQ(v) { this.cashQ = v; this.cashOpen = true; this.cashSelKey = ''; this.render(); },
  closeCashMenu() { if (this.cashOpen) { this.cashOpen = false; this.render(); } },
  pickCashProduct(key) {
    const u = this.units().find(x => x.key === key);
    this.cashSelKey = key; this.cashQ = u ? u.name + (u.label ? ' · ' + u.label : '') : this.cashQ;
    this.cashOpen = false; this.cashPrice = u ? Math.round(u.price * 100) / 100 : ''; this.cashQty = 1; this.render();
  },
  setCashDate(v) { if (this.retourData) { this.retourData.cashDate = v; this.render(); } },   // redessin : les frais n'existent ici que si la date n'a pas de ticket SumUp
  addCashLine() {
    if (!this.retourData) return;
    const u = this.units().find(x => x.key === this.cashSelKey);
    if (!u) { U.toast('Choisis un produit.', true); return; }
    const qty = Math.round(U.num(this.cashQty) || U.numVal('cash_qty'));
    if (qty <= 0) { U.toast('Quantité invalide.', true); return; }
    const price = Math.round((this.cashPrice !== '' ? U.num(this.cashPrice) : u.price) * 100) / 100;
    const existing = this.retourData.cashLines.find(l => l.kind === u.kind && l.pId === u.pId && l.vId === u.vId);
    if (existing) {
      const ttc = existing.qty * existing.price + qty * price;
      existing.qty += qty; existing.price = Math.round((ttc / existing.qty) * 100) / 100;
    } else {
      this.retourData.cashLines.push({ kind: u.kind, pId: u.pId, vId: u.vId, name: u.name, label: u.label, sku: u.sku, price, qty, ...(U.num(u.vLots) >= 2 ? { vLots: U.num(u.vLots) } : {}) });
    }
    this.cashSelKey = ''; this.cashQ = ''; this.cashQty = 1; this.cashPrice = ''; this.cashFType = 'all'; this.cashFVariant = 'all';
    this.render();
  },
  removeCashLine(i) { if (this.retourData) { this.retourData.cashLines.splice(i, 1); this.render(); } },
  /* Réduction % du ticket espèces (Antho 2026-11-18) : appliquée sur le prix de chaque ligne à la validation, comme sur un ticket de vente (sale.discountPct / discountAmount) */
  setCashDisc(v) { if (!this.retourData) return; const n = Math.min(99, Math.max(0, Math.round(U.num(v) * 100) / 100)); if (n > 0) this.retourData.cashDiscPct = n; else delete this.retourData.cashDiscPct; this.render(); },
  _cashPct(d) { return Math.min(99, Math.max(0, U.num(d && d.cashDiscPct))); },

  _frNum(s) { return U.num(String(s == null ? '' : s).replace(/\s/g, '').replace(',', '.')); },

  _frDate(s) {
    const m = String(s || '').trim().match(/(\d{1,2})\s+([A-Za-zéûôàèê.]+)\s+(\d{4})\s+(\d{1,2}):(\d{2})/);
    if (!m) return NaN;
    const months = { janvier:0, 'janv':0, 'févr':1, fevr:1, 'février':1, fevrier:1, mars:2, avril:3, avr:3, mai:4, juin:5, juillet:6, juil:6, 'août':7, aout:7, septembre:8, sept:8, octobre:9, oct:9, novembre:10, nov:10, 'décembre':11, 'déc':11, decembre:11, dec:11 };
    const key = m[2].toLowerCase().split('.').join('');
    const mo = months[key];
    if (mo === undefined) return NaN;
    return new Date(+m[3], mo, +m[1], +m[4], +m[5]).getTime();
  },

  /* Frontière de journée de marché à 5h : une vente à 01h reste rattachée à la veille. */
  _marketDay(ts) {
    if (isNaN(ts)) return 'date-inconnue';
    const d = new Date(ts - 5 * 3600 * 1000);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  },

  /* Parseur CSV robuste (champs entre guillemets, virgules décimales, "" échappé). Séparateur virgule. */
  _csvRows(text) {
    const rows = []; let row = [], field = '', inQ = false;
    text = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQ) {
        if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
        else field += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === ',') { row.push(field); field = ''; }
      else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else field += ch;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(r => r.some(c => c.trim() !== ''));
  },

  /* SKU (majuscule, sans espaces) -> cible stock (variante Mastication ou accessoire).
     Un SKU porté par PLUSIEURS fiches n'est jamais utilisé (risque de déduire le mauvais produit) :
     il est renvoyé dans `dups` et les lignes correspondantes partent « à traiter ». */
  _skuIndex() {
    const idx = {}, dups = new Set();
    const add = (sku, t) => { if (!sku) return; if (idx[sku]) dups.add(sku); else idx[sku] = t; };
    Store.state.stockM.forEach(p => (p.variants || []).forEach(v => {
      // Déclinaison sans stock propre : une vente = packQty pièces de sa variante principale (sabots en vrac…)
      add((v.sku || '').trim().toUpperCase(), { kind: 'M', pId: p.id, vId: v.id, name: p.name, label: Pricing.labelVariant(v), sku: v.sku || '', ...(Stock.isVirtual(p, v) ? { pack: Stock.packQtyOf(v) } : {}) });
    }));
    Store.state.catalogA.forEach(a => add((a.sku || '').trim().toUpperCase(), { kind: 'A', pId: a.id, vId: '', name: a.name, label: a.category || '', sku: a.sku || '' }));
    dups.forEach(s => delete idx[s]);
    return { idx, dups };
  },
  /* Associations « libellé SumUp → produit » choisies par Antho (settings.sumupMap) : réutilisées
     aux imports suivants. Ce n'est jamais une devinette : uniquement ce qu'il a lui-même associé. */
  _normDesc(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); },
  _targetFor(kind, pId, vId) {
    if (kind === 'A') { const a = Store.state.catalogA.find(x => x.id === pId); return a ? { kind: 'A', pId, vId: '', name: a.name, label: a.category || '', sku: a.sku || '' } : null; }
    const p = Store.state.stockM.find(x => x.id === pId); const v = p && (p.variants || []).find(x => x.id === vId);
    return v ? { kind: 'M', pId, vId, name: p.name, label: Pricing.labelVariant(v), sku: v.sku || '' } : null;
  },
  _mapTarget(desc) {
    const m = (Store.state.settings.sumupMap || {})[this._normDesc(desc)];
    const t = m ? this._targetFor(m.kind, m.pId, m.vId) : null;
    if (t && U.num(m.n) >= 2) t.pack = U.num(m.n);
    return t;
  },
  /* Lien ↗ : ouvre la fiche du produit dans un nouvel onglet (Stock → Mastication / Accessoires). */
  stockHref(kind, pId) { return kind === 'A' ? '#/accessoires/' + pId : kind === 'C' ? '#/stock/conso' : '#/stock/mastication/' + pId; },
  openLink(kind, pId) { return pId ? `<a class="btn-icon open-tab" href="${this.stockHref(kind, pId)}" target="_blank" rel="noopener" title="Ouvrir la fiche dans un nouvel onglet (contrôler / modifier)">↗</a>` : ''; },

  analyzeRetour() {
    const inp = document.getElementById('retour_file');
    const file = inp && inp.files[0];
    if (!file) { U.toast('Choisis d\'abord un fichier CSV.', true); return; }
    const reader = new FileReader();
    reader.onload = () => { try { this.parseRetour(reader.result); } catch (e) { U.toast('Fichier illisible : ' + e.message, true); } };
    reader.readAsText(file);
  },

  parseRetour(text) {
    const rows = this._csvRows(text);
    if (rows.length < 2) { U.toast('Fichier vide ou sans ventes.', true); return; }
    const header = rows[0].map(h => h.trim().toLowerCase());
    const find = (...keys) => header.findIndex(h => keys.some(k => h.includes(k)));
    const iDate = find('date'), iType = find('type'), iRef = find('transaction'),
      iQty = find('quantité', 'quantite'), iDesc = find('description'),
      iSku = header.findIndex(h => h === 'sku'), iTtc = find('ttc');
    if ([iDate, iRef, iQty, iDesc, iSku, iTtc].some(i => i < 0)) {
      U.toast('Colonnes SumUp introuvables (Date, Réf. transaction, Quantité, Description, SKU, Prix TTC).', true); return;
    }
    const { idx: skuIdx, dups } = this._skuIndex();
    const dayMap = {};
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (iType >= 0 && (r[iType] || '').trim().toLowerCase() !== 'vente') continue; // ignore remboursements etc.
      const ref = (r[iRef] || '').trim();
      const qty = Math.round(this._frNum(r[iQty]));
      if (!ref || qty <= 0) continue;
      const ts = this._frDate(r[iDate]);
      const ttc = this._frNum(r[iTtc]);
      const sku = (r[iSku] || '').trim();
      const line = { ref, ts, desc: (r[iDesc] || '').trim(), sku, qty, ttc, unit: qty > 0 ? ttc / qty : ttc };
      const SKU = sku.toUpperCase();
      const target = sku && !dups.has(SKU) ? skuIdx[SKU] : null;
      line.status = !sku ? 'noSku' : dups.has(SKU) ? 'dupSku' : target ? 'ok' : 'unknownSku';
      if (target) line.target = target;
      else { const mt = this._mapTarget(line.desc); if (mt) { line.target = mt; line.mappedFrom = line.status; line.status = 'mapped'; } }
      const dk = this._marketDay(ts);
      const g = dayMap[dk] || (dayMap[dk] = { key: dk, ts, label: dk === 'date-inconnue' ? 'Date inconnue' : U.frDate(dk), lines: [], include: true });
      if (!isNaN(ts) && ts < g.ts) { g.ts = ts; } // garde le 1er horodatage de la journée
      g.lines.push(line);
    }
    const days = Object.values(dayMap).sort((a, b) => b.ts - a.ts);
    if (!days.length) { U.toast('Aucune vente exploitable dans ce fichier.', true); return; }
    const latest = days[0] && days[0].key !== 'date-inconnue' ? days[0].key : U.today();
    this._rv = null;
    this.retourData = { days, mergeOne: false, cashLines: [], cashDate: latest, standFees: {}, cashStandFee: '', mealFees: {}, cashMealFee: '', consoLines: [], cardsGiven: '' };
    this.render();
  },
  /* Filtres et tri de la revue du retour d'événement (affichage seulement) : view all | ok (déduits) | todo (non déduits), sub = motif, q = recherche, sort = tri par tableau. */
  _rvGet() { return this._rv || (this._rv = { view: 'all', sub: '', q: '', sort: { safe: { k: 'name', d: 1 }, amb: { k: 'name', d: 1 }, prob: { k: 'name', d: 1 } } }); },
  setRvView(v) { const rv = this._rvGet(); if (v === 'all' || rv.view === v) { rv.view = 'all'; rv.sub = ''; if (v === 'all') rv.q = ''; } else { rv.view = v; rv.sub = ''; } this.render(); },
  setRvSub(c) { const rv = this._rvGet(); if (rv.sub === c) { rv.sub = ''; rv.view = 'all'; } else { rv.sub = c; rv.view = 'todo'; } this.render(); },
  setRvQ(q) { this._rvGet().q = q; this.render(); },
  setRvSort(tbl, k) { const s = this._rvGet().sort[tbl]; if (s.k === k) s.d = -s.d; else { s.k = k; s.d = 1; } this.render(); },
  setStandFee(key, val) { if (this.retourData) { (this.retourData.standFees = this.retourData.standFees || {})[key] = U.num(val); } },
  /* Frais de repas de midi (2026-09-30, Antho : il paie à manger pour lui + sa compagne qui l'aide
     sur les événements — un coût réel du jour, variable selon ce qu'ils trouvent à manger, donc
     jamais pré-rempli depuis une fiche comme le stand). Même patron que setStandFee/eventFee. */
  setDayMealFee(key, val) { if (this.retourData) { (this.retourData.mealFees = this.retourData.mealFees || {})[key] = U.num(val); } },
  setCashStandFee(val) { if (this.retourData) this.retourData.cashStandFee = U.num(val); },
  setCashMealFee(val) { if (this.retourData) this.retourData.cashMealFee = U.num(val); },

  _retourImportedRefs() {
    const set = new Set();
    Store.state.sales.forEach(s => (s.sumupRefs || []).forEach(r => set.add(r)));
    return set;
  },

  /* Regroupe des lignes par produit (ordre = 1re apparition) : un bloc par produit, ses variantes dessous */
  _grpRows(list, keyFn) {
    const gs = [], m = {};
    list.forEach(x => { const k = keyFn(x); if (!m[k]) { m[k] = { rows: [] }; gs.push(m[k]); } m[k].rows.push(x); });
    return gs;
  },

  retourPanel() {
    const d = this.retourData;
    if (!d) {
      return `<div class="card">
        <h2>📥 Retour d'événement — import des ventes SumUp</h2>
        <p class="muted help">Dépose ton export SumUp au format <b>CSV</b> (avec la colonne SKU). L'appli regroupe les ventes <b>par journée de marché</b>, déduit ton stock <b>Événement</b> pour chaque article reconnu par son SKU, et te liste à part ce qui est à traiter à la main (sans SKU / SKU inconnu). Rien n'est déduit sans ta validation, et un fichier déjà importé ne l'est jamais deux fois.</p>
        <input type="file" id="retour_file" accept=".csv,text/csv" class="mt">
        <div class="frow mt"><button class="btn-cta" onclick="Ventes.analyzeRetour()">Analyser le fichier</button></div>
      </div>`;
    }
    const imported = this._retourImportedRefs();
    let nDup = 0;
    d.days.forEach(g => g.lines.forEach(l => { if (imported.has(l.ref)) nDup++; }));
    // Tout est calculé sur les journées COCHÉES (respecte la fusion) : ce qui sera déduit / pas déduit.
    let safeQty = 0, ambQty = 0;
    const ambItems = [], safeItems = [], problems = [];
    this._retourBuckets(d, imported).forEach(b => {
      const fresh = b.lines.filter(l => !imported.has(l.ref));
      problems.push(...fresh.filter(l => !l.target));
      const { safe, ambiguous } = this._retourSplit(fresh.filter(l => l.target));
      safeQty += safe.reduce((a, g) => a + g.qty, 0);
      ambQty += ambiguous.reduce((a, g) => a + g.qty, 0);
      ambItems.push(...ambiguous);
      safeItems.push(...safe);
    });
    const safeMap = {};
    safeItems.forEach(g => { const k = g.kind + '|' + g.pId + '|' + (g.vId || '') + '|' + (g.pack || 1); const x = safeMap[k] || (safeMap[k] = { ...g, qty: 0, ttc: 0, packs: 0 }); x.qty += g.qty; x.packs += U.num(g.packs); x.ttc += g.ttc; x.mapped = x.mapped || g.mapped; });
    const unitsByKey = {}; this.units().forEach(u => { unitsByKey[u.kind === 'A' ? 'A|' + u.pId + '|' : u.key] = u; });
    const packTxt = x => U.num(x.pack) >= 2 ? ` <span class="badge info">${U.qty(x.packs)} lot${x.packs > 1 ? 's' : ''} de ${x.pack}</span>` : '';
    const safeList = Object.values(safeMap).map(g => { const u = unitsByKey[g.kind + '|' + g.pId + '|' + (g.vId || '')]; const _sp = g.kind === 'M' ? Store.state.stockM.find(x => x.id === g.pId) : null; const _sv = _sp && Stock.stockVar(_sp, g.vId); const cur = _sv ? _sv.lots.reduce((a, l) => a + U.num(l.qtyEvent), 0) : (u ? U.num(u.availE) : 0); const gen = _sv ? _sv.lots.reduce((a, l) => a + U.num(l.qtyGeneral), 0) : 0; const short = g.kind === 'A' ? 0 : Math.max(0, g.qty - cur); return { ...g, cur, gen, after: Math.max(0, cur - g.qty), short, fromGen: 0 }; })
      .sort((a, b) => U.sortFr(a.name + ' ' + (a.label || ''), b.name + ' ' + (b.label || '')));
    // Plusieurs lignes pour une même variante (à l'unité + en lot) : le stock « après » se cumule.
    // Stock événement insuffisant → le reste est pris dans le stock GÉNÉRAL (même règle que _deductSale) ; « manquant » = les deux épuisés.
    const _run = {};
    safeList.forEach(x => { if (x.kind === 'A') return; const _p = Store.state.stockM.find(y => y.id === x.pId); const _v = _p && Stock.stockVar(_p, x.vId); const vk = x.pId + '|' + (_v ? _v.id : x.vId); const r = _run[vk] || { ev: x.cur, gen: x.gen }; const useEv = Math.min(r.ev, x.qty), rest = x.qty - useEv, useGen = Math.min(r.gen, rest); x.cur = r.ev; x.gen = r.gen; x.after = r.ev - useEv; x.fromGen = useGen; x.short = rest - useGen; _run[vk] = { ev: x.after, gen: r.gen - useGen }; });
    const shortQty = safeList.reduce((a, x) => a + x.short, 0), fromGenQty = safeList.reduce((a, x) => a + x.fromGen, 0);
    const ambMap = {};
    ambItems.forEach(a => { const k = a.pId + '|' + a.vId; const g = ambMap[k] || (ambMap[k] = { ...a, qty: 0 }); g.qty += a.qty; });
    const ambList = Object.values(ambMap);
    const gp = this._groupProblems(problems);
    const probQty = problems.reduce((a, l) => a + l.qty, 0);
    const nBy = st => problems.filter(l => l.status === st).reduce((a, l) => a + l.qty, 0);
    const nMapped = safeList.filter(x => x.mapped).length + ambList.filter(x => x.mapped).length;
    const deduct = this.retourDeduct;
    const notParts = [ambQty ? `${ambQty} à plusieurs lots` : '', nBy('noSku') ? `${nBy('noSku')} sans SKU` : '', nBy('unknownSku') ? `${nBy('unknownSku')} SKU inconnu` : '', nBy('dupSku') ? `${nBy('dupSku')} SKU en double` : '', shortQty ? `${shortQty} manquant(s) en stock` : ''].filter(Boolean);
    const reasonTxt = st => st === 'noSku' ? 'Sans SKU' : st === 'dupSku' ? 'SKU en double dans ton stock' : 'SKU inconnu dans ton stock';
    // ── Filtres / tri de la revue (Antho 2026-11-14) : case verte / jaune, motif, recherche, titres de colonnes. Affichage seulement : ce qui sera déduit ne change pas. ──
    const rv = this._rvGet(), qOk = s => !rv.q || U.has(s, rv.q);
    let safeShow = safeList, ambShow = ambList, probShow = gp;
    if (rv.view === 'todo') safeShow = safeList.filter(x => x.short > 0);
    else if (rv.view === 'ok') { ambShow = []; probShow = []; }
    if (rv.sub) { safeShow = rv.sub === 'short' ? safeShow.filter(x => x.short > 0) : []; ambShow = rv.sub === 'multi' ? ambShow : []; probShow = ['noSku', 'unknownSku', 'dupSku'].includes(rv.sub) ? probShow.filter(l => l.status === rv.sub) : []; }
    safeShow = safeShow.filter(x => qOk(x.name + ' ' + (x.label || '') + ' ' + (x.sku || '')));
    ambShow = ambShow.filter(x => qOk(x.name + ' ' + (x.label || '') + ' ' + (x.sku || '')));
    probShow = probShow.filter(l => qOk((l.desc || '') + ' ' + (l.sku || '')));
    const rvOn = rv.view !== 'all' || !!rv.sub || !!rv.q;
    const rvCmp = (tbl, list, getters) => { const s = rv.sort[tbl], g = getters[s.k] || getters.name; return list.slice().sort((a, b) => { const x = g(a), y = g(b); const r = typeof x === 'number' ? x - y : U.sortFr(String(x), String(y)); return (r || U.sortFr(String(getters.name(a)), String(getters.name(b)))) * s.d; }); };
    const rvTh = (tbl, k, label, cls) => { const s = rv.sort[tbl]; return `<th class="sortable${s.k === k ? ' active' : ''}${cls ? ' ' + cls : ''}" style="cursor:pointer;" onclick="Ventes.setRvSort('${tbl}','${k}')">${label} ${s.k === k ? (s.d > 0 ? '▲' : '▼') : '⇕'}</th>`; };
    const rvChips = [['multi', ambQty, 'à plusieurs lots'], ['noSku', nBy('noSku'), 'sans SKU'], ['unknownSku', nBy('unknownSku'), 'SKU inconnu'], ['dupSku', nBy('dupSku'), 'SKU en double'], ['short', shortQty, 'manquant(s) en stock']].filter(c => c[1] > 0);
    return `<div class="card">
      <h2>📥 Retour d'événement — revue avant validation</h2>
      ${!(safeQty + ambQty + probQty) ? `<div class="retour-summary"><div class="rs-box hist"><div class="rs-n">0</div><div><b>rien de nouveau à importer</b><br><span class="muted">${nDup ? 'toutes les lignes de ce fichier ont déjà été importées' : 'aucune journée cochée'}</span></div></div></div>`
      : deduct ? `<div class="retour-summary">
        <div class="rs-box ok clickable${rv.view === 'ok' ? ' sel' : ''}" role="button" title="Cliquer : n'afficher que les articles déduits (re-cliquer : tout afficher)" onclick="Ventes.setRvView('ok')"><div class="rs-n">${U.qty(safeQty - shortQty)}</div><div><b>article(s) déduits</b> du stock événement${fromGenQty ? ' (ou général)' : ''} à la validation<br><span class="muted">${safeList.length} produit(s) reconnus par leur SKU${nMapped ? ` (dont ${nMapped} par une association retenue 🧠)` : ''}${fromGenQty ? ` · dont ${U.qty(fromGenQty)} pris au stock général` : ''}</span></div></div>
        <div class="rs-box todo clickable${rv.view === 'todo' ? ' sel' : ''}" role="button" title="Cliquer : n'afficher que les articles NON déduits (re-cliquer : tout afficher)" onclick="Ventes.setRvView('todo')"><div class="rs-n">${U.qty(ambQty + probQty + shortQty)}</div><div><b>article(s) NON déduits</b> maintenant → à traiter juste après<br><span class="muted">${notParts.join(' · ') || 'aucun'}</span></div></div>
      </div>
      ${(safeList.length || ambList.length || gp.length) ? `<div class="sumup-filters mt" style="align-items:center;">
        <input id="rv_q" type="text" autocomplete="off" placeholder="🔍 Rechercher un produit, un SKU…" style="flex:1 1 220px;max-width:340px;" value="${U.esc(rv.q)}" oninput="Ventes.setRvQ(this.value);U.refocus('rv_q')">
        ${rvChips.map(c => `<button class="${rv.sub === c[0] ? 'btn-cta' : 'btn-ghost'} btn-sm" onclick="Ventes.setRvSub('${c[0]}')">${c[2]} <b>(${U.qty(c[1])})</b></button>`).join('')}
        ${rvOn ? `<button class="btn-ghost btn-sm" onclick="Ventes.setRvView('all')">✖ Tout afficher</button>` : ''}
        ${rvOn ? `<span class="muted" style="font-size:.82rem;">Affichage filtré — la validation traite toujours tout.</span>` : ''}
      </div>
      ${rvOn && !safeShow.length && !ambShow.length && !probShow.length ? '<p class="muted mt">Aucun article ne correspond à ce filtre.</p>' : ''}` : ''}
      <p class="muted help">Tous les articles vendus sont enregistrés dans le ticket (chiffre d'affaires juste). Ceux qui ne sont pas déduits s'ouvrent juste après la validation dans « 🧩 Articles à traiter » : associer le bon produit (des ressemblances de nom te sont proposées), choisir le lot, puis déduire.</p>`
      : `<div class="retour-summary"><div class="rs-box hist"><div class="rs-n">${U.qty(safeQty + ambQty + probQty)}</div><div><b>article(s) ajoutés aux statistiques</b><br><span class="muted">import historique : le stock n'est PAS touché</span></div></div></div>`}
      <div class="frow" style="gap:8px;flex-wrap:wrap;margin-top:8px;">
        ${nDup ? `<span class="badge info">↩️ ${nDup} ligne(s) déjà importée(s) — ignorée(s)</span>` : ''}
      </div>
      <label class="mt" style="display:flex;gap:8px;align-items:center;text-transform:none;cursor:pointer;">
        <input type="checkbox" ${d.mergeOne ? 'checked' : ''} onclick="Ventes.setRetourMerge(this.checked)">
        Fusionner les journées cochées en un seul ticket (ex : marché sur un week-end)</label>
      <div class="mt">${d.days.map(g => this.retourDayCard(g, imported)).join('')}</div>
      ${safeShow.length ? `<details class="fold" style="margin-top:12px;" ${this._retourSafeOpen !== false ? 'open' : ''} ontoggle="Ventes._retourSafeOpen=this.open"><summary><b>${rv.view === 'todo' || rv.sub === 'short' ? '📉' : '✅'} ${safeShow.length} produit(s) ${rv.view === 'todo' || rv.sub === 'short' ? 'avec du stock manquant (ni événement ni général)' : deduct ? 'déduits du stock' : 'reconnus (enregistrés sans déduction)'}</b> (${U.qty(safeShow.reduce((a, x) => a + x.qty, 0))} article(s))${deduct && shortQty ? ` <span class="badge bad">⚠️ stock insuffisant sur ${safeList.filter(x => x.short).length}</span>` : ''}${deduct && fromGenQty ? ` <span class="badge info" title="Le stock événement ne suffisait pas : le reste est pris au stock général (ça veut dire que tu les avais bien, sans doute un transfert oublié)">dont ${U.qty(fromGenQty)} pris au stock général</span>` : ''}</summary><div class="fold-body">
        ${(() => {
          const sortS = rvCmp('safe', safeShow, { name: x => x.name + ' ' + (x.label || ''), label: x => x.label || '', sku: x => x.sku || '', qty: x => x.qty, cur: x => x.kind === 'A' ? -1 : x.cur, gen: x => x.kind === 'A' ? -1 : x.gen, after: x => x.kind === 'A' ? -1 : x.after });
          const byName = rv.sort.safe.k === 'name';   // tri par produit = blocs fusionnés ; autre tri = lignes à plat (le nom est répété)
          const gs = byName ? this._grpRows(sortS, x => x.kind + '|' + x.pId) : sortS.map(x => ({ rows: [x] }));
          const extra = x => packTxt(x) + (x.mapped ? ' <span class="badge info" title="Relié par une association que tu as retenue lors d\'un import précédent">🧠 retenu</span>' : '');
          const curTxt = x => x.kind === 'A' ? '<span class="muted">accessoire</span>' : U.qty(x.cur);
          const genTxt = x => x.kind === 'A' ? '<span class="muted">—</span>' : U.qty(x.gen);
          const shortBadge = x => x.short ? ` <span class="badge bad" title="Ni le stock événement ni le stock général ne suffisent : ${U.qty(x.short)} ne pourront pas être déduits (sans doute un stock pas encore saisi)">−${U.qty(x.short)} manquant</span>` : '';
          const genBadge = x => x.fromGen ? ` <span class="badge info" title="Stock événement insuffisant : ${U.qty(x.fromGen)} seront pris dans le stock général">+${U.qty(x.fromGen)} en général</span>` : '';
          const afterTxt = x => x.kind === 'A' ? '—' : deduct ? `<b>${U.qty(x.after)}</b>${genBadge(x)}${shortBadge(x)}` : U.qty(x.cur);
          const desk = `<div class="table-wrap perem-desk"><table><thead><tr>${rvTh('safe', 'name', 'Produit', 'col-name')}${rvTh('safe', 'label', 'Variante')}${rvTh('safe', 'sku', 'SKU')}${rvTh('safe', 'qty', 'Qté vendue', 'num')}${rvTh('safe', 'cur', 'Stock évén. actuel', 'num')}${rvTh('safe', 'gen', 'Stock général', 'num')}${rvTh('safe', 'after', deduct ? 'Après validation' : 'Après (inchangé)', 'num')}<th></th></tr></thead>`
            + gs.map((g, gi) => `<tbody class="perem-prod${gi % 2 ? ' alt' : ''}">` + g.rows.map((x, i) => `<tr${x.short && deduct ? ' style="color:var(--alerte);"' : ''}>${i === 0 ? `<td class="col-name perem-name" rowspan="${g.rows.length}"><b>${U.esc(x.name)}</b></td>` : ''}<td>${U.esc(x.label || '')}${extra(x)}</td><td>${x.sku ? `<span class="tag">${U.esc(x.sku)}</span>` : '—'}</td><td class="num"><b>${U.qty(x.qty)}</b></td><td class="num">${curTxt(x)}</td><td class="num">${genTxt(x)}</td><td class="num">${afterTxt(x)}</td><td>${this.openLink(x.kind, x.pId)}</td></tr>`).join('') + '</tbody>').join('')
            + '</table></div>';
          const mob = `<div class="perem-mob no-print">` + this._grpRows(sortS, x => x.kind + '|' + x.pId).map(g => `<div class="pm-card"><div class="pm-head"><b>${U.esc(g.rows[0].name)}</b>${this.openLink(g.rows[0].kind, g.rows[0].pId)}</div>${g.rows.map(x => `<div class="pm-row nochk"${x.short && deduct ? ' style="color:var(--alerte);"' : ''}><div class="pm-main"><div>${x.label ? `<b>${U.esc(x.label)}</b>` : ''}${extra(x)}${x.sku ? ` <span class="tag">${U.esc(x.sku)}</span>` : ''}</div><div class="pm-sub">vendu <b>${U.qty(x.qty)}</b>${x.kind === 'A' ? ' · accessoire' : ` · stock évén. ${U.qty(x.cur)} (général ${U.qty(x.gen)}) → ${afterTxt(x)}`}</div></div></div>`).join('')}</div>`).join('') + '</div>';
          return desk + mob;
        })()}
        <p class="muted help" style="font-size:.82rem;">Un seul lot en stock événement, ou tous les lots vendus en entier : la déduction est sûre, elle se fait directement (DLUO la plus courte d'abord). Si le stock événement ne suffit pas, le reste est pris dans le stock général (tu l'avais bien puisque tu l'as vendu) ; le stock ne passe jamais en négatif.</p>
      </div></details>` : ''}
      ${ambShow.length ? `<details class="fold" style="margin-top:12px;" open><summary><b>🔀 ${ambShow.length} produit(s) à plusieurs lots</b> (${U.qty(ambShow.reduce((a, x) => a + x.qty, 0))} article(s)) — ${deduct ? 'tu choisiras le lot juste après' : 'enregistrés sans déduction'}</summary><div class="fold-body">
        <p class="muted help">Plusieurs numéros de lot en stock événement et vendus seulement en partie : impossible de savoir lequel est parti. Après la validation, tu indiques combien sont partis de chaque lot (ou tu acceptes la proposition « DLUO la plus courte d'abord ») et la déduction se fait.</p>
        <div class="table-wrap"><table><thead><tr>${rvTh('amb', 'name', 'Produit', 'col-name')}${rvTh('amb', 'qty', 'Vendu', 'num')}<th>Lots en stock événement</th><th></th></tr></thead>
        <tbody>${rvCmp('amb', ambShow, { name: x => x.name + ' ' + (x.label || ''), qty: x => x.qty }).map(a =>`<tr><td class="col-name"><b>${U.esc(a.name)}</b> <span class="muted">${U.esc(a.label || '')}</span></td><td class="num"><b>${U.qty(a.qty)}</b> / ${U.qty(a.total)}</td><td>${(a.lots || []).map(l => `<span class="tag">${U.esc(l.n)} · ${l.dluo ? U.frDate(l.dluo) : 'sans DLUO'} · ${U.qty(l.q)}</span>`).join(' ')}</td><td>${this.openLink(a.kind, a.pId)}</td></tr>`).join('')}</tbody></table></div>
      </div></details>` : ''}
      ${probShow.length ? `<details class="fold" style="margin-top:12px;" open><summary><b>⚠️ ${probShow.length} produit(s) sans produit reconnu</b> (${U.qty(probShow.reduce((a, l) => a + l.qty, 0))} article(s)) — ${deduct ? 'à associer juste après' : 'enregistrés par leur nom'}</summary><div class="fold-body">
        <p class="muted help">Pas de SKU, SKU absent de ton stock, ou SKU porté par plusieurs produits. Après la validation, l'appli te propose les produits dont le nom ressemble : tu choisis le bon (ou tu cherches), et tu peux le retenir pour les prochains imports.</p>
        <div class="table-wrap"><table><thead><tr>${rvTh('prob', 'name', 'Produit (SumUp)', 'col-name')}${rvTh('prob', 'sku', 'SKU')}${rvTh('prob', 'qty', 'Qté', 'num')}${rvTh('prob', 'ttc', 'Montant', 'num')}${rvTh('prob', 'motif', 'Motif')}</tr></thead>
        <tbody>${rvCmp('prob', probShow, { name: l => l.desc || '', sku: l => l.sku || '', qty: l => l.qty, ttc: l => l.ttc, motif: l => reasonTxt(l.status) }).map(l =>`<tr><td class="col-name" style="text-align:left;">${U.esc(l.desc)}</td><td>${l.sku ? `<span class="tag">${U.esc(l.sku)}</span>` : '—'}</td><td class="num">${U.qty(l.qty)}</td><td class="num sensitive">${U.eur(l.ttc)}</td><td>${reasonTxt(l.status)}</td></tr>`).join('')}</tbody></table></div>
      </div></details>` : ''}
      ${this.cashSection()}
      ${this.retourConsoSection()}
      <label class="mt retour-deduct ${this.retourDeduct ? 'on' : 'off'}">
        <input type="checkbox" ${this.retourDeduct ? 'checked' : ''} onclick="Ventes.setRetourDeduct(this.checked)">
        <span title="${this.retourDeduct ? 'Coché : le stock événement sera déduit à la validation. Décoche pour un import historique (statistiques seulement).' : 'Décoché : import historique, statistiques seulement.'}"><b>${this.retourDeduct ? 'Déduire le stock événement' : 'Ne PAS déduire le stock (historique)'}</b> ${this.retourDeduct
          ? ''
          : '<br><span class="warn-txt" style="text-transform:none;">📚 DÉCOCHÉ = import historique : les ventes sont ajoutées aux statistiques (avec leur date d\'origine) mais le stock <b>n\'est PAS déduit</b>. À utiliser pour rentrer tes anciens marchés (2024, 2025…) sans toucher à ton stock actuel.</span>'}</span></label>
      <div class="frow mt" style="gap:8px;">
        <button class="btn-ok" onclick="Ventes.validateRetour()">${this.retourDeduct ? '✅ Valider et déduire le stock événement' : '📚 Valider en historique (sans déduire le stock)'}</button>
        <button class="btn-ghost" onclick="Ventes.resetRetour()">Choisir un autre fichier</button>
      </div>
    </div>`;
  },

  /* Les ventes en liquide d'une journée qui a déjà un ticket SumUp (cochée, avec des lignes à importer) n'ont PAS de frais à elles : stand / repas / déplacement vivent sur la journée SumUp (Antho 2026-11-14, doublon). */
  _cashOnSumupDay() {
    const d = this.retourData; if (!d || !d.cashDate) return false;
    const imported = this._retourImportedRefs();
    return d.days.some(g => g.include && g.key === d.cashDate && g.lines.some(l => !imported.has(l.ref)));
  },
  cashSection() {
    const d = this.retourData;
    const cashSel = this.units().find(u => u.key === this.cashSelKey);
    const q = (this.cashQ || '').toLowerCase();
    const suggestions = this.cashOpen ? U.rank(this.units().filter(u => this._cashFMatch(u)), q, u => u.name + ' ' + u.label + ' ' + u.sku).slice(0, 30) : [];
    const cashGross = d.cashLines.reduce((a, l) => a + l.price * l.qty, 0), cashPct = this._cashPct(d);
    const cashTotal = Math.round(cashGross * (1 - cashPct / 100) * 100) / 100;
    return `<div class="card" style="border-left:3px solid var(--nuit);margin-top:12px;">
      <h3 style="margin-top:0;">💵 Ventes en liquide (non SumUp)</h3>
      <p class="muted help">Ajoute ici les ventes de l'événement encaissées en espèces (absentes de l'export SumUp). Elles créent un ticket séparé « espèces » et déduisent aussi ton stock événement. Ajouter un produit déjà présent dans la liste ajoute simplement à sa quantité (au lieu de dupliquer la ligne).</p>
      ${this._cashFilterRow()}
      <div class="grid c2">
        <div class="fg autocomplete" data-onclose="Ventes.closeCashMenu"><label>Produit</label>
          <input id="cash_prod" type="text" autocomplete="off" placeholder="tape un nom ou un SKU…" value="${U.esc(this.cashQ)}"
            oninput="Ventes.setCashQ(this.value);U.refocus('cash_prod')">
          ${this.cashOpen && suggestions.length ? `<div class="ac-list" style="position:static;margin-top:4px;max-height:230px;overflow-y:auto;">${suggestions.map(u => `<div class="ac-item pp-row" onmousedown="event.preventDefault();Ventes.pickCashProduct('${u.key}')"><span class="pp-a">${U.esc(u.name)}${u.label ? ` <span class="pp-v">${U.esc(u.label)}</span>` : ''}</span><span class="pp-b">${U.esc(u.sku || '')}</span><span class="pp-c">${U.eur(u.price)}</span></div>`).join('')}</div>` : ''}
          ${this.cashOpen && !suggestions.length && this.cashQ ? `<div class="muted" style="padding:6px 2px;">Aucun produit ne correspond à « ${U.esc(this.cashQ)} ».</div>` : ''}
        </div>
        <div class="fg"><label>Date de l'événement</label><input type="date" value="${d.cashDate}" onchange="Ventes.setCashDate(this.value)"></div>
      </div>
      <div class="fg"><label>🎪 Événement (ventes espèces)</label>${this.eventSelect(this.retourData && this.retourData.cashEventName || '', 'Ventes.setCashEventName(v)')}</div>
      ${this._cashOnSumupDay() ? `<p class="muted" style="margin:6px 0;">ℹ️ Les frais de stand, de repas et de déplacement de cette journée sont déjà sur la journée SumUp du ${U.frDate(d.cashDate)} (bloc du haut, avec la case « 💵 frais payés en espèces ») : rien à saisir ici, ils ne sont jamais comptés deux fois.</p>` : `
      <div class="fg"><label>🏪 Frais de stand (€) <span class="muted help" style="text-transform:none;">— seulement si cette journée n'a PAS de ticket SumUp (sinon mets-le sur la journée ci-dessus)</span></label><input type="number" step="0.01" min="0" placeholder="0" style="max-width:160px;" value="${U.num(d.cashStandFee) || ''}" onchange="Ventes.setCashStandFee(this.value)"></div>
      <div class="fg"><label>🍽️ Repas (€) <span class="muted help" style="text-transform:none;">— idem, seulement sans ticket SumUp ce jour-là</span></label><input type="number" step="0.01" min="0" placeholder="0" style="max-width:160px;" value="${U.num(d.cashMealFee) || ''}" onchange="Ventes.setCashMealFee(this.value)"></div>
      <div class="fg"><label>🚗 Déplacement <span class="muted help" style="text-transform:none;">— idem, seulement sans ticket SumUp ce jour-là</span></label>${this.travelWidget((d.travelDet || {}).__cash, 'cash', d.cashTravel)}</div>
      <div class="fg"><label style="text-transform:none;display:inline-flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" style="width:auto;" ${d.cashFeeCash ? 'checked' : ''} onchange="Ventes.setCashFeeCash(this.checked)"> 💵 Frais payés en espèces <span class="muted help" style="text-transform:none;">— stand, repas et déplacement payés en liquide : ils ne sortent pas de la banque</span></label></div>`}
      ${cashSel ? `<div class="grid c2">
        <div class="fg"><label>Quantité</label><input id="cash_qty" type="number" step="1" min="1" value="${this.cashQty || 1}" onchange="Ventes.cashQty=Math.max(1,Math.round(U.num(this.value)))"></div>
        <div class="fg"><label>Prix unitaire TTC</label><input id="cash_price" type="number" step="0.01" value="${this.cashPrice !== '' ? this.cashPrice : Math.round(cashSel.price * 100) / 100}" onchange="Ventes.cashPrice=Math.round(U.num(this.value)*100)/100"></div>
      </div>
      <button class="btn-cta btn-sm" onclick="Ventes.addCashLine()">＋ Ajouter cette vente espèces</button>` : ''}
      ${d.cashLines.length ? `<div class="frow mt" style="align-items:flex-end;"><div class="fg" style="flex:0 0 150px;min-width:0;"><label style="white-space:nowrap;">Réduction (%) ${U.info('Réduction faite sur ces ventes espèces : appliquée sur le prix de chaque ligne à la validation (le chiffre d\'affaires et les stats restent justes). Laisse vide s\'il n\'y en a pas eu.')}</label><input type="number" step="0.5" min="0" max="99" placeholder="0" value="${cashPct || ''}" onchange="Ventes.setCashDisc(this.value)"></div></div>` : ''}
      ${d.cashLines.length ? `<div class="table-wrap mt"><table><thead><tr><th class="col-name">Produit</th><th>SKU</th><th class="num">Qté</th><th class="num">Prix U.</th><th class="num">Total</th><th></th></tr></thead>
        <tbody>${d.cashLines.map((l, i) => `<tr><td class="col-name"><b>${U.esc(l.name)}</b> <span class="muted">${U.esc(l.label || '')}</span></td><td>${l.sku ? `<span class="tag">${U.esc(l.sku)}</span>` : '—'}</td><td class="num">${U.qty(l.qty)}</td><td class="num">${U.eur(l.price)}</td><td class="num"><b>${U.eur(l.price * l.qty)}</b></td><td><button class="btn-icon" onclick="Ventes.removeCashLine(${i})">🗑️</button></td></tr>`).join('')}</tbody>
        <tfoot>${cashPct > 0 ? `<tr><th colspan="4">Sous-total</th><th class="num">${U.eur(cashGross)}</th><th></th></tr><tr><th colspan="4">Réduction (${U.qty(cashPct)} %)</th><th class="num">− ${U.eur(cashGross - cashTotal)}</th><th></th></tr>` : ''}<tr><th colspan="4">Total espèces</th><th class="num">${U.eur(cashTotal)}</th><th></th></tr></tfoot></table></div>` : ''}
    </div>`;
  },

  /* Consommables (sacs, étiquettes…) utilisés pendant l'événement : déduits du stock
     consommable et comptés en coût → marge plus précise dans les stats. */
  _setRetourConso(id) { this.retourConsoId = id; this.render(); },
  addRetourConso() {
    const c = Store.state.consumables.find(x => x.id === this.retourConsoId);
    const qty = U.num(this.retourConsoQty);
    if (!c) { U.toast('Choisis un consommable.', true); return; }
    if (qty <= 0) { U.toast('Quantité invalide.', true); return; }
    (this.retourData.consoLines = this.retourData.consoLines || []).push({ consumableId: c.id, name: c.name, qty, costUnit: U.num(c.costUnit) * Pricing.vatK() });
    this.retourConsoId = ''; this.retourConsoQty = 1; this.render();
  },
  removeRetourConso(i) { this.retourData.consoLines.splice(i, 1); this.render(); },
  /* Lignes consommables du retour d'événement = celles ajoutées à la main + les CARTES DE VISITE distribuées (champ dédié, relié à un consommable dans Paramètres) */
  _retourConsoAll(d) {
    const out = (d.consoLines || []).slice(), S = Store.state.settings, q = U.num(d.cardsGiven);
    const co = S.cardConsoId ? Store.state.consumables.find(x => x.id === S.cardConsoId) : null;
    if (co && q > 0) out.push({ consumableId: co.id, name: co.name, qty: q, costUnit: U.num(co.costUnit) * Pricing.vatK() });
    return out;
  },
  retourConsoSection() {
    const d = this.retourData;
    const avail = this._saleConsos(Store.state.consumables.slice()).sort((a, b) => Ventes._consoCmp(a, b));
    const cons = d.consoLines || [];
    const totalCost = cons.reduce((a, l) => a + l.costUnit * l.qty, 0);
    return `<div class="card" style="border-left:3px solid var(--caramel);margin-top:12px;">
      <h3 style="margin-top:0;">📦 Consommables utilisés (sacs, étiquettes…)</h3>
      ${(() => { const S = Store.state.settings, co = S.cardConsoId ? Store.state.consumables.find(x => x.id === S.cardConsoId) : null; if (!co) return '<p class="muted help">🪪 Pour compter tes cartes de visite distribuées, relie-les à un consommable : Paramètres → Réglages financiers → Consommables.</p>'; const q = U.num(d.cardsGiven), u = U.num(co.costUnit) * Pricing.vatK(); return `<div class="fg" style="max-width:340px;"><label>🪪 Cartes de visite distribuées</label><input type="number" step="1" min="0" value="${q || ''}" placeholder="0" onchange="Ventes.retourData.cardsGiven=U.num(this.value);Ventes.render()"><div class="muted" style="font-size:.8rem;margin-top:3px;">${q > 0 ? `${U.qty(q)} × ${U.eur(u)} = <b>${U.eur(q * u)}</b> · ` : ''}stock restant : ${U.qty(co.qty)}</div></div>`; })()}
      <p class="muted help">Indique ce que tu as consommé pendant l'événement (ex : sacs donnés aux clients). ${this.retourDeduct ? 'Déduit du stock consommable' : 'Non déduit (mode historique)'} et compté en <b>coût</b> pour une marge plus précise dans les stats.</p>
      ${avail.length ? `<div class="grid c2">
        <div class="fg"><label>Consommable</label>${U.customSelect({ value: this.retourConsoId, options: [{ v: '', l: '— choisir —' }].concat(avail.map(c => ({ v: c.id, l: Ventes._consoLabel(c) }))), onPick: 'Ventes._setRetourConso', cls: 'conso-pick' })}</div>
        <div class="fg"><label>Quantité utilisée</label><input id="retour_conso_qty" type="number" step="1" min="1" value="${this.retourConsoQty || 1}" onchange="Ventes.retourConsoQty=U.num(this.value)"></div>
      </div>
      <button class="btn-cta btn-sm" onclick="Ventes.addRetourConso()">＋ Ajouter</button>` : '<p class="muted">Aucun consommable en stock. Ajoute-les dans Stock → Consommables.</p>'}
      ${cons.length ? `<div class="table-wrap mt"><table><thead><tr><th class="col-name">Consommable</th><th class="num">Qté</th><th class="num">Coût unit.</th><th class="num">Coût total</th><th></th></tr></thead>
        <tbody>${cons.map((l, i) => `<tr><td class="col-name"><b>${U.esc(l.name)}</b>${this._consoDimsTxt(l.consumableId)}</td><td class="num">${U.qty(l.qty)}</td><td class="num">${U.eur(l.costUnit)}</td><td class="num"><b>${U.eur(l.costUnit * l.qty)}</b></td><td><button class="btn-icon" onclick="Ventes.removeRetourConso(${i})">🗑️</button></td></tr>`).join('')}</tbody>
        <tfoot><tr><th colspan="3">Coût total consommables</th><th class="num">${U.eur(totalCost)}</th><th></th></tr></tfoot></table></div>` : ''}
    </div>`;
  },

  /* ── Édition d'un ticket d'événement DÉJÀ validé ──
     Antho ne peut pas toujours compter les sacs / connaître les frais de stand le jour du
     marché. Depuis l'historique, il clique « 🎪 Modifier » sur un ticket d'événement et
     retombe sur un panneau (comme le retour d'événement) où il saisit à la main les frais
     de stand et les consommables utilisés. Les consommables ajoutés sont des lignes kind:'C'
     du ticket : déduites du stock (sauf ticket historique) et comptées en coût dans la marge
     du mois de l'événement. Le retrait re-crédite le stock ; annuler le ticket entier re-crédite
     tout (via undoOps). */
  editEventTicket(id) { this.editTicketId = id; this.edRepl = -1; this.edKey = ''; this.edQ = ''; this.edOpen = false; this.edQty = 1; this.edPrice = ''; this.edLotId = ''; this.ticketConsoId = ''; this.ticketConsoQty = 1; this.ticketCashQ = ''; this.ticketCashOpen = false; this.ticketCashSelKey = ''; this.ticketCashQty = 1; this.ticketCashPrice = ''; this.cashFType = 'all'; this.cashFVariant = 'all'; this.render(); },
  closeEditTicket() { this.editTicketId = ''; this.render(); },
  _setTicketConso(id) { this.ticketConsoId = id; this.render(); },
  addTicketConso() {
    const s = Store.state.sales.find(x => x.id === this.editTicketId); if (!s) return;
    const c = Store.state.consumables.find(x => x.id === this.ticketConsoId);
    const qty = U.num(this.ticketConsoQty);
    if (!c) { U.toast('Choisis un consommable.', true); return; }
    if (qty <= 0) { U.toast('Quantité invalide.', true); return; }
    const cost = U.num(c.costUnit) * Pricing.vatK() * qty;
    const snaps = [Store.snapshot('sales', s), Store.snapshot('consumables', c)];   // annulation (2026-11-08) : ticket + stock du consommable d'avant
    let take = 0;
    if (!s.historical) {
      take = Math.min(U.num(c.qty), qty);
      if (take > 0) { c.qty = U.num(c.qty) - take; (s.undoOps = s.undoOps || []).push({ kind: 'C', pId: c.id, qty: take }); }
    }
    (s.items = s.items || []).push({ kind: 'C', pId: c.id, vId: '', name: c.name, label: '', sku: '', lotLabel: '', qty, price: 0, cost, _take: take });
    const entry = Store.log('vente', `Consommable ajouté au ticket ${U.frDateTime(s.ts)} : ${c.name} ×${U.qty(qty)} · coût ${U.eur(cost)}`, { type: 'restoreBatch', data: snaps });
    this.ticketConsoId = ''; this.ticketConsoQty = 1;
    Store.save(...(s.historical ? ['sales'] : ['sales', 'consumables']));
    this.render();
    U.toast(`📦 ${c.name} ×${U.qty(qty)} ajouté · coût ${U.eur(cost)}${s.historical ? ' (stock non déduit)' : ''}.`, false, entry.id);
  },
  removeTicketConso(idx) {
    const s = Store.state.sales.find(x => x.id === this.editTicketId); if (!s) return;
    const it = (s.items || [])[idx];
    if (!it || it.kind !== 'C') return;
    const snaps = [Store.snapshot('sales', s)], co0 = Store.state.consumables.find(x => x.id === it.pId);
    if (co0) snaps.push(Store.snapshot('consumables', co0));
    if (!s.historical && U.num(it._take) > 0) {
      const co = Store.state.consumables.find(x => x.id === it.pId);
      if (co) co.qty = U.num(co.qty) + U.num(it._take);
      const oi = (s.undoOps || []).findIndex(o => o.kind === 'C' && o.pId === it.pId && U.num(o.qty) === U.num(it._take));
      if (oi >= 0) s.undoOps.splice(oi, 1);
    }
    s.items.splice(idx, 1);
    const entry = Store.log('vente', `Consommable retiré du ticket ${U.frDateTime(s.ts)} : ${it.name}`, { type: 'restoreBatch', data: snaps });
    Store.save('sales', 'consumables');
    this.render();
    U.toast('Consommable retiré du ticket.', false, entry.id);
  },

  /* ── Modifier les PRODUITS d'une vente déjà enregistrée (2026-10-09) : retirer une ligne, changer sa quantité, la remplacer, en ajouter ──
     Le stock suit toujours : retirer / diminuer re-crédite les lots d'où les pièces étaient sorties (retrouvés dans `sale.undoOps`),
     augmenter / ajouter / remplacer sort du stock (lot à la DLUO la plus courte, stock de la vente). Une vente d'historique (jamais
     passée par le stock) ou une ligne non déduite ne touche pas au stock. Chaque action est annulable (↺) : fiche vente + produits touchés. */
  /* Pour chaque ligne produit (M / A) : les morceaux d'`undoOps` qui la concernent [{ e:{op,left}, take }]. Reconstruit à chaque fois (jamais stocké) :
     on parcourt les lignes dans l'ordre et chacune « consomme » les opérations du même produit / de la même variante de stock (une déclinaison sans stock propre → sa variante principale). */
  _attribute(s) {
    const pool = (s.undoOps || []).map(op => ({ op, left: U.num(op.qty) }));
    return (s.items || []).map(it => {
      if ((it.kind !== 'M' && it.kind !== 'A') || it.deducted === false) return [];
      let key, need = U.num(it.qty) - U.num(it.missing);
      if (it.kind === 'M') { const p = Store.state.stockM.find(x => x.id === it.pId), v = p && Stock.stockVar(p, it.vId); key = 'M|' + it.pId + '|' + (v ? v.id : it.vId); } else key = 'A|' + it.pId + '|';
      const out = [];
      for (const e of pool) {
        if (need <= 0) break;
        if (e.left <= 0 || (e.op.kind + '|' + e.op.pId + '|' + (e.op.kind === 'M' ? e.op.vId : '')) !== key) continue;
        const t = Math.min(e.left, need); e.left -= t; need -= t; out.push({ e, take: t });
      }
      return out;
    });
  },
  _creditParts(parts) { let n = 0; parts.forEach(({ e, take }) => { if (take > 0) { this.applyUndoOp({ ...e.op, qty: take }); e.op.qty = U.num(e.op.qty) - take; n += take; } }); return n; },
  _cleanOps(s) { s.undoOps = (s.undoOps || []).filter(o => U.num(o.qty) > 0); },
  /* Photographie AVANT modification : la vente + tous les produits stock / accessoires qu'elle référence (+ ceux qu'on va ajouter) */
  _editSnaps(s, extra) {
    const snaps = [Store.snapshot('sales', s)], seen = new Set();
    const add = (kind, pId) => {
      const k = kind + '|' + pId; if (seen.has(k)) return; seen.add(k);
      const rec = kind === 'A' ? Store.state.catalogA.find(x => x.id === pId) : Store.state.stockM.find(x => x.id === pId);
      if (rec) snaps.push(Store.snapshot(kind === 'A' ? 'catalogA' : 'stockM', rec));
    };
    (s.items || []).forEach(i => { if (i.kind === 'M' || i.kind === 'A') add(i.kind, i.pId); });
    (extra || []).forEach(e => add(e.kind, e.pId));
    return snaps;
  },
  _editDone(s, snaps, label, msg, short) {
    this._retotal(s);
    const entry = Store.log('vente', `${label} — vente du ${U.frDateTime(s.ts)}`, { type: 'restoreBatch', data: snaps });
    Store.save('sales', 'stockM', 'catalogA');
    this.render();
    U.toast(msg, false, entry.id);
    if (short && short.length) this._alertShortfalls(short);
  },
  _itemUnits(it) { return U.num(it.pack) >= 2 ? U.num(it.packs) : U.num(it.qty); },
  async removeSaleItem(id, idx) {
    const s = Store.state.sales.find(x => x.id === id), it = s && s.items[idx]; if (!it || s.cancelled) return;
    const back0 = (this._attribute(s)[idx] || []).reduce((a, x) => a + x.take, 0);
    const lbl = it.name + (it.label ? ' ' + it.label : '');
    if (!await U.confirm(`Retirer « ${lbl} » × ${U.qty(this._itemUnits(it))} de cette vente ?\n\n` + (back0 > 0 ? `Le stock est re-crédité de ${U.qty(back0)} pièce(s), sur les lots d'où elles étaient sorties.` : `Cette vente n'avait pas sorti ce produit du stock : rien à re-créditer.`) + `\nLe total, le bénéfice et les statistiques sont recalculés. Tu pourras annuler.`, { title: '🗑️ Retirer ce produit', okLabel: 'Retirer', danger: true })) return;
    const snaps = this._editSnaps(s);
    const back = this._creditParts(this._attribute(s)[idx] || []); this._cleanOps(s);
    s.items.splice(idx, 1);
    if (this.edRepl >= 0) this.edRepl = -1;
    this._editDone(s, snaps, `Produit retiré — ${lbl}`, `« ${lbl} » retiré de la vente` + (back > 0 ? ` · ${U.qty(back)} pièce(s) remise(s) en stock.` : '.'));
  },
  setItemQty(id, idx, val) {
    const s = Store.state.sales.find(x => x.id === id), it = s && s.items[idx];
    if (!it || s.cancelled || (it.kind !== 'M' && it.kind !== 'A')) return;
    const mul = U.num(it.pack) >= 2 ? U.num(it.pack) : 1, cur = this._itemUnits(it), n = Math.max(0, Math.round(U.num(val)));
    if (n === cur) { this.render(); return; }
    if (n === 0) { this.render(); this.removeSaleItem(id, idx); return; }
    const oldPieces = U.num(it.qty), newPieces = n * mul, delta = newPieces - oldPieces, lbl = it.name + (it.label ? ' ' + it.label : '');
    const snaps = this._editSnaps(s), attr = this._attribute(s)[idx] || [];
    let back = 0, took = 0, short = [];
    if (delta < 0) {
      const deductedOld = oldPieces - U.num(it.missing), deductedNew = Math.min(deductedOld, newPieces);
      let left = deductedOld - deductedNew; const parts = [];
      for (let k = attr.length - 1; k >= 0 && left > 0; k--) { const t = Math.min(attr[k].take, left); left -= t; parts.push({ e: attr[k].e, take: t }); }   // on rend d'abord les dernières pièces sorties
      back = this._creditParts(parts); this._cleanOps(s);
      it.cost = oldPieces > 0 ? U.num(it.cost) * newPieces / oldPieces : 0;
      if (newPieces - deductedNew > 0) it.missing = newPieces - deductedNew; else delete it.missing;
    } else if (!s.historical && it.deducted !== false) {
      const tmp = { items: [], total: 0, undoOps: [] };
      short = this._deductSale(tmp, [{ kind: it.kind, pId: it.pId, vId: it.vId, name: it.name, label: it.label, sku: it.sku, lotLabel: '', lotId: attr.length ? attr[attr.length - 1].e.op.lId : undefined, price: U.num(it.price), qty: delta }], s.source);   // d'abord le lot de cette ligne (le reste, DLUO la plus courte)
      const ni = tmp.items[0] || {};
      s.undoOps = (s.undoOps || []).concat(tmp.undoOps);
      took = delta - U.num(ni.missing);
      it.cost = U.num(it.cost) + U.num(ni.cost);
      const lt = this._opsLotLabel(tmp.undoOps); if (lt && !String(it.lotLabel || '').includes(lt)) it.lotLabel = [it.lotLabel, lt].filter(Boolean).join(' / ');
      if (U.num(ni.missing) > 0) it.missing = U.num(it.missing) + U.num(ni.missing);
    }
    it.qty = newPieces; if (mul > 1) it.packs = n;
    this._editDone(s, snaps, `Quantité modifiée — ${lbl} : ${U.qty(cur)} → ${U.qty(n)}`, `${lbl} : ${U.qty(cur)} → ${U.qty(n)}` + (back > 0 ? ` · ${U.qty(back)} pièce(s) remise(s) en stock.` : took > 0 ? ` · ${U.qty(took)} pièce(s) sortie(s) du stock.` : '.'), short);
  },
  startReplace(id, idx) {
    this.edRepl = idx; this.edKey = ''; this.edQ = ''; this.edOpen = true; this.edQty = 1; this.edPrice = ''; this.edLotId = '';
    this.render();
    const el = document.getElementById('ed_prod'); if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); }
  },
  cancelEdLine() { this.edRepl = -1; this.edKey = ''; this.edQ = ''; this.edOpen = false; this.edQty = 1; this.edPrice = ''; this.edLotId = ''; this.render(); },
  setEdQ(v) { this.edQ = v; this.edOpen = true; this.edKey = ''; this.edLotId = ''; this.render(); },
  /* Lots en stock (dans le stock de la vente) d'un produit à choisir pour la ligne ajoutée / remplaçante : DLUO la plus courte d'abord */
  _edLots(u, s) {
    if (!u || u.kind !== 'M' || U.num(u.vLots) >= 2) return [];
    const src = s.source || 'general';
    return u.lots.filter(l => this.lotQtyS(l, src) > 0).sort((a, b) => (a.dluo || '9999').localeCompare(b.dluo || '9999'));
  },
  /* Libellé « n° · DLUO / n° · DLUO » des lots réellement débités par une liste d'opérations */
  _opsLotLabel(ops) {
    const out = [];
    (ops || []).forEach(op => { if (op.kind !== 'M') return; const m = op.lotMeta || {}, t = (m.lotNumber || 'sans n°') + (m.dluo ? ' · ' + U.frDate(m.dluo) : ''); if (!out.includes(t)) out.push(t); });
    return out.join(' / ');
  },
  _lotText(l) { return (l.lotNumber || 'sans n°') + (l.dluo ? ' · ' + U.frDate(l.dluo) : ''); },
  pickEdLot(id) { this.edLotId = id; this.render(); },
  closeEdMenu() { if (this.edOpen) { this.edOpen = false; this.render(); } },
  pickEd(key) {
    const u = this.units().find(x => x.key === key), s = Store.state.sales.find(x => x.id === this.editTicketId), old = s && this.edRepl >= 0 ? s.items[this.edRepl] : null;
    this.edKey = key; this.edQ = u ? u.name + (u.label ? ' · ' + u.label : '') : this.edQ; this.edOpen = false;
    this.edPrice = u ? Math.round(u.price * 100) / 100 : ''; this.edQty = old ? Math.max(1, this._itemUnits(old)) : 1;
    const lots = s ? this._edLots(u, s) : [];
    this.edLotId = lots.length === 1 ? lots[0].id : '';   // un seul lot en stock → présélectionné ; plusieurs → à choisir (comme au terminal de vente)
    this.render();
  },
  applyEdLine() {
    const s = Store.state.sales.find(x => x.id === this.editTicketId); if (!s || s.cancelled) return;
    const u = this.units().find(x => x.key === this.edKey); if (!u) { U.toast('Choisis un produit.', true); return; }
    const qty = Math.max(1, Math.round(U.num(this.edQty))), price = Math.round((this.edPrice !== '' ? U.num(this.edPrice) : u.price) * 100) / 100;
    const repl = this.edRepl >= 0 ? s.items[this.edRepl] : null, pos = repl ? this.edRepl : s.items.length;
    const lots = s.historical ? [] : this._edLots(u, s), lot = lots.find(l => l.id === this.edLotId);
    if (lots.length > 1 && !lot) { U.toast('Choisis le lot du produit (vérifie le n° de lot en main).', true); return; }
    const snaps = this._editSnaps(s, [{ kind: u.kind, pId: u.pId }]);
    let back = 0, short = [], items;
    if (repl) { back = this._creditParts(this._attribute(s)[pos] || []); this._cleanOps(s); }
    if (s.historical) items = [{ kind: u.kind, pId: u.pId, vId: u.vId, name: u.name, label: u.label, sku: u.sku, qty, price }];   // vente d'historique : jamais passée par le stock
    else {
      const tmp = { items: [], total: 0, undoOps: [] };
      short = this._deductSale(tmp, [{ kind: u.kind, pId: u.pId, vId: u.vId, name: u.name, label: u.label, sku: u.sku, lotLabel: lot ? this._lotText(lot) : '', lotId: lot ? lot.id : undefined, price, qty, ...(U.num(u.vLots) >= 2 ? { vLots: u.vLots } : {}) }], s.source);
      s.undoOps = (s.undoOps || []).concat(tmp.undoOps); items = tmp.items;
      if (items[0]) items[0].lotLabel = this._opsLotLabel(tmp.undoOps) || items[0].lotLabel;   // les lots réellement débités (le lot choisi, puis le suivant s'il n'en avait pas assez)
    }
    s.items.splice(pos, repl ? 1 : 0, ...items);
    const lbl = u.name + (u.label ? ' ' + u.label : '');
    this.edRepl = -1; this.edKey = ''; this.edQ = ''; this.edOpen = false; this.edQty = 1; this.edPrice = ''; this.edLotId = '';
    this._editDone(s, snaps, repl ? `Produit remplacé — ${repl.name} → ${lbl}` : `Produit ajouté — ${lbl}`,
      (repl ? `« ${repl.name}${repl.label ? ' ' + repl.label : ''} » remplacé par « ${lbl} » × ${U.qty(qty)}` : `« ${lbl} » × ${U.qty(qty)} ajouté`) + (s.historical ? ' (stock non touché : vente d\'historique).' : (repl && back > 0 ? ` · ${U.qty(back)} pièce(s) de l'ancien produit remise(s) en stock, le nouveau est sorti du stock.` : ' · sorti du stock.')), short);
  },
  /* Bloc « ajouter / remplacer un produit » sous le tableau des articles d'une vente enregistrée */
  editLinePicker(s) {
    const sel = this.units().find(u => u.key === this.edKey), repl = this.edRepl >= 0 ? s.items[this.edRepl] : null;
    const sugg = this.edOpen ? U.rank(this.units().filter(u => this._cashFMatch(u)), (this.edQ || '').toLowerCase(), u => u.name + ' ' + u.label + ' ' + u.sku).slice(0, 30) : [];
    return `<div class="mt" style="border-top:1px dashed var(--card-border);padding-top:12px;">
      <h3 style="font-size:.9rem;margin:0 0 6px;">${repl ? `🔄 Remplacer « ${U.esc(repl.name + (repl.label ? ' ' + repl.label : ''))} » par…` : '➕ Ajouter un produit oublié'} ${repl ? `<button class="btn-ghost btn-sm" style="margin-left:8px;" onclick="Ventes.cancelEdLine()">✖ Annuler le remplacement</button>` : ''}</h3>
      <p class="muted help">${s.historical ? 'Vente d\'historique (jamais passée par le stock) : le stock n\'est pas modifié.' : 'Le produit choisi est sorti du stock tout de suite' + (repl ? ' ; l\'ancien est remis en stock' : '') + '. Prix, quantité et bénéfice de la vente sont recalculés.'}</p>
      ${this._cashFilterRow()}
      <div class="grid c2">
        <div class="fg autocomplete" data-onclose="Ventes.closeEdMenu"><label>Produit</label>
          <input id="ed_prod" type="text" autocomplete="off" placeholder="tape un nom ou un SKU…" value="${U.esc(this.edQ)}" oninput="Ventes.setEdQ(this.value);U.refocus('ed_prod')">
          ${this.edOpen && sugg.length ? `<div class="ac-list" style="position:static;margin-top:4px;max-height:230px;overflow-y:auto;">${sugg.map(u => `<div class="ac-item pp-row" onmousedown="event.preventDefault();Ventes.pickEd('${u.key}')"><span class="pp-a">${U.esc(u.name)}${u.label ? ` <span class="pp-v">${U.esc(u.label)}</span>` : ''}</span><span class="pp-b">${U.esc(u.sku || '')}</span><span class="pp-c">${U.eur(u.price)}</span></div>`).join('')}</div>` : ''}
          ${this.edOpen && !sugg.length && this.edQ ? `<div class="muted" style="padding:6px 2px;">Aucun produit ne correspond à « ${U.esc(this.edQ)} ».</div>` : ''}
        </div>
        ${sel && !s.historical && sel.kind === 'M' ? (() => {
          if (U.num(sel.vLots) >= 2) return `<div class="fg"><label>Stock</label><div class="muted" style="padding:9px 11px;border:1px solid var(--input-border);border-radius:9px;">Lot de ${sel.vLots} sans stock propre : pris sur la variante principale (DLUO la plus courte d'abord)</div></div>`;
          const lots = this._edLots(sel, s);
          return `<div class="fg"><label>Lot (plus proche DLUO d'abord)</label>${lots.length ? U.customSelect({ value: this.edLotId, options: (lots.length > 1 ? [{ v: '', l: '— choisis le lot (vérifie le n° en main) —' }] : []).concat(lots.map((l, k) => ({ v: l.id, l: this._lotText(l) + ' · dispo ' + U.qty(this.lotQtyS(l, s.source || 'general')) + (k === 0 && lots.length > 1 ? ' · ⭐ DLUO la plus courte' : '') }))), onPick: 'Ventes.pickEdLot' }) : `<div class="muted" style="padding:9px 11px;border:1px solid var(--input-border);border-radius:9px;">Aucun lot en stock ${(s.source || 'general') === 'event' ? 'événement' : 'général'} (la vente sera enregistrée, le stock restera à 0)</div>`}</div>`;
        })() : ''}
        ${sel ? `<div class="fg"><label>Quantité${U.num(sel.vLots) >= 2 ? ' (lots de ' + sel.vLots + ')' : ''}</label><input type="text" inputmode="numeric" value="${this.edQty || 1}" onchange="Ventes.edQty=Math.max(1,Math.round(U.num(this.value)))"></div>` : ''}
      </div>
      ${sel ? `<div class="fg" style="max-width:200px;"><label>Prix unitaire TTC</label><input type="number" step="0.01" min="0" value="${this.edPrice !== '' ? this.edPrice : Math.round(sel.price * 100) / 100}" onchange="Ventes.edPrice=Math.max(0,Math.round(U.num(this.value)*100)/100)"></div>
      <button class="btn-cta btn-sm" onclick="Ventes.applyEdLine()">${repl ? '🔄 Remplacer' : '＋ Ajouter à la vente'}</button>` : ''}
    </div>`;
  },

  /* ── Vente en liquide ajoutée APRÈS COUP sur un ticket SumUp déjà validé (2026-09-30) ──
     Demande d'Antho : pouvoir revenir sur un ticket événement et y rattacher une vente encaissée
     en espèces, pour que la quantité combinée (SumUp + liquide) serve à résoudre l'ambiguïté
     « plusieurs lots » sans qu'il ait à choisir un lot au hasard. Le liquide reste un ticket SÉPARÉ
     (payment:'cash', lié via `cashSiblingOf`/`cashSiblingId`) pour que les frais SumUp restent
     calculés sur la seule part réellement encaissée par carte — mais `_todoCat` (Articles à
     traiter) relit l'état ACTUEL du stock à chaque rendu : dès que le liquide est déduit ici, la
     ligne SumUp en attente sur le même produit repasse automatiquement « prête à déduire » si la
     quantité combinée vide bien les lots, sans aucune fusion de données nécessaire. */
  setTicketCashQ(v) { this.ticketCashQ = v; this.ticketCashOpen = true; this.ticketCashSelKey = ''; this.render(); },
  closeTicketCashMenu() { if (this.ticketCashOpen) { this.ticketCashOpen = false; this.render(); } },
  pickTicketCashProduct(key) {
    const u = this.units().find(x => x.key === key);
    this.ticketCashSelKey = key; this.ticketCashQ = u ? u.name + (u.label ? ' · ' + u.label : '') : this.ticketCashQ;
    this.ticketCashOpen = false; this.ticketCashPrice = u ? Math.round(u.price * 100) / 100 : ''; this.ticketCashQty = 1; this.render();
  },
  _ticketCashSibling(s) { return Store.state.sales.find(x => x.id === s.cashSiblingId); },
  /* Cible de l'ajout : si le ticket ouvert EST DÉJÀ un ticket espèces (payment:'cash', ex. créé
     depuis le panneau de retour d'événement), on ajoute directement dedans — pas de sibling,
     ça n'aurait aucun sens. Sinon (ticket SumUp), on ajoute dans le ticket espèces séparé et lié
     (créé à la volée). Corrige un bug signalé par Antho : « 🎪 Modifier » sur un ticket espèces
     ne proposait aucun moyen d'y ajouter d'autres produits après coup. */
  _ticketCashTarget(s) { return s.payment === 'cash' ? s : this._ticketCashSibling(s); },
  /* Prix/quantité arrondis (2 décimales / entier) dès la sélection. Ajouter un produit déjà
     présent sur ce ticket CUMULE sa quantité (moyenne pondérée du prix, ops de déduction
     accumulées sur la même ligne) au lieu de dupliquer — Antho saisit ses ventes espèces au fil
     de l'eau (dans l'ordre où elles arrivent), donc un même produit revient souvent plusieurs fois. */
  addTicketCash() {
    const s = Store.state.sales.find(x => x.id === this.editTicketId); if (!s) return;
    const u = this.units().find(x => x.key === this.ticketCashSelKey);
    if (!u) { U.toast('Choisis un produit.', true); return; }
    const qty = Math.round(U.num(this.ticketCashQty) || U.numVal('ticket_cash_qty'));
    if (qty <= 0) { U.toast('Quantité invalide.', true); return; }
    const price = Math.round((this.ticketCashPrice !== '' ? U.num(this.ticketCashPrice) : u.price) * 100) / 100;
    const selfCash = s.payment === 'cash';
    let cash = this._ticketCashTarget(s), isNew = false;
    if (!cash) {
      cash = { id: U.uid(), ts: s.ts, source: 'event', channel: 'direct', payment: 'cash', delivery: 'clickcollect', customerName: '', eventFee: 0, eventName: s.eventName || '', travelCost: 0, items: [], total: 0, cancelled: false, undoOps: [], fromImport: !!s.fromImport, historical: !!s.historical, cashSiblingOf: s.id };
      isNew = true;
    }
    const existing = cash.items.find(it => it.kind === u.kind && it.pId === u.pId && it.vId === u.vId);
    if (cash.historical) {
      if (existing) {
        const ttc = existing.qty * existing.price + qty * price;
        existing.qty += qty; existing.price = Math.round((ttc / existing.qty) * 100) / 100;
      } else {
        cash.items.push({ kind: u.kind, pId: u.pId, vId: u.vId, name: u.name, label: u.label, sku: u.sku, qty, price });
      }
    } else {
      const before = (cash.undoOps || []).length;
      this._deductSale(cash, [{ kind: u.kind, pId: u.pId, vId: u.vId, name: u.name, label: u.label, sku: u.sku, lotLabel: '', price, qty }], 'event');
      const newItem = cash.items[cash.items.length - 1];
      const newOps = (cash.undoOps || []).slice(before);
      if (existing) {
        const ttc = existing.qty * existing.price + newItem.qty * newItem.price;
        existing.qty += newItem.qty; existing.price = Math.round((ttc / existing.qty) * 100) / 100;
        existing.cost = U.num(existing.cost) + U.num(newItem.cost);
        existing.lotLabel = [existing.lotLabel, newItem.lotLabel].filter(Boolean).join(' / ');
        existing._ops = (existing._ops || []).concat(newOps);
        cash.items.pop(); // la ligne fraîchement ajoutée vient d'être fusionnée dans "existing"
      } else {
        newItem._ops = newOps;
      }
    }
    cash.total = cash.items.reduce((a, it) => a + it.price * it.qty, 0);
    if (isNew) { Store.state.sales.unshift(cash); s.cashSiblingId = cash.id; }
    Store.log('vente', `Vente en liquide ajoutée au ticket ${U.frDateTime(s.ts)} : ${u.name}${u.label ? ' ' + u.label : ''} ×${U.qty(qty)} · ${U.eur(price * qty)}`);
    this.ticketCashSelKey = ''; this.ticketCashQ = ''; this.ticketCashQty = 1; this.ticketCashPrice = ''; this.cashFType = 'all'; this.cashFVariant = 'all';
    Store.save(...(cash.historical ? ['sales'] : ['sales', 'stockM', 'catalogA', 'consumables']));
    this.render();
    U.toast(selfCash ? `💵 Produit ajouté à ce ticket.` : `💵 Vente en liquide ajoutée${cash.historical ? '' : ' — si ça vide bien le stock restant, la ligne SumUp de ce produit passera « prête à déduire » dans 🧩 Articles à traiter'}.`);
  },
  removeTicketCash(idx) {
    const s = Store.state.sales.find(x => x.id === this.editTicketId); if (!s) return;
    const cash = this._ticketCashTarget(s); if (!cash) return;
    const it = (cash.items || [])[idx]; if (!it) return;
    (it._ops || []).forEach(op => this.applyUndoOp(op));
    cash.undoOps = (cash.undoOps || []).filter(op => !(it._ops || []).includes(op));
    cash.items.splice(idx, 1);
    cash.total = cash.items.reduce((a, i2) => a + i2.price * i2.qty, 0);
    Store.log('vente', `Vente en liquide retirée du ticket ${U.frDateTime(s.ts)} : ${it.name}`);
    if (cash.id !== s.id && !cash.items.length) { Store.state.sales = Store.state.sales.filter(x => x.id !== cash.id); delete s.cashSiblingId; }
    Store.save('sales', 'stockM', 'catalogA', 'consumables');
    this.render();
    U.toast('Vente en liquide retirée, stock re-crédité.');
  },

  ticketCashCard(s) {
    const selfCash = s.payment === 'cash';
    const cash = this._ticketCashTarget(s);
    const cashSel = this.units().find(u => u.key === this.ticketCashSelKey);
    const q = (this.ticketCashQ || '').toLowerCase();
    const suggestions = this.ticketCashOpen ? U.rank(this.units().filter(u => this._cashFMatch(u)), q, u => u.name + ' ' + u.label + ' ' + u.sku).slice(0, 30) : [];
    const items = cash ? cash.items : [];
    const total = items.reduce((a, it) => a + it.price * it.qty, 0);
    return `<div class="card" style="border-left:3px solid var(--nuit);">
      <h2>💵 ${selfCash ? 'Produits vendus en liquide' : 'Vente(s) en liquide pour cet événement'}</h2>
      <p class="muted help">${selfCash
        ? 'Ajoute d\'autres produits vendus en espèces sur ce même ticket (absents de l\'export SumUp). Le stock événement est déduit tout de suite.'
        : 'Ajoute ici une vente encaissée en espèces sur ce même événement, absente de l\'export SumUp. Elle part dans un ticket « espèces » séparé (lié à celui-ci) — les frais de paiement restent calculés uniquement sur ce qui est vraiment passé par carte. Le stock événement est déduit tout de suite : si ça vide bien un produit dont une ligne SumUp est en attente (« 🔀 Plusieurs lots ») dans 🧩 Articles à traiter, cette ligne devient « prête à déduire » en un clic, sans avoir à choisir un lot au hasard.'}
        Ajouter un produit déjà présent dans la liste ajoute simplement à sa quantité (au lieu de dupliquer la ligne).</p>
      ${this._cashFilterRow()}
      <div class="grid c2">
        <div class="fg autocomplete" data-onclose="Ventes.closeTicketCashMenu"><label>Produit</label>
          <input id="ticket_cash_prod" type="text" autocomplete="off" placeholder="tape un nom ou un SKU…" value="${U.esc(this.ticketCashQ)}"
            oninput="Ventes.setTicketCashQ(this.value);U.refocus('ticket_cash_prod')">
          ${this.ticketCashOpen && suggestions.length ? `<div class="ac-list" style="position:static;margin-top:4px;max-height:230px;overflow-y:auto;">${suggestions.map(u => `<div class="ac-item pp-row" onmousedown="event.preventDefault();Ventes.pickTicketCashProduct('${u.key}')"><span class="pp-a">${U.esc(u.name)}${u.label ? ` <span class="pp-v">${U.esc(u.label)}</span>` : ''}</span><span class="pp-b">${U.esc(u.sku || '')}</span><span class="pp-c">${U.eur(u.price)}</span></div>`).join('')}</div>` : ''}
          ${this.ticketCashOpen && !suggestions.length && this.ticketCashQ ? `<div class="muted" style="padding:6px 2px;">Aucun produit ne correspond à « ${U.esc(this.ticketCashQ)} ».</div>` : ''}
        </div>
        ${cashSel ? `<div class="fg"><label>Quantité</label><input id="ticket_cash_qty" type="number" step="1" min="1" value="${this.ticketCashQty || 1}" onchange="Ventes.ticketCashQty=Math.max(1,Math.round(U.num(this.value)))"></div>` : ''}
      </div>
      ${cashSel ? `<div class="fg" style="max-width:200px;"><label>Prix unitaire TTC</label><input id="ticket_cash_price" type="number" step="0.01" value="${this.ticketCashPrice !== '' ? this.ticketCashPrice : Math.round(cashSel.price * 100) / 100}" onchange="Ventes.ticketCashPrice=Math.round(U.num(this.value)*100)/100"></div>
      <button class="btn-cta btn-sm" onclick="Ventes.addTicketCash()">＋ Ajouter cette vente espèces</button>` : ''}
      ${items.length ? `<div class="table-wrap mt"><table><thead><tr><th class="col-name">Produit</th><th>SKU</th><th class="num">Qté</th><th class="num">Prix U.</th><th class="num">Total</th><th></th></tr></thead>
        <tbody>${items.map((it, i) => `<tr><td class="col-name"><b>${U.esc(it.name)}</b> <span class="muted">${U.esc(it.label || '')}</span></td><td>${it.sku ? `<span class="tag">${U.esc(it.sku)}</span>` : '—'}</td><td class="num">${U.qty(it.qty)}</td><td class="num">${U.eur(it.price)}</td><td class="num"><b>${U.eur(it.price * it.qty)}</b></td><td><button class="btn-icon" title="Retirer" onclick="Ventes.removeTicketCash(${i})">🗑️</button></td></tr>`).join('')}</tbody>
        <tfoot><tr><th colspan="4">Total espèces</th><th class="num">${U.eur(total)}</th><th></th></tr></tfoot></table></div>` : ''}
    </div>`;
  },

  renderTicketEditor() {
    const s = Store.state.sales.find(x => x.id === this.editTicketId);
    if (!s) { this.editTicketId = ''; this.render(); return; }
    const isEv = this._isEventSale(s);
    const consoItems = (s.items || []).map((it, i) => ({ it, i })).filter(x => x.it.kind === 'C');
    const soldItems = (s.items || []).map((it, i) => ({ it, i })).filter(x => x.it.kind !== 'C');
    const avail = this._saleConsos(Store.state.consumables.slice()).sort((a, b) => Ventes._consoCmp(a, b));
    const consoCost = consoItems.reduce((a, x) => a + U.num(x.it.cost), 0);
    App.mount(`
      <div class="view-title" style="justify-content:space-between;align-items:flex-start;gap:12px;">
        <div><h1>${isEv ? "Modifier l'événement" : 'Modifier la vente'}</h1><span class="sub">${U.frDateTime(s.ts)} · ${isEv ? 'frais de stand, consommables & prix' : "frais d'envoi, consommables & prix"}</span></div>
        <button class="btn-ghost" style="flex:0 0 auto;white-space:nowrap;" onclick="Ventes.closeEditTicket()">← Retour à l'historique</button>
      </div>
      <div class="card sensitive-card" style="border-left:3px solid var(--caramel);">
        <h2>🧮 Résumé de cette commande</h2>
        <div class="sensitive">${this.saleSummaryHTML(s)}</div>
      </div>
      <div class="card">
        <h2>👤 Client &amp; paiement</h2>
        ${s.cancelled ? '' : `<div class="fg" style="max-width:360px;margin-bottom:10px;"><label>Moyen de paiement <span class="muted help">Le client change d'avis après coup (virement → espèces…) : change-le ici. Les frais de paiement (SumUp / Stripe) se recalculent tout seuls dans la compta.</span></label>${this.paySelect(s)}</div>`}
        <div class="fg" style="max-width:360px;"><label>Nom du client (optionnel)</label><input type="text" data-clcombo autocomplete="off" placeholder="nom du client ou du chien…" value="${U.esc(Clients.show(s.customerName || ''))}" onchange="Ventes.setCustomerName('${s.id}',this.value)"></div>
      </div>
      ${isEv ? `
      <div class="card">
        <h2>🎪 Événement & frais de stand</h2>
        ${this.eventNamesDatalist()}
        <div class="grid c3">
          <div class="fg"><label>Nom de l'événement <span class="muted help">sert aux statistiques par événement (Statistiques → 🎪 Événements)</span></label>${this.eventSelect(s.eventName || '', `Ventes.setEventName('${s.id}',v)`)}</div>
          <div class="fg"><label>Frais de stand (€) <span class="muted help">coût de l'emplacement (métrage…) — imputé au bénéfice de cet événement</span></label><input type="number" step="0.01" min="0" placeholder="0" value="${U.num(s.eventFee) || ''}" onchange="Ventes.setEventFee('${s.id}',this.value)"></div>
          <div class="fg"><label>🍽️ Repas (€) <span class="muted help">repas de midi (toi + ta compagne) — imputé au bénéfice de cet événement</span></label><input type="number" step="0.01" min="0" placeholder="0" value="${U.num(s.mealFee) || ''}" onchange="Ventes.setMealFee('${s.id}',this.value)"></div>
        </div>
        <div class="fg" style="margin-top:2px;"><label>🚗 Déplacement</label>${this.travelWidget(s.travelDet, 's:' + s.id, s.travelCost)}</div>
        <div class="fg" style="margin-top:6px;"><label style="text-transform:none;display:inline-flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" style="width:auto;" ${s.eventFeeCash ? 'checked' : ''} onchange="Ventes.setEventFeeCash('${s.id}',this.checked)"> 💵 Frais payés en espèces <span class="muted help" style="text-transform:none;">stand, repas et déplacement payés en liquide : ils ne sortent pas de la banque (pointage bancaire de la Compta)</span></label></div>
      </div>` : ''}
      ${s.delivery === 'livraison' ? `<div class="card">
        <h2>📦 Expédition</h2>
        <div class="grid c3">
          <div class="fg"><label>Frais d'envoi réels (€) <span class="muted help">ce que tu paies réellement au transporteur (Mondial Relay via Boxtal…), TTC : tu ne récupères pas la TVA, le montant est déduit tel quel de ton bénéfice. Le carton se déduit plus bas dans « Consommables ». Ensemble ils donnent le vrai coût d'expédition de la commande.</span></label>${this._shipField(s, '')}</div>
          <div class="fg"><label>Port payé par le client</label><div><span class="badge ${s.shippingChargedToCustomer ? 'info' : 'warn'}" style="cursor:pointer;" title="Cliquer pour changer" onclick="Ventes.toggleShippingCharged('${s.id}');Ventes.render();">${s.shippingChargedToCustomer ? `✅ Facturé (${U.eur(s.shippingFeeCollected)})` : '❌ Offert'}</span></div></div>
        </div>
      </div>` : ''}

      <div class="card" style="border-left:3px solid var(--caramel);">
        <h2>📦 Consommables utilisés (sacs, étiquettes…)</h2>
        <p class="muted help">${s.historical ? 'Événement <b>historique</b> → coût compté sans toucher au stock actuel.' : 'Déduit du stock consommable'} et compté en <b>coût</b> dans la marge du mois de cet événement.</p>
        ${avail.length ? `<div class="grid c2">
          <div class="fg"><label>Consommable</label>${U.customSelect({ value: this.ticketConsoId, options: [{ v: '', l: '— choisir —' }].concat(avail.map(c => ({ v: c.id, l: Ventes._consoLabel(c) }))), onPick: 'Ventes._setTicketConso', cls: 'conso-pick' })}</div>
          <div class="fg"><label>Quantité utilisée</label><input id="ticket_conso_qty" type="number" step="1" min="1" value="${this.ticketConsoQty || 1}" onchange="Ventes.ticketConsoQty=U.num(this.value)"></div>
        </div>
        <button class="btn-cta btn-sm" onclick="Ventes.addTicketConso()">＋ Ajouter</button>` : '<p class="muted">Aucun consommable en stock. Ajoute-les dans Stock → Consommables.</p>'}
        ${consoItems.length ? `<div class="table-wrap mt"><table><thead><tr><th class="col-name">Consommable</th><th class="num">Qté</th><th class="num">Coût</th><th></th></tr></thead>
          <tbody>${consoItems.map(x => `<tr><td class="col-name"><b>${U.esc(x.it.name)}</b>${this._consoDimsTxt(x.it.pId)}</td><td class="num">${U.qty(x.it.qty)}</td><td class="num">${U.eur(x.it.cost)}</td><td><button class="btn-icon" title="Retirer" onclick="Ventes.removeTicketConso(${x.i})">🗑️</button></td></tr>`).join('')}</tbody>
          <tfoot><tr><th colspan="2">Coût total consommables</th><th class="num">${U.eur(consoCost)}</th><th></th></tr></tfoot></table></div>` : ''}
      </div>

      ${isEv ? this.ticketCashCard(s) : ''}
      ${!(isEv && s.payment === 'cash') ? `<div class="card">
        <h2 class="mb0">🧾 Articles vendus</h2>
        <div class="table-wrap mt"><table><thead><tr><th class="col-name">Produit</th><th>Variante</th><th>SKU</th><th class="num">Qté</th><th class="num">Prix U.</th><th>🎁 Offert</th><th class="num">Total</th>${s.cancelled ? '' : '<th></th>'}</tr></thead>
        <tbody>${soldItems.length ? soldItems.map(({ it, i }) => `<tr><td class="col-name"><b>${U.esc(it.name)}</b></td><td>${it.label ? U.esc(it.label) : '—'}</td><td>${it.sku ? `<span class="tag">${U.esc(it.sku)}</span>` : '—'}</td><td class="num">${s.cancelled || (it.kind !== 'M' && it.kind !== 'A') ? U.qty(it.qty) : `<input type="text" inputmode="numeric" style="width:64px;text-align:center;font-weight:700;" value="${U.qty(this._itemUnits(it))}" title="${U.num(it.pack) >= 2 ? 'Nombre de lots (' + it.pack + ' pièces chacun)' : 'Quantité'} : le stock est re-crédité ou déduit de la différence (0 = retirer)" onfocus="this.select()" onchange="Ventes.setItemQty('${s.id}',${i},this.value)">${U.num(it.pack) >= 2 ? `<div class="muted" style="font-size:.7rem;">lots de ${it.pack}</div>` : ''}`}</td><td class="num"><input type="number" step="0.01" min="0" style="width:90px;text-align:right;" value="${U.num(it.price)}" onchange="Ventes.setItemPrice('${s.id}',${i},this.value)"></td><td style="text-align:center;"><input type="checkbox" ${it.free ? 'checked' : ''} title="Produit offert : sorti du stock mais valeur de vente 0 €" onchange="Ventes.toggleItemFree('${s.id}',${i},this.checked)"></td><td class="num"><b>${U.eur(U.num(it.price) * U.num(it.qty))}</b></td>${s.cancelled ? '' : `<td style="white-space:nowrap;">${it.kind === 'M' || it.kind === 'A' ? `<button class="btn-icon" title="Remplacer par un autre produit" onclick="Ventes.startReplace('${s.id}',${i})">🔄</button>` : ''}<button class="btn-icon" title="Retirer de la vente (le stock est remis)" onclick="Ventes.removeSaleItem('${s.id}',${i})">🗑️</button></td>`}</tr>`).join('') : `<tr><td colspan="${s.cancelled ? 7 : 8}" class="muted">Aucun article vendu sur ce ticket.</td></tr>`}</tbody></table></div>
        ${s.cancelled ? '<p class="muted">Vente annulée : ses articles ne sont plus modifiables (le stock a déjà été re-crédité).</p>' : this.editLinePicker(s)}
      </div>` : ''}
      `);
  },

  retourDayCard(g, imported) {
    const newLines = g.lines.filter(l => !imported.has(l.ref));
    const okLines = newLines.filter(l => l.target);
    const okTotal = okLines.reduce((a, l) => a + l.ttc, 0);
    const dayTotal = newLines.reduce((a, l) => a + l.ttc, 0);
    const nTx = new Set(g.lines.map(l => l.ref)).size;
    const nProd = this._groupOk(okLines).length;
    const allDup = newLines.length === 0;
    return `<div class="card" style="border-left:3px solid var(--caramel);padding:9px 13px;margin-bottom:8px;${allDup ? 'opacity:.55;' : ''}">
      <label style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;text-transform:none;cursor:pointer;margin:0;">
        <span style="display:flex;gap:10px;align-items:center;">
          <input type="checkbox" ${g.include && !allDup ? 'checked' : ''} ${allDup ? 'disabled' : ''} onclick="Ventes.toggleRetourDay('${g.key}')">
          <b>${U.esc(g.label)}</b>
          <span class="muted">${nTx} transaction(s) · ${nProd} produit(s) · ${okLines.reduce((a, l) => a + l.qty, 0)} article(s) reconnu(s)${allDup ? ' · déjà importé' : ''}</span>
        </span>
        <span class="sensitive"><b>${U.eur(okTotal)}</b>${okTotal.toFixed(2) !== dayTotal.toFixed(2) ? ` <span class="muted">/ ${U.eur(dayTotal)} total</span>` : ''}</span>
      </label>
      ${allDup ? '' : `<div class="frow" style="margin-top:7px;gap:8px;align-items:center;">
        <label style="margin:0;text-transform:none;font-size:.85rem;">🎪 Événement</label>
        ${this.eventSelect((this.retourData.eventNames || {})[g.key] || '', `Ventes.setDayEventName('${g.key}',v)`, 'width:240px;')}${this._agendaHint(g.key)}
        <label style="margin:0;text-transform:none;font-size:.85rem;">🏪 Frais de stand (€)</label>
        <input type="number" step="0.01" min="0" placeholder="0" style="width:110px;" value="${U.num((this.retourData.standFees || {})[g.key]) || ''}" onchange="Ventes.setStandFee('${g.key}',this.value)">
        <label style="margin:0;text-transform:none;font-size:.85rem;">🍽️ Repas (€)</label>
        <input type="number" step="0.01" min="0" placeholder="0" style="width:110px;" value="${U.num((this.retourData.mealFees || {})[g.key]) || ''}" onchange="Ventes.setDayMealFee('${g.key}',this.value)">
        <label style="margin:0;text-transform:none;font-size:.85rem;">🚗 Déplacement</label>
        ${this.travelWidget((this.retourData.travelDet || {})[g.key], 'd:' + g.key, (this.retourData.travel || {})[g.key])}
        <label style="margin:0;text-transform:none;font-size:.85rem;display:inline-flex;align-items:center;gap:5px;cursor:pointer;" title="Coche si tu as payé le stand, le repas et le déplacement en liquide : ils ne sortent pas de ta banque"><input type="checkbox" style="width:auto;" ${((this.retourData.feeCash || {})[g.key]) ? 'checked' : ''} onchange="Ventes.setDayFeeCash('${g.key}',this.checked)"> 💵 frais payés en espèces</label>
      </div>`}
    </div>`;
  },

  validateRetour() {
    const d = this.retourData; if (!d) return;
    const imported = this._retourImportedRefs();
    const groups = d.days.filter(g => g.include && g.lines.some(l => !imported.has(l.ref)));
    if (!groups.length && !d.cashLines.length && !this._retourConsoAll(d).length) { U.toast('Rien à valider : coche au moins une journée, ou ajoute une vente espèces / des consommables.', true); return; }
    const buckets = this._retourBuckets(d, imported);
    const seen = new Set(imported);
    const deduct = this.retourDeduct;   // décoché = import HISTORIQUE (stats sans toucher au stock)
    const cashFees = !this._cashOnSumupDay();   // journée avec ticket SumUp : les frais sont sur ce ticket, jamais en double sur le ticket espèces
    let created = 0, deducted = 0;
    const createdSales = [];
    // Ticket espèces séparé (payment 'cash', pas de frais SumUp), daté à la journée choisie.
    // ⚠️ Déduit AVANT les tickets SumUp ci-dessous, exprès : `_isAmbiguousEvent` (dans
    // `_retourSplit`) lit l'état ACTUEL du stock événement — si une variante à plusieurs lots
    // est entièrement vendue une fois espèces + SumUp combinés, déduire le liquide en premier
    // fait disparaître l'ambiguïté côté SumUp sans avoir à sommer les 2 quantités à la main
    // (cf. retour d'Antho : « je me demande sur quel lot je l'ai vendu alors qu'en fait j'ai
    // vendu la totalité des 2 lots en comptant le liquide, la question ne se pose même pas »).
    if (d.cashLines.length) {
      const cashTs = d.cashDate ? new Date(d.cashDate + 'T12:00:00').getTime() : Date.now();
      if (!deduct) {
        const cPct = this._cashPct(d);
        const items = d.cashLines.map(l => ({ kind: l.kind || 'M', pId: l.pId || '', vId: l.vId || '', name: l.name, variant: l.label || '', sku: l.sku || '', qty: l.qty, price: l.price * (1 - cPct / 100) }));
        const total = Math.round(items.reduce((a, i) => a + i.price * i.qty, 0) * 100) / 100;
        const sale = { id: U.uid(), ts: cashTs, ...(cPct > 0 ? { discountPct: cPct, discountAmount: Math.round((d.cashLines.reduce((a, l) => a + l.price * l.qty, 0) - total) * 100) / 100 } : {}), source: 'event', channel: 'direct', payment: 'cash', delivery: 'clickcollect', customerName: '', eventFee: cashFees ? U.num(d.cashStandFee) : 0, ...(cashFees && d.cashFeeCash ? { eventFeeCash: true } : {}), mealFee: cashFees ? U.num(d.cashMealFee) : 0, eventName: d.cashEventName || '', travelCost: cashFees ? U.num(d.cashTravel) : 0, travelDet: cashFees ? (d.travelDet || {}).__cash : undefined, items, total, cancelled: false, undoOps: [], fromImport: true, historical: true };
        Store.state.sales.unshift(sale);
        Store.log('vente', `Import historique (espèces) — ${U.eur(total)} (stock non déduit)`, { type: 'sale', data: { saleId: sale.id } });
        created++; deducted += d.cashLines.reduce((a, l) => a + l.qty, 0);
      } else {
        const sale = { id: U.uid(), ts: cashTs, source: 'event', channel: 'direct', payment: 'cash', delivery: 'clickcollect', customerName: '', eventFee: cashFees ? U.num(d.cashStandFee) : 0, ...(cashFees && d.cashFeeCash ? { eventFeeCash: true } : {}), mealFee: cashFees ? U.num(d.cashMealFee) : 0, eventName: d.cashEventName || '', travelCost: cashFees ? U.num(d.cashTravel) : 0, travelDet: cashFees ? (d.travelDet || {}).__cash : undefined, items: [], total: 0, cancelled: false, undoOps: [], fromImport: true };
        const cPct = this._cashPct(d);
        this._deductSale(sale, d.cashLines.map(l => ({ ...l, lotLabel: '', price: l.price * (1 - cPct / 100) })), 'event');
        if (cPct > 0) { const gross = d.cashLines.reduce((a, l) => a + l.price * l.qty, 0); sale.total = Math.round(sale.total * 100) / 100; sale.discountPct = cPct; sale.discountAmount = Math.round((gross - sale.total) * 100) / 100; }
        this._markImported(sale.items);
        Store.state.sales.unshift(sale);
        Store.log('vente', `Retour événement (espèces) — ${U.eur(sale.total)}`, { type: 'sale', data: { saleId: sale.id } });
        created++; deducted += sale.items.reduce((a, i) => a + U.num(i.qty) - U.num(i.missing), 0); createdSales.push(sale);
      }
    }
    // Tickets SumUp (un par journée retenue), produits identiques regroupés.
    buckets.forEach(b => {
      if (!deduct) {
        // ── Mode HISTORIQUE : on enregistre TOUTES les lignes vendues (même sans SKU),
        //    groupées par produit, avec leur date d'origine, SANS déduire le stock. ──
        const raw = b.lines.filter(l => !seen.has(l.ref));
        if (!raw.length) return;
        const refs = [...new Set(raw.map(l => l.ref))];
        const grouped = this._groupAllForHistory(raw);
        if (!grouped.length) return;
        const items = grouped.map(g => ({ kind: g.kind, pId: g.pId, vId: g.vId, name: g.name, variant: g.label, sku: g.sku, qty: g.qty, price: g.unit }));
        const total = items.reduce((a, i) => a + i.price * i.qty, 0);
        const eventFee = (b.keys || []).reduce((a, k) => a + U.num((d.standFees || {})[k]), 0);
        const mealFee = (b.keys || []).reduce((a, k) => a + U.num((d.mealFees || {})[k]), 0);
        const eventName = (b.keys || []).map(k => (d.eventNames || {})[k]).find(Boolean) || '';
        const travelCost = (b.keys || []).reduce((a, k) => a + U.num((d.travel || {})[k]), 0);
        const sale = { id: U.uid(), ts: b.ts || Date.now(), source: 'event', channel: 'direct', payment: 'sumup', delivery: 'clickcollect', customerName: '', eventFee, mealFee, eventName, travelCost, ...((b.keys || []).some(k => (d.feeCash || {})[k]) ? { eventFeeCash: true } : {}), travelDet: ((b.keys || []).length === 1 && (d.travelDet || {})[b.keys[0]]) || undefined, items, total, cancelled: false, undoOps: [], sumupRefs: refs, fromImport: true, historical: true };
        Store.state.sales.unshift(sale);
        Store.log('vente', `Import historique ${b.label} — ${U.eur(total)} (${items.length} produit(s), stock non déduit)`, { type: 'sale', data: { saleId: sale.id } });
        created++; deducted += items.reduce((a, i) => a + i.qty, 0); refs.forEach(r => seen.add(r));
        return;
      }
      // Tous les articles de la journée vont dans le ticket (CA juste). Seuls les « sûrs » sont déduits
      // maintenant ; les autres restent « à traiter » (todo:'open') dans « 🧩 Articles à traiter ».
      const raw = b.lines.filter(l => !seen.has(l.ref));
      if (!raw.length) return;
      const refs = [...new Set(raw.map(l => l.ref))];
      const { safe, ambiguous } = this._retourSplit(raw.filter(l => l.target));
      const probs = this._groupProblems(raw.filter(l => !l.target));
      const eventFee = (b.keys || []).reduce((a, k) => a + U.num((d.standFees || {})[k]), 0);
      const mealFee = (b.keys || []).reduce((a, k) => a + U.num((d.mealFees || {})[k]), 0);
      const eventName = (b.keys || []).map(k => (d.eventNames || {})[k]).find(Boolean) || '';
      const travelCost = (b.keys || []).reduce((a, k) => a + U.num((d.travel || {})[k]), 0);
      const sale = { id: U.uid(), ts: b.ts || Date.now(), source: 'event', channel: 'direct', payment: 'sumup', delivery: 'clickcollect', customerName: '', eventFee, mealFee, eventName, travelCost, ...((b.keys || []).some(k => (d.feeCash || {})[k]) ? { eventFeeCash: true } : {}), travelDet: ((b.keys || []).length === 1 && (d.travelDet || {})[b.keys[0]]) || undefined, items: [], total: 0, cancelled: false, undoOps: [], sumupRefs: refs, fromImport: true };
      if (safe.length) this._deductSale(sale, safe.map(g => ({ kind: g.kind, pId: g.pId, vId: g.vId, name: g.name, label: g.label, sku: g.sku, lotLabel: '', price: g.unit, qty: g.qty, pack: g.pack, packs: g.packs })), 'event');
      this._markImported(sale.items);
      ambiguous.forEach(g => { sale.items.push({ kind: g.kind, pId: g.pId, vId: g.vId, name: g.name, label: g.label, sku: g.sku, lotLabel: '', qty: g.qty, price: g.unit, deducted: false, todo: 'open', reason: 'multiLot', ...(U.num(g.pack) >= 2 ? { pack: g.pack, packs: g.packs } : {}) }); sale.total += g.unit * g.qty; });
      probs.forEach(g => { sale.items.push({ kind: 'M', pId: '', vId: '', name: g.desc || 'Sans nom', label: '', sku: g.sku || '', sumupSku: g.sku || '', desc: g.desc || 'Sans nom', qty: g.qty, price: g.unit, deducted: false, todo: 'open', reason: g.status }); sale.total += g.unit * g.qty; });
      Store.state.sales.unshift(sale);
      const nDed = sale.items.filter(i => i.deducted).reduce((a, i) => a + U.num(i.qty) - U.num(i.missing), 0);
      Store.log('vente', `Retour événement ${b.label} — ${U.eur(sale.total)} (${sale.items.length} produit(s), ${nDed} article(s) déduits)`, { type: 'sale', data: { saleId: sale.id } });
      created++; deducted += nDed; createdSales.push(sale);
      refs.forEach(r => seen.add(r));
    });
    // Consommables utilisés pendant l'événement (sacs…) : un ticket dédié, coût compté dans les stats.
    let consoCost = 0;
    const consoAll = this._retourConsoAll(d);
    if (consoAll.length) {
      const consoTs = buckets.length ? (Math.max(...buckets.map(b => b.ts || 0)) || Date.now())
        : (d.cashDate ? new Date(d.cashDate + 'T12:00:00').getTime() : Date.now());
      if (!deduct) {
        const items = consoAll.map(l => ({ kind: 'C', pId: l.consumableId, vId: '', name: l.name, variant: '', sku: '', qty: l.qty, price: 0, cost: U.num(l.costUnit) * U.num(l.qty) }));
        consoCost = items.reduce((a, i) => a + i.cost, 0);
        const sale = { id: U.uid(), ts: consoTs, source: 'event', channel: 'direct', payment: 'sumup', delivery: 'clickcollect', customerName: '', items, total: 0, cancelled: false, undoOps: [], fromImport: true, historical: true };
        Store.state.sales.unshift(sale);
        Store.log('vente', `Import historique — consommables événement (${items.length}, coût ${U.eur(consoCost)}, stock non déduit)`, { type: 'sale', data: { saleId: sale.id } });
        created++;
      } else {
        const sale = { id: U.uid(), ts: consoTs, source: 'event', channel: 'direct', payment: 'sumup', delivery: 'clickcollect', customerName: '', items: [], total: 0, cancelled: false, undoOps: [], fromImport: true };
        this._deductSale(sale, consoAll.map(l => ({ kind: 'C', pId: l.consumableId, vId: '', name: l.name, label: '', sku: '', lotLabel: '', price: 0, qty: l.qty })), 'event');
        this._markImported(sale.items); createdSales.push(sale);
        consoCost = (sale.items || []).reduce((a, i) => a + U.num(i.cost), 0);
        Store.state.sales.unshift(sale);
        Store.log('vente', `Retour événement — consommables utilisés (${sale.items.length}, coût ${U.eur(consoCost)})`, { type: 'sale', data: { saleId: sale.id } });
        created++;
      }
    }
    if (!created) { U.toast('Rien à valider (déjà importé ?).', true); return; }
    { const _cc = Store.state.settings.cardConsoId && Store.state.consumables.find(x => x.id === Store.state.settings.cardConsoId); if (_cc && U.num(d.cardsGiven) > 0 && U.num(_cc.qty) <= 0) setTimeout(() => U.toast('🪪 Plus de cartes de visite en stock : pense à en recommander.', true), 900); }
    const _recapSales = createdSales.slice();
    if (created) { if (deduct) Store.save('sales', 'stockM', 'catalogA', 'consumables'); else Store.save('sales'); }
    // Stock du site : les produits vendus pendant l'événement partent aussi vers WooCommerce (pas en import historique)
    if (deduct && typeof Woo !== 'undefined') { const its = createdSales.flatMap(s => s.items || []); if (its.length) Woo.trackSale(its); }
    // Le générateur de paniers apprend du fichier en arrière-plan : les articles d'un même paiement = un panier de client (Antho 2026-11-19)
    try { if (typeof Paniers !== 'undefined' && Paniers.learnFromSumup) Paniers.learnFromSumup(groups.flatMap(g => g.lines)); } catch (e) { console.error(e); }
    this.retourData = null;
    this.retourDeduct = true;   // retour au défaut sûr (déduction) après chaque import
    this.retourConsoId = ''; this.retourConsoQty = 1;
    const pending = createdSales.reduce((a, s) => a + s.items.filter(i => i.todo === 'open').length, 0);
    const consoTxt = consoCost > 0 ? ` · consommables ${U.eur(consoCost)}` : '';
    if (!deduct) {
      this.retourOpen = false; history.replaceState(null, '', '#/ventes'); this.render();
      U.toast(`📚 ${created} ticket(s) historique(s) créé(s) · ${deducted} article(s) ajoutés aux stats (stock NON touché)${consoTxt}.`);
      return;
    }
    if (deduct) this._deductRecap(_recapSales);
    if (pending) {
      // 2e partie : on enchaîne directement sur les articles restant à traiter.
      this._todoBanner = { deducted, pending };
      this.retourOpen = false; this.todoOpen = true; this.todoFilter = 'all';
      history.replaceState(null, '', '#/ventes/traiter'); this.render(); window.scrollTo(0, 0);
    } else {
      this.retourOpen = false; history.replaceState(null, '', '#/ventes'); this.render();
    }
    U.toast(`${created} ticket(s) créé(s) · ${deducted} article(s) déduits du stock événement${consoTxt}${pending ? ` · ${pending} à traiter` : ''}.`);
  },
  /* Récapitulatif vérifiable de ce qui a VRAIMENT été retiré du stock (espèces + SumUp + consommables) :
     produit / variante, retiré, stock événement avant → après. Calculé depuis les opérations d'annulation
     des tickets créés (donc exactement ce qui a été touché), affiché après chaque retour validé. */
  _deductRecap(sales) {
    const rows = {};
    sales.forEach(sl => (sl.undoOps || []).forEach(op => {
      let key, name, label, after;
      if (op.kind === 'M') {
        const p = Store.state.stockM.find(x => x.id === op.pId), v = p && p.variants.find(x => x.id === op.vId); if (!v) return;
        key = 'M|' + op.pId + '|' + op.vId + (op.field === 'qtyGeneral' ? '|g' : ''); name = p.name; label = Pricing.labelVariant(v) + (op.field === 'qtyGeneral' ? ' · stock général' : '');
        after = v.lots.reduce((a, l) => a + U.num(l[op.field]), 0);
      } else if (op.kind === 'A') {
        const a = Store.state.catalogA.find(x => x.id === op.pId); if (!a) return;
        key = 'A|' + op.pId; name = a.name; label = ''; after = U.num(a[op.field]);
      } else if (op.kind === 'C') {
        const c = Store.state.consumables.find(x => x.id === op.pId); if (!c) return;
        key = 'C|' + op.pId; name = c.name; label = 'consommable'; after = U.num(c.qty);
      } else return;
      const r = rows[key] || (rows[key] = { pk: key.split('|').slice(0, 2).join('|'), name, label, taken: 0, after, field: op.field });
      r.taken += U.num(op.qty);
    }));
    const missing = [];
    sales.forEach(sl => (sl.items || []).forEach(i => { if (U.num(i.missing) > 0) missing.push(i); }));
    const list = Object.values(rows).sort((x, y) => U.sortFr(x.name + x.label, y.name + y.label));
    if (!list.length && !missing.length) return;
    U.modal({
      title: '🧾 Récapitulatif des déductions', hideOk: true, wide: true,
      body: `<p class="muted" style="margin-top:0;">Voici ce qui a réellement été retiré du stock <b>événement</b> (espèces, SumUp, consommables) — et du stock <b>général</b> quand l'événement ne suffisait pas (ligne « stock général »). Vérifie que ça correspond à ce que tu attendais.</p>
        ${(() => {
          if (!list.length) return '<p class="muted">Rien n’a été retiré du stock.</p>';
          const gs = this._grpRows(list, r => r.pk);
          return `<div class="table-wrap perem-desk"><table><thead><tr><th class="col-name">Produit</th><th>Variante</th><th class="num">Retiré</th><th class="num">Avant</th><th class="num">Après</th></tr></thead>`
            + gs.map((g, gi) => `<tbody class="perem-prod${gi % 2 ? ' alt' : ''}">` + g.rows.map((r, i) => `<tr>${i === 0 ? `<td class="col-name perem-name" rowspan="${g.rows.length}"><b>${U.esc(r.name)}</b></td>` : ''}<td>${U.esc(r.label)}</td><td class="num"><b>−${U.qty(r.taken)}</b></td><td class="num">${U.qty(r.after + r.taken)}</td><td class="num">${U.qty(r.after)}</td></tr>`).join('') + '</tbody>').join('')
            + `</table></div><div class="perem-mob no-print">` + gs.map(g => `<div class="pm-card"><div class="pm-head"><b>${U.esc(g.rows[0].name)}</b></div>${g.rows.map(r => `<div class="pm-row nochk"><div class="pm-main">${r.label ? `<div><b>${U.esc(r.label)}</b></div>` : ''}<div class="pm-sub">retiré <b>−${U.qty(r.taken)}</b> · stock ${U.qty(r.after + r.taken)} → ${U.qty(r.after)}</div></div></div>`).join('')}</div>`).join('') + '</div>';
        })()}
        ${missing.length ? `<p style="margin:10px 0 4px;"><b class="warn-txt">⚠️ Stock insuffisant (non déduit, mis à 0) :</b></p><ul style="margin:0;padding-left:20px;">${missing.map(i => `<li>${U.esc(i.name)} ${U.esc(i.label || '')} — vendu ${U.qty(i.qty)}, <b>${U.qty(i.missing)}</b> manquant(s)</li>`).join('')}</ul>` : ''}`
    });
  },
  /* Lignes déduites à l'import : marquées déduites ; s'il manquait du stock, elles restent à vérifier. */
  _markImported(items) {
    (items || []).forEach(i => { i.deducted = true; if (U.num(i.missing) > 0) { i.todo = 'open'; i.reason = 'short'; } });
  },

  /* ══════════ 🧩 ARTICLES À TRAITER (2e partie du retour d'événement) ══════════
     Tout ce qui n'a pas été déduit automatiquement : article sans produit reconnu (à associer,
     avec des propositions par ressemblance de nom — c'est Antho qui choisit), produit à plusieurs
     lots (il choisit la quantité par lot), stock manquant (à vérifier). Rien n'est déduit sans clic. */
  todoCount() { let n = 0; Store.state.sales.forEach(s => { if (!s.cancelled) (s.items || []).forEach(i => { if (i.todo === 'open') n++; }); }); return n; },
  openTodo() { this.todoFilter = 'all'; location.hash = '/ventes/traiter'; },
  closeTodo() { this._todoBanner = null; location.hash = '/ventes'; },
  setTodoFilter(f) { this.todoFilter = f; this.render(); },
  setTodoShowDone(b) { this.todoShowDone = b; this.render(); },
  _ttState(k) { return this._tt[k] || (this._tt[k] = { q: '', lots: null, remember: true, src: 'event' }); },
  _ttFind(k) { const [sid, idx] = k.split(':'); const s = Store.state.sales.find(x => x.id === sid); const i = s && s.items[+idx]; return i ? { s, i } : null; },
  /* Catégorie d'un article à traiter : link (produit à associer), short (stock manquant),
     multi (plusieurs lots en stock événement et vente partielle → répartition à choisir, JAMAIS en groupe),
     ready (sans ambiguïté, prêt à déduire). Calculé sur le stock actuel. */
  /* « LOT 5 », « LOT2 », « lot de 3 » dans un libellé → 5 / 2 / 3 ; sinon 1. */
  _packFromDesc(desc) { const m = String(desc || '').match(/\blot\s*(?:de\s*)?(\d+)/i); const n = m ? +m[1] : 1; return n >= 2 ? n : 1; },
  _todoCat(i) {
    if (!i.pId) return 'link';
    if (i.reason === 'short') return 'short';
    if (i.kind === 'M') {
      const p = Store.state.stockM.find(x => x.id === i.pId); const v = p && Stock.stockVar(p, i.vId);
      if (v) { const lots = v.lots.filter(l => U.num(l.qtyEvent) > 0); const tot = lots.reduce((a, l) => a + U.num(l.qtyEvent), 0); if (lots.length > 1 && i.qty < tot) return 'multi'; if (tot < i.qty) return 'gen'; }
    }
    return 'ready';
  },
  _tok(s) {
    const STOP = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'd', 'l', 'avec', 'et', 'a', 'au', 'aux', 'en', 'un', 'une', 'pcs', 'pc', 'piece', 'pieces']);
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/(\d)[\s,.]*(kg|g|cm|mm)\b/g, '$1$2').replace(/\blot\s*(\d+)/g, 'lot$1')
      .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(t => t && !STOP.has(t))
      .map(t => t.length > 3 && !/\d/.test(t) ? t.replace(/(s|x)$/, '') : t);
  },
  /* Produits dont le nom (+ variante) ressemble au libellé SumUp — simple PROPOSITION, jamais appliquée seule. */
  _suggest(desc, n, units) {
    const dt = [...new Set(this._tok(desc))]; if (!dt.length) return [];
    const near = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)));
    return units.map(u => {
      const ct = u._tok || (u._tok = [...new Set(this._tok(u.name + ' ' + u.label))]);
      if (!ct.length) return null;
      const hit = dt.filter(t => ct.some(c => near(t, c))).length;
      return { u, sc: 2 * hit / (dt.length + ct.length) };
    }).filter(x => x && x.sc >= 0.4).sort((a, b) => b.sc - a.sc || b.u.availE - a.u.availE).slice(0, n).map(x => x.u);
  },
  _fefo(lots, field, qty) {
    const out = {}; let rest = qty;
    lots.forEach(l => { if (rest <= 0) return; const t = Math.min(U.num(l[field]), rest); if (t > 0) { out[l.id] = t; rest -= t; } });
    return out;
  },

  /* Boutons d'actions groupées (toute la page si saleId vide, sinon un ticket). Pleine largeur
     (label à gauche, boutons à droite) pour la carte de filtres en haut de page ; version compacte
     inchangée quand elle est nichée dans l'en-tête resserré d'un ticket (todo-ticket-top). */
  _todoBulkBar(saleId) {
    const n = this._todoKeys(saleId).length, r = this._todoReady(saleId).length;
    const a = saleId ? `'${saleId}'` : "''";
    /* Infobulles explicites (Antho 2026-11-18, « pas très clair ») : ce que fait chaque bouton, sur le stock et sur les chiffres. Le bouton « déduire » n'est plus désactivé (une infobulle n'apparaît pas sur un bouton grisé) : sans article prêt il est seulement atténué et un clic explique pourquoi. */
    const tipDeduct = r ? `Retire du stock événement les ${r} article(s) prêts (produit associé, lot choisi). Les autres ne sont pas touchés. Annulable depuis le Journal.` : 'Aucun article prêt pour le moment : il faut d\'abord associer le produit et choisir le lot (Total choisi = vendu). Rien à retirer du stock tant que ce n\'est pas fait.';
    const btns = `<button class="btn-ok btn-sm" ${r ? '' : 'style="opacity:.55;"'} title="${U.esc(tipDeduct)}" onclick="Ventes.ttBulkDeduct(${a})">✅ Tout déduire (${r} prêt${r > 1 ? 's' : ''})</button>
      <button class="btn-ghost btn-sm" title="Tu as déjà retiré ces pièces du stock toi-même : le stock n'est PAS touché, la vente reste comptée (CA, marge) et les articles quittent la liste. Annulable depuis le Journal." onclick="Ventes.ttBulkMark('done',${a})">✔ Tout déjà fait à la main</button>
      <button class="btn-ghost btn-sm" title="Seul l'argent encaissé compte (chiffre d'affaires) : le stock n'est PAS touché et les articles quittent la liste. Pour un produit que tu ne suis pas en stock. Annulable depuis le Journal." onclick="Ventes.ttBulkMark('caOnly',${a})">💶 Tout en CA seulement</button>`;
    if (saleId) return `<div class="todo-bulk small"><span class="muted">Ce ticket (${n}) :</span>${btns}</div>`;
    return `<div class="tt-bar tt-bulk-bar"><span class="tt-bar-left">Articles affichés : <b>${n}</b></span><span class="tt-bar-right">${btns}</span></div>`;
  },
  renderTodo() {
    const units = this.units();
    const counts = { all: 0, link: 0, ready: 0, multi: 0, gen: 0, short: 0 };
    let doneN = 0;
    const groups = [];
    Store.state.sales.forEach(s => {
      if (s.cancelled) return;
      const rows = [];
      (s.items || []).forEach((i, idx) => {
        if (!i.todo) return;
        const open = i.todo === 'open';
        if (open) { counts.all++; counts[this._todoCat(i)]++; } else doneN++;
        if (!open && !this.todoShowDone) return;
        if (this.todoFilter !== 'all' && (!open || this._todoCat(i) !== this.todoFilter)) return;
        rows.push(this.todoItem(s, idx, i, units));
      });
      if (rows.length) groups.push({ s, rows });
    });
    groups.sort((a, b) => b.s.ts - a.s.ts);
    const fb = (f, label) => `<button class="${this.todoFilter === f ? 'btn-cta' : 'btn-ghost'} btn-sm" onclick="Ventes.setTodoFilter('${f}')">${label} (${counts[f]})</button>`;
    const bn = this._todoBanner;
    const map = Store.state.settings.sumupMap || {};
    const mapRows = Object.entries(map).map(([k, m]) => { const t = this._targetFor(m.kind, m.pId, m.vId); return `<tr><td class="col-name" style="text-align:left;">${U.esc(k)}</td><td>${t ? `<b>${U.esc(t.name)}</b> <span class="muted">${U.esc(t.label || '')}</span>${U.num(m.n) >= 2 ? ` <span class="badge info">× ${m.n} pièces</span>` : ''} ${this.openLink(t.kind, t.pId)}` : '<span class="badge bad">produit supprimé</span>'}</td><td><button class="btn-ghost btn-sm" title="Oublier cette association" onclick="Ventes.ttForget(${U.esc(JSON.stringify(k))})">🗑</button></td></tr>`; }).join('');
    App.mount(`
      <div class="view-title" style="justify-content:space-between;align-items:flex-start;gap:12px;"><div><h1>🧩 Articles à traiter</h1><span class="sub">retours d'événement · ce qui n'a pas été déduit automatiquement</span></div>
        <button class="btn-ghost" style="white-space:nowrap;" onclick="Ventes.closeTodo()">← Retour aux ventes</button></div>
      ${bn ? `<div class="card todo-banner">✅ Import validé : <b>${U.qty(bn.deducted)}</b> article(s) déduits du stock événement. Il reste <b>${bn.pending}</b> ligne(s) à traiter ci-dessous — rien n'est déduit tant que tu ne cliques pas « Déduire ».</div>` : ''}
      <div class="card">
        <span class="sh-lbl">Filtrer par statut</span>
        <div class="sumup-filters tt-filters" style="margin-top:6px;">${fb('all', 'Tout')}${fb('link', '🏷️ Produit à associer')}${fb('ready', '✅ Prêts à déduire')}${fb('multi', '🔀 Plusieurs lots (à répartir)')}${fb('gen', '🏬 Stock événement insuffisant')}${fb('short', '📉 Stock manquant')}</div>
        ${counts[this.todoFilter] ? `<div class="tt-divider"></div><span class="sh-lbl">Actions groupées</span><div style="margin-top:6px;">${this._todoBulkBar('')}</div>` : ''}
        <div class="tt-divider"></div>
        <label style="display:flex;gap:8px;align-items:center;text-transform:none;cursor:pointer;margin:0;"><input type="checkbox" ${this.todoShowDone ? 'checked' : ''} onchange="Ventes.setTodoShowDone(this.checked)"> Afficher aussi les articles déjà traités (${doneN})</label>
        <p class="muted help">Associer : clique une proposition 💡 (nom ressemblant) ou cherche le produit. « Retenir » applique l'association aux autres lignes identiques et aux prochains imports. Lots : indique combien sont partis de chaque lot, ou « Proposer » (DLUO la plus courte d'abord), puis « Déduire ». ↗ ouvre la fiche dans un nouvel onglet. Chaque déduction est annulable (↺ dans le message ou le Journal).</p>
      </div>
      ${groups.map(g => `<div class="card todo-ticket"><div class="todo-ticket-top"><h3 class="todo-ticket-h">📅 ${U.frDateTime(g.s.ts)} ${g.s.eventName ? `<span class="sh-event">🎪 ${U.esc(g.s.eventName)}</span>` : ''} <span class="muted">· ${g.s.payment === 'cash' ? 'espèces' : 'SumUp'}</span></h3>${this._todoKeys(g.s.id).length ? this._todoBulkBar(g.s.id) : ''}</div>${g.rows.join('<div class="tt-sep"></div>')}</div>`).join('')
        || `<div class="card empty"><span class="big">🎉</span>${counts.all ? 'Rien pour ce filtre.' : 'Plus rien à traiter.'}</div>`}
      <details class="fold card params-fold" ${this._memOpen ? 'open' : ''} ontoggle="Ventes._memOpen=this.open"><summary><h2>🧠 Associations retenues (${Object.keys(map).length})</h2></summary><div class="fold-body">
        <p class="muted help">Libellés SumUp que tu as associés toi-même à un produit : aux prochains imports, ils sont reliés directement (badge 🧠 dans la revue). Supprime une association si elle est fausse.</p>
        ${mapRows ? `<div class="table-wrap"><table><thead><tr><th class="col-name" style="text-align:left;">Libellé SumUp</th><th>Produit</th><th></th></tr></thead><tbody>${mapRows}</tbody></table></div>` : '<p class="muted">Aucune association retenue pour l\'instant.</p>'}
      </div></details>`);
  },

  todoItem(s, idx, i, units) {
    const k = s.id + ':' + idx, sid = (s.id + '_' + idx).replace(/[^\w-]/g, '_');
    const st = this._ttState(k);
    const reasons = { multiLot: ['🔀 Plusieurs lots', 'warn'], short: ['📉 Stock manquant', 'bad'], dupSku: ['⚠️ SKU en double', 'bad'], unknownSku: ['❓ SKU inconnu', 'warn'], noSku: ['🏷️ Sans SKU', 'warn'] };
    const [rTxt, rCls] = reasons[i.reason] || ['À traiter', 'warn'];
    // Bandeau titre en 3 colonnes (grid) : badges à gauche, NOM DU PRODUIT bien centré au milieu —
    // info la plus importante, on veut l'œil dessus en premier —, qté/prix à droite. Même fond
    // teinté caramel que le bandeau .sale-head de l'historique des sorties.
    const top = `<div class="tt-top">
      <span class="tt-top-badges"><span class="badge ${rCls}">${rTxt}</span>${i.reason !== 'multiLot' && i.todo === 'open' && this._todoCat(i) === 'multi' ? ' <span class="badge bad">🔀 Plusieurs lots</span>' : ''}${i.sumupSku ? ` <span class="tag" title="SKU dans SumUp">${U.esc(i.sumupSku)}</span>` : ''}</span>
      <span class="tt-name">${U.esc(i.desc || i.name)}${!i.desc && i.label ? ` <span class="pp-v">${U.esc(i.label)}</span>` : ''}</span>
      <span class="tt-qty">× <b>${U.qty(i.qty)}</b>${U.num(i.pack) >= 2 ? ` <span class="muted">(${U.qty(i.packs)} lot${i.packs > 1 ? 's' : ''} de ${i.pack})</span>` : ''} · <span class="sensitive">${U.eur(i.price * i.qty)}</span></span></div>`;
    const linked = t => `<div class="tt-linked-line"><span>${i.desc ? 'Associé à' : 'Produit'} :</span> <b>${U.esc(t.name)}</b>${t.label ? ` <span class="pp-v">${U.esc(t.label)}</span>` : ''}${t.sku ? ` <span class="tag">${U.esc(t.sku)}</span>` : ''} ${this.openLink(t.kind, t.pId)}${i.desc && !i.deducted && i.todo === 'open' ? ` <button class="tt-minor" onclick="Ventes.ttUnlink('${k}')">✕ Changer</button>` : ''}</div>`;
    // Actions rares/secondaires (Changer, Proposer, Déjà fait à la main, CA seulement…) : style
    // « lien discret » (.tt-minor, sans contour) pour ne jamais rivaliser avec la vraie action.
    const markBtn = `<button class="tt-minor" title="Tu as déjà corrigé le stock toi-même" onclick="Ventes.ttMark('${k}','done')">✔ Déjà fait à la main</button>`;
    let body;
    if (i.todo !== 'open') {
      const t = i.pId ? this._targetFor(i.kind, i.pId, i.vId) : null;
      const txt = i.deducted ? `✅ Déduit${i.lotLabel ? ' — ' + U.esc(i.lotLabel) : ''}${U.num(i.missing) ? ` · ${U.qty(i.missing)} non déduit(s)` : ''}` : i.todo === 'caOnly' ? '💶 Compté dans le CA seulement (stock non touché)' : '✔ Marqué fait à la main';
      body = `<div class="tt-body tt-done"><span>${txt}</span>${t ? ' · ' + linked(t) : ''} ${!i.deducted || i.reason === 'short' ? `<button class="tt-minor" onclick="Ventes.ttMark('${k}','open')">↩ Rouvrir</button>` : ''}</div>`;
    } else if (i.reason === 'short') {
      const t = this._targetFor(i.kind, i.pId, i.vId);
      body = `<div class="tt-body">${t ? linked(t) : ''}<p style="margin:6px 0;">Déduit : <b>${U.qty(i.qty - U.num(i.missing))}</b> · <b class="warn-txt">${U.qty(i.missing)} non déduit(s)</b> : ${i.kind === 'C' ? 'le stock était insuffisant' : 'ni le stock événement ni le stock général n\'en avaient assez (le général est pris en repli)'} (sans doute un stock pas encore saisi). Vérifie la fiche avec ↗.</p>
        <div class="tt-divider"></div>
        <div class="tt-bar"><span class="tt-bar-left"></span><span class="tt-bar-right">${(() => { if (i.kind !== 'M') return ''; const pp = Store.state.stockM.find(x => x.id === i.pId); const vv = pp && Stock.stockVar(pp, i.vId); const g = vv ? vv.lots.reduce((a, l) => a + U.num(l.qtyGeneral), 0) : 0; return g > 0 ? `<button class="btn-ghost btn-sm" title="Stock général : ${U.qty(g)}" onclick="Ventes.ttGeneral('${k}')">🏬 Prendre le manquant dans le stock général (${U.qty(g)} dispo)</button>` : ''; })()}<button class="tt-minor" title="Ne déduit rien de plus : tu confirmes avoir vu le manque (erreur de stock). La vente reste comptée en entier (CA, marge, stats) et l'article quitte la liste." onclick="Ventes.ttMark('${k}','done')">✔ Vu, c'est vérifié</button></span></div></div>`;
    } else if (!i.pId) {
      const sug = this._suggest(i.desc || i.name, 4, units);
      const q = st.q;
      const res = q ? U.rank(units, q, u => u.name + ' ' + u.label + ' ' + u.sku).slice(0, 20) : [];
      const uTxt = u => u.kind === 'A' ? 'accessoire' : 'évén. ' + U.qty(u.availE);
      body = `<div class="tt-body">
        <div class="tt-sug"><span class="muted">💡 Ça ressemble à :</span> ${sug.length ? sug.map(u => `<button class="btn-ghost btn-sm tt-chip" title="Associer à ce produit" onclick="Ventes.ttLink('${k}','${u.key}')"><b>${U.esc(u.name)}</b>${u.label ? ` <span class="pp-v">${U.esc(u.label)}</span>` : ''} <span class="muted">${uTxt(u)}</span></button>`).join('') : '<span class="muted">aucune ressemblance — cherche ci-dessous</span>'}</div>
        <input id="tt_q_${sid}" class="mt" placeholder="🔍 Chercher le bon produit (nom, variante ou SKU)…" value="${U.esc(q)}" oninput="Ventes.ttSearch('${k}',this.value);U.refocus('tt_q_${sid}')">
        ${res.length ? `<div class="ac-list" style="position:static;margin-top:4px;">${res.map(u => `<div class="ac-item pp-row" onmousedown="event.preventDefault();Ventes.ttLink('${k}','${u.key}')"><span class="pp-a">${U.esc(u.name)}${u.label ? ` <span class="pp-v">${U.esc(u.label)}</span>` : ''}</span><span class="pp-b">${uTxt(u)}</span><span class="pp-c">${U.esc(u.sku || '')}</span></div>`).join('')}</div>` : q ? '<p class="muted">Aucun produit trouvé.</p>' : ''}
        <div class="tt-divider"></div>
        <div class="tt-bar">
          <span class="tt-bar-left"><label class="tt-pack" title="Si ce libellé SumUp est un lot (ex. « Sabot de veau LOT 5 »), chaque vente compte pour N pièces de la variante choisie">Vendu par lot de <input type="number" min="1" step="1" value="${st.pack == null ? this._packFromDesc(i.desc || i.name) : st.pack}" onchange="Ventes._ttState('${k}').pack=Math.max(1,Math.round(U.num(this.value)))"> pièce(s)</label>
            <label class="tt-remember"><input type="checkbox" ${st.remember ? 'checked' : ''} onchange="Ventes._ttState('${k}').remember=this.checked"> Retenir (lignes identiques + prochains imports)</label></span>
          <span class="tt-bar-right"><button class="tt-minor" title="Garder la vente dans le chiffre d'affaires sans toucher au stock (ex : montant personnalisé)" onclick="Ventes.ttMark('${k}','caOnly')">💶 CA seulement</button>${markBtn}</span>
        </div>
      </div>`;
    } else {
      const t = this._targetFor(i.kind, i.pId, i.vId);
      if (!t) body = `<div class="tt-body"><p class="warn-txt">Produit introuvable (supprimé ?).</p><div class="tt-bar"><span class="tt-bar-left"></span><span class="tt-bar-right">${i.desc ? `<button class="tt-minor" onclick="Ventes.ttUnlink('${k}')">✕ Changer</button>` : ''}${markBtn}</span></div></div>`;
      else if (i.kind === 'A') {
        const a = Store.state.catalogA.find(x => x.id === i.pId);
        const av = U.num(a.stockEvent);
        body = `<div class="tt-body">${linked(t)}<div class="tt-divider"></div><div class="tt-bar"><span class="tt-bar-left">Stock fini événement : <b>${U.qty(av)}</b></span>
          <span class="tt-bar-right">${markBtn}${av > 0 ? `<button class="btn-ok btn-sm" onclick="Ventes.ttDeduct('${k}')">✅ Déduire ${U.qty(Math.min(av, i.qty))}</button>` : '<span class="muted">rien à déduire (fait à la commande)</span>'}</span></div></div>`;
      } else {
        const p = Store.state.stockM.find(x => x.id === i.pId); const v = Stock.stockVar(p, i.vId);
        const field = 'qtyEvent'; // retour d'événement : toujours le stock événement
        const lots = v.lots.filter(l => U.num(l[field]) > 0).sort((a, b) => (a.dluo || '9999').localeCompare(b.dluo || '9999'));
        if (st.lots === null) {
          const tot = lots.reduce((a, l) => a + U.num(l[field]), 0);
          st.lots = lots.length <= 1 || i.qty >= tot ? this._fefo(lots, field, i.qty) : {};
        }
        const sum = Object.values(st.lots).reduce((a, q) => a + U.num(q), 0);
        const today = U.today();
        body = `<div class="tt-body">${linked(t)}
          ${this._todoCat(i) === 'multi' ? `<p class="tt-multi">🔀 <b>Plusieurs lots en stock événement</b> : indique combien sont partis de chaque lot (ou « Proposer »), puis « Déduire ». Cet article n'est jamais déduit par « Tout déduire ». <button class="tt-minor" style="padding:0;" onclick="Ventes.editEventTicket('${s.id}')">💵 Une partie a été vendue en liquide ? Ajoute-la sur ce ticket</button> — si ça vide bien le stock, cette ligne passera « prête à déduire ».</p>` : ''}
          ${lots.length ? `<div class="table-wrap"><table class="tt-lots"><thead><tr><th>N° de lot</th><th>DLUO</th><th class="num">En stock</th><th class="num">Partis de ce lot</th></tr></thead><tbody>${lots.map(l => `<tr><td>${U.esc(l.lotNumber || 'sans n°')}</td><td>${l.dluo ? U.frDate(l.dluo) : '—'}${l.dluo && l.dluo < today ? ' <span class="badge bad">périmé</span>' : ''}</td><td class="num">${U.qty(l[field])}</td><td class="num"><input type="number" min="0" step="1" value="${st.lots[l.id] || ''}" placeholder="0" style="width:80px;text-align:center;" onchange="Ventes.ttSetLot('${k}','${l.id}',this.value)"></td></tr>`).join('')}</tbody></table></div>`
            : `<p class="muted">Aucun lot avec du stock événement pour cette variante.</p>`}
          ${(() => { const evTot = v.lots.reduce((a, l) => a + U.num(l.qtyEvent), 0), genTot = v.lots.reduce((a, l) => a + U.num(l.qtyGeneral), 0);
            return evTot < i.qty ? `<p class="tt-gen">🏬 Stock événement ${evTot ? `insuffisant (${U.qty(evTot)} pour ${U.qty(i.qty)} vendus)` : 'à 0'} · stock général : <b>${U.qty(genTot)}</b>
              <button class="btn-ghost btn-sm" onclick="Ventes.ttGeneral('${k}')">🏬 ${evTot ? 'Compléter depuis le stock général' : 'Déduire du stock général'}</button></p>` : ''; })()}
          <div class="tt-divider"></div>
          <div class="tt-bar">
            <span class="tt-bar-left">Total choisi : <b id="tt_sum_${sid}">${U.qty(sum)}</b> / ${U.qty(i.qty)} vendu(s)${lots.length ? ` · <button class="tt-minor" style="padding:0;" onclick="Ventes.ttFefo('${k}')">Proposer (DLUO la plus courte d'abord)</button>` : ''}</span>
            <span class="tt-bar-right">${markBtn}${lots.length ? `<button class="btn-ok btn-sm" onclick="Ventes.ttDeduct('${k}')">✅ Déduire</button>` : ''}</span>
          </div>
        </div>`;
      }
    }
    return `<div class="tt-item${i.todo !== 'open' ? ' is-done' : ''}">${top}${body}</div>`;
  },

  ttSearch(k, val) { this._ttState(k).q = val; this.render(); },
  ttSetLot(k, lotId, val) {
    const st = this._ttState(k); st.lots = st.lots || {};
    st.lots[lotId] = Math.max(0, Math.round(U.num(val)));
    const sum = Object.values(st.lots).reduce((a, q) => a + U.num(q), 0);
    const [sid, idx] = k.split(':');
    const el = document.getElementById('tt_sum_' + (sid + '_' + idx).replace(/[^\w-]/g, '_'));
    if (el) el.textContent = U.qty(sum);
  },
  ttFefo(k) {
    const f = this._ttFind(k); if (!f) return; const { i } = f;
    const st = this._ttState(k);
    const p = Store.state.stockM.find(x => x.id === i.pId); const v = p && Stock.stockVar(p, i.vId); if (!v) return;
    const field = 'qtyEvent'; // retour d'événement : toujours le stock événement
    const lots = v.lots.filter(l => U.num(l[field]) > 0).sort((a, b) => (a.dluo || '9999').localeCompare(b.dluo || '9999'));
    st.lots = this._fefo(lots, field, i.qty);
    this.render();
  },
  ttLink(k, key) {
    const f = this._ttFind(k); if (!f) return; const { i } = f;
    const u = this.units().find(x => x.key === key); if (!u) return;
    const st = this._ttState(k);
    const desc = i.desc || i.name;
    const norm = this._normDesc(desc);
    // Lignes à relier : celle-ci, et si « Retenir » est coché, toutes les lignes ouvertes au même libellé.
    const targets = [];
    Store.state.sales.forEach((s, si) => { if (s.cancelled) return; (s.items || []).forEach((it, ix) => {
      const same = it === i || (st.remember && it.todo === 'open' && !it.pId && this._normDesc(it.desc || it.name) === norm);
      if (same) targets.push({ s, it, k: s.id + ':' + ix });
    }); });
    const snaps = [...new Set(targets.map(t => t.s))].map(s => Store.snapshot('sales', s));
    const pack = U.num(u.vLots) >= 2 ? U.num(u.vLots) : (st.pack == null ? this._packFromDesc(desc) : st.pack);
    targets.forEach(({ it, k: kk }) => {
      if (!it.desc) it.desc = it.name;
      Object.assign(it, { kind: u.kind, pId: u.pId, vId: u.vId || '', name: u.name, label: u.label, sku: u.sku || it.sumupSku || '' });
      // Lot : la ligne SumUp (N lots) devient N × pack pièces de la variante (prix ramené à la pièce).
      if (pack >= 2 && u.kind === 'M' && !it.pack) { it.packs = it.qty; it.pack = pack; it.qty = it.qty * pack; it.price = U.num(it.price) / pack; }
      delete it.cost;
      const s2 = this._ttState(kk); s2.q = ''; s2.lots = null;
    });
    const saves = ['sales'];
    if (st.remember) { const S = Store.state.settings; S.sumupMap = S.sumupMap || {}; S.sumupMap[norm] = { kind: u.kind, pId: u.pId, vId: u.vId || '', ...(pack >= 2 && u.kind === 'M' ? { n: pack } : {}) }; saves.push('settings'); }
    const entry = Store.log('vente', `Article associé — « ${desc} » → ${u.name} ${u.label}` + (targets.length > 1 ? ` (${targets.length} lignes)` : ''), { type: 'restoreBatch', data: snaps });
    Store.save(...saves);
    this.render();
    U.toast(`Associé à ${u.name}${u.label ? ' ' + u.label : ''}` + (targets.length > 1 ? ` (+${targets.length - 1} ligne(s) identique(s))` : '') + (st.remember ? ' · retenu pour les prochains imports' : '') + '.', false, entry.id);
  },
  ttUnlink(k) {
    const f = this._ttFind(k); if (!f) return; const { s, i } = f;
    if (i.deducted) return;
    const snap = Store.snapshot('sales', s);
    Object.assign(i, { kind: 'M', pId: '', vId: '', name: i.desc || i.name, label: '', sku: i.sumupSku || '' });
    if (U.num(i.pack) >= 2) { i.qty = U.num(i.packs) || i.qty / i.pack; i.price = U.num(i.price) * i.pack; delete i.pack; delete i.packs; }
    delete i.cost;
    const st = this._ttState(k); st.lots = null;
    const entry = Store.commitSnapshot(snap, 'vente', `Association retirée — « ${i.name} »`);
    Store.save('sales'); this.render();
    U.toast('Association retirée pour cette ligne (l\'association retenue reste dans la liste 🧠 en bas).', false, entry.id);
  },
  ttMark(k, status) {
    const f = this._ttFind(k); if (!f) return; const { s, i } = f;
    const snap = Store.snapshot('sales', s);
    i.todo = status;
    const lbl = status === 'caOnly' ? 'CA seulement' : status === 'done' ? 'traité' : 'rouvert';
    const entry = Store.commitSnapshot(snap, 'vente', `Article ${lbl} — ${i.desc || i.name}`);
    Store.save('sales'); this.render();
    U.toast(status === 'open' ? 'Article remis à traiter.' : 'Article marqué ' + lbl + '.', false, entry.id);
  },
  ttForget(key) {
    const map = Store.state.settings.sumupMap || {}; if (!map[key]) return;
    delete map[key]; Store.save('settings'); this.render();
    U.toast('Association oubliée.');
  },
  /* Vérifie un article « à traiter » avant déduction (sans rien modifier, sauf la répartition par
     défaut quand elle est sans ambiguïté : 1 lot, ou tout vendu). → {err} ou {sum, qty, ready}. */
  _ttCheck(k) {
    const f = this._ttFind(k); if (!f) return { err: 'introuvable' }; const { i } = f;
    if (i.todo !== 'open' || i.deducted || !i.pId) return { err: 'skip' };
    const st = this._ttState(k);
    if (i.kind === 'A') {
      const a = Store.state.catalogA.find(x => x.id === i.pId); if (!a) return { err: 'Accessoire introuvable.' };
      const take = Math.min(U.num(a.stockEvent), i.qty);
      return { sum: take, qty: i.qty, ready: take > 0 };
    }
    const p = Store.state.stockM.find(x => x.id === i.pId); const v = p && Stock.stockVar(p, i.vId);
    if (!v) return { err: 'Variante introuvable.' };
    const field = 'qtyEvent'; // retour d'événement : toujours le stock événement
    if (st.lots === null) {
      const lots = v.lots.filter(l => U.num(l[field]) > 0).sort((a, b) => (a.dluo || '9999').localeCompare(b.dluo || '9999'));
      const tot = lots.reduce((a, l) => a + U.num(l[field]), 0);
      st.lots = lots.length <= 1 || i.qty >= tot ? this._fefo(lots, field, i.qty) : {};
    }
    let sum = 0;
    for (const [lid, q] of Object.entries(st.lots || {})) {
      if (U.num(q) <= 0) continue;
      const lot = v.lots.find(l => l.id === lid);
      if (!lot || U.num(q) > U.num(lot[field])) return { err: `Le lot ${lot ? (lot.lotNumber || 'sans n°') : ''} n'a que ${lot ? U.qty(lot[field]) : 0} en stock.` };
      sum += U.num(q);
    }
    if (!sum) return { err: 'Indique combien sont partis de chaque lot (ou « Proposer »).', sum: 0, qty: i.qty };
    if (sum > i.qty) return { err: `Tu as choisi ${U.qty(sum)}, mais ${U.qty(i.qty)} ont été vendus.` };
    return { sum, qty: i.qty, ready: sum === i.qty };
  },
  /* Applique la déduction (déjà vérifiée par _ttCheck). snapMap : instantanés « avant » partagés. */
  _ttDo(k, snapMap, genPicks) {
    const { s, i } = this._ttFind(k); const st = this._ttState(k);
    const snap = (dom, obj) => { const key = dom + ':' + obj.id; if (!snapMap[key]) snapMap[key] = Store.snapshot(dom, obj); };
    snap('sales', s);
    s.undoOps = s.undoOps || [];
    let msg;
    if (i.kind === 'A') {
      const a = Store.state.catalogA.find(x => x.id === i.pId);
      snap('catalogA', a);
      const take = Math.min(U.num(a.stockEvent), i.qty);
      if (take > 0) { a.stockEvent = U.num(a.stockEvent) - take; s.undoOps.push({ kind: 'A', pId: a.id, field: 'stockEvent', qty: take }); }
      i.cost = U.num(Pricing.accCalc(a).costBase) * i.qty;
      msg = `${take} déduit(s)`;
    } else {
      const p = Store.state.stockM.find(x => x.id === i.pId); const v = Stock.stockVar(p, i.vId);
      const field = 'qtyEvent'; // retour d'événement : toujours le stock événement
      snap('stockM', p);
      // Lots du stock événement (répartition de l'article) + éventuellement du stock GÉNÉRAL
      // (fenêtre « Déduire du stock général », quand le stock événement ne suffit pas).
      const picks = Object.entries(st.lots || {}).filter(([, q]) => U.num(q) > 0).map(([lid, q]) => [lid, q, field])
        .concat(Object.entries(genPicks || {}).filter(([, q]) => U.num(q) > 0).map(([lid, q]) => [lid, q, 'qtyGeneral']));
      let cost = 0, sum = 0, sumGen = 0; const labels = [];
      picks.forEach(([lid, q, fld]) => {
        const lot = v.lots.find(l => l.id === lid); q = U.num(q); sum += q; if (fld === 'qtyGeneral') sumGen += q;
        lot[fld] = U.num(lot[fld]) - q;
        cost += q * Stock.lotCost(p, v, lot);
        s.undoOps.push({ kind: 'M', pId: p.id, vId: v.id, lId: lot.id, field: fld, qty: q, lotMeta: { lotNumber: lot.lotNumber, dluo: lot.dluo, costUnit: lot.costUnit } });
        labels.push((lot.lotNumber || 'sans n°') + (lot.dluo ? ' · ' + U.frDate(lot.dluo) : '') + ' ×' + q + (fld === 'qtyGeneral' ? ' (gén.)' : ''));
      });
      cost += (i.qty - sum) * U.num(v.costUnit);
      v.lots = v.lots.filter(l => U.num(l.qtyGeneral) > 0 || U.num(l.qtyEvent) > 0);
      i.cost = cost; i.lotLabel = labels.join(' / ');
      if (sum < i.qty) i.missing = i.qty - sum;
      msg = !sumGen ? `${U.qty(sum)} déduit(s) du stock événement` : sum === sumGen ? `${U.qty(sumGen)} déduit(s) du stock général` : `${U.qty(sum - sumGen)} déduit(s) du stock événement + ${U.qty(sumGen)} du stock général`;
    }
    i.deducted = true; i.todo = 'done';
    delete this._tt[k];
    return msg;
  },
  /* Fenêtre « Déduire du stock général » (2026-09-30, demande d'Antho) : quand le stock événement
     ne couvre pas la vente, on peut prendre le reste — ou tout — dans le stock GÉNÉRAL, lot par lot. */
  ttGeneral(k) {
    const f = this._ttFind(k); if (!f) return; const { i } = f;
    const p = Store.state.stockM.find(x => x.id === i.pId); const v = p && Stock.stockVar(p, i.vId); if (!v) return;
    const st = this._ttState(k);
    const evPicks = i.deducted ? [] : Object.entries(st.lots || {}).filter(([, q]) => U.num(q) > 0);
    const evSum = i.deducted ? i.qty - U.num(i.missing) : evPicks.reduce((a, [, q]) => a + U.num(q), 0);
    const need = i.deducted ? U.num(i.missing) : Math.max(0, i.qty - evSum);
    const glots = v.lots.filter(l => U.num(l.qtyGeneral) > 0).sort((a, b) => (a.dluo || '9999').localeCompare(b.dluo || '9999'));
    const genTot = glots.reduce((a, l) => a + U.num(l.qtyGeneral), 0);
    const pre = this._fefo(glots, 'qtyGeneral', need);
    const today = U.today();
    this._glCtx = { k, glots: glots.map(l => l.id), genTot, need };
    const head = `<p style="margin:0 0 8px;"><b>${U.esc(p.name)}</b> <span class="pp-v">${U.esc(Pricing.labelVariant(v))}</span> — vendu <b>${U.qty(i.qty)}</b></p>
      <p class="muted" style="margin:0 0 10px;">Pris dans le stock événement : <b>${U.qty(evSum)}</b> · à prendre dans le stock général : <b>${U.qty(need)}</b></p>`;
    if (!need) { U.toast('La répartition du stock événement couvre déjà toute la vente.', true); return; }
    if (!genTot) {
      U.modal({ title: '🏬 Déduire du stock général', hideOk: true, body: head + `<p class="warn-txt">Le stock général de cette variante est à 0 : rien à déduire. Si tu as déjà corrigé le stock toi-même, utilise « ✔ Déjà fait à la main ».</p>` });
      return;
    }
    U.modal({
      title: '🏬 Déduire du stock général', okLabel: 'Déduire du stock général',
      body: head + `<div class="table-wrap"><table class="tt-lots"><thead><tr><th>N° de lot</th><th>DLUO</th><th class="num">Stock général</th><th class="num">À retirer</th></tr></thead><tbody>
        ${glots.map(l => `<tr><td>${U.esc(l.lotNumber || 'sans n°')}</td><td>${l.dluo ? U.frDate(l.dluo) : '—'}${l.dluo && l.dluo < today ? ' <span class="badge bad">périmé</span>' : ''}</td><td class="num">${U.qty(l.qtyGeneral)}</td>
          <td class="num"><input type="number" min="0" step="1" id="gl_${l.id}" value="${pre[l.id] || ''}" placeholder="0" style="width:80px;text-align:center;" oninput="Ventes._glPreview()"></td></tr>`).join('')}
        </tbody></table></div>
        <p id="gl_preview" class="gl-preview"></p>`,
      onOk: () => this._glApply()
    });
    this._glPreview();
  },
  _glPicks() { const c = this._glCtx; const out = {}; (c ? c.glots : []).forEach(id => { const el = document.getElementById('gl_' + id); const q = Math.max(0, Math.round(U.num(el && el.value))); if (q) out[id] = q; }); return out; },
  _glPreview() {
    const c = this._glCtx, el = document.getElementById('gl_preview'); if (!c || !el) return;
    const sum = Object.values(this._glPicks()).reduce((a, q) => a + q, 0);
    el.innerHTML = `Stock général : <b>${U.qty(c.genTot)}</b> → <b>${U.qty(Math.max(0, c.genTot - sum))}</b> · retiré : <b>${U.qty(sum)}</b> / ${U.qty(c.need)} à prendre` + (sum > c.need ? ' <span class="badge bad">plus que nécessaire</span>' : sum < c.need ? ' <span class="badge warn">incomplet</span>' : ' <span class="badge ok">✓</span>');
  },
  _glApply() {
    const c = this._glCtx; if (!c) return false;
    const { k } = c; const f = this._ttFind(k); if (!f) return false; const { i } = f;
    const p = Store.state.stockM.find(x => x.id === i.pId); const v = Stock.stockVar(p, i.vId);
    const gp = this._glPicks();
    let gsum = 0;
    for (const [lid, q] of Object.entries(gp)) { const lot = v.lots.find(l => l.id === lid); if (!lot || q > U.num(lot.qtyGeneral)) { U.toast(`Le lot ${lot ? (lot.lotNumber || 'sans n°') : ''} n'a que ${lot ? U.qty(lot.qtyGeneral) : 0} en stock général.`, true); return false; } gsum += q; }
    if (!gsum) { U.toast('Indique la quantité à retirer du stock général.', true); return false; }
    if (gsum > c.need) { U.toast(`Tu retires ${U.qty(gsum)}, mais il n'en faut que ${U.qty(c.need)}.`, true); return false; }
    const snapMap = {};
    let msg;
    if (i.deducted) {
      // Article déjà déduit à l'import mais avec du manquant : on complète depuis le stock général.
      const s = f.s;
      snapMap['sales:' + s.id] = Store.snapshot('sales', s); snapMap['stockM:' + p.id] = Store.snapshot('stockM', p);
      s.undoOps = s.undoOps || []; const labels = [];
      Object.entries(gp).forEach(([lid, q]) => {
        const lot = v.lots.find(l => l.id === lid);
        lot.qtyGeneral = U.num(lot.qtyGeneral) - q;
        i.cost = U.num(i.cost) + q * (Stock.lotCost(p, v, lot) - U.num(v.costUnit));
        s.undoOps.push({ kind: 'M', pId: p.id, vId: v.id, lId: lot.id, field: 'qtyGeneral', qty: q, lotMeta: { lotNumber: lot.lotNumber, dluo: lot.dluo, costUnit: lot.costUnit } });
        labels.push((lot.lotNumber || 'sans n°') + (lot.dluo ? ' · ' + U.frDate(lot.dluo) : '') + ' ×' + q + ' (gén.)');
      });
      v.lots = v.lots.filter(l => U.num(l.qtyGeneral) > 0 || U.num(l.qtyEvent) > 0);
      i.lotLabel = [i.lotLabel, ...labels].filter(Boolean).join(' / ');
      i.missing = U.num(i.missing) - gsum;
      if (i.missing <= 0) { delete i.missing; i.todo = 'done'; }
      msg = `${U.qty(gsum)} pris dans le stock général` + (i.missing ? ` (${U.qty(i.missing)} encore manquant)` : '');
      delete this._tt[k];
    } else {
      const chk = this._ttCheck(k);
      if (chk.err && chk.sum !== 0) { U.toast(chk.err, true); return false; }
      msg = this._ttDo(k, snapMap, gp);
    }
    const entry = Store.log('vente', `Article déduit — ${i.name} ${i.label || ''} : ${msg}`, { type: 'restoreBatch', data: Object.values(snapMap) });
    Store.save('sales', 'stockM');
    this._glCtx = null;
    U.closeModal();
    setTimeout(() => { this.render(); U.toast(`${i.name} : ${msg}.`, false, entry.id); }, 0);
  },
  async ttDeduct(k) {
    const c = this._ttCheck(k);
    if (c.err) { if (c.err !== 'skip') U.toast(c.err, true); return; }
    const { i } = this._ttFind(k);
    if (c.sum < c.qty && !await U.confirm(`Tu retires ${U.qty(c.sum)} sur ${U.qty(c.qty)} vendus : ${U.qty(c.qty - c.sum)} ne seront pas déduits (stock insuffisant ?). Continuer et marquer cet article comme traité ?`, { title: '⚠️ Quantité incomplète', okLabel: 'Continuer' })) return;
    const snapMap = {};
    const msg = this._ttDo(k, snapMap);
    const entry = Store.log('vente', `Article déduit — ${i.name} ${i.label || ''} : ${msg}`, { type: 'restoreBatch', data: Object.values(snapMap) });
    Store.save('sales', 'stockM', 'catalogA');
    this.render();
    U.toast(`${i.name} : ${msg}.`, false, entry.id);
  },

  /* ── Actions groupées (2026-09-30, demande d'Antho) : sur les articles AFFICHÉS (filtre en cours),
     de toute la page ou d'un seul ticket (saleId). Une seule entrée de Journal → annulable d'un coup. ── */
  _todoKeys(saleId) {
    const keys = [];
    Store.state.sales.forEach(s => {
      if (s.cancelled || (saleId && s.id !== saleId)) return;
      (s.items || []).forEach((i, idx) => {
        if (i.todo !== 'open') return;
        if (this.todoFilter !== 'all' && this._todoCat(i) !== this.todoFilter) return;
        keys.push(s.id + ':' + idx);
      });
    });
    return keys;
  },
  _todoReady(saleId) { return this._todoKeys(saleId).filter(k => { const f = this._ttFind(k); if (!f || this._todoCat(f.i) === 'multi') return false; const c = this._ttCheck(k); return !c.err && c.ready; }); },
  async ttBulkDeduct(saleId) {
    const keys = this._todoKeys(saleId);
    const ready = this._todoReady(saleId);
    if (!ready.length) { U.toast('Aucun article prêt : associe le produit et complète la répartition par lot (Total choisi = vendu).', true); return; }
    const rest = keys.length - ready.length;
    if (!await U.confirm(`Déduire du stock les ${ready.length} article(s) prêts (produit associé, lots choisis = quantité vendue) ?` + (rest ? `\n\n${rest} autre(s) restent à traiter (produit à associer ou lot à choisir).` : '') + '\n\nAnnulable en une fois depuis le Journal.', { title: '✅ Tout déduire', okLabel: `Déduire ${ready.length} article(s)` })) return;
    const snapMap = {};
    let n = 0;
    ready.forEach(k => { this._ttDo(k, snapMap); n++; });
    const entry = Store.log('vente', `Articles à traiter — ${n} déduit(s) en une fois`, { type: 'restoreBatch', data: Object.values(snapMap) });
    Store.save('sales', 'stockM', 'catalogA');
    this.render();
    U.toast(`${n} article(s) déduit(s)` + (rest ? ` · ${rest} restent à traiter` : '') + '.', false, entry.id);
  },
  async ttBulkMark(status, saleId) {
    const keys = this._todoKeys(saleId);
    if (!keys.length) { U.toast('Rien à traiter ici.', true); return; }
    const lbl = status === 'caOnly' ? 'en « CA seulement » (le stock ne sera pas touché)' : 'comme « déjà fait à la main »';
    if (!await U.confirm(`Marquer les ${keys.length} article(s) affiché(s) ${lbl} ?\n\nAnnulable en une fois depuis le Journal.`, { title: status === 'caOnly' ? '💶 Tout en CA seulement' : '✔ Tout déjà fait à la main', okLabel: 'Confirmer' })) return;
    const snapMap = {};
    keys.forEach(k => {
      const { s, i } = this._ttFind(k);
      const key = 'sales:' + s.id; if (!snapMap[key]) snapMap[key] = Store.snapshot('sales', s);
      i.todo = (status === 'caOnly' && !i.deducted) ? 'caOnly' : 'done';
    });
    const entry = Store.log('vente', `Articles à traiter — ${keys.length} marqué(s) ${status === 'caOnly' ? 'CA seulement' : 'faits à la main'}`, { type: 'restoreBatch', data: Object.values(snapMap) });
    Store.save('sales');
    this.render();
    U.toast(`${keys.length} article(s) marqué(s).`, false, entry.id);
  },
};
