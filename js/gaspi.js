/* ═══════════ ANTI-GASPI : vendre quelques sachets d'UN lot à date courte (Antho 2026-12-28) ═══════════
   Mettre une promo sur une variante du site touche tous ses lots, et la catégorie « Anti-gaspi » toucherait toute la fiche (250 g, 500 g…).
   Ici on choisit un lot, un nombre de sachets et un prix. Le relais Supabase (gaspi.ts, actions « gaspi-creer » / « gaspi-retirer ») duplique la
   fiche du site, n'y garde que cette variante, fixe son stock à ce nombre et la range dans « Anti-gaspi ».
   · Données : Store.state.inventory.gaspi = [{ id, pId, vId, lId, lot, dluo, name, label, sku, qty, regular, sale, until, ts, status, siteId, agSku, url, err, orders: { n° commande: qté }, closedAt }]
     (clé « inventory » et pas « promos » : l'équipe la lit aussi, or ses envois de stock doivent tenir compte des sachets réservés)
     status : creating → live → sold (épuisé) | expired (date de retrait passée) | removed (retiré à la main) ; error = création refusée.
   · Stock : rien n'est déduit au lancement. Les sachets pas encore vendus sont RÉSERVÉS : le stock normal envoyé au site est diminué d'autant
     (Woo._reservedBySku), sinon on les vendrait deux fois. Une commande du site entre dans son panier avec CE lot déjà choisi (WooCmd.applyLines) ;
     le lot baisse quand la vente est validée, comme pour toute commande.
   · Épuisé : le relais met la copie à la corbeille dès la commande ; l'appli le refait par sécurité (tick), puis ferme la ligne. */
const Gaspi = {
  HORIZON: 90,      // « date courte » : DLUO dans 3 mois ou moins
  PCT: 30,          // remise proposée
  _f: null,         // fenêtre ouverte : { p, v, l, mode, qty, pct, price, until, ref }
  _flt: { q: '', meat: '' },   // filtres des lots à date courte
  _busy: new Set(),

  list() { const I = Store.state.inventory; if (!Array.isArray(I.gaspi)) I.gaspi = []; return I.gaspi; },
  open_() { return this.list().filter(e => e.status === 'live' || e.status === 'creating'); },
  can() { return typeof App !== 'undefined' && App.role === 'admin' && !App.isViewer && !App.isTeam; },
  sold(e) { return Object.values(e.orders || {}).reduce((a, q) => a + U.num(q), 0); },
  left(e) { return Math.max(0, U.num(e.qty) - this.sold(e)); },
  _lotQty(l) { return U.num(l.qtyGeneral) + U.num(l.qtyEvent); },

  /* SKU de la copie sur le site : même règle que skuGaspi (gaspi.ts) */
  skuOf(sku, ref) { return 'AG-' + String(sku).trim().toUpperCase() + '-' + String(ref).replace(/[^A-Za-z0-9]/g, '').slice(-5).toUpperCase(); },
  /* Sachets promis à l'anti-gaspi et pas encore vendus, par SKU d'origine (retirés du stock normal envoyé au site) */
  reserved() {
    const out = new Map();
    this.open_().forEach(e => { const n = this.left(e), k = String(e.sku || '').trim().toUpperCase(); if (n && k) out.set(k, (out.get(k) || 0) + n); });
    return out;
  },
  /* Sachets du lot déjà pris : en ligne en anti-gaspi, ou vendus sur le site mais pas encore validés dans Ventes */
  _taken(lId) {
    const live = this.open_().filter(e => e.lId === lId).reduce((a, e) => a + this.left(e), 0);
    const wait = (Store.state.baskets || []).filter(b => b.woo && !b.woo.cancelled).reduce((a, b) => a + (b.items || []).filter(i => i.gaspi && i.lotId === lId).reduce((x, i) => x + U.num(i.qty), 0), 0);
    return live + wait;
  },
  free(l) { return Math.max(0, Math.floor(this._lotQty(l) - this._taken(l.id))); },
  /* Le lot ne contient plus assez de sachets pour ce qui est en ligne (vendu sur un marché, corrigé…) → combien il en manque */
  missing(e) {
    const f = Stock.findLot(e.pId, e.vId, e.lId), have = f ? this._lotQty(f.lot) : 0;
    return Math.max(0, this._taken(e.lId) - have);
  },
  /* Lots à date courte qu'on peut proposer : en stock, avec un SKU (sinon le site ne les retrouve pas), pas du vrac */
  lots(days = this.HORIZON) {
    return Stock.allLotRows().filter(r => r.days !== null && r.days <= days && r.v.mode !== 'vrac' && String(r.v.sku || '').trim() && this.free(r.l) > 0)
      .sort((a, b) => a.days - b.days || U.sortFr(a.p.name, b.p.name));
  },
  priceOf(p, v) { const rc = Stock.refCalc(p, v); return Math.round((rc ? U.num(rc.calc.priceTTC) : U.num(v.priceTTC)) * 100) / 100; },

  /* ---------- fenêtre : lancer depuis un lot ---------- */
  btn(p, v, l) {
    if (!this.can() || v.mode === 'vrac') return '';
    return `<button class="btn-ghost btn-sm" onclick="Gaspi.open('${p.id}','${v.id}','${l.id}')" title="Anti-gaspi (quelques sachets de ce lot), promo sur la variante ou sur tout le produit">${U.icon('tag')} Promo</button>`;
  },
  open(pId, vId, lId) {
    const f = Stock.findLot(pId, vId, lId); if (!f || !this.can()) return;
    if (!String(f.v.sku || '').trim()) { U.toast('Cette variante n’a pas de SKU : le site ne peut pas la retrouver. Ajoute-le dans Stock.', true); return; }
    const today = U.today(), ref = this.priceOf(f.p, f.v), free = this.free(f.lot);
    this._f = { p: f.p, v: f.v, l: f.lot, ref, free, mode: free > 0 ? 'gaspi' : 'var', qty: Math.min(2, free) || 1, pct: this.PCT, price: Promos.prixPromo(ref, this.PCT), until: f.lot.dluo && f.lot.dluo >= today ? f.lot.dluo : Promos._shift(today, 14) };
    U.modal({ title: `${U.icon('tag')} ${U.esc(f.p.name)} ${U.esc(Pricing.labelVariant(f.v))}`, okLabel: 'Mettre en ligne', body: '<div id="gs_body"></div>', onOk: () => this._ok() });
    this._draw();
  },
  _draw() {
    const f = this._f, box = document.getElementById('gs_body'); if (!f || !box) return;
    const g = f.mode === 'gaspi', all = f.mode === 'prod', lab = U.esc(Pricing.labelVariant(f.v));
    box.innerHTML = `<p class="gs-lot"><span class="tag">Lot ${U.esc(f.l.lotNumber || 'sans n°')}</span> ${U.dluoTag(f.l.dluo)} <span class="muted">${U.qty(this._lotQty(f.l))} en stock${f.free < this._lotQty(f.l) ? `, ${U.qty(f.free)} libre${f.free > 1 ? 's' : ''}` : ''}</span></p>
      ${U.seg([{ l: 'Anti-gaspi (ce lot)', on: g, js: "Gaspi._mode('gaspi')" }, { l: 'Cette variante', on: f.mode === 'var', js: "Gaspi._mode('var')" }, { l: 'Tout le produit', on: all, js: "Gaspi._mode('prod')" }], { full: true, wrap: true, label: 'Type de promo' })}
      <p class="muted help gs-help">${g ? `Une fiche « ${U.esc(f.p.name)} ${lab} (anti-gaspi) » est créée sur le site avec seulement cette quantité. La fiche normale et ses autres formats gardent leur prix.`
        : `Le prix baisse sur la fiche normale pour ${all ? '<b>toutes</b> les variantes du produit' : `<b>toute</b> la variante ${lab}`}, entre deux dates. Le site ne connaît pas les lots. Tu choisis les dates à l’étape suivante.`}</p>
      <div class="grid c3 gs-grid">
        ${g ? `<div class="fg"><label>Quantité</label><input id="gs_qty" type="number" inputmode="numeric" min="1" max="${f.free}" step="1" value="${f.qty}" oninput="Gaspi._set('qty',this.value)"></div>` : ''}
        <div class="fg"><label>Remise</label><div class="promo-pct-in"><span>−</span><input id="gs_pct" type="number" inputmode="numeric" min="1" max="90" step="1" value="${f.pct}" oninput="Gaspi._set('pct',this.value)"><span>%</span></div></div>
        ${all ? '' : `<div class="fg"><label>Prix promo (€)</label><input id="gs_price" type="number" inputmode="decimal" min="0.01" step="0.01" value="${f.price ? f.price.toFixed(2) : ''}" oninput="Gaspi._set('price',this.value)"></div>`}
      </div>
      ${g ? `<div class="fg"><label>Retirer du site après le ${U.info('Le soir de cette date, la fiche anti-gaspi quitte le site toute seule, même s’il reste des sachets. Ils reviennent alors dans le stock normal.')}</label><input id="gs_until" type="date" min="${U.today()}" value="${f.until}" onchange="Gaspi._set('until',this.value)"></div>` : ''}
      <div id="gs_sum" class="gs-sum"></div>`;
    const ok = document.getElementById('modalOk'); if (ok) ok.textContent = g ? 'Mettre en ligne' : 'Choisir les dates';
    this._sum();
  },
  _mode(m) { const f = this._f; if (!f) return; if (m === 'gaspi' && !(f.free > 0)) { U.toast('Tous les sachets de ce lot sont déjà réservés.', true); return; } f.mode = m; this._draw(); },
  _set(k, v) {
    const f = this._f; if (!f) return;
    const put = (id, x) => { const el = document.getElementById(id); if (el) el.value = x; };
    if (k === 'until') f.until = v;
    else f[k] = U.num(v);
    if (k === 'pct') { f.price = Promos.prixPromo(f.ref, f.pct); put('gs_price', f.price ? f.price.toFixed(2) : ''); }
    if (k === 'price' && f.ref > 0) { f.pct = Math.round((1 - f.price / f.ref) * 100); put('gs_pct', f.pct); }
    this._sum();
  },
  _check(f) {
    if (f.mode === 'prod') return Number.isInteger(f.pct) && f.pct >= 1 && f.pct <= 90 ? '' : 'Indique une remise entre 1 et 90 %.';
    if (!(f.price > 0)) return 'Indique le prix promo.';
    if (f.ref > 0 && f.price >= f.ref) return 'Le prix promo doit être plus bas que le prix normal.';
    if (f.mode !== 'gaspi') return '';
    if (!(Number.isInteger(f.qty) && f.qty >= 1)) return 'Indique le nombre de sachets.';
    if (f.qty > f.free) return `Il n’y a que ${U.qty(f.free)} sachet${f.free > 1 ? 's' : ''} libre${f.free > 1 ? 's' : ''} dans ce lot.`;
    if (!f.until || f.until < U.today()) return 'La date de retrait est déjà passée.';
    return '';
  },
  /* Variantes du produit connues du site (avec un SKU), hors vrac */
  _variants(p) { return (p.variants || []).filter(v => v.mode !== 'vrac' && String(v.sku || '').trim()); },
  _sum() {
    const f = this._f, box = document.getElementById('gs_sum'); if (!f || !box) return;
    const err = this._check(f), cost = Stock.lotCost(f.p, f.v, f.l), g = f.mode === 'gaspi';
    if (f.mode === 'prod' && !err) {
      box.innerHTML = this._variants(f.p).map(v => { const r = this.priceOf(f.p, v), x = Promos.prixPromo(r, f.pct); return `<div>${U.esc(Pricing.labelVariant(v))} : <s class="muted">${U.eur(r)}</s> <b class="num">${U.eur(x)}</b></div>`; }).join('') + '<div class="muted">Tous les lots sont concernés. Les prix exacts du site s’affichent à l’étape suivante.</div>';
      return;
    }
    const others = g ? [] : (f.v.lots || []).filter(l => l.id !== f.l.id && this._lotQty(l) > 0);
    box.innerHTML = err ? `<span class="warn-txt">${U.esc(err)}</span>`
      : `<div><s class="muted">${U.eur(f.ref)}</s> <b class="num">${U.eur(f.price)}</b>${g ? ` × ${U.qty(f.qty)} = <b class="num">${U.eur(f.price * f.qty)}</b>` : ''}</div>
        ${cost > 0 ? `<div class="sensitive ${f.price < cost ? 'warn-txt' : 'muted'}">${f.price < cost ? `Sous le coût de revient (${U.eur(cost)}) : tu perds ${U.eur(cost - f.price)} par sachet, mais moins que si tu le jettes.` : `Coût de revient : ${U.eur(cost)} par sachet.`}</div>` : ''}
        ${others.length ? `<div class="warn-txt">Tes autres lots passent aussi à ce prix : ${others.map(l => `${U.esc(l.lotNumber || 'sans n°')} (${U.qty(this._lotQty(l))})`).join(', ')}.</div>` : ''}
        ${g && f.l.dluo && f.l.dluo < U.today() ? '<div class="warn-txt">La DLUO de ce lot est dépassée : elle sera écrite sur la fiche du site.</div>' : ''}`;
  },
  _ok() {
    const f = this._f; if (!f) return false;
    const err = this._check(f); if (err) { U.toast(err, true); return false; }
    if (f.mode !== 'gaspi') { const whole = f.mode === 'prod'; U.closeModal(); this._f = null; Promos.startVariant({ sku: f.v.sku, name: f.p.name + (whole ? '' : ' ' + Pricing.labelVariant(f.v)), whole, pct: f.pct, price: f.price, ref: f.ref, lot: { n: f.l.lotNumber || '', dluo: f.l.dluo || '' } }); return; }
    if (!Store.sb || !Store.remote) { U.toast('Il faut être connecté à Supabase pour créer la fiche sur le site.', true); return false; }
    const e = { id: U.uid(), pId: f.p.id, vId: f.v.id, lId: f.l.id, lot: f.l.lotNumber || '', dluo: f.l.dluo || '', name: f.p.name, label: Pricing.labelVariant(f.v), sku: String(f.v.sku).trim(), qty: f.qty, regular: f.ref, sale: f.price, until: f.until, ts: Date.now(), status: 'creating', orders: {} };
    e.agSku = this.skuOf(e.sku, e.id);
    this.list().unshift(e);
    Store.save('inventory');
    U.closeModal(); this._f = null;
    if (App.current !== 'promos') App.go('promos');
    this.create(e.id);
  },

  /* ---------- site ---------- */
  /* Crée la fiche (ou retrouve celle déjà faite : même référence = même SKU, un nouvel essai n'en crée jamais deux) */
  async create(id) {
    const e = this.list().find(x => x.id === id); if (!e || this._busy.has(id) || !this.can()) return;
    this._busy.add(id); e.status = 'creating'; e.err = ''; App.rerender();
    let r;
    try { r = await WooCmd._invoke({ action: 'gaspi-creer', ref: e.id, sku: e.sku, qty: e.qty, sale: e.sale, dluo: e.dluo, fin: e.until }); } catch (x) { r = { ok: false, error: String((x && x.message) || x) }; }
    this._busy.delete(id);
    if (r && r.ok) {
      Object.assign(e, { status: 'live', siteId: r.id, agSku: r.sku, url: r.url || '', regular: U.num(r.regular) || e.regular, liveAt: Date.now() });
      Store.log('stock', `Anti-gaspi en ligne : ${e.name} ${e.label}, ${U.qty(e.qty)} du lot ${e.lot || 'sans n°'} à ${U.eur(e.sale)}`);
      Store.save('inventory', 'journal');
      U.toast(`Fiche anti-gaspi en ligne : ${e.name} ${e.label}, ${U.qty(e.qty)} à ${U.eur(e.sale)}.`);
      this._pushBase(e);
    } else {
      e.status = 'error'; e.err = (r && r.error) || 'erreur inconnue';
      if (/requête non reconnue/.test(e.err)) e.err = 'la fonction Supabase « woo-commandes » n’est pas encore à jour';
      Store.save('inventory');
      U.toast('Fiche anti-gaspi non créée : ' + e.err + '.', true);
    }
    App.rerender();
  },
  /* Renvoie au site le stock de la fiche normale : les sachets réservés en sortent au lancement, y reviennent au retrait */
  _pushBase(e) {
    const S = Store.state.inventory, k = String(e.sku).trim().toUpperCase();
    if (!Array.isArray(S.wooStockPending)) S.wooStockPending = [];
    if (!S.wooStockPending.includes(k)) { S.wooStockPending.push(k); Store.save('inventory'); }
    return Woo.pushStock([k], { src: 'gaspi', auto: true });
  },
  /* Retire la fiche du site (corbeille) et ferme la ligne. why : sold | expired | removed */
  async finish(e, why) {
    if (this._busy.has(e.id)) return false;
    this._busy.add(e.id);
    let r = { ok: true };
    if (e.siteId) { try { r = await WooCmd._invoke({ action: 'gaspi-retirer', ref: e.id, id: e.siteId }); } catch (x) { r = { ok: false, error: String((x && x.message) || x) }; } }
    this._busy.delete(e.id);
    if (!r || !r.ok) { e.err = 'retrait du site impossible : ' + ((r && r.error) || 'erreur inconnue'); Store.save('inventory'); App.rerender(); return false; }
    const back = this.left(e);
    e.status = why; e.closedAt = Date.now(); e.err = '';
    Store.log('stock', `Anti-gaspi terminé : ${e.name} ${e.label}, lot ${e.lot || 'sans n°'} (${this.sold(e)} vendu(s) sur ${U.qty(e.qty)})`);
    Store.save('inventory', 'journal');
    if (back) this._pushBase(e);
    App.rerender();
    return true;
  },
  async remove(id) {
    const e = this.list().find(x => x.id === id); if (!e) return;
    const n = this.left(e);
    if (!await U.confirm(`Retirer « ${e.name} ${e.label} » anti-gaspi du site ?\n\n${n ? `Les ${U.qty(n)} sachet(s) pas vendus reviennent dans le stock normal du site, au prix normal.` : 'Tout est vendu.'}`, { title: 'Retirer du site', okLabel: 'Retirer' })) return;
    if (await this.finish(e, 'removed')) U.toast('Fiche anti-gaspi retirée du site.');
    else if (e.err) U.toast(e.err, true);
  },
  forget(id) { const I = Store.state.inventory; I.gaspi = this.list().filter(e => e.id !== id); Store.save('inventory'); App.rerender(); },
  /* Ferme ce qui est épuisé ou arrivé à sa date. Le relais fait la même chose sans l'appli (commande reçue, réveil de la nuit). */
  async tick() {
    if (!this.can() || !Store.sb || !Store.remote) return;
    const today = U.today();
    for (const e of this.list().filter(x => x.status === 'live' && !this._busy.has(x.id) && !(x.triedAt > Date.now() - 600000))) {
      const why = this.left(e) <= 0 ? 'sold' : e.until && e.until < today ? 'expired' : '';
      if (!why) continue;
      e.triedAt = Date.now();   // pas de nouvel essai avant 10 min si le site ne répond pas
      if (await this.finish(e, why) && why === 'sold') U.toast(`Anti-gaspi épuisé : ${e.name} ${e.label}. La fiche a quitté le site.`);
    }
  },

  /* ---------- commandes du site ---------- */
  /* Ligne d'une commande → fiche anti-gaspi (par n° de produit du site, sinon par SKU) */
  of(l) {
    const pid = U.num(l.pid || l.product_id), k = String(l.sku || '').trim().toUpperCase();
    return this.list().find(e => (pid && e.siteId === pid) || (k && String(e.agSku || '').toUpperCase() === k)) || null;
  },
  /* Commande payée : note les quantités vendues (une fois par commande). Annulée : les enlève. Renvoie les fiches touchées. */
  record(orderId, items, cancelled) {
    const n = new Map();
    if (cancelled) this.list().forEach(e => { if (e.orders && e.orders[orderId]) n.set(e, 0); });
    else (items || []).forEach(l => { const e = this.of(l); if (e) n.set(e, (n.get(e) || 0) + U.num(l.qty)); });
    const hit = [];
    n.forEach((q, e) => {
      e.orders = e.orders || {};
      if (U.num(e.orders[orderId]) === q) return;
      if (q) e.orders[orderId] = q; else delete e.orders[orderId];
      hit.push(e);
    });
    if (hit.length) {
      Store.save('inventory');
      // Annulée alors que la fiche a déjà quitté le site : le sachet revient dans le stock normal
      if (cancelled) hit.filter(e => !['live', 'creating'].includes(e.status)).forEach(e => this._pushBase(e));
    }
    return hit;
  },

  /* ---------- page Promotions ---------- */
  ST: { creating: ['Création…', 'warn'], live: ['En ligne', 'ok'], error: ['Pas en ligne', 'bad'], sold: ['Épuisé', 'info'], expired: ['Date passée', 'info'], removed: ['Retiré', 'info'] },
  card(e) {
    const [l, tone] = this.ST[e.status] || this.ST.live, sold = this.sold(e), left = this.left(e), busy = this._busy.has(e.id), on = e.status === 'live', miss = on ? this.missing(e) : 0;
    const pct = e.regular > 0 ? Math.round((1 - e.sale / e.regular) * 100) : 0;
    const closed = ['sold', 'expired', 'removed'].includes(e.status);
    return `<article class="card promo-card st-${closed ? 'done' : 'live'}">
      <div class="promo-pct num">−${pct} %</div>
      <div class="promo-main">
        <div class="promo-top"><b class="promo-name">${U.esc(e.name)} ${U.esc(e.label)}</b><span class="badge ${tone}">${l}</span></div>
        <div class="muted">Lot ${U.esc(e.lot || 'sans n°')}${e.dluo ? ` · DLUO ${U.frDate(e.dluo)}` : ''} · <s>${U.eur(e.regular)}</s> <b class="num">${U.eur(e.sale)}</b>${closed ? '' : ` · retiré après le ${U.frDate(e.until)}`}</div>
        <div class="gs-bar" role="img" aria-label="${sold} vendu(s) sur ${e.qty}"><i style="width:${Math.min(100, Math.round(sold / Math.max(1, e.qty) * 100))}%"></i></div>
        <div class="num">${closed ? `${U.qty(sold)} vendu${sold > 1 ? 's' : ''} sur ${U.qty(e.qty)}` : `<b>${U.qty(left)}</b> à vendre sur ${U.qty(e.qty)}`}</div>
        ${miss ? `<div class="promo-note warn-txt">${U.icon('triangle-alert')} Il manque ${U.qty(miss)} sachet${miss > 1 ? 's' : ''} dans ce lot : vendu${miss > 1 ? 's' : ''} ailleurs ? Retire la fiche ou corrige le lot.</div>` : ''}
        ${e.err ? `<div class="promo-note warn-txt">${U.esc(e.err)}</div>` : ''}
      </div>
      <div class="promo-actions">
        ${on && /^https:\/\//.test(e.url || '') ? `<a class="btn-ghost btn-sm" href="${U.esc(e.url)}" target="_blank" rel="noopener">${U.icon('globe')} Voir</a>` : ''}
        ${on ? `<button class="btn-ghost btn-sm" onclick="Gaspi.remove('${e.id}')" ${busy ? 'disabled' : ''}>${U.icon('ban')} Retirer</button>` : ''}
        ${!on && !closed ? `<button class="btn-ghost btn-sm" onclick="Gaspi.create('${e.id}')" ${busy ? 'disabled' : ''}>${U.icon('refresh-cw')} ${busy ? 'Création…' : 'Réessayer'}</button>` : ''}
        ${closed || e.status === 'error' ? `<button class="btn-ghost btn-sm" onclick="Gaspi.forget('${e.id}')">${U.icon('trash-2')} Effacer</button>` : ''}
      </div></article>`;
  },
  _filterRows(rows) {
    const { q, meat } = this._flt, words = U.normSearch(q).split(' ').filter(Boolean);
    return rows.filter(r => (!meat || r.p.meatType === meat) && words.every(w => U.normSearch([r.p.name, r.label, r.p.meatType, r.l.lotNumber, r.v.sku].join(' ')).includes(w)));
  },
  _lotsHtml(all) {
    const rows = this._filterRows(all);
    return rows.length ? U.fold('gaspiLots', rows.length, `<div class="gs-rows">${rows.map(r => `<div class="gs-row"><div class="gs-main"><b>${U.esc(r.p.name)} ${U.esc(r.label)}</b><div class="muted"><span class="tag">${U.esc(r.l.lotNumber || 'sans n°')}</span> ${U.frDate(r.l.dluo)} · ${U.qty(this.free(r.l))} libre${this.free(r.l) > 1 ? 's' : ''}</div></div>${Stock.dluoStatusBadge(r.days)}${this.btn(r.p, r.v, r.l)}</div>`).join('')}</div>`, { limit: 6, unit: 'lots' }) : '<p class="muted">Aucun lot ne correspond à ces filtres.</p>';
  },
  _filter(k, v) { this._flt[k] = v; const box = document.getElementById('gs_lots'); if (box) box.innerHTML = this._lotsHtml(this.lots()); },
  /* Sections de la page : en ligne, puis lots à date courte, puis (à part) les terminées */
  sections() {
    const cur = this.list().filter(e => ['creating', 'live', 'error'].includes(e.status)), rows = this.lots();
    const meats = [...new Set(rows.map(r => r.p.meatType).filter(Boolean))].sort(U.sortFr);
    if (this._flt.meat && !meats.includes(this._flt.meat)) this._flt.meat = '';
    return `<section class="card mt"><header class="card-head"><div><h2>Anti-gaspi ${cur.length ? `<span class="badge ok">${cur.length}</span>` : ''}</h2><p class="muted help mb0">Quelques sachets d’un lot à date courte, sur leur propre fiche du site. Elle disparaît quand tout est vendu.</p></div></header>
        ${cur.length ? `<div class="promo-list gs-list">${cur.map(e => this.card(e)).join('')}</div>` : '<p class="muted">Rien en anti-gaspi pour le moment. Choisis un lot ci-dessous.</p>'}
      </section>
      <section class="card mt" id="gaspiLots"><header class="card-head"><div><h2>Lots à date courte <span class="badge ${rows.length ? 'warn' : 'info'}">${rows.length}</span></h2><p class="muted help mb0">DLUO dans 3 mois ou moins, la plus proche en premier.</p></div>
        <button class="btn-ghost btn-sm" onclick="Stock.tab='peremptions';App.go('stock')">Toutes les péremptions</button></header>
        ${rows.length ? `<div class="grid c2 gs-filters"><div class="fg"><label>Recherche</label><input type="search" value="${U.esc(this._flt.q)}" placeholder="Produit, lot, SKU…" autocomplete="off" oninput="Gaspi._filter('q',this.value)"></div>
          <div class="fg"><label>Type de viande</label><select onchange="Gaspi._filter('meat',this.value)"><option value="">Tous (${rows.length})</option>${meats.map(m => `<option ${m === this._flt.meat ? 'selected' : ''} value="${U.esc(m)}">${U.esc(m)} (${rows.filter(r => r.p.meatType === m).length})</option>`).join('')}</select></div></div>
          <div id="gs_lots">${this._lotsHtml(rows)}</div>` : '<p class="muted">Aucun lot à date courte avec un SKU.</p>'}
      </section>`;
  },
  oldSection() {
    const old = this.list().filter(e => ['sold', 'expired', 'removed'].includes(e.status)).sort((a, b) => (b.closedAt || 0) - (a.closedAt || 0));
    return old.length ? `<section class="card mt"><header class="card-head"><div><h2>Anti-gaspi terminés <span class="badge info">${old.length}</span></h2></div></header>${U.fold('gaspiOld', old.length, `<div class="promo-list gs-list">${old.map(e => this.card(e)).join('')}</div>`, { limit: 3, unit: 'fiches' })}</section>` : '';
  },
  /* Cloche : fiche à vérifier */
  notifItems() {
    if (!this.can()) return [];
    return this.list().filter(e => e.status === 'error' || (e.status === 'live' && this.missing(e))).map(e => ({ key: 'gaspi:' + e.id + ':' + e.status, group: 'À faire', ico: 'tag', title: 'Anti-gaspi à vérifier', sub: `${e.name} ${e.label} · ${e.status === 'error' ? 'pas en ligne' : 'lot insuffisant'}`, go: "App.go('promos')" }));
  }
};
