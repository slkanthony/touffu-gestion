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
      this._touched = [];   // articles des commandes reçues / annulées : stock partagé à renvoyer au site (2026-12-15)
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
      if (typeof Avoirs !== 'undefined') await Avoirs.fromSite();   // avoirs dépensés (ou rendus) par les commandes du site
      if (typeof Gaspi !== 'undefined') Gaspi.tick();   // anti-gaspi épuisé ou date passée : la fiche quitte le site
      if (this._touched.length && typeof Woo !== 'undefined' && Woo.trackSiteOrder) Woo.trackSiteOrder(this._touched);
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
      if (typeof Gaspi !== 'undefined') Gaspi.record(row.id, [], true);
      if (rec && !rec.woo.cancelled) {
        rec.woo.cancelled = st; rec.updated = Date.now();
        rec.note = ('⚠️ Commande ' + (st === 'refunded' ? 'remboursée' : 'annulée') + ' sur le site. ' + (rec.note || '')).trim();
        Store.log('panier', `Commande site n° ${o.number || row.id} ${st === 'refunded' ? 'remboursée' : 'annulée'} — ${rec.name}`);
        (this._touched || []).push(...(rec.items || []));
        return 'cancelled';
      }
      return null;
    }
    if (this.DONE_STATUS.includes(st)) {
      if (!await this._claim(row.id)) return null;     // marquée traitée : plus jamais relue
      if (typeof Gaspi !== 'undefined') Gaspi.record(row.id, o.items);
      return rec && this._dropDone(rec) ? 'done' : null;
    }
    if (!this.OK_STATUS.includes(st)) return null;   // en attente de paiement, brouillon… : on attend sa mise à jour
    if (!await this._claim(row.id)) return null;
    if (rec) return null;                             // déjà importée (commande mise à jour après coup)
    try {
      const made = this.toBasket(o);
      (Store.state.baskets || (Store.state.baskets = [])).push(made.rec);
      if (typeof Gaspi !== 'undefined') Gaspi.record(row.id, o.items);
      (this._touched || []).push(...(made.rec.items || []));
      Store.log('panier', `Commande site n° ${o.number || row.id} — ${made.rec.name} (${made.rec.items.length} article${made.rec.items.length > 1 ? 's' : ''}${made.missing.length ? ', ' + made.missing.length + ' sans SKU reconnu' : ''})`, { type: 'deleteCreated', data: { domain: 'baskets', id: made.rec.id } });
      return 'added';
    } catch (e) { console.warn('WooCmd import', row.id, e); await this._release(row.id); return null; }
  },

  /* Commande (forme de l'Edge Function) → { rec (panier en attente), client, missing (lignes sans SKU reconnu) }. Pur calcul + fiche client.
     Chaque ligne du site est rangée (2026-12-09) : article du stock (par SKU, sinon par l'association mémorisée — voir link()), panier personnalisé
     à composer (SKU déclaré dans les réglages — voir paniersCfg()), ou « sans SKU reconnu » (à associer d'un clic dans le détail). */
  toBasket(o) {
    const b = o.billing || {}, s = o.shipping || {};
    const first = String(b.first_name || s.first_name || '').trim(), last = String(b.last_name || s.last_name || '').trim();
    const fullName = (first + ' ' + last).trim() || String(b.email || '').trim() || 'Client site n° ' + (o.number || o.id);
    const client = this._client(fullName, o);
    const sub = (o.items || []).reduce((a, l) => a + U.num(l.subtotal || l.total), 0);
    const avoir = typeof Avoirs !== 'undefined' ? Avoirs.ofOrder(o) : 0, disc = Math.max(0, U.num(o.discount_total) - avoir);   // l'avoir est un paiement, pas une réduction (2026-12-29)
    const reduction = sub > 0 && disc > 0.005 ? Math.round(disc / sub * 10000) / 100 : 0;
    const shipLine = (o.shipping_lines || [])[0], pickup = shipLine && /retrait|click|collect|sur place/i.test(shipLine.method || '');
    const now = Date.now();
    const rec = {
      id: U.uid(), ts: now, updated: now, dv: Devis.blank(), name: client ? client.name : fullName,
      label: 'Commande site n° ' + (o.number || o.id), note: '', validUntil: '', mode: pickup ? 'clickcollect' : 'livraison', balOn: false,
      items: [], budget: Math.round(sub * 100) / 100, livraison: Math.round(U.num(o.shipping_total) * 100) / 100, reduction, reductionCode: this._code(o.coupons),
      nbChiens: 1, dropped: [], qtyCap: {},
      woo: { id: o.id, number: String(o.number || o.id), date: o.date || '', total: U.num(o.total), payment: o.payment || '', status: o.status || '', v: 2, ...(avoir ? { avoir } : {}), ...this._detailOf(o) }
    };
    this.applyLines(rec);
    const notes = [this._missingNote(rec), this._panierNote(rec)].filter(Boolean);
    if (shipLine && shipLine.method) notes.push('Livraison : ' + shipLine.method + '.');
    if (o.note) notes.push('Note du client : ' + o.note);
    rec.note = notes.join(' ');
    if (client) this.fillDogs(client, rec);
    return { rec, client, missing: this.missingLines(rec).map(i => (o.items || [])[i]) };
  },

  /* ---------- 🐕 Panier sur mesure : réponses du questionnaire → fiche du chien (Antho 2026-12-17, « tout automatique ») ----------
     Chaque bloc de réponses (celles de la commande, puis celles de chaque article) qui parle du chien (race, naissance ou poids)
     remplit les cases VIDES d'un chien du client — jamais écrasées. Chien : même nom, sinon même race, sinon le seul chien, sinon un nouveau chien.
     Les réponses sans case (solitude, déjà mastiqué…) vont dans la note du chien, une fois par commande. Renvoie les noms des chiens complétés. */
  _Q: [
    ['name', /^(nom|prenom)\b.*(poilu|chien|toutou|loulou)|^(nom|prenom) du chien/],
    ['breed', /\brace\b/],
    ['birth', /naissance|\bne le\b|\bnee? le\b/],
    ['weight', /\bpoids\b/],
    ['allergies', /allerg|intoleran/],
    ['chew', /destruct|destructeur/],
    ['hair', /\bpoils?\b/],
    ['odor', /odeur/],
    ['fat', /\bgras\b/]
  ],
  _qKind(k) { const n = this._nk(k); const q = this._Q.find(([, re]) => re.test(n)); return q ? q[0] : ''; },
  _yes(v) { const n = this._nk(v); return /^(oui|yes|o)\b/.test(n) ? true : /^(non|no|n)\b/.test(n) ? false : null; },
  _isoDate(v) {
    const t = String(v || '').trim();
    let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    m = t.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    m = t.match(/^(\d{1,2})[\/.\-](\d{4})$/); if (m) return `${m[2]}-${m[1].padStart(2, '0')}-01`;
    m = t.match(/^(\d{4})$/); if (m) return `${m[1]}-01-01`;
    return '';
  },
  /* Texte de race (« Croisé berger australien x border collie ») → identifiants de la liste des races */
  _breedIds(txt) {
    const all = Races.list().map(r => ({ id: r.id, n: this._nk(r.name) }));
    const parts = this._nk(txt).replace(/\bcroisee?s?\b/g, ' , ').split(/\s+x\s+|\s*,\s*|\s+et\s+|\s+avec\s+/).map(x => x.trim()).filter(x => x.length >= 3);
    const ids = [];
    parts.forEach(p => {
      const r = all.find(x => x.n === p)
        || all.filter(x => x.n.startsWith(p + ' ')).sort((a, b) => a.n.length - b.n.length)[0]
        || all.filter(x => (' ' + p + ' ').includes(' ' + x.n + ' ')).sort((a, b) => b.n.length - a.n.length)[0];
      if (r && !ids.includes(r.id)) ids.push(r.id);
    });
    return ids;
  },
  fillDogs(client, rec) {
    if (!client || !rec || !rec.woo || typeof Races === 'undefined') return [];
    const w = rec.woo, blocks = [w.meta || [], ...(w.lines || []).map(l => l.meta || [])], done = [], num = String(w.number || w.id || '');
    blocks.forEach(meta => {
      const a = {}, extra = [];
      meta.forEach(x => { const k = this._qKind(x.k); if (k && !(k in a)) a[k] = String(x.v || '').trim(); else if (!k && this._yes(x.v) !== null && /\?\s*$/.test(x.k)) extra.push(x); });
      if (!a.breed && !a.birth && !a.weight) return;   // pas un questionnaire sur le chien
      client.dogs = Array.isArray(client.dogs) ? client.dogs : [];
      const ids = a.breed ? this._breedIds(a.breed) : [];
      const nm = this._nk(a.name);
      let d = (nm && client.dogs.find(x => this._nk(x.name) === nm))
        || (!nm && ids.length && client.dogs.find(x => { const o = Races.ofDog(x).map(r => r.id); return o.length && ids.every(i => o.includes(i)); }))
        || (!nm && client.dogs.length === 1 && (!ids.length || !Races.ofDog(client.dogs[0]).length) ? client.dogs[0] : null);
      if (!d) {
        d = { id: U.uid(), name: '', breed: '', breeds: [], birth: '', gabarit: '', chew: '', meats: {}, allergies: '', health: '', food: '', hair: '', odor: '', fat: '', energy: '', glouton: '', choke: '', teeth: '', body: '', liked: '', note: '' };
        client.dogs.push(d);
      }
      const empty = k => !String(d[k] == null ? '' : d[k]).trim(), got = [];
      const set = (k, v, lbl) => { if (v !== '' && v != null && empty(k)) { d[k] = v; got.push(lbl); } };
      set('name', a.name, 'nom');
      if (a.breed && !Races.ofDog(d).length && empty('breed')) {
        if (ids.length) { d.breeds = ids; const pf = Races.profile(d); d.breed = pf ? pf.names.join(' × ') : a.breed; } else d.breed = a.breed;
        got.push('race');
      }
      set('birth', this._isoDate(a.birth), 'naissance');
      const kg = a.weight ? U.num(String(a.weight).replace(',', '.').replace(/[^\d.]/g, '')) : 0;
      if (kg > 0 && kg < 150) set('weight', kg, 'poids');
      const gab = kg > 0 ? (kg < 10 ? 'petit' : kg < 25 ? 'moyen' : 'grand') : ((Races.profile(d) || {}).gabarit || '');
      set('gabarit', gab, 'gabarit');
      if (a.allergies && !/^(aucune?s?|non|rien|pas d|ras|neant|0)\b/.test(this._nk(a.allergies))) set('allergies', a.allergies, 'allergies');
      if (a.chew && this._yes(a.chew) === true) set('chew', 'gros', 'mâcheur');
      ['hair', 'odor', 'fat'].forEach(k => {
        if (!a[k]) return;
        const y = this._yes(a[k]); if (y === null) return;
        const q = meta.find(x => this._qKind(x.k) === k), bad = /derang|gene|pas aime|deteste/.test(this._nk(q && q.k));   // « … te dérangent-ils ? » : oui = ça le dérange
        set(k, (bad ? !y : y) ? 'ok' : 'non', k === 'hair' ? 'poils' : k === 'odor' ? 'odeurs' : 'gras');
      });
      const tag = 'Questionnaire commande n° ' + num;
      if (extra.length && !String(d.note || '').includes(tag)) {
        d.note = [String(d.note || '').trim(), tag + ' : ' + extra.map(x => x.k.replace(/\s*\?\s*$/, '') + ' ' + this._nk(x.v)).join(' · ')].filter(Boolean).join('\n');
        got.push('note');
      }
      if (got.length) done.push(`${d.name || 'son chien'} (${got.join(', ')})`);
    });
    if (done.length) {
      const msg = '🐕 Fiche de ' + done.join(', ') + ' complétée depuis le questionnaire.';
      if (!String(rec.note || '').includes(msg)) rec.note = [String(rec.note || '').trim(), msg].filter(Boolean).join(' ');
    }
    return done;
  },

  /* ---------- Lignes de la commande : stock, panier personnalisé, ou à associer (Antho 2026-12-09) ---------- */
  _nk(s) { return U.normSearch(String(s || '')).replace(/[^a-z0-9]+/g, ' ').trim(); },
  _skuKey(v) { return String(v || '').trim().toUpperCase(); },
  _unitsBy() {
    const units = Ventes.units(), bySku = new Map(), byKey = new Map();
    units.forEach(u => { const k = this._skuKey(u.sku); if (k && !bySku.has(k)) bySku.set(k, u); byKey.set(u.key, u); });
    return { bySku, byKey };
  },
  /* Associations mémorisées : { 'sku:ABC' | 'nom:panier de noel' : clé d'article du stock ('M|pId|vId' ou 'A|pId') } */
  links() { const S = Store.state.settings || {}; return S.wooLinks && typeof S.wooLinks === 'object' ? S.wooLinks : {}; },
  _linkKeys(l) { const k = [], sku = this._skuKey(l.sku), nk = this._nk(l.name); if (sku) k.push('sku:' + sku); if (nk) k.push('nom:' + nk); return k; },
  /* Article du stock d'une ligne du site : par son SKU, sinon par une association mémorisée (SKU du site d'abord, puis nom) */
  unitOf(l, by) {
    by = by || this._unitsBy();
    const u = by.bySku.get(this._skuKey(l.sku)); if (u) return u;
    const L = this.links();
    for (const k of this._linkKeys(l)) if (L[k] && by.byKey.get(L[k])) return by.byKey.get(L[k]);
    return null;
  },
  /* Paniers personnalisés vendus sur le site : [{ id, sku, name, budget }] (SKU fixe sur WooCommerce, contenu composé à la main) */
  paniersCfg() { const S = Store.state.settings || {}; return Array.isArray(S.wooPaniers) ? S.wooPaniers : []; },
  panierCfgOf(l) { const k = this._skuKey(l.sku); return k ? this.paniersCfg().find(c => this._skuKey(c.sku) === k) || null : null; },
  _item(u, price, qty) {
    return u.kind === 'A'
      ? { kind: 'A', pId: u.pId, vId: '', lotId: '', sku: u.sku, name: u.name, variant: u.label || '', price, qty, coeff: 0, meat: '' }
      : { kind: 'M', pId: u.pId, vId: u.vId, lotId: '', sku: u.sku, name: u.name, variant: u.label || '', price, qty, dluo: '', coeff: 0, meat: u.type || '' };
  },
  _unitPrice(l) { const q = U.num(l.qty); return q > 0 ? Math.round(U.num(l.subtotal || l.total) / q * 100) / 100 : 0; },   // prix TTC payé, AVANT code promo (la réduction est appliquée à part)
  /* Range chaque ligne pas encore traitée de la commande : article du stock → ajouté au panier ; panier personnalisé → « à composer ».
     Commandes importées avant 2026-12-09 (sans v: 2) : une ligne dont le SKU est connu y est déjà. Renvoie le nombre de lignes rangées. */
  applyLines(rec, by) {
    const w = rec.woo; if (!w || !Array.isArray(w.lines)) return 0;
    by = by || this._unitsBy();
    let n = 0;
    w.lines.forEach((l, i) => {
      if (l.ok || l.linked || l.panier || U.num(l.qty) <= 0) return;
      if (w.v !== 2 && by.bySku.has(this._skuKey(l.sku))) { l.ok = true; return; }
      const cfg = this.panierCfgOf(l);
      if (cfg) {
        l.panier = true; w.paniers = w.paniers || [];
        for (let k = 0; k < U.num(l.qty); k++) w.paniers.push({ id: U.uid(), line: i, label: cfg.name || l.name, sku: cfg.sku, budget: U.num(cfg.budget) || this._unitPrice(l), paid: this._unitPrice(l), done: null });
        n++; return;
      }
      // Fiche anti-gaspi : l'article du stock est connu, et son lot aussi (celui choisi au lancement)
      const ag = typeof Gaspi !== 'undefined' && Gaspi.of(l), au = ag && by.byKey.get('M|' + ag.pId + '|' + ag.vId);
      if (au) {
        rec.items.push(Object.assign(this._item(au, this._unitPrice(l), U.num(l.qty)), { wooLine: i, lotId: ag.lId, lotNumber: ag.lot, dluo: ag.dluo, gaspi: ag.id }));
        l.linked = au.key; n++; return;
      }
      const u = this.unitOf(l, by); if (!u) return;
      rec.items.push(Object.assign(this._item(u, this._unitPrice(l), U.num(l.qty)), { wooLine: i }));
      if (by.bySku.has(this._skuKey(l.sku)) && by.bySku.get(this._skuKey(l.sku)) === u) l.ok = true; else l.linked = u.key;
      n++;
    });
    return n;
  },
  /* Groupe de préparation d'une ligne du site (i = son rang dans la commande ; -1 = ligne reprise du panier) */
  lineGroup(rec, l, i, by) {
    if (l.panier) return 'Paniers personnalisés';
    by = by || this._unitsBy();
    const it = i >= 0 ? (rec.items || []).find(x => x.wooLine === i) : (rec.items || []).find(x => x.name && l.name.startsWith(x.name) && (x.sku || '') === l.sku);
    const u = it || this.unitOf(l, by);
    return u ? Stock.meatGroup(u.kind || 'M', u.pId) : 'Non reconnus';
  },
  missingLines(rec) { const w = rec.woo || {}; return (w.lines || []).map((l, i) => (!l.ok && !l.linked && !l.panier && U.num(l.qty) > 0 ? i : -1)).filter(i => i >= 0); },
  pendingPaniers(rec) { return ((rec.woo || {}).paniers || []).filter(p => !p.done); },
  /* Montants de la commande, TTC tels que payés : total, dont frais d'envoi, et produits sans frais d'envoi (après code promo) */
  amounts(rec) {
    const w = rec.woo || {}, total = U.num(w.total) || U.num(rec.budget) + U.num(rec.livraison);
    const ship = w.ship != null ? U.num(w.ship) : U.num(rec.livraison);
    return { total, ship, produits: Math.max(0, Math.round((total - ship + U.num(w.avoir)) * 100) / 100) };
  },
  _missingNote(rec) {
    const m = this.missingLines(rec).map(i => rec.woo.lines[i]);
    return m.length ? '⚠️ Article(s) sans SKU reconnu dans le stock, à ajouter à la main : ' + m.map(l => `${U.qty(l.qty)}× ${l.name}${l.sku ? ' (SKU ' + l.sku + ')' : ' (sans SKU)'}`).join(', ') + '.' : '';
  },
  _panierNote(rec) {
    const p = this.pendingPaniers(rec);
    return p.length ? '🧺 Panier(s) à composer : ' + p.map(x => `${x.label} (${U.eur(x.budget)})`).join(', ') + '.' : '';
  },
  /* Remet à jour les deux avertissements en tête de la note (le reste — livraison, note du client — est gardé tel quel) */
  _refreshNote(rec) {
    const rest = String(rec.note || '').replace(/(⚠️ Article\(s\) sans SKU reconnu[^:]*|🧺 Panier\(s\) à composer) : .*?\.(?=\s(?:⚠️ Article|🧺 Panier|Livraison :|Note du client :)|\s*$)/g, '').replace(/\s+/g, ' ').trim();
    rec.note = [this._missingNote(rec), this._panierNote(rec), rest].filter(Boolean).join(' ');
  },
  /* Range les lignes de toutes les commandes du site ouvertes (après une association ou un nouveau panier déclaré). Renvoie les paniers touchés. */
  applyAll() {
    const by = this._unitsBy(), hit = [];
    (Store.state.baskets || []).forEach(rec => {
      if (!rec.woo || rec.woo.cancelled) return;
      if (this.applyLines(rec, by)) { this._refreshNote(rec); rec.updated = Date.now(); hit.push(rec); }
    });
    return hit;
  },

  /* 🔗 Associer une ligne « sans SKU » à un article du stock : chercher un article ou taper un SKU. Mémorisé pour les prochaines commandes. */
  _pk: null,
  linkLine(recId, i) {
    const rec = (Store.state.baskets || []).find(b => b.id === recId && b.woo), l = rec && rec.woo.lines && rec.woo.lines[i];
    if (!l) return;
    if (App.isTeam || App.isViewer) { U.toast('Seul le compte administrateur peut associer un produit du site.', true); return; }
    this._pk = { recId, i, q: '' };
    const body = `
      <p style="margin:0 0 10px;">Produit du site : <b>${U.esc(l.name)}</b>${l.sku ? ` <span class="badge warn">SKU ${U.esc(l.sku)}</span>` : ' <span class="badge warn">sans SKU</span>'}</p>
      <div class="fg"><label>Chercher l'article du stock (nom, variante ou SKU)</label>
        <input id="wl_q" type="text" autocomplete="off" placeholder="ex. oreille de boeuf, MUS-1…" oninput="WooCmd._pkSearch(this.value)"></div>
      <div id="wl_res" class="wl-res"></div>
      <p class="muted help mb0" style="margin-top:10px;">L'association est retenue : les prochaines commandes avec ce produit${l.sku ? ' (même SKU ou même nom)' : ' (même nom)'} seront rangées toutes seules. Tu peux la retirer dans <b>Paniers → Commandes du site → Produits associés au stock</b>.</p>`;
    U.modal({ title: U.icon('link') + ' Associer à un article du stock', body, hideOk: true, onCancel: () => setTimeout(() => this.detail(recId), 50) });
    this._pkSearch('');
    setTimeout(() => { const q = document.getElementById('wl_q'); if (q) q.focus(); }, 30);
  },
  _pkSearch(q) {
    if (!this._pk) return;
    this._pk.q = q = String(q || '').trim();
    const box = document.getElementById('wl_res'); if (!box) return;
    const units = Ventes.units(), skuHit = q && units.find(u => this._skuKey(u.sku) === this._skuKey(q));
    const list = q ? U.rank(units, q, u => u.name + ' ' + (u.label || '') + ' ' + (u.sku || '')).slice(0, 30) : [];
    if (skuHit && !list.includes(skuHit)) list.unshift(skuHit);
    box.innerHTML = !q ? '<p class="muted" style="margin:6px 2px;">Tape quelques lettres du nom, ou le SKU exact.</p>'
      : list.length ? list.map(u => `<button type="button" class="wl-row" onclick="WooCmd._pkPick('${U.esc(u.key)}')"><span><b>${U.esc(u.name)}</b> <span class="muted">${U.esc(u.label || '')}</span></span><span class="muted num">${u.sku ? U.esc(u.sku) + ' · ' : ''}stock ${U.qty(U.num(u.availG) + U.num(u.availE))}</span></button>`).join('')
      : '<p class="muted" style="margin:6px 2px;">Aucun article ne correspond.</p>';
  },
  _pkPick(key) {
    const pk = this._pk; if (!pk) return;
    const rec = (Store.state.baskets || []).find(b => b.id === pk.recId && b.woo), l = rec && rec.woo.lines[pk.i];
    const u = Ventes.units().find(x => x.key === key); if (!l || !u) return;
    const r = this.link(l, key);
    this._pk = null; U.closeModal();
    U.toast(`${U.icon('link')} « ${l.name} » associé à ${u.name}${u.label ? ' ' + u.label : ''}${r.length > 1 ? ` — ${r.length} commandes mises à jour` : ''}. Retenu pour les prochaines commandes.`.replace(/<[^>]*>/g, '').trim(), false, r.entry && r.entry.id);
    if (App.current === 'paniers') App.rerender();
    setTimeout(() => this.detail(rec.id), 50);
  },
  /* Mémorise l'association (réglages) et range aussitôt cette ligne dans toutes les commandes ouvertes. Renvoie les paniers touchés (+ .entry du journal). */
  link(l, unitKey) {
    const S = Store.state.settings, L = Object.assign({}, this.links());
    this._linkKeys(l).forEach(k => { L[k] = unitKey; });
    S.wooLinks = L;
    const hit = this.applyAll();
    const u = this._unitsBy().byKey.get(unitKey);
    const entry = Store.log('panier', `Produit du site « ${l.name} » associé à ${u ? u.name + (u.label ? ' ' + u.label : '') : unitKey}${hit.length ? ` (${hit.length} commande${hit.length > 1 ? 's' : ''} du site mise${hit.length > 1 ? 's' : ''} à jour)` : ''}`);
    Store.save('settings', 'baskets', 'journal');
    hit.entry = entry;
    return hit;
  },
  unlink(k) {
    const L = Object.assign({}, this.links()); if (!(k in L)) return;
    delete L[k]; Store.state.settings.wooLinks = L; Store.save('settings');
    this._cfgRender();
  },

  /* ---------- 🧺 Panier personnalisé vendu sur le site → composé dans le générateur, puis rattaché à la commande ---------- */
  compose(recId, pid) {
    const rec = (Store.state.baskets || []).find(b => b.id === recId && b.woo), p = rec && (rec.woo.paniers || []).find(x => x.id === pid);
    if (!p) return;
    const go = () => {
      U.closeModal();
      if (App.current !== 'paniers') App.go('paniers');   // d'abord : la page recharge ses réglages et son brouillon, puis on prépare le panier
      const prev = Paniers._wooLink ? Paniers._wooLink.prev : { kind: Paniers.kind, budget: Paniers.budget };
      Paniers._wooLink = { recId, pid, prev, budget: U.num(p.budget) };
      Paniers.resetWork();   // garde le type « Commande site » et le budget du panier (voir Paniers.resetWork)
      const again = rec.items.filter(it => it.wooPanier === pid);
      if (again.length) Paniers.basket = JSON.parse(JSON.stringify(again)).map(it => { it.price = U.num(it.price0 || it.price); delete it.price0; delete it.wooPanier; return it; });   // recomposer : on repart du panier déjà fait, aux prix du stock
      Paniers.setClient(rec.name);   // fiche client : viandes évitées, allergies… (redessine la page)
      // déjà payé sur le site : pas de réduction habituelle du client sur ce panier
      if (Paniers.reduction) { Paniers.reduction = 0; Paniers.reductionCode = ''; Paniers._redAuto = false; Paniers.render(); }
      window.scrollTo({ top: 0, behavior: 'smooth' });
      U.toast(again.length ? 'Panier rechargé : modifie-le puis « Valider pour la commande ».' : `Budget ${U.eur(p.budget)} prêt : « Générer le panier », puis « Valider pour la commande ».`);
    };
    if (Paniers.basket.length && !(Paniers._wooLink && Paniers._wooLink.pid === pid)) {
      U.confirm('Le panier en cours de composition sera remplacé. Continuer ?', { okLabel: 'Remplacer' }).then(ok => { if (ok) go(); });
    } else go();
  },
  /* Le panier composé est rattaché à la commande : ses articles rejoignent ceux de la commande (l'envoi en vente les sortira du stock).
     Leurs prix sont ramenés au prorata pour que le panier vaille exactement ce que le client a payé (le ticket = le montant encaissé). */
  composedItems(basket, paid, pid) {
    const items = JSON.parse(JSON.stringify(basket || [])).filter(it => U.num(it.qty) > 0);
    const tot = items.reduce((a, it) => a + U.num(it.price) * U.num(it.qty), 0);
    const f = tot > 0 && U.num(paid) > 0 ? U.num(paid) / tot : 1;
    items.forEach(it => { it.price0 = U.num(it.price); it.price = Math.round(U.num(it.price) * f * 100) / 100; it.wooPanier = pid; delete it.locked; });
    // l'arrondi au centime peut laisser quelques centimes d'écart : corrigés sur une ligne de quantité 1 si possible
    const diff = Math.round((U.num(paid) - items.reduce((a, it) => a + it.price * U.num(it.qty), 0)) * 100) / 100;
    const one = items.find(it => U.num(it.qty) === 1);
    if (f !== 1 && diff && one) one.price = Math.round((one.price + diff) * 100) / 100;
    return items;
  },
  attachComposed() {
    const lk = Paniers._wooLink; if (!lk) return;
    const rec = (Store.state.baskets || []).find(b => b.id === lk.recId && b.woo), p = rec && (rec.woo.paniers || []).find(x => x.id === lk.pid);
    if (!p) { U.toast('Cette commande du site n\'est plus en attente.', true); this.cancelCompose(); return; }
    if (!Paniers.basket.length) { U.toast('Le panier est vide : génère-le ou ajoute des produits.', true); return; }
    const snap = Store.snapshot('baskets', rec);
    const items = this.composedItems(Paniers.basket, p.paid || p.budget, p.id);
    rec.items = rec.items.filter(it => it.wooPanier !== p.id).concat(items);
    p.done = { ts: Date.now(), n: items.reduce((a, it) => a + U.num(it.qty), 0) };
    this._refreshNote(rec); rec.updated = Date.now(); delete rec.ready;
    const entry = Store.log('panier', `Panier « ${p.label} » composé pour la commande site n° ${rec.woo.number} — ${rec.name} (${p.done.n} article${p.done.n > 1 ? 's' : ''})`, { type: 'restoreItem', data: snap });
    Store.save('baskets', 'journal');
    this._endCompose();
    U.toast(`${U.icon('circle-check')} Panier rattaché à la commande n° ${rec.woo.number}. « Envoyer en vente » sortira ses articles du stock.`.replace(/<[^>]*>/g, '').trim(), false, entry.id);
    setTimeout(() => this.detail(rec.id), 60);
  },
  cancelCompose() { this._endCompose(); },
  _endCompose() {
    const prev = Paniers._wooLink && Paniers._wooLink.prev;
    Paniers.resetWork(); Paniers._wooLink = null;
    if (prev) { Paniers.kind = prev.kind; Paniers.budget = prev.budget; }
    Paniers._draft();
    if (App.current === 'paniers') Paniers.render();
  },
  /* Bandeau en tête du générateur pendant la composition d'un panier du site */
  composeBanner() {
    const lk = Paniers._wooLink; if (!lk) return '';
    const rec = (Store.state.baskets || []).find(b => b.id === lk.recId && b.woo), p = rec && (rec.woo.paniers || []).find(x => x.id === lk.pid);
    if (!p) return '';
    const l = (rec.woo.lines || [])[p.line] || {};
    return `<div class="card woo-compose" style="margin-bottom:16px;">
      <div class="woo-compose-head">
        <span class="woo-ico">${U.icon('shopping-basket')}</span>
        <div style="flex:1;min-width:200px;">
          <h2 style="margin:0;">Panier pour la commande du site n° ${U.esc(rec.woo.number)}</h2>
          <div class="muted">${U.esc(Clients.show(rec.name))} · <b>${U.esc(p.label)}</b> · payé <b class="num">${U.eur(p.paid || p.budget)}</b>${U.num(p.budget) !== U.num(p.paid) && p.paid ? ` · budget <b class="num">${U.eur(p.budget)}</b>` : ''}</div>
        </div>
        <div class="woo-compose-act">
          <button class="btn-ghost btn-sm" onclick="WooCmd.cancelCompose()" title="Quitte la composition sans rien changer à la commande">Annuler</button>
          <button class="btn-cta btn-sm" onclick="WooCmd.attachComposed()" ${Paniers.basket.length ? '' : 'disabled'} title="Ajoute ce panier aux articles de la commande ; « Envoyer en vente » les sortira du stock">${U.icon('circle-check')} Valider pour la commande</button>
        </div>
      </div>
      ${this._qcmHTML(rec, [p.line], true)}
    </div>`;
  },
  /* Réponses du questionnaire (champs de la commande + options des lignes). lines = indices des lignes à montrer (toutes si absent). */
  _qcmHTML(rec, lines, compact) {
    const w = rec.woo || {}, blocks = [];
    if ((w.meta || []).length) blocks.push({ t: '', m: w.meta });
    (w.lines || []).forEach((l, i) => { if ((!lines || lines.includes(i)) && (l.meta || []).length) blocks.push({ t: l.name, m: l.meta }); });
    if (!blocks.length) return compact ? '' : '';
    return `<div class="woo-qcm${compact ? ' mt' : ''}">
      <div class="woo-qcm-h">${U.icon('clipboard-list')} Réponses du questionnaire</div>
      ${blocks.map(b => `${b.t && blocks.length > 1 ? `<div class="muted" style="font-size:.8rem;font-weight:700;margin-top:6px;">${U.esc(b.t)}</div>` : ''}<dl>${b.m.map(x => `<dt>${U.esc(x.k)}</dt><dd>${U.esc(x.v)}</dd>`).join('')}</dl>`).join('')}
    </div>`;
  },

  /* ---------- 🌐 Paniers vendus sur le site : petit volet dépliant dans Paniers → Configuration (Antho 2026-12-09) ---------- */
  _pfOpen: false,
  paniersFold() {
    if (App.isTeam || App.isViewer) return '';
    const list = this.paniersCfg();
    let filled = false;   // panier enregistré sans SKU : il reçoit son SKU automatique
    list.forEach((c, i) => { if (!String(c.sku || '').trim()) { c.sku = this.autoSkuPanier(c.name, i); c.skuAuto = true; filled = true; } });
    if (filled) { Store.state.settings.wooPaniers = list; Store.save('settings'); }
    return `<details class="fold pan-adv woo-pf" ${this._pfOpen ? 'open' : ''} ontoggle="WooCmd._pfOpen=this.open">
      <summary><span class="pan-adv-t">Paniers personnalisés site internet</span> <span class="muted pan-adv-sum">${list.length ? list.map(c => U.esc(c.name) + (U.num(c.budget) ? ' ' + U.eur(c.budget) : '')).join(' · ') : 'aucun'}</span></summary>
      <div class="fold-body">
        <p class="muted help" style="margin:0 0 8px;">Le SKU se crée tout seul à partir du nom (« Panier M » → PANIER-M) : reporte-le sur WooCommerce, ou remplace-le par celui du site. Une commande du site qui contient ce SKU affiche « Composer le panier ».</p>
        ${list.map((c, i) => `<div class="woo-pf-row">
          <input type="text" value="${U.esc(c.name || '')}" placeholder="Panier 1" aria-label="Nom" onchange="WooCmd._pfSet(${i},'name',this.value)">
          <input type="text" value="${U.esc(c.sku || '')}" placeholder="SKU auto" aria-label="SKU" title="${c.skuAuto === false ? 'SKU saisi à la main' : 'SKU créé depuis le nom (il suit le nom tant que tu ne le modifies pas)'}" onchange="WooCmd._pfSet(${i},'sku',this.value)">
          <input type="text" inputmode="decimal" class="num" value="${c.budget ? U.esc(String(c.budget).replace('.', ',')) : ''}" placeholder="€" aria-label="Montant TTC" onchange="WooCmd._pfSet(${i},'budget',this.value)">
          <button class="btn-icon" onclick="WooCmd._pfDel(${i})" title="Retirer ce panier">${U.icon('trash-2')}</button>
        </div>`).join('')}
        <button class="btn-ghost btn-sm fit" style="margin-top:6px;" onclick="WooCmd._pfAdd()">${U.icon('plus')} Ajouter un panier</button>
      </div>
    </details>`;
  },
  _pfSave() {
    Store.state.settings.wooPaniers = this.paniersCfg();
    const hit = this.applyAll();
    Store.save('settings', 'baskets');
    if (hit.length) U.toast(`${hit.length} commande${hit.length > 1 ? 's' : ''} du site mise${hit.length > 1 ? 's' : ''} à jour.`);
    if (App.current === 'paniers') App.rerender();
  },
  /* SKU automatique d'un panier (Antho 2026-12-09 : comme partout dans l'appli) : nom en majuscules sans accents (« Panier M » → PANIER-M),
     suffixe -2, -3… s'il est déjà pris par un autre panier ou un article du stock. Il suit le nom tant qu'on ne l'a pas tapé à la main (skuAuto: false). */
  autoSkuPanier(name, skipIdx) {
    const base = Pricing.slugify(name || 'Panier'); if (!base) return '';
    const taken = new Set(this.paniersCfg().filter((x, j) => j !== skipIdx).map(x => this._skuKey(x.sku)));
    Ventes.units().forEach(u => { if (u.sku) taken.add(this._skuKey(u.sku)); });
    let sku = base, n = 1; while (taken.has(sku)) { n++; sku = base + '-' + n; }
    return sku;
  },
  _pfSet(i, k, v) {
    const list = this.paniersCfg(), c = list[i]; if (!c) return;
    v = k === 'budget' ? U.num(String(v).replace(',', '.')) || 0 : String(v || '').trim();
    if (k === 'sku') {
      if (!v) { c.skuAuto = true; v = this.autoSkuPanier(c.name, i); }   // champ vidé : on revient au SKU automatique
      else if (list.some((x, j) => j !== i && this._skuKey(x.sku) === this._skuKey(v))) { U.toast(`Le SKU ${v} est déjà utilisé par un autre panier.`, true); App.rerender(); return; }
      else c.skuAuto = this._skuKey(v) === this._skuKey(this.autoSkuPanier(c.name, i));
    }
    const auto = k === 'name' && (c.skuAuto === true || (c.skuAuto === undefined && (!c.sku || this._skuKey(c.sku) === this._skuKey(this.autoSkuPanier(c.name, i)))));
    c[k] = v;
    if (auto) { c.sku = this.autoSkuPanier(v, i); c.skuAuto = true; }
    this._pfSave();
  },
  _pfAdd() { const S = Store.state.settings, name = 'Panier ' + (this.paniersCfg().length + 1); S.wooPaniers = this.paniersCfg().concat([{ id: U.uid(), sku: this.autoSkuPanier(name), skuAuto: true, name, budget: 0 }]); this._pfOpen = true; Store.save('settings'); App.rerender(); },
  _pfDel(i) { const list = this.paniersCfg().slice(); list.splice(i, 1); Store.state.settings.wooPaniers = list; Store.save('settings'); App.rerender(); },

  /* ---------- 🔗 Produits du site associés au stock (créés avec « Associer » dans le détail d'une commande) ---------- */
  config() {
    if (App.isTeam || App.isViewer) return;
    U.modal({ title: U.icon('link') + ' Produits du site associés au stock', wide: true, hideOk: true, body: '<div id="wcfg"></div>' });
    this._cfgRender();
  },
  _cfgRender() {
    const box = document.getElementById('wcfg'); if (!box) return;
    const by = this._unitsBy(), L = this.links(), keys = Object.keys(L).sort(U.sortFr);
    box.innerHTML = `<p class="muted help" style="margin:0 0 8px;">Créées avec « Associer » sur un produit sans SKU d'une commande. Retirer une association ne change pas les commandes déjà rangées.</p>
      ${keys.length ? `<div class="table-wrap"><table><thead><tr><th>Produit du site</th><th>Article du stock</th><th></th></tr></thead><tbody>${keys.map(k => { const u = by.byKey.get(L[k]);
        return `<tr><td>${k.startsWith('sku:') ? `<span class="badge info">SKU</span> ${U.esc(k.slice(4))}` : U.esc(k.slice(4))}</td><td>${u ? `<b>${U.esc(u.name)}</b> <span class="muted">${U.esc(u.label || '')}</span>` : '<span class="warn-txt">article supprimé</span>'}</td><td><button class="btn-icon" onclick="WooCmd.unlink(${U.esc(JSON.stringify(k))})" title="Retirer l'association">${U.icon('trash-2')}</button></td></tr>`; }).join('')}</tbody></table></div>`
        : '<p class="muted mb0">Aucune association pour l\'instant.</p>'}`;
  },

  /* Code promo à reprendre sur la vente : celui d'un PARTENAIRE s'il y en a un (il déclenche le reversement), sinon les codes tels quels */
  _code(coupons) {
    const list = (coupons || []).filter(c => c && !(typeof Avoirs !== 'undefined' && Avoirs.byCode(c)));   // un code d'avoir n'est pas un code de réduction
    const part = typeof Partners !== 'undefined' ? list.find(c => Partners.byCode(c)) : null;
    return part || list.join(', ');
  },
  /* Ce que la fenêtre « Détail » affiche : la commande telle que passée sur le site (articles avec ou sans SKU reconnu, adresse, livraison) */
  _detailOf(o) {
    const b = o.billing || {}, s = o.shipping || {}, a = (s.address_1 || s.city) ? s : b;
    return {
      lines: (o.items || []).map(l => ({ name: l.name || '', sku: l.sku || '', pid: U.num(l.product_id), qty: U.num(l.qty), total: U.num(l.total), subtotal: U.num(l.subtotal), meta: this._meta(l.meta) })),
      boxtal: (o.boxtal || []).filter(m => m && m.k && m.v).map(m => ({ k: String(m.k), v: String(m.v) })),   // références d'expédition Boxtal (2026-12-12)
      meta: this._meta(o.meta),   // réponses du questionnaire (allergies, préférences…) — Edge Function 2026-12-09
      email: b.email || '', phone: b.phone || s.phone || '',
      addr: { name: ((a.first_name || '') + ' ' + (a.last_name || '')).trim(), company: a.company || '', l1: a.address_1 || '', l2: a.address_2 || '', postcode: a.postcode || '', city: a.city || '', country: a.country || '' },
      method: ((o.shipping_lines || [])[0] || {}).method || '', ship: U.num(o.shipping_total), discount: U.num(o.discount_total), coupons: (o.coupons || []).slice(), note: o.note || ''
    };
  },
  _meta(m) { return (Array.isArray(m) ? m : []).filter(x => x && x.k && String(x.v || '').trim()).map(x => ({ k: String(x.k), v: String(x.v) })); },
  /* 📋 Détail d'une commande du site, sans l'envoyer en vente (Antho 2026-12-09). Les commandes arrivées avant cette fenêtre
     n'ont pas gardé leurs lignes dans le panier : on les relit dans la table woo_commandes. */
  _fresh: new Set(),   // commandes dont la fiche a été relue dans la table pendant cette session (réponses du questionnaire arrivées après coup)
  async detail(recId) {
    const rec = (Store.state.baskets || []).find(b => b.id === recId && b.woo); if (!rec) return;
    let w = rec.woo;
    if (Store.sb && !this._fresh.has(rec.id)) {
      try {
        const { data } = await Store.sb.from('woo_commandes').select('data').eq('id', w.id).maybeSingle();
        if (data && data.data) {
          const d = this._detailOf(data.data);
          if (!w.lines) Object.assign(rec.woo, d);
          else { rec.woo.meta = d.meta; d.lines.forEach((l, i) => { if (rec.woo.lines[i] && l.meta.length) rec.woo.lines[i].meta = l.meta; }); }
          w = rec.woo;
          if (this.applyLines(rec)) this._refreshNote(rec);
          Store.save('baskets');
        }
        this._fresh.add(rec.id);
      } catch (e) { console.warn('WooCmd.detail', e); }
    }
    const admin = !App.isTeam && !App.isViewer;
    const by = this._unitsBy();
    const old = w.v !== 2;   // importée avant 2026-12-09 : une ligne au SKU connu est dans le panier
    const lines = w.lines || (rec.items || []).map(i => ({ name: i.name + (i.variant ? ' — ' + i.variant : ''), sku: i.sku || '', qty: i.qty, total: U.num(i.price) * U.num(i.qty), ok: true }));
    const a = w.addr || {}, client = Clients.find ? Clients.find(rec.name) : null;
    const phone = w.phone || (client && client.phone) || '', email = w.email || (client && client.email) || '';
    const paniers = w.paniers || [];
    const status = (l, i) => {
      if (l.panier) {
        return paniers.filter(p => p.line === i).map(p => p.done
          ? `<div class="woo-st"><span class="badge ok" title="${U.esc(rec.items.filter(it => it.wooPanier === p.id).map(it => U.qty(it.qty) + '× ' + it.name + (it.variant ? ' ' + it.variant : '')).join(', '))}">${U.icon('shopping-basket')} composé · ${p.done.n} art.</span>${w.cancelled ? '' : ` <button class="btn-ghost btn-sm" onclick="WooCmd.compose('${rec.id}','${p.id}')">Recomposer</button>`}</div>`
          : `<div class="woo-st"><span class="badge warn">${U.icon('shopping-basket')} à composer</span>${w.cancelled ? '' : ` <button class="btn-cta btn-sm" onclick="WooCmd.compose('${rec.id}','${p.id}')" title="Ouvre le générateur avec le budget ${U.eur(p.budget)} et la fiche du client">Composer le panier</button>`}</div>`).join('');
      }
      if (l.ok || (old && by.bySku.has(this._skuKey(l.sku)))) return '<span class="badge ok">dans le stock</span>';
      if (l.linked) { const u = by.byKey.get(l.linked); return `<span class="badge ok" title="Associé à la main">${U.icon('link')} ${U.esc(u ? u.name + (u.label ? ' ' + u.label : '') : 'associé')}</span>`; }
      const lbl = l.sku ? 'SKU inconnu' : 'sans SKU';
      return admin && w.lines && !w.cancelled
        ? `<button type="button" class="badge warn woo-link" onclick="WooCmd.linkLine('${rec.id}',${i})" title="Associer ce produit à un article du stock (retenu pour les prochaines commandes)">${lbl} · ${U.icon('link')} Associer</button>`
        : `<span class="badge warn" title="Ce produit n'a pas de SKU connu de l'appli : il ne sera pas chargé dans la vente">${lbl}</span>`;
    };
    const row = i => {
      const l = lines[i];
      const nameCell = !l.panier && !l.ok && !l.linked && admin && w.lines && !w.cancelled && !(old && by.bySku.has(this._skuKey(l.sku)))
        ? `<a href="javascript:void 0" onclick="WooCmd.linkLine('${rec.id}',${i})" title="Associer à un article du stock">${U.esc(l.name)}</a>` : U.esc(l.name);
      // réponses du questionnaire collées à l'article (sous sa ligne), pour ne rien aller vérifier sur le site (Antho 2026-12-14)
      const qa = (l.meta || []).length ? `<tr class="woo-qrow"><td></td><td colspan="4"><dl class="woo-qline">${l.meta.map(x => `<dt>${U.esc(x.k)}</dt><dd>${U.esc(x.v)}</dd>`).join('')}</dl></td></tr>` : '';
      return `<tr${qa ? ' class="woo-hasq"' : ''}><td class="num"><b>${U.qty(l.qty)}×</b></td><td>${nameCell}</td><td class="muted">${l.sku ? U.esc(l.sku) : '—'}</td><td>${status(l, i)}</td><td class="num" style="white-space:nowrap;">${U.eur(l.total)}</td></tr>${qa}`; };
    // rangées par viande (Antho 2026-12-31) : tout le poulet d'un coup, puis tout le bœuf…
    const rows = U.byMeat(lines.map((l, i) => i), i => ({ meat: this.lineGroup(rec, lines[i], w.lines ? i : -1, by), name: lines[i].name }))
      .map(g => `<tr class="meat-row"><th colspan="5">${U.esc(g.meat)} <span>${U.qty(g.rows.reduce((a, i) => a + U.num(lines[i].qty), 0))} art.</span></th></tr>` + g.rows.map(row).join('')).join('');
    const addrTxt = [a.name, a.company, a.l1, a.l2, [a.postcode, a.city].filter(Boolean).join(' '), a.country && a.country !== 'FR' ? a.country : ''].filter(Boolean).map(U.esc).join('<br>');
    const todo = this.pendingPaniers(rec).length;
    const follow = this._can() && rec.mode !== 'clickcollect' && !w.cancelled && /^\d+$/.test(String(w.id));   // suivi Boxtal (2026-12-22)
    if (follow) this.trackSoon(w.id);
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
          <div class="mt">${this.linkBtn(w.id)}</div>
        </div>
      </div>
      ${follow ? `<div class="bx-card mt" data-bx-card="${w.id}">${this.trackCard(w.id)}</div>` : ''}
      <div class="table-wrap mt"><table><thead><tr><th class="num">Qté</th><th>Produit</th><th>SKU</th><th></th><th class="num">Total</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="muted">Aucun article transmis</td></tr>'}</tbody></table></div>
      <div style="text-align:right;margin-top:8px;line-height:1.7;">
        ${(() => {
          const net = Math.round(lines.reduce((a, l) => a + U.num(l.total), 0) * 100) / 100, av = U.num(w.avoir), disc = Math.max(0, Math.round((U.num(w.discount) - av) * 100) / 100), ship = U.num(w.ship ?? rec.livraison);
          return `<div>Articles${disc > 0 ? ' (avant code)' : ''} : <b>${U.eur(Math.round((net + disc + av) * 100) / 100)}</b></div>
        ${disc > 0 ? `<div>Code promo ${U.esc(this._code(w.coupons) || rec.reductionCode || '')} : <b>−${U.eur(disc)}</b></div><div>Articles après code : <b>${U.eur(net + av)}</b></div>` : ''}
        ${av > 0 ? `<div>Avoir utilisé : <b>−${U.eur(av)}</b></div>` : ''}
        <div>Frais d'envoi : <b>${ship > 0 ? U.eur(ship) : 'offerts'}</b></div>`; })()}
        <div style="font-size:1.15rem;">Total payé (articles + frais d'envoi) : <b>${U.eur(U.num(w.total))}</b></div>
      </div>
      ${this._qcmHTML(rec, [])}   <!-- réponses de la commande entière ; celles des articles sont sous leur ligne -->
      ${w.note ? `<p class="mt" style="margin-bottom:0;">📝 <i>${U.esc(w.note)}</i></p>` : ''}
      ${todo && !w.cancelled ? `<p class="warn-txt mt mb0">${U.icon('shopping-basket')} ${todo > 1 ? todo + ' paniers personnalisés sont' : 'Un panier personnalisé est'} encore à composer avant l'envoi en vente.</p>` : ''}
      ${w.cancelled ? `<p class="warn-txt mt mb0">⚠️ Commande ${w.cancelled === 'refunded' ? 'remboursée' : 'annulée'} sur le site.</p>` : ''}`;
    U.modal({ title: '🛍️ Commande du site n° ' + U.esc(w.number || ''), body, wide: true, okLabel: '🛒 Envoyer en vente', hideOk: !!w.cancelled || App.isTeam,
      onOk: () => { U.closeModal(); setTimeout(() => Paniers.sendToSale(rec.id), 50); } });
  },

  /* ---------- Suivi Boxtal d'une commande du site (Antho 2026-12-22) ----------
     Même suivi que l'encadré « Boxtal - Suivi d'expédition » de WooCommerce, sans clé API Boxtal : l'Edge Function (action « suivi-commande »)
     le demande au site, où l'extension Boxtal est déjà reliée. Gardé 10 min en mémoire. Affichages : [data-bx-chip] (dernière étape, fiche
     vente) et [data-bx-card] (étapes complètes, fenêtres), remplis par _trackPaint. */
  TRACK_TTL: 10 * 60000,
  _trk: {},   // id de commande → { at, t } | { at, err } ; wait = lecture en cours
  /* Réponse du site → { status, at, envois: [{ ref, colis: [{ ref, url, events: [{ ts, label }] }] }] }, étapes de la plus récente à la plus ancienne */
  trackNorm(envois) {
    const arr = x => Array.isArray(x) ? x.filter(Boolean) : [], str = v => String(v == null ? '' : v).trim(), time = e => Date.parse(e.ts) || 0;
    const out = { status: '', at: 0, envois: arr(envois).map(e => ({ ref: str(e.ref), colis: arr(e.colis).map(c => ({
      ref: str(c.ref), url: /^https?:\/\//i.test(str(c.url)) ? str(c.url) : '',
      events: arr(c.etapes).map(x => ({ ts: str(x.date), label: str(x.label) })).filter(x => x.label).sort((a, b) => time(b) - time(a))
    })) })) };
    out.envois.forEach(e => e.colis.forEach(c => { const l = c.events[0]; if (l && (!out.status || time(l) > out.at)) { out.status = l.label; out.at = time(l); } }));
    return out;
  },
  _trackDate(ts) { const t = Date.parse(ts); return Number.isNaN(t) ? ts : U.frDateTime(t); },
  async track(id, force) {
    const c = this._trk[id];
    if (c && c.wait) return c.wait;
    if (c && !force && Date.now() - c.at < this.TRACK_TTL) return c;
    const wait = (async () => {
      let r; try { r = await this._invoke({ action: 'suivi-commande', id }); } catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
      this._trk[id] = r && r.ok ? { at: Date.now(), t: this.trackNorm(r.envois) } : { at: Date.now(), err: (r && r.error) || 'réponse vide' };
      this._trackPaint(id);
      return this._trk[id];
    })();
    this._trk[id] = { at: 0, wait };
    this._trackPaint(id);
    return wait;
  },
  /* Lecture lancée par l'affichage d'une fiche : une commande après l'autre (« tout déplier » n'envoie pas 25 demandes d'un coup au site) */
  trackSoon(id) {
    const c = this._trk[id];
    if (!this._can() || (c && (c.wait || c.queued || Date.now() - c.at < this.TRACK_TTL))) return;
    this._trk[id] = { at: 0, queued: true };
    this._trkQ = (this._trkQ || Promise.resolve()).then(() => this.track(id)).catch(e => console.warn('WooCmd.track', e));
  },
  trackChip(id) {
    const c = this._trk[id];
    if (!c || (!c.t && !c.err)) return '<span class="muted">Lecture du suivi…</span>';
    if (c.err) return `<span class="badge warn" title="${U.esc(c.err)}">suivi indisponible</span>`;
    if (!c.t.envois.length) return '<span class="muted">pas encore d\'envoi</span>';
    return `<span class="badge info">${U.esc(c.t.status || 'envoi créé')}</span>${c.t.at ? ` <span class="muted">${U.esc(U.frDateTime(c.t.at))}</span>` : ''}`;
  },
  trackCard(id) {
    const c = this._trk[id];
    const again = `<button type="button" class="btn-ghost btn-sm bx-again" onclick="WooCmd.track('${U.esc(id)}',true)" title="Relire le suivi chez Boxtal">${U.icon('refresh-cw')} Actualiser</button>`;
    const head = (h, btn) => `<div class="bx-head"><b>${U.icon('package')} Suivi Boxtal</b>${h}${btn ? again : ''}</div>`;
    if (!c || (!c.t && !c.err)) return head('<span class="muted">Lecture du suivi…</span>');
    if (c.err) return head('<span class="badge warn">indisponible</span>', true) + `<p class="muted mb0">${U.esc(c.err)}</p>`;
    if (!c.t.envois.length) return head('<span class="muted">Aucun envoi trouvé chez Boxtal pour cette commande.</span>', true);
    return head(`<span class="badge info">${U.esc(c.t.status || 'Envoi créé')}</span>`, true) + c.t.envois.map(e => `<div class="bx-ship"><div>Expédition <b>${U.esc(e.ref || '—')}</b></div>${
      e.colis.map(p => `<div>Colis ${p.url ? `<a href="${U.esc(p.url)}" target="_blank" rel="noopener">${U.esc(p.ref || 'suivre le colis')} ${U.icon('link')}</a>` : `<b>${U.esc(p.ref || '—')}</b>`}</div>${p.events.length
        ? `<ol class="bx-list">${p.events.map((x, i) => `<li class="bx-ev${i ? '' : ' now'}"><span class="bx-dot"></span><div><b>${U.esc(x.label)}</b><div class="muted num bx-when">${U.esc(this._trackDate(x.ts))}</div></div></li>`).join('')}</ol>`
        : '<p class="muted mb0">Aucune étape pour ce colis pour le moment.</p>'}`).join('')}</div>`).join('');
  },
  _trackPaint(id) {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    document.querySelectorAll(`[data-bx-chip="${id}"]`).forEach(el => { el.innerHTML = this.trackChip(id); });
    document.querySelectorAll(`[data-bx-card="${id}"]`).forEach(el => { el.innerHTML = this.trackCard(id); });
  },

  /* Lien direct vers la commande dans l'administration WordPress (2026-12-12) : ouvre la page de la commande WooCommerce. */
  adminUrl(id) {
    const base = String((Store.state.settings || {}).wooSiteUrl || 'https://www.touffu-shop.com').trim().replace(/\/+$/, '');
    return /^\d+$/.test(String(id || '')) ? `${base}/wp-admin/post.php?post=${id}&action=edit` : '';
  },
  linkBtn(id, cls) {
    const u = this.adminUrl(id);
    return u ? `<a class="btn-ghost ${cls || 'btn-sm'}" href="${U.esc(u)}" target="_blank" rel="noopener" title="Ouvre la commande dans l'administration WooCommerce (connecte-toi à WordPress si besoin)">🔗 Voir sur WooCommerce</a>` : '';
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
      U.toast(`Site relu : ${data.n} commande${data.n > 1 ? 's' : ''} des 30 derniers jours vérifiée${data.n > 1 ? 's' : ''}.`);
      await this.relier();   // AVANT sync() : une commande rapprochée d'une vente ne redevient pas un panier en attente
      await this.sync();
    } catch (e) { U.toast('Rattrapage impossible : ' + (e.message || e), true); }
  },

  /* ---------- Rapprochement automatique ventes ↔ commandes du site (Antho 2026-12-12) ----------
     Au rattrapage, chaque commande du site pas encore liée à une vente est comparée aux ventes « en ligne » sans n° de commande :
     même client (nom approché : accents, casse, ordre des mots, petite faute), même montant (à 5 centimes près, avec ou sans le port)
     et vente saisie entre 3 jours avant et 30 jours après la commande (Antho valide souvent le ticket quelques jours après : 11 j pour une commande réelle). Une seule vente possible → liée toute seule (comme si le n° avait été tapé dans sa fiche) ;
     plusieurs → Antho choisit ; aucune → rien ne change. */
  MATCH_BEFORE: 3, MATCH_AFTER: 30, MATCH_TOL: 0.05,
  _words(s) { return this._nk(s).split(' ').filter(w => w.length > 1); },
  _lev(a, b) {
    if (a === b) return 0;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  },
  /* Deux noms désignent-ils le même client ? « Julie Martin » = « MARTIN julie » = « Julie Martn » = « Julie » (prénom seul) */
  sameName(a, b) {
    const A = this._words(a), B = this._words(b);
    if (!A.length || !B.length) return false;
    const close = (x, y) => x === y || (Math.min(x.length, y.length) >= 4 && this._lev(x, y) <= (Math.min(x.length, y.length) >= 7 ? 2 : 1));
    const [S, L] = A.length <= B.length ? [A, B] : [B, A];
    return S.every(w => L.some(v => close(w, v)));
  },
  sameAmount(s, o) {
    const t = U.num(s.total), ot = U.num(o.total), ship = U.num(o.shipping_total), tol = this.MATCH_TOL;
    return [ot - ship, ot].some(v => Math.abs(t - v) <= tol) || Math.abs(t + U.num(s.shippingFeeCollected) - ot) <= tol;
  },
  sameDate(s, o) {
    const d = Date.parse(o.date || ''); if (!isFinite(d)) return false;
    const gap = U.num(s.ts) - d;   // > 0 : vente saisie après la commande (cas normal)
    return gap >= -this.MATCH_BEFORE * 86400000 && gap <= this.MATCH_AFTER * 86400000;
  },
  _orderName(o) {
    const b = o.billing || {}, sh = o.shipping || {};
    return [(String(b.first_name || '') + ' ' + String(b.last_name || '')).trim(), (String(sh.first_name || '') + ' ' + String(sh.last_name || '')).trim()].filter(Boolean);
  },
  /* Pur calcul : commandes × ventes → { auto: [{ o, s }], choose: [{ o, list: [ventes] }] }.
     Ventes candidates : en ligne, pas annulées, sans n° de commande. Commandes : pas annulées / remboursées, pas déjà liées à une vente.
     Vente sans nom de client : candidate seulement au choix (montant + date), jamais liée toute seule. */
  matchOrders(orders, sales) {
    const kind = s => (typeof Ventes !== 'undefined' && Ventes._saleKind) ? Ventes._saleKind(s) : (s.channel === 'online' ? 'online' : 'direct');
    const linked = new Set(); (sales || []).forEach(s => { if (s.wooId) linked.add('i' + s.wooId); if (s.wooOrder) linked.add('n' + s.wooOrder); });
    const pool = (sales || []).filter(s => !s.cancelled && !s.wooId && !s.wooOrder && kind(s) === 'online');
    const list = (orders || []).filter(o => o && o.id && !this.KO_STATUS.includes(o.status) && !linked.has('i' + o.id) && !linked.has('n' + String(o.number || o.id)));
    const cand = list.map(o => {
      const names = this._orderName(o), fit = pool.filter(s => this.sameAmount(s, o) && this.sameDate(s, o));
      const strong = fit.filter(s => names.some(n => this.sameName(s.customerName, n)));
      const weak = fit.filter(s => !String(s.customerName || '').trim());
      return { o, strong, weak };
    });
    const uses = new Map(); cand.forEach(c => c.strong.forEach(s => uses.set(s, (uses.get(s) || 0) + 1)));
    const auto = [], taken = new Set();
    cand.forEach(c => { if (c.strong.length === 1 && uses.get(c.strong[0]) === 1) { auto.push({ o: c.o, s: c.strong[0] }); taken.add(c.strong[0]); c.done = true; } });
    const choose = cand.filter(c => !c.done).map(c => ({ o: c.o, list: c.strong.concat(c.weak).filter(s => !taken.has(s)) })).filter(c => c.list.length);
    return { auto, choose };
  },
  /* Lie la vente à la commande : mêmes compléments que le n° tapé dans la fiche (client, port, réf. Boxtal, code), commande marquée traitée
     (elle ne deviendra pas un panier) et panier en attente déjà créé pour elle retiré (doublon de la vente). Annulable par le journal. */
  async _linkSale(s, o) {
    const snap = Store.snapshot('sales', s);
    const done = this.applyToSale(s, o);
    Store.commitSnapshot(snap, 'vente', `Commande du site n° ${s.wooOrder} rapprochée automatiquement — ${U.frDateTime(s.ts)}${done.length ? ' : ' + done.join(', ') : ''}`);
    try { await Store.sb.from('woo_commandes').update({ traite: true, traite_at: new Date().toISOString() }).eq('id', o.id).eq('traite', false); } catch (e) {}
    const rec = this._recOf(o.id);
    if (rec) {
      const i = Store.state.baskets.indexOf(rec);
      if (i >= 0) { Store.state.baskets.splice(i, 1); Store.log('panier', `Commande site n° ${rec.woo.number || o.id} déjà saisie en vente — panier retiré (${rec.name})`, { type: 'restoreItem', data: Store.snapshot('baskets', rec) }); }
    }
    return `n° ${s.wooOrder} → ${s.customerName || 'vente'} du ${U.frDateTime(s.ts)}`;
  },
  /* Plusieurs ventes possibles pour une commande : Antho choisit (ou « aucune »). Renvoie la vente choisie ou null. */
  async _pick(o, list) {
    this._picked = -1;
    const name = this._orderName(o)[0] || '—';
    const ok = await U.ask({ title: `🔗 Commande du site n° ${U.esc(o.number || o.id)}`, okLabel: 'Lier à cette vente', cancelLabel: 'Aucune, passer',
      html: `<p style="margin:0 0 8px;"><b>${U.esc(name)}</b> · ${U.eur(U.num(o.total))} · ${U.esc(U.frDateTime(Date.parse(o.date)))}</p>
        <p class="muted" style="margin:0 0 8px;font-size:.85rem;">Plusieurs ventes peuvent correspondre. Laquelle est cette commande ?</p>
        ${list.map((s, i) => `<label class="frow" style="gap:8px;align-items:center;padding:6px 0;cursor:pointer;"><input type="radio" name="wooPick" onchange="WooCmd._picked=${i}"> ${U.esc(s.customerName || 'Sans nom')} · ${U.eur(U.num(s.total))} · ${U.esc(U.frDateTime(s.ts))}</label>`).join('')}` });
    return ok && this._picked >= 0 ? list[this._picked] : null;
  },
  /* Lit les commandes rangées (rattrapage + notifications), rapproche, et enregistre. → { linked, lines } */
  async autoLink() {
    const res = { linked: 0, lines: [] };
    if (!this._can()) return res;
    const { data, error } = await Store.sb.from('woo_commandes').select('id,status,data').order('id', { ascending: false }).limit(500);
    if (error || !data) return res;
    const since = Date.now() - 120 * 86400000;
    const orders = data.map(r => Object.assign({}, r.data || {}, { id: r.id, status: r.status || (r.data || {}).status })).filter(o => Date.parse(o.date || '') >= since);
    const m = this.matchOrders(orders, Store.state.sales || []);
    for (const a of m.auto) { res.lines.push(await this._linkSale(a.s, a.o)); res.linked++; }
    for (const c of m.choose) {
      const list = c.list.filter(s => !s.wooOrder);   // une vente choisie juste avant n'est plus proposée
      if (!list.length) continue;
      const s = await this._pick(c.o, list);
      if (s) { res.lines.push(await this._linkSale(s, c.o)); res.linked++; }
    }
    if (res.linked) { Store.save('sales', 'clients', 'baskets', 'journal'); if (typeof App !== 'undefined' && App.rerender) App.rerender(); }
    return res;
  },
  /* Bouton « 🔗 Relier aux commandes du site » (page Ventes) et « Vérifier maintenant » : rapproche avec les commandes déjà reçues, et le dit toujours. */
  async relier(quiet) {
    if (!this._can()) { U.toast('Disponible en mode nuage, compte administrateur.', true); return; }
    let m;
    try { m = await this.autoLink(); } catch (e) { U.toast('Rapprochement impossible : ' + (e.message || e), true); return; }
    if (m.linked) U.toast(`🔗 ${m.linked} vente${m.linked > 1 ? 's' : ''} reliée${m.linked > 1 ? 's' : ''} à sa commande du site : ` + m.lines.join(' · '));
    else if (!quiet) {
      const kind = s => (typeof Ventes !== 'undefined' && Ventes._saleKind) ? Ventes._saleKind(s) : s.channel;
      const n = (Store.state.sales || []).filter(s => !s.cancelled && !s.wooOrder && kind(s) === 'online').length;
      U.toast(n ? `Aucune commande du site ne correspond aux ${n} vente${n > 1 ? 's' : ''} en ligne sans n° de commande (même client, même montant, saisie jusqu'à 30 jours après la commande).` : 'Toutes les ventes en ligne sont déjà reliées à leur commande du site.');
    }
    return m;
  },

  /* ---------- Vente déjà saisie + n° de commande tapé dans sa fiche → synchro de CETTE commande (Antho 2026-12-12) ----------
     Pour les ventes faites avant l'intégration (ou que le rattrapage ne transforme pas en panier : commande déjà « Terminée »). */
  async _invoke(body) {
    const { data, error } = await Store.sb.functions.invoke('woo-commandes', { body });
    if (data) return data;
    let d = null; try { if (error && error.context && typeof error.context.json === 'function') d = await error.context.json(); } catch (e) {}
    return d || { ok: false, error: (error && error.message) || 'erreur inconnue' };
  },
  /* Commande n° num : lue sur le site (Edge Function, action « commande »), sinon dans la table woo_commandes (commandes déjà reçues / rattrapées).
     → { order } | { notFound: true } | { error } */
  async fetchOrder(num) {
    num = String(num || '').trim().replace(/^#/, '');
    if (!/^\d{1,12}$/.test(num)) return { error: 'numéro invalide' };
    let res;
    try { res = await this._invoke({ action: 'commande', numero: num }); } catch (e) { res = { ok: false, error: String(e && e.message || e) }; }
    if (res && res.ok && res.order) return { order: res.order };
    try {
      const { data } = await Store.sb.from('woo_commandes').select('data').or(`id.eq.${num},data->>number.eq.${num}`).limit(1);
      if (data && data[0] && data[0].data) return { order: data[0].data };
    } catch (e) {}
    return res && res.notFound ? { notFound: true } : { error: (res && res.error) || 'erreur inconnue' };
  },
  /* Complète la vente avec la commande (pur calcul + fiche client) : lien, client (vide seulement), fiche client (champs vides),
     port payé par le client (vente en livraison), référence Boxtal et code promo (s'ils sont vides). Articles et total ne bougent jamais.
     Renvoie la liste lisible de ce qui a été rempli. */
  applyToSale(s, o) {
    const done = [];
    s.wooOrder = String(o.number || o.id); if (o.id) s.wooId = o.id;
    const b = o.billing || {}, sh = o.shipping || {};
    const full = (String(b.first_name || sh.first_name || '').trim() + ' ' + String(b.last_name || sh.last_name || '').trim()).trim() || String(b.email || '').trim();
    const hadName = !!String(s.customerName || '').trim();
    if (full || hadName) {
      const c = this._client(hadName ? s.customerName : full, o);
      if (!hadName && c) { s.customerName = c.name; done.push('client ' + c.name); }
    }
    if (s.delivery === 'livraison') {
      const ship = Math.round(U.num(o.shipping_total) * 100) / 100;
      if (ship !== U.num(s.shippingFeeCollected) || (ship > 0) !== !!s.shippingChargedToCustomer) {
        s.shippingChargedToCustomer = ship > 0; s.shippingFeeCollected = ship;
        done.push(ship > 0 ? 'port client ' + U.eur(ship) : 'port offert');
      }
    }
    if (!String(s.boxtalRef || '').trim() && typeof Ship !== 'undefined') { const bx = Ship.boxtalPick(o.boxtal || []); if (bx) { s.boxtalRef = bx; done.push('réf. Boxtal ' + bx); } }
    const av = typeof Avoirs !== 'undefined' ? Avoirs.ofOrder(o) : 0;
    if (av > 0 && !s.avoirWoo) {   // payée en partie avec un avoir : la fiche est tenue par la commande (Avoirs.reconcile), une déduction faite à la main est rendue
      if (U.num(s.balanceApplied) > 0) Clients.adjustBalance(s.customerName, s.balanceApplied, 'Déduction reprise par la commande du site n° ' + (o.number || o.id));
      s.balanceApplied = av; s.avoirWoo = true; done.push('avoir ' + U.eur(av));
    }
    if (!String(s.discountCode || '').trim()) {
      const code = this._code(o.coupons);
      if (code) { s.discountCode = code; if (typeof Partners !== 'undefined') Partners.stamp(s); done.push('code ' + code); }
    }
    return done;
  },

  /* « Terminée » en différé hors des heures d'ouverture (Antho 2026-12-16) : le client ne reçoit pas l'email de WooCommerce à 23 h ni le dimanche.
     Réglage settings.wooDiffere { actif, debut, fin, jours } ; même calcul que le relais (supabase/functions/woo-commandes/differe.ts), qui décide. */
  DIFF_DEF: { actif: true, debut: 8, fin: 17, jours: [1, 2, 3, 4, 5, 6] },
  JOURS: ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'],
  differe() {
    const x = ((Store.state && Store.state.settings) || {}).wooDiffere || {}, D = this.DIFF_DEF;
    const h = (v, d) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= 24 ? n : d; };
    let debut = h(x.debut, D.debut), fin = h(x.fin, D.fin);
    if (debut >= fin) { debut = D.debut; fin = D.fin; }
    const jours = Array.isArray(x.jours) ? [...new Set(x.jours.map(Number).filter(j => Number.isInteger(j) && j >= 0 && j <= 6))].sort() : D.jours;
    return { actif: x.actif !== false, debut, fin, jours: jours.length ? jours : D.jours };
  },
  _paris(d) {
    const p = {};
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(d).forEach(x => { if (x.type !== 'literal') p[x.type] = Number(x.value); });
    return p;
  },
  /* Quand la commande passera « Terminée » : null = tout de suite, sinon le prochain début de plage (heure de Paris) */
  differeA(d = new Date(), r = this.differe()) {
    const p = this._paris(d), jour = k => new Date(Date.UTC(p.year, p.month - 1, p.day + k));
    if (!r.actif || (r.jours.includes(jour(0).getUTCDay()) && p.hour >= r.debut && p.hour < r.fin)) return null;
    for (let k = 0; k <= 7; k++) {
      const j = jour(k);
      if (!r.jours.includes(j.getUTCDay())) continue;
      let t = Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate(), r.debut);
      for (let i = 0; i < 2; i++) { const q = this._paris(new Date(t)); t += Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate(), r.debut) - Date.UTC(q.year, q.month - 1, q.day, q.hour, q.minute, q.second); }
      if (t > d.getTime()) return new Date(t);
    }
    return null;
  },
  /* « lundi à 8 h », « demain à 8 h », « aujourd'hui à 8 h » */
  quandTxt(a, now = new Date()) {
    const t = new Date(a), j = d => { const p = this._paris(d); return Date.UTC(p.year, p.month - 1, p.day); };
    const ecart = Math.round((j(t) - j(now)) / 864e5), h = this._paris(t);
    const jour = ecart === 0 ? 'aujourd\'hui' : ecart === 1 ? 'demain' : ecart < 7 ? ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'][new Date(j(t)).getUTCDay()] : 'le ' + t.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
    return `${jour} à ${h.hour} h${h.minute ? String(h.minute).padStart(2, '0') : ''}`;
  },
  plageTxt(r = this.differe()) {
    const J = r.jours, suite = J.length > 2 && J.every((x, i) => !i || x === J[i - 1] + 1);
    const jours = J.length === 7 ? 'tous les jours' : suite ? `du ${['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'][J[0]]} au ${['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'][J[J.length - 1]]}` : J.map(x => this.JOURS[x]).join(' ');
    return `${jours}, ${r.debut} h - ${r.fin} h`;
  },
  setDiffere(patch) {
    const S = Store.state.settings;
    S.wooDiffere = Object.assign(this.differe(), patch);
    Store.save('settings');
    App.rerender();
  },
  toggleJour(j) { const J = this.differe().jours; this.setDiffere({ jours: J.includes(j) ? J.filter(x => x !== j) : J.concat(j) }); },

  /* Vente d'une commande du site validée dans l'appli → proposer de la passer « Terminée » sur WooCommerce (Antho 2026-12-09).
     Toujours une question : WooCommerce envoie au client l'email « commande terminée ». Attend qu'aucune autre fenêtre ne soit ouverte.
     Hors des heures d'ouverture, le passage est programmé (2026-12-16) : le relais le fait au début de la plage suivante. */
  askComplete(id, number, livraison) {
    const can = this._can();
    if (!can && !livraison) return;
    const tryAsk = async () => {
      if (document.getElementById('askBg') || document.getElementById('modalBg')) { setTimeout(tryAsk, 700); return; }
      if (!can) { this.askBoxtal(number || id); return; }
      const a = this.differeA();
      const ok = await U.ask({ title: '🌐 Commande terminée sur le site ?', okLabel: a ? 'Oui, programmer' : 'Oui, passer en « Terminée »', cancelLabel: 'Non, laisser',
        html: `<p style="margin:0 0 8px;">Passer la commande <b>n° ${U.esc(number || id)}</b> en <b>Terminée</b> sur WooCommerce ?</p>` + (a
          ? `<p style="margin:0 0 8px;">${U.icon('moon')} Hors des heures d'ouverture (${U.esc(this.plageTxt())}) : elle passera en « Terminée » <b>${U.esc(this.quandTxt(a))}</b>, et le client recevra son email à ce moment-là.</p><p class="muted" style="margin:0;font-size:.85rem;">Synchro → « Commandes programmées » pour l'envoyer tout de suite ou l'annuler.</p>`
          : `<p class="muted" style="margin:0;font-size:.85rem;">WooCommerce envoie alors au client son email « commande terminée ». Tu peux aussi le faire plus tard depuis le site.</p>`) });
      if (ok) this.complete(id, number);
      if (livraison) this.askBoxtal(number || id);   // dans la foulée : l'envoi sur Boxtal (Antho 2026-12-15)
    };
    setTimeout(tryAsk, 400);
  },

  /* Toute vente en livraison validée → proposer d'ouvrir la centrale d'expéditions Boxtal (onglet « À traiter ») pour faire l'envoi.
     2026-12-15 : commandes du site ; 2026-12-21 (Antho) : TOUTE livraison, quelle que soit l'origine (directe, site, panier, devis…) :
     une livraison implique un envoi Boxtal. Ouvert dans un nouvel onglet, depuis le clic sur le bouton (sinon le navigateur bloque la fenêtre).
     Adresse modifiable : settings.boxtalUrl. */
  BOXTAL_URL: 'https://shipping.boxtal.com/fr/fr/centrale-expeditions/a-traiter',
  boxtalUrl() { return String(((Store.state && Store.state.settings) || {}).boxtalUrl || '').trim() || this.BOXTAL_URL; },
  /* Ce qui est expédié, pour le texte de la question : n° de commande du site, sinon le client, sinon « cette vente ». */
  boxtalWhat(number, name) {
    if (String(number || '').trim()) return `la commande <b>n° ${U.esc(String(number).trim())}</b>`;
    if (String(name || '').trim()) return `la vente de <b>${U.esc(String(name).trim())}</b>`;
    return 'cette vente';
  },
  /* Vente en livraison hors commande du site : la question attend qu'aucune autre fenêtre ne soit ouverte (stock du site, alertes de stock…). */
  queueBoxtal(number, name, saleId) {
    const tryAsk = () => {
      if (document.getElementById('askBg') || document.getElementById('modalBg')) { setTimeout(tryAsk, 700); return; }
      if (this.envoiPossible(Store.state.sales.find(x => x.id === saleId))) this.envoiForm(saleId); else this.askBoxtal(number, name);
    };
    setTimeout(tryAsk, 1200);
  },
  async askBoxtal(number, name) {
    const ok = await U.ask({ title: '📦 Faire l\'envoi sur Boxtal ?', okLabel: 'Ouvrir Boxtal', cancelLabel: 'Plus tard',
      html: `<p style="margin:0 0 8px;">Ouvrir la centrale d'expéditions Boxtal (envois <b>à traiter</b>) pour expédier ${this.boxtalWhat(number, name)} ?</p><p class="muted" style="margin:0;font-size:.85rem;">Boxtal s'ouvre dans un nouvel onglet ; l'appli reste ouverte ici. Plus tard : bouton « Boxtal » dans la fiche de la vente.</p>` });
    if (ok) this.openBoxtal();
  },
  /* ---------- Vente directe → Boxtal (Antho 2026-12-27 : « si je peux envoyer l'information à Boxtal, ça me va ») ----------
     L'extension Boxtal du site ne transmet que les commandes du site : l'Edge Function (action « envoyer-boxtal ») en crée une au statut
     « Envoi direct » (site/touffu-envoi-boxtal.php : ni stock, ni email, ni statistiques). La vente garde son n° dans boxtalOrder, distinct
     de wooOrder : elle reste une vente directe, mais son suivi est lu tout seul. L'extension ne transmet pas de dimensions : on les rappelle. */
  ENVOI_PAYS: [['FR', 'France'], ['BE', 'Belgique'], ['LU', 'Luxembourg'], ['CH', 'Suisse'], ['DE', 'Allemagne'], ['ES', 'Espagne'], ['IT', 'Italie'], ['NL', 'Pays-Bas'], ['PT', 'Portugal']],
  /* Seulement une vente en livraison qui ne vient pas du site : une commande du site est déjà dans Boxtal (à relier avec son n°, sinon doublon) */
  envoiPossible(s) { return !!s && s.delivery === 'livraison' && !s.cancelled && !s.wooId && !s.wooOrder && Ventes._saleKind(s) !== 'online' && this._can(); },
  /* Pays de la fiche client (texte libre, vide = France) → code à 2 lettres, '' si inconnu */
  envoiPays(v) {
    const t = this._nk(v); if (!t) return 'FR';
    const p = this.ENVOI_PAYS.find(([k, l]) => t === k.toLowerCase() || t === this._nk(l));
    return p ? p[0] : /^[a-z]{2}$/.test(t) ? t.toUpperCase() : '';
  },
  /* Champs du formulaire, remplis depuis la fiche client */
  envoiChamps(s) {
    const c = Clients.find(s.customerName) || {}, n = Clients.split(s.customerName), t = v => String(v || '').trim();
    return { prenom: t(c.firstName) || n.first, nom: t(c.lastName) || n.last, adresse: t(c.address), cp: t(c.postcode), ville: t(c.city), pays: this.envoiPays(c.country), tel: t(c.phone), email: t(c.email) };
  },
  envoiManque(f) {
    return [['nom', 'le nom'], ['adresse', 'l\'adresse'], ['cp', 'le code postal'], ['ville', 'la ville'], ['pays', 'le pays'], ['tel', 'le téléphone'], ['email', 'l\'email']].filter(([k]) => !String(f[k] || '').trim()).map(x => x[1]);
  },
  /* Ce qui part au site : adresse + articles vendus (pas les consommables ; un lot compte pour 1) */
  envoiBody(s, f) {
    const articles = (s.items || []).filter(i => i.kind !== 'C').map(i => ({
      sku: i.sku || '', nom: [i.name, i.label].filter(Boolean).join(' '),
      qte: Math.max(1, Math.round(U.num(i.pack) >= 2 ? U.num(i.packs) : U.num(i.qty))), total: Math.round(U.num(i.price) * U.num(i.qty) * 100) / 100 }));
    return { vente: s.id, ...f, articles };
  },
  /* Cartons et sacs du ticket avec leurs dimensions : à recopier dans Boxtal */
  envoiCartons(s) {
    return (s.items || []).filter(i => i.kind === 'C').map(i => { const c = Store.state.consumables.find(x => x.id === i.pId), d = c ? Stock.consoDims(c) : ''; return d ? `${U.qty(i.qty)} × ${i.name} : ${d}` : ''; }).filter(Boolean);
  },
  _cartonsHTML(s) {
    const l = this.envoiCartons(s);
    return l.length ? `<p class="mt mb0">${U.icon('package')} À recopier dans Boxtal : <b>${l.map(U.esc).join(' · ')}</b></p>` : '<p class="muted mt mb0">Aucun carton avec dimensions sur cette vente : tu les saisiras dans Boxtal.</p>';
  },
  envoiForm(saleId) {
    const s = Store.state.sales.find(x => x.id === saleId); if (!s || !this._can()) return;
    if (s.boxtalOrder) { this._envoiFait(s, true); return; }
    const f = this.envoiChamps(s), pays = this.ENVOI_PAYS.slice();
    if (f.pays && !pays.some(p => p[0] === f.pays)) pays.push([f.pays, f.pays]);
    const inp = (k, l, type, mode) => `<div class="fg"><label for="env_${k}">${l}</label><input type="${type || 'text'}" id="env_${k}" value="${U.esc(f[k])}"${mode ? ` inputmode="${mode}"` : ''} autocomplete="off"></div>`;
    U.modal({ title: U.icon('package') + ' Envoyer vers Boxtal', okLabel: 'Envoyer vers Boxtal', wide: true,
      body: `<p class="muted mt-0">L'envoi apparaîtra dans Boxtal avec cette adresse. Il te restera le carton, le poids et le transporteur à choisir.</p>
        <div class="grid c2">${inp('prenom', 'Prénom')}${inp('nom', 'Nom')}${inp('adresse', 'Adresse')}${inp('cp', 'Code postal')}${inp('ville', 'Ville')}
        <div class="fg"><label for="env_pays">Pays</label><select id="env_pays">${f.pays ? '' : '<option value="">Choisir…</option>'}${pays.map(([k, l]) => `<option value="${U.esc(k)}" ${k === f.pays ? 'selected' : ''}>${U.esc(l)}</option>`).join('')}</select></div>
        ${inp('tel', 'Téléphone', 'tel', 'tel')}${inp('email', 'Email', 'email', 'email')}</div>
        <p class="muted mb0">Les champs vides de la fiche client seront complétés.</p>${this._cartonsHTML(s)}<p class="warn-txt mb0" id="env_msg" role="alert"></p>`,
      onOk: () => { this._envoiGo(s.id); return false; } });
  },
  async _envoiGo(saleId) {
    const s = Store.state.sales.find(x => x.id === saleId), msg = document.getElementById('env_msg'), btn = document.getElementById('modalOk');
    if (!s || !msg || !btn || btn.disabled) return;
    const f = {}; ['prenom', 'nom', 'adresse', 'cp', 'ville', 'pays', 'tel', 'email'].forEach(k => { f[k] = document.getElementById('env_' + k).value.trim(); });
    const miss = this.envoiManque(f);
    if (miss.length) { msg.textContent = 'Il manque ' + miss.join(', ') + '.'; msg.scrollIntoView({ block: 'center' }); return; }
    msg.textContent = ''; btn.disabled = true; btn.textContent = 'Envoi…';
    let r; try { r = await this._invoke({ action: 'envoyer-boxtal', envoi: this.envoiBody(s, f) }); } catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    const open = btn.isConnected;   // fenêtre fermée pendant l'envoi : on enregistre quand même
    if (!r || !r.ok) {
      const t = 'Envoi impossible : ' + ((r && r.error) || 'réponse vide') + '.';
      if (open) { msg.textContent = t; msg.scrollIntoView({ block: 'center' }); btn.disabled = false; btn.textContent = 'Envoyer vers Boxtal'; } else U.toast(t, true);
      return;
    }
    this._envoiSave(s.id, r, f);
    if (open) this._envoiFait(Store.state.sales.find(x => x.id === saleId), r.deja); else U.toast('Vente envoyée vers Boxtal.');
  },
  _envoiSave(saleId, r, f) {
    const s = Store.state.sales.find(x => x.id === saleId); if (!s) return;
    const snap = Store.snapshot('sales', s);
    s.boxtalOrder = { id: r.id, number: String(r.numero || r.id), ts: Date.now() };
    if (!String(s.customerName || '').trim()) s.customerName = [f.prenom, f.nom].filter(Boolean).join(' ');
    const c = Clients.ensure(s.customerName), fill = (k, v) => { if (c && v && !String(c[k] || '').trim()) c[k] = v; };
    fill('address', f.adresse); fill('postcode', f.cp); fill('city', f.ville); fill('country', f.pays === 'FR' ? '' : f.pays); fill('phone', f.tel); fill('email', f.email);
    Store.commitSnapshot(snap, 'vente', `Envoyée vers Boxtal (envoi n° ${s.boxtalOrder.number}) — ${U.frDateTime(s.ts)}`);
    Store.save('sales', 'clients');
    if (App.current === 'ventes') Ventes.render();
  },
  _envoiFait(s, deja) {
    if (!s || !s.boxtalOrder) return;
    U.modal({ title: U.icon('package') + ' Envoi n° ' + U.esc(s.boxtalOrder.number), okLabel: 'Ouvrir Boxtal',
      body: `<p class="mt-0">${deja ? 'Cette vente a déjà été envoyée' : 'La vente est partie'} vers Boxtal. Elle apparaît dans les <b>brouillons d'envois</b> sous le n° <b>#${U.esc(s.boxtalOrder.number)}</b>. Si tu ne la vois pas, clique sur <b>Synchroniser mes boutiques</b>.</p>${this._cartonsHTML(s)}<p class="muted mt mb0">Dans Boxtal, un clic sur un « envoi type » remplit les dimensions.</p>`,
      onOk: () => { U.closeModal(); this.openBoxtal(); } });
  },
  openBoxtal() {
    const w = window.open(this.boxtalUrl(), '_blank');   // pas « noopener » : il ferait renvoyer null même quand l'onglet s'ouvre
    if (w) { try { w.opener = null; } catch (e) { /* rien */ } } else U.toast('Le navigateur a bloqué l\'ouverture de Boxtal : autorise les fenêtres pour l\'appli, ou ouvre ' + this.boxtalUrl(), true);
  },
  async complete(id, number, maintenant = false) {
    try {
      const { data, error } = await Store.sb.functions.invoke('woo-commandes', { body: { action: 'terminer', id, maintenant } });
      if (error || !data || !data.ok) throw new Error((data && data.error) || (error && error.message) || 'erreur inconnue');
      U.toast(data.already ? `Commande n° ${number || id} déjà terminée sur le site.`
        : data.differe ? `Commande n° ${number || id} programmée : « Terminée » sur le site ${this.quandTxt(data.a)}.`
        : `✓ Commande n° ${number || id} passée en « Terminée » sur le site.`);
      this._diff = null;
      if (App.current === 'woo' && typeof Woo !== 'undefined') Woo.render();
    } catch (e) { U.toast(`Commande n° ${number || id} non modifiée sur le site : ${e.message || e}`, true); }
  },

  /* Commandes programmées (en attente de « Terminée ») : liste lue au relais, affichée dans Synchro */
  _diff: null,
  async chargerDifferes() {
    if (this._diffLoading) return;
    this._diffLoading = true;
    try {
      const { data, error } = await Store.sb.functions.invoke('woo-commandes', { body: { action: 'differes' } });
      this._diff = (!error && data && data.ok) ? data.liste : { err: (data && data.error) || (error && error.message) || 'erreur' };
    } catch (e) { this._diff = { err: String(e.message || e) }; }
    this._diffLoading = false;
    const el = document.getElementById('wooDiffList');
    if (el) el.innerHTML = this._diffHtml();
  },
  _diffHtml() {
    const L = this._diff;
    if (!L) return '';
    if (L.err) return `<p class="muted mb0">Commandes programmées indisponibles (${U.esc(L.err)}).</p>`;
    if (!L.length) return '';
    return `<p style="margin:0 0 6px;"><b>Commandes programmées</b></p>` + L.map(r => `<div class="frow" style="gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:6px;">
      <span>n° <b>${U.esc(r.numero || r.id)}</b> → « Terminée » ${U.esc(this.quandTxt(r.a))}${r.erreur ? ` <span class="warn-txt">(dernier essai : ${U.esc(r.erreur)})</span>` : ''}</span>
      <button class="btn-ghost btn-sm fit" onclick="WooCmd.complete(${Number(r.id)}, '${U.esc(String(r.numero || r.id))}', true)" title="Passe la commande en « Terminée » sur le site maintenant (le client reçoit l'email tout de suite)">Envoyer maintenant</button>
      <button class="btn-ghost btn-sm fit" onclick="WooCmd.annulerDiffere(${Number(r.id)})" title="La commande reste « En cours » sur le site">Annuler</button></div>`).join('');
  },
  async annulerDiffere(id) {
    const { data, error } = await Store.sb.functions.invoke('woo-commandes', { body: { action: 'differes-annuler', id } });
    if (error || !data || !data.ok) { U.toast('Annulation impossible : ' + ((data && data.error) || (error && error.message)), true); return; }
    U.toast('Programmation annulée : la commande reste « En cours » sur le site.');
    this._diff = null; this.chargerDifferes();
  },
  /* Réglage des heures d'ouverture : Paramètres → Site internet (déplacé depuis Synchro le 2026-12-16, Antho : « c'est un réglage, pas un outil de synchro ») */
  diffSettings() {
    const r = this.differe();
    return `<h3 style="margin:0 0 4px;">${U.icon('moon')} Commandes terminées hors des heures d'ouverture</h3>
      <p class="muted" style="margin:0 0 6px;">Quand tu passes une commande en « Terminée » en dehors de ces heures, le site ne le fait (et n'envoie l'email au client) qu'au début de la plage suivante. Heure de Paris.</p>
      ${U.seg([{ l: 'Programmer hors des heures', on: r.actif, js: 'WooCmd.setDiffere({ actif: true })' }, { l: 'Toujours tout de suite', on: !r.actif, js: 'WooCmd.setDiffere({ actif: false })' }], { full: true, wrap: true, label: 'Commandes terminées' })}
      ${r.actif ? `<div class="frow" style="gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px;">
        <label>De <select onchange="WooCmd.setDiffere({ debut: Number(this.value) })">${[...Array(24).keys()].map(h => `<option value="${h}"${h === r.debut ? ' selected' : ''}>${h} h</option>`).join('')}</select></label>
        <label>à <select onchange="WooCmd.setDiffere({ fin: Number(this.value) })">${[...Array(24).keys()].map(h => h + 1).map(h => `<option value="${h}"${h === r.fin ? ' selected' : ''}>${h} h</option>`).join('')}</select></label>
      </div>
      <div class="woo-jours" style="margin-top:8px;">${U.seg([1, 2, 3, 4, 5, 6, 0].map(j => ({ l: this.JOURS[j], on: r.jours.includes(j), js: `WooCmd.toggleJour(${j})` })), { full: true, cols: 7, label: 'Jours ouverts' })}</div>
      <p class="muted help mb0" style="margin-top:4px;">Ouvert : ${U.esc(this.plageTxt(r))}. Une commande validée en dehors passe en « Terminée » à ${r.debut} h le jour ouvert suivant. Les commandes programmées se gèrent dans Synchro → Site.</p>` : ''}`;
  },
  /* Bloc complet de Paramètres → Site internet : heures d'ouverture + stock après une vente */
  settingsHtml() {
    return `${this.diffSettings()}
      <h3 style="margin:18px 0 4px;">${U.icon('package')} Stock de l'appli → site</h3>
      <p class="muted" style="margin:0 0 6px;">Après chaque vente directe ou retour d'événement :</p>
      ${U.seg(Woo.STOCK_MODES.map(([k, l]) => ({ l, on: Woo.stockMode() === k, js: `Woo.setStockMode('${k}')` })), { full: true, wrap: true, label: 'Stock du site après une vente' })}
      <p class="muted help mb0" style="margin-top:4px;">Le site retrouve chaque produit par son <b>SKU</b> et reçoit le stock de l'appli, moins les articles des commandes du site pas encore validées. Les ventes en ligne n'envoient rien : le site a déjà retiré son stock. Pour tout renvoyer d'un coup : Synchro → Site → « Forcer la mise à jour du stock ».</p>`;
  },
  /* Commandes programmées, dans Synchro → Site (outil : envoyer maintenant / annuler). Rien d'affiché quand la liste est vide. */
  diffCard() {
    if (this._diff === null) setTimeout(() => this.chargerDifferes(), 0);
    return `<div id="wooDiffList" style="margin-top:12px;">${this._diffHtml()}</div>`;
  },

  /* Résultat du dernier envoi de stock (Synchro → Site) : compteurs + encadré des SKU introuvables avec son bouton « Voir et corriger » (2026-12-16) */
  _lastPushHtml() {
    const P = Woo.lastPushInfo(); if (!P) return '';
    if (P.err) return `<p class="warn-txt mb0" style="margin-top:8px;">${U.icon('triangle-alert')} Dernier envoi échoué (${U.frDateTime(P.at)}) : ${U.esc(P.err)}.</p>`;
    const nf = P.notFound || [], off = nf.filter(k => Woo._isExcluded(k)).length, todo = nf.length - off, err = (P.errors || []).length;
    return `<p class="muted mb0" style="margin-top:8px;">Dernier envoi : ${U.frDateTime(P.at)} · <span class="num">${(P.updated || []).length}</span> modifié(s), <span class="num">${(P.unchanged || []).length}</span> déjà juste(s)${err ? `, <span class="warn-txt">${err} refusé(s) : relance le bouton</span>` : ''}.</p>
      ${nf.length ? `<div class="wooNf-alert${todo ? '' : ' done'}">
        <div>${U.icon(todo ? 'triangle-alert' : 'circle-check')} <b><span class="num">${nf.length}</span> SKU introuvable${nf.length > 1 ? 's' : ''} sur le site</b>${off ? ` <span class="muted">(dont ${off} ${off > 1 ? 'qui ne sont plus envoyés' : 'qui n\'est plus envoyé'})</span>` : ''}
        <div class="muted" style="font-size:.85rem;">Leur stock n'est pas parti : fiche manquante, format absent ou SKU écrit autrement. La liste donne la raison de chacun et de quoi corriger.</div></div>
        <button type="button" class="btn-cta btn-sm fit" onclick="Woo.openNotFound()">${U.icon('search')} Voir et corriger</button></div>` : ''}`;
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
        <button class="btn-ghost btn-sm fit" onclick="WooCmd.relier().then(() => WooCmd.sync()).then(() => App.rerender())" title="Lit les nouvelles commandes et relie les ventes en ligne déjà saisies à leur commande du site">↻ Vérifier maintenant</button>
        <button class="btn-ghost btn-sm fit" onclick="WooCmd.rattraper()" title="Relit les commandes des 30 derniers jours sur le site (au cas où une notification se serait perdue) et rapproche chaque commande de la vente déjà saisie : même client, même montant, vente saisie jusqu'à 30 jours après la commande">⏮ Rattraper les 30 derniers jours</button>
        <button class="btn-cta btn-sm fit" onclick="App.go('paniers')">Voir les paniers en attente</button>
      </div>
      ${this.diffCard()}
      <h2 style="margin-top:18px;">${U.icon('refresh-cw')} Stock du site</h2>
      <p class="muted" style="margin:0 0 6px;">Après un événement ou un inventaire : renvoie d'un coup le stock de l'appli pour les produits avec SKU : mastication, artisanat ou tout, sans passer par l'export et l'import. Les prix ne sont pas touchés.</p>
      ${Woo._canPush() ? `<div class="seg sm" style="margin-bottom:8px" role="radiogroup" aria-label="Produits à envoyer">${Object.entries(Woo.FORCE_CATS).map(([k, t]) => `<button type="button"${Woo.forceCat() === k ? ' class="on"' : ''} role="radio" aria-checked="${Woo.forceCat() === k}" onclick="Woo.setForceCat('${k}')">${t === 'Tout' ? 'Tout le stock' : t}</button>`).join('')}</div><br><button class="btn-cta btn-sm fit" onclick="Woo.forceAll()" title="Envoie au site WooCommerce le stock actuel (box + événement, moins les commandes du site en attente) des produits choisis au-dessus qui ont un SKU">${U.icon('globe')} Forcer la mise à jour du stock</button>` : '<p class="muted mb0">Disponible en mode nuage, compte connecté.</p>'}
      <p class="muted mb0" style="margin-top:8px;font-size:.85rem;">Réglages (stock après une vente, commandes terminées hors des heures d'ouverture) : <a href="#/params" onclick="event.preventDefault();Params._wooOpen=true;App.go('params')">Paramètres → Site internet</a>.</p>
      ${this._lastPushHtml()}
      </div>`;
  }
};
