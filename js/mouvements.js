/* ═══════════ MOUVEMENTS DE STOCK (Antho 2026-12-21 : « j'ai un doute si la déduction a été faite, j'ai aucun moyen de le vérifier ») ═══════════
   Stock → « Mouvements » : tout ce qui a fait bouger une quantité (site, ventes, événements, transferts, inventaires, réceptions, conditionnement, corrections…).

   COMMENT C'EST NOTÉ. Aucune page n'a à y penser : on compare les quantités de l'appli à la dernière photo connue (`_base`)
   · à chaque Store.log (l'entrée du journal dit POURQUOI ça a bougé), · et juste après chaque Store.save d'un stock (rattrape ce qui n'a pas d'entrée).
   Une nouvelle fonction qui touche au stock est donc suivie toute seule ; il suffit qu'elle écrive dans le journal pour avoir la bonne origine (voir `source`).
   Les données reçues d'un autre appareil remettent la photo à jour sans rien noter (`rebase`) : c'est l'appareil d'origine qui a noté le mouvement.

   OÙ C'EST RANGÉ. Table Supabase `stock_mouvements` (supabase_mouvements_2026-12-21.sql), en ajout seul : jamais modifiée ni effacée par l'appli.
   Une ligne n'y part qu'une fois le stock lui-même enregistré (Store.flush → take / done) : une action refusée ne laisse pas de faux mouvement.
   En attendant (hors ligne, table pas encore créée, mode local), les lignes restent dans `localStorage` (touffu_mouvements).

   AVANT LE SUIVI. Les ventes gardent leurs déductions (sale.undoOps) et le journal ses derniers transferts / corrections : `past` les relit. Une déduction
   déjà notée par le suivi porte `mv: 1` (et l'entrée du journal aussi) pour ne pas compter deux fois. */
const Moves = {
  LS: 'touffu_mouvements',
  LS_MAX: 5000,
  TABLE: 'stock_mouvements',
  DOMAIN: { M: 'stockM', A: 'catalogA', C: 'consumables', T: 'materials' },
  KINDS: { M: 'Mastication', A: 'Accessoires', T: 'Matières premières', C: 'Consommables' },
  SOURCES: {
    site: { l: 'Site internet', ico: 'globe', main: true },
    vente: { l: 'Ventes directes', ico: 'store', main: true },
    evenement: { l: 'Événements', ico: 'tent', main: true },
    transfert: { l: 'Transferts', ico: 'shuffle', main: true },
    inventaire: { l: 'Inventaire', ico: 'clipboard-check', main: true },
    reception: { l: 'Réceptions', ico: 'arrow-down-to-line' },
    conditionnement: { l: 'Conditionnement', ico: 'package' },
    fabrication: { l: 'Fabrication', ico: 'wrench' },
    correction: { l: 'Corrections à la main', ico: 'pencil' },
    annulation: { l: 'Annulations', ico: 'refresh-cw' },
    import: { l: 'Imports et restaurations', ico: 'save' }
  },

  /* ───── Suivi ───── */
  _base: null,      // clé → quantités et description au dernier passage
  _pend: [],        // notés, stock pas encore enregistré
  _last: null,      // dernière entrée du journal { entry, t }
  _soon: false,

  _r(n) { return Math.round(U.num(n) * 10000) / 10000; },
  _photo() {
    const S = Store.state, out = new Map(), r = this._r;
    (S.stockM || []).forEach(p => (p.variants || []).forEach(v => {
      const d = { kind: 'M', p_id: p.id, v_id: v.id, nom: p.name || '', variante: Pricing.labelVariant(v) || '', viande: p.meatType || '', sku: v.sku || '' };
      (v.lots || []).forEach(l => out.set('M|' + p.id + '|' + v.id + '|' + l.id, { ...d, lot_id: l.id, lot: l.lotNumber || '', dluo: l.dluo || '', g: r(l.qtyGeneral), e: r(l.qtyEvent) }));
    }));
    (S.catalogA || []).forEach(a => out.set('A|' + a.id, { kind: 'A', p_id: a.id, nom: a.name || '', variante: a.sizeLabel || '', sku: a.sku || '', g: r(a.stockGeneral), e: r(a.stockEvent) }));
    (S.consumables || []).forEach(c => out.set('C|' + c.id, { kind: 'C', p_id: c.id, nom: c.name || '', variante: c.dimensions || '', sku: c.sku || '', g: r(c.qty), e: 0 }));
    (S.materials || []).forEach(m => out.set('T|' + m.id, { kind: 'T', p_id: m.id, nom: m.name || '', variante: '', sku: m.sku || '', g: r(m.qty), e: 0 }));
    return out;
  },
  _ops() { return new Map((Store.state.sales || []).map(s => [s.id, (s.undoOps || []).length])); },
  /* Nouvelle photo sans rien noter : données chargées (démarrage, autre appareil, autre onglet) */
  rebase() { if (!Store.state) return; this._base = this._photo(); this._baseOps = this._ops(); },

  onLog(entry) {
    if (!this._base) return;
    entry.mv = 1;
    this._last = { entry, t: Date.now() };
    this.capture(entry);
  },
  onSave(domains) {
    if (!this._base || this._soon || !domains.some(d => Object.values(this.DOMAIN).includes(d))) return;
    this._soon = true;
    Promise.resolve().then(() => {   // après la fin de l'action en cours : elle a pu continuer à toucher au stock
      this._soon = false;
      try { this.capture(this._last && Date.now() - this._last.t < 1500 ? this._last.entry : null); } catch (e) { console.error(e); }
    });
  },
  /* Compare à la dernière photo et note les différences. Renvoie les lignes notées. */
  capture(entry) {
    if (!this._base) return [];
    const now = this._photo(), old = this._base, rows = [];
    const add = (d, dg, de, ag, ae) => { if (dg || de) rows.push({ d, dg, de, ag, ae }); };
    now.forEach((d, k) => { const o = old.get(k); add(d, this._r(d.g - (o ? o.g : 0)), this._r(d.e - (o ? o.e : 0)), d.g, d.e); });
    old.forEach((o, k) => { if (!now.has(k)) add(o, this._r(-o.g), this._r(-o.e), 0, 0); });   // lot vidé puis retiré, lot ou produit supprimé
    this._base = now;
    if (!rows.length) { this._baseOps = this._ops(); return []; }
    const why = this.source(entry), ts = Date.now(), qui = (entry && entry.user) || Store.session?.user?.email || '';
    const total = new Map();   // stock de la variante après le mouvement, tous lots réunis
    now.forEach(d => { const k = d.kind + d.p_id + '|' + (d.v_id || ''); total.set(k, this._r((total.get(k) || 0) + d.g + d.e)); });
    const out = rows.map(({ d, dg, de, ag, ae }) => ({
      id: U.uid(), ts, qui, kind: d.kind, p_id: d.p_id, v_id: d.v_id || '', lot_id: d.lot_id || '', nom: d.nom, variante: d.variante, viande: d.viande || '', sku: d.sku,
      lot: d.lot || '', dluo: d.dluo || '', dg, de, ag, ae, reste: total.get(d.kind + d.p_id + '|' + (d.v_id || '')) || 0, src: why.src, txt: why.txt, sale_id: why.sale || ''
    }));
    this._pend.push(...out);
    // Déductions de vente que ce passage vient de noter : `past` ne les relira pas
    (Store.state.sales || []).forEach(s => { const o = s.undoOps || []; for (let i = this._baseOps.get(s.id) || 0; i < o.length; i++) o[i].mv = 1; });
    this._baseOps = this._ops();
    if (typeof Woo !== 'undefined' && Woo.trackMoves) Promise.resolve().then(() => { try { Woo.trackMoves(out, entry); } catch (e) { console.error(e); } });   // le site doit suivre (après l'enregistrement en cours)
    return out;
  },

  /* Pourquoi ça a bougé : { src, txt, sale } d'après l'entrée du journal. Pas de montant dans le texte (l'équipe lit cette page). */
  source(entry) {
    if (!entry) return { src: 'correction', txt: '' };
    const a = entry.action, lab = String(entry.label || ''), u = entry.undo || {};
    const txt = lab.replace(/\s*[—·(:]?\s*-?\d[\d\s.,]*€(\s*\))?/g, '').trim();
    if (a === 'annulation' || a === 'refaire' || (a === 'vente' && /annulée|supprimée|retirée/i.test(lab))) return { src: 'annulation', txt };
    if (a === 'vente') {
      const ids = u.type === 'sale' ? [u.data.saleId] : [...new Set((Array.isArray(u.data) ? u.data : []).filter(x => x.domain === 'sales').map(x => x.id))];
      const s = ids.length && (Store.state.sales || []).find(x => x.id === ids[0]);
      if (!s) return { src: 'vente', txt };
      const w = this.saleWhy(s);
      return ids.length > 1 ? { src: w.src, txt } : u.type === 'sale' ? w : { ...w, txt: w.txt + ' · ' + txt };
    }
    if (a === 'achat' || /réception d'achat/i.test(lab) || /^Lot ajouté/.test(lab)) return { src: 'reception', txt };
    if (a === 'conditionnement' || /^(Conditionnement complété|Lot conditionné)/.test(lab)) return { src: 'conditionnement', txt };
    if (a === 'import' || a === 'restauration') return { src: 'import', txt };
    if (this.SOURCES[a]) return { src: a, txt };   // inventaire, transfert, fabrication
    return { src: 'correction', txt };
  },
  saleWhy(s) {
    const k = Ventes._saleKind(s), who = String(s.customerName || '').trim();
    const l = k === 'online' ? (s.wooOrder ? 'Commande du site n° ' + s.wooOrder : 'Vente en ligne') : k === 'event' ? 'Événement' + (s.eventName ? ' ' + s.eventName : '') : 'Vente directe';
    return { src: k === 'online' ? 'site' : k === 'event' ? 'evenement' : 'vente', txt: l + (who ? ' · ' + who : ''), sale: s.id };
  },

  /* ───── Rangement ───── */
  take() { if (this._soon) this.capture(this._last && Date.now() - this._last.t < 1500 ? this._last.entry : null); const r = this._pend; this._pend = []; return r; },
  giveBack(rows) { this._pend = rows.concat(this._pend); },
  /* Fin d'un enregistrement : stock accepté → la ligne part ; refusé (droits) → oubliée ; pas encore parti → on attend */
  done(rows, sent, denied) {
    if (!rows.length) return;
    const ok = rows.filter(r => sent.includes(this.DOMAIN[r.kind]));
    this.giveBack(rows.filter(r => !sent.includes(this.DOMAIN[r.kind]) && !(denied || []).includes(this.DOMAIN[r.kind])));
    if (!ok.length) return;
    this._setBox(this.box().concat(ok));
    this.send();
  },
  box() { try { const a = JSON.parse(localStorage.getItem(this.LS) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } },
  _setBox(a) { try { localStorage.setItem(this.LS, JSON.stringify(a.slice(-this.LS_MAX))); } catch (e) { console.error('mouvements', e); } },
  _wire(r) { return { ...r, ts: new Date(r.ts).toISOString() }; },
  noTable: false,   // la table n'existe pas encore dans Supabase
  async send() {
    if (!Store.remote || this._sending) return;
    this._sending = true;
    try {
      for (;;) {
        const part = this.box().slice(0, 300);
        if (!part.length) break;
        const { error } = await Store.sb.from(this.TABLE).upsert(part.map(r => this._wire(r)), { onConflict: 'id', ignoreDuplicates: true });
        if (error) { this.noTable = this._missing(error); console.warn('mouvements non envoyés', error); break; }
        this.noTable = false;
        part.forEach(r => this._seen.set(r.id, r));
        const gone = new Set(part.map(r => r.id));
        this._setBox(this.box().filter(r => !gone.has(r.id)));
      }
    } catch (e) { console.warn('mouvements non envoyés', e); }
    finally { this._sending = false; }
  },
  _missing(e) { return !!e && (e.code === '42P01' || e.code === 'PGRST205'); },

  /* ───── Lecture ───── */
  _seen: new Map(),      // lignes lues dans la table (id → ligne)
  _from: Infinity,       // lues depuis cette date
  MAX_READ: 20000,
  cut: false,            // période trop longue : seules les plus récentes sont lues
  err: '',
  async load(from) {
    if (!Store.remote || this._loading) return;
    this._loading = true;
    try {
      await this.send();
      const got = [];
      this.err = ''; this.cut = false;
      for (let at = 0; ; at += 1000) {
        if (at >= this.MAX_READ) { this.cut = true; break; }
        const { data, error } = await Store.sb.from(this.TABLE).select('*').gte('ts', new Date(from).toISOString()).order('ts', { ascending: false }).order('id').range(at, at + 999);
        if (error) { this.noTable = this._missing(error); if (!this.noTable) this.err = error.message || 'erreur'; break; }
        this.noTable = false;
        got.push(...data);
        if (data.length < 1000) break;
      }
      got.forEach(r => this._seen.set(r.id, { ...r, ts: new Date(r.ts).getTime(), dg: U.num(r.dg), de: U.num(r.de), ag: U.num(r.ag), ae: U.num(r.ae), reste: U.num(r.reste) }));
      if (!this.err) this._from = Math.min(this._from, from);
    } catch (e) { this.err = (e && e.message) || String(e); }
    finally { this._loading = false; this._at = Date.now(); }
  },

  _desc(kind, pId, vId) {
    if (kind === 'M') { const p = (Store.state.stockM || []).find(x => x.id === pId), v = p && (p.variants || []).find(x => x.id === vId); return p ? { nom: p.name || '', viande: p.meatType || '', variante: v ? Pricing.labelVariant(v) : '', sku: (v && v.sku) || '' } : null; }
    const o = (Store.state[this.DOMAIN[kind]] || []).find(x => x.id === pId);
    return o ? { nom: o.name || '', viande: '', variante: kind === 'A' ? o.sizeLabel || '' : kind === 'C' ? o.dimensions || '' : '', sku: o.sku || '' } : null;
  },
  /* Mouvements d'avant le suivi, relus dans les ventes et le journal (sans le stock restant : il n'était pas noté).
     + articles vendus mais PAS déduits (stock épuisé, ou « à traiter » après un événement) : `miss` = quantité. */
  past() {
    const out = [], base = { lot: '', dluo: '', v_id: '', dg: 0, de: 0, ag: null, ae: null, reste: null, qui: '', old: true };
    (Store.state.sales || []).forEach(s => {
      if (s.historical) return;
      const why = this.saleWhy(s), by = new Map(), names = new Map((s.items || []).map(i => [i.kind + '|' + i.pId, i]));
      (s.undoOps || []).forEach(op => {
        if (op.mv) return;
        const k = [op.kind, op.pId, op.vId || '', op.lId || ''].join('|');
        if (!by.has(k)) {
          const it = names.get(op.kind + '|' + op.pId) || {}, m = op.lotMeta || {};
          by.set(k, { ...base, id: 'v' + s.id + k, ts: s.ts, kind: op.kind, p_id: op.pId, v_id: op.vId || '', ...(this._desc(op.kind, op.pId, op.vId) || { nom: it.name || 'Produit supprimé', viande: '', variante: it.label || '', sku: it.sku || '' }),
            lot: m.lotNumber || '', dluo: m.dluo || '', src: why.src, txt: why.txt + (s.cancelled ? ' · vente annulée ensuite, stock remis' : ''), sale_id: s.id });
        }
        const r = by.get(k);
        if (/Event$/.test(op.field || '')) r.de = this._r(r.de - op.qty); else r.dg = this._r(r.dg - op.qty);
      });
      out.push(...by.values());
      if (!s.cancelled) (s.items || []).forEach((i, n) => {
        if (i.kind === 'C' || (i.todo && i.todo !== 'open')) return;
        const q = i.deducted === false ? (i.todo === 'open' ? U.num(i.qty) : 0) : U.num(i.missing);
        if (q > 0) out.push({ ...base, id: 'x' + s.id + n, ts: s.ts, kind: i.kind || 'M', p_id: i.pId || '', v_id: i.vId || '', ...(this._desc(i.kind, i.pId, i.vId) || { nom: i.name || i.desc || 'Sans nom', viande: '', variante: i.label || '', sku: i.sku || '' }), miss: q, todo: i.todo === 'open', src: why.src, txt: why.txt, sale_id: s.id });
      });
    });
    (Store.state.journal || []).forEach(j => {
      const u = j.undo, d = u && u.data; if (j.mv || !d) return;
      const row = (vId, lId, dg, de, src, n) => {
        const w = this._desc('M', d.pId, vId); if (!w) return;
        const f = Stock.findLot(d.pId, vId, lId), l = f ? f.lot : {};
        out.push({ ...base, id: 'j' + j.id + n, ts: j.ts, qui: j.user || '', kind: 'M', p_id: d.pId, v_id: vId, ...w, lot: l.lotNumber || '', dluo: l.dluo || '', dg: this._r(dg), de: this._r(de), src, txt: j.label, sale_id: '' });
      };
      if (u.type === 'lotTransfer') row(d.vId, d.lId, d.dir === 'ge' ? -d.n : d.n, d.dir === 'ge' ? d.n : -d.n, 'transfert', 0);
      else if (u.type === 'setQty') {
        const to = U.num(String(j.label).split('→').pop().replace(/\s/g, '').replace(',', '.')), q = to - U.num(d.before);
        if (q) row(d.vId, d.lId, d.field === 'qtyEvent' ? 0 : q, d.field === 'qtyEvent' ? q : 0, 'correction', 0);
      } else if (u.type === 'condition') { row(d.vId, d.lId, -d.fromG, d.fromG - d.consumed, 'conditionnement', 0); row(d.tvId, d.destLotId, d.n, 0, 'conditionnement', 1); }
    });
    return out;
  },
  /* Commandes du site reçues mais pas encore passées en vente : le stock de l'appli n'a pas bougé */
  waiting() {
    return (Store.state.baskets || []).filter(b => b.woo && !b.woo.cancelled).flatMap(b => (b.items || []).filter(i => i.kind !== 'C' && U.num(i.qty) > 0).map(i => ({
      ts: b.ts, kind: i.kind || 'M', p_id: i.pId || '', v_id: i.vId || '', ...(this._desc(i.kind, i.pId, i.vId) || { nom: i.name || '', viande: '', variante: i.label || '', sku: i.sku || '' }),
      q: U.num(i.qty), src: 'site', txt: 'Commande du site n° ' + (b.woo.number || b.woo.id) + (b.name ? ' · ' + b.name : '')
    })));
  },
  all() {
    const m = new Map(this._seen);
    this.box().concat(this._pend).forEach(r => m.set(r.id, r));
    return [...m.values()].concat(this.past()).sort((a, b) => b.ts - a.ts);
  },

  /* ───── Écran (Stock → Mouvements) ───── */
  PERIODS: [['7', '7 jours'], ['30', '30 jours'], ['90', '3 mois'], ['365', '12 mois'], ['all', 'Tout']],
  f: { q: '', kind: 'all', meat: 'all', variants: [], variantsOpen: false, src: 'all', per: '30', pid: '' },
  _meatOpen: false,
  _n: 100,
  since() { const p = this.f.per; if (p === 'all') return 0; const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime() - (U.num(p) - 1) * 864e5; },
  /* Tous les filtres sauf l'origine et la période (les compteurs des puces en ont besoin) */
  match(r) {
    const f = this.f;
    if (f.pid && r.p_id !== f.pid) return false;
    if (f.kind !== 'all' && r.kind !== f.kind) return false;
    if (f.meat !== 'all' && String(r.viande || '').toLowerCase() !== f.meat.toLowerCase()) return false;
    if (f.variants.length && !(r.kind === 'M' && f.variants.includes(r.variante))) return false;
    return !f.q || U.has([r.nom, r.variante, r.viande, r.sku, r.lot, r.txt, (this.SOURCES[r.src] || {}).l].join(' '), f.q);
  },
  filtered() { const lo = this.since(); return this.all().filter(r => r.ts >= lo && this.match(r)); },

  set(k, v) { this.f[k] = v; this._n = 100; this.draw(); },
  setMeat(v) { this._meatOpen = false; this.set('meat', v); },
  toggleVariant(v) { Stock._toggleIn(this.f.variants, v); this.set('variants', this.f.variants); },
  allVariants(on) { this.set('variants', on ? Stock.allVariantGroups().flatMap(g => g.items) : []); },
  /* Depuis une fiche du Stock ou une ligne : l'historique d'un seul produit */
  product(id) {
    Object.assign(this.f, { q: '', kind: 'all', meat: 'all', variants: [], src: 'all', pid: id });
    if (this.f.per === '7' || this.f.per === '30') this.f.per = '90';
    this._n = 100;
    Stock.tab = 'mouvements'; Stock.focusId = null; Stock.focusVid = null;
    if (typeof App !== 'undefined' && App.current === 'stock') { Stock.render(); window.scrollTo(0, 0); } else App.go('stock');
  },
  reset() { Object.assign(this.f, { q: '', kind: 'all', meat: 'all', variants: [], src: 'all', pid: '' }); this._n = 100; this.draw(); },

  async render() {
    U.syncFilters('stock_mouvements', this.f);
    this.draw();
    const from = this.since();
    if (Store.remote && !this._loading && (from < this._from || Date.now() - (this._at || 0) > 30000)) await this.reload();
  },
  async reload() {
    const p = this.load(this.since());
    this.draw();
    await p;
    if (App.current === 'stock' && Stock.tab === 'mouvements') { const id = document.activeElement && document.activeElement.id; this.draw(); if (id === 'mv_q') U.refocus('mv_q'); }
    if (Store.remote && !this.err && !this.noTable && this.since() < this._from) this.reload();   // la période a été élargie pendant la lecture
  },
  setPeriod(p) { this.f.per = p; this._n = 100; this.draw(); if (Store.remote && this.since() < this._from) this.reload(); },

  _day(ts) {
    const d = new Date(ts), k = x => x.toDateString(), y = new Date(); y.setDate(y.getDate() - 1);
    const s = k(d) === k(new Date()) ? 'Aujourd\'hui' : k(d) === k(y) ? 'Hier' : d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
    return s.charAt(0).toUpperCase() + s.slice(1);
  },
  _sg(n) { return (n > 0 ? '+' : '−') + U.qty(Math.abs(n)); },
  _qty(r) {
    if (r.miss) return `<span class="mv-q miss"><b class="num">${U.qty(r.miss)}</b> non déduit${r.miss > 1 ? 's' : ''}</span>`;
    const two = r.kind === 'M' || r.kind === 'A';
    const one = (l, d, after) => d ? `<span class="mv-q ${d > 0 ? 'in' : 'out'}">${l ? `<small>${l}</small> ` : ''}<b class="num">${this._sg(d)}</b>${after === null || after === undefined ? '' : `<small class="num" title="${r.lot ? 'Reste dans ce lot' : 'Reste'}"> → ${U.qty(after)}</small>`}</span>` : '';
    return one(two ? 'Box' : '', r.dg, r.ag) + one('Évén.', r.de, r.ae);
  },
  _who(r) { return r.qui && typeof Team !== 'undefined' ? Team.name(String(r.qui).toLowerCase()) : ''; },
  _row(r) {
    const e = U.esc, s = this.SOURCES[r.src] || this.SOURCES.correction, who = this._who(r);
    const meta = [new Date(r.ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }), who, r.lot ? 'lot ' + r.lot : '', r.dluo ? 'DLUO ' + U.frDate(r.dluo) : '', r.reste === null || r.miss || r.kind !== 'M' ? '' : `${U.qty(r.reste)} en stock après, tous lots`].filter(Boolean);
    return `<div class="mv-row">
        <span class="mv-ico" title="${e(s.l)}">${U.icon(s.ico)}</span>
        <div class="mv-main">
          ${r.p_id ? `<button type="button" class="mv-name" onclick="Moves.product('${e(r.p_id)}')" title="Voir tous les mouvements de ce produit">${e(r.nom)}</button>` : `<b>${e(r.nom)}</b>`}${r.variante ? ` <span class="badge info">${e(r.variante)}</span>` : ''}
          <div class="mv-txt">${e(r.txt || s.l)}${r.miss ? (r.todo ? ' · <a href="#/ventes/traiter">article à traiter</a>' : ' · stock épuisé au moment de la vente') : ''}</div>
          <div class="muted mv-meta">${e(meta.join(' · '))}</div>
        </div>
        <div class="mv-qs">${this._qty(r)}</div>
      </div>`;
  },
  _waitHtml(list) {
    if (!list.length) return '';
    const n = list.length;
    return `<div class="card mv-wait"><h2>${U.icon('hourglass')} Commandes du site pas encore déduites</h2>
      <p class="muted">Ces articles sont commandés sur le site, mais leur commande n'est pas encore passée en vente : le stock de l'appli n'a pas bougé. <a href="#/paniers">Ouvrir Paniers</a></p>
      ${U.fold('mv_wait', n, list.map(r => `<div class="mv-row"><span class="mv-ico">${U.icon('globe')}</span><div class="mv-main"><b>${U.esc(r.nom)}</b>${r.variante ? ` <span class="badge info">${U.esc(r.variante)}</span>` : ''}<div class="mv-txt">${U.esc(r.txt)}</div></div><div class="mv-qs"><span class="mv-q miss"><b class="num">${U.qty(r.q)}</b> à déduire</span></div></div>`).join(''), { limit: 4, h: 250, unit: 'articles' })}
    </div>`;
  },

  draw() {
    const body = document.getElementById('stockBody'); if (!body) return;
    const f = this.f, S = Store.state.settings, base = this.filtered();
    const cnt = {}; base.forEach(r => { cnt[r.src] = (cnt[r.src] || 0) + 1; });
    const list = f.src === 'all' ? base : base.filter(r => r.src === f.src);
    const chip = (id, l, ico, n) => `<button type="button" class="inv-chip${f.src === id ? ' on' : ''}" aria-pressed="${f.src === id}" onclick="Moves.set('src','${id}')">${ico ? U.icon(ico) : ''}<span>${l}</span> <span class="num">${n}</span></button>`;
    const groups = Stock.allVariantGroups(), sum = list.reduce((a, r) => { const d = U.num(r.dg) + U.num(r.de); if (d > 0) a.i += d; else a.o -= d; if (r.miss) a.m += r.miss; return a; }, { i: 0, o: 0, m: 0 });
    const pName = f.pid && (['M', 'A', 'C', 'T'].map(k => this._desc(k, f.pid)).find(Boolean) || base.find(r => r.p_id === f.pid) || { nom: 'Produit supprimé' }).nom;
    const sp = f.pid && Store.state.stockM.find(p => p.id === f.pid);
    const now = sp ? (sp.variants || []).flatMap(v => v.lots || []).reduce((a, l) => ({ g: a.g + U.num(l.qtyGeneral), e: a.e + U.num(l.qtyEvent) }), { g: 0, e: 0 }) : null;
    const wait = f.src === 'all' || f.src === 'site' ? this.waiting().filter(r => this.match(r)) : [];
    const filt = f.q || f.kind !== 'all' || f.meat !== 'all' || f.variants.length || f.src !== 'all' || f.pid;
    let day = '', rows = '';
    list.slice(0, this._n).forEach(r => { const d = this._day(r.ts); if (d !== day) { rows += `<h3 class="mv-day">${d}</h3>`; day = d; } rows += this._row(r); });
    const note = Store.remote && this.noTable ? `<div class="card mv-wait"><h2>${U.icon('triangle-alert')} Historique gardé sur cet appareil seulement</h2><p class="muted mb0">La table des mouvements n'existe pas encore dans Supabase : colle une fois le fichier <b>supabase_mouvements_2026-12-21.sql</b> dans SQL Editor. Les mouvements déjà notés ici partiront tout seuls ensuite.</p></div>`
      : this.err ? `<div class="card mv-wait"><p class="mb0">${U.icon('triangle-alert')} L'historique n'a pas pu être lu (${U.esc(this.err)}). La liste ci-dessous est incomplète. <button class="btn-ghost btn-sm" onclick="Moves.reload()">Réessayer</button></p></div>` : '';
    body.innerHTML = `
      <div class="card mv-filters">
        <div class="grid c4">
          <div class="fg mb0"><label>Recherche</label><input id="mv_q" value="${U.esc(f.q)}" placeholder="produit, SKU, lot, client, n° de commande…" oninput="Moves.set('q',this.value);U.refocus('mv_q')"></div>
          <div class="fg mb0"><label>Type de viande</label>${U.meatFilter({ current: f.meat, meats: S.meatTypes, count: Store.state.stockM.length, setter: 'Moves.setMeat', openState: this._meatOpen, openSetter: 'Moves._meatOpen' })}</div>
          <div class="fg mb0"><label>Grammage / variante</label>${U.multiSelect({ groups, selected: f.variants, toggle: 'Moves.toggleVariant', setAll: 'Moves.allVariants', open: f.variantsOpen, onOpen: '(o=>{Moves.f.variantsOpen=o})' })}</div>
          <div class="fg mb0"><label>Catégorie</label>${U.customSelect({ value: f.kind, options: [{ v: 'all', l: 'Toutes' }].concat(Object.entries(this.KINDS).map(([v, l]) => ({ v, l }))), onPick: "(v=>Moves.set('kind',v))" })}</div>
        </div>
        <div class="mv-line"><span class="inv-lbl">Période</span>${U.seg(this.PERIODS.map(([v, l]) => ({ l, on: f.per === v, js: `Moves.setPeriod('${v}')` })), { sm: true, label: 'Période' })}
          ${filt ? `<button type="button" class="btn-ghost btn-sm" onclick="Moves.reset()">${U.icon('x')} Effacer les filtres</button>` : ''}</div>
        <div class="mv-line mv-chips"><span class="inv-lbl">Origine</span>${chip('all', 'Toutes', '', base.length)}${Object.entries(this.SOURCES).filter(([k, s]) => s.main || cnt[k] || f.src === k).map(([k, s]) => chip(k, s.l, s.ico, cnt[k] || 0)).join('')}</div>
      </div>
      ${note}
      ${f.pid ? `<div class="card mv-prod"><div><h2>${U.esc(pName)}</h2>${now ? `<p class="muted mb0">En stock maintenant : box <b class="num">${U.qty(now.g)}</b> · événement <b class="num">${U.qty(now.e)}</b></p>` : ''}</div>
        <div class="mv-line">${sp ? `<a class="btn btn-ghost btn-sm" href="#/stock/mastication/${sp.id}">${U.icon('package')} Voir la fiche</a>` : ''}<button type="button" class="btn-ghost btn-sm" onclick="Moves.set('pid','')">${U.icon('x')} Tous les produits</button></div></div>` : ''}
      ${this._waitHtml(wait)}
      <div class="card">
        <div class="mv-head"><h2>${U.icon('clock')} ${list.length} mouvement${list.length > 1 ? 's' : ''}</h2>
          <span class="muted">sorties <b class="num">${U.qty(sum.o)}</b> · entrées <b class="num">${U.qty(sum.i)}</b>${sum.m ? ` · <span class="warn-txt">non déduits <b class="num">${U.qty(sum.m)}</b></span>` : ''}${this._loading ? ' · lecture en cours…' : ''}</span></div>
        ${rows || `<div class="empty">${U.icon('clock')}<p>${this._loading ? 'Lecture de l\'historique…' : 'Aucun mouvement avec ces filtres.'}</p></div>`}
        ${list.length > this._n ? `<button type="button" class="btn-ghost mt" onclick="Moves._n+=200;Moves.draw()">Afficher ${Math.min(200, list.length - this._n)} de plus (${list.length - this._n} restants)</button>` : ''}
        ${this.cut ? '<p class="muted mt">Période très longue : seuls les mouvements les plus récents sont affichés. Choisis une période plus courte.</p>' : ''}
        ${list.some(r => r.old && !r.miss) ? `<p class="muted mt">${U.icon('info')} Les mouvements sans « → reste » datent d'avant la mise en place de l'historique : ils sont relus dans les ventes et le journal. Les écarts des anciens inventaires n'avaient pas été gardés.</p>` : ''}
      </div>`;
  }
};
