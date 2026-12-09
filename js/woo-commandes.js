/* ═══════════ Commandes du site WooCommerce → « Paniers en attente » (2026-12-09) ═══════════
   Le site envoie chaque commande à l'Edge Function Supabase « woo-commandes » (webhook), qui la range dans la table woo_commandes
   (voir supabase_woo_commandes_2026-12-09.sql et GUIDE_INSTALLATION.md §7). Ici, l'appli (compte ADMIN, mode nuage) :
   - lit les commandes pas encore traitées, au démarrage et en temps réel ;
   - « réserve » chaque commande (traite = true seulement si elle ne l'était pas : deux appareils ouverts ne créent jamais deux paniers) ;
   - crée la fiche client (ou complète son adresse / téléphone / email) et un panier en attente « Commande site » :
     articles retrouvés par SKU dans le stock, prix payés, frais de port, code promo → réduction en %.
   Commande annulée / remboursée sur le site : le panier en attente correspondant est marqué « annulée » (jamais supprimé tout seul).
   Rien n'est déduit du stock ici : Antho vérifie puis fait « 🛒 Envoyer en vente » comme pour tout panier. */
const WooCmd = {
  OK_STATUS: ['processing', 'on-hold'],
  DONE_STATUS: ['completed'],   // terminée sur le site = commande close : jamais importée, et son panier en attente disparaît (Antho 2026-12-09)
  KO_STATUS: ['cancelled', 'refunded', 'failed', 'trash'],
  _busy: false, _started: false, lastRun: 0, lastErr: '',

  _can() { return !!(Store.sb && Store.session && typeof App !== 'undefined' && !App.isViewer && !App.isTeam); },

  start() {
    if (this._started || !this._can()) return;
    this._started = true;
    this.sync();
    try {
      Store.sb.channel('woo-commandes').on('postgres_changes', { event: '*', schema: 'public', table: 'woo_commandes' }, () => this.sync()).subscribe();
    } catch (e) { console.warn('WooCmd realtime', e); }
  },

  /* Lit les commandes non traitées et les transforme en paniers en attente */
  async sync() {
    if (this._busy || !this._can()) return;
    this._busy = true;
    try {
      const { data, error } = await Store.sb.from('woo_commandes').select('id,status,data').eq('traite', false).order('id');
      if (error) { this.lastErr = /does not exist|schema cache/i.test(error.message || '') ? 'table woo_commandes absente (script SQL à lancer)' : error.message; return; }
      this.lastErr = '';
      const added = [], cancelled = [];
      let done = 0;
      for (const row of data || []) {
        const r = await this._handle(row);
        if (r === 'added') added.push(row); else if (r === 'cancelled') cancelled.push(row); else if (r === 'done') done++;
      }
      done += await this._sweepDone();
      this.lastRun = Date.now();
      if (done) setTimeout(() => U.toast(`🌐 ${done} commande${done > 1 ? 's' : ''} déjà terminée${done > 1 ? 's' : ''} sur le site : retirée${done > 1 ? 's' : ''} des commandes en attente.`), 1200);
      if (added.length || cancelled.length || done) {
        Store.save('baskets', 'clients', 'journal');
        if (App.current === 'paniers' || App.current === 'woo') App.rerender();
        if (typeof Notif !== 'undefined' && Notif.refresh) try { Notif.refresh(); } catch (e) {}   // cloche de notifications (design verre, PR #3)
        if (added.length) U.toast(`🌐 ${added.length} commande${added.length > 1 ? 's' : ''} du site reçue${added.length > 1 ? 's' : ''} (Paniers → Commandes du site).`);
        if (cancelled.length) setTimeout(() => U.toast(`🌐 ${cancelled.length} commande${cancelled.length > 1 ? 's' : ''} annulée${cancelled.length > 1 ? 's' : ''} sur le site : panier marqué « annulée ».`, true), added.length ? 2800 : 0);
      }
    } catch (e) { this.lastErr = String(e && e.message || e); console.warn('WooCmd.sync', e); }
    finally { this._busy = false; }
  },

  /* Réserve la commande (traite: false → true). Renvoie true si CET appareil l'a eue. */
  async _claim(id) {
    const { data, error } = await Store.sb.from('woo_commandes').update({ traite: true, traite_at: new Date().toISOString() }).eq('id', id).eq('traite', false).select('id');
    return !error && data && data.length === 1;
  },
  async _release(id) { try { await Store.sb.from('woo_commandes').update({ traite: false, traite_at: null }).eq('id', id); } catch (e) {} },

  /* Retire le panier d'une commande terminée sur le site (elle est close : la garder ferait doublon avec la vente déjà saisie) */
  _dropDone(rec) {
    const i = (Store.state.baskets || []).indexOf(rec); if (i < 0) return false;
    Store.state.baskets.splice(i, 1);
    Store.log('panier', `Commande site n° ${rec.woo.number || rec.woo.id} terminée sur le site — panier retiré (${rec.name})`, { type: 'restoreItem', data: Store.snapshot('baskets', rec) });
    return true;
  },
  /* Paniers déjà importés dont la commande est passée « Terminée » sur le site (ou importés à tort par le rattrapage) : on les retire */
  async _sweepDone() {
    const ids = (Store.state.baskets || []).filter(b => b.woo && b.woo.id).map(b => b.woo.id);
    if (!ids.length) return 0;
    const { data, error } = await Store.sb.from('woo_commandes').select('id').in('id', ids).in('status', this.DONE_STATUS);
    if (error || !data || !data.length) return 0;
    let n = 0;
    data.forEach(r => { const rec = this._recOf(r.id); if (rec && this._dropDone(rec)) n++; });
    return n;
  },

  _recOf(id) { return (Store.state.baskets || []).find(b => b.woo && String(b.woo.id) === String(id)); },

  async _handle(row) {
    const o = row.data || {}, st = row.status || o.status || '';
    const rec = this._recOf(row.id);
    if (this.KO_STATUS.includes(st)) {
      if (!await this._claim(row.id)) return null;
      if (rec && !rec.woo.cancelled) {
        rec.woo.cancelled = st; rec.updated = Date.now();
        rec.note = ('⚠️ Commande ' + (st === 'refunded' ? 'remboursée' : 'annulée') + ' sur le site. ' + (rec.note || '')).trim();
        Store.log('panier', `Commande site n° ${o.number || row.id} ${st === 'refunded' ? 'remboursée' : 'annulée'} — ${rec.name}`);
        return 'cancelled';
      }
      return null;
    }
    if (this.DONE_STATUS.includes(st)) {
      if (!await this._claim(row.id)) return null;     // marquée traitée : plus jamais relue
      return rec && this._dropDone(rec) ? 'done' : null;
    }
    if (!this.OK_STATUS.includes(st)) return null;   // en attente de paiement, brouillon… : on attend sa mise à jour
    if (!await this._claim(row.id)) return null;
    if (rec) return null;                             // déjà importée (commande mise à jour après coup)
    try {
      const made = this.toBasket(o);
      (Store.state.baskets || (Store.state.baskets = [])).push(made.rec);
      Store.log('panier', `Commande site n° ${o.number || row.id} — ${made.rec.name} (${made.rec.items.length} article${made.rec.items.length > 1 ? 's' : ''}${made.missing.length ? ', ' + made.missing.length + ' sans SKU reconnu' : ''})`, { type: 'deleteCreated', data: { domain: 'baskets', id: made.rec.id } });
      return 'added';
    } catch (e) { console.warn('WooCmd import', row.id, e); await this._release(row.id); return null; }
  },

  /* Commande (forme de l'Edge Function) → { rec (panier en attente), client, missing (lignes sans SKU reconnu) }. Pur calcul + fiche client. */
  toBasket(o) {
    const b = o.billing || {}, s = o.shipping || {};
    const first = String(b.first_name || s.first_name || '').trim(), last = String(b.last_name || s.last_name || '').trim();
    const fullName = (first + ' ' + last).trim() || String(b.email || '').trim() || 'Client site n° ' + (o.number || o.id);
    const client = this._client(fullName, o);
    const units = Ventes.units(), bySku = new Map();
    units.forEach(u => { const k = String(u.sku || '').trim().toUpperCase(); if (k && !bySku.has(k)) bySku.set(k, u); });
    const items = [], missing = [];
    (o.items || []).forEach(l => {
      const qty = U.num(l.qty); if (qty <= 0) return;
      const price = Math.round(U.num(l.subtotal || l.total) / qty * 100) / 100;   // prix TTC payé, AVANT code promo (la réduction est appliquée à part)
      const u = bySku.get(String(l.sku || '').trim().toUpperCase());
      if (!u) { missing.push(l); return; }
      items.push(u.kind === 'A'
        ? { kind: 'A', pId: u.pId, vId: '', lotId: '', sku: u.sku, name: u.name, variant: u.label || '', price, qty, coeff: 0, meat: '' }
        : { kind: 'M', pId: u.pId, vId: u.vId, lotId: '', sku: u.sku, name: u.name, variant: u.label || '', price, qty, dluo: '', coeff: 0, meat: u.type || '' });
    });
    const sub = (o.items || []).reduce((a, l) => a + U.num(l.subtotal || l.total), 0);
    const reduction = sub > 0 && U.num(o.discount_total) > 0 ? Math.round(U.num(o.discount_total) / sub * 10000) / 100 : 0;
    const shipLine = (o.shipping_lines || [])[0], pickup = shipLine && /retrait|click|collect|sur place/i.test(shipLine.method || '');
    const notes = [];
    if (missing.length) notes.push('⚠️ Article(s) sans SKU reconnu dans le stock, à ajouter à la main : ' + missing.map(l => `${U.qty(l.qty)}× ${l.name}${l.sku ? ' (SKU ' + l.sku + ')' : ' (sans SKU)'}`).join(', ') + '.');
    if (shipLine && shipLine.method) notes.push('Livraison : ' + shipLine.method + '.');
    if (o.note) notes.push('Note du client : ' + o.note);
    const now = Date.now();
    const rec = {
      id: U.uid(), ts: now, updated: now, dv: Devis.blank(), name: client ? client.name : fullName,
      label: 'Commande site n° ' + (o.number || o.id), note: notes.join(' '), validUntil: '', mode: pickup ? 'clickcollect' : 'livraison', balOn: false,
      items, budget: Math.round(sub * 100) / 100, livraison: Math.round(U.num(o.shipping_total) * 100) / 100, reduction, reductionCode: this._code(o.coupons),
      nbChiens: 1, dropped: [], qtyCap: {},
      woo: { id: o.id, number: String(o.number || o.id), date: o.date || '', total: U.num(o.total), payment: o.payment || '', status: o.status || '', ...this._detailOf(o) }
    };
    return { rec, client, missing };
  },

  /* Code promo à reprendre sur la vente : celui d'un PARTENAIRE s'il y en a un (il déclenche le reversement), sinon les codes tels quels */
  _code(coupons) {
    const list = (coupons || []).filter(Boolean);
    const part = typeof Partners !== 'undefined' ? list.find(c => Partners.byCode(c)) : null;
    return part || list.join(', ');
  },
  /* Ce que la fenêtre « Détail » affiche : la commande telle que passée sur le site (articles avec ou sans SKU reconnu, adresse, livraison) */
  _detailOf(o) {
    const b = o.billing || {}, s = o.shipping || {}, a = (s.address_1 || s.city) ? s : b;
    return {
      lines: (o.items || []).map(l => ({ name: l.name || '', sku: l.sku || '', qty: U.num(l.qty), total: U.num(l.total), subtotal: U.num(l.subtotal) })),
      email: b.email || '', phone: b.phone || s.phone || '',
      addr: { name: ((a.first_name || '') + ' ' + (a.last_name || '')).trim(), company: a.company || '', l1: a.address_1 || '', l2: a.address_2 || '', postcode: a.postcode || '', city: a.city || '', country: a.country || '' },
      method: ((o.shipping_lines || [])[0] || {}).method || '', ship: U.num(o.shipping_total), discount: U.num(o.discount_total), coupons: (o.coupons || []).slice(), note: o.note || ''
    };
  },
  /* 📋 Détail d'une commande du site, sans l'envoyer en vente (Antho 2026-12-09). Les commandes arrivées avant cette fenêtre
     n'ont pas gardé leurs lignes dans le panier : on les relit dans la table woo_commandes. */
  async detail(recId) {
    const rec = (Store.state.baskets || []).find(b => b.id === recId && b.woo); if (!rec) return;
    let w = rec.woo;
    if (!w.lines && Store.sb) {
      try {
        const { data } = await Store.sb.from('woo_commandes').select('data').eq('id', w.id).maybeSingle();
        if (data && data.data) { Object.assign(rec.woo, this._detailOf(data.data)); w = rec.woo; Store.save('baskets'); }
      } catch (e) { console.warn('WooCmd.detail', e); }
    }
    const known = new Set(Ventes.units().map(u => String(u.sku || '').trim().toUpperCase()).filter(Boolean));
    const lines = w.lines || (rec.items || []).map(i => ({ name: i.name + (i.variant ? ' — ' + i.variant : ''), sku: i.sku || '', qty: i.qty, total: U.num(i.price) * U.num(i.qty) }));
    const a = w.addr || {}, client = Clients.find ? Clients.find(rec.name) : null;
    const phone = w.phone || (client && client.phone) || '', email = w.email || (client && client.email) || '';
    const rows = lines.map(l => { const ok = l.sku && known.has(String(l.sku).trim().toUpperCase());
      return `<tr><td class="num"><b>${U.qty(l.qty)}×</b></td><td>${U.esc(l.name)}</td><td class="muted">${l.sku ? U.esc(l.sku) : '—'}</td><td>${ok ? '<span class="badge ok">dans le stock</span>' : `<span class="badge warn" title="Ce produit n'a pas de SKU connu de l'appli : il ne sera pas chargé dans la vente, ajoute-le à la main">${l.sku ? 'SKU inconnu' : 'sans SKU'}</span>`}</td><td class="num">${U.eur(l.total)}</td></tr>`; }).join('');
    const addrTxt = [a.name, a.company, a.l1, a.l2, [a.postcode, a.city].filter(Boolean).join(' '), a.country && a.country !== 'FR' ? a.country : ''].filter(Boolean).map(U.esc).join('<br>');
    const body = `
      <div class="frow" style="gap:16px;flex-wrap:wrap;align-items:flex-start;">
        <div style="flex:1;min-width:220px;">
          <div class="muted" style="font-size:.8rem;font-weight:700;">CLIENT</div>
          <div style="font-size:1.05rem;font-weight:700;">${U.esc(Clients.show ? Clients.show(rec.name) : rec.name)}</div>
          ${phone ? `<div>📞 <a href="tel:${U.esc(phone)}">${U.esc(phone)}</a></div>` : ''}${email ? `<div>✉️ <a href="mailto:${U.esc(email)}">${U.esc(email)}</a></div>` : ''}
        </div>
        <div style="flex:1;min-width:220px;">
          <div class="muted" style="font-size:.8rem;font-weight:700;">${rec.mode === 'clickcollect' ? 'RETRAIT' : 'LIVRAISON'}${w.method ? ' · ' + U.esc(w.method) : ''}</div>
          <div>${addrTxt || '<span class="muted">Adresse non transmise</span>'}</div>
        </div>
        <div style="min-width:160px;">
          <div class="muted" style="font-size:.8rem;font-weight:700;">COMMANDE N° ${U.esc(w.number || '')}</div>
          <div>${w.date ? U.frDateTime(new Date(w.date).getTime()) : ''}</div>
          <div class="muted">${U.esc(w.payment || '')}</div>
        </div>
      </div>
      <div class="table-wrap mt"><table><thead><tr><th class="num">Qté</th><th>Produit</th><th>SKU</th><th></th><th class="num">Total</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="muted">Aucun article transmis</td></tr>'}</tbody></table></div>
      <div style="text-align:right;margin-top:8px;line-height:1.7;">
        ${U.num(w.discount) > 0 ? `<div>Code promo ${U.esc((w.coupons || []).join(', ') || rec.reductionCode || '')} : <b>−${U.eur(w.discount)}</b></div>` : ''}
        <div>Port : <b>${U.eur(U.num(w.ship ?? rec.livraison))}</b></div>
        <div style="font-size:1.15rem;">Total payé : <b>${U.eur(U.num(w.total))}</b></div>
      </div>
      ${w.note ? `<p class="mt" style="margin-bottom:0;">📝 <i>${U.esc(w.note)}</i></p>` : ''}
      ${w.cancelled ? `<p class="warn-txt mt mb0">⚠️ Commande ${w.cancelled === 'refunded' ? 'remboursée' : 'annulée'} sur le site.</p>` : ''}`;
    U.modal({ title: '🛍️ Commande du site n° ' + U.esc(w.number || ''), body, wide: true, okLabel: '🛒 Envoyer en vente', hideOk: !!w.cancelled || App.isTeam,
      onOk: () => { U.closeModal(); setTimeout(() => Paniers.sendToSale(rec.id), 50); } });
  },

  /* Fiche client : retrouvée par email, puis téléphone, puis nom ; créée sinon. Adresse / téléphone / email complétés s'ils sont vides (jamais écrasés). */
  _client(name, o) {
    const b = o.billing || {}, s = o.shipping || {};
    const email = String(b.email || '').trim().toLowerCase(), phone = this._tel(b.phone || s.phone);
    const list = Clients.list();
    let c = (email && list.find(x => String(x.email || '').trim().toLowerCase() === email))
      || (phone && list.find(x => this._tel(x.phone) === phone))
      || Clients.find(name);
    if (!c) { c = Clients._new(name); list.push(c); }
    const a = (s.address_1 || s.city) ? s : b;   // adresse de LIVRAISON d'abord
    const fill = (k, v) => { v = String(v || '').trim(); if (v && !String(c[k] || '').trim()) c[k] = v; };
    fill('email', b.email); fill('phone', b.phone || s.phone);
    fill('address', [a.address_1, a.address_2].filter(x => String(x || '').trim()).join(', '));
    fill('postcode', a.postcode); fill('city', a.city); fill('country', a.country && a.country !== 'FR' ? a.country : '');
    return c;
  },
  _tel(v) { let d = String(v || '').replace(/\D/g, ''); if (d.startsWith('33') && d.length === 11) d = '0' + d.slice(2); return d.length >= 9 ? d : ''; },

  /* Bouton « Rattraper » : relit les commandes des 30 derniers jours sur le site (l'Edge Function utilise la clé API en lecture) */
  async rattraper() {
    if (!this._can()) { U.toast('Disponible en mode nuage, compte administrateur.', true); return; }
    U.toast('Lecture des commandes du site…');
    try {
      const { data, error } = await Store.sb.functions.invoke('woo-commandes', { body: { action: 'rattraper', jours: 30 } });
      if (error || !data || !data.ok) { U.toast('Rattrapage impossible : ' + ((data && data.error) || (error && error.message) || 'erreur inconnue'), true); return; }
      await this.sync();
      U.toast(`Site relu : ${data.n} commande${data.n > 1 ? 's' : ''} des 30 derniers jours vérifiée${data.n > 1 ? 's' : ''}.`);
    } catch (e) { U.toast('Rattrapage impossible : ' + (e.message || e), true); }
  },

  /* Vente d'une commande du site validée dans l'appli → proposer de la passer « Terminée » sur WooCommerce (Antho 2026-12-09).
     Toujours une question : WooCommerce envoie au client l'email « commande terminée ». Attend qu'aucune autre fenêtre ne soit ouverte. */
  askComplete(id, number) {
    if (!this._can()) return;
    const tryAsk = async () => {
      if (document.getElementById('askBg') || document.getElementById('modalBg')) { setTimeout(tryAsk, 700); return; }
      const ok = await U.ask({ title: '🌐 Commande terminée sur le site ?', okLabel: 'Oui, passer en « Terminée »', cancelLabel: 'Non, laisser',
        html: `<p style="margin:0 0 8px;">Passer la commande <b>n° ${U.esc(number || id)}</b> en <b>Terminée</b> sur WooCommerce ?</p><p class="muted" style="margin:0;font-size:.85rem;">WooCommerce envoie alors au client son email « commande terminée ». Tu peux aussi le faire plus tard depuis le site.</p>` });
      if (ok) this.complete(id, number);
    };
    setTimeout(tryAsk, 400);
  },
  async complete(id, number) {
    try {
      const { data, error } = await Store.sb.functions.invoke('woo-commandes', { body: { action: 'terminer', id } });
      if (error || !data || !data.ok) throw new Error((data && data.error) || (error && error.message) || 'erreur inconnue');
      U.toast(data.already ? `Commande n° ${number || id} déjà terminée sur le site.` : `✓ Commande n° ${number || id} passée en « Terminée » sur le site.`);
    } catch (e) { U.toast(`Commande n° ${number || id} non modifiée sur le site : ${e.message || e}`, true); }
  },

  /* Petit encart pour la page Synchro */
  card() {
    if (!Store.sb) return '';
    const n = (Store.state.baskets || []).filter(b => b.woo && !b.woo.cancelled).length;
    return `<div class="card" style="margin-bottom:16px;">
      <h2>🛍️ Commandes du site → paniers en attente</h2>
      <p class="muted" style="margin-top:0;">Chaque commande payée sur le site arrive toute seule dans <b>Paniers → Commandes du site</b> (client, adresse, articles par SKU, port, code promo). ${n ? `<b>${n}</b> en attente actuellement.` : ''}</p>
      ${this.lastErr ? `<p class="warn-txt">⚠️ Liaison indisponible : ${U.esc(this.lastErr)}.</p>` : this.lastRun ? `<p class="muted">Dernière vérification : ${U.frDateTime(this.lastRun)}.</p>` : ''}
      <div class="frow" style="gap:8px;flex-wrap:wrap;">
        <button class="btn-ghost btn-sm fit" onclick="WooCmd.sync().then(() => App.rerender())">↻ Vérifier maintenant</button>
        <button class="btn-ghost btn-sm fit" onclick="WooCmd.rattraper()" title="Relit les commandes des 30 derniers jours sur le site, au cas où une notification se serait perdue">⏮ Rattraper les 30 derniers jours</button>
        <button class="btn-cta btn-sm fit" onclick="App.go('paniers')">Voir les paniers en attente</button>
      </div>
      <h2 style="margin-top:18px;">📦 Stock de l'appli → site</h2>
      <p class="muted" style="margin:0 0 6px;">Après chaque vente directe ou retour d'événement :</p>
      ${U.seg(Woo.STOCK_MODES.map(([k, l]) => ({ l, on: Woo.stockMode() === k, js: `Woo.setStockMode('${k}')` })), { label: 'Stock du site après une vente' })}
      <p class="muted help mb0" style="margin-top:4px;">Le site retrouve chaque produit par son <b>SKU</b> et reçoit le stock de l'appli, moins les articles des commandes du site pas encore validées. Les ventes en ligne n'envoient rien : le site a déjà retiré son stock. Bouton <b>« 🌐 Envoyer le stock au site »</b> plus bas pour tout renvoyer d'un coup.</p>
      ${Woo.lastPush ? (Woo.lastPush.err ? `<p class="warn-txt mb0">⚠️ Dernier envoi échoué (${U.frDateTime(Woo.lastPush.at)}) : ${U.esc(Woo.lastPush.err)}.</p>` : `<p class="muted mb0">Dernier envoi : ${U.frDateTime(Woo.lastPush.at)} — ${Woo.lastPush.updated.length} modifié(s), ${Woo.lastPush.unchanged.length} déjà juste(s)${Woo.lastPush.notFound.length ? `, ${Woo.lastPush.notFound.length} SKU introuvable(s) : ${U.esc(Woo.lastPush.notFound.join(', '))}` : ''}.</p>`) : ''}
      </div>`;
  }
};
