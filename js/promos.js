/* ═══════════ PROMOTIONS PLANIFIÉES SUR LE SITE (Antho 2026-12-15) ═══════════
   Antho prépare à l'avance ses semaines promo (« −20 % sur le Bœuf », « −15 % spécial seniors », « gros masticateurs »…) et l'appli
   les pose sur WooCommerce : prix promo + date de début + date de fin sur chaque produit / variante. Le site affiche l'ancien prix barré
   et active / retire la promo tout seul aux bonnes dates.
   · Données : Store.state.promos = [{ id, name, label (texte de la pastille du site, facultatif), pct, from, to, cats: [id catégorie], extra: [id produit OU variante], off: [id article],
       prices: { id article: prix tapé à la main }, lot: { n, dluo } (promo lancée depuis un lot, 2026-12-28),
       lines: [{ id, parent, sku, name, regular, sale }], ts, upd, cancelled, sent: { at, n } }]   (admin seulement)
   · Le relais Supabase (woo-commandes, actions « promos-catalogue » et « promos-envoyer ») lit le site et écrit les prix ; un réveil
     quotidien (supabase_promos_2026-12-15.sql) enchaîne les promos qui se suivent sur les mêmes articles, car WooCommerce n'accepte
     qu'UN prix promo à la fois par article. Règles de calcul : supabase/functions/woo-commandes/promo.ts (mêmes règles ici, testées).
   · Arrondi au centime : la remise appliquée est exactement celle annoncée. Les commandes arrivent avec le prix payé : ventes,
     compta et stats restent justes sans rien faire de plus.
   · Pastille du site (2026-12-15) : avec un « label de pastille » (promo de la semaine), le relais pose aussi sur le produit parent
     _touffu_promo_label / _touffu_promo_pct / _touffu_promo_until, que le thème affiche en pastille bleu nuit (« Semaine du Bœuf −20 % ») ;
     vide = promo ponctuelle, pastille « Promo −X % » caramel. Les métadonnées sont vidées à l'annulation. */
const Promos = {
  draft: null,          // promo en cours de création / modification (page éditeur)
  _cat: null,           // catalogue du site lu par le relais : { cats, items, today, at }
  _loading: false,
  _busy: false,
  _q: '',               // recherche « ajouter un produit »
  _openGroups: {},

  list() { if (!Array.isArray(Store.state.promos)) Store.state.promos = []; return Store.state.promos; },

  /* ---------- calcul (mêmes règles que promo.ts) ---------- */
  prixPromo(regular, pct) {
    const c = Math.round(Number(regular) * 100), p = Number(pct);
    if (!Number.isFinite(c) || c <= 0 || !Number.isFinite(p) || p <= 0 || p >= 100) return 0;
    return Math.max(1, Math.round(c * (100 - p) / 100)) / 100;
  },
  _valid(p) { return !!p && !p.cancelled && /^\d{4}-\d{2}-\d{2}$/.test(p.from || '') && /^\d{4}-\d{2}-\d{2}$/.test(p.to || '') && p.from <= p.to; },
  /* Article → promo à poser maintenant (la moins tardive des promos ni annulées ni terminées) */
  plan(promos, today) {
    const out = new Map();
    (promos || []).forEach(p => {
      if (!this._valid(p) || p.to < today) return;
      (p.lines || []).forEach(l => {
        const id = Number(l.id); if (!(id > 0) || !(Number(l.sale) > 0)) return;
        const cur = out.get(id); if (cur && cur.from <= p.from) return;
        out.set(id, { promo: p.id, from: p.from, to: p.to, sale: Number(l.sale) });
      });
    });
    return out;
  },
  /* Articles de `cand` déjà pris par une autre promo sur des dates qui se chevauchent → Map(id → nom de l'autre promo) */
  overlaps(promos, cand) {
    const out = new Map(); if (!cand) return out;
    const ids = new Set((cand.lines || []).map(l => Number(l.id)));
    (promos || []).forEach(p => {
      if (!this._valid(p) || p.id === cand.id || p.to < cand.from || p.from > cand.to) return;
      (p.lines || []).forEach(l => { const id = Number(l.id); if (ids.has(id) && !out.has(id)) out.set(id, p.name || 'autre promo'); });
    });
    return out;
  },
  status(p, today = U.today()) {
    if (p.cancelled) return { k: 'cancelled', l: 'Annulée', tone: 'info' };
    if (p.to < today) return { k: 'done', l: 'Terminée', tone: 'info' };
    if (p.from > today) return { k: 'next', l: 'Programmée', tone: 'warn' };
    return { k: 'live', l: 'En cours', tone: 'ok' };
  },
  /* Bilan : ventes du site (n° de commande) entre deux dates, sur les SKU de la promo */
  bilan(p, from = p.from, to = p.to) {
    const skus = new Set((p.lines || []).map(l => String(l.sku || '').trim().toUpperCase()).filter(Boolean));
    const t0 = new Date(from + 'T00:00:00').getTime(), t1 = new Date(to + 'T23:59:59').getTime();
    let qty = 0, ca = 0, orders = 0;
    (Store.state.sales || []).forEach(s => {
      if (s.cancelled || !s.wooOrder || !(s.ts >= t0 && s.ts <= t1)) return;
      let hit = false;
      (s.items || []).forEach(it => { if (skus.has(String(it.sku || '').trim().toUpperCase())) { hit = true; qty += U.num(it.qty); ca += U.num(it.price) * U.num(it.qty); } });
      if (hit) orders++;
    });
    return { qty, ca: Math.round(ca * 100) / 100, orders };
  },
  _shift(iso, days) { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + days); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); },
  _days(a, b) { return Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000) + 1; },
  /* Lundi → dimanche de la semaine qui suit `today` (ou de la semaine en cours si week = 0) */
  week(today = U.today(), next = 1) {
    const d = new Date(today + 'T12:00:00'), dow = (d.getDay() + 6) % 7;   // 0 = lundi
    const mon = this._shift(today, -dow + 7 * next);
    return { from: next ? mon : today, to: this._shift(mon, 6) };
  },

  /* ---------- catalogue du site ---------- */
  _isPanier(cats) {   // « Le panier sur mesure » : pris par une promo seulement si on le vise exprès (catégorie Paniers ou ajout à la main), jamais par « Tout accessoires » (2026-12-15)
    const C = this._cat; if (!C) return false;
    return cats.some(id => { for (let c = C.byId.get(id); c; c = C.byId.get(c.parent)) if (/panier/i.test(c.name)) return true; return false; });
  },
  async loadCatalogue(force) {
    if (this._loading || (this._cat && !force)) return;
    if (!Store.sb || !Store.remote) { U.toast('Il faut être connecté à Supabase pour lire les produits du site.', true); return; }
    this._loading = true; App.rerender();
    try {
      const res = await WooCmd._invoke({ action: 'promos-catalogue' });
      if (!res || !res.ok) throw new Error((res && res.error) || 'erreur inconnue');
      const byId = new Map(res.cats.map(c => [c.id, c]));
      this._cat = { cats: res.cats, items: res.items, today: res.today, at: Date.now(), byId, erreurs: res.erreurs || [] };
      this._cat.items = res.items.map(i => ({ ...i, panier: this._isPanier(i.cats) }));
      this._resolve();
      if (res.erreurs && res.erreurs.length) U.toast('Certains produits n’ont pas pu être lus : ' + res.erreurs.slice(0, 2).join(' · '), true);
    } catch (e) { U.toast('Lecture des produits du site impossible : ' + ((e && e.message) || e), true); }
    this._loading = false; App.rerender();
  },
  /* Catégorie et toutes ses sous-catégories */
  _desc(id) {
    const out = new Set([id]); let grew = true;
    while (grew) { grew = false; this._cat.cats.forEach(c => { if (out.has(c.parent) && !out.has(c.id)) { out.add(c.id); grew = true; } }); }
    return out;
  },
  /* Groupes de catégories affichés (une catégorie qui a des sous-catégories = un groupe) */
  groups() {
    const C = this._cat; if (!C) return [];
    const kids = id => C.cats.filter(c => c.parent === id).sort((a, b) => U.sortFr(a.name, b.name));
    const parents = C.cats.filter(c => kids(c.id).length);
    const order = ['type de viande', 'accessoires', 'age', 'resistance', 'gabarit', 'profil', 'type de friandises', 'odeur', 'mastication'];
    const rank = c => { const n = U.normSearch(c.name); const i = order.findIndex(o => n.startsWith(o)); return i < 0 ? 99 : i; };
    const out = parents.sort((a, b) => rank(a) - rank(b) || U.sortFr(a.name, b.name)).map(c => ({ id: c.id, name: c.name, cats: kids(c.id) }));
    const loose = C.cats.filter(c => !c.parent && !kids(c.id).length && c.count && !/non class/i.test(c.name));
    if (loose.length) out.push({ id: 0, name: 'Autres', cats: loose });
    return out;
  },
  /* Articles visés : dans un même groupe, une catégorie OU une autre ; entre groupes, toutes les conditions (ex. Bœuf ET Très Forte). */
  target(d) {
    const C = this._cat; if (!C) return [];
    const sel = new Set(d.cats || []);
    const byGroup = this.groups().map(g => {
      const ids = [g.id, ...g.cats.map(c => c.id)].filter(id => id && sel.has(id));
      if (!ids.length) return null;
      const all = new Set(); ids.forEach(id => this._desc(id).forEach(x => all.add(x)));
      return all;
    }).filter(Boolean);
    const extra = new Set(d.extra || []);
    const panierVise = [...sel].some(id => this._isPanier([id]));   // une catégorie « panier » cochée exprès
    return C.items.filter(i => i.regular > 0 && ((byGroup.length && (!i.panier || panierVise) && byGroup.every(set => i.cats.some(c => set.has(c)))) || extra.has(i.id) || extra.has(i.parent)));
  },

  /* ---------- page ---------- */
  render() {
    if (!window.App || App.role !== 'admin' || App.isViewer) return App.mount(`<div class="view-title"><h1>Promotions</h1></div><section class="card"><p class="muted">Page réservée à l’administrateur.</p></section>`);
    if (this.draft) return this.renderEditor();
    const today = U.today(), all = this.list().slice();
    const st = p => this.status(p, today).k, rankSt = { live: 0, next: 1, done: 2, cancelled: 3 };
    all.sort((a, b) => rankSt[st(a)] - rankSt[st(b)] || (st(a) === 'done' || st(a) === 'cancelled' ? b.to.localeCompare(a.to) : a.from.localeCompare(b.from)));
    const live = all.filter(p => st(p) === 'live'), next = all.filter(p => st(p) === 'next');
    const plan = this.plan(all, today);
    const card = p => this.card(p, today, plan);
    const old = all.filter(p => st(p) === 'done' || st(p) === 'cancelled');
    App.mount(`<div class="view-title"><h1>Promotions</h1><span class="sub">prix promo programmés sur le site, semaine par semaine</span></div>
      <div class="toolbar promo-bar">
        <button class="btn-ghost" onclick="Promos.send()" ${this._busy ? 'disabled' : ''}>${U.icon('refresh-cw')} ${this._busy ? 'Envoi…' : 'Renvoyer au site'}</button>
        ${U.info('L’appli pose sur chaque article du site un prix promo avec sa date de début et de fin : le site affiche l’ancien prix barré et retire la promo tout seul à la fin. WooCommerce n’accepte qu’une promo à la fois par article : si deux promos se suivent, la deuxième part sur le site quand la première est finie (réveil automatique chaque nuit). « Renvoyer au site » remet tout d’aplomb à la main.')}
      </div>
      <div class="grid c3 promo-kpis">
        <div class="kpi ${live.length ? 'good' : ''}"><div class="kpi-head"><span class="kpi-ico">${U.icon('tag')}</span><span class="l">En cours</span></div><div class="v num">${live.length}</div><div class="kpi-foot"><span class="muted">${live.length ? U.esc(live.map(p => p.name).join(' · ')) : 'aucune promo en ce moment'}</span></div></div>
        <div class="kpi"><div class="kpi-head"><span class="kpi-ico">${U.icon('calendar')}</span><span class="l">Programmées</span></div><div class="v num">${next.length}</div><div class="kpi-foot"><span class="muted">${next.length ? 'prochaine le ' + U.frDate(next[0].from) : 'rien de prévu'}</span></div></div>
        <div class="kpi"><div class="kpi-head"><span class="kpi-ico">${U.icon('shopping-bag')}</span><span class="l">Articles en promo sur le site</span></div><div class="v num">${[...plan.values()].filter(v => v.from <= today).length}</div><div class="kpi-foot"><span class="muted">variantes au prix promo aujourd’hui</span></div></div>
      </div>
      <h2 class="promo-h">Lancer une promo</h2>
      <div class="promo-ways">${[
        ['beef', 'Par type de viande', 'Tout le bœuf, tout le poisson… ou par âge, résistance, gabarit.', "Promos.create('cats')"],
        ['package', 'Un produit entier', 'Toutes ses variantes d’un coup, avec la même remise.', "Promos.create('prod')"],
        ['hourglass', 'Un lot à date courte', 'Quelques sachets en anti-gaspi, ou une seule variante.', "document.getElementById('gaspiLots').scrollIntoView({behavior:'smooth'})"]
      ].map(([i, t, d, js]) => `<button type="button" class="card promo-way" onclick="${js}">${U.icon(i)}<span><b>${t}</b><span class="muted">${d}</span></span></button>`).join('')}</div>
      <h2 class="promo-h">En cours et programmées</h2>
      ${live.length + next.length ? `<div class="promo-list">${live.concat(next).map(card).join('')}</div>`
        : `<section class="card promo-empty"><p>${U.icon('sparkles')} Aucune promo prévue pour le moment.</p></section>`}
      ${Gaspi.sections()}
      ${old.length ? `<section class="card mt"><header class="card-head"><div><h2>Promos passées <span class="badge info">${old.length}</span></h2><p class="muted help mb0">Bilan = ventes du site sur les articles de la promo pendant la période, comparées à la même durée juste avant.</p></div></header>
        ${U.fold('promoOld', old.length, `<div class="promo-list">${old.map(card).join('')}</div>`, { limit: 4, unit: 'promos' })}</section>` : ''}
      ${Gaspi.oldSection()}`);
    this._autoSend();
    Gaspi.tick();
  },
  card(p, today, plan) {
    const s = this.status(p, today), n = (p.lines || []).length;
    const queued = s.k === 'next' || s.k === 'live' ? (p.lines || []).filter(l => { const v = plan.get(Number(l.id)); return v && v.promo !== p.id; }).length : 0;
    const days = this._days(p.from, p.to);
    const b = s.k === 'done' || s.k === 'live' ? this.bilan(p) : null;
    const prev = b ? this.bilan(p, this._shift(p.from, -days), this._shift(p.from, -1)) : null;
    const delta = b && prev && prev.ca > 0 ? Math.round((b.ca - prev.ca) / prev.ca * 100) : null;
    const catNames = (p.catNames || []).join(' · ');
    return `<article class="card promo-card st-${s.k}">
      <div class="promo-pct num">−${this.pctOf(p)} %</div>
      <div class="promo-main">
        <div class="promo-top"><b class="promo-name">${U.esc(p.name)}</b><span class="badge ${s.tone}">${s.l}</span>${p.label ? `<span class="badge promo-pastille" title="Texte de la pastille sur le site">${U.icon('tag')} ${U.esc(p.label)}</span>` : ''}</div>
        <div class="muted">${U.icon('calendar')} du ${U.frDate(p.from)} au ${U.frDate(p.to)} · ${days} jour${days > 1 ? 's' : ''} · ${n} article${n > 1 ? 's' : ''}</div>
        ${n === 1 ? `<div class="promo-cats">${U.esc(p.lines[0].name)} · <s>${U.eur(p.lines[0].regular)}</s> <b class="num">${U.eur(p.lines[0].sale)}</b></div>` : ''}
        ${p.lot ? `<div class="promo-cats">Pour écouler le lot ${U.esc(p.lot.n || 'sans n°')}${p.lot.dluo ? ` (DLUO ${U.frDate(p.lot.dluo)})` : ''}</div>` : ''}
        ${catNames ? `<div class="promo-cats">${U.esc(catNames)}</div>` : ''}
        ${queued ? `<div class="promo-note">${U.icon('hourglass')} ${queued} article${queued > 1 ? 's' : ''} encore pris par une promo précédente : ${queued > 1 ? 'ils partiront' : 'il partira'} sur le site à la fin de celle-ci.</div>` : ''}
        ${b ? `<div class="promo-bilan sensitive">${U.icon('chart-column')} ${b.orders} commande${b.orders > 1 ? 's' : ''} · ${U.qty(b.qty)} article${b.qty > 1 ? 's' : ''} · <b>${U.eur(b.ca)}</b>${delta !== null ? ` <span class="delta ${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '↗ +' : '↘ '}${delta} %</span> <span class="muted">vs ${days} j avant</span>` : prev ? ` <span class="muted">(aucune vente de ces articles les ${days} j avant)</span>` : ''}</div>` : ''}
        ${p.sent && p.sent.at ? `<div class="muted promo-sent">Envoyée au site ${Notif._ago(p.sent.at)}</div>` : ''}
      </div>
      <div class="promo-actions">
        ${s.k === 'next' || s.k === 'live' ? `<button class="btn-ghost btn-sm" onclick="Promos.edit('${p.id}')">${U.icon('pencil')} Modifier</button>` : ''}
        <button class="btn-ghost btn-sm" onclick="Promos.duplicate('${p.id}')" title="Même promo, une semaine plus tard">${U.icon('files')} Refaire</button>
        ${s.k === 'next' || s.k === 'live' ? `<button class="btn-ghost btn-sm" onclick="Promos.cancel('${p.id}')">${U.icon('ban')} Annuler</button>` : `<button class="btn-ghost btn-sm" onclick="Promos.remove('${p.id}')">${U.icon('trash-2')} Supprimer</button>`}
      </div></article>`;
  },

  /* Remise à afficher : celle de la promo, ou la plus forte quand des prix ont été tapés à la main (même règle que promo.ts) */
  pctOf(p) {
    const pr = p.prices || {}, ls = p.lines || [], pct = Math.round(U.num(p.pct));
    if (!ls.some(l => pr[l.id] !== undefined)) return pct;
    return Math.max(...ls.map(l => pr[l.id] !== undefined && l.regular > 0 ? Math.round((1 - l.sale / l.regular) * 100) : pct));
  },

  /* ---------- éditeur ---------- */
  /* Promo sur UNE variante, lancée depuis un lot (gaspi.js). L'article du site est retrouvé par son SKU dès que le catalogue est lu. */
  startVariant({ sku, name, pct, price, ref, lot, whole }) {
    const today = U.today();
    this.draft = { id: '', name, label: '', pct: Math.max(1, Math.min(90, pct || 20)), from: today, to: this._shift(today, 13), cats: [], extra: [], off: [], prices: {}, lot, way: 'prod', want: { sku: String(sku).trim().toUpperCase(), price, ref, whole } };
    this._q = '';
    if (App.current !== 'promos') App.go('promos');
    this._resolve(); this.loadCatalogue(); App.rerender(); window.scrollTo(0, 0);
  },
  _resolve() {
    const d = this.draft; if (!d || !d.want || !this._cat) return;
    const w = d.want, it = this._cat.items.find(i => String(i.sku || '').trim().toUpperCase() === w.sku);
    delete d.want;
    if (!it) { U.toast(`Le SKU ${w.sku} n’existe pas sur le site : cherche l’article à la main.`, true); return; }
    if (w.whole) { d.extra = [it.parent || it.id]; return; }   // toutes les variantes, à la remise choisie
    d.extra = [it.id];
    if (w.price > 0 && w.price < it.regular && this.prixPromo(it.regular, d.pct) !== w.price) d.prices = { [it.id]: w.price };
  },
  /* way : 'cats' = par catégories du site (type de viande ouvert d'office), 'prod' = un produit entier (choix du produit en premier) */
  create(way = 'cats') {
    const w = this.week();
    this.draft = { id: '', name: '', label: '', pct: 20, from: w.from, to: w.to, cats: [], extra: [], off: [], prices: {}, way };
    this._q = ''; this.loadCatalogue(); App.rerender(); window.scrollTo(0, 0);
  },
  edit(id) {
    const p = this.list().find(x => x.id === id); if (!p) return;
    this.draft = JSON.parse(JSON.stringify({ id: p.id, name: p.name, label: p.label || '', pct: p.pct, from: p.from, to: p.to, cats: p.cats || [], extra: p.extra || [], off: p.off || [], prices: p.prices || {}, lot: p.lot }));
    this._q = ''; this.loadCatalogue(); App.rerender(); window.scrollTo(0, 0);
  },
  duplicate(id) {
    const p = this.list().find(x => x.id === id); if (!p) return;
    const len = this._days(p.from, p.to), today = U.today();
    let from = this._shift(p.from, 7); while (from < today) from = this._shift(from, 7);
    this.draft = JSON.parse(JSON.stringify({ id: '', name: p.name, label: p.label || '', pct: p.pct, from, to: this._shift(from, len - 1), cats: p.cats || [], extra: p.extra || [], off: p.off || [], prices: p.prices || {} }));
    this._q = ''; this.loadCatalogue(); App.rerender(); window.scrollTo(0, 0);
  },
  close() { this.draft = null; App.rerender(); },
  set(k, v) {
    const d = this.draft; if (!d) return;
    if (k === 'pct') v = Math.max(0, Math.min(90, Math.round(U.num(v))));
    d[k] = v;
    if (k === 'pct') d.prices = {};   // nouvelle remise = tous les prix recalculés
    if (k === 'from' && d.to < v) d.to = v;
    App.rerender();
    if (k === 'name') U.refocus('promo_name');
    if (k === 'label') U.refocus('promo_label');
  },
  quick(kind) {
    const d = this.draft, today = U.today();
    const w = kind === 'this' ? this.week(today, 0) : this.week(today, 1);
    if (kind === 'weekend') { const t = this.week(today, 0); const sat = this._shift(t.to, -1); d.from = sat < today ? this._shift(sat, 7) : sat; d.to = this._shift(d.from, 1); }
    else { d.from = w.from; d.to = w.to; }
    App.rerender();
  },
  toggleCat(id) { const d = this.draft, s = new Set(d.cats); s.has(id) ? s.delete(id) : s.add(id); d.cats = [...s]; App.rerender(); },
  toggleItem(id, on) { const d = this.draft, s = new Set(d.off); on ? s.delete(id) : s.add(id); d.off = [...s]; App.rerender(); },
  toggleProduct(pid, on) {
    const d = this.draft, s = new Set(d.off);
    this.target(d).filter(i => (i.parent || i.id) === pid).forEach(i => { on ? s.delete(i.id) : s.add(i.id); });
    d.off = [...s]; App.rerender();
  },
  addExtra(id) { const d = this.draft; if (!d.extra.includes(id)) d.extra.push(id); d.off = d.off.filter(x => x !== id); this._q = ''; App.rerender(); },
  removeExtra(id) { const d = this.draft; d.extra = d.extra.filter(x => x !== id); App.rerender(); },
  /* Prix promo tapé à la main pour un article (vide = retour à la remise de la promo) */
  setPrice(id, v) {
    const d = this.draft, it = this._cat && this._cat.items.find(i => i.id === id); if (!d || !it) return;
    const n = Math.round(U.num(v) * 100) / 100; d.prices = d.prices || {};
    if (String(v).trim() && !(n > 0 && n < it.regular)) U.toast(`Le prix promo doit être entre 0,01 € et ${U.eur(it.regular)}.`, true);
    else if (!String(v).trim() || n === this.prixPromo(it.regular, d.pct)) delete d.prices[id];
    else d.prices[id] = n;
    App.rerender();
  },
  _isMeat(name) { return U.normSearch(name).startsWith('type de viande'); },
  setQ(v) { this._q = v; App.rerender(); U.refocus('promo_q'); },
  /* Lignes de la promo en cours d'édition : article, prix normal, prix promo, et pourquoi il ne part pas (chevauchement) */
  rows(d) {
    const items = this.target(d), off = new Set(d.off || []);
    const lines = items.map(i => ({ id: i.id, parent: i.parent, sku: i.sku, name: i.name, regular: i.regular, sale: (d.prices || {})[i.id] || this.prixPromo(i.regular, d.pct) }));
    const ov = this.overlaps(this.list(), { ...d, lines });
    return lines.map(l => ({ ...l, on: !off.has(l.id) && !ov.has(l.id) && l.sale > 0, taken: ov.get(l.id) || '', item: items.find(i => i.id === l.id) }));
  },
  renderEditor() {
    const d = this.draft, C = this._cat, today = U.today();
    const head = `<div class="view-title"><h1>${d.id ? 'Modifier la promo' : 'Nouvelle promo'}</h1><span class="sub">prix promo posé sur le site, avec ses dates</span></div>`;
    const form = `<section class="card promo-form">
      <div class="grid c3">
        <div class="fg"><label>Nom de la promo</label><input id="promo_name" value="${U.esc(d.name)}" placeholder="Semaine du Bœuf, Spécial seniors…" autocomplete="off" oninput="Promos.draft.name=this.value"></div>
        <div class="fg"><label>Remise</label><div class="promo-pct-in"><span>−</span><input type="number" inputmode="numeric" min="1" max="90" step="1" value="${d.pct}" onchange="Promos.set('pct',this.value)"><span>%</span></div></div>
        <div class="fg"><label>Dates (incluses)</label><div class="promo-dates"><input type="date" value="${d.from}" min="${today}" onchange="Promos.set('from',this.value)"><span>→</span><input type="date" value="${d.to}" min="${d.from}" onchange="Promos.set('to',this.value)"></div></div>
      </div>
      <div class="fg mt promo-label"><label>Label de pastille <span class="muted">(facultatif)</span> ${U.info('Promo de la semaine : ce texte remplace « Promo » sur la pastille du site, en bleu nuit (ex. « Semaine du Bœuf −20 % »). Laisse vide pour une promo ponctuelle : pastille « Promo −X % » caramel. Il disparaît du site tout seul à la fin de la promo, ou dès que tu l’annules.')}</label>
        <input id="promo_label" value="${U.esc(d.label || '')}" maxlength="60" placeholder="Semaine du Bœuf, Promo de la semaine…" autocomplete="off" oninput="Promos.draft.label=this.value"></div>
      <div class="promo-quick">${U.seg([{ l: 'Cette semaine', js: "Promos.quick('this')", on: (() => { const w = this.week(today, 0); return d.from === w.from && d.to === w.to; })() }, { l: 'Semaine prochaine', js: "Promos.quick('next')", on: (() => { const w = this.week(today, 1); return d.from === w.from && d.to === w.to; })() }, { l: 'Le week-end', js: "Promos.quick('weekend')", on: this._days(d.from, d.to) === 2 && new Date(d.from + 'T12:00:00').getDay() === 6 }], { sm: true, wrap: true, label: 'Dates rapides' })}</div></section>`;
    if (!C) return App.mount(`${head}${form}<section class="card mt"><p class="muted">${this._loading ? `${U.icon('refresh-cw')} Lecture des produits du site…` : `Les produits du site n’ont pas pu être lus. <button class="btn-ghost btn-sm" onclick="Promos.loadCatalogue(true)">Réessayer</button>`}</p></section>
      <div class="toolbar mt"><button class="btn-ghost" onclick="Promos.close()">Retour</button></div>`);
    const sel = new Set(d.cats);
    const groups = this.groups().map(g => {
      const nSel = g.cats.filter(c => sel.has(c.id)).length + (sel.has(g.id) ? 1 : 0);
      const chips = (g.id ? [{ id: g.id, name: 'Tout ' + g.name.toLowerCase() }] : []).concat(g.cats).map(c => `<button type="button" class="promo-chip${sel.has(c.id) ? ' on' : ''}" aria-pressed="${sel.has(c.id)}" onclick="Promos.toggleCat(${c.id})">${U.esc(c.name)}</button>`).join('');
      return `<details class="promo-group" ${nSel || (this._openGroups[g.name] ?? (d.way === 'cats' && this._isMeat(g.name))) ? 'open' : ''} ontoggle="Promos._openGroups['${U.esc(g.name).replace(/'/g, '')}']=this.open"><summary><b>${U.esc(g.name)}</b>${nSel ? ` <span class="badge ok">${nSel}</span>` : ''}</summary><div class="promo-chips">${chips}</div></details>`;
    }).join('');
    const rows = this.rows(d), on = rows.filter(r => r.on);
    // Ajout d'un produit précis (en plus des catégories)
    const q = U.normSearch(this._q || ''), byProd = new Map();
    C.items.forEach(i => { const k = i.parent || i.id; if (!byProd.has(k)) byProd.set(k, { id: k, name: i.name.split(' — ')[0], n: 0 }); byProd.get(k).n++; });
    // La recherche propose le produit entier, puis chacune de ses variantes (nom, grammage ou SKU)
    const words = q.split(' ').filter(Boolean), match = t => words.every(w => t.includes(w));
    const picks = [...byProd.values()].map(p => ({ id: p.id, name: p.name, all: p.n > 1 }));
    C.items.forEach(i => { if (i.parent) picks.push({ id: i.id, name: i.name, sku: i.sku }); });
    const hits = q ? picks.filter(p => match(U.normSearch(p.name + ' ' + (p.sku || '')))).slice(0, 12) : [];
    const extraNames = (d.extra || []).map(id => picks.find(p => p.id === id)).filter(Boolean);
    const whole = [...byProd.values()].sort((a, b) => U.sortFr(a.name, b.name));
    const picker = `<div class="grid c2${d.way === 'prod' ? '' : ' mt'}"><div class="fg"><label>Un produit entier</label><select id="promo_prod" onchange="if(this.value)Promos.addExtra(+this.value)"><option value="">Choisir un produit…</option>${whole.map(p => `<option value="${p.id}" ${(d.extra || []).includes(p.id) ? 'disabled' : ''}>${U.esc(p.name)}${p.n > 1 ? ` (${p.n} variantes)` : ''}</option>`).join('')}</select></div>
        <div class="fg"><label>Ou chercher un produit, une variante</label><input id="promo_q" value="${U.esc(this._q)}" placeholder="Sprats 100g, oreille de bœuf, SKU…" autocomplete="off" oninput="Promos.setQ(this.value)">
          ${hits.length ? `<div class="promo-hits">${hits.map(h => `<button type="button" class="wl-row" onclick="Promos.addExtra(${h.id})"><span>${U.icon('plus')} ${U.esc(h.name)}${h.all ? ' <span class="muted">toutes les variantes</span>' : ''}</span>${h.sku ? `<span class="muted num">${U.esc(h.sku)}</span>` : ''}</button>`).join('')}</div>` : ''}</div></div>
        ${extraNames.length ? `<div class="promo-chips mt">${extraNames.map(p => `<button type="button" class="promo-chip on" onclick="Promos.removeExtra(${p.id})" title="Retirer">${U.esc(p.name)} ${U.icon('x')}</button>`).join('')}</div>` : ''}`;
    const priceCell = r => `<input class="promo-price num${(d.prices || {})[r.id] ? ' own' : ''}" type="number" inputmode="decimal" min="0.01" step="0.01" value="${r.sale ? r.sale.toFixed(2) : ''}" ${r.on ? '' : 'disabled'} aria-label="Prix promo de ${U.esc(r.name)}" onchange="Promos.setPrice(${r.id},this.value)">`;
    // Aperçu groupé par produit
    const prods = new Map();
    rows.forEach(r => { const k = r.parent || r.id; if (!prods.has(k)) prods.set(k, { id: k, name: r.name.split(' — ')[0], rows: [] }); prods.get(k).rows.push(r); });
    const badges = r => `${r.taken ? ` <span class="badge warn">déjà dans « ${U.esc(r.taken)} »</span>` : ''}${r.item && r.item.sale && !r.taken ? ` <span class="badge info" title="Prix promo actuellement sur le site">promo sur le site : ${U.eur(r.item.sale)}</span>` : ''}`;
    const preview = [...prods.values()].sort((a, b) => U.sortFr(a.name, b.name)).map(p => {
      if (p.rows.length === 1 && !p.rows[0].parent) { const r = p.rows[0];   // produit simple : une seule ligne
        return `<tbody class="promo-prod"><tr class="promo-prod-head${r.on ? '' : ' off'}"><td><label class="promo-row"><input type="checkbox" ${r.on ? 'checked' : ''} ${r.taken ? 'disabled' : ''} onchange="Promos.toggleItem(${r.id},this.checked)"><span><b>${U.esc(r.name)}</b>${r.sku ? ` <span class="muted">${U.esc(r.sku)}</span>` : ''}</span></label>${badges(r)}</td>
          <td class="num"><s class="muted">${U.eur(r.regular)}</s></td><td class="num">${priceCell(r)}</td></tr></tbody>`; }
      const allOn = p.rows.every(r => r.on), anyOn = p.rows.some(r => r.on);
      const sub = p.rows.map(r => `<tr class="${r.on ? '' : 'off'}"><td><label class="promo-row"><input type="checkbox" ${r.on ? 'checked' : ''} ${r.taken ? 'disabled' : ''} onchange="Promos.toggleItem(${r.id},this.checked)"><span>${U.esc(r.parent ? (r.name.split(' — ')[1] || 'variante') : r.name)}${r.sku ? ` <span class="muted">${U.esc(r.sku)}</span>` : ''}</span></label>
          ${badges(r)}</td>
        <td class="num"><s class="muted">${U.eur(r.regular)}</s></td><td class="num">${priceCell(r)}</td></tr>`).join('');
      return `<tbody class="promo-prod"><tr class="promo-prod-head"><td colspan="3"><label class="promo-row"><input type="checkbox" ${allOn ? 'checked' : ''} ${anyOn && !allOn ? 'data-mixed="1"' : ''} onchange="Promos.toggleProduct(${p.id},this.checked)"><b>${U.esc(p.name)}</b></label></td></tr>${sub}</tbody>`;
    }).join('');
    const ca = on.reduce((a, r) => a + r.regular, 0), cb = on.reduce((a, r) => a + r.sale, 0);
    App.mount(`${head}${form}
      <section class="card mt"><header class="card-head"><div><h2>Ce qui est en promo</h2><p class="muted help mb0">Choisis une ou plusieurs catégories du site. Dans un même groupe, c’est l’une <b>ou</b> l’autre (Bœuf ou Agneau) ; entre deux groupes, il faut les deux (Bœuf <b>et</b> Très Forte). « Le panier sur mesure » n’est pris que si tu le choisis exprès (catégorie Paniers ou « Un produit entier »), jamais par « Tout accessoires ».</p></div>
        <button class="btn-ghost btn-sm" onclick="Promos.loadCatalogue(true)" title="Relire les produits et les prix du site">${U.icon('refresh-cw')} Relire le site</button></header>
        ${d.way === 'prod' ? picker + `<details class="promo-group mt" ${d.cats.length ? 'open' : ''}><summary><b>Ou par catégories du site</b></summary><div class="promo-groups promo-in">${groups}</div></details>` : `<div class="promo-groups">${groups}</div>` + picker}
      </section>
      <section class="card mt"><header class="card-head"><div><h2>Aperçu des prix <span class="badge ${on.length ? 'ok' : 'info'}">${on.length} article${on.length > 1 ? 's' : ''}</span></h2>
        <p class="muted help mb0">Prix arrondi au centime : la remise est exactement de ${d.pct} %. Tu peux taper un autre prix sur une ligne, ou décocher ce qui ne doit pas être en promo.</p>${d.lot ? `<p class="promo-note mb0">${U.icon('hourglass')} Pour écouler le lot ${U.esc(d.lot.n || 'sans n°')}. Le site ne connaît pas les lots : le prix baisse pour tous les lots des articles cochés.</p>` : ''}</div></header>
        ${rows.length ? `<div class="table-wrap promo-table"><table class="keep-table"><thead><tr><th>Article</th><th class="num">Prix normal</th><th class="num">Prix promo</th></tr></thead>${preview}</table></div>`
          : `<p class="muted">Choisis au moins une catégorie ou un produit.</p>`}
      </section>
      <div class="toolbar promo-save">
        <button class="btn-cta" onclick="Promos.save()" ${on.length && !this._busy ? '' : 'disabled'}>${U.icon('save')} ${this._busy ? 'Envoi…' : (d.id ? 'Enregistrer et envoyer au site' : 'Programmer sur le site')}</button>
        <button class="btn-ghost" onclick="Promos.close()">Annuler</button>
        ${on.length ? `<span class="muted">${on.length} article${on.length > 1 ? 's' : ''}, du ${U.frDate(d.from)} au ${U.frDate(d.to)}${ca ? ` · un exemplaire de chaque : ${U.eur(cb)} au lieu de ${U.eur(ca)}` : ''}</span>` : ''}
      </div>`);
    document.querySelectorAll('#main input[data-mixed]').forEach(i => { i.indeterminate = true; });
  },
  _catNames(d) {
    const C = this._cat; if (!C) return [];
    return (d.cats || []).map(id => C.byId.get(id)).filter(Boolean).map(c => c.name);
  },
  async save() {
    const d = this.draft; if (!d || this._busy) return;
    const name = String(d.name || '').trim();
    if (!name) { U.toast('Donne un nom à la promo (il te servira aussi pour tes posts).', true); U.refocus('promo_name'); return; }
    if (!(d.pct >= 1 && d.pct <= 90)) { U.toast('La remise doit être entre 1 et 90 %.', true); return; }
    if (!d.from || !d.to || d.from > d.to) { U.toast('Vérifie les dates : la fin doit être après le début.', true); return; }
    if (d.to < U.today()) { U.toast('Cette période est déjà passée.', true); return; }
    const rows = this.rows(d), lines = rows.filter(r => r.on).map(r => ({ id: r.id, parent: r.parent || 0, sku: r.sku || '', name: r.name, regular: r.regular, sale: r.sale }));
    if (!lines.length) { U.toast('Aucun article dans cette promo.', true); return; }
    const prev = d.id ? this.list().find(x => x.id === d.id) : null;
    const keep = new Set(lines.map(l => l.id));
    const retirer = prev ? (prev.lines || []).filter(l => !keep.has(Number(l.id))).map(l => ({ id: l.id, parent: l.parent, sale: l.sale })) : [];
    const p = prev || { id: U.uid(), ts: Date.now() };
    const prices = {}; lines.forEach(l => { if ((d.prices || {})[l.id]) prices[l.id] = l.sale; });
    const label = String(d.label || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    Object.assign(p, { name, label, pct: d.pct, from: d.from, to: d.to, cats: d.cats.slice(), extra: d.extra.slice(), off: d.off.slice(), catNames: this._catNames(d), lines, prices, upd: Date.now() });
    if (d.lot) p.lot = d.lot;
    if (!prev) this.list().push(p);
    Store.save('promos');
    this.draft = null;
    await this.send(retirer, p.id);
  },
  async cancel(id) {
    const p = this.list().find(x => x.id === id); if (!p) return;
    const live = this.status(p).k === 'live';
    if (!await U.confirm(`Annuler « ${p.name} » ?\n\n${live ? 'Les articles reviennent tout de suite à leur prix normal sur le site.' : 'Elle ne partira pas sur le site.'}`, { okLabel: 'Annuler la promo' })) return;
    p.cancelled = true; p.upd = Date.now();
    Store.save('promos');
    await this.send((p.lines || []).map(l => ({ id: l.id, parent: l.parent, sale: l.sale })), p.id);
  },
  async remove(id) {
    const p = this.list().find(x => x.id === id); if (!p) return;
    if (!await U.confirm(`Supprimer « ${p.name} » de la liste ? Le site n’est pas touché (la promo est déjà finie).`, { okLabel: 'Supprimer' })) return;
    Store.state.promos = this.list().filter(x => x.id !== id);
    Store.save('promos'); App.rerender();
  },
  /* Attend que les promos soient enregistrées dans Supabase (le relais les lit là-bas) */
  async _flushed() {
    for (let i = 0; i < 60; i++) {
      if (Store._dirty && Store._dirty.has('promos')) await Store.flush();
      if (!(Store._dirty && Store._dirty.has('promos')) && !Store._flushing) return true;
      await new Promise(r => setTimeout(r, 250));
    }
    return false;
  },
  /* Envoi au site : le relais relit toutes les promos et pose le bon prix sur chaque article (retirer = articles sortis d'une promo) */
  async send(retirer = [], promoId = '') {
    if (!Store.sb || !Store.remote) { U.toast('Promo enregistrée dans l’appli. Connecte-toi à Supabase pour l’envoyer au site.', true); App.rerender(); return; }
    this._busy = true; App.rerender();
    let res;
    try {
      if (!await this._flushed()) throw new Error('enregistrement des promos pas encore terminé, réessaie dans un instant');
      res = await WooCmd._invoke({ action: 'promos-envoyer', retirer });
    } catch (e) { res = { ok: false, error: String((e && e.message) || e) }; }
    this._busy = false;
    if (res && res.ok) {
      const errs = (res.erreurs || []).length, pa = res.pastilles || {}, npa = (pa.posees || 0) + (pa.effacees || 0);
      if (promoId) { const p = this.list().find(x => x.id === promoId); if (p) { p.sent = { at: Date.now(), n: res.ecrits }; Store.save('promos'); } }
      try { localStorage.setItem('touffu_promoSent', U.today()); } catch (e) {}
      U.toast(errs ? `Site mis à jour en partie : ${errs} erreur(s) (${U.esc(res.erreurs[0])}).` : res.poses + res.effaces ? `Site à jour : ${res.poses} prix promo posé(s)${res.effaces ? `, ${res.effaces} remis au prix normal` : ''}${npa ? `, pastille mise à jour sur ${npa} produit(s)` : ''}.` : npa ? `Site à jour : pastille mise à jour sur ${npa} produit(s).` : 'Le site était déjà à jour.', !!errs);
    } else U.toast('Envoi au site impossible : ' + ((res && res.error) || 'erreur inconnue') + '. La promo est enregistrée : réessaie avec « Renvoyer au site ».', true);
    App.rerender();
  },
  /* Filet de sécurité du réveil de la nuit : à la première ouverture de la page dans la journée, on renvoie au site si une promo
     commence ou finit aujourd'hui ou hier (enchaînement de deux promos sur les mêmes articles). */
  _autoSend() {
    if (this._busy || !Store.remote || !window.App || App.role !== 'admin') return;
    let last = ''; try { last = localStorage.getItem('touffu_promoSent') || ''; } catch (e) {}
    const today = U.today(), yest = this._shift(today, -1);
    if (last === today) return;
    const due = this.list().some(p => this._valid(p) && (p.from === today || p.from === yest || p.to === yest));
    if (!due) return;
    try { localStorage.setItem('touffu_promoSent', today); } catch (e) {}
    setTimeout(() => this.send(), 300);
  }
};
