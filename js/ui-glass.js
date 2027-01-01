/* ═══════════ Habillage « verre » : graphiques animés, compteurs, cloche de notifications (2026-12-09) ═══════════
   Voir DESIGN.md. Ce fichier ne calcule aucun chiffre métier : il lit l'état (Store, App, Ag) et l'affiche.
   - Fx    : réglages communs de Chart.js (police, grilles discrètes, infobulles, courbes lissées en dégradé, animations)
             + compteurs des cartes chiffres + cascade d'arrivée sur une page.
   - Notif : la cloche de la barre du haut. Commandes du site en attente (paniers liés à WooCommerce), commandes annulées
             sur le site, stock bas, DLUO proches, tâches d'agenda en retard. Une pastille compte ce qui n'a pas encore été vu. */
const Fx = {
  reduced() { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); },

  /* Réglages Chart.js communs : appelés au démarrage et à chaque changement de thème (App.rerender) */
  chartDefaults() {
    if (typeof Chart === 'undefined') return;
    const dark = Theme.get() === 'dark', D = Chart.defaults;
    D.font.family = "'Quicksand', sans-serif";
    D.font.weight = 600;
    D.color = dark ? '#b7c6cf' : '#5c6a78';
    D.borderColor = dark ? 'rgba(255,255,255,.07)' : 'rgba(19,51,64,.08)';
    D.animation.duration = this.reduced() ? 0 : 1000;
    D.animation.easing = 'easeOutQuart';
    D.elements.bar.borderRadius = 8;
    D.elements.bar.borderSkipped = false;
    D.elements.line.tension = 0.38;
    D.elements.line.borderWidth = 3;
    D.elements.point.radius = 0;
    D.elements.point.hoverRadius = 6;
    D.elements.point.hitRadius = 14;
    D.elements.arc.borderRadius = 6;
    D.interaction = { mode: 'index', intersect: false };
    const t = D.plugins.tooltip;
    t.backgroundColor = dark ? 'rgba(242,230,216,.96)' : 'rgba(19,51,64,.94)';
    t.titleColor = t.bodyColor = dark ? '#133340' : '#fff';
    t.padding = 10; t.cornerRadius = 14; t.boxPadding = 5; t.displayColors = true; t.usePointStyle = true;
    t.titleFont = { weight: 700 }; t.bodyFont = { weight: 600 };
    D.plugins.legend.labels.usePointStyle = true;
    D.plugins.legend.labels.pointStyle = 'circle';
    if (D.scale && D.scale.grid) { D.scale.grid.drawTicks = false; }
    if (D.scale && D.scale.border) D.scale.border.display = false;
    if (!this._plug) {
      this._plug = true;
      /* Style commun de TOUS les graphiques (Antho 2026-12-09 : camemberts et barres « obsolètes » à côté du verre) :
         - anneaux fins, parts séparées par un vide, coins arrondis, légère ombre, légende avec le % de chaque part ;
         - barres en dégradé de leur couleur (plein → translucide), coins arrondis, épaisseur limitée, sans grille verticale. */
      Chart.register({
        id: 'touffuStyle',
        beforeUpdate(chart) {
          const type = chart.config.type, o = chart.options;
          if (type === 'doughnut' || type === 'pie') {
            o.cutout = '72%';
            chart.data.datasets.forEach(ds => { ds.borderWidth = 0; ds.spacing = 3; ds.borderRadius = 10; ds.hoverOffset = 8; });
            const lab = o.plugins && o.plugins.legend && o.plugins.legend.labels;
            if (lab && !lab._touffu) {
              lab._touffu = true;
              const base = Chart.overrides.doughnut.plugins.legend.labels.generateLabels;
              lab.generateLabels = c => {
                const items = base(c), ds = c.data.datasets[0] || {}, vals = ds.real || ds.data || [];
                const tot = vals.reduce((a, v, i) => a + (c.getDataVisibility(i) ? Number(v) || 0 : 0), 0);
                return items.map(it => { const v = Number(vals[it.index]) || 0; return { ...it, text: it.text + (tot > 0 && !it.hidden ? '  ' + Math.round(v / tot * 100) + ' %' : ''), lineWidth: 0 }; });
              };
              lab.boxWidth = 10; lab.boxHeight = 10; lab.padding = 10;
            }
          }
          const isBar = ds => (ds.type || type) === 'bar';
          if (chart.data.datasets.some(isBar)) {
            chart.data.datasets.forEach(ds => { if (!isBar(ds)) return; ds.borderRadius = 10; ds.borderSkipped = false; if (!ds.maxBarThickness) ds.maxBarThickness = 34; ds.borderWidth = 0; });
            const horiz = o.indexAxis === 'y', cat = o.scales && o.scales[horiz ? 'y' : 'x'];
            if (cat && cat.grid) cat.grid.display = false;
          }
        },
        beforeDatasetsDraw(chart) {
          const { ctx, chartArea } = chart; if (!chartArea) return;
          const type = chart.config.type;
          if (type === 'doughnut' || type === 'pie') {   // ombre douce sous l'anneau (effet verre posé)
            ctx.save(); ctx.shadowColor = Theme.get() === 'dark' ? 'rgba(0,0,0,.35)' : 'rgba(19,51,64,.18)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 2; chart._touffuShadow = true;
          }
          const horiz = chart.options.indexAxis === 'y';
          chart.data.datasets.forEach((ds, i) => {
            const meta = chart.getDatasetMeta(i); if (meta.type !== 'bar' || meta.hidden) return;
            const col = typeof ds.backgroundColor === 'string' ? ds.backgroundColor : null; if (!col) return;
            const g = horiz ? ctx.createLinearGradient(chartArea.left, 0, chartArea.right, 0) : ctx.createLinearGradient(0, chartArea.bottom, 0, chartArea.top);
            g.addColorStop(0, Fx.alpha(col, .35)); g.addColorStop(1, Fx.alpha(col, .95));
            meta.data.forEach(el => { if (el.options) el.options.backgroundColor = g; });
          });
        },
        afterDatasetsDraw(chart) { if (chart._touffuShadow) { chart.ctx.restore(); chart._touffuShadow = false; } }
      });
      /* Courbe remplie : le remplissage devient un dégradé de la couleur de la courbe vers transparent (effet « verre ») */
      Chart.register({
        id: 'touffuGlow',
        beforeDatasetsDraw(chart) {
          const { ctx, chartArea } = chart; if (!chartArea) return;
          chart.data.datasets.forEach((ds, i) => {
            if (chart.getDatasetMeta(i).type !== 'line' || !ds.fill || ds._glowOff) return;
            const col = typeof ds.borderColor === 'string' ? ds.borderColor : null; if (!col) return;
            const g = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
            g.addColorStop(0, Fx.alpha(col, .42)); g.addColorStop(1, Fx.alpha(col, 0));
            chart.getDatasetMeta(i).dataset.options.backgroundColor = g;
          });
        }
      });
    }
  },
  /* '#a67153' ou 'rgb(…)' -> rgba avec opacité */
  alpha(c, a) {
    if (/^#([0-9a-f]{6})$/i.test(c)) { const n = parseInt(c.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
    const m = c.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(',').slice(0, 3).join(','); return `rgba(${p},${a})`; }
    return c;
  },

  /* Arrivée sur une page : cascade des blocs + compteurs des cartes chiffres. Une seule fois par changement de page. */
  enter() {
    const m = document.getElementById('main'); if (!m || this.reduced()) return;
    m.classList.remove('enter'); void m.offsetWidth; m.classList.add('enter');
    clearTimeout(this._enterT); this._enterT = setTimeout(() => m.classList.remove('enter'), 1100);
    this.countUp(m);
  },
  /* « 1 234,56 € » compte de 0 jusqu'à sa valeur (≈ 0,8 s). Seuls les chiffres simples sont animés ; le texte final est remis tel quel. */
  countUp(root) {
    if (this.reduced()) return;
    root.querySelectorAll('.kpi .v, .hero-big, .hero-mini b, [data-count]').forEach(el => {
      if (el.children.length && !el.matches('[data-count]')) return;
      const txt = el.textContent, m = txt.match(/^(\s*[−-]?\s*)([\d\s  .]*\d)(,(\d+))?(.*)$/);
      if (!m) return;
      const whole = m[2].replace(/[\s  .]/g, ''), dec = m[4] || '';
      const to = Number(whole + (dec ? '.' + dec : '')); if (!isFinite(to) || to === 0) return;
      const nf = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: dec.length, maximumFractionDigits: dec.length });
      const t0 = performance.now(), dur = 800;
      const step = now => {
        if (!el.isConnected) return;
        const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
        el.textContent = k < 1 ? m[1] + nf.format(to * e) + m[5] : txt;
        if (k < 1) requestAnimationFrame(step);
      };
      el.textContent = m[1] + nf.format(0) + m[5];
      requestAnimationFrame(step);
    });
  }
};

const Notif = {
  SEEN_KEY: 'touffu_notifSeen',
  open: false,
  _seen() { try { return new Set(JSON.parse(localStorage.getItem(this.SEEN_KEY) || '[]')); } catch (e) { return new Set(); } },
  _saveSeen(set) { try { localStorage.setItem(this.SEEN_KEY, JSON.stringify([...set].slice(-300))); } catch (e) {} },
  _can() { return typeof App !== 'undefined' && !App.isViewer; },
  /* Masquer une ligne (×) ou l'épingler (📌) — Antho 2026-12-09. Mémorisé sur cet appareil. Une ligne de stock dont le nombre change
     (ex. « 276 produits sous le seuil » → 280) a une nouvelle clé : elle réapparaît, c'est voulu. */
  HID_KEY: 'touffu_notifHidden', PIN_KEY: 'touffu_notifPinned',
  _set(k) { try { return new Set(JSON.parse(localStorage.getItem(k) || '[]')); } catch (e) { return new Set(); } },
  _put(k, set) { try { localStorage.setItem(k, JSON.stringify([...set].slice(-300))); } catch (e) {} },
  hide(key) { const h = this._set(this.HID_KEY); h.add(key); this._put(this.HID_KEY, h); const p = this._set(this.PIN_KEY); if (p.delete(key)) this._put(this.PIN_KEY, p); this.refresh(); },
  pin(key) { const p = this._set(this.PIN_KEY); p.has(key) ? p.delete(key) : p.add(key); this._put(this.PIN_KEY, p); this.refresh(); },
  hideAll() { const h = this._set(this.HID_KEY); this.items().forEach(i => { if (!this._set(this.PIN_KEY).has(i.key)) h.add(i.key); }); this._put(this.HID_KEY, h); this.refresh(); },
  unhideAll() { this._put(this.HID_KEY, new Set()); this.refresh(); },
  /* Ce que la cloche montre : sans les lignes masquées, les épinglées en tête */
  visible() {
    const all = this.items(), hid = this._set(this.HID_KEY), pin = this._set(this.PIN_KEY);
    const vis = all.filter(i => !hid.has(i.key));
    const pinned = vis.filter(i => pin.has(i.key)).map(i => ({ ...i, pinned: true, group: 'Épinglées' }));
    return { list: pinned.concat(vis.filter(i => !pin.has(i.key))), hidden: all.length - vis.length };
  },

  /* Liste des notifications, la plus importante d'abord : [{key, group, ico, cls, title, sub, right, rightSub, go}] */
  items() {
    if (!this._can() || !Store.state) return [];
    const out = [], st = Store.state, S = st.settings || {};
    const tot = r => (r.items || []).reduce((a, b) => a + U.num(b.price) * U.num(b.qty), 0) * (1 - Math.min(99, U.num(r.reduction)) / 100) + (U.num(r.livraison) > 0 ? U.num(r.livraison) : 0);
    // 1. Commandes du site (paniers en attente créés depuis WooCommerce)
    (st.baskets || []).filter(b => b.woo).sort((a, b) => (b.ts || 0) - (a.ts || 0)).forEach(b => {
      const nb = (b.items || []).reduce((a, i) => a + U.num(i.qty), 0);
      if (b.woo.cancelled) out.push({ key: 'woox:' + b.id, group: 'Commandes en ligne', ico: 'ban', cls: 'woo', title: 'Annulée sur le site : ' + (b.name || ''), sub: 'Commande n° ' + (b.woo.number || '') + ' · à retirer des paniers en attente', go: "Notif.goPaniers()" });
      else out.push({ key: 'woo:' + b.id, group: 'Commandes en ligne', ico: 'shopping-bag', cls: 'woo', title: b.name || 'Client du site', sub: 'Commande n° ' + (b.woo.number || '') + ' · ' + this._ago(b.ts) + (nb ? ' · ' + nb + ' article' + (nb > 1 ? 's' : '') : ''), right: U.eur(U.num(b.woo.total) || tot(b)), rightSub: 'à préparer', go: `App.go('paniers');WooCmd.detail('${b.id}')` });
    });
    // 1 bis. Demandes d'étiquettes et tâches de l'équipe (equipe.js)
    try { if (typeof Equipe !== 'undefined') out.push(...Equipe.notifItems()); } catch (e) { console.warn('Notif équipe', e); }
    // 2. Tâches d'agenda en retard ou à faire maintenant
    try {
      if (typeof Ag !== 'undefined' && typeof StoreAg !== 'undefined' && Ag.alertes) Ag.alertes().forEach(g => {
        const n = Math.max(1, g.lignes.length);
        out.push({ key: 'ag:' + g.ev.id + ':' + n + (g.retard ? 'r' : ''), group: 'Agenda', ico: g.retard ? 'triangle-alert' : 'clipboard-list', title: g.ev.nom || 'Événement', sub: (g.retard ? 'En retard · ' : '') + n + ' tâche' + (n > 1 ? 's' : '') + ' à faire · ' + Ag.jour(g.ev.date), go: `location.hash='#/evenement/${g.ev.id}'` });
      });
    } catch (e) { /* agenda pas encore chargé */ }
    // 3. Stock bas et DLUO proches
    try {
      // Même règle et même liste que Stock → Stock faible (Antho 2026-12-28) ; les accessoires se fabriquent : ligne à part
      const lc = Stock.lowCounts(), low = lc.M + lc.MT + lc.C;
      if (low) out.push({ key: 'low:' + low, group: 'Stock', ico: 'package', title: low + ' produit' + (low > 1 ? 's' : '') + ' en stock bas', sub: 'À réapprovisionner', go: "Stock.openLow('all')" });
      if (lc.A) out.push({ key: 'lowA:' + lc.A, group: 'Stock', ico: 'wrench', title: lc.A + ' accessoire' + (lc.A > 1 ? 's' : '') + ' en stock bas', sub: 'À fabriquer', go: "Stock.openLow('A')" });
      let dl = 0, worst = null;
      (st.stockM || []).forEach(p => (p.variants || []).forEach(v => (v.lots || []).forEach(l => {
        const q = U.num(l.qtyGeneral) + U.num(l.qtyEvent), d = U.daysTo(l.dluo);
        if (q > 0 && l.dluo && d !== null && d <= U.num(S.dluoAlertDays || 30)) { dl++; if (!worst || d < worst.d) worst = { d, name: p.name }; }
      })));
      if (dl) out.push({ key: 'dluo:' + dl, group: 'Stock', ico: 'hourglass', title: dl + ' lot' + (dl > 1 ? 's' : '') + ' à DLUO proche', sub: worst ? worst.name + (worst.d < 0 ? ' · dépassée' : ' · dans ' + worst.d + ' j') : '', go: "Stock.tab='peremptions';App.go('stock')" });
      if (typeof Sachets !== 'undefined') out.push(...Sachets.notifItems());
    } catch (e) { console.warn('Notif stock', e); }
    // 4. Ce qui attend une action (Antho 2026-12-28) : stocks à envoyer au site, articles vendus à traiter, achats à ranger, rappels de lot arrivés à échéance
    try { out.push(...this._waiting()); } catch (e) { console.warn('Notif à faire', e); }
    return out;
  },
  _waiting() {
    const out = [], s = n => n > 1 ? 's' : '';
    const web = Woo._canPush() && Woo.stockMode() !== 'off' ? Woo.pendingItems().length : 0;
    if (web) out.push({ key: 'web:' + web, group: 'À faire', ico: 'globe', title: web + ' stock' + s(web) + ' à envoyer au site', sub: 'Modifié' + s(web) + ' dans l\'appli depuis le dernier envoi', go: 'Woo.askPending()' });
    if (typeof Urssaf !== 'undefined') out.push(...Urssaf.notifItems());   // déclaration à faire (2027-01-01)
    const todo = Ventes.todoCount();
    if (todo) out.push({ key: 'traiter:' + todo, group: 'À faire', ico: 'clipboard-list', title: todo + ' article' + s(todo) + ' vendu' + s(todo) + ' à traiter', sub: 'Pas encore sorti' + s(todo) + ' du stock', go: 'Ventes.openTodo()' });
    out.push(...Gaspi.notifItems());
    const recv = App.isTeam ? [] : Achats.toSort();
    if (recv.length) out.push({ key: 'ranger:' + recv.length, group: 'À faire', ico: 'arrow-down-to-line', title: recv.length + ' achat' + s(recv.length) + ' à ranger en stock', sub: recv.slice(0, 2).map(r => r.l.label).join(', ') + (recv.length > 2 ? '…' : ''), go: "App.go('achats')" });
    const rem = [];
    (Store.state.stockM || []).forEach(p => (p.variants || []).forEach(v => (v.lots || []).forEach(l => { if (Stock.reminderDue(l)) rem.push({ p, v, l }); })));
    rem.sort((a, b) => b.l.reminder.date.localeCompare(a.l.reminder.date));
    rem.slice(0, 5).forEach(({ p, v, l }) => out.push({ key: 'rappel:' + l.id + ':' + l.reminder.date, group: 'Rappels de lot', ico: 'bell-ring', title: l.reminder.note || 'Rappel', sub: p.name + ' · ' + Pricing.labelVariant(v) + ' · lot ' + (l.lotNumber || 'sans n°') + ' · ' + U.frDate(l.reminder.date), go: `location.hash='#/stock/mastication/${p.id}'` }));
    if (rem.length > 5) out.push({ key: 'rappels:' + rem.length, group: 'Rappels de lot', ico: 'bell-ring', title: (rem.length - 5) + ' autre' + s(rem.length - 5) + ' rappel' + s(rem.length - 5), sub: 'Badge « Rappel » dans Stock', go: "Stock.tab='mastication';App.go('stock')" });
    return out;
  },
  _ago(ts) {
    const m = Math.round((Date.now() - (ts || 0)) / 60000);
    return m < 1 ? 'à l\'instant' : m < 60 ? 'il y a ' + m + ' min' : m < 1440 ? 'il y a ' + Math.round(m / 60) + ' h' : 'il y a ' + Math.round(m / 1440) + ' j';
  },

  /* Bouton cloche (posé par App.buildNav) */
  button() {
    const b = document.createElement('button');
    b.className = 'notif-btn'; b.id = 'notifBtn'; b.type = 'button';
    b.setAttribute('aria-label', 'Notifications'); b.title = 'Notifications';
    b.onclick = (e) => { e.stopPropagation(); this.toggle(); };
    return b;
  },
  /* Met à jour la pastille. Fait sonner la cloche quand une NOUVELLE commande du site arrive. */
  refresh() {
    const b = document.getElementById('notifBtn'); if (!b) return;
    if (!this._can()) { b.style.display = 'none'; return; }
    const items = this.visible().list, seen = this._seen();
    const unseen = items.filter(i => !seen.has(i.key)).length;
    const newWoo = items.filter(i => /^(woo|lab|todo):/.test(i.key) && !seen.has(i.key)).map(i => i.key).join();
    b.innerHTML = U.icon('bell') + (unseen ? `<span class="notif-count">${unseen > 9 ? '9+' : unseen}</span>` : '');
    b.title = unseen ? unseen + ' notification' + (unseen > 1 ? 's' : '') + ' non lue' + (unseen > 1 ? 's' : '') : 'Notifications';
    if (newWoo && newWoo !== this._lastWoo) { b.classList.remove('ring'); void b.offsetWidth; b.classList.add('ring'); }
    this._lastWoo = newWoo;
    if (this.open) this.renderPanel();
    try { if (typeof Equipe !== 'undefined') Equipe.announce(items); } catch (e) { console.error(e); }
  },
  toggle(force) {
    this.open = force === undefined ? !this.open : force;
    let p = document.getElementById('notifPanel');
    if (!this.open) { if (p) p.remove(); this._openSeen = null; return; }
    this._openSeen = this._seen();   // ce qui était déjà vu AVANT l'ouverture : le reste reste surligné tant que le panneau est ouvert
    if (!p) { p = document.createElement('div'); p.id = 'notifPanel'; p.className = 'notif-panel'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Notifications'); document.body.appendChild(p); }
    const items = this.visible().list;
    this.renderPanel();
    // ouvrir = tout voir : la pastille retombe à zéro (les clés vues restent mémorisées sur cet appareil)
    const seen = this._seen(); items.forEach(i => seen.add(i.key)); this._saveSeen(seen);
    const b = document.getElementById('notifBtn'); if (b) { const c = b.querySelector('.notif-count'); if (c) c.remove(); b.classList.remove('ring'); }
  },
  renderPanel() {
    const p = document.getElementById('notifPanel'); if (!p) return;
    const { list: items, hidden } = this.visible();
    const seen = this._openSeen || this._seen();
    let h = `<h3>${U.icon('bell')} Notifications <button class="btn-ghost btn-sm" onclick="Notif.toggle(false)" aria-label="Fermer">${U.icon('x')}</button></h3>`;
    if (!items.length) h += `<div class="notif-empty">${U.icon('circle-check', { tone: 'ok', size: 1.6 })}<p>Tout est à jour.</p></div>`;
    let g = '';
    items.forEach(i => {
      if (i.group !== g) { g = i.group; h += `<div class="ng">${U.esc(g)}</div>`; }
      const k = U.esc(i.key).replace(/'/g, '&#39;');
      h += `<div class="notif-item ${i.cls || ''} ${seen.has(i.key) ? '' : 'new'} ${i.pinned ? 'pinned' : ''}" role="button" tabindex="0" onclick="Notif.toggle(false);${U.esc(i.go)}">
        <span class="ni-ico">${U.icon(i.ico)}</span>
        <span class="ni-t"><b>${U.esc(i.title)}</b>${i.sub ? `<span>${U.esc(i.sub)}</span>` : ''}</span>
        ${i.right ? `<span class="ni-r sensitive">${U.esc(i.right)}${i.rightSub ? `<span>${U.esc(i.rightSub)}</span>` : ''}</span>` : ''}
        <span class="ni-act">
          <button type="button" class="ni-b ${i.pinned ? 'on' : ''}" title="${i.pinned ? 'Désépingler' : 'Épingler en haut (étoile)'}" aria-label="${i.pinned ? 'Désépingler' : 'Épingler'}" onclick="event.stopPropagation();Notif.pin('${k}')">${U.icon('star')}</button>
          <button type="button" class="ni-b" title="Masquer cette notification" aria-label="Masquer" onclick="event.stopPropagation();Notif.hide('${k}')">${U.icon('x')}</button>
        </span></div>`;
    });
    if (!(Store.state.baskets || []).some(b => b.woo)) h += `<div class="ng">Commandes en ligne</div><p class="muted" style="margin:2px 8px 4px;font-size:.84rem;">Aucune commande du site en attente.</p>`;
    // Notifications du téléphone / de l'ordinateur (Web Push, 2026-12-15) : réglage de cet appareil, toujours accessible depuis la cloche
    const pushOn = typeof Push !== 'undefined' && Push.active();
    const pushBtn = typeof Push !== 'undefined' ? `<button class="btn-ghost btn-sm notif-push${pushOn ? ' on' : ''}" onclick="event.stopPropagation();Notif.toggle(false);Push.form()">${U.icon(pushOn ? 'bell-ring' : 'smartphone')} ${pushOn ? 'Alertes de cet appareil' : 'Recevoir sur cet appareil'}</button>` : '';
    h += `<div class="notif-foot">${pushBtn}<span class="notif-foot-r">${items.length ? `<button class="btn-ghost btn-sm" onclick="event.stopPropagation();Notif.hideAll()">Tout masquer</button>` : ''}${hidden ? `<button class="btn-ghost btn-sm" onclick="event.stopPropagation();Notif.unhideAll()">Réafficher les masquées (${hidden})</button>` : ''}</span></div>`;
    p.innerHTML = h;
  },
  goPaniers() {
    App.go('paniers');
    setTimeout(() => (document.getElementById('paniersCommandesSite') || document.getElementById('paniersAttente'))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  },
  start() {
    if (this._started) return; this._started = true;
    document.addEventListener('click', e => { if (this.open && !e.target.closest('#notifPanel,#notifBtn')) this.toggle(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && this.open) this.toggle(false); });
    setInterval(() => this.refresh(), 60000);   // l'heure « il y a … » et les DLUO changent même sans action
  }
};
