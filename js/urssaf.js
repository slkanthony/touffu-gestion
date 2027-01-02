/* ═══════════ Compte rendu URSSAF (2027-01-01, Antho) — Compta → bouton « Compte rendu URSSAF » ═══════════
   Le chiffre d'affaires d'un mois, ligne par ligne, avec cases à cocher et image à envoyer.
   RÈGLES (à ne pas changer sans adapter le test 91) :
   · Site internet : chaque commande compte pour son TOTAL FACTURÉ AU CLIENT (`total` WooCommerce : articles + port − codes promo), jamais le net
     après frais Stripe, et au mois où la COMMANDE a été passée (pas celui où Antho l'a validée en vente dans l'appli).
     La liste vient du site en direct (relais, action « origines »), complétée par la table woo_commandes (nom du client, paiement).
   · En direct : toutes les autres ventes de l'appli (événements, retraits, virements, espèces), articles + port facturé.
   · Jamais deux fois la même vente : une vente « en ligne » de l'appli est déjà comptée par sa commande. Si aucune commande ne lui correspond, elle est
     montrée « à vérifier », non cochée (cochée si le site n'a pas pu être lu : c'est alors la seule trace).
   · Annulée, remboursée, échouée, jamais payée : pas dans la liste (le nombre est affiché).
   · Remboursement (Antho 2027-01-01 : « si c'est un remboursement, je ne l'ai pas encaissé ») : toujours déduit de SA commande, au mois de la commande,
     quelle que soit sa date. Fait un mois suivant : rappelé ce mois-là (d.back), car une période déjà déclarée se corrige par une déclaration rectificative.
     L'article remboursé donne la nature du montant retiré ; sans article, au prorata de la commande.
   · Liquide (Antho 2027-01-02) : part payée en espèces, à part, car elle n'arrive pas sur le compte ; le reste se compare aux virements (avant frais Stripe / SumUp).
   · Nature (Antho 2027-01-01) : achat-revente (mastication) ou artisanat (accessoires), d'après les articles de la vente reliée, sinon ceux de la commande
     (SKU, association mémorisée). Le port suit les articles au prorata. Un article inconnu est classé d'après son nom et reste modifiable (meta.urssafNat).
   · Clôturer sans facturer (Antho 2027-01-02) : client qui ne paiera pas ; plus jamais comptée ni reproposée, à rouvrir depuis son mois d'origine.
   · Report : une ligne décochée est proposée, non cochée, dans les périodes suivantes (12 mois) ; cochée là, elle n'est comptée que là.
   Période : 'AAAA-MM' ou 'AAAA-Tn' (déclaration au trimestre). meta.urssafPick { clé de ligne: 0 (pas comptée) | 'AAAA-MM' (comptée ce mois-là) | 'clos' (sans suite) | 'retire' (sans suite et hors de la liste) },
   seulement ce qui diffère du choix par défaut. Alerte : settings.urssafAlert { on, from, to } + meta.urssafDone (partagé avec la Compta). Réservé à l'admin. */
const Urssaf = {
  KO: ['cancelled', 'refunded', 'failed', 'trash', 'pending', 'checkout-draft', 'auto-draft', 'draft', 'envoi-direct'],
  NOTE: 'L\'URSSAF attend le montant facturé au client, pas le net reçu après les frais Stripe.',
  month: '', orders: [], live: false, refunds: false, busy: false, err: '', _seq: 0,

  /* ---------- Calcul ---------- */
  _r(v) { return Math.round(U.num(v) * 100) / 100; },
  _monthName(k) { const [y, m] = k.split('-'); return ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'][+m - 1] + ' ' + y; },
  _label(per) { const q = /^(\d{4})-T(\d)$/.exec(per); return q ? q[2] + (q[2] === '1' ? 'er' : 'e') + ' trimestre ' + q[1] : this._monthName(per); },
  /* Période → { from, to } (ms, to exclu), heure locale */
  range(per) {
    const q = /^(\d{4})-T(\d)$/.exec(per), y = q ? +q[1] : +per.slice(0, 4), m = q ? (+q[2] - 1) * 3 : +per.slice(5) - 1;
    return { from: new Date(y, m, 1).getTime(), to: new Date(y, m + (q ? 3 : 1), 1).getTime() };
  },
  _lastMonth(per) { return U.monthKey(this.range(per).to - 43200000); },
  _has(per, k) { const r = this.range(per), t = new Date(+k.slice(0, 4), +k.slice(5) - 1, 2).getTime(); return t >= r.from && t < r.to; },   // le mois k est-il dans la période ?

  /* ---------- Nature : part artisanat d'une ligne ---------- */
  _craftName(n) {
    const cats = (Store.state.settings.accCategories || []).map(c => WooCmd._nk(c)).filter(c => c && c !== 'autre'), t = ' ' + WooCmd._nk(n).replace(/s\b/g, '') + ' ';
    return ['laisse', 'longe', 'collier', 'harnai', 'poignee', 'porte cle', 'sangle', 'mousqueton', 'medaille', 'personnalisation'].concat(cats.map(c => c.replace(/s\b/g, ''))).some(c => t.includes(' ' + c + ' '));
  },
  /* → { a: €, u: € artisanat + revente dont la nature est devinée } ; fix = choix d'Antho ('a' | 'm') pour la part devinée */
  nature(amount, sale, order, by, fix) {
    let m = 0, a = 0, um = 0, ua = 0;
    const guess = (n, v) => { if (this._craftName(n)) ua += v; else um += v; };
    ((sale && sale.items) || []).forEach(i => {
      const v = U.num(i.price) * U.num(i.qty); if (!v || i.kind === 'C') return;
      if (i.kind === 'A') a += v; else if (!i.pId && (this._craftName(i.name) || /^(commande|montant personnalis)/i.test(String(i.name || '').trim()))) guess(i.name, v); else m += v;   // ticket SumUp importé : article sans fiche
    });
    if (!(m + a + um + ua > 0)) ((order && order.items) || []).forEach(l => {
      const v = U.num(l.total); if (!v) return;
      if (WooCmd.panierCfgOf(l) || (typeof Gaspi !== 'undefined' && Gaspi.of(l))) { m += v; return; }
      const u = by && WooCmd.unitOf(l, by);
      if (!u) guess(l.name, v); else if (u.kind === 'A') a += v; else m += v;
    });
    const t = m + a + um + ua; if (!(t > 0)) return { a: fix === 'a' ? amount : 0, u: amount, g: fix || 'm' };   // aucun détail d'article
    const g = fix || (ua && um ? '' : ua ? 'a' : 'm'), art = a + (fix ? (fix === 'a' ? um + ua : 0) : ua);
    return { a: this._r(amount * art / t), u: this._r(amount * (um + ua) / t), g };
  },
  _refs(o) { return (o.refunds || []).map(r => ({ id: r.id, ts: Date.parse(r.date || ''), total: this._r(Math.abs(U.num(r.total))), items: r.items || [] })).filter(r => r.total > 0); },
  /* Nature du reste d'une commande en partie remboursée. L'appli peut avoir la vente d'origine ou la vente déjà corrigée : elle ne sert que si son montant
     est celui facturé au départ (ou si la commande n'a pas de détail). */
  _natNet(gross, net, s, o, by, fix) {
    const ok = s && Math.abs(U.num(s.total) + U.num(s.shippingFeeCollected) - gross) <= 0.05, G = this.nature(gross, ok || !(o.items || []).length ? s : null, o, by, fix);
    const R = this._refs(o).map(r => r.items.length ? this.nature(r.total, null, r, by, fix) : { a: G.a * r.total / gross, u: G.u * r.total / gross });
    const left = k => this._r(Math.min(net, Math.max(0, R.reduce((x, v) => x - v[k], G[k]))));
    return { a: left('a'), u: left('u'), g: G.g };
  },
  CASH: /esp[eè]ces|liquide|\bcash\b|\bcod\b/i,   // libellé de paiement d'une commande du site
  /* Période (ou { from, to }), commandes du site, ventes de l'appli → { site: [ligne], direct: [ligne], skipped, back: remboursements faits dans la période sur une commande d'un mois précédent }.
     ligne = { key, ts, who, info, amount, a (part artisanat), u (part de nature devinée), g, on (choix par défaut), flag: '' | 'wait' | 'check' | 'dup' | 'avoir' | 'late' | 'moved', flagTxt } */
  build(per, orders, sales, live) {
    const R = typeof per === 'string' ? this.range(per) : per, inR = ts => ts >= R.from && ts < R.to, by = WooCmd._unitsBy(), nat = (Store.state.meta || {}).urssafNat || {};
    const cls = (l, s, o) => Object.assign(l, this.nature(l.amount, s, o, by, nat[l.key]));
    const site = [], direct = [], ok = [], known = new Set(), back = []; let skipped = 0;
    (orders || []).forEach(o => {
      const num = String(o.number || o.id), ts = Date.parse(o.date || '');
      known.add('i' + o.id); known.add('n' + num);
      const mine = Number.isFinite(ts) && inR(ts), refs = this._refs(o), gross = this._r(o.total), gone = this._r(refs.reduce((x, r) => x + r.total, 0)), net = this._r(gross - gone);
      refs.filter(r => inR(r.ts) && r.ts > ts && U.monthKey(r.ts) !== U.monthKey(ts)).forEach(r => back.push({ num, ts: r.ts, amount: r.total, month: U.monthKey(ts) }));
      if (this.KO.includes(o.status) || (gone && net <= 0)) { if (mine) skipped++; return; }
      ok.push(o);
      if (!mine) return;
      const wait = o.status === 'on-hold';
      site.push({ key: 'w' + o.id, ts, num, who: WooCmd._orderName(o)[0] || '', info: 'Commande n° ' + num + (o.payment ? ' · ' + o.payment : '') + (gone ? ' · ' + U.eur(gone) + ' remboursés sur ' + U.eur(gross) : ''), amount: net, on: true, o,
        flag: wait ? 'wait' : '', flagTxt: wait ? 'Paiement pas encore reçu' : '' });
    });
    const act = (sales || []).filter(s => !s.cancelled), linked = new Map();
    act.forEach(s => { if (s.wooId) linked.set('i' + s.wooId, s); if (s.wooOrder) linked.set('n' + s.wooOrder, s); });
    const free = ok.filter(o => !linked.has('i' + o.id) && !linked.has('n' + String(o.number || o.id))), used = new Set();
    // ventes en ligne d'abord : elles « prennent » leur commande avant qu'une vente directe du même montant soit signalée comme doublon
    const list = act.map(s => ({ s, kind: Ventes._saleKind(s) })).sort((a, b) => (b.kind === 'online') - (a.kind === 'online') || a.s.ts - b.s.ts);
    /* Vente en ligne sans n° de commande → sa commande : 1) même montant (avant ou après remboursement) ; 2) montant avant le code promo (Antho 2027-01-02 :
       commande 115315, 75 € saisis, 71,25 € facturés) ; 3) même client et montant proche (faute de saisie). Chaque règle passe sur toutes les ventes. */
    const exact = (s, o) => WooCmd.sameAmount(s, o) || ((o.refunds || []).length > 0 && WooCmd.sameAmount(s, { ...o, total: this._refs(o).reduce((x, r) => x - r.total, U.num(o.total)) }));
    const promo = (s, o) => U.num(o.discount_total) > 0 && WooCmd.sameAmount(s, { ...o, total: U.num(o.total) + U.num(o.discount_total) });
    const paid = s => U.num(s.total) + U.num(s.shippingFeeCollected), close = (s, o) => WooCmd._orderName(o).some(n => WooCmd.sameName(s.customerName, n)) && Math.abs(paid(s) - U.num(o.total)) <= Math.max(2, U.num(o.total) * 0.1);
    const pair = new Map(), why = new Map();
    [exact, promo, close].forEach((rule, i) => list.forEach(({ s, kind }) => {
      if (kind !== 'online' || s.wooId || s.wooOrder || pair.has(s)) return;
      const o = free.find(x => !used.has(x) && rule(s, x) && WooCmd.sameDate(s, x)); if (!o) return;
      used.add(o); pair.set(s, o); linked.set('i' + o.id, s);
      if (i) why.set(o.id, U.eur(paid(s)) + (i === 1 ? ' saisis dans l\'appli, moins ' + U.eur(o.discount_total) + ' de code promo' : ' saisis dans l\'appli : c\'est le montant du site qui compte'));
    }));
    list.forEach(({ s, kind }) => {
      const isLinked = !!(s.wooId || s.wooOrder);
      if (isLinked && ((s.wooId && known.has('i' + s.wooId)) || (s.wooOrder && known.has('n' + s.wooOrder)))) return;   // déjà comptée par sa commande
      if (pair.has(s)) return;
      const same = !isLinked && kind !== 'event' ? free.find(o => !used.has(o) && exact(s, o) && WooCmd.sameDate(s, o)) : null;
      if (!inR(s.ts)) return;
      const amount = this._r(U.num(s.total) + U.num(s.shippingFeeCollected)); if (!amount) return;
      const pay = Ventes.paymentLabel(s).replace(/^[^\p{L}—]+/u, ''), name = String(s.customerName || '').trim();
      const l = cls({ key: 's' + s.id, ts: s.ts, amount, cash: s.payment === 'cash', on: true, flag: '', flagTxt: '' }, s, null);
      if (isLinked || kind === 'online') {
        site.push(Object.assign(l, { who: name || 'Vente en ligne', info: (s.wooOrder ? 'Commande n° ' + s.wooOrder : 'Vente en ligne saisie dans l\'appli') + ' · ' + pay, on: !live, flag: 'check',
          flagTxt: live ? 'À vérifier : aucune commande du site ne correspond' : 'Lue dans l\'appli' }));
        return;
      }
      if (same) { used.add(same); l.flag = 'dup'; l.flagTxt = 'Doublon possible avec la commande n° ' + (same.number || same.id); }
      else if (U.num(s.balanceApplied) > 0) { l.flag = 'avoir'; l.flagTxt = 'Dont ' + U.eur(s.balanceApplied) + ' réglés par avoir'; }
      direct.push(Object.assign(l, { who: String(s.eventName || '').trim() || name || (kind === 'event' ? 'Marché / événement' : 'Vente directe'), info: (kind === 'event' ? 'Événement' : 'Vente directe') + ' · ' + pay }));
    });
    site.forEach(l => {   // la vente reliée donne la nature exacte des articles (panier composé, article sans SKU) et le nom des commandes anciennes
      const o = l.o; if (!o) return; delete l.o;
      const s = linked.get('i' + o.id) || linked.get('n' + String(o.number || o.id));
      if (!l.flag && why.has(o.id)) { l.flag = 'note'; l.flagTxt = why.get(o.id); }
      l.cash = s ? s.payment === 'cash' : this.CASH.test(o.payment || '');
      if (!l.who && s && (s.wooId || s.wooOrder)) l.who = String(s.customerName || '').trim();
      if ((o.refunds || []).length) Object.assign(l, this._natNet(this._r(o.total), l.amount, s, o, by, nat[l.key])); else cls(l, s, o);
    });
    return { site: site.sort(this._by), direct: direct.sort(this._by), skipped, back };
  },
  _by: (a, b) => a.ts - b.ts || (a.key < b.key ? -1 : 1),
  _pick(key) { const v = ((Store.state.meta || {}).urssafPick || {})[key]; return v === 0 || typeof v === 'string' ? v : undefined; },
  _shut(p) { return p === 'clos' || p === 'retire'; },
  isOn(l, per) { const p = this._pick(l.key); return p === undefined ? l.on : p !== 0 && !this._shut(p) && this._has(per, p); },
  /* Lignes de la période + lignes décochées dans les 12 mois d'avant (flag 'late') */
  full(per, orders, sales, live) {
    const d = this.build(per, orders, sales, live), R = this.range(per), f = new Date(R.from), P = (Store.state.meta || {}).urssafPick || {};
    d.site.concat(d.direct).forEach(l => { const p = this._pick(l.key); if (this._shut(p)) { l.flag = 'closed'; l.flagTxt = 'Clôturée sans être facturée'; l.gone = p === 'retire'; } else if (p && !this._has(per, p)) { l.flag = 'moved'; l.flagTxt = 'Comptée en ' + this._monthName(p).toLowerCase(); } });
    if (!Object.keys(P).some(k => this._pick(k) !== undefined)) return d;
    const old = this.build({ from: new Date(f.getFullYear() - 1, f.getMonth(), 1).getTime(), to: R.from }, orders, sales, live);
    ['site', 'direct'].forEach(k => {
      const late = old[k].filter(l => { const p = this._pick(l.key); return l.on && (p === 0 || (p && !this._shut(p) && this._has(per, p))); });
      late.forEach(l => { l.on = false; l.late = true; l.flag = 'late'; l.flagTxt = 'Pas comptée en ' + this._monthName(U.monthKey(l.ts)).toLowerCase() + ' : coche-la si tu as été payé'; });
      d[k] = late.concat(d[k]);
    });
    return d;
  },
  /* → { site, direct, all : { m: achat-revente, a: artisanat, t: total }, cash: la part en liquide (m, a, t), bank: le reste, hors liquide, par nature (m, a, t → site, direct, all), off, offAmount, unsure } */
  totals(d, per) {
    const c = v => Math.round(v * 100), e = v => Math.round(v) / 100, out = {}, cash = { m: 0, a: 0, t: 0 }, bank = { m: {}, a: {}, t: {} };
    ['site', 'direct'].forEach(k => { let a = 0, t = 0, q = 0, qa = 0; d[k].forEach(l => { if (!this.isOn(l, per)) return; const A = c(l.a), T = c(l.amount); a += A; t += T; if (l.cash) { q += T; qa += A; cash.a += A; cash.m += T - A; cash.t += T; } }); out[k] = { m: e(t - a), a: e(a), t: e(t) }; bank.m[k] = e(t - a - q + qa); bank.a[k] = e(a - qa); bank.t[k] = e(t - q); });
    ['m', 'a', 't'].forEach(k => { bank[k].all = e(c(bank[k].site) + c(bank[k].direct)); }); out.cash = { m: e(cash.m), a: e(cash.a), t: e(cash.t) }; out.bank = bank;
    out.all = {}; ['m', 'a', 't'].forEach(k => { out.all[k] = e(c(out.site[k]) + c(out.direct[k])); });
    const L = d.site.concat(d.direct), off = L.filter(l => !l.late && !l.gone && !this.isOn(l, per)), nat = (Store.state.meta || {}).urssafNat || {};
    return Object.assign(out, { off: off.length, offAmount: e(off.reduce((x, l) => x + c(l.amount), 0)), unsure: L.filter(l => l.u && !nat[l.key] && this.isOn(l, per)).length });
  },

  /* ---------- Alerte « déclaration à faire » ---------- */
  freq() { return Store.state.settings.urssafFreq === 'month' ? 'month' : 'quarter'; },
  cfg() { const A = Store.state.settings.urssafAlert || {}, d = (v, x) => Math.min(31, Math.max(1, Math.round(U.num(v)) || x)), from = d(A.from, 1); return { on: A.on !== false, from, to: Math.max(from, d(A.to, 15)) }; },
  /* Dernière période terminée → { per, key (celle de la Compta), label, from, to, state: 'soon' | 'now' | 'late' | 'done' } */
  due(now = new Date()) {
    const C = this.cfg(), y = now.getFullYear(), m = now.getMonth(), f = this.freq(), p = n => String(n).padStart(2, '0');
    const s = f === 'month' ? new Date(y, m - 1, 1) : new Date(y, Math.floor(m / 3) * 3 - 3, 1), w = new Date(s.getFullYear(), s.getMonth() + (f === 'month' ? 1 : 3), 1);   // w = mois où l'on déclare
    const last = new Date(w.getFullYear(), w.getMonth() + 1, 0).getDate(), day = n => new Date(w.getFullYear(), w.getMonth(), Math.min(n, last));
    const key = (f === 'month' ? 'm' : 'q') + s.getFullYear() + '-' + p(s.getMonth() + 1), per = f === 'month' ? key.slice(1) : s.getFullYear() + '-T' + (s.getMonth() / 3 + 1), from = day(C.from), to = day(C.to);
    const state = (Store.state.meta.urssafDone || {})[key] ? 'done' : now < from ? 'soon' : now >= new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1) ? 'late' : 'now';
    return { per, key, label: this._label(per), from, to, state };
  },
  _active() { const D = this.cfg().on && !App.isViewer && !App.isTeam ? this.due() : null; return D && (D.state === 'now' || D.state === 'late') ? D : null; },
  notifItems() {
    const D = this._active(); if (!D) return [];
    return [{ key: 'urssaf:' + D.key + ':' + D.state, group: 'À faire', ico: 'landmark', title: 'Déclaration URSSAF à faire', sub: D.label + (D.state === 'late' ? ' · en retard sur la date que tu as choisie' : ' · jusqu\'au ' + this._day(D.to)), go: 'Urssaf.open()' }];
  },
  /* À l'ouverture de l'appli, une fois par jour et par appareil tant que la déclaration n'est pas marquée faite */
  remind() {
    const D = this._active(), K = 'touffu_urssafRappel'; if (!D) return;
    try { if (localStorage.getItem(K) === U.today()) return; } catch (e) {}
    if (document.getElementById('askBg') || document.getElementById('modalBg')) { setTimeout(() => this.remind(), 20000); return; }   // ne coupe jamais une fenêtre ouverte
    try { localStorage.setItem(K, U.today()); } catch (e) {}
    U.ask({ title: `${U.icon('landmark')} Déclaration URSSAF`, okLabel: 'Ouvrir le compte rendu', cancelLabel: 'Plus tard',
      html: `<p>C'est le moment de déclarer ton chiffre d'affaires : <b>${D.label}</b>${D.state === 'late' ? '. La date que tu avais choisie est passée.' : `, jusqu'au ${this._day(D.to)}.`}</p>` }).then(ok => { if (ok) this.open(); });
  },
  setAlert(k, v) {
    const S = Store.state.settings, c = this.cfg(); c[k] = v;
    S.urssafAlert = { on: !!c.on, from: U.num(c.from), to: U.num(c.to) }; const ok = this.cfg(); S.urssafAlert = ok;
    if (k === 'from' && U.num(c.to) < ok.from) S.urssafAlert.to = ok.from;
    Store.save('settings'); this._refresh(); App.rerender();
  },
  setFreq(v) { Store.state.settings.urssafFreq = v === 'month' ? 'month' : 'quarter'; Store.save('settings'); this._refresh(); App.rerender(); },
  _refresh() { if (typeof Notif !== 'undefined') Notif.refresh(); },
  settingsHtml() {
    const C = this.cfg(), D = this.due(), days = sel => Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${sel === i + 1 ? 'selected' : ''}>${i === 0 ? '1er' : i + 1}</option>`).join('');
    return `<label class="ur-alert"><input type="checkbox" ${C.on ? 'checked' : ''} onchange="Urssaf.setAlert('on',this.checked)"><span><b>Me rappeler de faire ma déclaration</b> ${U.info('Une alerte à l\'ouverture de l\'appli (une fois par jour) et une ligne dans la cloche, à partir du premier jour choisi, jusqu\'à ce que tu marques la déclaration comme faite. Pour une date précise, mets le même jour aux deux endroits.')}</span></label>
      <div class="grid c3"><div class="fg"><label>Je déclare à l'URSSAF</label><select onchange="Urssaf.setFreq(this.value)"><option value="month" ${this.freq() === 'month' ? 'selected' : ''}>chaque mois</option><option value="quarter" ${this.freq() === 'quarter' ? 'selected' : ''}>chaque trimestre</option></select></div>
      <div class="fg"><label>Alerte à partir du</label><select onchange="Urssaf.setAlert('from',+this.value)">${days(C.from)}</select></div><div class="fg"><label>Jusqu'au</label><select onchange="Urssaf.setAlert('to',+this.value)">${days(C.to)}</select></div></div>
      <p class="muted">${this.freq() === 'month' ? 'Chaque mois, pour le mois précédent.' : 'En janvier, avril, juillet et octobre, pour le trimestre précédent.'} ${D.label} : ${{ done: 'déclaration faite', soon: 'alerte à venir le ' + this._day(D.from), now: 'à déclarer', late: 'à déclarer, date dépassée' }[D.state]}.</p>`;
  },

  /* ---------- Lecture du site ---------- */
  /* Début de la lecture : un an (et 35 jours) avant la période (commandes décochées, remboursements d'anciennes commandes, ventes validées après coup).
     Les 3 derniers mois sont toujours couverts, pour passer de l'un à l'autre sans relire le site (3 à 5 s par lecture, Antho 2027-01-02). */
  _since(per, now = Date.now()) {
    const n = new Date(now), d = new Date(Math.min(this.range(per).from, new Date(n.getFullYear(), n.getMonth() - 3, 1).getTime()));
    return new Date(d.getFullYear(), d.getMonth() - 12, 1 - 35);
  },
  /* La lecture en cours ou déjà faite (moins de 10 min) suffit-elle pour cette période ? */
  _covers(per) { return this._from <= this._since(per).getTime() && (this.busy || this.fresh || (this.live && !this.err && this.refunds && Date.now() - this._at < 600000)); },
  async load() {
    const seq = ++this._seq, from = this._since(this.month), keep = this.live && !this.err && this._from <= from.getTime();   // déjà lu : affiché tout de suite, vérifié derrière
    this._from = from.getTime(); this.busy = !keep; this.fresh = keep;
    if (!keep) { this.err = ''; this.orders = []; this.live = this.refunds = false; }
    this.paint();
    const by = new Map(); let live = false, err = '', table = false, refunds = false;
    if (!WooCmd._can()) err = 'Commandes du site indisponibles sur cet appareil (mode local).';
    else {
      const p = n => String(n).padStart(2, '0');
      const [r, t] = await Promise.all([
        WooCmd._invoke({ action: 'origines', remboursements: true, depuis: `${from.getFullYear()}-${p(from.getMonth() + 1)}-${p(from.getDate())}T00:00:00` }).catch(e => ({ ok: false, error: String(e && e.message || e) })),
        Promise.resolve(Store.sb.from('woo_commandes').select('id,status,data').order('id', { ascending: false }).limit(1000)).catch(e => ({ error: e }))
      ]);
      if (t && t.data) { table = true; t.data.forEach(x => by.set(String(x.id), Object.assign({}, x.data || {}, { id: x.id, status: x.status || (x.data || {}).status }))); }
      if (r && r.ok && Array.isArray(r.orders)) {
        live = true; refunds = r.remboursements === true;
        if (r.complet === false) err = 'Le site a trop de commandes pour une seule lecture : la liste peut être incomplète.';
        const seen = new Set();
        r.orders.forEach(o => { const k = String(o.id); seen.add(k); by.set(k, Object.assign({}, by.get(k) || {}, { id: o.id, number: o.number, status: o.status, total: o.total, date: o.date, refunds: o.refunds || [] })); });   // le site fait foi
        if (r.complet !== false) by.forEach((o, k) => { if (!seen.has(k) && Date.parse(o.date || '') >= from.getTime() + 86400000) o.status = 'trash'; });   // plus sur le site : mise à la corbeille
      } else err = 'Le site n\'a pas répondu' + (r && r.error ? ' (' + r.error + ')' : '') + '. ' + (table ? 'Seules les commandes déjà reçues par l\'appli sont affichées : la liste peut être incomplète et les remboursements ne sont pas déduits.' : 'Les commandes du site ne sont pas affichées.');
    }
    if (seq !== this._seq) return;   // une autre lecture a été lancée entre-temps
    this.orders = [...by.values()]; this.live = live; this.refunds = refunds; this.err = err; this.busy = this.fresh = false; this._at = Date.now(); this.paint();
  },

  /* ---------- Fenêtre ---------- */
  months() {
    const now = U.monthKey(Date.now()), first = (Store.state.sales || []).reduce((a, s) => (!s.cancelled && s.ts > 0 && U.monthKey(s.ts) < a ? U.monthKey(s.ts) : a), now), out = [];
    let [y, m] = now.split('-').map(Number);
    for (let k = now; k >= first && out.length < 120; k = y + '-' + String(m).padStart(2, '0')) { out.push(k); if (!--m) { m = 12; y--; } }
    return out;
  },
  _options() {
    const ms = this.months(), qs = this.freq() === 'quarter' ? [...new Set(ms.map(k => k.slice(0, 4) + '-T' + Math.ceil(+k.slice(5) / 3)))] : [];
    const o = k => `<option value="${k}" ${k === this.month ? 'selected' : ''}>${this._label(k)}</option>`;
    return qs.map(o).join('') + ms.map(o).join('');
  },
  /* S'ouvre sur la période à déclarer tant qu'elle ne l'est pas, sinon sur le mois en cours */
  open() {
    if (App.isViewer || App.isTeam) return;
    const D = this.due(); this.showGone = false; this.month = D.state === 'now' || D.state === 'late' ? D.per : U.monthKey(Date.now());
    U.modal({ title: `${U.icon('landmark')} Compte rendu URSSAF`, wide: true, okLabel: `${U.icon('image')} Copier l'image`, onOk: () => { this.copyImg(); return false; },
      body: `<div class="fg ur-month"><label>Période à déclarer</label><select id="urMonth" onchange="Urssaf.setMonth(this.value)">${this._options()}</select></div>
        <div class="ur-note" role="note">${U.icon('info')}<span><b>${this.NOTE}</b></span></div><div id="urBox" aria-live="polite"></div>` });
    document.getElementById('modalOk').insertAdjacentHTML('beforebegin', `<button type="button" class="btn-ghost" id="urSave" onclick="Urssaf.exportImg()">${U.icon('download')} Enregistrer</button>`);
    this.load();
  },
  setMonth(k) { this.month = k; if (this._covers(k)) this.paint(); else this.load(); },
  _data() { return this.full(this.month, this.orders, Store.state.sales || [], this.live); },
  toggle(key, on) {
    const d = this._data(), l = d.site.concat(d.direct).find(x => x.key === key); if (!l) return;
    const P = Store.state.meta.urssafPick = Store.state.meta.urssafPick || {};
    if (!l.late && on === l.on) delete P[key]; else P[key] = !on ? 0 : l.late ? this._lastMonth(this.month) : U.monthKey(l.ts);
    Store.save('meta');
    if (l.flag === 'closed') { this.paint(); return; }   // recochée : plus « clôturée »
    const row = document.querySelector(`#urBox [data-k="${CSS.escape(key)}"]`); if (row) row.classList.toggle('off', !on);
    const T = this.totals(d, this.month), set = (id, h) => { const e = document.getElementById(id); if (e) e.innerHTML = h; };
    set('urSite', U.eur(T.site.t)); set('urDirect', U.eur(T.direct.t)); set('urTot', this._totHtml(T));
  },
  /* Sans suite : ne sera plus proposée (ou rouverte). La vente elle-même reste dans Ventes. */
  close(key, v) {
    const m = Store.state.meta; m.urssafPick = m.urssafPick || {}; m.urssafPick[key] = v; Store.save('meta'); this.paint();
    U.toast(v === 'retire' ? 'Retirée de la liste. Le bouton « Afficher », sous la liste, permet de la retrouver.' : v ? 'Clôturée : elle ne sera plus proposée. Tu peux aussi la retirer de la liste de son mois d\'origine.' : 'Rouverte : elle sera de nouveau proposée.');
  },
  _closeHtml(l) {
    const p = this._pick(l.key), shut = this._shut(p); if (!shut && !l.late && !l.on) return '';   // « à vérifier » : jamais reproposée, rien à clôturer
    const b = (v, t, tip) => `<button type="button" class="btn-ghost btn-sm" onclick="event.preventDefault();Urssaf.close(this.closest('[data-k]').dataset.k,${v ? `'${v}'` : 0})" title="${tip}">${t}</button>`;
    return `<span class="ur-close">${shut ? b(0, 'Rouvrir', 'La proposer de nouveau') + (p === 'clos' ? b('retire', 'Retirer de la liste', 'Ne plus l\'afficher dans ce compte rendu') : '') : b('clos', 'Clôturer sans facturer', 'Le client ne paiera pas : elle ne sera plus proposée les mois suivants')}</span>`;
  },
  toggleGone() { this.showGone = !this.showGone; this.paint(); },
  _goneHtml(n) { const s = n > 1 ? 's' : ''; return n ? `<p class="ur-gone"><small>${n} ligne${s} clôturée${s} et retirée${s} de la liste</small><button type="button" class="btn-ghost btn-sm" aria-expanded="${!!this.showGone}" onclick="Urssaf.toggleGone()">${this.showGone ? 'Masquer' : 'Afficher'}</button></p>` : ''; },
  setNat(key, v) { const m = Store.state.meta; m.urssafNat = m.urssafNat || {}; m.urssafNat[key] = v; Store.save('meta'); this.paint(); },
  /* Clé de la déclaration (Compta) qui contient la période affichée, '' si elle n'est pas terminée ou pas de la bonne durée */
  _doneKey() {
    const per = this.month, q = /-T(\d)$/.exec(per); if (this.range(per).to > Date.now() || (this.freq() === 'quarter') !== !!q) return '';
    return q ? 'q' + per.slice(0, 5) + String(q[1] * 3 - 2).padStart(2, '0') : 'm' + per;
  },
  setDone() {
    const k = this._doneKey(), m = Store.state.meta; if (!k) return;
    m.urssafDone = m.urssafDone || {}; const on = !m.urssafDone[k]; if (on) m.urssafDone[k] = U.today(); else delete m.urssafDone[k];
    Store.save('meta'); this._refresh(); this.paint(); App.rerender(); U.toast(on ? 'Déclaration marquée comme faite : plus d\'alerte pour cette période.' : 'Déclaration remise « à faire ».');
  },
  _offTxt(T) { return T.off ? `${T.off} ligne${T.off > 1 ? 's' : ''} non comptée${T.off > 1 ? 's' : ''} (${U.eur(T.offAmount)})` : 'Toutes les lignes de la liste sont comptées'; },
  _natTxt(l) { return l.a <= 0 ? 'Achat-revente' : l.a >= l.amount ? 'Artisanat' : `Achat-revente ${U.eur(this._r(l.amount - l.a))} · Artisanat ${U.eur(l.a)}`; },
  _natHtml(l) {
    const b = (v, t) => `<button type="button" class="${l.g === v ? 'on' : ''}" aria-pressed="${l.g === v}" onclick="event.preventDefault();Urssaf.setNat(this.closest('[data-k]').dataset.k,'${v}')">${t}</button>`;
    return `<small class="ur-nat sensitive">${this._natTxt(l)}</small>${l.u ? `<span class="ur-pick"><small>Article non reconnu (${U.eur(l.u)}) :</small><span class="seg sm">${b('m', 'Achat-revente')}${b('a', 'Artisanat')}</span></span>` : ''}`;
  },
  /* Une déclaration par nature (Antho 2027-01-02) : total et hors liquide pour chacune, puis tout cumulé. Colonnes : site, direct, liquide, total. */
  _groups(T) { return [['Achat-revente', 'm'], ['Artisanat', 'a'], ['Tout cumulé', 't']].map(([t, k]) => ({ t, all: [T.site[k], T.direct[k], T.cash[k], T.all[k]], bank: [T.bank[k].site, T.bank[k].direct, null, T.bank[k].all] })); },
  _totHtml(T) {
    const cells = (v, c) => v.map((x, i) => x === null ? '<i></i>' : `<b class="num sensitive ${c}${i === 2 ? ' cash' : ''}">${U.eur(x)}</b>`).join(''), k = this._doneKey(), done = k && (Store.state.meta.urssafDone || {})[k];
    return `<div class="ur-grid"><i></i><small>Site</small><small>En direct</small><small class="cash">Dont liquide</small><small>Total</small>${this._groups(T).map(g => `<h4>${g.t}</h4><span class="sum">Total</span>${cells(g.all, 'sum')}<span>Hors liquide</span>${cells(g.bank, '')}`).join('')}</div><small>« Hors liquide » est à comparer avec les virements reçus sur ton compte, avant les frais Stripe et SumUp.</small>
      <div class="all"><span>Total à déclarer</span><b class="num sensitive" id="urAll">${U.eur(T.all.t)}</b></div><small id="urOff">${this._offTxt(T)}</small>
      ${k ? `<button type="button" class="btn-ghost" onclick="Urssaf.setDone()">${U.icon(done ? 'circle-check' : 'landmark')} ${done ? 'Déclarée le ' + U.frDate(done) + ' · annuler' : 'J\'ai fait cette déclaration'}</button>` : ''}`;
  },
  _section(title, ico, all, id, tot, empty) {
    const list = all.filter(l => !l.gone || this.showGone);
    return `<section class="ur-sec"><div class="ur-head"><span class="ur-ico">${U.icon(ico)}</span><h3>${title}</h3><b class="num sensitive" id="${id}">${U.eur(tot)}</b></div>
      ${list.length ? list.map(l => { const on = this.isOn(l, this.month); return `<label class="ur-row${on ? '' : ' off'}" data-k="${U.esc(l.key)}"><input type="checkbox" ${on ? 'checked' : ''} onchange="Urssaf.toggle(this.closest('[data-k]').dataset.k,this.checked)">
        <span class="ur-day num">${U.esc(this._day(l.ts))}</span><span class="ur-what"><b>${U.esc(l.who || 'Client du site')}</b><small>${U.esc(l.info)}</small>${this._natHtml(l)}${l.flag ? `<span class="badge ${['avoir', 'moved', 'note'].includes(l.flag) ? 'info' : 'warn'}">${U.esc(l.flagTxt)}</span>` : ''}${this._closeHtml(l)}</span>
        <b class="ur-amt num sensitive">${U.eur(l.amount)}</b></label>`; }).join('') : `<p class="muted">${empty}</p>`}${this._goneHtml(all.filter(l => l.gone).length)}</section>`;
  },
  _day(ts) { const d = new Date(ts); return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0'); },
  paint() {
    const box = document.getElementById('urBox'), ok = document.getElementById('modalOk'); if (!box) return;
    [ok, document.getElementById('urSave')].forEach(b => { if (b) b.disabled = this.busy || this.fresh; });
    if (this.busy) { box.innerHTML = '<p class="muted ur-load">Lecture des commandes du site…</p>'; return; }
    const d = this._data(), T = this.totals(d, this.month), wait = d.site.filter(l => l.flag === 'wait').length, n = d.skipped;
    box.innerHTML = `${this.fresh ? '<p class="muted ur-fresh">Vérification des commandes du site…</p>' : ''}${this.err ? `<div class="ur-note warn" role="alert">${U.icon('triangle-alert')}<span>${U.esc(this.err)}</span><button type="button" class="btn-ghost btn-sm" onclick="Urssaf.load()">Réessayer</button></div>` : ''}
      ${this.live && !this.refunds ? `<div class="ur-note warn" role="alert">${U.icon('triangle-alert')}<span>Les remboursements n'ont pas tous pu être lus sur le site. Vérifie-les dans WooCommerce avant de déclarer.</span></div>` : ''}
      ${d.back.length ? `<div class="ur-note warn">${U.icon('triangle-alert')}<span>${d.back.map(b => `Commande n° ${U.esc(b.num)} : <b class="num sensitive">${U.eur(b.amount)}</b> remboursés le ${this._day(b.ts)}, retirés de ${this._monthName(b.month).toLowerCase()}.`).join('<br>')}<br>Si ce mois était déjà déclaré, demande à l'URSSAF de corriger cette déclaration.</span></div>` : ''}
      ${T.unsure ? `<div class="ur-note warn">${U.icon('triangle-alert')}<span>${T.unsure > 1 ? T.unsure + ' lignes contiennent' : 'Une ligne contient'} un article que l'appli ne reconnaît pas : je l'ai classé d'après son nom. Vérifie « Achat-revente » ou « Artisanat ».</span></div>` : ''}
      ${wait ? `<div class="ur-note warn">${U.icon('triangle-alert')}<span>${wait > 1 ? `${wait} commandes attendent encore leur paiement (chèque ou virement). Décoche celles que tu n'as pas reçues : elles te seront reproposées` : 'Une commande attend encore son paiement (chèque ou virement). Décoche-la si tu n\'as rien reçu : elle te sera reproposée'} le mois suivant.</span></div>` : ''}
      ${this._section('Site internet', 'globe', d.site, 'urSite', T.site.t, 'Aucune commande du site sur cette période.')}
      ${this._section('En direct', 'store', d.direct, 'urDirect', T.direct.t, 'Aucune vente directe sur cette période.')}
      <div class="ur-total" id="urTot">${this._totHtml(T)}</div>
      <p class="muted ur-foot">${n ? `${n} commande${n > 1 ? 's' : ''} du site annulée${n > 1 ? 's' : ''}, remboursée${n > 1 ? 's' : ''} ou jamais payée${n > 1 ? 's' : ''} : pas dans la liste. ` : ''}Frais de port facturés compris, répartis comme les articles. Une commande du site compte à sa date de commande. Un remboursement fait sur le site est retiré de sa commande. Une ligne décochée est reproposée pendant un an, sauf si tu la clôtures.${Store.state.settings.vatActive ? ' <b>Tu es assujetti à la TVA : ces montants sont TTC, l\'URSSAF attend le HT.</b>' : ''}</p>`;
  },

  /* ---------- Image (dessinée par l'appli, comme les devis : rien à charger depuis Internet) ---------- */
  async canvas() {
    const d = this._data(), T = this.totals(d, this.month), P = U.imgPalette('urssaf');
    if (document.fonts && document.fonts.load) { try { await Promise.all([500, 700].map(w => document.fonts.load(w + ' 16px Quicksand'))); } catch (e) {} }
    const font = (w, px) => `${w} ${px}px Quicksand, "Segoe UI", sans-serif`, W = 820, pad = 36, k = 2, secs = [['Site internet', d.site, T.site.t], ['En direct', d.direct, T.direct.t]].map(s => [s[0], s[1].filter(l => this.isOn(l, this.month)), s[2]]);
    const tmp = document.createElement('canvas').getContext('2d');
    const wrap = (t, f) => { tmp.font = f; const out = []; let c = ''; t.split(' ').forEach(w => { const x = c ? c + ' ' + w : w; if (c && tmp.measureText(x).width > W - 2 * pad) { out.push(c); c = w; } else c = x; }); return out.concat(c); };
    const notes = [this.NOTE, 'Hors liquide : à comparer avec les virements reçus sur le compte, avant les frais Stripe et SumUp.'].concat(this.err ? ['Attention : ' + this.err] : [], this.live && !this.refunds ? ['Attention : les remboursements du site n\'ont pas tous pu être lus.'] : [], T.off ? [this._offTxt(T) + '.'] : []).flatMap(t => wrap(t, font(500, 15)));
    const H = pad + 76 + secs.reduce((a, s) => a + 52 + Math.max(1, s[1].length) * 46 + 22, 0) + 375 + notes.length * 22 + pad;
    const cv = document.createElement('canvas'); cv.width = W * k; cv.height = H * k;
    const g = cv.getContext('2d'); g.scale(k, k); g.textBaseline = 'middle';
    const txt = (t, x, y, f, col, al = 'left', max = 0) => { g.font = f; g.fillStyle = col; g.textAlign = al; let s = String(t); while (max && s.length > 2 && g.measureText(s).width > max) s = s.replace(/…$/, '').slice(0, -1) + '…'; g.fillText(s, x, y); };
    const block = (x, y, w, h, r, col) => { g.fillStyle = col; g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); g.fill(); };
    g.fillStyle = P.bg; g.fillRect(0, 0, W, H);
    txt('Compte rendu URSSAF', pad, pad + 14, font(700, 28), P.fg); txt(this._label(this.month), W - pad, pad + 14, font(700, 22), P.headFg, 'right'); txt('Touffu Shop · montants facturés aux clients', pad, pad + 44, font(500, 15), P.headFg);
    let y = pad + 76;
    secs.forEach(([name, list, tot]) => {
      block(pad, y, W - 2 * pad, 42, 14, P.th); txt(name, pad + 16, y + 21, font(700, 18), P.headFg); txt(U.eur(tot), W - pad - 16, y + 21, font(700, 18), P.headFg, 'right'); y += 52;
      if (!list.length) { txt('Aucune ligne', pad + 16, y + 20, font(500, 15), P.fg); y += 46; }
      list.forEach((l, i) => {
        if (i) { g.fillStyle = P.th; g.fillRect(pad + 16, y - 1, W - 2 * pad - 32, 1); }
        txt(this._day(l.ts), pad + 16, y + 22, font(700, 15), P.headFg); txt(l.who || 'Client du site', pad + 76, y + 14, font(700, 16), P.fg, 'left', 500); txt(this._natTxt(l) + ' · ' + l.info, pad + 76, y + 33, font(500, 13), P.fg, 'left', 560);
        txt(U.eur(l.amount), W - pad - 16, y + 22, font(700, 17), P.fg, 'right'); y += 46;
      });
      y += 22;
    });
    block(pad, y, W - 2 * pad, 351, 20, P.th);
    const cx = [440, 300, 160, 20].map(x => W - pad - x);
    ['Site internet', 'En direct', 'Dont liquide', 'Total'].forEach((t, i) => txt(t, cx[i], y + 22, font(700, 14), P.headFg, 'right'));
    this._groups(T).forEach((gr, i) => {
      const yy = y + 52 + i * 88; txt(gr.t, pad + 20, yy, font(700, 17), P.headFg);
      [['Total', gr.all, 700], ['Hors liquide', gr.bank, 500]].forEach(([t, v, w], n) => { const yl = yy + 27 + n * 26; txt(t, pad + 20, yl, font(w, 16), P.fg); v.forEach((x, j) => { if (x !== null) txt(U.eur(x), cx[j], yl, font(w, 16), j === 2 ? P.headFg : P.fg, 'right'); }); });
    });
    txt('Total à déclarer', pad + 20, y + 323, font(700, 22), P.headFg); txt(U.eur(T.all.t), W - pad - 20, y + 323, font(700, 28), P.headFg, 'right'); y += 375;
    notes.forEach(t => { txt(t, pad, y + 4, font(500, 15), P.fg); y += 22; });
    return cv;
  },
  async _png() { const cv = await this.canvas(), blob = await new Promise(r => cv.toBlob(r, 'image/png')); if (!blob) throw new Error('image'); return { blob, url: cv.toDataURL('image/png') }; },
  /* Antho 2027-01-01 : coller l'image directement dans une conversation ; si le navigateur refuse la copie (http://), elle est enregistrée */
  async copyImg() {
    if (this.busy || this.fresh) return;
    try {
      const im = await this._png();
      if (await U.copyImage(im.blob, im.url)) { U.toast('Image copiée : colle-la dans ta conversation.'); return; }
      this._save(im.blob); U.toast('Copie refusée par le navigateur : l\'image est enregistrée dans tes téléchargements.', true);
    } catch (e) { U.toast('Impossible de créer l\'image.', true); }
  },
  _save(blob) {
    const name = 'URSSAF-' + this.month + '.png', a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    return name;
  },
  async exportImg() {
    if (this.busy || this.fresh) return;
    try { U.toast('Image enregistrée : ' + this._save((await this._png()).blob)); } catch (e) { U.toast('Impossible de créer l\'image.', true); }
  }
};
