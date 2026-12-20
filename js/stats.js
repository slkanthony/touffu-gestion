/* ============================================================
   STATISTIQUES — coeff/marge par variante (public & B2B), KPI,
   graphiques Chart.js + drill-down. Portage de l'ancienne page
   "statistics.html" du Calculateur de Prix — demande explicite
   d'Antho pour retrouver ses stats de coeff/marge.
   Page à part entière (pas un onglet de Synthèses/Tableau de
   bord) : Antho a explicitement demandé de fusionner la valorisation
   (Synthèses) dans le Tableau de bord — redondante avec sa "Vue
   d'ensemble" déjà filtrable — mais de garder cette page de stats
   de PRIX séparée, comme dans son ancienne appli ("Stats" était déjà
   son propre onglet, à part du calculateur/produits/coût/B2B).
   Granularité VARIANTE (pas produit) : un produit acheté au kilo avec
   décote paliers a un coeff qui baisse progressivement par palier, un
   produit acheté à la pièce à prix différent par taille a un coeff
   différent par taille — chaque variante doit pouvoir tomber dans sa
   propre tranche de coefficient, jamais moyennée au niveau produit.
   ============================================================ */
const Stats = {
  detail: null,      // drill-down affiché sous les graphiques
  _charts: {},
  tab: 'ca',          // 'ca' (revenus & dépenses) | 'sales' (ventes) | 'price' (coeff/marges) | 'events' | 'pack'
  salesPeriod: 'year', // par défaut : cette année (Antho 2026-12-20) · 'year' | 'm3' | 'm6' | 'y:AAAA' | 'all' (onglets Ventes et Revenus & dépenses)
  salesKind: 'all',   // 'all' | 'mast' | 'acc' — filtre de l'onglet Ventes ; l'onglet Revenus & dépenses est toujours global
  salesMetric: 'qty', // 'qty' | 'ca' — onglet Ventes : afficher les quantités ou le chiffre d'affaires
  moneyView: 'cash',  // 'cash' (argent réel) | 'result' (bénéfice) — graphique entrées / sorties
  seasonProduct: '',  // clé produit pour la saisonnalité détaillée
  priceKind: 'mast',  // 'mast' | 'acc' : catégorie affichée dans l'onglet Prix & marges
  _dormantOpen: false,
  _topOpen: false,

  toggleTop() { this._topOpen = !this._topOpen; this.render(); },
  setTab(t) { this.tab = t; this.detail = null; this.render(); },
  setPriceKind(k) { this.priceKind = k === 'acc' ? 'acc' : 'mast'; this.detail = null; this.render(); },
  _priceKindBar() {
    const k = this.priceKind === 'acc' ? 'acc' : 'mast';
    return `<div style="margin:12px 0 14px;">${U.seg([{ l: '🥩 Mastication', on: k === 'mast', js: "Stats.setPriceKind('mast')" }, { l: '🐕 Accessoires', on: k === 'acc', js: "Stats.setPriceKind('acc')" }], { label: 'Catégorie' })}</div>`;
  },
  /* Seuil de coeff critique de la catégorie affichée (mastication : b2bCoeffThreshold ; accessoires : accCoeffThreshold). */
  _thr(acc) { const S = Store.state.settings; return U.num(acc ? (S.accCoeffThreshold || S.b2bCoeffThreshold) : S.b2bCoeffThreshold); },
  setSalesPeriod(v) { this.salesPeriod = v; this.seasonProduct = ''; this.render(); },
  setSalesKind(k) { this.salesKind = k; this.seasonProduct = ''; this.render(); },
  setSalesMetric(k) { this.salesMetric = k === 'ca' ? 'ca' : 'qty'; this.render(); },
  _metric() { return this.tab === 'ca' || this.salesMetric === 'ca' ? 'ca' : 'qty'; },   // onglet Revenus = euros ; onglet Ventes = au choix
  /* Périodes (2026-12-12, Antho : « pas beaucoup de choix, et un doublon »). Plus de « 12 derniers mois » (doublon de « Cette année ») :
     cette année · 3 / 6 derniers mois · une entrée par année qui a des ventes ou des achats · depuis le début. Valeurs : 'year' | 'm3' | 'm6' | 'y:AAAA' | 'all'
     (les anciennes valeurs 'lastyear' et '12m' restent comprises). */
  _periodOpts() {
    const y0 = new Date().getFullYear(), ys = new Set();
    (Store.state.sales || []).forEach(s => { if (!s.cancelled) ys.add(new Date(s.ts).getFullYear()); });
    (typeof Achats !== 'undefined' ? Achats.list() : []).forEach(p => { const y = +String(p.date).slice(0, 4); if (y > 2000) ys.add(y); });
    const past = [...ys].filter(y => y < y0).sort((a, b) => b - a);
    return [{ v: 'year', l: 'Cette année (' + y0 + ')' }, { v: 'm3', l: '3 derniers mois' }, { v: 'm6', l: '6 derniers mois' }]
      .concat(past.map(y => ({ v: 'y:' + y, l: 'Année ' + y })), [{ v: 'all', l: 'Depuis le début' }]);
  },
  /* Bornes en ms de la période (mêmes mois que Compta._months) : { from, to } */
  _range(period) {
    const per = period === 'lastyear' ? 'y:' + (new Date().getFullYear() - 1) : (period || 'all'), d = new Date();
    if (per === 'all') return { from: 0, to: Infinity };
    if (per === 'year') return { from: new Date(d.getFullYear(), 0, 1).getTime(), to: Infinity };
    if (per === '12m') return { from: new Date(d.getFullYear(), d.getMonth() - 11, 1).getTime(), to: Infinity };
    let m = /^m(\d{1,2})$/.exec(per); if (m) return { from: new Date(d.getFullYear(), d.getMonth() - (+m[1] - 1), 1).getTime(), to: Infinity };
    m = /^y:(\d{4})$/.exec(per); if (m) return { from: new Date(+m[1], 0, 1).getTime(), to: new Date(+m[1] + 1, 0, 1).getTime() - 1 };
    return { from: 0, to: Infinity };
  },
  /* ═══ Période du bloc « Chiffre d'affaires » du Tableau de bord (2026-12-16, Antho : « c'est quoi la différence entre cette année et
     12 derniers mois ? il faudrait pouvoir choisir 6 derniers mois, ce mois-ci ou autre ») ═══
     per : 'month' (ce mois-ci) | 'm3' | 'm6' | '12m' (N mois calendaires, mois courant compris, comme Stats._range / Compta._months)
         | 'year' (1er janvier → aujourd'hui) | 'lastyear' | 'y:AAAA' | 'all' (depuis la 1re vente ou le 1er achat, `firstTs`)
         | 'c:AAAA-MM-JJ:AAAA-MM-JJ' (dates au choix).
     Rend { per, label, from, to, months, gran, buckets: [{ from, to, label }], cmp: { from, to, label } | null }.
     gran = maille de la courbe : 'day' (≤ 45 jours), 'week' (≤ 120 jours, semaines du lundi), 'month', 'year' (> 4 ans).
     cmp = même durée juste avant (« ce mois-ci » du 1er au 16 décembre ↔ du 1er au 16 novembre ; une année passée ↔ l'année d'avant). */
  dashPeriod(per, nowD, firstTs) {
    const now = nowD ? new Date(nowD) : new Date(), Y = now.getFullYear(), M = now.getMonth();
    const DAY = 86400000, endOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
    const sameDay = (y, m) => { const last = new Date(y, m + 1, 0).getDate(); return new Date(y, m, Math.min(now.getDate(), last), 23, 59, 59, 999).getTime(); };
    const fmt = (ts, yr) => new Date(ts).toLocaleDateString('fr-FR', yr ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' }).replace('.', '');
    const span = (a, b) => fmt(a, new Date(a).getFullYear() !== new Date(b).getFullYear()) + ' → ' + fmt(b, true);
    let p = String(per || 'year'), from, to = endOfDay(now), label, cmp = null, m;
    if (p === 'lastyear') p = 'y:' + (Y - 1);
    if (p === 'y:' + Y) p = 'year';
    if ((m = /^c:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/.exec(p))) {
      let a = new Date(m[1] + 'T00:00:00'), b = new Date(m[2] + 'T00:00:00');
      if (isNaN(a) || isNaN(b)) p = 'year';
      else {
        if (b < a) [a, b] = [b, a];
        from = a.getTime(); to = endOfDay(b);
        const len = to - from + 1;
        label = 'Du ' + fmt(from, true) + ' au ' + fmt(to, true);
        cmp = { from: from - len, to: from - 1, label: 'les ' + Math.round(len / DAY) + ' jours précédents' };
      }
    }
    if (from === undefined) {
      if (p === 'month') {
        from = new Date(Y, M, 1).getTime(); label = 'Ce mois-ci';
        cmp = { from: new Date(Y, M - 1, 1).getTime(), to: sameDay(Y, M - 1), label: 'la même période le mois dernier' };
      } else if ((m = /^m(\d{1,2})$/.exec(p)) || p === '12m') {
        const n = p === '12m' ? 12 : Math.max(1, +m[1]);
        from = new Date(Y, M - (n - 1), 1).getTime(); label = n + ' derniers mois';
        cmp = { from: new Date(Y, M - (2 * n - 1), 1).getTime(), to: sameDay(Y, M - n), label: 'les ' + n + ' mois précédents' };
        if (n === 1) { p = 'month'; label = 'Ce mois-ci'; cmp.label = 'la même période le mois dernier'; }
      } else if ((m = /^y:(\d{4})$/.exec(p)) && +m[1] < Y) {
        const y = +m[1];
        from = new Date(y, 0, 1).getTime(); to = new Date(y + 1, 0, 1).getTime() - 1; label = 'Année ' + y;
        cmp = { from: new Date(y - 1, 0, 1).getTime(), to: from - 1, label: 'l\'année ' + (y - 1) };
      } else if (p === 'all') {
        const f = firstTs ? new Date(firstTs) : now;
        from = new Date(f.getFullYear(), f.getMonth(), 1).getTime(); label = 'Depuis le début';
      } else {
        p = 'year'; from = new Date(Y, 0, 1).getTime(); label = 'Cette année';
        cmp = { from: new Date(Y - 1, 0, 1).getTime(), to: sameDay(Y - 1, M), label: 'la même période en ' + (Y - 1) };
      }
    }
    if (from > to) from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const end = Math.min(to, endOfDay(now));   // la courbe s'arrête à aujourd'hui (pas de jours à venir à zéro)
    const days = Math.round((Math.max(end, from) - from) / DAY) + 1;
    const a = new Date(from), mIdx = d => d.getFullYear() * 12 + d.getMonth();
    const months = Math.max(1, mIdx(new Date(Math.max(end, from))) - mIdx(a) + 1);
    const gran = days <= 45 ? 'day' : days <= 120 ? 'week' : months > 48 ? 'year' : 'month';
    const buckets = [], multiY = a.getFullYear() !== new Date(Math.max(end, from)).getFullYear();
    if (gran === 'day') {
      for (let d = new Date(a); d.getTime() <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1))
        buckets.push({ from: d.getTime(), to: endOfDay(d), label: p === 'month' ? String(d.getDate()) : fmt(d.getTime()) });
    } else if (gran === 'week') {
      let d = new Date(a);
      while (d.getTime() <= end) {
        const nx = new Date(d.getFullYear(), d.getMonth(), d.getDate() + (8 - (d.getDay() || 7)));   // lundi suivant
        buckets.push({ from: d.getTime(), to: Math.min(nx.getTime() - 1, end), label: fmt(d.getTime()) });
        d = nx;
      }
    } else if (gran === 'month') {
      for (let d = new Date(a.getFullYear(), a.getMonth(), 1); d.getTime() <= end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
        const l = d.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '');
        buckets.push({ from: Math.max(d.getTime(), from), to: Math.min(new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() - 1, end), label: multiY ? l + ' ' + String(d.getFullYear()).slice(2) : l });
      }
    } else {
      for (let y = a.getFullYear(); new Date(y, 0, 1).getTime() <= end; y++)
        buckets.push({ from: Math.max(new Date(y, 0, 1).getTime(), from), to: Math.min(new Date(y + 1, 0, 1).getTime() - 1, end), label: String(y) });
    }
    return { per: p, label, range: span(from, end), from, to: end, months, gran, buckets, cmp };
  },
  /* Choix rapides (pilule) et choix supplémentaires (menu « Autre ») du bloc « Chiffre d'affaires » */
  dashPeriodQuick: [['month', 'Ce mois'], ['m3', '3 mois'], ['m6', '6 mois'], ['12m', '12 mois'], ['year', 'Cette année']],
  setSeasonProduct(v) { this.seasonProduct = v; this.render(); },
  toggleDormant() { this._dormantOpen = !this._dormantOpen; this.render(); },

  tabBar() {
    const t = this.tab || 'ca';
    const tabs = [['ca', '💶 Revenus &amp; dépenses'], ['sales', '🛒 Ventes'], ['price', '📊 Prix &amp; marges'], ['events', '🎪 Événements'], ['pack', '📦 Emballages']];
    return `<div class="card">${U.seg(tabs.map(([k, l]) => ({ l, on: t === k, js: `Stats.setTab('${k}')` })), { full: true, scroll: true, label: 'Statistiques' })}</div>`;
  },

  render() {
    U.syncFilters('stats', this, ['tab', 'salesPeriod', 'salesKind', 'salesMetric', 'moneyView', 'seasonProduct', 'priceKind']);
    if (this.salesPeriod === 'lastyear') this.salesPeriod = 'y:' + (new Date().getFullYear() - 1);   // anciennes valeurs mémorisées
    else if (this.salesPeriod === '12m') this.salesPeriod = 'year';
    if (this.tab === 'ca') return this.renderMoney();
    if (this.tab === 'sales') return this.renderSales();
    if (this.tab === 'pack') return this.renderPack();
    if (this.tab === 'events') return this.renderEvents();
    return this.renderPrice();
  },

  /* ═══════════ Onglet « 📦 Emballages » (2026-09-26) ═══════════
     Sachets : historique de conditionnement des lots (v.packHistory, posé par Stock._packApply).
     Cartons : lignes consommables (kind 'C') des ventes dont le consommable est de catégorie « Cartons ».
     But (Antho) : voir ce qui sert le plus / le moins pour réduire le nombre de formats. */
  /* ═══════════ Onglet « 🎪 Événements » (2026-09-27) ═══════════
     Rentabilité par événement nommé (sale.eventName, saisi au retour d'événement ou via
     « 🎪 Modifier » dans l'historique). Une édition = une année de cet événement.
     Mêmes formules que la compta du Tableau de bord (coût de revient figé/estimé, frais
     SumUp/Stripe, frais de stand, consommables, cotisations par nature, TVA si assujetti). */
  _eventAgg() {
    const S = Store.state.settings;
    const socStd = U.num(S.socialTaxRate) / 100, socHM = Pricing.socialRateHandmade() / 100;
    const cardRate = U.num(S.cardFeeRate) / 100, stripeRate = U.num(S.stripeFeeRate) / 100;
    const vr = U.num(S.vatRate);
    const saleCalc = s => {
      const items = s.items || [];
      const ca = U.num(s.total);
      const caAcc = items.filter(i => i.kind === 'A').reduce((a, i) => a + U.num(i.price) * U.num(i.qty), 0);
      const cogs = items.filter(i => i.kind === 'M' || i.kind === 'A').reduce((a, i) => a + Pricing.saleItemCost(i), 0);
      const conso = items.filter(i => i.kind === 'C').reduce((a, i) => a + Pricing.saleItemCost(i), 0);
      const base = (s.payment === 'sumup' || s.payment === 'stripe') ? ca + U.num(s.shippingFeeCollected) : 0;
      const fee = s.payment === 'sumup' ? base * cardRate : s.payment === 'stripe' ? base * stripeRate : 0;
      const cotis = (caAcc * socHM + (ca - caAcc + U.num(s.shippingFeeCollected)) * socStd) * Pricing.urssafK();
      const tva = S.vatActive && vr > 0 ? ca * vr / (100 + vr) : 0;
      const stand = U.num(s.eventFee), travel = U.num(s.travelCost), meal = U.num(s.mealFee);
      const tx = (s.sumupRefs && s.sumupRefs.length) || 1;
      return { ca, cogs, conso, fee, cotis, tva, stand, travel, meal, tx, net: ca - cogs - conso - fee - cotis - tva - stand - travel - meal + U.num(s.shippingFeeCollected) - U.num(s.shippingCost) };
    };
    const zero = () => ({ ca: 0, cogs: 0, conso: 0, fee: 0, cotis: 0, tva: 0, stand: 0, travel: 0, meal: 0, tx: 0, net: 0, days: new Set() });
    const add = (t, c, day) => { Object.keys(c).forEach(k => { t[k] += c[k]; }); t.days.add(day); };
    const byName = {};
    Store.state.sales.filter(s => !s.cancelled && s.eventName).forEach(s => {
      const d = new Date(s.ts), day = U.dayKey(d), y = d.getFullYear();
      const e = byName[s.eventName] || (byName[s.eventName] = { name: s.eventName, tot: zero(), years: {} });
      const c = saleCalc(s);
      add(e.tot, c, day);
      add(e.years[y] || (e.years[y] = zero()), c, day);
    });
    const unnamed = Store.state.sales.filter(s => !s.cancelled && Ventes._isEventSale(s) && !s.eventName).length;
    const list = Object.values(byName).map(e => ({ ...e, editions: Object.keys(e.years).length, nDays: e.tot.days.size, perDay: e.tot.net / (e.tot.days.size || 1), basket: e.tot.ca / (e.tot.tx || 1) }));
    return { list, unnamed };
  },
  _toggleEv(enc) { const k = decodeURIComponent(enc); const o = this._evOpen || (this._evOpen = {}); o[k] = !o[k]; this.render(); },
  setEventSort(k) {
    const cur = this._evSort || { k: 'net', dir: 'desc' };
    this._evSort = cur.k === k ? { k, dir: cur.dir === 'asc' ? 'desc' : 'asc' } : { k, dir: k === 'name' ? 'asc' : 'desc' };
    this.render();
  },
  renderEvents() {
    const { list, unnamed } = this._eventAgg();
    const so = this._evSort || { k: 'net', dir: 'desc' };
    const dir = so.dir === 'asc' ? 1 : -1;
    const val = (e, k) => k === 'name' ? e.name : k === 'editions' ? e.editions : k === 'days' ? e.nDays : k === 'perDay' ? e.perDay : k === 'basket' ? e.basket : e.tot[k];
    list.sort((a, b) => so.k === 'name' ? dir * U.sortFr(a.name, b.name) : dir * (val(a, so.k) - val(b, so.k)));
    const sh = (k, l) => `<span class="sortable ${so.k === k ? 'active' : ''}" onclick="Stats.setEventSort('${k}')">${l} ${so.k === k ? (so.dir === 'asc' ? '▲' : '▼') : '⇕'}</span>`;
    const neg = v => v ? '− ' + U.eur(v) : '—';
    const rowCells = t => `<td class="num sensitive">${U.eur(t.ca)}</td><td class="num sensitive">${neg(t.cogs)}</td><td class="num sensitive">${neg(t.stand)}</td><td class="num sensitive">${neg(t.meal)}</td><td class="num sensitive">${neg(t.travel)}</td><td class="num sensitive">${neg(t.fee)}</td><td class="num sensitive">${neg(t.conso)}</td><td class="num sensitive">${neg(t.cotis)}</td><td class="num sensitive ${t.net >= 0 ? 'pos' : 'neg'}"><b>${U.eur(t.net)}</b></td>`;
    const open = this._evOpen || (this._evOpen = {});
    const rows = list.map(e => {
      const years = Object.keys(e.years).sort().reverse();
      const yRows = years.map((y, i) => {
        const t = e.years[y], prev = e.years[years[i + 1]];
        const evo = prev && prev.net ? (t.net - prev.net) / Math.abs(prev.net) * 100 : null;
        return `<tr class="ev-year"><td class="col-name" style="padding-left:28px;">${y} ${evo === null ? '' : `<span class="${evo >= 0 ? 'pos' : 'neg'}" style="font-size:.78rem;font-weight:600;">${evo >= 0 ? '▲ +' : '▼ '}${Math.round(evo)} %</span>`}</td><td class="num">1</td><td class="num">${t.days.size}</td>${rowCells(t)}<td class="num sensitive">${U.eur(t.net / (t.days.size || 1))}</td><td class="num sensitive">${U.eur(t.ca / (t.tx || 1))}</td></tr>`;
      }).join('');
      const k = encodeURIComponent(e.name).replace(/'/g, '%27');
      return `<tr style="cursor:pointer;" onclick="Stats._toggleEv('${k}')"><td class="col-name" style="text-align:left;"><b>${open[e.name] ? '▾' : '▸'} ${U.esc(e.name)}</b></td><td class="num">${e.editions}</td><td class="num">${e.nDays}</td>${rowCells(e.tot)}<td class="num sensitive">${U.eur(e.perDay)}</td><td class="num sensitive">${U.eur(e.basket)}</td></tr>${open[e.name] ? yRows : ''}`;
    }).join('');
    App.mount(`
      <div class="view-title"><h1>Statistiques</h1><span class="sub">rentabilité par événement</span></div>
      ${this.tabBar()}
      ${unnamed ? `<div class="card" style="border-left:4px solid #f5b041;"><p class="mb0">⚠️ <b>${unnamed}</b> vente(s) d'événement sans nom ne sont pas comptées ici. Nomme-les via <b>Ventes → historique → 🎪 Modifier</b>.</p></div>` : ''}
      ${list.length ? `<div class="card sensitive"><h2>📊 Ce que chaque événement te rapporte</h2>
        <p class="muted help">Toutes éditions confondues : la barre claire est le chiffre d'affaires, la barre pleine ce qu'il te reste une fois tout payé (marchandises, stand, repas, déplacement, frais, cotisations). En rouge : événement à perte.</p>
        <div style="position:relative;height:${Math.max(200, Math.min(list.length, 15) * 46 + 50)}px;"><canvas id="eventsChart"></canvas></div></div>` : ''}
      <div class="card">
        <h2>🎪 Rentabilité par événement</h2>
        ${list.length ? U.fold('events', list.length, `<div class="table-wrap"><table class="pack-tbl"><thead><tr><th class="col-name" style="text-align:left;">${sh('name', 'Événement')}</th><th class="num">${sh('editions', 'Éditions')}</th><th class="num">${sh('days', 'Jours')}</th><th class="num">${sh('ca', 'CA')}</th><th class="num">${sh('cogs', 'Coût revient')}</th><th class="num">${sh('stand', 'Stand')}</th><th class="num">${sh('meal', 'Repas')}</th><th class="num">${sh('travel', 'Déplacement')}</th><th class="num">${sh('fee', 'Frais paiement')}</th><th class="num">${sh('conso', 'Conso.')}</th><th class="num">${sh('cotis', 'Cotisations')}</th><th class="num">${sh('net', 'Bénéfice net')}</th><th class="num">${sh('perDay', 'Bénéfice / jour')}</th><th class="num">${sh('basket', 'Panier moyen')}</th></tr></thead><tbody>${rows}</tbody></table></div>`, { unit: 'événements' }) + `
        <p class="muted help" style="font-size:.82rem;">Clique un événement pour voir ses éditions année par année (▲▼ = évolution du bénéfice net par rapport à l'édition précédente). <b>Couleurs :</b> les colonnes de coûts (précédées d'un « − ») sont simplement déduites du CA ; seul le <b>bénéfice net</b> est coloré — 🟢 vert = gagné, 🔴 rouge = perdu.</p>`
        : '<p class="muted">Aucun événement nommé pour l\'instant. Donne un nom à tes journées au moment du <b>Retour d\'événement</b>, ou via <b>🎪 Modifier</b> dans l\'historique des ventes.</p>'}
      </div>`);
    this._drawEvents(list);
  },
  /* Graphique de l'onglet Événements : CA (clair) et bénéfice net (vert / rouge) par événement, du plus rentable au moins rentable. */
  _drawEvents(list) {
    const cv = document.getElementById('eventsChart'); if (!cv || typeof Chart === 'undefined') return;
    Object.values(this._charts).forEach(c => c?.destroy()); this._charts = {};
    const textColor = Theme.get() === 'dark' ? '#eee3d3' : '#1c2b33', rows = list.slice().sort((a, b) => b.tot.net - a.tot.net).slice(0, 15), r2 = v => Math.round(v * 100) / 100;
    this._charts.events = new Chart(cv, {
      type: 'bar',
      data: { labels: rows.map(e => e.name), datasets: [
        { label: "Chiffre d'affaires", data: rows.map(e => r2(e.tot.ca)), backgroundColor: '#6fa3c8' },
        { label: 'Bénéfice net', data: rows.map(e => r2(e.tot.net)), backgroundColor: rows.map(e => e.tot.net >= 0 ? '#4a7c59' : '#c0564a') }
      ] },
      options: { indexAxis: 'y', maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom', labels: { color: textColor, boxWidth: 9, boxHeight: 9, padding: 14, font: { size: 11 } } },
          tooltip: { callbacks: { label: c => ` ${c.dataset.label} : ${U.eur(c.parsed.x)}`, afterBody: items => { const e = rows[items[0].dataIndex]; return [`${e.editions} édition(s) · ${e.nDays} jour(s)`, `Bénéfice / jour : ${U.eur(e.perDay)}`]; } } } },
        scales: { x: { ticks: { color: textColor, callback: v => U.eur(v, 0) } }, y: { ticks: { color: textColor, font: { size: 11 }, callback(v) { const t = this.getLabelForValue(v); return t.length > 24 ? t.slice(0, 23) + '…' : t; } } } } }
    });
  },

  _packAgg() {
    const R = this._range(this.salesPeriod);
    const inPeriod = iso => { const t = new Date(iso).getTime(); return t >= R.from && t <= R.to; };
    const S = Store.state.settings;
    const consos = Store.state.consumables || [];
    const isCat = (c, re) => re.test((c && c.category) || '');
    // Fiches prix (variantes actives) qui utilisent chaque entrée du référentiel sachets/blisters
    // → « utilisation prévue », disponible tout de suite, même sans historique de conditionnement.
    const fichesByRef = {};
    Store.catActive().forEach(p => (p.variants || []).filter(v => v.enabled !== false).forEach(v => {
      if (!v.sachetId || String(v.sachetId) === '0') return;
      (fichesByRef[v.sachetId] = fichesByRef[v.sachetId] || []).push(p.name + ' ' + Pricing.labelVariant(v));
    }));
    const mk = c => ({ id: c.id, name: c.name, dims: c.dimensions || '', unitCost: U.num(c.costUnit) * Pricing.vatK(), stock: U.num(c.qty), unit: c.unit, uses: 0, qty: 0, cost: 0, last: '', prods: {}, fiches: [] });
    // Sachets
    const sach = {};
    consos.filter(c => isCat(c, /sachet/i)).forEach(c => { sach[c.id] = mk(c); });
    (S.sachets || []).filter(s => (s.type || 'sachet') === 'sachet' && s.consumableId && sach[s.consumableId])
      .forEach(s => { sach[s.consumableId].fiches.push(...(fichesByRef[s.id] || [])); });
    // Blisters : on part de TOUT le référentiel (rouleaux × longueurs), puis on ajoute l'historique
    const rolls = S.blisterRolls || {};
    Params._syncPackagingCosts();
    const blis = {};
    const wEntry = (widthMm, widthStr) => blis[widthMm] || (blis[widthMm] = { widthMm, widthStr, rollId: (rolls[String(widthMm)] || {}).consumableId || '', lengths: {} });
    const lEntry = (w, lengthMm, lengthStr) => w.lengths[lengthMm] || (w.lengths[lengthMm] = { lengthMm, lengthStr, unitCost: 0, uses: 0, qty: 0, cost: 0, last: '', prods: {}, fiches: [] });
    (S.sachets || []).filter(s => s.type === 'blister').forEach(s => {
      const d = Params._blisterDims(s); if (!d) return;
      const L = lEntry(wEntry(d.widthMm, d.widthStr), d.lengthMm, d.lengthStr);
      L.unitCost = U.num(s.cost);
      L.fiches.push(...(fichesByRef[s.id] || []));
    });
    Store.state.stockM.forEach(p => (p.variants || []).forEach(v => (v.packHistory || []).forEach(h => {
      if (!inPeriod(h.date)) return;
      const k = p.name + ' ' + Pricing.labelVariant(v);
      if (h.type === 'blister') {
        const parts = (h.dims || '').split('×');
        const w = wEntry(h.widthMm, parts[0] || (h.widthMm + 'mm'));
        if (!w.rollId) w.rollId = h.consoId;
        const L = lEntry(w, h.lengthMm, parts[1] || (h.lengthMm / 10 + 'cm'));
        if (!L.unitCost) L.unitCost = U.num(h.unitCost);
        L.uses++; L.qty += U.num(h.qty); L.cost += U.num(h.qty) * U.num(h.unitCost);
        if (!L.last || h.date > L.last) L.last = h.date;
        L.prods[k] = (L.prods[k] || 0) + U.num(h.qty);
        return;
      }
      const r = sach[h.consoId] || (sach[h.consoId] = { id: h.consoId, name: h.name + ' (supprimé)', dims: h.dims || '', unitCost: U.num(h.unitCost), stock: 0, uses: 0, qty: 0, cost: 0, last: '', prods: {}, fiches: [] });
      r.uses++; r.qty += U.num(h.qty); r.cost += U.num(h.qty) * U.num(h.unitCost);
      if (!r.last || h.date > r.last) r.last = h.date;
      r.prods[k] = (r.prods[k] || 0) + U.num(h.qty);
    })));
    // Cartons
    const cart = {};
    consos.filter(c => isCat(c, /carton/i)).forEach(c => { cart[c.id] = mk(c); cart[c.id].fiches = null; });
    Store.state.sales.filter(s => !s.cancelled && inPeriod(new Date(s.ts).toISOString())).forEach(s => {
      const items = s.items || [];
      items.filter(i => i.kind === 'C' && cart[i.pId]).forEach(i => {
        const r = cart[i.pId];
        r.uses++; r.qty += U.num(i.qty); r.cost += U.num(i.cost);
        const d = U.dayKey(s.ts);
        if (!r.last || d > r.last) r.last = d;
        items.filter(x => x.kind !== 'C').forEach(x => { r.prods[x.name] = (r.prods[x.name] || 0) + 1; });
      });
    });
    const sort = o => Object.values(o).sort((a, b) => b.qty - a.qty || (b.fiches || []).length - (a.fiches || []).length || U.sortFr(a.name, b.name));
    const blisters = Object.values(blis).sort((a, b) => a.widthMm - b.widthMm).map(w => {
      const roll = consos.find(c => c.id === w.rollId);
      const unit = ((roll && roll.unit) || 'm').toLowerCase();
      const perM = roll ? U.num(roll.costUnit) * Pricing.vatK() * (unit === 'mm' ? 1000 : unit === 'cm' ? 100 : 1) : 0; // € par mètre
      return { ...w, roll, perM, lengths: Object.values(w.lengths).sort((a, b) => a.lengthMm - b.lengthMm) };
    });
    return { sach: sort(sach), cart: sort(cart), blisters };
  },

  _fichesCell(list) {
    if (!list) return '';
    if (!list.length) return '<td class="num"><span class="muted">0</span></td>';
    const title = U.esc(list.slice().sort(U.sortFr).join('\n'));
    return `<td class="num" title="${title}" style="cursor:help;"><b>${list.length}</b></td>`;
  },

  _packTable(rows, unitWord, prodWord) {
    if (!rows.length) return '<p class="muted">Aucun consommable de cette catégorie.</p>';
    const withFiches = rows.some(r => Array.isArray(r.fiches));
    const total = rows.reduce((a, r) => a + r.qty, 0) || 1;
    const sixMonths = new Date(Date.now() - 182 * 86400000).toISOString().slice(0, 10);
    const lbl = r => U.esc(r.name) + (r.dims ? ` <span class="muted">${U.esc(r.dims)}</span>` : '');
    return U.fold('pack:' + unitWord, rows.length, `<div class="table-wrap"><table class="pack-tbl">
      <thead><tr><th class="col-name">Emballage</th><th class="num">Coût / u.</th><th class="num">En stock</th>${withFiches ? '<th class="num" title="Nombre de variantes de fiches prix (Prix mastication) qui utilisent cet emballage — survole pour la liste">Fiches prix</th>' : ''}<th class="num">${unitWord}</th><th class="num">Part</th><th class="num">Coût total</th><th>Dernier usage</th><th>${prodWord}</th><th>Statut</th></tr></thead>
      <tbody>${rows.map(r => {
        const top = Object.entries(r.prods).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, q]) => `${U.esc(n)} <span class="muted">(${U.qty(q)})</span>`).join(', ') || '<span class="muted">—</span>';
        const cObj = Store.state.consumables.find(c => c.id === r.id);
        const nF = Array.isArray(r.fiches) ? r.fiches.length : null;
        let st;
        if (r.qty) st = r.last < sixMonths ? '<span class="badge warn">peu utilisé (+6 mois)</span>' : '<span class="badge ok">actif</span>';
        else if (nF) st = '<span class="badge info">prévu (fiches prix)</span>';
        else st = '<span class="badge bad">jamais utilisé</span>';
        if (cObj && cObj.toReplace) st += typeof Stock !== 'undefined' ? Stock.replaceBadge(cObj) : ' 🚩';
        const dim = !r.qty && !nF;
        return `<tr class="${dim ? 'dim' : ''}"><td class="col-name">${lbl(r)}</td><td class="num sensitive">${U.eur(r.unitCost)}</td><td class="num">${U.qty(r.stock)}</td>${withFiches ? this._fichesCell(r.fiches || []) : ''}<td class="num"><b>${U.qty(r.qty)}</b></td><td class="num">${Math.round(r.qty / total * 100)} %</td><td class="num sensitive">${U.eur(r.cost)}</td><td>${r.last ? U.frDate(r.last) : '<span class="muted">—</span>'}</td><td style="font-size:.85rem;">${top}</td><td>${st}</td></tr>`;
      }).join('')}</tbody></table></div>`, { unit: 'emballages' });
  },

  _blisterHTML(bl) {
    if (!bl.length) return '<p class="muted">Aucun blister dans le référentiel (Prix mastication → 3. Conditionnement).</p>';
    return bl.map(w => {
      const tot = w.lengths.reduce((a, L) => a + L.qty, 0) || 1;
      const meters = w.lengths.reduce((a, L) => a + L.qty * L.lengthMm / 1000, 0);
      const nF = w.lengths.reduce((a, L) => a + L.fiches.length, 0);
      const opts = w.lengths.map(L => `<option value="${L.lengthMm}">${U.esc(L.lengthStr)}</option>`).join('');
      const opts2 = w.lengths.map((L, i) => `<option value="${L.lengthMm}" ${i === 1 ? 'selected' : ''}>${U.esc(L.lengthStr)}</option>`).join('');
      const open = !!(this._rollOpen || {})[w.widthMm];
      return `<details class="fold sachet-group" style="margin:8px 0;" ${open ? 'open' : ''} ontoggle="(Stats._rollOpen=Stats._rollOpen||{})[${w.widthMm}]=this.open">
        <summary style="cursor:pointer;padding:8px 0;"><b style="font-size:1rem;">Rouleau ${U.esc(w.widthStr)}</b> <span class="muted" style="font-size:.85rem;">${w.roll ? '· ' + U.esc(w.roll.name) + ' · ' + U.eur(w.perM) + '/m · stock ' + U.qty(w.roll.qty) + ' ' + U.esc(w.roll.unit || 'm') : '· rouleau non lié'} · ${nF} fiche(s) prix · ${U.qty(Math.round(meters * 100) / 100)} m consommés</span>${w.roll && w.roll.toReplace && typeof Stock !== 'undefined' ? Stock.replaceBadge(w.roll) : ''}</summary>
        <div class="table-wrap"><table class="pack-tbl">
          <thead><tr><th class="col-name">Longueur de découpe</th><th class="num">Coût / découpe</th><th class="num" title="Variantes de fiches prix qui utilisent cette découpe — survole pour la liste">Fiches prix</th><th class="num">Découpes</th><th class="num">Part</th><th class="num">Mètres</th><th class="num">Coût</th><th>Dernier usage</th><th>Produits conditionnés</th><th>Statut</th></tr></thead>
          <tbody>${w.lengths.map(L => {
            const top = Object.entries(L.prods).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, q]) => `${U.esc(n)} <span class="muted">(${U.qty(q)})</span>`).join(', ') || '<span class="muted">—</span>';
            const st = L.qty ? '<span class="badge ok">actif</span>' : L.fiches.length ? '<span class="badge info">prévu (fiches prix)</span>' : '<span class="badge bad">aucune fiche</span>';
            return `<tr class="${!L.qty && !L.fiches.length ? 'dim' : ''}"><td class="col-name"><b>${U.esc(L.lengthStr)}</b></td><td class="num sensitive">${U.eur(L.unitCost)}</td>${this._fichesCell(L.fiches)}<td class="num"><b>${U.qty(L.qty)}</b></td><td class="num">${Math.round(L.qty / tot * 100)} %</td><td class="num">${U.qty(Math.round(L.qty * L.lengthMm / 10) / 100)}</td><td class="num sensitive">${U.eur(L.cost)}</td><td>${L.last ? U.frDate(L.last) : '<span class="muted">—</span>'}</td><td style="font-size:.85rem;">${top}</td><td>${st}</td></tr>`;
          }).join('')}</tbody></table></div>
        ${w.lengths.length > 1 ? `<div class="frow mt" style="align-items:flex-end;gap:8px;">
          <div class="fg" style="max-width:170px;"><label>Simuler : remplacer</label><select id="bsim_a_${w.widthMm}" onchange="Stats._simBlister(${w.widthMm})">${opts}</select></div>
          <div class="fg" style="max-width:170px;"><label>par (plus long)</label><select id="bsim_b_${w.widthMm}" onchange="Stats._simBlister(${w.widthMm})">${opts2}</select></div>
          <div class="fg" style="flex:2;"><span id="bsim_r_${w.widthMm}" class="muted"></span></div>
        </div>` : ''}
      </details>`;
    }).join('');
  },
  /* Simulateur de regroupement : remplacer la longueur A par B (plus longue) pour découper à
     l'avance en moins de formats. Toujours : surcoût PAR découpe + nb de fiches prix concernées.
     Avec historique : mètres en plus (= perte) et surcoût sur la période. */
  _simBlister(widthMm) {
    const out = document.getElementById('bsim_r_' + widthMm); if (!out) return;
    const w = (this._packAgg().blisters || []).find(x => x.widthMm === widthMm); if (!w) return;
    const a = U.num(U.val('bsim_a_' + widthMm)), b = U.num(U.val('bsim_b_' + widthMm));
    const A = w.lengths.find(L => L.lengthMm === a), B = w.lengths.find(L => L.lengthMm === b);
    if (!A || !B) return;
    if (b <= a) { out.innerHTML = 'Choisis une longueur de remplacement <b>plus longue</b> que celle remplacée.'; return; }
    const perCut = (b - a) / 1000 * w.perM || (B.unitCost - A.unitCost);
    let html = `Chaque découpe de ${U.esc(A.lengthStr)} faite en ${U.esc(B.lengthStr)} = <b>+${U.qty((b - a) / 10)} cm</b> de rouleau, soit <b class="neg">+${U.eur(perCut)}</b> par découpe · <b>${A.fiches.length}</b> fiche(s) prix concernée(s)`;
    if (A.qty) {
      const extraM = A.qty * (b - a) / 1000;
      html += `<br>Sur la période : ${U.qty(A.qty)} découpes → <b class="neg">+${U.qty(Math.round(extraM * 100) / 100)} m</b>` + (w.perM ? `, <b class="neg">+${U.eur(extraM * w.perM)}</b>` : '');
    } else html += '<br><span class="muted">Pas encore de découpes enregistrées : le total sur la période apparaîtra avec les conditionnements.</span>';
    out.innerHTML = html + ' — une longueur de moins à préparer.';
  },

  renderPack() {
    const agg = this._packAgg();
    const periodOpts = this._periodOpts();
    App.mount(`
      <div class="view-title"><h1>Statistiques</h1><span class="sub">emballages — sachets, blisters & cartons</span></div>
      ${this.tabBar()}
      <div class="card">
        <div class="fg" style="max-width:220px;margin:0;"><label>Période</label>${U.customSelect({ value: this.salesPeriod, options: periodOpts, onPick: 'Stats.setSalesPeriod' })}</div>
        <p class="muted help mb0 mt" style="font-size:.85rem;">Sachets : d'après le conditionnement indiqué à l'ajout des lots (Stock → ＋ Ajouter un lot, ou 📦 sur un lot). Cartons : d'après les consommables de catégorie « Cartons » ajoutés aux ventes. Le « jamais / peu utilisé » t'aide à repérer les formats à supprimer ou remplacer.</p>
      </div>
      <div class="card"><h2>🛍️ Sachets</h2>${this._packChartBox(agg.sach, 'packSachChart')}${this._packTable(agg.sach, 'Sachets utilisés', 'Produits qui l\'utilisent le plus')}</div>
      <div class="card"><h2>🎞️ Blisters</h2>${this._packChartBox(this._blisterRows(agg.blisters), 'packBlisChart')}<p class="muted help mb0" style="font-size:.85rem;">Par largeur de rouleau et longueur de découpe. Le simulateur montre ce que coûterait de regrouper deux longueurs (découper à l'avance en moins de formats, avec un peu de perte).</p>${this._blisterHTML(agg.blisters)}</div>
      <div class="card"><h2>📦 Cartons</h2>${this._packChartBox(agg.cart, 'packCartChart')}${this._packTable(agg.cart, 'Colis envoyés', 'Produits le plus souvent envoyés dedans')}</div>`);
    agg.blisters.forEach(w => { if (w.lengths.length > 1) this._simBlister(w.widthMm); });
    Object.values(this._charts).forEach(c => c?.destroy()); this._charts = {};
    this._drawPackChart('packSachChart', agg.sach, 'sachets');
    this._drawPackChart('packBlisChart', this._blisterRows(agg.blisters), 'découpes');
    this._drawPackChart('packCartChart', agg.cart, 'colis');
  },
  /* Blisters mis à plat (une ligne par largeur × longueur) pour le même graphique que les sachets et cartons. */
  _blisterRows(bl) { return (bl || []).flatMap(w => w.lengths.map(L => ({ name: 'Blister ' + w.widthStr + ' × ' + L.lengthStr, qty: L.qty }))); },
  _PACK_TOP: 10,
  _packChartBox(rows, id) {
    const used = rows.filter(r => r.qty > 0);
    if (!used.length) return `<p class="muted help">Pas encore d'utilisation sur cette période : le graphique apparaîtra avec les premiers conditionnements.</p>`;
    const h = Math.max(90, Math.min(used.length, this._PACK_TOP) * 30 + 30);
    return `<div style="position:relative;height:${h}px;margin-bottom:10px;"><canvas id="${id}"></canvas></div>`;
  },
  /* Barres horizontales triées : l'emballage le plus utilisé en haut, plus long = plus utilisé. */
  _drawPackChart(id, rows, unit) {
    const cv = document.getElementById(id); if (!cv || typeof Chart === 'undefined') return;
    const top = rows.filter(r => r.qty > 0).sort((a, b) => b.qty - a.qty).slice(0, this._PACK_TOP);
    const total = rows.reduce((a, r) => a + (r.qty || 0), 0) || 1;
    const textColor = Theme.get() === 'dark' ? '#eee3d3' : '#1c2b33';
    this._charts[id] = new Chart(cv, {
      type: 'bar',
      data: { labels: top.map(r => r.name + (r.dims ? ' ' + r.dims : '')), datasets: [{ data: top.map(r => r.qty), backgroundColor: top.map((r, i) => U.CHART_COLORS[i % U.CHART_COLORS.length]) }] },
      options: { indexAxis: 'y', maintainAspectRatio: false, layout: { padding: { right: 64 } },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` ${U.qty(c.parsed.x)} ${unit} (${Math.round(c.parsed.x / total * 100)} %)` } } },
        scales: { x: { beginAtZero: true, ticks: { color: textColor, precision: 0, maxTicksLimit: 6 } }, y: { ticks: { color: textColor, font: { size: 11 }, callback(v) { const t = this.getLabelForValue(v); return t.length > 30 ? t.slice(0, 29) + '…' : t; } } } } },
      plugins: [{ id: 'packVals', afterDatasetsDraw: ch => { const { ctx } = ch; ctx.save(); ctx.fillStyle = textColor; ctx.font = '700 11px Quicksand, sans-serif'; ctx.textBaseline = 'middle'; ch.getDatasetMeta(0).data.forEach((b, i) => ctx.fillText(U.qty(top[i].qty) + ' · ' + Math.round(top[i].qty / total * 100) + ' %', b.x + 6, b.y)); ctx.restore(); } }]
    });
  },


  /* ───────── LISTE PAR COEFF (Antho 2026-10-10) ─────────
     Sortir la liste des produits (variantes) dont le coeff PUBLIC est dans une fourchette (ex. paniers offerts : à valeur affichée égale, un fort coeff coûte moins cher à offrir).
     Même coeff/prix/coût que la fiche Prix mastication (Pricing.variantCalc, frais de port d'achat estimés compris) ; stock + DLUO la plus proche lus sur les variantes du Stock reliées à la fiche.
     Cases à cocher (comme Stock → Péremptions) : on imprime / copie seulement les lignes cochées. Mastication ET accessoires (même onglet que le sélecteur). */
  coeffList: { min: '2', max: '', stockOnly: false, sort: 'coeff', q: '', excluded: [] },
  _coeffNum(s) { const t = String(s == null ? '' : s).trim().replace(',', '.'); if (t === '') return null; const n = parseFloat(t); return isFinite(n) ? n : null; },
  _stockIndex() {   // 'idFiche|idLigneFiche' -> { qty, dluo } (somme des variantes du Stock reliées à cette ligne de fiche ; dluo = la plus proche)
    const idx = {};
    (Store.state.stockM || []).forEach(sp => (sp.variants || []).forEach(sv => {
      const cid = sv.catalogId || sp.catalogId; if (!cid || !sv.catalogVariantId) return;
      const e = idx[cid + '|' + sv.catalogVariantId] || (idx[cid + '|' + sv.catalogVariantId] = { qty: 0, dluo: '' });
      if (Stock.isVirtual(sp, sv)) { e.qty += Stock.virtualQty(sp, sv).t; return; }
      (sv.lots || []).forEach(l => { const q = U.num(l.qtyGeneral) + U.num(l.qtyEvent); if (q <= 0) return; e.qty += q; if (l.dluo && (!e.dluo || l.dluo < e.dluo)) e.dluo = l.dluo; });
    }));
    return idx;
  },
  _coeffRows(kind) {
    const cl = this.coeffList, min = this._coeffNum(cl.min), max = this._coeffNum(cl.max), all = [];
    if (kind === 'acc') {
      Accessoires.crafted().forEach(a => {
        const c = Pricing.accCalc(a); if (!(c.cost > 0)) return;
        const w = B2B.accWidths(a);
        all.push({ key: 'A|' + a.id, id: a.id, name: a.name, variant: a.mainWidth || w[0] || '', group: a.category || '', price: c.priceTTC, cost: c.cost, coeff: c.effCoeff, qty: U.num(a.stockGeneral) + U.num(a.stockEvent), dluo: '' });
      });
    } else {
      const sidx = this._stockIndex();
      Store.catActive().forEach(p => {
        const base = Pricing.baseUnitCost(p), vs =(p.variants || []).filter(v => v.enabled !== false);
        vs.forEach((v, i) => {
          const c = Pricing.variantCalc(p, v, i, base, vs.length), s = sidx[p.id + '|' + v.id] || { qty: 0, dluo: '' };
          all.push({ key: 'M|' + p.id + '|' + v.id, id: p.id, name: p.name, variant: Pricing.labelVariant(v), group: p.meatType || '', price: c.priceTTC, cost: c.cost, coeff: c.effCoeff, qty: s.qty, dluo: s.dluo });
        });
      });
    }
    const rows = all.filter(r => (min == null || r.coeff >= min - 1e-9) && (max == null || r.coeff <= max + 1e-9)
      && (!cl.stockOnly || r.qty > 0) && U.has(r.name + ' ' + r.variant + ' ' + r.group, cl.q));
    const by = cl.sort;
    rows.sort((a, b) => by === 'dluo' ? ((a.dluo || '9999') < (b.dluo || '9999') ? -1 : (a.dluo || '9999') > (b.dluo || '9999') ? 1 : b.coeff - a.coeff)
      : by === 'name' ? U.sortFr(a.name + ' ' + a.variant, b.name + ' ' + b.variant) : b.coeff - a.coeff || U.sortFr(a.name, b.name));
    return rows;
  },
  _coeffLabel() {
    const cl = this.coeffList, f = x => String(x).replace('.', ',');
    const min = this._coeffNum(cl.min), max = this._coeffNum(cl.max);
    return min != null && max != null ? `coeff de ${f(min)} à ${f(max)}` : min != null ? `coeff ${f(min)} et plus` : max != null ? `coeff jusqu'à ${f(max)}` : 'tous les coeff';
  },
  _coeffListHTML(kind) {
    const cl = this.coeffList, rows = this._coeffRows(kind), acc = kind === 'acc';
    const min = this._coeffNum(cl.min), max = this._coeffNum(cl.max), on = (a, b) => min === a && max === b;
    const sel = rows.filter(r => !cl.excluded.includes(r.key));
    const presets = [['Tous', null, null], ['≥ 2', 2, null], ['≥ 2,5', 2.5, null], ['2 à 2,5', 2, 2.5]];
    return `<div class="card sensitive" id="coeffListCard">
      <h2 class="no-print">🎯 Liste par coefficient <span class="muted" style="font-weight:400;font-size:.85rem;">· ${acc ? 'accessoires' : 'mastication'}, coeff public</span></h2>
      <div class="print-only"><h2 style="margin:0 0 4px;">${acc ? 'Accessoires' : 'Mastication'} — ${U.esc(this._coeffLabel())}</h2><p style="margin:0 0 8px;">Liste du ${new Date().toLocaleDateString('fr-FR')} · ${sel.length} ligne(s)</p></div>
      <div class="no-print">
        <p class="muted help mb0">Idée panier offert : à valeur affichée égale, un produit à fort coeff te coûte moins cher à offrir. Coche les lignes à garder, puis imprime ou copie la liste. Prix et coût = ceux de la fiche ${acc ? 'accessoire' : 'Prix mastication'} (frais de port d'achat estimés compris).</p>
        <div class="frow mt" style="gap:10px;align-items:flex-end;flex-wrap:wrap;">
          ${U.seg(presets.map(([l, a, b]) => ({ l, on: on(a, b), js: `Stats.setCoeffRange(${a === null ? 'null' : a},${b === null ? 'null' : b})` })), { wrap: true, sm: true })}
          <div class="fg" style="max-width:96px;margin:0;"><label>Coeff de</label><input id="cl_min" type="text" inputmode="decimal" value="${U.esc(cl.min)}" placeholder="min" onchange="Stats.setCoeffFilter('min',this.value)"></div>
          <div class="fg" style="max-width:96px;margin:0;"><label>à</label><input id="cl_max" type="text" inputmode="decimal" value="${U.esc(cl.max)}" placeholder="max" onchange="Stats.setCoeffFilter('max',this.value)"></div>
          <div class="fg" style="max-width:220px;margin:0;"><label>Recherche</label><input id="cl_q" value="${U.esc(cl.q)}" placeholder="nom du produit…" oninput="Stats.setCoeffFilter('q',this.value);U.refocus('cl_q')"></div>
        </div>
        <div class="frow mt" style="gap:10px;align-items:center;flex-wrap:wrap;">
          ${U.seg([{ l: 'Tout le catalogue', on: !cl.stockOnly, js: 'Stats.setCoeffFilter(\'stockOnly\',false)' }, { l: '📦 En stock seulement', on: cl.stockOnly, js: 'Stats.setCoeffFilter(\'stockOnly\',true)' }], { wrap: true, sm: true })}
          ${U.seg([['coeff', 'Tri : coeff ↓'], ['dluo', 'Tri : DLUO'], ['name', 'Tri : nom']].map(([k, l]) => ({ l, on: cl.sort === k, js: `Stats.setCoeffFilter('sort','${k}')` })), { wrap: true, sm: true })}
        </div>
        <div class="frow mt" style="gap:6px;align-items:center;flex-wrap:wrap;">
          <button class="btn-cta btn-sm" onclick="Stats.coeffPrint()">🖨 Imprimer la sélection</button>
          <button class="btn-ghost btn-sm" onclick="Stats.coeffCopy()">📋 Copier la liste</button>
          ${U.seg([{ l: '☑ Tout cocher', js: 'Stats.coeffAll(true)' }, { l: '☐ Tout décocher', js: 'Stats.coeffAll(false)' }], { sm: true })}
          <span class="muted" style="margin-left:auto;">${sel.length} / ${rows.length} ligne(s) · ${U.esc(this._coeffLabel())}</span>
        </div>
      </div>
      ${rows.length ? U.fold('coeff', rows.length, `<div class="table-wrap mt"><table>
        <thead><tr><th class="no-print"><input type="checkbox" ${sel.length === rows.length ? 'checked' : ''} onchange="Stats.coeffAll(this.checked)"></th><th class="col-name">Produit</th><th>${acc ? 'Largeur' : 'Variante'}</th><th>${acc ? 'Catégorie' : 'Viande'}</th><th class="num">Prix TTC</th><th class="num">Coût de revient</th><th class="num">Coeff</th><th class="num">En stock</th>${acc ? '' : '<th>DLUO</th>'}</tr></thead>
        <tbody>${rows.map(r => `<tr class="${cl.excluded.includes(r.key) ? 'excluded-from-print' : ''}">
          <td class="no-print"><input type="checkbox" ${cl.excluded.includes(r.key) ? '' : 'checked'} onchange="Stats.coeffToggle('${r.key}')"></td>
          <td class="col-name"><a href="${acc ? '#/accessoires/' + r.id : '#/catalogue/edit/' + r.id}" title="Ouvrir la fiche">${U.esc(r.name)}</a></td>
          <td>${U.esc(r.variant)}</td><td>${U.esc(r.group)}</td>
          <td class="num">${U.eur(r.price)}</td><td class="num sensitive">${U.eur(r.cost)}</td><td class="num sensitive"><b>${r.coeff.toFixed(2)}</b></td>
          <td class="num">${r.qty > 0 ? U.qty(r.qty) : '<span class="muted">0</span>'}</td>${acc ? '' : `<td>${r.dluo ? U.frDate(r.dluo) : '<span class="muted">—</span>'}</td>`}</tr>`).join('')}</tbody></table></div>`)
        : `<p class="muted mt">Aucune ligne dans cette fourchette${cl.stockOnly ? ' (essaie « Tout le catalogue » si tu veux aussi les produits sans stock)' : ''}.</p>`}
    </div>`;
  },
  renderCoeffList() { const box = document.getElementById('coeffList'); if (box) box.innerHTML = this._coeffListHTML(this.priceKind === 'acc' ? 'acc' : 'mast'); },
  setCoeffFilter(k, v) { this.coeffList[k] = v; this.renderCoeffList(); },
  setCoeffRange(a, b) { this.coeffList.min = a === null ? '' : String(a); this.coeffList.max = b === null ? '' : String(b); this.renderCoeffList(); },
  coeffToggle(key) { const ex = this.coeffList.excluded, i = ex.indexOf(key); if (i >= 0) ex.splice(i, 1); else ex.push(key); this.renderCoeffList(); },
  coeffAll(checked) {
    const keys = this._coeffRows(this.priceKind === 'acc' ? 'acc' : 'mast').map(r => r.key), ex = this.coeffList.excluded;
    this.coeffList.excluded = checked ? ex.filter(k => !keys.includes(k)) : [...new Set(ex.concat(keys))];
    this.renderCoeffList();
  },
  /* Impression : la page entière sauf cette carte (classe `print-focus`, retirée après l'impression). */
  coeffPrint() {
    document.body.classList.add('print-focus');
    const done = () => { document.body.classList.remove('print-focus'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
    setTimeout(done, 1500);
  },
  coeffCopy() {
    const acc = this.priceKind === 'acc', rows = this._coeffRows(acc ? 'acc' : 'mast').filter(r => !this.coeffList.excluded.includes(r.key));
    if (!rows.length) { U.toast('Aucune ligne cochée à copier.'); return; }
    const f = n => U.eur(n).replace(/[  ]/g, ' ');
    const text = (acc ? 'Accessoires' : 'Mastication') + ' — ' + this._coeffLabel() + ' (' + rows.length + ')\n' + rows.map(r =>
      '• ' + r.name + (r.variant ? ' — ' + r.variant : '') + ' : ' + f(r.price) + ' · coeff ' + r.coeff.toFixed(2).replace('.', ',') + ' · stock ' + U.qty(r.qty) + (r.dluo ? ' · DLUO ' + U.frDate(r.dluo) : '')).join('\n');
    const fallback = () => { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); U.toast('Liste copiée (' + rows.length + ' lignes).'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => U.toast('Liste copiée (' + rows.length + ' lignes).')).catch(fallback);
    else fallback();
  },

  renderPrice() { return this.priceKind === 'acc' ? this.renderPriceAcc() : this.renderPriceMast(); },

  renderPriceMast() {
    const S = Store.state.settings;
    const products = Store.catActive();
    // même init paresseuse que B2B.render() : au cas où cette page est ouverte
    // avant la page Revente pro, la remise partagée doit quand même refléter
    // la dernière valeur enregistrée (ou 20% par défaut), pas rester à 0.
    B2B._loadDiscounts();
    const statsPublic = (p) => this.variantStats(p, false);
    const statsB2B = (p) => this.variantStats(p, true);

    let sumCoeff = 0, sumMargin = 0, nPub = 0, sumCoeffB2B = 0, sumMarginB2B = 0, nB2B = 0;
    const meatCount = {}, supplierCount = {};   // { libellé: { sum, n } } : coeff public moyen des produits du groupe
    const addAvg = (o, k, v) => { const e = o[k] || (o[k] = { sum: 0, n: 0 }); if (v != null) { e.sum += v; e.n++; } };
    products.forEach(p => {
      const sp = statsPublic(p);
      if (sp) { sumCoeff += sp.avg; sumMargin += sp.marginAvg; nPub++; }
      const sb = statsB2B(p);
      if (sb) { sumCoeffB2B += sb.avg; sumMarginB2B += sb.marginAvg; nB2B++; }
      addAvg(meatCount, p.meatType || 'Non spécifié', sp ? sp.avg : null);
      addAvg(supplierCount, p.mainSupplierId ? Store.supplierName(p.mainSupplierId) : 'Non spécifié', sp ? sp.avg : null);
    });

    const bins = this._bins();
    const binCounts = (statsFn, key) => bins.map(b => {
      let n = 0;
      products.forEach(p => { const s = statsFn(p); if (s) n += s[key || 'coeffs'].filter(c => c >= b.min && c < b.max).length; });
      return n;
    });

    App.mount(`
      <div class="view-title"><h1>Statistiques</h1><span class="sub">coefficients & marges — public et B2B</span></div>
      ${this.tabBar()}${this._priceKindBar()}
      <div class="grid c4">
        <div class="kpi"><div class="v">${products.length}</div><div class="l">Total produits</div></div>
        <div class="kpi sensitive"><div class="v">${(nPub ? sumCoeff / nPub : 0).toFixed(2)}</div><div class="l">Coeff moyen</div></div>
        <div class="kpi good sensitive"><div class="v">${(nPub ? sumMargin / nPub : 0).toFixed(1)}%</div><div class="l">Marge moyenne</div></div>
        <div class="kpi info2 sensitive"><div class="v">${(nB2B ? sumCoeffB2B / nB2B : 0).toFixed(2)}</div><div class="l">Coeff moyen B2B</div></div>
        <div class="kpi info2 sensitive"><div class="v">${(nB2B ? sumMarginB2B / nB2B : 0).toFixed(1)}%</div><div class="l">Marge moyenne B2B</div></div>
        <div class="kpi"><div class="v">${Object.keys(meatCount).length}</div><div class="l">Viandes</div></div>
        <div class="kpi"><div class="v">${Object.keys(supplierCount).length}</div><div class="l">Fournisseurs</div></div>
      </div>
      <div class="grid c2 mt">
        <div class="card sensitive"><h2>🥩 Coeff moyen par type de viande</h2>${this._avgBarBox('statsChartMeat', meatCount, products.length)}</div>
        <div class="card sensitive"><h2>🏬 Coeff moyen par fournisseur</h2>${this._avgBarBox('statsChartSupplier', supplierCount, products.length)}</div>
      </div>
      <div class="grid c2 mt">
        <div class="card sensitive"><div class="chart-head"><h2>📊 Distribution des coefficients (Public)</h2></div><div style="position:relative;height:250px;">${products.length ? '<canvas id="statsChartCoeff"></canvas>' : '<p class="muted">Aucun produit.</p>'}</div></div>
        <div class="card sensitive" style="border-left:4px solid var(--caramel);">
          <div class="chart-head">
            <h2>🤝 Distribution des coefficients (B2B)</h2>
            <div class="fg" style="max-width:150px;margin:0;"><label>Remise globale ${B2B._client() === 'ent' ? 'entreprise' : 'micro'} (%)</label><input type="number" step="0.1" value="${B2B._pct1(B2B._discView(B2B.discount, Pricing.vatRate(), B2B._client()))}" onchange="Stats.setB2BDiscount(this.value)"></div>
          </div>
          <div style="position:relative;height:250px;">${products.length ? '<canvas id="statsChartCoeffB2B"></canvas>' : '<p class="muted">Aucun produit.</p>'}</div>
        </div>
      </div>
      <div id="coeffList" class="mt print-target">${this._coeffListHTML('mast')}</div>
      <div id="statsDetail"></div>`);

    if (products.length) this.drawCharts(meatCount, supplierCount, bins, binCounts(statsPublic), { ent: binCounts(statsB2B), micro: binCounts(statsB2B, 'coeffsMicro') }, statsPublic, statsB2B);
    if (this.detail) this.renderDetail();
  },

  /* Coeff effectif par variante active d'un produit. En B2B, applique la
     remise globale (B2B.discount) ou la décote propre au produit
     (p.b2bDiscount, gérée sur la page Revente pro) au prix HT avant de
     recalculer le coeff par rapport au coût réel. */
  variantStats(p, isB2B) {
    const S = Store.state.settings;
    const base = Pricing.baseUnitCost(p);
    const discPct = isB2B ? B2B.effectiveDiscount(p) : 0;
    const vat = Pricing.vatRate(p) / 100;   // même TVA que B2B.productStats
    const na = (p.variants || []).filter(v => v.enabled !== false).length;
    let idx = 0;
    const variants = (p.variants || []).filter(v => v.enabled !== false).map(v => {
      const c = Pricing.variantCalc(p, v, idx, base, na); idx++;
      let coeff = c.effCoeff, coeffMicro = c.effCoeff, profitB2B = 0;
      if (isB2B) {
        const proHT = c.priceHT * (1 - B2B.cappedDiscount(c.priceHT, c.cost, discPct).applied / 100);   // remise plafonnée comme dans Revente pro
        coeff = c.cost > 0 ? proHT / c.cost : 0;
        coeffMicro = B2B.coeffMicro(coeff, vat);   // non assujetti : × (1 + TVA) ; assujetti : = coeff entreprise (recette nette)
        profitB2B = proHT - c.cost - proHT * U.num(S.socialTaxRate) / 100;   // même formule que « Bénéfice B2B » de Revente pro
      }
      return { label: Pricing.labelVariant(v), coeff, coeffMicro, profitB2B, margin: coeff > 0 ? (1 - 1 / coeff) * 100 : 0, critical: coeff < U.num(S.b2bCoeffThreshold) };
    });
    if (!variants.length) return null;
    const coeffs = variants.map(v => v.coeff);
    return { variants, coeffs, coeffsMicro: variants.map(v => v.coeffMicro), avg: coeffs.reduce((a, b) => a + b, 0) / coeffs.length, marginAvg: variants.reduce((a, v) => a + v.margin, 0) / variants.length };
  },

  /* ───────── PRIX & MARGES — ACCESSOIRES (2026-10-10) ─────────
     Même page que la mastication : tuiles, répartitions (catégorie, largeur de sangle), distribution des coeff public / B2B avec le seuil et la remise
     globale des ACCESSOIRES (B2B.discountAcc, plafonnée comme dans Revente pro), + classements : accessoires les plus vendus, sangles et couleurs les plus utilisées. */
  accVariantStats(a, isB2B) {
    const S = Store.state.settings, thr = this._thr(true);
    if (!(Pricing.accCalc(a).cost > 0)) return null;   // fiche sans coût (pas encore chiffrée) : ignorée comme une fiche sans variante
    const w = B2B.accWidths(a), label = a.mainWidth || w[0] || 'Standard';
    let coeff, coeffMicro, profitB2B = 0;
    if (isB2B) { const it = B2B.accStats(a); coeff = it.coeffB2B; coeffMicro = it.coeffMicro; profitB2B = it.profitB2B; }
    else { coeff = coeffMicro = Pricing.accCalc(a).effCoeff; }
    const v = { label, coeff, coeffMicro, profitB2B, margin: coeff > 0 ? (1 - 1 / coeff) * 100 : 0, critical: coeff < thr };
    return { variants: [v], coeffs: [coeff], coeffsMicro: [coeffMicro], avg: coeff, marginAvg: v.margin };
  },
  setB2BDiscountAcc(v) {
    const r = B2B._discBase(v, Pricing.vatRate(), B2B._client());
    B2B.discountAcc = r.base;
    localStorage.setItem('touffu_b2bDiscountAcc', B2B.discountAcc);
    this.detail = null;
    this.render();
    B2B._clampToast(r);
  },
  /* Fabrications réellement faites (🛠 Fabriquer) : historique permanent `settings.fabHistory` + entrées plus anciennes encore dans le journal (sans doublon). */
  _fabEvents() {
    const seen = new Set(), out = [];
    (Store.state.settings.fabHistory || []).forEach(f => { seen.add(f.id); out.push(f); });
    (Store.state.journal || []).forEach(j => {
      const u = j.undo; if (j.action !== 'fabrication' || !u || u.type !== 'fabricate' || !u.data) return;
      const id = u.data.fid || j.id; if (seen.has(id)) return; seen.add(id);
      out.push({ id, ts: j.ts, accId: u.data.accId, n: u.data.n, mats: u.data.mats || [] });
    });
    return out;
  },
  /* Sangles utilisées : { source: 'fabrications' | 'ventes', refs: [{label, m, n}], colors: [{label, m, n}] } (m = mètres, n = fabrications / pièces). Mètres = unité des rouleaux.
     Source 1 (fiable, donne la COULEUR) : les fabrications enregistrées. Sans fabrication : estimation ventes × nomenclature des fiches (couleur connue seulement si la fiche cite une sangle précise). */
  _strapUsage() {
    const refs = {}, colors = {}, add = (map, key, label, m, n) => { const g = map[key] || (map[key] = { label, m: 0, n: 0 }); g.m += m; g.n += n; };
    const colorOf = m => String(m.product || m.name || '?').trim();
    const widthOf = m => String(m.variant || '').trim();
    const events = this._fabEvents();
    let used = 0;
    events.forEach(f => (f.mats || []).forEach(x => {
      const m = Store.material(x.id); if (!m || !Store.isSangleKind(m.kind)) return;
      const c = colorOf(m), lab = (c + ' ' + widthOf(m)).trim();
      add(refs, m.id, lab, U.num(x.qty), 1); add(colors, c.toLowerCase(), c, U.num(x.qty), 1); used++;
    }));
    let source = 'fabrications';
    if (!used) {   // aucune fabrication enregistrée : estimation d'après les accessoires vendus
      source = 'ventes';
      (Store.state.sales || []).filter(s => !s.cancelled).forEach(s => (s.items || []).forEach(i => {
        if (i.kind !== 'A') return; const a = Store.state.catalogA.find(x => x.id === i.pId); if (!a) return;
        (a.bom || []).forEach(l => {
          if (Accessoires.bomLineUnit(l) !== 'm') return;
          const metres = U.num(i.qty) * U.num(l.qty);
          const m = l.materialId ? Store.material(l.materialId) : null;
          if (m && Store.isSangleKind(m.kind)) { const c = colorOf(m); add(refs, m.id, (c + ' ' + widthOf(m)).trim(), metres, U.num(i.qty)); add(colors, c.toLowerCase(), c, metres, U.num(i.qty)); }
          else if (l.familyKey) { const fam = Accessoires.families().find(f => f.key === l.familyKey); add(refs, 'f:' + l.familyKey, (fam ? fam.label : l.familyKey) + ' (moyenne)', metres, U.num(i.qty)); }
        });
      }));
    }
    const top = map => Object.values(map).sort((a, b) => b.m - a.m || b.n - a.n).slice(0, 10);
    return { source, nEvents: events.length, refs: top(refs), colors: top(colors) };
  },
  /* Cadre du graphique « coeff moyen par groupe » : hauteur selon le nombre de barres (lisible même à 15 fournisseurs). */
  _avgBarBox(id, groups, n) {
    const k = Object.keys(groups).length;
    if (!n || !k) return '<p class="muted">Rien à afficher.</p>';
    return `<p class="muted help mb0" style="font-size:.8rem;">Coeff public moyen des fiches du groupe, du plus faible au plus fort. En rouge : sous ton seuil. Clique une barre pour voir les fiches.</p>
      <div style="position:relative;height:${Math.max(180, Math.min(k, 16) * 30 + 40)}px;"><canvas id="${id}"></canvas></div>`;
  },
  /* Classement à barres (sans librairie) : rows = [{label, value, sub, href}]. */
  _rankCard(title, rows, fmt, empty, note) {
    const max = Math.max(1, ...rows.map(r => r.value));
    return `<div class="card"><h2>${title}</h2>${rows.length ? rows.map((r, i) => `<div style="display:flex;align-items:center;gap:8px;margin:5px 0;">
      <span style="flex:0 0 40%;overflow-wrap:anywhere;font-size:.88rem;">${i + 1}. ${r.href ? `<a href="${r.href}" style="color:inherit;">${U.esc(r.label)}</a>` : U.esc(r.label)}${r.sub ? ` <span class="muted" style="font-size:.74rem;">${U.esc(r.sub)}</span>` : ''}</span>
      <div style="flex:1;background:var(--th-bg);border-radius:6px;height:16px;"><div style="width:${Math.max(3, r.value / max * 100)}%;height:100%;background:var(--caramel);border-radius:6px;"></div></div>
      <b class="sensitive" style="flex:0 0 auto;min-width:70px;text-align:right;font-size:.85rem;">${fmt(r)}</b></div>`).join('') : `<p class="muted">${empty}</p>`}${note ? `<p class="muted" style="font-size:.78rem;margin:8px 0 0;">${note}</p>` : ''}</div>`;
  },

  renderPriceAcc() {
    const items = Accessoires.crafted();
    B2B._loadDiscounts();
    const statsPublic = a => this.accVariantStats(a, false), statsB2B = a => this.accVariantStats(a, true);
    let sumCoeff = 0, sumMargin = 0, nPub = 0, sumCoeffB2B = 0, sumMarginB2B = 0, nB2B = 0;
    const catCount = {}, widthCount = {};   // { libellé: { sum, n } } : coeff public moyen des accessoires du groupe
    const addAvg = (o, k, v) => { const e = o[k] || (o[k] = { sum: 0, n: 0 }); if (v != null) { e.sum += v; e.n++; } };
    items.forEach(a => {
      const sp = statsPublic(a); if (sp) { sumCoeff += sp.avg; sumMargin += sp.marginAvg; nPub++; }
      const sb = statsB2B(a); if (sb) { sumCoeffB2B += sb.avg; sumMarginB2B += sb.marginAvg; nB2B++; }
      addAvg(catCount, a.category || 'Non spécifié', sp ? sp.avg : null);
      const ws = B2B.accWidths(a); (ws.length ? ws : ['Non spécifié']).forEach(w => addAvg(widthCount, w, sp ? sp.avg : null));
    });
    const bins = this._bins();
    const binCounts = (fn, key) => bins.map(b => { let n = 0; items.forEach(a => { const s = fn(a); if (s) n += s[key || 'coeffs'].filter(c => c >= b.min && c < b.max).length; }); return n; });
    const none = '<p class="muted">Aucun accessoire.</p>';
    App.mount(`
      <div class="view-title"><h1>Statistiques</h1><span class="sub">coefficients & marges — public et B2B</span></div>
      ${this.tabBar()}${this._priceKindBar()}
      <div class="grid c4">
        <div class="kpi"><div class="v">${items.length}</div><div class="l">Total accessoires</div></div>
        <div class="kpi sensitive"><div class="v">${(nPub ? sumCoeff / nPub : 0).toFixed(2)}</div><div class="l">Coeff moyen</div></div>
        <div class="kpi good sensitive"><div class="v">${(nPub ? sumMargin / nPub : 0).toFixed(1)}%</div><div class="l">Marge moyenne</div></div>
        <div class="kpi info2 sensitive"><div class="v">${(nB2B ? sumCoeffB2B / nB2B : 0).toFixed(2)}</div><div class="l">Coeff moyen B2B</div></div>
        <div class="kpi info2 sensitive"><div class="v">${(nB2B ? sumMarginB2B / nB2B : 0).toFixed(1)}%</div><div class="l">Marge moyenne B2B</div></div>
        <div class="kpi"><div class="v">${Object.keys(catCount).length}</div><div class="l">Catégories</div></div>
        <div class="kpi"><div class="v">${Object.keys(widthCount).filter(w => w !== 'Non spécifié').length}</div><div class="l">Largeurs de sangle</div></div>
      </div>
      <div class="grid c2 mt">
        <div class="card sensitive"><h2>🐕 Coeff moyen par catégorie</h2>${this._avgBarBox('statsChartMeat', catCount, items.length)}</div>
        <div class="card sensitive"><h2>📏 Coeff moyen par largeur de sangle</h2>${this._avgBarBox('statsChartSupplier', widthCount, items.length)}
          <p class="muted" style="font-size:.78rem;margin:6px 0 0;">Un accessoire proposé en plusieurs largeurs est compté dans chacune.</p></div>
      </div>
      <div class="grid c2 mt">
        <div class="card sensitive"><div class="chart-head"><h2>📊 Distribution des coefficients (Public)</h2></div><div style="position:relative;height:250px;">${items.length ? '<canvas id="statsChartCoeff"></canvas>' : none}</div></div>
        <div class="card sensitive" style="border-left:4px solid var(--caramel);">
          <div class="chart-head">
            <h2>🤝 Distribution des coefficients (B2B)</h2>
            <div class="fg" style="max-width:150px;margin:0;"><label>Remise globale accessoires ${B2B._client() === 'ent' ? 'entreprise' : 'micro'} (%)</label><input type="number" step="0.1" value="${B2B._pct1(B2B._discView(B2B.discountAcc, Pricing.vatRate(), B2B._client()))}" onchange="Stats.setB2BDiscountAcc(this.value)"></div>
          </div>
          <div style="position:relative;height:250px;">${items.length ? '<canvas id="statsChartCoeffB2B"></canvas>' : none}</div>
        </div>
      </div>
      <div id="coeffList" class="mt print-target">${this._coeffListHTML('acc')}</div>
      <div id="statsDetail"></div>`);

    if (items.length) this.drawCharts(catCount, widthCount, bins, binCounts(statsPublic), { ent: binCounts(statsB2B), micro: binCounts(statsB2B, 'coeffsMicro') }, statsPublic, statsB2B, true);
    if (this.detail) this.renderDetail();
  },

  /* Remise B2B globale partagée avec la page Revente pro (même localStorage
     touffu_b2bDiscount) : la modifier ici la modifie aussi là-bas. */
  setB2BDiscount(v) {
    const r = B2B._discBase(v, Pricing.vatRate(), B2B._client());   // saisie dans l'unité du client choisi (page Revente pro) → base stockée
    B2B.discount = r.base;
    localStorage.setItem('touffu_b2bDiscount', B2B.discount);
    this.detail = null;
    this.render();
    B2B._clampToast(r);
  },

  drawCharts(meatCount, supplierCount, bins, binsPublic, binsB2B, statsPublic, statsB2B, acc) {
    if (typeof Chart === 'undefined') return; // CDN indisponible (hors-ligne) : pas bloquant
    const dark = Theme.get() === 'dark';
    const textColor = dark ? '#eee3d3' : '#1c2b33';
    const borderColor = dark ? '#1c3844' : '#ffffff';
    const palette = U.CHART_COLORS;
    Object.values(this._charts).forEach(c => c?.destroy());
    this._charts = {};

    /* Coeff moyen par groupe (viande / fournisseur, ou catégorie / largeur) : barres horizontales triées du plus faible au plus fort,
       rouge sous le seuil, ligne pointillée du seuil. Remplace les anneaux « nombre de produits » (doublon du Tableau de bord, Antho 2026-12-12). */
    const thrG = this._thr(acc);
    const buildAvgBar = (id, groups, onPick) => {
      const canvas = document.getElementById(id); if (!canvas) return;
      const rows = Object.keys(groups).map(l => ({ l, n: groups[l].n, avg: groups[l].n ? groups[l].sum / groups[l].n : 0 })).filter(r => r.n > 0).sort((a, b) => a.avg - b.avg).slice(0, 16);
      if (!rows.length) return;
      const thrLine = { id: 'avgThr', afterDatasetsDraw: chart => {
        if (!(thrG > 0)) return; const { ctx, chartArea: a, scales: { x } } = chart, px = x.getPixelForValue(thrG); if (px < a.left || px > a.right) return;
        ctx.save(); ctx.strokeStyle = '#c0564a'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.moveTo(px, a.top); ctx.lineTo(px, a.bottom); ctx.stroke(); ctx.restore(); } };
      const valLbl = { id: 'avgVal', afterDatasetsDraw: chart => {
        const { ctx } = chart; ctx.save(); ctx.fillStyle = textColor; ctx.font = '700 11px Quicksand, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
        chart.getDatasetMeta(0).data.forEach((bar, i) => ctx.fillText(rows[i].avg.toFixed(2).replace('.', ',') + '  · ' + rows[i].n, bar.x + 6, bar.y)); ctx.restore(); } };
      this._charts[id] = new Chart(canvas, {
        type: 'bar', plugins: [thrLine, valLbl],
        data: { labels: rows.map(r => r.l), datasets: [{ data: rows.map(r => Math.round(r.avg * 100) / 100), backgroundColor: rows.map(r => thrG > 0 && r.avg < thrG ? '#c0564a' : palette[0]) }] },
        options: { indexAxis: 'y', maintainAspectRatio: false, layout: { padding: { right: 56 } },
          plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` Coeff moyen ${rows[c.dataIndex].avg.toFixed(2).replace('.', ',')} · ${rows[c.dataIndex].n} fiche${rows[c.dataIndex].n > 1 ? 's' : ''}` } } },
          scales: { x: { beginAtZero: true, ticks: { color: textColor, callback: v => Number(v).toFixed(1).replace('.', ',') } }, y: { ticks: { color: textColor, font: { size: 11 }, callback(v) { const t = this.getLabelForValue(v); return t.length > 22 ? t.slice(0, 21) + '…' : t; } } } },
          onClick: (evt, els) => { if (els.length) onPick(rows[els[0].index].l); } }
      });
    };
    if (acc) {
      buildAvgBar('statsChartMeat', meatCount, label => this.showAccDetail(a => (a.category || 'Non spécifié') === label, `Catégorie : ${label}`, statsPublic));
      buildAvgBar('statsChartSupplier', supplierCount, label => this.showAccDetail(a => { const w = B2B.accWidths(a); return (w.length ? w : ['Non spécifié']).includes(label); }, `Largeur de sangle : ${label}`, statsPublic));
    } else {
      buildAvgBar('statsChartMeat', meatCount, label => this.showDetail(p => (p.meatType || 'Non spécifié') === label, `Viande : ${label}`, statsPublic));
      buildAvgBar('statsChartSupplier', supplierCount, label => this.showDetail(p => (p.mainSupplierId ? Store.supplierName(p.mainSupplierId) : 'Non spécifié') === label, `Fournisseur : ${label}`, statsPublic));
    }

    // Seuil critique (S.b2bCoeffThreshold) : bande rouge à gauche + ligne pointillée « Seuil x,xx » (plugin maison, pas de librairie).
    // La position est interpolée dans la tranche de 0,25 qui contient le seuil (au-delà de la dernière tranche : à son bord gauche).
    const thr = this._thr(acc);
    const thrX = (chart) => {
      const sx = chart.scales.x, w = sx.getPixelForValue(1) - sx.getPixelForValue(0);
      const last = bins.length - 1, idx = Math.min(Math.floor(thr / this.BIN_STEP), last);
      const frac = idx < last ? (thr - idx * this.BIN_STEP) / this.BIN_STEP : 0;
      return sx.getPixelForValue(idx) - w / 2 + frac * w;
    };
    const thresholdPlugin = {
      id: 'coeffThreshold',
      beforeDatasetsDraw: (chart) => {
        if (!(thr > 0)) return;
        const { ctx, chartArea: a } = chart, x = thrX(chart);
        ctx.save(); const g = ctx.createLinearGradient(a.left, 0, Math.max(a.left + 1, x), 0); g.addColorStop(0, 'rgba(192,86,74,.04)'); g.addColorStop(1, 'rgba(192,86,74,.16)'); ctx.fillStyle = g; ctx.fillRect(a.left, a.top, Math.max(0, x - a.left), a.bottom - a.top); ctx.restore();
      },
      afterDatasetsDraw: (chart) => {
        if (!(thr > 0)) return;
        const { ctx, chartArea: a } = chart, x = thrX(chart), txt = 'Seuil ' + thr.toFixed(2).replace('.', ',');
        ctx.save();
        ctx.strokeStyle = '#c0564a'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(x, a.top); ctx.lineTo(x, a.bottom); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#c0564a'; ctx.font = '700 12px Quicksand, "Segoe UI", sans-serif'; ctx.textBaseline = 'top';
        const wTxt = ctx.measureText(txt).width, onLeft = x - 6 - wTxt >= a.left;   // étiquette dans la bande rouge (à gauche), sinon à droite de la ligne
        ctx.textAlign = onLeft ? 'right' : 'left'; ctx.fillText(txt, onLeft ? x - 6 : x + 6, a.top + 4);
        ctx.restore();
      }
    };
    // Nombre de variantes (ou d'accessoires) écrit AU-DESSUS de chaque barre (Antho 2026-10-11 : l'axe de gauche seul ne permettait pas de lire les effectifs) ; les tranches à 0 restent vides.
    const valuesPlugin = {
      id: 'barValues',
      afterDatasetsDraw: (chart) => {
        const { ctx } = chart, multi = chart.data.datasets.length > 1, size = multi ? 11 : 13;
        ctx.save(); ctx.fillStyle = textColor; ctx.globalAlpha = .85; ctx.font = `700 ${size}px Quicksand, "Segoe UI", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        chart.data.datasets.forEach((ds, di) => {
          const meta = chart.getDatasetMeta(di); if (meta.hidden) return;
          meta.data.forEach((bar, i) => { const v = ds.data[i]; if (v > 0) ctx.fillText(String(v), bar.x, bar.y - 4); });
        });
        ctx.restore();
      }
    };
    // Barres : chaque série garde sa couleur ; le danger est marqué par la ligne et la bande, pas par la couleur des barres.
    const buildBar = (id, datasets, statsFn, isB2B) => {
      const canvas = document.getElementById(id); if (!canvas) return;
      this._charts[id] = new Chart(canvas, {
        type: 'bar',
        data: { labels: bins.map(b => b.label), datasets },
        plugins: [thresholdPlugin, valuesPlugin],
        options: {
          maintainAspectRatio: false,
          scales: { y: { beginAtZero: true, grace: '12%', ticks: { color: textColor, precision: 0 }, title: { display: true, text: acc ? "Nombre d'accessoires" : 'Nombre de variantes', color: textColor, font: { size: 11, weight: '600' } } }, x: { ticks: { color: textColor, autoSkip: false, maxRotation: 60, font: { size: 10 } } } },
          plugins: { legend: { labels: { color: textColor, usePointStyle: true, pointStyle: 'circle', boxWidth: 15, boxHeight: 15, padding: 18, font: { family: 'Quicksand', size: 14, weight: '700' } } } },
          onClick: (evt, els) => {
            if (!els.length) return;
            const b = bins[els[0].index];
            if (isB2B) { if (acc) this.showAccCoeffDetail(els[0].datasetIndex, els[0].index); else this.showCoeffDetail(els[0].datasetIndex, els[0].index); return; }
            if (acc) this.showAccDetail(a => { const s = statsFn(a); return s && s.coeffs.some(c => c >= b.min && c < b.max); }, `Accessoires Public — coeff ${b.label}`, statsFn, b.min, b.max);
            else this.showDetail(p => { const s = statsFn(p); return s && s.coeffs.some(c => c >= b.min && c < b.max); },
              `Variantes Public — coeff ${b.label}`, statsFn, b.min, b.max);
          }
        }
      });
    };
    buildBar('statsChartCoeff', [{ label: 'Variantes (Public)', data: binsPublic, backgroundColor: palette[1] }], statsPublic, false);
    buildBar('statsChartCoeffB2B', [
      { label: 'Entreprise', data: binsB2B.ent, backgroundColor: palette[0] },
      { label: 'Micro', data: binsB2B.micro, backgroundColor: palette[4] }
    ], statsB2B, true);
  },

  /* Tranches FIXES de 0,25 ancrées sur 0 : [0–0,25) … [2,25–2,50), puis « 2,5+ ». */
  BIN_STEP: 0.25,
  _bins() {
    const st = this.BIN_STEP, f = x => x.toFixed(2).replace('.', ',').replace(/,?0+$/, '');
    const bins = [];
    for (let i = 0; i < 10; i++) bins.push({ label: `${f(i * st)} – ${f((i + 1) * st)}`, min: i * st, max: (i + 1) * st });
    bins.push({ label: `${f(2.5)}+`, min: 2.5, max: Infinity });
    return bins;
  },

  /* Clic sur une barre du graphe B2B : variantes de la tranche pour la série cliquée (0 = entreprise, 1 = micro), triées par coeff croissant.
     Un 2e clic sur la même barre referme la liste. */
  showCoeffDetail(serie, binIdx) {
    const d = this.detail;
    if (d && d.kind === 'coeff' && !d.acc && d.serie === serie && d.binIdx === binIdx) { this.closeDetail(); return; }
    const b = this._bins()[binIdx], rows = [];
    Store.catActive().forEach(p => {
      const s = this.variantStats(p, true); if (!s) return;
      s.variants.forEach(v => { const c = serie === 0 ? v.coeff : v.coeffMicro; if (c >= b.min && c < b.max) rows.push({ p, v, key: c }); });
    });
    rows.sort((x, y) => x.key - y.key || U.sortFr(x.p.name, y.p.name));
    this.detail = { kind: 'coeff', serie, binIdx, title: `Variantes B2B — ${serie === 0 ? 'prix entreprise' : 'prix micro'} — coeff ${b.label} (${rows.length})`, rows };
    this.renderDetail();
    setTimeout(() => document.getElementById('statsDetail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  },

  /* Drill-down : liste des produits (groupés par viande) correspondant au
     clic sur une part de camembert ou une barre de coeff, avec pour
     chaque variante son coeff/marge — lien direct vers la fiche produit. */
  showDetail(filterFn, title, statsFn, min, max) {
    const products = Store.catActive().filter(filterFn);
    const groups = {};
    products.forEach(p => { const m = p.meatType || 'Non spécifié'; (groups[m] = groups[m] || []).push(p); });
    this.detail = { title, meats: Object.keys(groups).sort(U.sortFr), groups, statsFn, min: min === undefined ? null : min, max: max === undefined ? null : max };
    this.renderDetail();
    setTimeout(() => document.getElementById('statsDetail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  },

  /* Mêmes détails au clic pour les ACCESSOIRES (fiches catalogA, regroupées par catégorie ; lien vers la fiche Accessoires). */
  showAccDetail(filterFn, title, statsFn, min, max) {
    const items = Accessoires.crafted().filter(filterFn), groups = {};
    items.forEach(a => { const c = a.category || 'Non spécifié'; (groups[c] = groups[c] || []).push(a); });
    this.detail = { acc: true, title, meats: Object.keys(groups).sort(U.sortFr), groups, statsFn, min: min === undefined ? null : min, max: max === undefined ? null : max };
    this.renderDetail();
    setTimeout(() => document.getElementById('statsDetail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  },
  showAccCoeffDetail(serie, binIdx) {
    const d = this.detail;
    if (d && d.kind === 'coeff' && d.acc && d.serie === serie && d.binIdx === binIdx) { this.closeDetail(); return; }
    const b = this._bins()[binIdx], rows = [];
    Accessoires.crafted().forEach(a => {
      const s = this.accVariantStats(a, true); if (!s) return;
      s.variants.forEach(v => { const c = serie === 0 ? v.coeff : v.coeffMicro; if (c >= b.min && c < b.max) rows.push({ p: a, v, key: c }); });
    });
    rows.sort((x, y) => x.key - y.key || U.sortFr(x.p.name, y.p.name));
    this.detail = { kind: 'coeff', acc: true, serie, binIdx, title: `Accessoires B2B — ${serie === 0 ? 'prix entreprise' : 'prix micro'} — coeff ${b.label} (${rows.length})`, rows };
    this.renderDetail();
    setTimeout(() => document.getElementById('statsDetail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  },

  closeDetail() { this.detail = null; this.renderDetail(); },

  renderDetail() {
    const box = document.getElementById('statsDetail'); if (!box) return;
    if (!this.detail) { box.innerHTML = ''; return; }
    const link = p => this.detail.acc ? '#/accessoires/' + p.id : '#/catalogue/edit/' + p.id;   // fiche accessoire ou fiche prix mastication
    if (this.detail.kind === 'coeff') {
      const thr = this._thr(this.detail.acc), { title, rows } = this.detail;
      box.innerHTML = `<div class="card mt">
        <div class="frow" style="justify-content:space-between;align-items:center;"><h2 style="margin:0;">${U.esc(title)}</h2><button class="btn-ghost btn-sm" onclick="Stats.closeDetail()">✕ Fermer</button></div>
        ${rows.length ? U.fold('det:' + title, rows.length, `<div class="table-wrap"><table>
          <thead><tr><th class="col-name">Produit</th><th>Variante</th><th class="num">Coeff entreprise</th><th class="num">Coeff micro</th><th class="num">Bénéfice B2B</th></tr></thead>
          <tbody>${rows.map(({ p, v }) => `<tr>
            <td class="col-name"><a href="${link(p)}" title="Ouvrir la fiche produit">${U.esc(p.name)}</a></td>
            <td>${U.esc(v.label)}</td>
            <td class="num sensitive ${v.coeff < thr ? 'neg' : ''}">${v.coeff.toFixed(2)}${v.coeff < thr ? ' ⚠️' : ''}</td>
            <td class="num sensitive ${v.coeffMicro < thr ? 'neg' : ''}">${v.coeffMicro.toFixed(2)}</td>
            <td class="num sensitive ${v.profitB2B >= 0 ? 'pos' : 'neg'}"><b>${U.eur(v.profitB2B)}</b></td></tr>`).join('')}</tbody></table></div>`) : '<p class="muted mt">Aucune variante dans cette tranche.</p>'}
      </div>`;
      return;
    }
    const { title, meats, groups, statsFn, min, max } = this.detail;
    box.innerHTML = `<div class="card mt">
      <div class="frow" style="justify-content:space-between;align-items:center;"><h2 style="margin:0;">${U.esc(title)}</h2><button class="btn-ghost btn-sm" onclick="Stats.closeDetail()">✕ Fermer</button></div>
      ${U.fold('det:' + title, meats.reduce((a, m) => a + groups[m].length, 0), `${meats.map(m => {
        const items = groups[m];
        const cards = items.map(p => {
          const s = statsFn(p);
          if (!s) return '';
          const shown = (min == null) ? s.variants : s.variants.filter(v => v.coeff >= min && v.coeff < max);
          if (!shown.length) return '';
          const anyCritical = shown.some(v => v.critical);
          return `<a href="${link(p)}" class="card" style="text-decoration:none;color:inherit;display:block;${anyCritical ? 'border-left:4px solid #c0564a;' : ''}" title="Ouvrir la fiche produit (clic molette : nouvel onglet)">
            <b>${U.esc(p.name)}</b> ${anyCritical ? '<span class="badge bad">critique</span>' : ''}
            <div class="mt">${shown.map(v => `<div class="frow" style="justify-content:space-between;font-size:.8rem;padding:2px 0;">
              <span class="muted">${U.esc(v.label)}</span><span class="sensitive" style="font-weight:600;${v.critical ? 'color:#c0564a;' : 'color:#4a7c59;'}">coeff ${v.coeff.toFixed(2)} · ${v.margin.toFixed(1)}%</span></div>`).join('')}</div>
          </a>`;
        }).join('');
        if (!cards) return '';
        return `<h3 style="margin:16px 0 8px;">${this.detail.acc ? '🐕' : '🥩'} ${U.esc(m.toUpperCase())}</h3><div class="grid c3">${cards}</div>`;
      }).join('') || '<p class="muted mt">Aucun produit dans cette sélection.</p>'}`, { limit: 6, h: 380, unit: 'produits' })}
    </div>`;
  },

  /* ═══════════ ONGLET VENTES — performance commerciale ═══════════
     Exploite l'historique des ventes (Store.state.sales) : best-sellers,
     répartition par canal (en ligne / directe / événement), saisonnalité
     (par mois), synthèse (panier moyen…), CA par catégorie/viande, et
     produits dormants (catalogue jamais vendu sur la période). Toutes les
     données existent déjà dans les ventes enregistrées — rien à ressaisir. */
  _monthLabels: ['Janv', 'Févr', 'Mars', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sept', 'Oct', 'Nov', 'Déc'],

  /* ═══ Sources de revenus (2026-12-20, Antho : « x % vient des événements, x % du direct, x % du site internet », pour voir de combien
     il dépend des événements et où travailler). CA = total TTC des ventes (comme le Tableau de bord), nature de la vente = Ventes._saleKind.
     Rend { from, to, total, n, k: { event|direct|online: { ca, n, pct, avg } }, months: [{ key, event, direct, online }], prev: même chose
     sur la période d'avant (null pour « depuis le début ») }. ═══ */
  SOURCES: [['event', 'Événements', 'tent'], ['direct', 'Vente directe', 'store'], ['online', 'Site internet', 'globe']],
  _prevRange(period) {
    const per = period === 'lastyear' ? 'y:' + (new Date().getFullYear() - 1) : (period || 'all'), d = new Date(), Y = d.getFullYear(), M = d.getMonth();
    const sameDay = (y, m) => { const last = new Date(y, m + 1, 0).getDate(); return new Date(y, m, Math.min(d.getDate(), last), 23, 59, 59, 999).getTime(); };
    if (per === 'year') return { from: new Date(Y - 1, 0, 1).getTime(), to: sameDay(Y - 1, M), label: 'même période en ' + (Y - 1) };
    let m = /^m(\d{1,2})$/.exec(per === '12m' ? 'm12' : per);
    if (m) { const n = +m[1]; return { from: new Date(Y, M - (2 * n - 1), 1).getTime(), to: sameDay(Y, M - n), label: n + ' mois précédents' }; }
    m = /^y:(\d{4})$/.exec(per);
    if (m) return { from: new Date(+m[1] - 1, 0, 1).getTime(), to: new Date(+m[1], 0, 1).getTime() - 1, label: 'année ' + (+m[1] - 1) };
    return null;
  },
  /* Commandes du site lues sur WooCommerce (2026-12-20, Antho : « tu mets 0 sur 2025 alors que tu as accès à WooCommerce ») : une commande payée
     qui n'est pas déjà une vente de l'appli compte en « Site internet ». Déjà une vente = reliée (wooId / n° de commande), ou une vente non reliée
     du même montant (à 1 centime) saisie entre la veille et 30 jours après la commande ; si cette vente était rangée en « Vente directe »,
     elle passe en « Site internet » (c'est la commande du site saisie à la main). Rend { kinds: Map(vente → nature), extra: [{ ts, total }] }. */
  _wooSales(from, to) {
    const kinds = new Map(), extra = [];
    const orders = (this._originState().orders || []).filter(o => this.ORIGIN_PAID.includes(o.status));
    if (!orders.length) return { kinds, extra };
    const sales = (Store.state.sales || []).filter(s => !s.cancelled);
    const linked = new Set(); sales.forEach(s => { if (s.wooId) linked.add('i' + s.wooId); if (s.wooOrder) linked.add('n' + s.wooOrder); });
    const pool = sales.filter(s => !s.wooId && !s.wooOrder && ['online', 'direct'].includes(Ventes._saleKind(s))).sort((a, b) => a.ts - b.ts);
    const used = new Set();
    orders.forEach(o => {
      const ts = Date.parse(o.date);
      if (!(ts >= from - 31 * 86400000 && ts <= to)) return;   // une commande de fin de mois précédent peut avoir été saisie dans la période
      if (linked.has('i' + o.id) || linked.has('n' + o.number)) return;
      const t = U.num(o.total), s = pool.find(x => !used.has(x) && Math.abs(U.num(x.total) - t) < 0.011 && x.ts >= ts - 86400000 && x.ts <= ts + 30 * 86400000);
      if (s) { used.add(s); if (Ventes._saleKind(s) === 'direct') kinds.set(s, 'online'); return; }
      if (ts >= from) extra.push({ ts, total: t });
    });
    return { kinds, extra };
  },
  _sourceSplit(from, to) {
    const k = {}; this.SOURCES.forEach(([id]) => { k[id] = { ca: 0, n: 0, pct: 0, avg: 0 }; });
    const mm = {}; let total = 0, n = 0;
    const W = this._wooSales(from, to);
    const add = (ts, kind, v) => {
      const x = k[kind] || k.direct;
      x.ca += v; x.n++; total += v; n++;
      const key = U.monthKey(ts), m = mm[key] || (mm[key] = { key, event: 0, direct: 0, online: 0 });
      m[k[kind] ? kind : 'direct'] += v;
    };
    (Store.state.sales || []).forEach(s => {
      if (s.cancelled || !(s.ts >= from && s.ts <= to)) return;
      add(s.ts, W.kinds.get(s) || Ventes._saleKind(s), U.num(s.total));
    });
    W.extra.forEach(o => { add(o.ts, 'online', o.total); k.online.woo = (k.online.woo || 0) + 1; });
    Object.values(k).forEach(x => { x.pct = total ? Math.round(x.ca / total * 1000) / 10 : 0; x.avg = x.n ? Math.round(x.ca / x.n * 100) / 100 : 0; });
    return { total: Math.round(total * 100) / 100, n, k, months: Object.values(mm).sort((a, b) => a.key < b.key ? -1 : 1) };
  },
  _sourceAgg(period) {
    const R = this._range(period), P = this._prevRange(period);
    const cur = this._sourceSplit(R.from, R.to);
    const prev = P ? Object.assign(this._sourceSplit(P.from, P.to), { label: P.label }) : null;
    return Object.assign(cur, { from: R.from, to: R.to, prev: prev && prev.n ? prev : null });
  },
  _sourceHTML(src) {
    if (!src.n) return '';
    const C = U.CHART_COLORS, col = { event: C[0], direct: C[2], online: C[1] }, pct = v => String(v).replace('.', ',') + ' %';
    const ev = src.k.event.pct, weak = ['online', 'direct'].sort((a, b) => src.k[a].pct - src.k[b].pct)[0];
    const weakName = { online: 'le site internet', direct: 'la vente directe' }[weak];
    const dep = ev >= 60 ? `Tes revenus dépendent <b>à ${pct(ev)} des événements</b> : une saison de marchés plus calme se ressent tout de suite sur ton chiffre d'affaires.`
      : ev >= 40 ? `Les événements font <b>${pct(ev)}</b> de ton chiffre d'affaires : ils restent ta première source, mais pas la seule.`
      : `Les événements ne font plus que <b>${pct(ev)}</b> de ton chiffre d'affaires : tes revenus sont bien répartis.`;
    const tip = `<b>${weakName[0].toUpperCase() + weakName.slice(1)}</b> ne pèse que ${pct(src.k[weak].pct)} : c'est la source qui a le plus de marge de progression.`;
    const tile = ([id, label, ico]) => {
      const x = src.k[id], p = src.prev && src.prev.k[id];
      let d = '';
      if (p) {
        const diff = Math.round((x.pct - p.pct) * 10) / 10;
        d = Math.abs(diff) < 0.5 ? `<span class="delta src-flat">= stable</span>` : `<span class="delta ${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '↗ +' : '↘ −'}${String(Math.abs(diff)).replace('.', ',')} pts</span>`;
      }
      return `<div class="src-tile" style="--sc:${col[id]}">
        <div class="src-top"><span class="src-ico">${U.icon(ico)}</span><span class="src-name">${label}</span></div>
        <div class="src-pct num">${pct(x.pct)}</div>
        <div class="src-bar" aria-hidden="true"><i style="width:${Math.min(100, x.pct)}%"></i></div>
        <div class="src-meta"><span class="sensitive num">${U.eur(x.ca)}</span> · ${x.n} vente${x.n > 1 ? 's' : ''} · panier moyen <span class="sensitive num">${U.eur(x.avg)}</span></div>
        ${x.woo ? `<div class="src-meta">dont ${x.woo} commande${x.woo > 1 ? 's' : ''} lue${x.woo > 1 ? 's' : ''} sur WooCommerce (pas saisie${x.woo > 1 ? 's' : ''} dans l'appli)</div>` : ''}
        ${d ? `<div class="src-foot">${d}<span class="muted">vs ${src.prev.label}</span></div>` : ''}
      </div>`;
    };
    return `<div class="card mt src-card">
      <div class="chart-head" style="min-height:0;"><div><h2>${U.icon('target')} D'où vient ton chiffre d'affaires</h2>
        <p class="muted help mb0">Part de chaque source dans tes ventes de la période. « Vente directe » = commandes de clients en dehors des marchés et du site (retrait, livraison, virement). « Site internet » compte aussi les commandes payées sur WooCommerce qui ne sont pas des ventes de l'appli (années passées surtout).</p></div></div>
      <div class="src-grid">
        <div class="src-donut"><canvas id="salesSourceChart"></canvas></div>
        <div class="src-tiles">${this.SOURCES.map(tile).join('')}</div>
      </div>
      <div class="src-advice">${U.icon('lightbulb')}<div><p>${dep}</p><p>${tip}</p></div></div>
      ${src.months.length > 1 ? `<h3 class="src-sub">Part de chaque source, mois par mois</h3><p class="muted help">Pour voir si le site internet et la vente directe prennent de la place au fil des mois.</p>
        <div style="position:relative;height:260px;"><canvas id="salesSourceMonthChart"></canvas></div>` : ''}
    </div>`;
  },
  _drawSources(src, textColor) {
    if (!src || !src.n) return;
    const C = U.CHART_COLORS, col = { event: C[0], direct: C[2], online: C[1] }, S = this.SOURCES;
    const dc = document.getElementById('salesSourceChart');
    if (dc) this._charts.source = new Chart(dc, {
      type: 'doughnut', plugins: [U.donutCenter(textColor, U.eur, 'CA')],
      data: { labels: S.map(s => s[1]), datasets: [{ data: U.donutShown(S.map(s => src.k[s[0]].ca)), real: S.map(s => src.k[s[0]].ca), backgroundColor: S.map(s => col[s[0]]) }] },
      options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` ${c.label} : ${U.eur(c.dataset.real[c.dataIndex])} (${String(src.k[S[c.dataIndex][0]].pct).replace('.', ',')} %)` } } } }
    });
    const mc = document.getElementById('salesSourceMonthChart');
    if (mc) {
      const ms = src.months, tot = m => m.event + m.direct + m.online;
      this._charts.sourceMonth = new Chart(mc, {
        type: 'bar',
        data: { labels: ms.map(m => this._monthKeyLabel(m.key)), datasets: S.map(([id, l]) => ({ label: l, data: ms.map(m => tot(m) ? Math.round(m[id] / tot(m) * 1000) / 10 : 0), real: ms.map(m => m[id]), backgroundColor: col[id], stack: 's' })) },
        options: { maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom', labels: { color: textColor, boxWidth: 9, boxHeight: 9, padding: 12, font: { size: 11 } } },
            tooltip: { callbacks: { label: c => c.parsed.y ? ` ${c.dataset.label} : ${String(c.parsed.y).replace('.', ',')} % (${U.eur(c.dataset.real[c.dataIndex])})` : null, footer: items => 'Total du mois : ' + U.eur(tot(ms[items[0].dataIndex])) } } },
          scales: { x: { stacked: true, ticks: { color: textColor, maxRotation: 60, font: { size: 10 } } }, y: { stacked: true, min: 0, max: 100, ticks: { color: textColor, callback: v => v + ' %', stepSize: 25 } } } }
      });
    }
  },
  /* ═══ Origine des commandes du site (2026-12-20, Antho : « les origines liées aux réseaux sociaux, une source Instagram, ou de l'organique grâce à
     Google ») : la colonne « Origine » de WooCommerce (Attribution des commandes), lue par le relais (action « origines »), rangée en canaux.
     WooCommerce note : type (utm | organic | referral | typein | admin | mobile_app | unknown) + source (google, ig, bing.com…) + medium.
     Compte les commandes payées (en cours, en attente, terminées) ; CA = total payé de la commande (port compris). ═══ */
  ORIGIN_GROUPS: [['social', 'Réseaux sociaux', 'users'], ['search', 'Moteurs de recherche', 'search'], ['direct', 'Accès direct', 'compass'], ['site', 'Autres sites', 'globe'],
    ['mail', 'E-mail', 'mail'], ['ads', 'Publicité', 'target'], ['admin', 'Saisie à la main', 'pencil'], ['unknown', 'Inconnue', 'circle-question-mark']],
  ORIGIN_PAID: ['processing', 'on-hold', 'completed'],
  _ORIGIN_SOCIAL: [[/(^|\.)(ig|insta|instagram)(\.com)?$|instagram/, 'Instagram'], [/(^|\.)(fb|facebook|meta)(\.com)?$|facebook|^fb\b/, 'Facebook'], [/tiktok/, 'TikTok'],
    [/pinterest|(^|\.)pin(\.it)?$/, 'Pinterest'], [/youtube|^yt$|youtu\.be/, 'YouTube'], [/snapchat|^snap$/, 'Snapchat'], [/linkedin|lnkd\.in/, 'LinkedIn'],
    [/threads/, 'Threads'], [/^(x|twitter)(\.com)?$|^t\.co$|twitter/, 'X (Twitter)'], [/whatsapp|^wa\.me$/, 'WhatsApp'], [/messenger/, 'Messenger']],
  _ORIGIN_SEARCH: [[/google/, 'Google'], [/bing/, 'Bing'], [/ecosia/, 'Ecosia'], [/qwant/, 'Qwant'], [/duckduckgo/, 'DuckDuckGo'], [/yahoo/, 'Yahoo'], [/lilo/, 'Lilo'], [/brave/, 'Brave'], [/chatgpt|openai/, 'ChatGPT'], [/perplexity/, 'Perplexity']],
  /* Une origine WooCommerce → { g: canal, name: nom affiché }. Ex. « Source : ig » → Réseaux sociaux / Instagram ; « Organique : Google » → Moteurs / Google ;
     « Référent : Bing.com » → Moteurs / Bing ; « Direct » → Accès direct. */
  _originOf(o) {
    o = o || {};
    const type = String(o.type || '').toLowerCase(), med = String(o.medium || '').toLowerCase();
    let src = String(o.source || '').toLowerCase().trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^(www|m|l|lm|mobile)\./, '');
    if (!src && o.referrer) src = String(o.referrer).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^(www|m|l|lm|mobile)\./, '');
    const find = list => (list.find(([re]) => re.test(src)) || [])[1];
    if (type === 'admin') return { g: 'admin', name: 'Saisie à la main' };
    if (type === 'typein') return { g: 'direct', name: 'Direct' };
    if (!type && !src || type === 'unknown' && !src) return { g: 'unknown', name: 'Inconnue' };
    if (type === 'mobile_app') return { g: 'direct', name: 'Application mobile' };
    const social = src && find(this._ORIGIN_SOCIAL), search = src && find(this._ORIGIN_SEARCH);
    const nice = src ? (src[0].toUpperCase() + src.slice(1)) : 'Inconnue';
    if (/cpc|ppc|paid|ads?$|sponsor|display|retarget/.test(med)) return { g: 'ads', name: 'Pub ' + (social || search || nice) };
    if (/e-?mail|newsletter|mailpoet|sendinblue|brevo|mailchimp/.test(med + ' ' + src)) return { g: 'mail', name: 'E-mail' + (src && !/mail/.test(src) ? ' (' + nice + ')' : '') };
    if (social || /social/.test(med)) return { g: 'social', name: social || nice };
    if (search) return { g: 'search', name: search };
    if (type === 'organic') return { g: 'search', name: nice };
    if (type === 'referral' || type === 'utm') return { g: 'site', name: nice };
    return { g: 'unknown', name: 'Inconnue' };
  },
  /* Commandes [{ id, status, date, total, origin }] → répartition sur [from, to] :
     { n, ca, k: { canal: { n, ca, pct, avg } }, detail: [{ name, g, n, ca, pct }] (plus de commandes d'abord), months: [{ key, canal: n… }], none: commandes sans origine } */
  _originSplit(orders, from, to) {
    const k = {}; this.ORIGIN_GROUPS.forEach(([id]) => { k[id] = { n: 0, ca: 0, pct: 0, avg: 0 }; });
    const det = {}, mm = {}; let n = 0, ca = 0;
    (orders || []).forEach(o => {
      const ts = Date.parse(o.date);
      if (!(ts >= from && ts <= to) || !this.ORIGIN_PAID.includes(o.status)) return;
      const c = this._originOf(o.origin), v = U.num(o.total), x = k[c.g];
      x.n++; x.ca += v; n++; ca += v;
      const d = det[c.g + '|' + c.name] || (det[c.g + '|' + c.name] = { name: c.name, g: c.g, n: 0, ca: 0, pct: 0 });
      d.n++; d.ca += v;
      const key = U.monthKey(ts), m = mm[key] || (mm[key] = Object.assign({ key }, ...this.ORIGIN_GROUPS.map(([id]) => ({ [id]: 0 }))));
      m[c.g]++;
    });
    const r2 = v => Math.round(v * 100) / 100, p = v => n ? Math.round(v / n * 1000) / 10 : 0;
    Object.values(k).forEach(x => { x.ca = r2(x.ca); x.pct = p(x.n); x.avg = x.n ? r2(x.ca / x.n) : 0; });
    const detail = Object.values(det).map(d => Object.assign(d, { ca: r2(d.ca), pct: p(d.n) })).sort((a, b) => b.n - a.n || b.ca - a.ca);
    return { n, ca: r2(ca), k, detail, months: Object.values(mm).sort((a, b) => a.key < b.key ? -1 : 1) };
  },
  _originAgg(orders, period) {
    const R = this._range(period), P = this._prevRange(period);
    const cur = this._originSplit(orders, R.from, R.to);
    const prev = P ? Object.assign(this._originSplit(orders, P.from, P.to), { label: P.label }) : null;
    return Object.assign(cur, { prev: prev && prev.n ? prev : null });
  },

  /* Chargement : toutes les commandes du site une première fois, puis seulement les 60 derniers jours (statuts qui changent) ; gardé sur l'appareil. */
  ORIGIN_CACHE: 'touffu_wooOrigins',
  _orig: null,   // { at, orders, err, busy }
  _originCan() { return typeof WooCmd !== 'undefined' && WooCmd._can(); },
  _originState() {
    if (!this._orig) { let c = null; try { c = JSON.parse(localStorage.getItem(this.ORIGIN_CACHE) || 'null'); } catch (e) {} this._orig = Object.assign({ at: 0, orders: [], err: '', busy: false }, c && Array.isArray(c.orders) ? { at: c.at || 0, orders: c.orders } : {}); }
    return this._orig;
  },
  async loadOrigins(force) {
    const st = this._originState();
    if (st.busy || !this._originCan()) return;
    if (!force && st.at && Date.now() - st.at < 3600000) return;
    st.busy = true; st.err = ''; this._originPaint();
    try {
      const byId = new Map(st.orders.map(o => [o.id, o]));
      const last = st.orders.reduce((m, o) => o.date > m ? o.date : m, '');
      let depuis = last ? new Date(Date.parse(last) - 60 * 86400000).toISOString().slice(0, 19) : '';
      for (let tour = 0; tour < 15; tour++) {
        const r = await WooCmd._invoke({ action: 'origines', depuis });
        if (!r || !r.ok) { st.err = r && r.error === 'requête non reconnue' ? 'le relais du site n\'est pas encore à jour (fonction woo-commandes à redéployer)' : (r && r.error) || 'erreur inconnue'; break; }
        (r.orders || []).forEach(o => byId.set(o.id, o));
        if (r.complet || !(r.orders || []).length) { st.at = Date.now(); break; }
        depuis = r.orders[r.orders.length - 1].date.slice(0, 19);
      }
      st.orders = [...byId.values()].sort((a, b) => a.date < b.date ? -1 : 1);
      if (st.at) try { localStorage.setItem(this.ORIGIN_CACHE, JSON.stringify({ at: st.at, orders: st.orders })); } catch (e) {}
    } catch (e) { st.err = String(e && e.message || e); }
    finally {
      st.busy = false;
      // les commandes du site comptent aussi dans « D'où vient ton chiffre d'affaires » : toute la page est redessinée
      if (st.at && typeof App !== 'undefined' && App.current === 'stats' && this.tab === 'ca' && document.getElementById('origCard')) this.render(); else this._originPaint();
    }
  },
  _originCardHTML() {
    if (!this._originCan()) return '';
    return `<div class="card mt src-card sensitive" id="origCard"></div>`;
  },
  /* Remplit la carte (au rendu de la page, puis quand les commandes arrivent du site) */
  _originPaint() {
    const box = document.getElementById('origCard'); if (!box) return;
    ['origin', 'originDetail', 'originMonth'].forEach(k => { if (this._charts[k]) { this._charts[k].destroy(); delete this._charts[k]; } });
    const st = this._originState(), agg = this._originAgg(st.orders, this.salesPeriod);
    const head = `<div class="chart-head" style="min-height:0;"><div><h2>${U.icon('compass')} D'où viennent les clients du site</h2>
        <p class="muted help mb0">L'origine que WooCommerce note sur chaque commande payée (colonne « Origine ») : réseau social, Google, adresse tapée… Les commandes annulées ou remboursées ne comptent pas.</p></div>
        <button type="button" class="btn-ghost btn-sm" onclick="Stats.loadOrigins(true)" ${st.busy ? 'disabled' : ''}>${U.icon('refresh-cw')} ${st.busy ? 'Lecture du site…' : 'Actualiser'}</button></div>`;
    const err = st.err ? `<p class="muted help" style="margin-top:10px;">${U.icon('triangle-alert')} Lecture du site impossible : ${U.esc(st.err)}.</p>` : '';
    if (!agg.n) {
      box.innerHTML = head + err + `<p class="muted" style="margin-top:12px;">${st.busy && !st.orders.length ? 'Lecture des commandes du site…' : 'Aucune commande payée sur le site pendant cette période.'}</p>`;
      return;
    }
    const G = this.ORIGIN_GROUPS, col = this._originColors(), pct = v => String(v).replace('.', ',') + ' %';
    const shown = G.filter(([id]) => agg.k[id].n);
    const tile = ([id, label, ico]) => {
      const x = agg.k[id], p = agg.prev && agg.prev.k[id];
      let d = '';
      if (p) {
        const diff = Math.round((x.pct - p.pct) * 10) / 10;
        d = Math.abs(diff) < 0.5 ? `<span class="delta src-flat">= stable</span>` : `<span class="delta ${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '↗ +' : '↘ −'}${String(Math.abs(diff)).replace('.', ',')} pts</span>`;
      }
      const subs = agg.detail.filter(dd => dd.g === id).slice(0, 3).map(dd => `${U.esc(dd.name)} ${dd.n}`).join(' · ');
      return `<div class="src-tile" style="--sc:${col[id]}">
        <div class="src-top"><span class="src-ico">${U.icon(ico)}</span><span class="src-name">${label}</span></div>
        <div class="src-pct num">${pct(x.pct)}</div>
        <div class="src-bar" aria-hidden="true"><i style="width:${Math.min(100, x.pct)}%"></i></div>
        <div class="src-meta">${x.n} commande${x.n > 1 ? 's' : ''} · <span class="num">${U.eur(x.ca)}</span> · panier moyen <span class="num">${U.eur(x.avg)}</span></div>
        ${subs && id !== 'direct' && id !== 'unknown' && id !== 'admin' ? `<div class="src-meta">${subs}</div>` : ''}
        ${d ? `<div class="src-foot">${d}<span class="muted">vs ${agg.prev.label}</span></div>` : ''}
      </div>`;
    };
    const so = agg.k.social, se = agg.k.search, top = agg.detail[0];
    const advice = [
      `<b>${U.esc(top.name)}</b> est ta première origine : ${top.n} commande${top.n > 1 ? 's' : ''} sur ${agg.n} (${pct(top.pct)}).`,
      se.n ? `Les moteurs de recherche t'amènent <b>${pct(se.pct)}</b> des commandes sans rien payer : soigner les fiches produits (titres, descriptions) fait grandir cette part.` : '',
      so.n ? `Les réseaux sociaux font <b>${pct(so.pct)}</b> des commandes. Pour savoir quelle publication vend, mets un lien avec « ?utm_source=instagram&amp;utm_campaign=nom-du-post » dans ta bio ou tes stories.`
        : `Aucune commande n'est reconnue comme venant d'un réseau social : un lien avec « ?utm_source=instagram » dans ta bio permet de les voir ici (sinon elles tombent souvent en « Accès direct »).`,
    ].filter(Boolean).map(t => `<p>${t}</p>`).join('');
    const nDet = Math.min(10, agg.detail.length);
    box.innerHTML = head + err + `
      <div class="src-grid">
        <div class="src-donut"><canvas id="originChart"></canvas></div>
        <div class="src-tiles orig-tiles">${shown.map(tile).join('')}</div>
      </div>
      <div class="src-advice">${U.icon('lightbulb')}<div>${advice}</div></div>
      <h3 class="src-sub">Le détail, source par source</h3><p class="muted help">Nombre de commandes payées par origine précise (les ${nDet} premières).</p>
      <div style="position:relative;height:${Math.max(140, nDet * 34 + 30)}px;"><canvas id="originDetailChart"></canvas></div>
      ${agg.months.length > 1 ? `<h3 class="src-sub">Commandes du site par origine, mois par mois</h3><p class="muted help">Pour voir l'effet d'une campagne ou d'une période calme sur les réseaux.</p>
        <div style="position:relative;height:260px;"><canvas id="originMonthChart"></canvas></div>` : ''}`;
    if (typeof Chart === 'undefined') return;
    const textColor = Theme.get() === 'dark' ? '#eee3d3' : '#1c2b33';
    const dc = document.getElementById('originChart');
    if (dc) this._charts.origin = new Chart(dc, {
      type: 'doughnut', plugins: [U.donutCenter(textColor, v => String(Math.round(v)), 'commandes')],
      data: { labels: shown.map(s => s[1]), datasets: [{ data: U.donutShown(shown.map(s => agg.k[s[0]].n)), real: shown.map(s => agg.k[s[0]].n), backgroundColor: shown.map(s => col[s[0]]) }] },
      options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` ${c.label} : ${c.dataset.real[c.dataIndex]} commande(s) (${pct(agg.k[shown[c.dataIndex][0]].pct)})` } } } }
    });
    const rc = document.getElementById('originDetailChart'), det = agg.detail.slice(0, nDet), gName = Object.fromEntries(G.map(g => [g[0], g[1]]));
    if (rc) this._charts.originDetail = new Chart(rc, {
      type: 'bar',
      data: { labels: det.map(d => d.name), datasets: [{ label: 'Commandes', data: det.map(d => d.n), backgroundColor: det.map(d => col[d.g]), borderRadius: 6, maxBarThickness: 22 }] },
      options: { indexAxis: 'y', maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => { const d = det[c.dataIndex]; return ` ${d.n} commande(s) · ${U.eur(d.ca)} · ${pct(d.pct)}`; }, afterLabel: c => ' ' + gName[det[c.dataIndex].g] } } },
        scales: { x: { beginAtZero: true, ticks: { color: textColor, precision: 0 } }, y: { ticks: { color: textColor } } } }
    });
    const mc = document.getElementById('originMonthChart');
    if (mc) {
      const ms = agg.months;
      this._charts.originMonth = new Chart(mc, {
        type: 'bar',
        data: { labels: ms.map(m => this._monthKeyLabel(m.key)), datasets: shown.map(([id, l]) => ({ label: l, data: ms.map(m => m[id]), backgroundColor: col[id], stack: 's' })) },
        options: { maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom', labels: { color: textColor, boxWidth: 9, boxHeight: 9, padding: 12, font: { size: 11 } } },
            tooltip: { callbacks: { label: c => c.parsed.y ? ` ${c.dataset.label} : ${c.parsed.y}` : null, footer: items => { const m = ms[items[0].dataIndex]; return 'Total du mois : ' + shown.reduce((a, [id]) => a + m[id], 0) + ' commande(s)'; } } } },
          scales: { x: { stacked: true, ticks: { color: textColor, maxRotation: 60, font: { size: 10 } } }, y: { stacked: true, beginAtZero: true, ticks: { color: textColor, precision: 0 } } } }
      });
    }
  },
  _originColors() {
    const C = U.CHART_COLORS, gris = String(getComputedStyle(document.documentElement).getPropertyValue?.('--gris') || '').trim();
    return { social: C[6], search: C[1], direct: C[2], site: C[4], mail: C[5], ads: C[0], admin: C[9], unknown: gris || C[10] };
  },
  _saleChannelLabel(s) {
    return ({ event: 'Événement', online: 'En ligne', direct: 'Directe' })[Ventes._saleKind(s)];
  },
  _prodMeat(pId) {
    if (!pId) return 'Non spécifié';
    const p = Store.state.catalogM.find(x => x.id === pId) || Store.state.stockM.find(x => x.id === pId);
    return p ? (p.meatType || 'Non spécifié') : 'Non spécifié';
  },
  /* Type + largeur d'un accessoire vendu (via son template catalogA), pour les stats accessoires. */
  _accInfo(pId) {
    const a = Store.state.catalogA.find(x => x.id === pId);
    if (!a) return { type: 'Accessoire', width: 'Non spécifié' };
    const width = a.mainWidth || (a.strapWidths && a.strapWidths[0]) || 'Non spécifié';
    return { type: a.category || 'Accessoire', width };
  },

  _salesAgg() {
    const R = this._range(this.salesPeriod);
    const inPeriod = (ts) => ts >= R.from && ts <= R.to;
    const metric = this._metric();
    const kind = this.tab === 'sales' ? (this.salesKind || 'all') : 'all';   // filtre Mastication / Accessoires (onglet Ventes seulement)
    const keep = i => kind === 'all' || (kind === 'acc') === (i.kind === 'A');
    // Taux & frais — mêmes formules que le Tableau de bord (CA par mois), pour une compta cohérente.
    const S = Store.state.settings;
    const socStd = U.num(S.socialTaxRate) / 100;
    const socHM = Pricing.socialRateHandmade() / 100;
    const cardRate = U.num(S.cardFeeRate) / 100, stripeRate = U.num(S.stripeFeeRate) / 100;
    const cardBase = (s) => (s.payment === 'sumup' || s.payment === 'stripe') ? U.num(s.total) + U.num(s.shippingFeeCollected) : 0;
    const procFee = (s) => s.payment === 'sumup' ? cardBase(s) * cardRate : s.payment === 'stripe' ? cardBase(s) * stripeRate : 0;
    const allSales = Store.state.sales.filter(s => !s.cancelled);
    const sales = allSales.filter(s => inPeriod(s.ts));
    const prodMap = {};
    const byChannelCA = {}, byCatCA = {}, byMeatCA = {}, byMeatQty = {};
    const accType = {}, accWidth = {}; // stats accessoires : par type (Laisse/Collier…) et par largeur, {qty, ca}
    const byMonthQty = new Array(12).fill(0), byMonthCA = new Array(12).fill(0);
    const monthMap = {}; // 'YYYY-MM' -> agrégat chronologique (évolution dans le temps)
    let articles = 0, ca = 0, caKept = 0;   // caKept = CA des articles de la catégorie filtrée (panier moyen de l'onglet Ventes)
    const soldPids = new Set();
    sales.forEach(s => {
      ca += U.num(s.total);
      const ch = this._saleChannelLabel(s);
      const mo = new Date(s.ts).getMonth();
      const mk = U.monthKey(s.ts);
      const my = monthMap[mk] || (monthMap[mk] = { key: mk, ca: 0, caAcc: 0, cogs: 0, articles: 0, nSales: 0, fee: 0, shipFee: 0, shipping: 0, boxCost: 0, eventFee: 0, partner: 0, cmHT: 0, cmCost: 0, cbHT: 0, cbCost: 0 });
      my.ca += U.num(s.total); my.nSales++;
      my.fee += procFee(s); my.shipFee += U.num(s.shippingFeeCollected); my.shipping += U.num(s.shippingCost); my.eventFee += Pricing.eventCost(s); my.partner += Pricing.partnerCost(s);
      (s.items || []).forEach(i => {
        if (i.kind === 'C') { my.boxCost += Pricing.saleItemCost(i); return; } // consommables (carton…) : coût compté à part, pas en produit vendu
        if (!keep(i)) return;
        const qty = U.num(i.qty), rev = U.num(i.price) * qty;
        articles += qty; caKept += rev; my.articles += qty; my.cogs += Pricing.saleItemCost(i);
        // Coeff moyen (étape 4 des paniers) : mastication seulement, prix HT ÷ coût de revient figé sur la vente — toutes les ventes / ventes venues d'un panier
        if ((i.kind || 'M') === 'M') { const ht = rev / (1 + U.num(S.vatRate) / 100), co = Pricing.saleItemCost(i); if (co > 0 && ht > 0) { my.cmHT += ht; my.cmCost += co; if (s.fromBasket) { my.cbHT += ht; my.cbCost += co; } } }
        if (i.kind === 'A') {
          my.caAcc += rev;
          const info = this._accInfo(i.pId);
          const at = accType[info.type] || (accType[info.type] = { qty: 0, ca: 0 }); at.qty += qty; at.ca += rev;
          const aw = accWidth[info.width] || (accWidth[info.width] = { qty: 0, ca: 0 }); aw.qty += qty; aw.ca += rev;
        }
        const key = i.pId || ('name:' + (i.name || '?'));
        let g = prodMap[key];
        if (!g) g = prodMap[key] = { key, name: i.name || '(sans nom)', qty: 0, ca: 0, kind: i.kind, pId: i.pId, meat: i.kind === 'M' ? this._prodMeat(i.pId) : '—', saleIds: new Set(), month: new Array(12).fill(0), singles: 0, lots: {} };
        g.qty += qty; g.ca += rev; g.saleIds.add(s.id); g.month[mo] += (metric === 'ca' ? rev : qty);
        // Détail « à l'unité / en lot » (SKU de lot, lot en vente manuelle)
        if (U.num(i.pack) >= 2) g.lots[i.pack] = (g.lots[i.pack] || 0) + U.num(i.packs); else g.singles += qty;
        if (i.pId) soldPids.add(i.pId);
        byChannelCA[ch] = (byChannelCA[ch] || 0) + rev;
        const cat = i.kind === 'A' ? 'Accessoires' : 'Mastication';
        byCatCA[cat] = (byCatCA[cat] || 0) + rev;
        if ((i.kind || 'M') === 'M') { const m = this._prodMeat(i.pId); byMeatCA[m] = (byMeatCA[m] || 0) + rev; byMeatQty[m] = (byMeatQty[m] || 0) + qty; }
        byMonthQty[mo] += qty; byMonthCA[mo] += rev;
      });
    });
    const products = Object.values(prodMap).map(g => ({ ...g, sales: g.saleIds.size }));
    // Produits dormants : fiches du catalogue jamais vendues SUR LA PÉRIODE.
    const lastSold = {};
    allSales.forEach(s => (s.items || []).forEach(i => { if (i.pId) lastSold[i.pId] = Math.max(lastSold[i.pId] || 0, s.ts); }));
    const dormant = [];
    if (kind !== 'acc') Store.catActive().forEach(p => { if (!soldPids.has(p.id)) dormant.push({ name: p.name, group: 'Mastication', cat: p.meatType || '—', last: lastSold[p.id] || null }); });
    if (kind !== 'mast') Accessoires.crafted().forEach(a => { if (!soldPids.has(a.id)) dormant.push({ name: a.name, group: 'Accessoire', cat: a.category || '—', last: lastSold[a.id] || null }); });
    dormant.sort((a, b) => (a.group === b.group ? 0 : a.group === 'Mastication' ? -1 : 1) || U.sortFr(a.cat, b.cat) || U.sortFr(a.name, b.name));
    // Frais de livraison sur achats + frais généraux : les MÊMES charges que la Compta (Compta.chargesPeriod), sur la période choisie.
    // Un mois sans vente mais avec une facture reste affiché, pour que le total soit celui de la Compta.
    const charges = Compta.chargesPeriod(R.from, Math.min(R.to, Date.now()));
    Object.keys(charges.byMonth).forEach(k => { if (!monthMap[k]) monthMap[k] = { key: k, ca: 0, caAcc: 0, cogs: 0, articles: 0, nSales: 0, fee: 0, shipFee: 0, shipping: 0, boxCost: 0, eventFee: 0, partner: 0 }; });
    const months = Object.values(monthMap).sort((a, b) => a.key < b.key ? -1 : 1);
    const vatRate = U.num(S.vatRate);
    const uvMaint = Pricing.fixedOverheadMonthly(); // entretien UV + amortissement de tout le matériel, réparti par mois (0 si non renseigné)
    months.forEach(m => {
      m.marge = m.ca - m.cogs; // marge brute (CA − coût de revient des produits vendus)
      m.tva = vatRate > 0 ? m.ca * vatRate / (100 + vatRate) : 0; // TVA contenue dans le CA TTC (taux global, approximation)
      m.cotis = (m.caAcc * socHM + (m.ca - m.caAcc + m.shipFee) * socStd) * Pricing.urssafK(); // assujetti : base HT ; accessoires au taux fait main, reste + port au taux marchandises
      m.uvMaint = uvMaint; // charge fixe machine (filtres + nettoyage + main d'œuvre entretien)
      // Non assujetti : la TVA reste dans le bénéfice (tu la gardes). Assujetti : elle est reversée → déduite.
      const mc = charges.byMonth[m.key]; m.charges = mc ? mc.portBuy + mc.expensed : 0;   // frais de livraison sur achats + frais généraux du mois (comme la Compta)
      m.net = m.ca - m.cogs + m.shipFee - m.fee - m.shipping - m.boxCost - m.eventFee - m.partner - m.cotis - m.uvMaint - m.charges - (S.vatActive ? m.tva : 0);
    });
    const nSales = kind === 'all' ? sales.length : sales.filter(s => (s.items || []).some(i => i.kind !== 'C' && keep(i))).length;
    return { charges, nSales, articles, ca, caKept, products, byChannelCA, byCatCA, byMeatCA, byMeatQty, accType, accWidth, byMonthQty, byMonthCA, months, dormant, sales };
  },

  _monthKeyLabel(key) { const [y, mo] = String(key).split('-'); return (this._monthLabels[+mo - 1] || mo) + ' ' + y; },

  /* Tableau « Rentabilité par activité » (Mastication vs Accessoires) à partir d'un résultat Pricing.activityPnL.
     Réutilisé par la page Stats et le Tableau de bord. */
  _activityTable(p) {
    const va = Store.state.settings.vatActive;
    const M = p.masti, A = p.acc;
    const line = (lbl, key, sign) => {
      const mv = M[key], av = A[key];
      const cls = sign === '-' ? 'neg' : sign === '+' ? 'pos' : '';
      const fmt = v => !v ? '—' : (sign === '-' ? '− ' : sign === '+' ? '+ ' : '') + U.eur(v);
      return `<tr><td>${lbl}</td><td class="num sensitive ${cls}">${fmt(mv)}</td><td class="num sensitive ${cls}">${fmt(av)}</td></tr>`;
    };
    return `<div class="table-wrap mt"><table>
      <thead><tr><th>Poste</th><th class="num">🥩 Mastication</th><th class="num">🐕 Accessoires</th></tr></thead>
      <tbody>
        <tr><td>Chiffre d'affaires</td><td class="num sensitive">${U.eur(M.ca)}</td><td class="num sensitive">${U.eur(A.ca)}</td></tr>
        ${line('Coût de revient', 'cogs', '-')}
        <tr><td><b>Marge brute</b></td><td class="num sensitive ${M.marge >= 0 ? 'pos' : 'neg'}"><b>${U.eur(M.marge)}</b></td><td class="num sensitive ${A.marge >= 0 ? 'pos' : 'neg'}"><b>${U.eur(A.marge)}</b></td></tr>
        ${line('Port encaissé', 'shipFee', '+')}
        ${line('Frais paiement', 'fee', '-')}
        ${line('Frais d\'envoi réel', 'shipping', '-')}
        ${line('Stand, repas & déplacement', 'eventFee', '-')}
        ${M.partner || A.partner ? line('Reversements partenaires', 'partner', '-') : ''}
        ${line('Coût cartons', 'box', '-')}
        ${line('Cotisations URSSAF', 'cotis', '-')}
        ${va ? line('TVA (reversée)', 'tva', '-') : ''}
        ${line('Charges fixes matériel', 'fixed', '-')}
        ${line('Frais de livraison & frais généraux', 'charges', '-')}
      </tbody>
      <tfoot><tr><td><b>Bénéfice net</b></td><td class="num sensitive ${M.net >= 0 ? 'pos' : 'neg'}"><b>${U.eur(M.net)}</b></td><td class="num sensitive ${A.net >= 0 ? 'pos' : 'neg'}"><b>${U.eur(A.net)}</b></td></tr>
      ${A.labor > 0 ? `<tr><td>+ Ton temps de fabrication <span class="muted help">Déjà retiré dans « Coût de revient » (main d'œuvre des fiches accessoires) : c'est toi qui fabriques, cet argent te revient. Estimé d'après les temps actuels des fiches.</span></td><td class="num sensitive">—</td><td class="num sensitive pos">+ ${U.eur(A.labor)}</td></tr>
      <tr><td><b>Bénéfice avec ton temps</b></td><td class="num sensitive">—</td><td class="num sensitive ${A.net + A.labor >= 0 ? 'pos' : 'neg'}"><b>${U.eur(A.net + A.labor)}</b></td></tr>` : ''}</tfoot>
    </table></div>
    <p class="muted help" style="margin-top:6px;font-size:.8rem;">« Charges fixes matériel » = entretien imprimante UV (→ accessoires) + amortissement du matériel réparti sur la période (tagué mastication/accessoires directement, « commun » au prorata du CA). ${va ? '' : 'TVA non déduite (non assujetti) — affichée pour info seulement si tu coches « assujetti ».'}</p>`;
  },

  /* « Avec ou sans poils ? » (Antho 2026-11-17, étape 2 des produits jumeaux) : pour chaque paire liée (Stock → mode pastilles),
     ce qui se vend le plus sur la période choisie. Une ligne de vente est rattachée à son produit du stock (id, sinon fiche prix liée, sinon nom). */
  _stockProdOf(i) {
    const sm = Store.state.stockM || [];
    if (i.pId) {
      const p = sm.find(x => x.id === i.pId) || sm.find(x => x.catalogId === i.pId || (x.variants || []).some(v => v.catalogId === i.pId));
      if (p) return p;
    }
    const f = typeof Paniers !== 'undefined' ? Paniers._stockOf(i) : null;
    return f ? f.p : null;
  },
  _twinStats(sales) {
    const by = {};
    (sales || []).forEach(sl => (sl.items || []).forEach(i => {
      if ((i.kind || 'M') !== 'M') return;
      const p = this._stockProdOf(i); if (!p || !Stock.twinOf(p)) return;
      const r = by[p.id] || (by[p.id] = { qty: 0, ca: 0 });
      r.qty += U.num(i.qty); r.ca += U.num(i.price) * U.num(i.qty);
    }));
    const seen = new Set(), rows = [];
    (Store.state.stockM || []).forEach(p => {
      const q = Stock.twinOf(p); if (!q || seen.has(p.id)) return;
      seen.add(p.id); seen.add(q.id);
      const [sans, avec] = Stock.poilOf(p) === 'avec' ? [q, p] : [p, q];
      const a = by[avec.id] || { qty: 0, ca: 0 }, b = by[sans.id] || { qty: 0, ca: 0 };
      rows.push({ name: sans.name, sans: b, avec: a, tot: a.qty + b.qty, pctAvec: a.qty + b.qty ? a.qty / (a.qty + b.qty) * 100 : 0 });
    });
    return rows.sort((x, y) => y.tot - x.tot || U.sortFr(x.name, y.name));
  },
  _twinCard(agg) {
    const rows = this._twinStats(agg.sales);
    if (!rows.length) return `<div class="card mt"><h2>${U.icon('link')} Avec ou sans poils ?</h2><p class="muted">Aucune paire liée pour l'instant : lie tes produits « avec / sans poils » dans Stock → Mastication → Filtres → Mode pastilles.</p></div>`;
    const sold = rows.filter(r => r.tot > 0), tA = sold.reduce((a, r) => a + r.avec.qty, 0), tS = sold.reduce((a, r) => a + r.sans.qty, 0);
    const bar = r => `<div class="tw-bar" title="${U.qty(r.sans.qty)} sans poils · ${U.qty(r.avec.qty)} avec poils (${Math.round(r.pctAvec)} % avec)"><span class="tw-sans" style="width:${100 - r.pctAvec}%">${r.sans.qty ? U.qty(r.sans.qty) : ''}</span><span class="tw-avec" style="width:${r.pctAvec}%">${r.avec.qty ? U.qty(r.avec.qty) : ''}</span></div>`;
    const legend = `<span class="tw-legend"><i class="tw-dot tw-sans"></i>sans poils <i class="tw-dot tw-avec"></i>avec poils</span>`;
    return `<div class="card mt"><h2>${U.icon('link')} Avec ou sans poils ?</h2>
      <p class="muted help">Pour chaque produit lié à sa version avec poils (Stock → mode pastilles), ce qui se vend le plus sur la période choisie : quantités, et chiffre d'affaires en petit.</p>
      ${sold.length ? `<p style="margin:4px 0 8px;"><b>${U.qty(tS)}</b> sans poils · <b>${U.qty(tA)}</b> avec poils${tA + tS ? ` <span class="muted">(${Math.round(tA / (tA + tS) * 100)} % avec poils)</span>` : ''}</p>` : '<p class="muted">Aucune vente de ces produits sur cette période.</p>'}
      ${U.fold('twins', rows.length, `<div class="table-wrap"><table><thead><tr><th class="col-name">Produit</th><th class="num">Sans poils</th><th class="num">Avec poils</th><th style="min-width:180px;">Répartition ${legend}</th></tr></thead>
        <tbody>${rows.map(r => `<tr${r.tot ? '' : ' class="muted"'}><td class="col-name"><b>${U.esc(r.name)}</b></td>
          <td class="num">${U.qty(r.sans.qty)}<div class="muted sensitive" style="font-size:.78rem;">${U.eur(r.sans.ca)}</div></td>
          <td class="num">${U.qty(r.avec.qty)}<div class="muted sensitive" style="font-size:.78rem;">${U.eur(r.avec.ca)}</div></td>
          <td>${r.tot ? bar(r) : '<span class="muted">pas de vente</span>'}</td></tr>`).join('')}</tbody></table></div>`, { unit: 'produits' })}
    </div>`;
  },
  /* Carte « Coeff moyen » de l'onglet Chiffre d'affaires (étape 4 des paniers) : chiffres de la période + courbe mois par mois. */
  _coeffTrackHTML(agg) {
    const ms = agg.months || [], sum = k => ms.reduce((a, m) => a + (m[k] || 0), 0), t = Paniers._coeffTarget();
    const all = sum('cmCost') > 0 ? sum('cmHT') / sum('cmCost') : 0, bk = sum('cbCost') > 0 ? sum('cbHT') / sum('cbCost') : 0;
    if (!all) return '';
    const f = v => v > 0 ? v.toFixed(2).replace('.', ',') : '—', cls = v => !t || !(v > 0) ? '' : v >= t - 0.005 ? ' good' : ' warn';
    return `<div class="card mt sensitive"><h2>🎯 Coefficient moyen</h2>
      <p class="muted help">Mastication seulement : prix de vente HT ÷ coût de revient figé au moment de la vente, pondéré par les montants. « Paniers » = ventes envoyées depuis la page Paniers. Le coeff visé se règle dans Paniers (sous l'objectif). Une courbe qui baisse plusieurs mois de suite = ta marge s'érode.</p>
      <div class="grid c3">
        <div class="kpi${cls(bk)}"><div class="v">${f(bk)}</div><div class="l">Paniers</div></div>
        <div class="kpi${cls(all)}"><div class="v">${f(all)}</div><div class="l">Toute la mastication</div></div>
        <div class="kpi"><div class="v">${t ? f(t) : '—'}</div><div class="l">Coeff visé</div></div>
      </div>
      <div style="position:relative;height:240px;" class="mt"><canvas id="salesCoeffChart"></canvas></div>
    </div>`;
  },
  /* ═══════════ Onglet « 🛒 Ventes » (refonte 2026-12-12) ═══════════
     Ce qui se vend : quantités OU chiffre d'affaires (sélecteur « Afficher »), filtré par catégorie.
     Un seul graphique « mois par mois, année par année » remplace l'ancienne évolution + la saisonnalité (deux barres mensuelles en doublon). */
  renderSales() {
    const agg = this._salesAgg();
    const metric = this._metric();
    const kind = this.salesKind || 'all';
    const mLabel = metric === 'ca' ? "Chiffre d'affaires" : 'Quantités';
    const top = agg.products.slice().sort((a, b) => metric === 'ca' ? b.ca - a.ca : b.qty - a.qty).slice(0, 20);
    const topAcc = agg.products.filter(p => p.kind === 'A').sort((a, b) => metric === 'ca' ? b.ca - a.ca : b.qty - a.qty).slice(0, 15);
    const hasAcc = Object.keys(agg.accType || {}).length > 0 && kind !== 'mast';
    const hasMeat = Object.keys(agg.byMeatCA || {}).length > 0 && kind !== 'acc';
    const prodOpts = [{ v: '', l: 'Tous les produits' }].concat(agg.products.slice().sort((a, b) => U.sortFr(a.name, b.name)).map(p => ({ v: p.key, l: p.name })));
    const hasSales = agg.nSales > 0;
    const use = kind !== 'mast' ? this._strapUsage() : null;
    const fabNote = !use ? '' : use.source === 'fabrications'
      ? `D'après tes ${use.nEvents} fabrication${use.nEvents > 1 ? 's' : ''} enregistrée${use.nEvents > 1 ? 's' : ''} (🛠 Fabriquer), en mètres de sangle, depuis le début.`
      : `Aucune fabrication enregistrée : estimation = accessoires vendus × mètres de la fiche. La couleur n'est connue que si la fiche cite une sangle précise.`;

    App.mount(`
      <div class="view-title"><h1>Statistiques</h1><span class="sub">ce qui se vend, et quand</span></div>
      ${this.tabBar()}
      <div class="card">
        <div class="frow" style="gap:16px;align-items:flex-end;flex-wrap:wrap;">
          <div class="fg" style="max-width:220px;margin:0;"><label>Période</label>${U.customSelect({ value: this.salesPeriod, options: this._periodOpts(), onPick: 'Stats.setSalesPeriod' })}</div>
          <div class="fg" style="margin:0;flex:0 0 auto;"><label>Catégorie</label>${U.seg([['all', 'Tout'], ['mast', '🥩 Mastication'], ['acc', '🐕 Accessoires']].map(([k, l]) => ({ l, on: kind === k, js: `Stats.setSalesKind('${k}')` })), { wrap: true })}</div>
          <div class="fg" style="margin:0;flex:0 0 auto;"><label>Afficher</label>${U.seg([['qty', 'Quantités'], ['ca', 'Chiffre d\'affaires']].map(([k, l]) => ({ l, on: metric === k, js: `Stats.setSalesMetric('${k}')` })), { wrap: true })}</div>
        </div>
        <p class="muted help" style="margin-top:8px;">Basé sur tes ventes enregistrées. Les ventes de marché <b>sans SKU</b> (non importées) n'apparaissent pas ici.</p>
      </div>
      ${!hasSales ? `<div class="card empty"><span class="big">🛒</span>Aucune vente ${kind !== 'all' ? 'de cette catégorie ' : ''}sur cette période.</div>` : `
      <div class="grid c4">
        <div class="kpi"><div class="v">${agg.nSales}</div><div class="l">Ventes</div></div>
        <div class="kpi"><div class="v">${U.qty(agg.articles)}</div><div class="l">Articles vendus</div></div>
        <div class="kpi sensitive"><div class="v">${U.eur(agg.nSales ? agg.caKept / agg.nSales : 0)}</div><div class="l">Panier moyen</div></div>
        <div class="kpi"><div class="v">${agg.products.length}</div><div class="l">Produits différents vendus</div></div>
      </div>

      <div class="grid ${hasMeat ? 'c2' : ''} mt">
        <div class="card"><h2>🏆 Top produits <span class="muted" style="font-weight:400;font-size:.85rem;">· ${mLabel.toLowerCase()}</span></h2>
          <div style="position:relative;height:${Math.max(220, Math.min(12, top.length) * 28 + 30)}px;"><canvas id="salesTopChart"></canvas></div>
          <button class="btn-ghost btn-sm mt" onclick="Stats.toggleTop()">${this._topOpen ? 'Masquer le classement' : `Voir le classement complet (Top ${top.length})`}</button>
          ${this._topOpen ? `<div class="table-wrap mt"><table><thead><tr><th>#</th><th class="col-name">Produit</th><th class="num">Quantité</th><th class="num sensitive">CA</th><th class="num">Ventes</th></tr></thead>
          <tbody>${top.map((p, i) => `<tr><td>${i + 1}</td><td class="col-name"><b>${U.esc(p.name)}</b>${p.kind === 'A' ? ' <span class="badge info">accessoire</span>' : ''}${Object.keys(p.lots || {}).length ? `<div class="muted" style="font-size:.8rem;">${[p.singles ? `${U.qty(p.singles)} à l'unité` : ''].concat(Object.keys(p.lots).sort((a, b) => a - b).map(n => `${U.qty(p.lots[n])} lot${p.lots[n] > 1 ? 's' : ''} de ${n}`)).filter(Boolean).join(' · ')}</div>` : ''}</td><td class="num">${U.qty(p.qty)}</td><td class="num sensitive">${U.eur(p.ca)}</td><td class="num">${p.sales}</td></tr>`).join('')}</tbody></table></div>` : ''}
        </div>
        ${hasMeat ? `<div class="card"><h2>🍖 Par type de viande <span class="muted" style="font-weight:400;font-size:.85rem;">· ${mLabel.toLowerCase()}</span></h2><div style="position:relative;height:260px;"><canvas id="salesMeatChart"></canvas></div></div>` : ''}
      </div>

      <div class="card mt">
        <div class="chart-head" style="min-height:0;"><div><h2>📅 Mois par mois, année par année</h2>
          <p class="muted help mb0">Une couleur par année : tu vois d'un coup d'œil les mois forts (saisonnalité) et si tu fais mieux que l'an dernier.</p></div>
          <div class="fg" style="max-width:300px;margin:0;"><label>Produit</label>${U.customSelect({ value: this.seasonProduct, options: prodOpts, onPick: 'Stats.setSeasonProduct' })}</div></div>
        <div style="position:relative;height:260px;" class="mt"><canvas id="salesYearChart"></canvas></div>
      </div>

      ${hasAcc ? `<div class="card mt"><h2>🦮 Accessoires</h2>
        <p class="muted help">Tes ventes d'accessoires par type et par largeur (${mLabel.toLowerCase()}).</p>
        <div class="grid c2">
          <div><h3 style="font-size:.9rem;">Par type</h3><div style="position:relative;height:220px;"><canvas id="salesAccTypeChart"></canvas></div></div>
          <div><h3 style="font-size:.9rem;">Par largeur</h3><div style="position:relative;height:220px;"><canvas id="salesAccWidthChart"></canvas></div></div>
        </div>
        ${U.fold('accperf', topAcc.length, `<div class="table-wrap mt"><table><thead><tr><th>#</th><th class="col-name">Accessoire</th><th class="num">Quantité</th><th class="num sensitive">CA</th><th class="num">Ventes</th></tr></thead>
        <tbody>${topAcc.map((p, i) => `<tr><td>${i + 1}</td><td class="col-name"><b>${U.esc(p.name)}</b></td><td class="num">${U.qty(p.qty)}</td><td class="num sensitive">${U.eur(p.ca)}</td><td class="num">${p.sales}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Aucune vente d\'accessoire.</td></tr>'}</tbody></table></div>`)}
      </div>` : ''}
      ${use ? `<div class="grid c2 mt">
        ${this._rankCard('📏 Sangles les plus utilisées', use.refs.map(r => ({ label: r.label, value: r.m })), r => U.qty(r.value) + ' m', 'Aucune sangle utilisée pour le moment.', fabNote)}
        ${this._rankCard('🎨 Couleurs les plus utilisées', use.colors.map(r => ({ label: r.label, value: r.m })), r => U.qty(r.value) + ' m', 'Pas encore de couleur connue : elle est retenue à chaque 🛠 Fabriquer.', 'Toutes largeurs confondues. ' + fabNote)}
      </div>` : ''}

      ${kind === 'acc' ? '' : this._twinCard(agg)}

      <div class="card mt"><h2>💤 Produits dormants <span class="muted">(${agg.dormant.length})</span></h2>
        <p class="muted help">Produits du catalogue jamais vendus sur cette période : candidats au déstockage, ou à ne pas racheter.</p>
        ${agg.dormant.length ? `<button class="btn-ghost btn-sm" onclick="Stats.toggleDormant()">${this._dormantOpen ? 'Masquer' : 'Afficher la liste'}</button>
        ${this._dormantOpen ? `<div class="table-wrap mt"><table><thead><tr><th class="col-name">Produit</th><th>Dernière vente</th></tr></thead>
          <tbody>${(() => { let g = '', c = ''; return agg.dormant.map(d => { let h = ''; if (d.group !== g) { g = d.group; c = ''; h += `<tr><td colspan="2" style="font-weight:700;padding-top:14px;">${U.esc(g)}</td></tr>`; } if (d.cat !== c) { c = d.cat; h += `<tr><td colspan="2" class="muted" style="font-weight:600;">${U.esc(c)}</td></tr>`; } return h + `<tr><td class="col-name" style="padding-left:18px;">${U.esc(d.name)}</td><td>${d.last ? U.frDate(U.dayKey(d.last)) : '<span class="muted">jamais</span>'}</td></tr>`; }).join(''); })()}</tbody></table></div>` : ''}` : '<p class="muted">Aucun : tous tes produits se sont vendus au moins une fois. 🎉</p>'}
      </div>
      `}`);

    if (hasSales) this.drawSalesCharts(agg);
  },

  /* Séries du graphique « mois par mois, année par année » : une série par année (4 dernières), 12 mois, selon la métrique,
     la catégorie de l'onglet Ventes et, si choisi, un seul produit (clé = pId, sinon 'name:' + nom). */
  _yearSeries(agg, prodKey) {
    const metric = this._metric(), kind = this.tab === 'sales' ? (this.salesKind || 'all') : 'all', by = {};
    (agg.sales || []).forEach(s => {
      const d = new Date(s.ts), y = d.getFullYear(), mo = d.getMonth();
      (s.items || []).forEach(i => {
        if (i.kind === 'C') return;
        if (kind !== 'all' && (kind === 'acc') !== (i.kind === 'A')) return;
        if (prodKey && (i.pId || ('name:' + (i.name || '?'))) !== prodKey) return;
        const a = by[y] || (by[y] = new Array(12).fill(0));
        a[mo] += metric === 'ca' ? U.num(i.price) * U.num(i.qty) : U.num(i.qty);
      });
    });
    return Object.keys(by).sort().slice(-4).map(y => ({ label: String(y), data: by[y].map(v => Math.round(v * 100) / 100) }));
  },

  /* ═══════════ Onglet « 💶 Revenus & dépenses » (refonte 2026-12-12) ═══════════
     Antho : « pas de graphe qui me montre mes revenus et mes sorties en face », « rentabilité par activité fausse ».
     SOURCE UNIQUE = Compta.data sur les mêmes mois (mêmes chiffres que la page Comptabilité), et la rentabilité par activité
     reçoit la liste des mois (amortissement daté) → la somme des deux activités = le bénéfice net de la Compta (test 51). */
  _moneyAgg(period) {
    const months = Compta._months(period || this.salesPeriod || 'all');
    const d = Compta.data(months), ks = new Set(months);
    const sales = (Store.state.sales || []).filter(s => !s.cancelled && ks.has(U.monthKey(s.ts)));
    const charges = Compta.chargesPeriod(months[0] + '-01', months[months.length - 1] + '-31');
    return { ...d, sales, act: Pricing.activityPnL(sales, months, charges), ship: this._shipStats(sales) };
  },
  /* Frais d'envoi (2026-12-12, Antho : « sur combien de commandes je paye des frais d'envoi, combien ça me coûte en moyenne, combien d'envois »).
     Une commande est « expédiée » si elle a un coût d'envoi payé (shippingCost) ou un port encaissé (shippingFeeCollected). */
  _shipStats(sales) {
    const r = { nSales: sales.length, nShipped: 0, nPaid: 0, nCharged: 0, cost: 0, collected: 0, byMonth: {} };
    sales.forEach(s => {
      const c = U.num(s.shippingCost), f = U.num(s.shippingFeeCollected);
      if (!(c > 0) && !(f > 0)) return;
      r.nShipped++; r.cost += c; r.collected += f;
      if (c > 0) r.nPaid++;
      if (f > 0) r.nCharged++;
      const m = r.byMonth[U.monthKey(s.ts)] || (r.byMonth[U.monthKey(s.ts)] = { n: 0, cost: 0, collected: 0 });
      m.n++; m.cost += c; m.collected += f;
    });
    r.avgCost = r.nPaid ? r.cost / r.nPaid : 0;
    r.net = r.collected - r.cost;                         // négatif = tu avances une partie des frais
    r.share = r.nSales ? r.nShipped / r.nSales : 0;       // part des commandes envoyées
    r.recovered = r.cost ? r.collected / r.cost : 0;      // part des frais refacturée aux clients
    return r;
  },
  _shipHTML(sh) {
    if (!sh.nShipped) return '';
    const pc = v => Math.round(v * 100) + ' %';
    return `<div class="card sensitive mt"><h2>📮 Frais d'envoi</h2>
      <p class="muted help">Sur ${sh.nSales} vente(s) de la période, <b>${sh.nShipped}</b> ont été expédiées (${pc(sh.share)}). « Port encaissé » = ce que le client t'a payé pour la livraison ; « coût payé » = ce que le transporteur t'a facturé.</p>
      <div class="grid c4">
        <div class="kpi"><div class="v">${sh.nShipped}</div><div class="l">Envois (${pc(sh.share)} des ventes)</div></div>
        <div class="kpi bad"><div class="v">${U.eur(sh.cost)}</div><div class="l">Coût payé · ${sh.nPaid} commande(s)</div></div>
        <div class="kpi"><div class="v">${U.eur(sh.avgCost)}</div><div class="l">Coût moyen par envoi</div></div>
        <div class="kpi ${sh.net >= 0 ? 'good' : 'bad'}"><div class="v">${U.eur(sh.net)}</div><div class="l">Port encaissé − coût payé</div></div>
      </div>
      <p class="muted help mb0 mt" style="font-size:.85rem;">Port facturé au client sur <b>${sh.nCharged}</b> envoi(s) : ${U.eur(sh.collected)} encaissés, soit ${pc(sh.recovered)} de tes frais d'envoi. Les ${sh.nShipped - sh.nCharged} autre(s) sont livrées à tes frais.</p>
      <div style="position:relative;height:240px;" class="mt"><canvas id="shipChart"></canvas></div>
    </div>`;
  },
  setMoneyView(v) { this.moneyView = v === 'result' ? 'result' : 'cash'; this.render(); },
  /* Postes de sortie de chaque lecture : [libellé, couleur, valeur(m)] */
  _moneyParts(view) {
    const C = U.CHART_COLORS, va = Store.state.settings.vatActive;
    if (view === 'result') return [
      ['Coût des marchandises vendues', C[3], m => m.cogs, 'Marchandises vendues'],
      ['Frais de vente (paiement, envois, cartons, stands)', C[7], m => m.fee + m.shipping + m.box + m.eventFee + m.partner, 'Frais de vente'],
      ['Cotisations URSSAF', C[2], m => m.cotis, 'Cotisations'],
      ['Outillage, frais généraux, livraison des achats', C[6], m => m.expensed + m.portBuy, 'Frais généraux'],
      ['Amortissement & entretien du matériel', C[4], m => m.fixed, 'Matériel']
    ].concat(va ? [['TVA reversée', C[11], m => m.tva, 'TVA']] : []);
    return [
      ['Achats payés', C[3], m => m.buyPaid],
      ['Frais de paiement', C[7], m => m.fee],
      ['Envois', C[2], m => m.shipping],
      ['Stands, déplacements, repas', C[6], m => m.eventFee],
      ['Cotisations URSSAF', C[4], m => m.cotis]
    ];
  },
  /* Résumé sous la cascade : total des frais (rouge) face au bénéfice (vert), en % des revenus (2026-12-12). */
  _splitHTML(T) {
    const rev = T.ca + T.shipFee; if (!(rev > 0)) return '';
    const frais = rev - T.net, pf = Math.max(0, Math.min(100, Math.round(frais / rev * 100))), pb = T.net >= 0 ? 100 - pf : 0;
    return `<div class="mt" style="border-top:1px solid var(--line,rgba(128,128,128,.25));padding-top:12px;">
      <div style="display:flex;height:26px;border-radius:13px;overflow:hidden;" role="img" aria-label="Frais ${pf} % des revenus, bénéfice ${pb} %">
        <div style="width:${pf}%;background:#c0564a;"></div><div style="width:${pb}%;background:#4a7c59;"></div></div>
      <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:8px;">
        <div><b style="color:#c0564a;">● Frais : ${U.eur(frais)}</b><br><span class="muted">${pf} % de tes revenus</span></div>
        <div style="text-align:right;"><b style="color:#4a7c59;">● Bénéfice : ${U.eur(T.net)}</b><br><span class="muted">${T.net >= 0 ? pb : Math.round(T.net / rev * 100)} % de tes revenus</span></div>
      </div>
      <p class="muted help mb0" style="font-size:.8rem;margin-top:6px;">Frais = tout ce qui est en rouge dans la cascade (marchandises, frais de vente, cotisations, frais généraux, matériel). Pour 1 € encaissé, il te reste ${U.eur(T.net / rev)}.</p></div>`;
  },
  renderMoney() {
    const g = this._moneyAgg(), T = g.T, view = this.moneyView === 'result' ? 'result' : 'cash';
    const agg = this._salesAgg();   // canal de vente + coeff moyen (même période)
    const src = this._sourceAgg(this.salesPeriod);   // événements / vente directe / site internet
    const hasData = g.months.some(k => g.M[k].n || g.M[k].out || g.M[k].expensed || g.M[k].portBuy);
    const hasChannel = Object.keys(agg.byChannelCA || {}).length > 0;
    const A = g.act, labor = A.acc.labor;
    const sg = v => `<span class="sensitive ${v < 0 ? 'neg' : v > 0 ? 'pos' : ''}">${U.eur(v)}</span>`;
    App.mount(`
      <div class="view-title"><h1>Statistiques</h1><span class="sub">revenus, dépenses et bénéfice</span></div>
      ${this.tabBar()}
      <div class="card">
        <div class="frow" style="gap:16px;align-items:flex-end;flex-wrap:wrap;">
          <div class="fg" style="max-width:220px;margin:0;"><label>Période</label>${U.customSelect({ value: this.salesPeriod, options: this._periodOpts(), onPick: 'Stats.setSalesPeriod' })}</div>
        </div>
        <p class="muted help" style="margin-top:8px;">Mêmes chiffres que la page <a href="#/compta">Comptabilité</a> : ventes, achats saisis, frais, cotisations estimées avec tes taux, amortissement du matériel.</p>
      </div>
      ${!hasData ? '<div class="card empty"><span class="big">💶</span>Aucune vente ni dépense sur cette période.</div>' : `
      <div class="grid c4">
        <div class="kpi good sensitive"><div class="v">${U.eur(T.inc)}</div><div class="l">Entrées (encaissé)</div></div>
        <div class="kpi bad sensitive"><div class="v">${U.eur(T.out)}</div><div class="l">Sorties (payé)</div></div>
        <div class="kpi ${T.solde >= 0 ? 'good' : 'bad'} sensitive"><div class="v">${U.eur(T.solde)}</div><div class="l">Entrées − sorties</div></div>
        <div class="kpi ${T.net >= 0 ? 'good' : 'bad'} sensitive"><div class="v">${U.eur(T.net)}</div><div class="l">Bénéfice net</div></div>
      </div>

      ${this._sourceHTML(src)}
      ${this._originCardHTML()}

      <div class="card mt sensitive">
        <div class="chart-head" style="min-height:0;"><div><h2>⚖️ Entrées et sorties, mois par mois</h2>
          <p class="muted help mb0">${view === 'result'
            ? 'Ce que tu as <b>gagné</b> : à gauche tes revenus (ventes + port encaissé), à droite ce qu\'ils t\'ont coûté. Le stock acheté n\'y compte qu\'une fois vendu. La courbe = bénéfice net du mois.'
            : 'L\'argent <b>réellement</b> entré (à gauche) et sorti (à droite) : un gros achat de stock pèse le mois où tu le paies. La courbe = solde cumulé depuis le début de la période.'}</p></div>
          ${U.seg([{ l: 'Argent réel', on: view === 'cash', js: "Stats.setMoneyView('cash')" }, { l: 'Bénéfice', on: view === 'result', js: "Stats.setMoneyView('result')" }], { sm: true, label: 'Lecture' })}</div>
        <div style="position:relative;height:340px;" class="mt"><canvas id="moneyFlowChart"></canvas></div>
      </div>

      <div class="grid c2 mt">
        <div class="card sensitive"><h2>🧮 Où passe ton chiffre d'affaires</h2>
          <p class="muted help">Sur la période : on part de tes revenus, chaque barre retire un poste, la dernière est ce qu'il te reste.</p>
          <div style="position:relative;height:300px;"><canvas id="moneyWaterfallChart"></canvas></div>
          ${this._splitHTML(T)}
        </div>
        <div class="card sensitive"><h2>📊 Rentabilité par activité</h2>
          <p class="muted help">Mastication (achat-revente) face aux accessoires (fait main). Frais et charges communs répartis au prorata du CA. Mastication + accessoires = ${U.eur(T.net)}, le bénéfice net de la période.</p>
          <div style="position:relative;height:260px;"><canvas id="moneyActChart"></canvas></div>
          <details class="fold mt"><summary><span>Voir le détail en chiffres</span></summary><div class="fold-body">${this._activityTable(A)}</div></details>
        </div>
      </div>

      ${hasChannel ? `<div class="mt">
        <div class="card sensitive"><h2>💡 En bref</h2>
          <table class="pack-tbl"><tbody>
            <tr><td style="text-align:left;">Chiffre d'affaires</td><td class="num">${U.eur(T.ca)}</td></tr>
            <tr><td style="text-align:left;">Marge brute <span class="muted" style="font-size:.78rem;">CA − coût des produits vendus</span></td><td class="num">${U.eur(T.marge)}${T.ca ? ` <span class="muted">(${Math.round(T.marge / T.ca * 100)} %)</span>` : ''}</td></tr>
            <tr><td style="text-align:left;">Bénéfice net</td><td class="num">${sg(T.net)}${T.ca ? ` <span class="muted">(${Math.round(T.net / T.ca * 100)} % du CA)</span>` : ''}</td></tr>
            ${labor > 0 ? `<tr><td style="text-align:left;">Bénéfice avec ton temps de fabrication</td><td class="num">${sg(T.net + labor)}</td></tr>` : ''}
            <tr><td style="text-align:left;">Ventes · panier moyen</td><td class="num">${T.n} · ${U.eur(T.n ? T.ca / T.n : 0)}</td></tr>
            <tr><td style="text-align:left;">Stock acheté sur la période <span class="muted" style="font-size:.78rem;">mastication, matières, consommables</span></td><td class="num">${U.eur((T.buy.mastication || 0) + (T.buy.matiere || 0) + (T.buy.conso || 0))}</td></tr>
          </tbody></table>
        </div>
      </div>` : ''}

      ${this._shipHTML(g.ship)}

      ${this._coeffTrackHTML(agg)}

      <details class="fold dash-section mt"><summary><span>🧾 Détail mois par mois en chiffres</span></summary><div class="fold-body">
        <div class="table-wrap"><table><thead><tr><th class="col-name">Mois</th><th class="num">Entrées</th><th class="num">Sorties</th><th class="num">Entrées − sorties</th><th class="num">CA</th><th class="num">Marge brute</th><th class="num">Bénéfice net</th></tr></thead>
          <tbody>${g.months.slice().reverse().map(k => { const m = g.M[k]; return `<tr><td class="col-name"><b>${this._monthKeyLabel(k)}</b></td><td class="num sensitive">${U.eur(m.inc)}</td><td class="num sensitive">${U.eur(m.out)}</td><td class="num">${sg(m.solde)}</td><td class="num sensitive">${U.eur(m.ca)}</td><td class="num sensitive">${U.eur(m.marge)}</td><td class="num"><b>${sg(m.net)}</b></td></tr>`; }).join('')}</tbody>
          <tfoot><tr><td class="col-name"><b>Total</b></td><td class="num sensitive">${U.eur(T.inc)}</td><td class="num sensitive">${U.eur(T.out)}</td><td class="num">${sg(T.solde)}</td><td class="num sensitive">${U.eur(T.ca)}</td><td class="num sensitive">${U.eur(T.marge)}</td><td class="num"><b>${sg(T.net)}</b></td></tr></tfoot></table></div>
        <p class="muted help" style="font-size:.8rem;margin-top:6px;">Le détail poste par poste (frais, cotisations, achats par catégorie, pointage bancaire) est dans <a href="#/compta">Comptabilité</a>.</p>
      </div></details>
      `}`);
    if (hasData) this.drawMoneyCharts(g, agg, src);
  },

  drawMoneyCharts(g, agg, src) {
    if (typeof Chart === 'undefined') return;
    Object.values(this._charts).forEach(c => c?.destroy());
    this._charts = {};
    const dark = Theme.get() === 'dark', textColor = dark ? '#eee3d3' : '#1c2b33', C = U.CHART_COLORS;
    const OK = '#4a7c59', OK_L = '#9cc58a', BAD = '#c0564a';
    const view = this.moneyView === 'result' ? 'result' : 'cash', T = g.T, ms = g.months;
    const labels = ms.map(k => this._monthKeyLabel(k));
    const r2 = v => Math.round(v * 100) / 100;
    const legend = { position: 'bottom', labels: { color: textColor, boxWidth: 9, boxHeight: 9, padding: 12, font: { size: 11 } } };
    const eurTick = v => U.eur(v, 0);

    // 1. Entrées (une barre) face aux sorties (barres empilées par poste), + courbe
    const parts = this._moneyParts(view);
    const inLabel = view === 'result' ? 'Revenus (ventes + port)' : 'Entrées';
    const inVal = m => view === 'result' ? m.ca + m.shipFee : m.inc;
    let cum = 0;
    const lineData = ms.map(k => { const m = g.M[k]; if (view === 'result') return r2(m.net); cum += m.solde; return r2(cum); });
    const fc = document.getElementById('moneyFlowChart');
    if (fc) this._charts.flow = new Chart(fc, {
      type: 'bar',
      data: { labels, datasets: [
        { type: 'line', label: view === 'result' ? 'Bénéfice net du mois' : 'Solde cumulé', data: lineData, borderColor: textColor, backgroundColor: textColor, borderWidth: 2.5, borderDash: [6, 4], pointRadius: 3, pointBackgroundColor: textColor, fill: false, order: 0 },
        { label: inLabel, data: ms.map(k => r2(inVal(g.M[k]))), backgroundColor: OK_L, stack: 'in', order: 1 }
      ].concat(parts.map(([l, col, f]) => ({ label: l, data: ms.map(k => r2(f(g.M[k]))), backgroundColor: col, stack: 'out', order: 1 }))) },
      options: {
        maintainAspectRatio: false,
        plugins: { legend, tooltip: { callbacks: {
          label: c => c.parsed.y ? ` ${c.dataset.label} : ${U.eur(c.parsed.y)}` : null,
          footer: items => { const k = ms[items[0].dataIndex], m = g.M[k], out = parts.reduce((a, p) => a + p[2](m), 0); return `Sorties : ${U.eur(out)}\nReste : ${U.eur(inVal(m) - out)}`; } } } },
        scales: { x: { stacked: true, ticks: { color: textColor, maxRotation: 60, font: { size: 10 } } }, y: { stacked: true, ticks: { color: textColor, callback: eurTick } } }
      }
    });

    // 2. Cascade : revenus → − chaque poste → bénéfice net (barres flottantes [début, fin], horizontales)
    const rParts = this._moneyParts('result'), rev = T.ca + T.shipFee;
    let lvl = rev;
    const wf = [{ l: 'Revenus', v: [0, rev], col: OK_L, amt: rev }];
    rParts.forEach(([long, col, f, l]) => { const v = f(T); if (Math.abs(v) < 0.005) return; wf.push({ l, long, v: [lvl - v, lvl], col: BAD, amt: -v }); lvl -= v; });
    wf.push({ l: 'Bénéfice net', v: [0, T.net], col: T.net >= 0 ? OK : BAD, amt: T.net, end: true });
    const pct = v => rev ? Math.round(Math.abs(v) / rev * 100) + ' %' : '';
    const wfLabels = {
      id: 'wfLabels',
      afterDatasetsDraw: chart => {
        const { ctx } = chart, meta = chart.getDatasetMeta(0);
        ctx.save(); ctx.fillStyle = textColor; ctx.font = '700 11px Quicksand, sans-serif'; ctx.textBaseline = 'middle';
        meta.data.forEach((bar, i) => { const w = wf[i]; const right = Math.max(bar.x, bar.base); ctx.textAlign = 'left'; ctx.fillText((w.amt < 0 ? '− ' : '') + U.eur(Math.abs(w.amt), 0) + (i && !narrow ? '  ' + pct(w.amt) : ''), right + 6, bar.y); });
        ctx.restore();
      }
    };
    const wc = document.getElementById('moneyWaterfallChart');
    const narrow = !!wc && wc.parentElement.clientWidth < 480;   // téléphone : libellés courts, sans % (la barre reste lisible)
    if (wc) this._charts.wf = new Chart(wc, {
      type: 'bar', plugins: [wfLabels],
      data: { labels: wf.map(w => w.l), datasets: [{ data: wf.map(w => w.v.map(r2)), backgroundColor: wf.map(w => w.col) }] },
      options: {
        indexAxis: 'y', maintainAspectRatio: false, layout: { padding: { right: narrow ? 76 : 90 } },
        plugins: { legend: { display: false }, tooltip: { callbacks: { title: items => wf[items[0].dataIndex].long || wf[items[0].dataIndex].l, label: c => ` ${(wf[c.dataIndex].amt < 0 ? '− ' : '') + U.eur(Math.abs(wf[c.dataIndex].amt))}${c.dataIndex ? ' (' + pct(wf[c.dataIndex].amt) + ' des revenus)' : ''}` } } },
        scales: { x: { beginAtZero: true, ticks: { color: textColor, callback: eurTick, maxTicksLimit: 5 } }, y: { ticks: { color: textColor, font: { size: 11 }, callback(v) { const s = this.getLabelForValue(v), n = narrow ? 13 : 26; return s.length > n ? s.slice(0, n - 1) + '…' : s; } } } }
      }
    });

    // 3. Rentabilité par activité : CA, marge brute, bénéfice net (± avec ton temps), mastication face aux accessoires
    const A = g.act, cats = ["Chiffre d'affaires", 'Marge brute', 'Bénéfice net'].concat(A.acc.labor > 0 ? ['Bénéfice avec ton temps'] : []);
    const vals = x => [x.ca, x.marge, x.net].concat(A.acc.labor > 0 ? [x === A.acc ? x.net + x.labor : x.net] : []).map(r2);
    const ac = document.getElementById('moneyActChart');
    if (ac) this._charts.act = new Chart(ac, {
      type: 'bar',
      data: { labels: cats, datasets: [{ label: 'Mastication', data: vals(A.masti), backgroundColor: C[0] }, { label: 'Accessoires', data: vals(A.acc), backgroundColor: C[1] }] },
      options: { maintainAspectRatio: false, plugins: { legend, tooltip: { callbacks: { label: c => ` ${c.dataset.label} : ${U.eur(c.parsed.y)}` } } },
        scales: { x: { ticks: { color: textColor } }, y: { ticks: { color: textColor, callback: eurTick } } } }
    });

    const sc = document.getElementById('shipChart');
    if (sc && g.ship.nShipped) {
      const sm = ms;
      this._charts.ship = new Chart(sc, {
        type: 'bar',
        data: { labels: sm.map(k => this._monthKeyLabel(k)), datasets: [
          { label: 'Coût payé (transporteur)', data: sm.map(k => r2((g.ship.byMonth[k] || {}).cost || 0)), backgroundColor: BAD },
          { label: 'Port encaissé (clients)', data: sm.map(k => r2((g.ship.byMonth[k] || {}).collected || 0)), backgroundColor: OK_L }] },
        options: { maintainAspectRatio: false, plugins: { legend, tooltip: { callbacks: { label: c => ` ${c.dataset.label} : ${U.eur(c.parsed.y)}`, footer: items => { const m = g.ship.byMonth[sm[items[0].dataIndex]]; return m ? m.n + ' envoi(s)' : ''; } } } },
          scales: { x: { ticks: { color: textColor, maxRotation: 60, font: { size: 10 } } }, y: { beginAtZero: true, ticks: { color: textColor, callback: eurTick } } } }
      });
    }
    this._drawSources(src, textColor);
    this._originPaint(); this.loadOrigins();
    this._drawCoeffTrack(agg, textColor);
  },

  _drawCoeffTrack(agg, textColor) {
    const ctC = document.getElementById('salesCoeffChart'); if (!ctC) return;
    const tl = agg.months || [], t = Paniers._coeffTarget(), C = U.CHART_COLORS, r = (h, c) => c > 0 ? Math.round(h / c * 100) / 100 : null;
    const line = (label, color, data, o = {}) => ({ label, data, borderColor: color, backgroundColor: color, pointBackgroundColor: color, borderWidth: 2.5, pointRadius: 3, pointHoverRadius: 6, spanGaps: true, ...o });
    const sets = [line('Paniers', C[0], tl.map(m => r(m.cbHT, m.cbCost)), { borderWidth: 4, pointRadius: 4 }), line('Toute la mastication', C[4], tl.map(m => r(m.cmHT, m.cmCost)))];
    if (t) sets.push(line('Coeff visé', C[3], tl.map(() => t), { borderDash: [6, 5], pointRadius: 0, borderWidth: 2 }));
    this._charts.coeff = new Chart(ctC, {
      type: 'line', data: { labels: tl.map(m => this._monthKeyLabel(m.key)), datasets: sets },
      options: { maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom', labels: { color: textColor, boxWidth: 9, boxHeight: 9, padding: 14, font: { size: 11 } } }, tooltip: { callbacks: { label: (c) => c.parsed.y == null ? '' : ` ${c.dataset.label} : ${c.parsed.y.toFixed(2).replace('.', ',')}` } } },
        scales: { y: { ticks: { color: textColor, callback: v => Number(v).toFixed(1).replace('.', ',') } }, x: { ticks: { color: textColor, maxRotation: 60, font: { size: 10 } } } } }
    });
  },

  drawSalesCharts(agg) {
    if (typeof Chart === 'undefined') return;
    const dark = Theme.get() === 'dark';
    const textColor = dark ? '#eee3d3' : '#1c2b33';
    Object.values(this._charts).forEach(c => c?.destroy());
    this._charts = {};
    const metric = this._metric();
    const mLabel = metric === 'ca' ? 'CA' : 'Quantité';
    const fmtV = (v) => metric === 'ca' ? U.eur(v) : U.qty(v);

    // Top produits — barres horizontales
    const top = agg.products.slice().sort((a, b) => metric === 'ca' ? b.ca - a.ca : b.qty - a.qty).slice(0, 12);
    const topC = document.getElementById('salesTopChart');
    if (topC && top.length) this._charts.top = new Chart(topC, {
      type: 'bar',
      data: { labels: top.map(p => p.name), datasets: [{ data: top.map(p => metric === 'ca' ? p.ca : p.qty), backgroundColor: U.CHART_COLORS[0] }] },
      options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ' ' + fmtV(c.parsed.x) } } },
        scales: { x: { beginAtZero: true, ticks: { color: textColor, callback: v => metric === 'ca' ? U.eur(v, 0) : v } }, y: { ticks: { color: textColor, font: { size: 11 }, callback(v) { const s = this.getLabelForValue(v); return s.length > 28 ? s.slice(0, 27) + '…' : s; } } } } }
    });

    const buildPie = (id, counts) => {
      const canvas = document.getElementById(id); if (!canvas) return;
      const all = Object.keys(counts).filter(l => counts[l] > 0).sort((a, b) => counts[b] - counts[a]);
      if (!all.length) return;
      const t = U.donutTop(all, all.map(l => counts[l])), labels = t.labels, oth = t.others.length ? labels.length - 1 : -1;
      this._charts[id] = new Chart(canvas, {
        type: 'doughnut',
        plugins: [U.donutCenter(textColor, fmtV, mLabel)],
        data: { labels, datasets: [{ data: U.donutShown(t.data), real: t.data, backgroundColor: U.donutColors(labels.length, oth >= 0) }] },
        options: { maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { color: textColor, font: { size: 11 } } },
          tooltip: { callbacks: { label: (c) => ` ${c.label} : ${fmtV(c.dataset.real[c.dataIndex])}`, afterLabel: (c) => c.dataIndex === oth ? t.others.slice(0, 12).map(l => '  · ' + l + ' : ' + fmtV(counts[l])) : '' } } } }
      });
    };
    buildPie('salesMeatChart', metric === 'ca' ? agg.byMeatCA : agg.byMeatQty);
    const accTypeCounts = {}, accWidthCounts = {};
    Object.entries(agg.accType || {}).forEach(([k, v]) => accTypeCounts[k] = metric === 'ca' ? v.ca : v.qty);
    Object.entries(agg.accWidth || {}).forEach(([k, v]) => accWidthCounts[k] = metric === 'ca' ? v.ca : v.qty);
    buildPie('salesAccTypeChart', accTypeCounts);
    buildPie('salesAccWidthChart', accWidthCounts);

    // Mois par mois, année par année : l'année la plus récente en caramel plein, les précédentes en teintes plus discrètes
    const yc = document.getElementById('salesYearChart');
    const series = this._yearSeries(agg, this.seasonProduct);
    if (yc && series.length) {
      const cols = ['#6fa3c8', '#4fb3a4', '#e6c27a', '#d9976b'].slice(-series.length);
      this._charts.year = new Chart(yc, {
        type: 'bar',
        data: { labels: this._monthLabels, datasets: series.map((s, i) => ({ label: s.label, data: s.data, backgroundColor: cols[i] })) },
        options: { maintainAspectRatio: false, plugins: { legend: { display: series.length > 1, position: 'bottom', labels: { color: textColor, boxWidth: 9, boxHeight: 9, padding: 14, font: { size: 12 } } }, tooltip: { callbacks: { label: (c) => ` ${c.dataset.label} : ${fmtV(c.parsed.y)}` } } },
          scales: { y: { beginAtZero: true, ticks: { color: textColor, callback: v => metric === 'ca' ? U.eur(v, 0) : v } }, x: { ticks: { color: textColor } } } }
      });
    }
  }
};
