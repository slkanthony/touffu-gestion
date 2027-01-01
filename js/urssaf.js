/* ═══════════ Compte rendu URSSAF (2027-01-01, Antho) — Achats → bouton « Compte rendu URSSAF » ═══════════
   Le chiffre d'affaires d'un mois, ligne par ligne, avec cases à cocher et image à envoyer.
   RÈGLES (à ne pas changer sans adapter le test 91) :
   · Site internet : chaque commande compte pour son TOTAL FACTURÉ AU CLIENT (`total` WooCommerce : articles + port − codes promo), jamais le net
     après frais Stripe, et au mois où la COMMANDE a été passée (pas celui où Antho l'a validée en vente dans l'appli).
     La liste vient du site en direct (relais, action « origines »), complétée par la table woo_commandes (nom du client, paiement).
   · En direct : toutes les autres ventes de l'appli (événements, retraits, virements, espèces), articles + port facturé.
   · Jamais deux fois la même vente : une vente « en ligne » de l'appli est déjà comptée par sa commande. Si aucune commande ne lui correspond, elle est
     montrée « à vérifier », non cochée (cochée si le site n'a pas pu être lu : c'est alors la seule trace).
   · Annulée, remboursée, échouée, jamais payée : pas dans la liste (le nombre est affiché).
   Les cases changées sont gardées par mois dans meta.urssafPick { 'AAAA-MM': { clé: 0 | 1 } } (seulement ce qui diffère du choix par défaut). Réservé à l'admin. */
const Urssaf = {
  KO: ['cancelled', 'refunded', 'failed', 'trash', 'pending', 'checkout-draft', 'auto-draft', 'draft', 'envoi-direct'],
  NOTE: 'L\'URSSAF attend le montant facturé au client, pas le net reçu après les frais Stripe.',
  month: '', orders: [], live: false, busy: false, err: '', _seq: 0,

  /* ---------- Calcul ---------- */
  _r(v) { return Math.round(U.num(v) * 100) / 100; },
  _monthName(k) { const [y, m] = k.split('-'); return ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'][+m - 1] + ' ' + y; },
  /* Mois (« AAAA-MM »), commandes du site, ventes de l'appli → { site: [ligne], direct: [ligne], skipped }.
     ligne = { key, ts, who, info, amount, on (choix par défaut), flag: '' | 'wait' | 'check' | 'dup' | 'avoir', flagTxt } */
  build(month, orders, sales, live) {
    const site = [], direct = [], ok = [], known = new Set(); let skipped = 0;
    (orders || []).forEach(o => {
      const num = String(o.number || o.id), ts = Date.parse(o.date || '');
      known.add('i' + o.id); known.add('n' + num);
      const mine = Number.isFinite(ts) && U.monthKey(ts) === month;
      if (this.KO.includes(o.status)) { if (mine) skipped++; return; }
      ok.push(o);
      if (!mine) return;
      const wait = o.status === 'on-hold';
      site.push({ key: 'w' + o.id, ts, num, who: WooCmd._orderName(o)[0] || '', info: 'Commande n° ' + num + (o.payment ? ' · ' + o.payment : ''), amount: this._r(o.total), on: true,
        flag: wait ? 'wait' : '', flagTxt: wait ? 'Paiement pas encore reçu' : '' });
    });
    const act = (sales || []).filter(s => !s.cancelled), linked = new Map();
    act.forEach(s => { if (s.wooId) linked.set('i' + s.wooId, s); if (s.wooOrder) linked.set('n' + s.wooOrder, s); });
    ok.forEach(o => {   // nom du client : celui de la vente reliée quand la commande ne le donne pas (commandes anciennes)
      const l = site.find(x => x.key === 'w' + o.id), s = linked.get('i' + o.id) || linked.get('n' + String(o.number || o.id));
      if (l && !l.who && s) l.who = String(s.customerName || '').trim();
    });
    const free = ok.filter(o => !linked.has('i' + o.id) && !linked.has('n' + String(o.number || o.id))), used = new Set();
    // ventes en ligne d'abord : elles « prennent » leur commande avant qu'une vente directe du même montant soit signalée comme doublon
    const list = act.map(s => ({ s, kind: Ventes._saleKind(s) })).sort((a, b) => (b.kind === 'online') - (a.kind === 'online') || a.s.ts - b.s.ts);
    list.forEach(({ s, kind }) => {
      const isLinked = !!(s.wooId || s.wooOrder);
      if (isLinked && ((s.wooId && known.has('i' + s.wooId)) || (s.wooOrder && known.has('n' + s.wooOrder)))) return;   // déjà comptée par sa commande
      const same = !isLinked && kind !== 'event' ? free.find(o => !used.has(o) && WooCmd.sameAmount(s, o) && WooCmd.sameDate(s, o)) : null;
      if (same && kind === 'online') { used.add(same); return; }
      if (U.monthKey(s.ts) !== month) return;
      const amount = this._r(U.num(s.total) + U.num(s.shippingFeeCollected)); if (!amount) return;
      const pay = Ventes.paymentLabel(s).replace(/^[^\p{L}—]+/u, ''), name = String(s.customerName || '').trim();
      const l = { key: 's' + s.id, ts: s.ts, amount, on: true, flag: '', flagTxt: '' };
      if (isLinked || kind === 'online') {
        site.push(Object.assign(l, { who: name || 'Vente en ligne', info: (s.wooOrder ? 'Commande n° ' + s.wooOrder : 'Vente en ligne saisie dans l\'appli') + ' · ' + pay, on: !live, flag: 'check',
          flagTxt: live ? 'À vérifier : aucune commande du site à ce montant' : 'Lue dans l\'appli' }));
        return;
      }
      if (same) { used.add(same); l.flag = 'dup'; l.flagTxt = 'Doublon possible avec la commande n° ' + (same.number || same.id); }
      else if (U.num(s.balanceApplied) > 0) { l.flag = 'avoir'; l.flagTxt = 'Dont ' + U.eur(s.balanceApplied) + ' réglés par avoir'; }
      direct.push(Object.assign(l, { who: String(s.eventName || '').trim() || name || (kind === 'event' ? 'Marché / événement' : 'Vente directe'), info: (kind === 'event' ? 'Événement' : 'Vente directe') + ' · ' + pay }));
    });
    const by = (a, b) => a.ts - b.ts || (a.key < b.key ? -1 : 1);
    return { site: site.sort(by), direct: direct.sort(by), skipped };
  },
  isOn(l, picks) { const p = (picks || {})[l.key]; return p === undefined ? l.on : !!p; },
  totals(d, picks) {
    const sum = L => this._r(L.reduce((a, l) => a + (this.isOn(l, picks) ? Math.round(l.amount * 100) : 0), 0) / 100);
    const site = sum(d.site), direct = sum(d.direct), off = d.site.concat(d.direct).filter(l => !this.isOn(l, picks));
    return { site, direct, all: this._r(site + direct), off: off.length, offAmount: this._r(off.reduce((a, l) => a + l.amount, 0)) };
  },

  /* ---------- Lecture du site ---------- */
  async load() {
    const seq = ++this._seq, month = this.month, [y, m] = month.split('-').map(Number);
    this.busy = true; this.err = ''; this.orders = []; this.live = false; this.paint();
    const by = new Map(); let live = false, err = '', table = false;
    if (!WooCmd._can()) err = 'Commandes du site indisponibles sur cet appareil (mode local).';
    else {
      const from = new Date(y, m - 1, 1 - 35), p = n => String(n).padStart(2, '0');   // 35 jours avant : commandes du mois d'avant validées en vente ce mois-ci
      const [r, t] = await Promise.all([
        WooCmd._invoke({ action: 'origines', depuis: `${from.getFullYear()}-${p(from.getMonth() + 1)}-${p(from.getDate())}T00:00:00` }).catch(e => ({ ok: false, error: String(e && e.message || e) })),
        Promise.resolve(Store.sb.from('woo_commandes').select('id,status,data').order('id', { ascending: false }).limit(1000)).catch(e => ({ error: e }))
      ]);
      if (t && t.data) { table = true; t.data.forEach(x => by.set(String(x.id), Object.assign({}, x.data || {}, { id: x.id, status: x.status || (x.data || {}).status }))); }
      if (r && r.ok && Array.isArray(r.orders)) {
        live = true;
        const seen = new Set();
        r.orders.forEach(o => { const k = String(o.id); seen.add(k); by.set(k, Object.assign({}, by.get(k) || {}, { id: o.id, number: o.number, status: o.status, total: o.total, date: o.date })); });   // le site fait foi
        if (r.complet !== false) by.forEach((o, k) => { if (!seen.has(k) && Date.parse(o.date || '') >= from.getTime() + 86400000) o.status = 'trash'; });   // plus sur le site : mise à la corbeille
      } else err = 'Le site n\'a pas répondu' + (r && r.error ? ' (' + r.error + ')' : '') + '. ' + (table ? 'Seules les commandes déjà reçues par l\'appli sont affichées : la liste peut être incomplète.' : 'Les commandes du site ne sont pas affichées.');
    }
    if (seq !== this._seq) return;   // un autre mois a été choisi entre-temps
    this.orders = [...by.values()]; this.live = live; this.err = err; this.busy = false; this.paint();
  },

  /* ---------- Fenêtre ---------- */
  months() {
    const now = U.monthKey(Date.now()), first = (Store.state.sales || []).reduce((a, s) => (!s.cancelled && s.ts > 0 && U.monthKey(s.ts) < a ? U.monthKey(s.ts) : a), now), out = [];
    let [y, m] = now.split('-').map(Number);
    for (let k = now; k >= first && out.length < 120; k = y + '-' + String(m).padStart(2, '0')) { out.push(k); if (!--m) { m = 12; y--; } }
    return out;
  },
  open() {
    if (App.isViewer || App.isTeam) return;
    this.month = U.monthKey(Date.now());
    U.modal({ title: `${U.icon('landmark')} Compte rendu URSSAF`, wide: true, okLabel: `${U.icon('image')} Exporter en image`, onOk: () => { this.exportImg(); return false; },
      body: `<div class="fg ur-month"><label>Mois à déclarer</label><select id="urMonth" onchange="Urssaf.setMonth(this.value)">${this.months().map(k => `<option value="${k}">${this._monthName(k)}</option>`).join('')}</select></div>
        <div class="ur-note" role="note">${U.icon('info')}<span><b>${this.NOTE}</b></span></div><div id="urBox" aria-live="polite"></div>` });
    this.load();
  },
  setMonth(k) { this.month = k; this.load(); },
  _picks() { return ((Store.state.meta || {}).urssafPick || {})[this.month] || {}; },
  _data() { return this.build(this.month, this.orders, Store.state.sales || [], this.live); },
  toggle(key, on) {
    const d = this._data(), l = d.site.concat(d.direct).find(x => x.key === key); if (!l) return;
    const m = Store.state.meta, all = m.urssafPick = m.urssafPick || {}, p = all[this.month] = all[this.month] || {};
    if (on === l.on) delete p[key]; else p[key] = on ? 1 : 0;
    if (!Object.keys(p).length) delete all[this.month];
    Store.save('meta');
    const row = document.querySelector(`#urBox [data-k="${CSS.escape(key)}"]`); if (row) row.classList.toggle('off', !on);
    const T = this.totals(d, this._picks()), set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    set('urSite', U.eur(T.site)); set('urSite2', U.eur(T.site)); set('urDirect', U.eur(T.direct)); set('urDirect2', U.eur(T.direct)); set('urAll', U.eur(T.all)); set('urOff', this._offTxt(T));
  },
  _offTxt(T) { return T.off ? `${T.off} ligne${T.off > 1 ? 's' : ''} non comptée${T.off > 1 ? 's' : ''} (${U.eur(T.offAmount)})` : 'Toutes les lignes sont comptées'; },
  _section(title, ico, list, id, tot, picks, empty) {
    return `<section class="ur-sec"><div class="ur-head"><span class="ur-ico">${U.icon(ico)}</span><h3>${title}</h3><b class="num sensitive" id="${id}">${U.eur(tot)}</b></div>
      ${list.length ? list.map(l => { const on = this.isOn(l, picks); return `<label class="ur-row${on ? '' : ' off'}" data-k="${U.esc(l.key)}"><input type="checkbox" ${on ? 'checked' : ''} onchange="Urssaf.toggle(this.closest('[data-k]').dataset.k,this.checked)">
        <span class="ur-day num">${U.esc(this._day(l.ts))}</span><span class="ur-what"><b>${U.esc(l.who || 'Client du site')}</b><small>${U.esc(l.info)}</small>${l.flag ? `<span class="badge ${l.flag === 'avoir' ? 'info' : 'warn'}">${U.esc(l.flagTxt)}</span>` : ''}</span>
        <b class="ur-amt num sensitive">${U.eur(l.amount)}</b></label>`; }).join('') : `<p class="muted">${empty}</p>`}</section>`;
  },
  _day(ts) { const d = new Date(ts); return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0'); },
  paint() {
    const box = document.getElementById('urBox'), ok = document.getElementById('modalOk'); if (!box) return;
    if (ok) ok.disabled = this.busy;
    if (this.busy) { box.innerHTML = '<p class="muted ur-load">Lecture des commandes du site…</p>'; return; }
    const d = this._data(), picks = this._picks(), T = this.totals(d, picks), wait = d.site.filter(l => l.flag === 'wait').length, n = d.skipped;
    box.innerHTML = `${this.err ? `<div class="ur-note warn" role="alert">${U.icon('triangle-alert')}<span>${U.esc(this.err)}</span><button type="button" class="btn-ghost btn-sm" onclick="Urssaf.load()">Réessayer</button></div>` : ''}
      ${wait ? `<div class="ur-note warn">${U.icon('triangle-alert')}<span>${wait > 1 ? `${wait} commandes attendent encore leur paiement (chèque ou virement). Décoche celles que tu n'as pas reçues, et déclare-les` : 'Une commande attend encore son paiement (chèque ou virement). Décoche-la si tu n\'as rien reçu, et déclare-la'} le mois où l'argent arrive.</span></div>` : ''}
      ${this._section('Site internet', 'globe', d.site, 'urSite', T.site, picks, 'Aucune commande du site ce mois-ci.')}
      ${this._section('En direct', 'store', d.direct, 'urDirect', T.direct, picks, 'Aucune vente directe ce mois-ci.')}
      <div class="ur-total"><div><span>Site internet</span><b class="num sensitive" id="urSite2">${U.eur(T.site)}</b></div><div><span>En direct</span><b class="num sensitive" id="urDirect2">${U.eur(T.direct)}</b></div>
        <div class="all"><span>Total à déclarer</span><b class="num sensitive" id="urAll">${U.eur(T.all)}</b></div><small id="urOff">${this._offTxt(T)}</small></div>
      <p class="muted ur-foot">${n ? `${n} commande${n > 1 ? 's' : ''} du site annulée${n > 1 ? 's' : ''}, remboursée${n > 1 ? 's' : ''} ou jamais payée${n > 1 ? 's' : ''} : pas dans la liste. ` : ''}Frais de port facturés compris. Une commande du site compte à sa date de commande. Un remboursement partiel n'est pas déduit, et une ligne décochée n'est pas reportée au mois suivant.${Store.state.settings.vatActive ? ' <b>Tu es assujetti à la TVA : ces montants sont TTC, l\'URSSAF attend le HT.</b>' : ''}</p>`;
  },

  /* ---------- Image (dessinée par l'appli, comme les devis : rien à charger depuis Internet) ---------- */
  async canvas() {
    const d = this._data(), picks = this._picks(), T = this.totals(d, picks), P = U.imgPalette('urssaf');
    if (document.fonts && document.fonts.load) { try { await Promise.all([500, 700].map(w => document.fonts.load(w + ' 16px Quicksand'))); } catch (e) {} }
    const font = (w, px) => `${w} ${px}px Quicksand, "Segoe UI", sans-serif`, W = 820, pad = 36, k = 2, secs = [['Site internet', d.site, T.site], ['En direct', d.direct, T.direct]].map(s => [s[0], s[1].filter(l => this.isOn(l, picks)), s[2]]);
    const tmp = document.createElement('canvas').getContext('2d');
    const wrap = (t, f) => { tmp.font = f; const out = []; let c = ''; t.split(' ').forEach(w => { const x = c ? c + ' ' + w : w; if (c && tmp.measureText(x).width > W - 2 * pad) { out.push(c); c = w; } else c = x; }); return out.concat(c); };
    const notes = [this.NOTE].concat(this.err ? ['Attention : ' + this.err] : [], T.off ? [this._offTxt(T) + '.'] : []).flatMap(t => wrap(t, font(500, 15)));
    const H = pad + 76 + secs.reduce((a, s) => a + 52 + Math.max(1, s[1].length) * 46 + 22, 0) + 142 + notes.length * 22 + pad;
    const cv = document.createElement('canvas'); cv.width = W * k; cv.height = H * k;
    const g = cv.getContext('2d'); g.scale(k, k); g.textBaseline = 'middle';
    const txt = (t, x, y, f, col, al = 'left', max = 0) => { g.font = f; g.fillStyle = col; g.textAlign = al; let s = String(t); while (max && s.length > 2 && g.measureText(s).width > max) s = s.replace(/…$/, '').slice(0, -1) + '…'; g.fillText(s, x, y); };
    const block = (x, y, w, h, r, col) => { g.fillStyle = col; g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); g.fill(); };
    g.fillStyle = P.bg; g.fillRect(0, 0, W, H);
    txt('Compte rendu URSSAF', pad, pad + 14, font(700, 28), P.fg); txt(this._monthName(this.month), W - pad, pad + 14, font(700, 22), P.headFg, 'right'); txt('Touffu Shop · montants facturés aux clients', pad, pad + 44, font(500, 15), P.headFg);
    let y = pad + 76;
    secs.forEach(([name, list, tot]) => {
      block(pad, y, W - 2 * pad, 42, 14, P.th); txt(name, pad + 16, y + 21, font(700, 18), P.headFg); txt(U.eur(tot), W - pad - 16, y + 21, font(700, 18), P.headFg, 'right'); y += 52;
      if (!list.length) { txt('Aucune ligne', pad + 16, y + 20, font(500, 15), P.fg); y += 46; }
      list.forEach((l, i) => {
        if (i) { g.fillStyle = P.th; g.fillRect(pad + 16, y - 1, W - 2 * pad - 32, 1); }
        txt(this._day(l.ts), pad + 16, y + 22, font(700, 15), P.headFg); txt(l.who || 'Client du site', pad + 76, y + 14, font(700, 16), P.fg, 'left', 500); txt(l.info, pad + 76, y + 33, font(500, 13), P.fg, 'left', 500);
        txt(U.eur(l.amount), W - pad - 16, y + 22, font(700, 17), P.fg, 'right'); y += 46;
      });
      y += 22;
    });
    block(pad, y, W - 2 * pad, 118, 20, P.th);
    txt('Site internet', pad + 20, y + 24, font(500, 16), P.fg); txt(U.eur(T.site), W - pad - 20, y + 24, font(700, 16), P.fg, 'right');
    txt('En direct', pad + 20, y + 50, font(500, 16), P.fg); txt(U.eur(T.direct), W - pad - 20, y + 50, font(700, 16), P.fg, 'right');
    txt('Total à déclarer', pad + 20, y + 90, font(700, 22), P.headFg); txt(U.eur(T.all), W - pad - 20, y + 90, font(700, 28), P.headFg, 'right'); y += 142;
    notes.forEach(t => { txt(t, pad, y + 4, font(500, 15), P.fg); y += 22; });
    return cv;
  },
  async exportImg() {
    if (this.busy) return;
    try {
      const name = 'URSSAF-' + this.month + '.png', cv = await this.canvas(), blob = await new Promise(r => cv.toBlob(r, 'image/png'));
      if (!blob) throw new Error('image');
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      U.toast('Image enregistrée : ' + name);
    } catch (e) { U.toast('Impossible de créer l\'image.', true); }
  }
};
