/* ============ APP : coquille, navigation, tableau de bord, synthèses ============ */
const App = {
  views: [
    { id: 'dashboard', ico: '🏠', label: 'Tableau de bord', group: '' },
    { id: 'stock', ico: '📦', label: 'Stock', group: 'Stock & ventes' },
    { id: 'inventaire', ico: 'clipboard-check', label: 'Inventaire', group: 'Stock & ventes', noViewer: true },   // page à part dans la barre (Antho 2026-12-20 : « mon équipe ne l'a pas vu » dans Stock) — inventaire.js
    { id: 'ventes', ico: '🛒', label: 'Ventes', group: 'Stock & ventes' },
    { id: 'accueil', ico: '📅', label: 'Agenda', group: 'Agenda', hidden: true },   // Agenda / Caisse s'ouvrent depuis le Tableau de bord, PAS depuis la barre du haut (Antho 2026-12-09)

    { id: 'paniers', ico: '🧺', label: 'Paniers', group: 'Stock & ventes' },
    { id: 'equipe', ico: '👥', label: 'Équipe', group: 'Stock & ventes', noViewer: true },   // to-do list + demandes d'étiquettes (equipe.js, 2026-12-09)
    { id: 'achats', ico: '🧾', label: 'Achats', group: 'Stock & ventes', admin: true },
    { id: 'reception', ico: '📥', label: 'Réception', group: 'Stock & ventes', teamOnly: true },   // profil équipe seulement : remplace Achats (checklist des commandes à recevoir, sans prix)

    { id: 'catalogue', ico: '🥩', label: 'Prix mastication', group: 'Catalogue & prix' },
    { id: 'accessoires', ico: '✂️', label: 'Artisanat', group: 'Catalogue & prix' },
    { id: 'calc', ico: '🧮', label: 'Calculateur', group: 'Catalogue & prix' },
    { id: 'b2b', ico: '🤝', label: 'Revente pro', group: 'Catalogue & prix' },
    { id: 'stats', ico: '📊', label: 'Statistiques', group: 'Analyse & site' },
    { id: 'repertoire', ico: '📋', label: 'Répertoire', group: 'Analyse & site' },
    { id: 'compta', ico: '📒', label: 'Compta', group: 'Analyse & site', admin: true },
    { id: 'woo', ico: '🌐', label: 'Synchro', group: 'Analyse & site' },
    { id: 'promos', ico: '🏷', label: 'Promotions', group: 'Analyse & site', admin: true },   // promos planifiées sur le site (promos.js, 2026-12-15)
    { id: 'params', ico: '⚙️', label: 'Paramètres', group: '' },
    { id: 'agenda', ico: 'calendar', label: 'Agenda', group: 'Agenda', hidden: true },
    { id: 'caisse', ico: 'euro', label: 'Caisse', group: 'Agenda', hidden: true },
    { id: 'calculette', ico: 'calculator', label: 'Calculette', group: 'Agenda', hidden: true },
    { id: 'historique', ico: 'chart-line', label: 'Historique', group: 'Agenda', hidden: true },
    { id: 'partages', ico: 'link', label: 'Partager', group: 'Agenda', hidden: true }
  ],
  renderers: {
    dashboard: () => App.renderDashboard(), repertoire: () => Repertoire.render(), ventes: () => Ventes.render(), stock: () => Stock.render(), inventaire: () => Inventaire.open(),
    paniers: () => Paniers.render(), equipe: () => Equipe.render(), achats: () => Achats.render(), reception: () => Achats.renderReception(), compta: () => Compta.render(),
    catalogue: () => Catalogue.render(), accessoires: () => Accessoires.render(),
    calc: () => Calc.render(),
    b2b: () => B2B.render(), stats: () => Stats.render(), woo: () => Woo.render(), promos: () => Promos.render(), params: () => Params.render(),
    accueil: () => Caisse.accueil(),
    agenda: () => Caisse.renderAgenda(), caisse: () => Caisse.renderCaisse(),
    calculette: () => Caisse.renderCalculette(), historique: () => Caisse.renderHistorique(),
    partages: () => Caisse.renderPartages()
  },
  current: 'dashboard',
  visitMode: false,

  async boot() {
    let status;
    try { status = await Store.init(); }
    catch (e) { U.alert('Erreur de connexion aux données : ' + e.message, '⚠️ Erreur'); return; }
    if (status === 'login') { this.showLogin(); return; }
    if (status === 'recovery') { this.showRecovery(); return; }
    this.showApp();
    this.watchNewDay();
  },

  /* Écran laissé ouvert plusieurs jours : à minuit (ou au retour sur l'onglet) tout est redessiné pour que les « jours restants » des DLUO soient justes. */
  watchNewDay() {
    this._dayStamp = U.today();
    const check = () => {
      if (U.today() === this._dayStamp) return;
      const ae = document.activeElement, typing = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName);
      if (Store._modalOpen() || typing || (Store._dirty && Store._dirty.size)) return;   // on réessaie à la prochaine minute : jamais en pleine saisie
      this._dayStamp = U.today();
      try { this.rerender(); } catch (e) { console.error(e); }
    };
    setInterval(check, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    window.addEventListener('focus', check);
  },

  wirePasswordToggle(inputId, toggleId) {
    const inp = document.getElementById(inputId), tg = document.getElementById(toggleId);
    if (!inp || !tg) return;
    const eOpen = '<svg width="14" height="9" viewBox="0 0 16 10"><path d="M8 1C4.4 1 1.4 3.6 0 5c1.4 1.4 4.4 4 8 4s6.6-2.6 8-4c-1.4-1.4-4.4-4-8-4z" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="8" cy="5" r="2" fill="currentColor"/></svg>';
    const eClosed = '<svg width="14" height="9" viewBox="0 0 16 10"><path d="M8 1C4.4 1 1.4 3.6 0 5c1.4 1.4 4.4 4 8 4s6.6-2.6 8-4c-1.4-1.4-4.4-4-8-4z" fill="none" stroke="currentColor" stroke-width="1.5"/><line x1="2" y1="9" x2="14" y2="1" stroke="currentColor" stroke-width="1.5"/></svg>';
    tg.innerHTML = eClosed;
    tg.onclick = () => {
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      tg.innerHTML = show ? eOpen : eClosed;
    };
  },

  showLogin() {
    document.getElementById('loginScreen').style.display = 'flex';
    this.wirePasswordToggle('loginPass','loginPassToggle');
    document.getElementById('loginBtn').onclick = async () => {
      const msg = document.getElementById('loginMsg');
      msg.textContent = 'Connexion…';
      try {
        await Store.login(U.val('loginEmail'), U.val('loginPass'));
        document.getElementById('loginScreen').style.display = 'none';
        this.showApp();
      } catch (e) { msg.textContent = 'Échec : ' + e.message; }
    };
    document.getElementById('loginPass').addEventListener('keydown', e => { if (e.key === 'Enter') document.getElementById('loginBtn').click(); });

    document.getElementById('forgotLink').onclick = async (ev) => {
      ev.preventDefault();
      const email = U.val('loginEmail');
      const fmsg = document.getElementById('loginMsg');
      if (!email) { fmsg.textContent = "Entre d'abord ton email ci-dessus."; return; }
      fmsg.textContent = 'Envoi en cours...';
      try { await Store.sb.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname }); }
      catch (e) {}
      fmsg.textContent = 'Si cette adresse existe, un email de réinitialisation a été envoyé.';
    };
  },

  showRecovery() {
    document.getElementById('recoveryScreen').style.display = 'flex';
    this.wirePasswordToggle('recoveryPass','recoveryPassToggle');
    document.getElementById('recoveryBtn').onclick = async () => {
      const rmsg = document.getElementById('recoveryMsg');
      const pass = U.val('recoveryPass');
      if (!pass || pass.length < 6) { rmsg.textContent = 'Minimum 6 caractères.'; return; }
      rmsg.textContent = 'Mise à jour...';
      try {
        const { error } = await Store.sb.auth.updateUser({ password: pass });
        if (error) throw error;
        window.location.href = window.location.pathname;
      } catch (e) { rmsg.textContent = 'Echec : ' + e.message; }
    };
    document.getElementById('recoveryPass').addEventListener('keydown', e => { if (e.key === 'Enter') document.getElementById('recoveryBtn').click(); });
  },

  showApp() {
    try { Ventes._restoreDraft(); } catch (e) { console.error(e); }   // ticket de vente en cours retrouvé après un F5
    document.getElementById('appScreen').style.display = 'flex';
    document.getElementById('scrollFab').style.display = '';
    /* Rôles (app_metadata.role dans Supabase) : absent = admin ; 'viewer' = lecture seule,
       fournisseurs anonymisés ; 'team' = peut modifier le stock (Store.TEAM_DOMAINS), voit
       les vrais fournisseurs/liens, mais coûts/marges masqués comme un viewer. */
    this.role = (Store.session && Store.session.user && Store.session.user.app_metadata && Store.session.user.app_metadata.role) || 'admin';
    this.isViewer = this.role === 'viewer';
    this.isTeam = this.role === 'team';
    this.visitMode = (this.isViewer || this.isTeam) ? true : sessionStorage.getItem('touffu_visitMode') === '1';
    if (this.visitMode) document.body.classList.add('visit-mode');
    if (this.isViewer || this.isTeam) { const b = document.querySelector('.topnav-brand'); if (b) b.title = this.isViewer ? 'Mode lecture seule' : 'Profil équipe'; }
    Store.logConnexion();
    if (!this.isViewer && !this.isTeam) setTimeout(() => this._maybeAskCleanup(), 4000); setTimeout(() => { Backup.auto().catch(e => console.error(e)); }, 2500); setTimeout(() => { if (typeof Compta !== 'undefined') Compta.maybeRemind(); }, 7000); setTimeout(() => { if (typeof Urssaf !== 'undefined') Urssaf.remind(); }, 9000);
    this._syncVisitEye();
    this.buildNav();
    if (typeof StoreAg !== 'undefined') StoreAg.start();
    if (typeof WooCmd !== 'undefined') WooCmd.start();   // commandes du site → paniers en attente (2026-12-09)
    if (typeof Avoirs !== 'undefined') Avoirs.start();   // codes d'avoir du site (2026-12-29)
    if (typeof Notif !== 'undefined') Notif.start();   // cloche des notifications (2026-12-09)
    if (typeof Push !== 'undefined' && !this.isViewer) Push.start();   // notifications du téléphone / de l'ordinateur (2026-12-15)
    if (typeof Team !== 'undefined') setTimeout(() => { try { Team.ensureMe(); } catch (e) { console.error(e); } }, 1500);   // le compte connecté apparaît dans l'équipe (pastille)
    // Molette → défilement horizontal sur TOUT bloc qui a une barre coulissante
    // (menu, tables `.table-wrap`, tout conteneur en overflow-x auto/scroll). Comme la
    // barre de menu, mais généralisé à toute l'appli. On ne détourne la molette verticale
    // que si le bloc peut encore défiler dans ce sens (sinon on laisse la page défiler
    // normalement → pas d'effet « bloqué » au bord).
    document.addEventListener('wheel', e => {
      if (e.ctrlKey) return; // laisse le zoom
      if (!e.deltaY || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      // Certaines souris envoient la molette en "lignes" (deltaMode 1) ou "pages" (2) —
      // on convertit en pixels pour un défilement franc (sinon +1px imperceptible).
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 16;
      else if (e.deltaMode === 2) dy *= (window.innerHeight || 800);
      let el = e.target;
      while (el && el.nodeType === 1 && el !== document.body && el !== document.documentElement) {
        // Liste / menu qui défile déjà en hauteur : la molette sert à descendre dedans, pas à aller sur le côté.
        if (el.scrollHeight > el.clientHeight + 2) {
          const oy = getComputedStyle(el).overflowY;
          if (oy === 'auto' || oy === 'scroll') return;
        }
        if (el.scrollWidth > el.clientWidth + 2) {
          const ox = getComputedStyle(el).overflowX;
          if (ox === 'auto' || ox === 'scroll') {
            // Tant que le curseur est dans un bloc à défilement horizontal, la molette le
            // pilote et bloque TOUJOURS la page — même arrivé en butée (ça reste en butée,
            // il faut sortir du champ pour scroller la page). Demande explicite d'Antho.
            el.scrollLeft += dy;
            e.preventDefault();
            return;
          }
        }
        el = el.parentElement;
      }
    }, { passive: false });
    window.addEventListener('hashchange', () => this._onHashChange());
    if (location.hash) {
      this._onHashChange();
    } else {
      const last = localStorage.getItem('touffu_lastView');
      this.go(this.views.some(v => v.id === last) ? last : 'dashboard');
    }
    window.addEventListener('scroll', () => this.updateScrollFab(), { passive: true });
    this.updateScrollFab();
  },


  /* Rappel mensuel de nettoyage des instantanés (admin uniquement) : s'il existe des instantanés
     plus vieux que la durée de conservation, propose Télécharger une sauvegarde / Nettoyer / Plus tard.
     « Plus tard » reporte de 7 jours ; après un nettoyage, prochain rappel dans 30 jours. */
  async _maybeAskCleanup() {
    try {
      const m = Store.state.meta || (Store.state.meta = {});
      if (m.cleanupNext && U.today() < m.cleanupNext) return;
      if (document.getElementById('modalBg')) return;
      const days = U.num(Store.state.settings.snapRetentionDays) || 30;
      const old = await Store.oldSnapshotDays(days);
      const later = n => { m.cleanupNext = new Date(Date.now() + n * 86400000).toISOString().slice(0, 10); Store.save('meta'); };
      if (!old.length) { later(30); return; }
      U.modal({
        title: '🧹 Nettoyage mensuel des instantanés', hideOk: true,
        body: `<p><b>${old.length}</b> instantané(s) de retour arrière ont plus de <b>${days} jours</b> (le plus ancien : ${U.frDate(old.slice().sort()[0])}).</p>
          <p class="muted">Ce sont des copies automatiques quotidiennes. Tes produits, ton stock, tes ventes et tes statistiques ne sont <b>pas</b> touchés. Conseil : télécharge d'abord une sauvegarde complète.</p>
          <div class="frow" style="gap:8px;flex-wrap:wrap;">
            <button class="btn-ghost" onclick="Params.exportAll()">💾 Télécharger une sauvegarde complète</button>
            <button class="btn-cta" onclick="App._doCleanup()">🧹 Nettoyer (garder ${days} jours)</button>
            <button class="btn-ghost" onclick="App._laterCleanup()">Plus tard (7 jours)</button>
          </div>`,
        onCancel: () => later(7)
      });
      this._laterCleanup = () => { later(7); U.closeModal(); };
      this._doCleanup = async () => {
        try { await Store.purgeOldSnapshots(days); later(30); U.closeModal(); U.toast(old.length + ' ancien(s) instantané(s) supprimé(s).'); }
        catch (e) { console.error(e); U.toast('Nettoyage impossible : ' + (e.message || e), true); }
      };
    } catch (e) { console.warn('cleanup check', e); }
  },

  toggleVisitMode() {
    if (this.isViewer || this.isTeam) return;
    this.visitMode = !this.visitMode;
    document.body.classList.toggle('visit-mode', this.visitMode);
    sessionStorage.setItem('touffu_visitMode', this.visitMode ? '1' : '');
    this._syncVisitEye();
    this.rerender();
  },
  _syncVisitEye() {
    const el = document.getElementById('visitEye');
    if (el) el.innerHTML = this.visitMode
      ? '<svg width="12" height="8" viewBox="0 0 16 10"><path d="M8 1C4.4 1 1.4 3.6 0 5c1.4 1.4 4.4 4 8 4s6.6-2.6 8-4c-1.4-1.4-4.4-4-8-4z" fill="none" stroke="currentColor" stroke-width="1.5"/><line x1="2" y1="9" x2="14" y2="1" stroke="currentColor" stroke-width="1.5"/></svg>'
      : '<svg width="12" height="8" viewBox="0 0 16 10"><path d="M8 1C4.4 1 1.4 3.6 0 5c1.4 1.4 4.4 4 8 4s6.6-2.6 8-4c-1.4-1.4-4.4-4-8-4z" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="8" cy="5" r="2" fill="currentColor"/></svg>';
  },
  updateScrollFab() {
    const up = document.getElementById('scrollUpBtn'), down = document.getElementById('scrollDownBtn');
    if (!up) return;
    const nearTop = window.scrollY < 200;
    const nearBottom = window.scrollY + window.innerHeight > document.body.scrollHeight - 200;
    up.classList.toggle('hidden', nearTop);
    down.classList.toggle('hidden', nearBottom);
  },

  buildNav() {
    const inner = document.getElementById('topnavInner');
    inner.querySelectorAll('.nav-items,.sync-state,.theme-toggle,.notif-btn').forEach(n => n.remove());
    // Les onglets sont dans un conteneur qui occupe tout l'espace disponible entre le logo
    // et l'état de sync, et les répartit (space-evenly) → barre équilibrée sur grand écran,
    // défilement horizontal si l'écran est trop étroit (voir .nav-items dans le CSS).
    const navWrap = document.createElement('div');
    navWrap.className = 'nav-items';
    this.views.forEach(v => {
      if (v.hidden) return;   // vues internes sans entrée dans la barre de nav
      if (v.admin && (this.isViewer || this.isTeam)) return;   // achats / compta : réservé à l'admin
      if (v.teamOnly && !this.isTeam) return;   // page propre au profil équipe
      if (v.noViewer && this.isViewer) return;   // Équipe : pas pour le profil visite
      const b = document.createElement('a');
      b.className = 'nav-item'; b.dataset.view = v.id; b.title = v.label;
      b.href = '#/' + v.id;
      b.innerHTML = `<span class="ico">${/^[a-z0-9-]+$/.test(v.ico) ? U.icon(v.ico) : v.ico}</span><span class="lbl">${v.label}</span>`;
      b.onclick = (e) => this.navClick(e, v.id);
      navWrap.appendChild(b);
    });
    inner.appendChild(navWrap);
    // Téléphone (≤ 860 px) : plus de barre d'onglets à faire glisser. Un bouton « page en cours » ouvre toutes les pages en grille,
    // sous la barre du haut (qui reste en haut, choix d'Antho). Caché sur ordinateur (CSS). Voir DESIGN.md §5.
    const menuBtn = document.createElement('button');
    menuBtn.type = 'button'; menuBtn.className = 'nav-menu-btn'; menuBtn.id = 'navMenuBtn';
    menuBtn.setAttribute('aria-expanded', 'false'); menuBtn.setAttribute('aria-controls', 'topnavInner');
    menuBtn.onclick = (e) => { e.stopPropagation(); this.toggleNavMenu(); };
    inner.insertBefore(menuBtn, navWrap);
    this.updateNavMenuBtn();
    if (!this._navMenuOn) {   // une seule fois : un toucher en dehors du menu ou la touche Échap le referment
      this._navMenuOn = true;
      document.addEventListener('click', (e) => { if (!e.target.closest('#sideNav')) this.toggleNavMenu(false); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.toggleNavMenu(false); });
    }
    // Le bouton thème clair/sombre a été déplacé dans Paramètres (réglage rare).
    if (typeof Notif !== 'undefined') inner.appendChild(Notif.button());   // cloche : commandes du site, stock, DLUO, agenda (2026-12-09)
    if (typeof Equipe !== 'undefined' && !this.isViewer) inner.insertBefore(Equipe.button(), inner.querySelector('.notif-btn'));   // bouton « Étiquettes » juste avant la cloche (2026-12-09)
    const sync = document.createElement('div');
    sync.className = 'sync-state';
    sync.textContent = Store.remote ? '☁ Supabase' : '💾 mode local';
    inner.appendChild(sync);
    // Bouton thème (demi-cercle) à droite de la barre, après Synchronisé
    const themeBtn = document.createElement('button');
    themeBtn.className = 'btn-icon theme-toggle';
    themeBtn.title = Theme.get() === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre';
    themeBtn.innerHTML = U.icon('circle-half-stroke', { size: 1.3 });
    themeBtn.onclick = () => { Theme.toggle(); App.rerender(); };
    inner.appendChild(themeBtn);
    this.fitNav();
    if (!this._navFitOn) {   // une seule fois : le menu se réajuste quand la fenêtre change de largeur et quand les polices sont chargées
      this._navFitOn = true;
      window.addEventListener('resize', () => { clearTimeout(this._navFitT); this._navFitT = setTimeout(() => this.fitNav(), 120); });
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => this.fitNav());
    }
  },
  /* Téléphone : ouvre / ferme la grille de toutes les pages (bouton « page en cours » de la barre du haut). */
  toggleNavMenu(force) {
    const nav = document.getElementById('sideNav'), btn = document.getElementById('navMenuBtn'); if (!nav || !btn) return;
    const open = force === undefined ? !nav.classList.contains('menu-open') : !!force;
    nav.classList.toggle('menu-open', open);
    btn.setAttribute('aria-expanded', String(open));
  },
  updateNavMenuBtn() {
    const btn = document.getElementById('navMenuBtn'); if (!btn) return;
    const on = document.querySelector('#sideNav .nav-item.active');
    const label = on ? on.querySelector('.lbl').textContent : 'Menu';
    const ico = on ? on.querySelector('.ico').innerHTML : '';
    btn.innerHTML = `<span class="nm-ico">${ico}</span><span class="nm-lbl">${U.esc(label)}</span>`
      + '<svg class="nm-grid" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
    btn.title = 'Toutes les pages';
  },
  /* Menu sur ordinateur : si les entrées débordent, passage en « icône au-dessus du libellé » (classe nav-compact, voir style.css). Téléphone : rien (barre qui coulisse). */
  fitNav() {
    const nav = document.getElementById('sideNav'); if (!nav) return;
    nav.classList.remove('nav-compact', 'nav-tight', 'nav-icons');
    if (window.innerWidth <= 860) return;
    const wrap = nav.querySelector('.nav-items') || nav;   // barre en verre : c'est le conteneur des onglets qui défile, plus la barre entière
    if (wrap.scrollWidth > wrap.clientWidth + 1) nav.classList.add('nav-compact');
    if (wrap.scrollWidth > wrap.clientWidth + 1) nav.classList.add('nav-tight');
    if (wrap.scrollWidth > wrap.clientWidth + 1) nav.classList.add('nav-icons');   // toujours trop large : icônes seules (libellé au survol)
    const on = wrap.querySelector('.nav-item.active');   // onglet actif toujours visible quand la barre défile (téléphone)
    if (on && wrap.scrollWidth > wrap.clientWidth + 1) wrap.scrollLeft = on.offsetLeft - wrap.clientWidth / 2 + on.offsetWidth / 2;   // toujours trop large : marges resserrées
  },

  /* Navigation en <a href> plutôt qu'en <button onclick> : permet le
     clic molette/Ctrl+clic natif du navigateur pour ouvrir un nouvel
     onglet. Un clic gauche simple reste intercepté pour garder le
     comportement existant de go() (pas de rechargement complet si on
     est déjà sur la vue, cf. cas Stock/onglets). */
  navClick(e, id) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return; // laisse le navigateur ouvrir un nouvel onglet
    e.preventDefault();
    this.go(id);
  },

  /* Navigation par hash (#/vue ou #/stock/onglet) : le bouton retour du navigateur
     fonctionne (chaque go() pousse une entrée d'historique) et l'URL survit à un F5,
     donc pas besoin de relire localStorage pour retrouver la bonne page/le bon onglet. */
  stockTabs: ['mastication', 'matieres', 'accessoires', 'conso', 'peremptions', 'faible', 'faible-total', 'faible-event', 'pastilles', 'mouvements'],

  routeFor(id) {
    if (id === 'stock') return `stock/${Stock.tab}`;
    if (id === 'equipe') return `equipe/${Equipe.tab}`;
    return id;
  },

  go(id) {
    const route = this.routeFor(id);
    if (location.hash.replace(/^#\/?/, '') === route) { this._render(id); return; }
    location.hash = '/' + route; // déclenche hashchange -> _onHashChange -> _render
  },

  _onHashChange() {
    const path = location.hash.replace(/^#\/?/, '');
    const parts = path.split('/');
    const rawId = parts[0], sub = parts[1];
    const AGENDA_PATHS = ['evenement', 'fiche', 'ajout', 'modele', 'nouveau', 'retour'];
    const id = this.views.some(v => v.id === rawId) ? rawId : (AGENDA_PATHS.includes(rawId) ? 'agenda' : 'dashboard');
    if (id === 'stock') {
      if (this.stockTabs.includes(sub)) Stock.tab = sub;
      Stock.focusId = parts[2] || null; Stock.focusVid = parts[3] || null;
    }
    if (id === 'ventes') {
      // #/ventes/retour = panneau « Retour d'événement » ouvert (survit à un F5)
      const wantRetour = sub === 'retour';
      if (wantRetour !== !!Ventes.retourOpen) { Ventes.retourOpen = wantRetour; if (!wantRetour) Ventes.retourData = null; }
      // #/ventes/traiter = page « 🧩 Articles à traiter »
      Ventes.todoOpen = sub === 'traiter';
      if (!Ventes.todoOpen) Ventes._todoBanner = null;
    }
    // #/accessoires/<id> = ouvre et déplie cette fiche (lien ↗ depuis Ventes)
    if (id === 'accessoires') Accessoires.focusId = sub || null;
    if (id === 'equipe') Equipe.tab = sub === 'etiquettes' ? 'etiquettes' : 'taches';
    if (id === 'woo') Woo.tab = ['site', 'sumup', 'sumupexp'].includes(sub) ? sub : 'export';
    if (id === 'catalogue') {
      if (sub === 'new') { Catalogue.mode = 'new'; Catalogue.editId = null; }
      else if (sub === 'edit' && parts[2]) { Catalogue.mode = 'edit'; Catalogue.editId = parts[2]; }
      else { Catalogue.mode = 'list'; Catalogue.editId = null; }
    }
    this._render(id);
  },

  _render(id) {
    // On revient toujours sur la LISTE des ventes (jamais coincé sur l'écran d'édition d'un ticket après avoir changé de page)
    if (id === 'ventes' && (this.current !== 'ventes' || !this._rendered) && typeof Ventes !== 'undefined') Ventes.editTicketId = '';
    if (this.current !== id) { this._resetFolds(); if (this._rendered) U.resetFiltersExcept(id); }
    this._rendered = true;
    this.current = id;
    localStorage.setItem('touffu_lastView', id);
    const agMod = (this.views.find(v => v.id === id) || {}).group === 'Agenda';   // Agenda, Caisse, Calculette… : l'onglet « Tableau de bord » (d'où on les ouvre) reste allumé
    document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === id || (agMod && n.dataset.view === 'dashboard')));
    this.updateNavMenuBtn(); this.toggleNavMenu(false);
    this.rerender();
    window.scrollTo(0, 0);
    if (typeof Fx !== 'undefined') Fx.enter();   // cascade d'arrivée + compteurs (une fois par changement de page)
    if (window.innerWidth <= 860) this.fitNav();
    setTimeout(() => this.updateScrollFab(), 50);
  },
  _resetFolds() {
    Stock._prodOpen = {}; Stock._lotsOpen = {}; Stock._matGroupOpen = {};
    Stock._matRollsOpen = {}; Stock._dluoFilterOpen = false; Stock._meatFilterOpen = false;
    Catalogue._prodOpen = {}; Catalogue._meatFilterOpen = false;
    B2B._prodOpen = {}; B2B._meatFilterOpen = false;
    Params._sachetsOpen = false; Params._abbrevOpen = false; Params._varPresetsOpen = false;
    Params._financeOpen = false; Params._refsOpen = false; Params._skuOpen = false;
    Params._importOpen = false; Params._sachetTypeOpen = {};
    this._dashOverviewOpen = false; this._dashValMeatOpen = false;
    this._dashValCatOpen = false; this._dashCAOpen = false;
  },
  rerender() {
    // Prix du Stock = copie de la fiche Prix mastication : remise à jour AUTOMATIQUEMENT à chaque affichage (jamais besoin du bouton 🔄).
    Accessoires._famC = null;
    try { Stock.refreshPrices(); } catch (e) { console.error(e); }
    // Vider puis redessiner ramenait la page tout en haut (rechargement automatique au retour sur l'appli, synchro d'un autre appareil…) : on garde la position
    const y = window.scrollY;
    // Champ en cours de saisie (Antho 2026-10-18 : « je dois cliquer 2 fois pour que ma saisie soit prise ») : un redessin venu de l'arrière-plan (synchro d'un autre appareil, retour sur la fenêtre,
    // changement de jour…) remplace le champ par un NOUVEAU → le focus tombait sur <body> et les lettres suivantes étaient perdues. On le retrouve par son id : même focus, même curseur, même texte.
    const ae = document.activeElement, main = document.getElementById('main');
    // Champ sans id : retrouvé par ses gestionnaires (oninput / onchange contiennent l'identifiant de la ligne) + son texte d'aide ; refusé s'il y a le moindre doute (0 ou plusieurs candidats).
    const sig = el => (el.getAttribute('oninput') || el.getAttribute('onchange') || '') + '|' + (el.getAttribute('placeholder') || '') + '|' + el.type;
    const keep = ae && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && main.contains(ae) && !ae.readOnly && !ae.disabled && !/^(checkbox|radio|button|file|range|date)$/.test(ae.type)
      && (ae.id || (ae.getAttribute('oninput') || ae.getAttribute('onchange')))
      ? { id: ae.id, sig: sig(ae), v: ae.value, s: ae.selectionStart, e: ae.selectionEnd } : null;
    main.innerHTML = '';
    if (typeof Fx !== 'undefined') Fx.chartDefaults();   // couleurs des graphiques selon le thème
    const r = this.renderers[this.current];
    if (r) r();
    if (y > 0) window.scrollTo(0, y);
    if (typeof Notif !== 'undefined') Notif.refresh();
    if (keep) {
      let n = keep.id ? document.getElementById(keep.id) : null;
      if (!keep.id) { const c = [...main.querySelectorAll('input,textarea')].filter(x => sig(x) === keep.sig); n = c.length === 1 ? c[0] : null; }
      // pas pour les champs qui gèrent eux-mêmes leur focus (autocomplete, menus à recherche : `onfocus` rouvre une liste)
      if (n && n !== ae && !n.getAttribute('onfocus') && !n.closest('.autocomplete') && n !== document.activeElement) {
        if (n.value !== keep.v) n.value = keep.v;
        try { n.focus({ preventScroll: true }); if (keep.s != null) n.setSelectionRange(keep.s, keep.e); } catch (e) { /* type sans curseur (number…) */ }
      }
    }
  },
  mount(html) { const m = document.getElementById('main'); m.innerHTML = html; return m; },

  supplierOptions(sel) {
    return Store.suppliersOf('mastication', sel)   // fiches prix : fournisseurs de mastication (+ celui déjà choisi)
      .slice().sort((a, b) => U.sortFr(a.name, b.name))
      .map(s => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${U.esc(Store.supplierName(s.id))}</option>`).join('');
  },

  /* ================= TABLEAU DE BORD ================= */
  /* ============ Vue unifiée : catalogue mastication + stock attaché ============ */
  inventoryRows() {
    const rows = []; const seen = new Set();
    Store.catActive().forEach(p => {
      const base = Pricing.baseUnitCost(p); const na = (p.variants||[]).filter(v=>v.enabled!==false).length; let idx = 0;
      const sp = Store.state.stockM.find(s => s.catalogId === p.id);
      if (sp) seen.add(sp.id);
      let gen = 0, evt = 0, buy = 0, sell = 0, kg = 0, pieces = 0; const vars = [];
      (p.variants || []).forEach(v => {
        const on = v.enabled !== false; const c = Pricing.variantCalc(p, v, on ? idx : 0, base, na); if (on) idx++;
        const sv = sp?.variants.find(x => x.catalogVariantId === v.id);
        const qg = sv ? sv.lots.reduce((a, l) => a + U.num(l.qtyGeneral), 0) : 0;
        const qe = sv ? sv.lots.reduce((a, l) => a + U.num(l.qtyEvent), 0) : 0;
        const q = qg + qe;
        const price = (sv && U.num(sv.priceTTC) > 0) ? U.num(sv.priceTTC) : c.priceTTC;
        gen += qg; evt += qe; buy += q * c.costBase; sell += q * price;
        if (v.mode === 'gram') kg += q * U.num(v.value) / 1000; else if (v.mode === 'vrac') kg += q; else pieces += q * (v.mode === 'piece' ? (U.num(v.value) || 1) : 1);
        vars.push({ label: Pricing.labelVariant(v), sku: v.sku || '', price, cost: c.costBase, qGen: qg, qEvt: qe, low: U.num(sv?.low) });
      });
      rows.push({ kind: 'M', id: p.id, stockId: sp?.id || null, name: p.name, meat: p.meatType || 'Autre', supplier: Store.supplierName(p.mainSupplierId), gen, evt, buy, sell, kg, pieces, vars, linked: !!sp });
    });
    // produits en stock non reliés au catalogue
    Store.state.stockM.forEach(sp => {
      if (seen.has(sp.id)) return;
      if (sp.catalogId && Store.state.catalogM.some(c => c.id === sp.catalogId)) return;
      let gen = 0, evt = 0, buy = 0, sell = 0, kg = 0, pieces = 0; const vars = [];
      sp.variants.forEach(v => {
        const qg = v.lots.reduce((a, l) => a + U.num(l.qtyGeneral), 0);
        const qe = v.lots.reduce((a, l) => a + U.num(l.qtyEvent), 0);
        const q = qg + qe;
        const cost = v.lots.reduce((a, l) => a + Stock.lotCost(sp, v, l) * (U.num(l.qtyGeneral) + U.num(l.qtyEvent)), 0);
        gen += qg; evt += qe; buy += cost; sell += q * U.num(v.priceTTC);
        if (v.mode === 'gram') kg += q * U.num(v.value) / 1000; else if (v.mode === 'vrac') kg += q; else pieces += q * (v.mode === 'piece' ? (U.num(v.value) || 1) : 1);
        vars.push({ label: Pricing.labelVariant(v), sku: v.sku || '', price: U.num(v.priceTTC), cost: q ? cost / q : 0, qGen: qg, qEvt: qe, low: U.num(v.low) });
      });
      rows.push({ kind: 'M', id: sp.id, stockId: sp.id, name: sp.name, meat: sp.meatType || 'Autre', supplier: '—', gen, evt, buy, sell, kg, pieces, vars, linked: false, unlinked: true });
    });
    return rows;
  },
  accessoryRows() {
    return Store.state.catalogA.map(a => {
      const c = Pricing.accCalc(a); const qg = U.num(a.stockGeneral), qe = U.num(a.stockEvent), q = qg + qe;
      return { id: a.id, name: a.name, category: a.category || 'Autre', gen: qg, evt: qe, total: q, cost: c.costBase, price: c.priceTTC, buy: q * c.costBase, sell: q * c.priceTTC, low: U.num(a.low) };
    });
  },

  dashScopeAll: ['Mastication', 'Matières premières', 'Consommable', 'Accessoire'],

  /* Lien de la Vue d'ensemble vers la fiche du produit — demande explicite d'Antho
     (cliquer un produit doit amener direct à sa ligne dans Stock). Mastication a un
     vrai lien profond avec scroll (`#/stock/mastication/<id du STOCK, pas du
     catalogue>` — voir Stock.focusId/renderM) ; les autres catégories n'ont pas
     encore ce mécanisme de scroll par fiche, donc on renvoie juste vers le bon
     onglet/la bonne page (pas de lien du tout si un produit Mastication n'a aucune
     fiche stock à afficher). */
  dashRowHref(r) {
    if (r.cat === 'Mastication') return r.stockId ? `#/stock/mastication/${r.stockId}` : null;
    if (r.cat === 'Accessoire') return '#/accessoires';
    if (r.cat === 'Matières premières') return '#/stock/matieres';
    if (r.cat === 'Consommable') return '#/stock/conso';
    return null;
  },

  renderDashboard() {
    const st = Store.state, S = st.settings;
    const inv = this.inventoryRows();
    const acc = this.accessoryRows();

    // Vue d'ensemble complète (avant filtre) : mastication + accessoires finis + matières
    // premières + consommables. Sert à la fois à la liste détaillée ET aux KPI du haut,
    // qui doivent refléter le périmètre sélectionné (ex: ne cocher que "Sanglier"/Mastication).
    let overview = [
      ...inv.map(r => ({ name: r.name, type: r.meat, stock: r.gen + r.evt, stockLabel: r.evt ? `${U.qty(r.gen)} + ${U.qty(r.evt)} évén.` : U.qty(r.gen), buy: r.buy, sell: r.sell, nv: r.vars.length, linked: r.linked, unlinked: r.unlinked, cat: 'Mastication', stockId: r.stockId })),
      ...acc.map(r => ({ name: r.name, type: r.category, stock: r.total, stockLabel: U.qty(r.total), buy: r.buy, sell: r.sell, nv: 1, linked: true, cat: 'Accessoire' })),
      ...st.materials.map(m => ({ name: m.name, type: Stock.matKindLabel[m.kind] || m.kind, stock: U.num(m.qty), stockLabel: `${U.qty(m.qty)} ${Store.matUnitLabel(m.unit)}`, buy: U.num(m.qty) * Accessoires.matCost(m), sell: null, nv: 1, linked: true, cat: 'Matières premières' })),
      ...st.consumables.map(c => ({ name: c.name, type: c.category || 'Autre', stock: U.num(c.qty), stockLabel: `${U.qty(c.qty)} ${U.esc(!c.unit || c.unit === 'pc' ? 'PCS' : c.unit)}`, buy: U.num(c.qty) * U.num(c.costUnit) * Pricing.vatK(), sell: null, nv: 1, linked: true, cat: 'Consommable' }))
    ];
    const dashScope = this._dashScope || ['Mastication'];
    overview = overview.filter(r => dashScope.includes(r.cat));
    const q = (this._dashQ || '').toLowerCase();
    overview = overview.filter(r => !q || U.has(r.name + ' ' + r.type, q));

    // Les 4 KPI du haut reflètent le périmètre + la recherche ci-dessus (comme l'ancienne appli :
    // cocher/chercher "Sanglier" ne montre que la valeur et le stock des produits Sanglier).
    const valAchat = overview.reduce((a, r) => a + r.buy, 0);
    const valVente = overview.reduce((a, r) => a + (r.sell || 0), 0);
    const nbProduits = overview.length;
    const enStock = overview.filter(r => r.stock > 0).length;

    // Alertes DLUO
    const alerts = [];
    st.stockM.forEach(p => p.variants.forEach(v => v.lots.forEach(l => {
      const q = U.num(l.qtyGeneral) + U.num(l.qtyEvent);
      const d = U.daysTo(l.dluo);
      if (q > 0 && l.dluo && d !== null && d <= U.num(S.dluoAlertDays)) alerts.push({ name: p.name, label: Pricing.labelVariant(v), l, d, q });
    })));
    alerts.sort((a, b) => a.d - b.d);

    // Alertes stock (seuils bas atteints) : mastication + matières + consommables + accessoires
    let lowCount = 0; const lows = Stock.lowCounts();   // même règle que Stock → Stock faible et la cloche
    // Les tuiles « Alertes stock » et « Dates critiques » suivent le périmètre choisi (barre « Afficher »).
    if (dashScope.includes('Mastication')) lowCount += lows.M;
    if (dashScope.includes('Matières premières')) lowCount += lows.MT;
    if (dashScope.includes('Consommable')) lowCount += lows.C;
    if (dashScope.includes('Accessoire')) lowCount += lows.A;
    const dluoScope = dashScope.includes('Mastication'); // seule la mastication a des DLUO

    // Ventes 30 j
    const saleConsoCost = (s) => s.items.filter(i => i.kind === 'C').reduce((a, i) => a + Pricing.saleItemCost(i), 0);
    // Coût de revient des marchandises vendues (mastication + accessoires) — figé à la vente si dispo, sinon estimé.
    const saleCogs = (s) => (s.items || []).filter(i => i.kind === 'M' || i.kind === 'A').reduce((a, i) => a + Pricing.saleItemCost(i), 0);
    // CA accessoires (fait main) d'une vente — cotise à un taux URSSAF différent (artisanat) de la mastication.
    const saleAccCA = (s) => (s.items || []).filter(i => i.kind === 'A').reduce((a, i) => a + U.num(i.price) * U.num(i.qty), 0);
    const socStd = U.num(S.socialTaxRate) / 100;
    const socHM = Pricing.socialRateHandmade() / 100;
    // Cotisations d'une vente : accessoires au taux fait main, reste (mastication + port encaissé) au taux marchandises.
    const saleCotis = (accCA, otherCA) => (accCA * socHM + otherCA * socStd) * Pricing.urssafK();   // assujetti : base HT
    // Frais de paiement par processeur : SumUp (ventes directes CB + marchés/retour d'événement)
    // et Stripe (ventes en ligne du site WordPress). Virement & espèces = 0 frais.
    // Le port encaissé passe par le même processeur → il subit aussi la commission.
    const cardRate = U.num(S.cardFeeRate) / 100, stripeRate = U.num(S.stripeFeeRate) / 100;
    const saleCardBase = (s) => (s.payment === 'sumup' || s.payment === 'stripe') ? U.num(s.total) + U.num(s.shippingFeeCollected) : 0;
    const saleProcFee = (s) => s.payment === 'sumup' ? saleCardBase(s) * cardRate : s.payment === 'stripe' ? saleCardBase(s) * stripeRate : 0;
    const cutoff = Date.now() - 30 * 86400000;
    const recent = st.sales.filter(s => !s.cancelled && s.ts >= cutoff);
    const ca = recent.reduce((a, s) => a + U.num(s.total), 0);
    const caCB = recent.reduce((a, s) => a + saleCardBase(s), 0);
    const fees = recent.reduce((a, s) => a + saleProcFee(s), 0);
    const shipping30 = recent.reduce((a, s) => a + U.num(s.shippingCost), 0);
    const shipFee30 = recent.reduce((a, s) => a + U.num(s.shippingFeeCollected), 0);
    const boxCost30 = recent.reduce((a, s) => a + saleConsoCost(s), 0);
    const caAcc30 = recent.reduce((a, s) => a + saleAccCA(s), 0);
    const eventFee30 = recent.reduce((a, s) => a + Pricing.eventCost(s), 0);
    const cogs30 = recent.reduce((a, s) => a + saleCogs(s), 0);

    // Tri par colonne de la vue d'ensemble (comme l'ancienne appli).
    const dashSort = this._dashSort || { field: 'type', dir: 'asc' };
    const dashDir = dashSort.dir === 'desc' ? -1 : 1;
    overview.sort((a, b) => {
      if (dashSort.field === 'name') return dashDir * U.sortFr(a.name, b.name);
      if (dashSort.field === 'stock') return dashDir * (a.stock - b.stock);
      if (dashSort.field === 'buy') return dashDir * (a.buy - b.buy);
      if (dashSort.field === 'sell') return dashDir * ((a.sell || 0) - (b.sell || 0));
      return dashDir * U.sortFr(a.type + a.name, b.type + b.name); // 'type' (défaut)
    });
    const dashSortHead = (key, lbl) => `<span class="sortable ${dashSort.field === key ? 'active' : ''}" onclick="App.setDashSort('${key}')">${lbl} ${dashSort.field === key ? (dashSort.dir === 'asc' ? '▲' : '▼') : '⇕'}</span>`;

    // Répartitions pour les graphiques (camemberts cliquables)
    const meatCounts = {};
    inv.forEach(r => { const k = r.meat || 'Autre'; meatCounts[k] = (meatCounts[k] || 0) + 1; });
    const catCounts = {};
    acc.forEach(r => { const k = r.category || 'Autre'; catCounts[k] = (catCounts[k] || 0) + 1; });

    // Valorisation agrégée par type de viande / catégorie accessoire + CA par mois —
    // contenu fusionné depuis l'ancienne page "Synthèses" (Antho : pas d'intérêt à
    // avoir une page séparée qui ne fait que ré-agréger ce qui est déjà visible
    // produit par produit dans la Vue d'ensemble ci-dessous).
    const byMeat = {};
    inv.forEach(r => {
      const m = byMeat[r.meat] = byMeat[r.meat] || { n: 0, kg: 0, pieces: 0, buy: 0, sell: 0 };
      m.n++; m.kg += r.kg; m.pieces += r.pieces; m.buy += r.buy; m.sell += r.sell;
    });
    const meatKeys = Object.keys(byMeat).sort(U.sortFr);
    const totM = Object.values(byMeat).reduce((a, m) => ({ buy: a.buy + m.buy, sell: a.sell + m.sell, n: a.n + m.n }), { buy: 0, sell: 0, n: 0 });

    const byCat = {};
    acc.forEach(a => {
      const c = byCat[a.category] = byCat[a.category] || { n: 0, q: 0, buy: 0, sell: 0 };
      c.n++; c.q += a.total; c.buy += a.buy; c.sell += a.sell;
    });

    const byMonth = {};
    st.sales.filter(s => !s.cancelled).forEach(s => {
      const k = U.monthKey(s.ts);
      byMonth[k] = byMonth[k] || { ca: 0, caAcc: 0, cogs: 0, cb: 0, fee: 0, n: 0, shipping: 0, shipFee: 0, boxCost: 0, eventFee: 0 };
      byMonth[k].ca += U.num(s.total); byMonth[k].caAcc += saleAccCA(s); byMonth[k].n++;
      byMonth[k].cogs += saleCogs(s);
      byMonth[k].cb += saleCardBase(s); byMonth[k].fee += saleProcFee(s);
      byMonth[k].eventFee += Pricing.eventCost(s);
      byMonth[k].shipping += U.num(s.shippingCost);
      byMonth[k].shipFee += U.num(s.shippingFeeCollected);
      byMonth[k].boxCost += saleConsoCost(s);
    });
    const monthKeys = Object.keys(byMonth).sort().reverse().slice(0, 12);
    const uvMaint = Pricing.fixedOverheadMonthly(); // entretien UV + amortissement de tout le matériel, réparti par mois (0 si non renseigné)

    /* ── Compta par période (2026-09-26) : mêmes formules que l'ancien tableau mensuel, réutilisées
       par le Récapitulatif (30 j / année / 12 mois / depuis le début + comparaison N-1) et par le
       tableau « Chiffre d'affaires » en vue Par mois / Par an (+ ligne Total). Aucune donnée n'est
       stockée : tout est recalculé depuis les ventes, conservées depuis le début. */
    const activeSales = st.sales.filter(s => !s.cancelled);
    const aggSales = list => {
      const m = { n: 0, ca: 0, caAcc: 0, cogs: 0, fee: 0, caCB: 0, shipFee: 0, shipping: 0, boxCost: 0, eventFee: 0, partner: 0 };
      list.forEach(s => {
        m.n++; m.ca += U.num(s.total); m.caAcc += saleAccCA(s); m.cogs += saleCogs(s);
        m.fee += saleProcFee(s); m.caCB += saleCardBase(s); m.shipFee += U.num(s.shippingFeeCollected);
        m.shipping += U.num(s.shippingCost); m.boxCost += saleConsoCost(s); m.eventFee += Pricing.eventCost(s); m.partner += Pricing.partnerCost(s);
      });
      return m;
    };
    // from / to = bornes de la période (timestamp ou 'AAAA-MM-JJ') : sert à lire les frais de livraison sur achats + frais généraux, comme la Compta (Compta.chargesPeriod)
    const finish = (m, months, from, to) => {
      const vr = U.num(S.vatRate), tva = vr > 0 ? m.ca * vr / (100 + vr) : 0;
      const marge = m.ca - m.cogs, cotis = saleCotis(m.caAcc, m.ca - m.caAcc + m.shipFee), fixed = uvMaint * months;
      const ch = Compta.chargesPeriod(from, to), charges = ch.portBuy + ch.expensed;
      const net = marge + m.shipFee - m.fee - m.shipping - m.boxCost - m.eventFee - m.partner - cotis - fixed - charges - (S.vatActive ? tva : 0);
      return { ...m, tva, marge, cotis, fixed, charges, net };
    };
    const monthIdx = ts => { const d = new Date(ts); return d.getFullYear() * 12 + d.getMonth(); };
    const nowIdx = monthIdx(Date.now());
    // 1er mois = 1re vente OU 1re facture (comme la Compta : les charges d'un mois sans vente comptent aussi)
    const buyIdxs = (Achats.list() || []).map(p => { const [y, mo] = String(p.date).slice(0, 7).split('-').map(Number); return y * 12 + mo - 1; }).filter(x => x > 0);
    const allIdxs = activeSales.map(x => monthIdx(x.ts)).concat(buyIdxs);
    const firstIdx = allIdxs.length ? Math.min(...allIdxs) : nowIdx;
    // Périodes du récapitulatif (+ période de comparaison)
    const DAY = 86400000, now = Date.now(), d0 = new Date();
    const yStart = new Date(d0.getFullYear(), 0, 1).getTime();
    const lyStart = new Date(d0.getFullYear() - 1, 0, 1).getTime();
    const lySame = new Date(d0.getFullYear() - 1, d0.getMonth(), d0.getDate(), 23, 59, 59).getTime();
    const periods = {
      '30d': { label: '30 derniers jours', from: now - 30 * DAY, to: now, months: 1, cmp: { from: now - 60 * DAY, to: now - 30 * DAY, label: 'les 30 jours précédents' } },
      year: { label: 'Cette année', from: yStart, to: now, months: d0.getMonth() + 1, cmp: { from: lyStart, to: lySame, label: 'la même période en ' + (d0.getFullYear() - 1) } },
      '12m': { label: '12 derniers mois', from: now - 365 * DAY, to: now, months: 12, cmp: { from: now - 730 * DAY, to: now - 365 * DAY, label: 'les 12 mois précédents' } },
      all: { label: 'Depuis le début', from: 0, to: now, months: Math.max(1, nowIdx - firstIdx + 1), cmp: null }
    };
    const rp = periods[this._recapPeriod] ? this._recapPeriod : 'year';
    const P = periods[rp];
    const inRange = (a, b) => activeSales.filter(x => x.ts >= a && x.ts <= b);
    const R = finish(aggSales(inRange(P.from, P.to)), P.months, P.from, P.to);
    const C = P.cmp ? finish(aggSales(inRange(P.cmp.from, P.cmp.to)), P.months, P.cmp.from, P.cmp.to) : null;
    // Bloc héros (2026-12-09, design verre) : courbe du chiffre d'affaires + marge brute sur la période choisie.
    // Période (2026-12-16) : pilule Ce mois / 3 / 6 / 12 mois / Cette année + menu « Autre » (années passées, depuis le début, dates au choix). Calcul : Stats.dashPeriod (testé, n° 60).
    const firstTs = new Date(Math.floor(firstIdx / 12), firstIdx % 12, 1).getTime();
    const HP = Stats.dashPeriod(this.heroPeriod(), d0, firstTs), hp = HP.per;
    const hRows = HP.buckets.map(b => ({ b, r: aggSales(inRange(b.from, b.to)) }));
    const HR = finish(aggSales(inRange(HP.from, HP.to)), HP.months, HP.from, HP.to);
    const HC = HP.cmp ? aggSales(inRange(HP.cmp.from, HP.cmp.to)) : null;
    const hDelta = HC && HC.ca ? Math.round((HR.ca - HC.ca) / Math.abs(HC.ca) * 100) : null;
    const pastYears = [...new Set(allIdxs.map(i => Math.floor(i / 12)))].filter(y => y < d0.getFullYear()).sort((a, b) => b - a);
    const isQuick = Stats.dashPeriodQuick.some(([k]) => k === hp), isCustom = hp.startsWith('c:');
    const otherOpts = [['', isQuick ? 'Autre période…' : 'Autre…']].concat(pastYears.map(y => ['y:' + y, 'Année ' + y]), [['all', 'Depuis le début'], ['custom', 'Dates au choix…']]);
    const granTxt = { day: 'jour par jour', week: 'semaine par semaine', month: 'mois par mois', year: 'année par année' }[HP.gran];
    const [cA, cB] = isCustom ? hp.slice(2).split(':') : ['', ''];
    // Chiffre du jour / de la semaine / du mois dans l'infobulle : titre complet (« 3 déc. 2026 », « semaine du 7 déc. », « déc. 2026 »)
    const tipOf = b => { const a = new Date(b.from); return HP.gran === 'day' ? a.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long' }) : HP.gran === 'week' ? 'Semaine du ' + a.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) : HP.gran === 'month' ? a.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) : String(a.getFullYear()); };
    this._heroData = { labels: hRows.map(x => x.b.label), tips: hRows.map(x => tipOf(x.b)), ca: hRows.map(x => Math.round(x.r.ca * 100) / 100), marge: hRows.map(x => Math.round((x.r.ca - x.r.cogs) * 100) / 100) };
    const heroHTML = `<section class="card hero sensitive">
        <div class="hero-head"><h2>${U.icon('trending-up')} Chiffre d'affaires</h2>
          <div class="hero-per${isQuick ? '' : ' more-on'}">${U.seg(Stats.dashPeriodQuick.map(([k, l]) => ({ l, on: hp === k, js: `App.setHeroPeriod('${k}')` })), { sm: true, scroll: true, label: 'Période du chiffre d\'affaires' })}
            <select class="hero-more" aria-label="Autre période" onchange="App.setHeroPeriod(this.value)">${otherOpts.map(([k, l]) => `<option value="${k}"${(k === hp || (k === 'custom' && isCustom)) ? ' selected' : ''}>${l}</option>`).join('')}</select></div></div>
        ${isCustom ? `<div class="hero-dates"><label>Du <input type="date" value="${cA}" max="${cB}" onchange="App.setHeroDates(this.value, null)"></label><label>au <input type="date" value="${cB}" min="${cA}" onchange="App.setHeroDates(null, this.value)"></label></div>` : ''}
        <p class="hero-sub">${HP.label === HP.range || isCustom ? '' : U.esc(HP.label) + ' : '}${U.esc(HP.range)} · ${granTxt}${HP.cmp ? ` · comparé à ${U.esc(HP.cmp.label)}` : ''}</p>
        <div class="hero-figs"><span class="hero-big">${U.eur(HR.ca)}</span>${hDelta !== null ? `<span class="delta ${hDelta >= 0 ? 'up' : 'down'}" title="Comparé à ${HP.cmp.label} (${U.eur(HC.ca)})">${hDelta >= 0 ? '↗ +' : '↘ '}${hDelta} %</span>` : ''}
          <span class="hero-mini"><span>Marge brute</span><b>${U.eur(HR.marge)}</b></span><span class="hero-mini"><span>Bénéfice net</span><b>${U.eur(HR.net)}</b></span><span class="hero-mini"><span>Ventes</span><b>${HR.n}</b></span></div>
        <div class="hero-chart"><canvas id="chartHero"></canvas></div>
      </section>`;
    /* Profil équipe (2026-12-10) : pas de chiffres d'affaires ni de marges (avant : floutés). À la place, les raccourcis de son travail. */
    const T = this.isTeam;
    const teamHTML = !T ? '' : (() => {
      const me = typeof Team !== 'undefined' ? Team.meId() : '';
      const todoN = typeof Todo !== 'undefined' ? Todo.list().filter(t => t.status !== 'done' && (Todo.to(t) === me || Todo.to(t) === '*')).length : 0;
      const invN = typeof Inventaire !== 'undefined' && Inventaire.pendingCount ? Inventaire.pendingCount() : 0;
      const go = (js, ico, label, sub, n) => `<button type="button" class="team-go" onclick="${js}">${U.icon(ico)}<span><b>${label}</b><small class="muted">${sub}</small></span>${n ? `<span class="badge warn num">${n}</span>` : ''}</button>`;
      return `<section class="card team-home">
        <h2>${U.icon('hand')} Raccourcis</h2>
        <div class="team-go-grid">
          ${go("Stock.tab='mastication';App.go('stock')", 'package', 'Stock', 'lots, transferts box ⇄ événement')}
          ${go("App.go('inventaire')", 'clipboard-list', 'Inventaire', 'compter en plusieurs fois', invN)}
          ${go("Equipe.go('taches')", 'notebook-pen', 'Tâches', 'ma to-do et celle de l’équipe', todoN)}
          ${go("App.go('reception')", 'package', 'Réception', 'commandes à recevoir')}
          ${go("App.go('params')", 'settings', 'Emplacements', 'ranger le stock événement')}
        </div>
      </section>`;
    })();
    // Commandes du site en attente (paniers créés depuis WooCommerce) : les plus récentes d'abord
    const wooList = (st.baskets || []).filter(b => b.woo && !b.woo.cancelled).sort((a, b) => (b.ts || 0) - (a.ts || 0));
    const wooTot = r => U.num(r.woo.total) || (r.items || []).reduce((a, b) => a + U.num(b.price) * U.num(b.qty), 0) * (1 - Math.min(99, U.num(r.reduction)) / 100) + (U.num(r.livraison) > 0 ? U.num(r.livraison) : 0);
    const wooHTML = this.isViewer ? '' : `<section class="card woo-card">
        <h2 style="display:flex;align-items:center;gap:8px;">${U.icon('shopping-bag')} Commandes en ligne <span class="chip-woo">WooCommerce</span></h2>
        ${wooList.length ? `<div class="woo-note"><span class="pulse-dot"></span><span><b>${wooList.length} commande${wooList.length > 1 ? 's' : ''} à préparer.</b> Nom, adresse et téléphone du client sont déjà remplis.</span></div>
          ${wooList.slice(0, 4).map(b => { const nb = (b.items || []).reduce((a, i) => a + U.num(i.qty), 0); const c = Clients.find ? Clients.find(b.name) : null; return `<a class="notif-item" href="javascript:void 0" onclick="Notif.goPaniers()"><span class="ni-ico"><b style="font-size:.8rem">${U.esc(String(b.name || '?').split(/\s+/).map(x => x[0] || '').join('').slice(0, 2).toUpperCase())}</b></span><span class="ni-t"><b>${U.esc(b.name || 'Client du site')}</b><span>n° ${U.esc(b.woo.number || '')}${c && c.city ? ' · ' + U.esc(c.city) : ''} · ${Notif._ago(b.ts)}</span></span><span class="ni-r sensitive">${U.eur(wooTot(b))}<span>${nb} article${nb > 1 ? 's' : ''}</span></span></a>`; }).join('')}`
          : `<div class="woo-note"><span class="pulse-dot"></span><span>Aucune commande en attente.</span></div><p class="muted" style="font-size:.88rem;margin:6px 2px 0;">Chaque commande payée sur le site arrive ici et dans <b>Paniers en attente</b>, avec le nom, l'adresse et le téléphone du client. La cloche en haut te prévient.</p>`}
        <button class="btn woo-go" onclick="Notif.goPaniers()">${U.icon('shopping-basket')} Voir les paniers en attente</button>
      </section>`;
    const cmpTxt = (cur, prev, lowerIsGood) => {
      if (!C) return '';
      if (!prev) return cur ? '<span class="cmp muted">nouveau</span>' : '';
      const pct = (cur - prev) / Math.abs(prev) * 100;
      const good = lowerIsGood ? pct <= 0 : pct >= 0;
      return `<span class="cmp ${good ? 'pos' : 'neg'}" title="Comparé à ${P.cmp.label} (${U.eur(prev)})">${pct >= 0 ? '▲ +' : '▼ '}${Math.round(pct)} %</span>`;
    };
    const tile = (label, val, key, opts = {}) => `<div class="kpi recap-tile sensitive ${opts.cls || ''}"><div class="v ${opts.vcls || ''}">${U.eur(val)}</div><div class="l">${label}</div>${C && key ? cmpTxt(val, C[key], opts.lowerIsGood) : ''}</div>`;
    const recapHTML = `
      <div class="card mt dash-recap">
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px;">
          <h2 style="margin:0 12px 0 0;">🧾 Récapitulatif</h2>
          ${U.seg(Object.entries(periods).map(([k, v]) => ({ l: v.label, on: k === rp, js: `App._recapPeriod='${k}';App.renderDashboard()` })), { sm: true, scroll: true, label: 'Période du récapitulatif' })}
        </div>
        <div class="recap-grid">
          ${tile('Chiffre d\'affaires', R.ca, 'ca')}
          ${tile('Coût de revient', R.cogs, 'cogs', { lowerIsGood: true })}
          ${tile('Marge brute', R.marge, 'marge', { vcls: R.marge >= 0 ? 'pos' : 'neg' })}
          ${tile('Frais de paiement', R.fee, 'fee', { lowerIsGood: true })}
          ${tile('Port encaissé', R.shipFee, 'shipFee')}
          ${tile('Frais d\'envoi', R.shipping, 'shipping', { lowerIsGood: true })}
          ${tile('Stand, repas & déplacement', R.eventFee, 'eventFee', { lowerIsGood: true })}
          ${Partners.active() ? tile('Reversements partenaires', R.partner, 'partner', { lowerIsGood: true }) : ''}
          ${tile('Cartons & conso.', R.boxCost, 'boxCost', { lowerIsGood: true })}
          ${uvMaint ? tile('Entretien / amortissement', R.fixed, 'fixed', { lowerIsGood: true }) : ''}
          ${R.charges > 0.005 || (C && C.charges > 0.005) ? tile('Frais de livraison & frais généraux', R.charges, 'charges', { lowerIsGood: true }) : ''}
          ${tile('Cotisations URSSAF', R.cotis, 'cotis', { lowerIsGood: true })}
          ${tile('Bénéfice net', R.net, 'net', { cls: 'recap-net', vcls: R.net >= 0 ? 'pos' : 'neg' })}
        </div>
        <p class="muted mb0" style="font-size:.82rem;margin-top:8px;">${R.n} vente(s) sur la période « ${P.label} »${C ? ` · ▲▼ = évolution par rapport à ${P.cmp.label}` : ''}. Paiement par carte : ${U.eur(R.caCB)} (SumUp ${U.pct(S.cardFeeRate)} / Stripe ${U.pct(S.stripeFeeRate)}).</p>
      </div>`;
    // Tableau CA : par mois (tous les mois) ou par an, + Total
    const caView = this._caView === 'year' ? 'year' : 'month';
    const groups = {};
    activeSales.forEach(x => { const d = new Date(x.ts); const k = caView === 'year' ? String(d.getFullYear()) : U.monthKey(d); (groups[k] = groups[k] || []).push(x); });
    // un mois / une année sans vente mais avec une facture reste listé (sinon le total ne serait pas celui de la Compta)
    Object.keys(Compta.chargesPeriod('0000-01-01', '9999-12-31').byMonth).forEach(mk => { const k = caView === 'year' ? mk.slice(0, 4) : mk; if (!groups[k]) groups[k] = []; });
    const monthsOf = k => {
      if (caView === 'month') return 1;
      const y = +k; const a = Math.max(y * 12, firstIdx), b = Math.min(y * 12 + 11, nowIdx);
      return Math.max(1, b - a + 1);
    };
    const caRows = Object.keys(groups).sort().reverse().map(k => ({ k, r: finish(aggSales(groups[k]), monthsOf(k), caView === 'year' ? k + '-01-01' : k + '-01', caView === 'year' ? k + '-12-31' : k + '-31') }));
    const caTotal = finish(aggSales(activeSales), caRows.reduce((a, x) => a + (caView === 'month' ? 1 : monthsOf(x.k)), 0), '0000-01-01', '9999-12-31');
    const caRow = (label, r, bold) => `<tr${bold ? ' style="font-weight:700;border-top:2px solid var(--caramel);"' : ''}><td class="col-name"><b>${label}</b></td><td class="num">${r.n}</td><td class="num sensitive">${U.eur(r.ca)}</td>
          <td class="num sensitive neg">${r.cogs ? '− ' + U.eur(r.cogs) : '—'}</td><td class="num sensitive ${r.marge >= 0 ? 'pos' : 'neg'}">${U.eur(r.marge)}</td><td class="num sensitive neg">${r.fee ? '− ' + U.eur(r.fee) : '—'}</td><td class="num sensitive pos">${r.shipFee ? '+ ' + U.eur(r.shipFee) : '—'}</td><td class="num sensitive neg">${r.shipping ? '− ' + U.eur(r.shipping) : '—'}</td><td class="num sensitive neg">${r.eventFee ? '− ' + U.eur(r.eventFee) : '—'}</td>${Partners.active() ? `<td class="num sensitive neg">${r.partner ? '− ' + U.eur(r.partner) : '—'}</td>` : ''}<td class="num sensitive neg">${r.boxCost ? '− ' + U.eur(r.boxCost) : '—'}</td>${uvMaint ? `<td class="num sensitive neg" title="Entretien imprimante UV + amortissement de tout le matériel, réparti par mois">− ${U.eur(r.fixed)}</td>` : ''}<td class="num sensitive neg" title="Frais de livraison facturés par tes fournisseurs + outillage, frais généraux et investissements non amortis (comme la Compta)">${r.charges ? '− ' + U.eur(r.charges) : '—'}</td><td class="num sensitive neg">− ${U.eur(r.cotis)}</td>${S.vatActive ? `<td class="num sensitive neg" title="TVA reversée — déduite du bénéfice (assujetti)">${r.tva ? '− ' + U.eur(r.tva) : '—'}</td>` : `<td class="num sensitive pos" title="TVA contenue dans le CA — conservée dans ton bénéfice (non assujetti)">${r.tva ? U.eur(r.tva) : '—'}</td>`}<td class="num sensitive ${r.net >= 0 ? 'pos' : 'neg'}">${U.eur(r.net)}</td></tr>`;

    this.mount(`
      <div class="view-title"><h1>${this.role === 'team' ? "Bonjour l'équipe" : this.role === 'viewer' ? 'Bienvenue' : 'Bonjour Antho'}</h1><span class="sub">${new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        <span class="dash-apps"><a class="btn btn-ghost fit" style="text-decoration:none" href="#/agenda">${U.icon('calendar')} Agenda</a><a class="btn btn-ghost fit" style="text-decoration:none" href="#/caisse">${U.icon('euro')} Caisse</a></span></div>
      ${Backup.dashAlert()}
      <div class="dash-top">${T ? teamHTML : heroHTML}${wooHTML}</div>
      <div class="grid c4">
        ${T ? '' : `<div class="kpi sensitive" onclick="Stock.tab='mastication';App.go('stock')"><div class="v">${U.eur(valAchat)}</div><div class="l">Valeur stock (achat)</div></div>
        <div class="kpi good sensitive" onclick="Stock.tab='mastication';App.go('stock')"><div class="v">${U.eur(valVente)}</div><div class="l">Valeur stock (vente TTC)</div></div>`}
        <div class="kpi info2" onclick="Stock.tab='mastication';App.go('stock')"><div class="v">${nbProduits}</div><div class="l">Produits (${enStock} en stock)</div></div>
        <div class="kpi ${lowCount ? 'warn' : 'good'}" onclick="Stock.openLow('${dashScope.length === 1 ? ({ Mastication: 'mastication', 'Matières premières': 'materiaux', Consommable: 'conso', Accessoire: 'A' })[dashScope[0]] : 'all'}')"><div class="v">${lowCount}</div><div class="l">Alertes stock (seuils atteints)</div></div>
        <div class="kpi ${T ? '' : 'kpi-fullblur'} ${!dluoScope ? '' : alerts.length ? 'bad' : 'good'}" onclick="Stock.tab='peremptions';App.go('stock')"><div class="v">${dluoScope ? alerts.length : '—'}</div><div class="l">Dates critiques (DLUO ≤ ${S.dluoAlertDays} j)</div></div>
      </div>

      <div class="card mt dash-scope-bar" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
        <span class="muted" style="font-size:.85rem;margin-right:4px;">Afficher :</span>
        ${U.seg([['Mastication', '🥩 Mastication'], ['Matières premières', '🧵 Matières premières'], ['Consommable', '📦 Consommables'], ['Accessoire', '🐕 Accessoires']].map(([k, l]) => ({ l, on: dashScope.includes(k), js: `App.toggleDashScope('${k}')` })), { full: true, wrap: true, label: 'Catégories affichées (plusieurs possibles)' })}
        <button class="btn-ghost btn-sm" style="flex:0 0 auto;" onclick="App.setAllDashScope(${dashScope.length === this.dashScopeAll.length ? 'false' : 'true'})">${dashScope.length === this.dashScopeAll.length ? 'Tout décocher' : 'Tout afficher'}</button>
      </div>

      <div class="grid c2 mt">
        <div class="card">
          <h2>🥩 Répartition par type de viande</h2>
          ${Object.keys(meatCounts).length ? `<div style="position:relative;height:240px;"><canvas id="chartMeat"></canvas></div>` : `<p class="muted">Aucun produit.</p>`}
        </div>
        <div class="card">
          <h2>🐕 Répartition par type (accessoires)</h2>
          ${Object.keys(catCounts).length ? `<div style="position:relative;height:240px;"><canvas id="chartCat"></canvas></div>` : `<p class="muted">Aucun accessoire.</p>`}
        </div>
      </div>

      <details class="fold dash-section" id="dashOverview" ${this._dashOverviewOpen ? 'open' : ''} ontoggle="App._dashOverviewOpen=this.open">
        <summary><span>📋 Vue d'ensemble des produits <span class="muted" style="font-weight:400;">(${overview.length})</span></span></summary>
        <div class="fold-body">
        <div class="toolbar mb0">
          <div class="fg" style="max-width:300px;"><input id="dash_q" placeholder="🔍 Rechercher un produit, un type…" value="${U.esc(this._dashQ || '')}" oninput="App._dashQ=this.value;App.renderDashboard();U.refocus('dash_q')"></div>
        </div>
        ${overview.length ? `<div class="table-wrap"><table><thead><tr>
            <th class="col-name">Produit</th><th>${dashSortHead('type', 'Catégorie / Type')}</th>
            <th class="num">${dashSortHead('stock', 'Stock')}</th>
            <th class="num">${dashSortHead('buy', 'Valeur achat')}</th>
            <th class="num">${dashSortHead('sell', 'Valeur vente')}</th></tr></thead>
          <tbody>${overview.map(r => { const href = this.dashRowHref(r); const nameEl = href ? `<a href="${href}" style="text-decoration:none;color:inherit;" title="Ouvrir dans Stock">${U.esc(r.name)}</a>` : U.esc(r.name); return `<tr>
            <td class="col-name"><b>${nameEl}</b> ${r.unlinked ? '<span class="badge warn" title="Ce produit du stock n&#39;est pas relié à un tarif du catalogue">non relié</span>' : ''} ${r.nv > 1 ? `<span class="muted">(${r.nv} var.)</span>` : ''}</td>
            <td><span class="badge ${r.cat === 'Accessoire' ? 'main-sup' : r.cat === 'Matières premières' ? 'info' : r.cat === 'Consommable' ? 'yellow' : 'info'}">${U.esc(r.type)}</span> <span class="muted" style="font-size:.74rem;">${r.cat}</span></td>
            <td class="num">${r.stockLabel}</td>
            <td class="num sensitive">${U.eur(r.buy)}</td>
            <td class="num sensitive">${r.sell != null ? U.eur(r.sell) : '<span class="muted">—</span>'}</td></tr>`; }).join('')}
          </tbody></table></div>` : `<div class="empty"><span class="big">📦</span>Aucun résultat pour ce filtre. Importe ton calculateur et ton stock depuis <b>Paramètres → Import</b>.</div>`}
        </div>
      </details>

      ${T ? '' : `<div class="grid c2 mt">
        <details class="fold dash-section" ${this._dashValMeatOpen ? 'open' : ''} ontoggle="App._dashValMeatOpen=this.open">
          <summary><span>🥩 Valorisation par type de viande</span></summary>
          <div class="fold-body">
          <div class="table-wrap"><table><thead><tr><th class="col-name">Viande</th><th class="num">Poids</th><th class="num">Pièces</th><th class="num">Val. achat</th><th class="num">Val. vente TTC</th><th class="num">Marge pot.</th></tr></thead>
          <tbody>${meatKeys.map(k => { const m = byMeat[k]; return `<tr><td class="col-name"><b>${U.esc(k)}</b> <span class="muted">(${m.n})</span></td>
            <td class="num">${m.kg ? U.qty(m.kg) + ' kg' : '—'}</td><td class="num">${m.pieces ? U.qty(m.pieces) + ' pc' : '—'}</td>
            <td class="num sensitive">${U.eur(m.buy)}</td><td class="num sensitive">${U.eur(m.sell)}</td>
            <td class="num sensitive ${m.sell - m.buy >= 0 ? 'pos' : 'neg'}">${U.eur(m.sell - m.buy)}</td></tr>`; }).join('') || '<tr><td colspan="6" class="muted">Aucun produit.</td></tr>'}</tbody>
          <tfoot><tr><th>Total (${totM.n})</th><th></th><th></th><th class="num sensitive">${U.eur(totM.buy)}</th><th class="num sensitive">${U.eur(totM.sell)}</th><th class="num sensitive">${U.eur(totM.sell - totM.buy)}</th></tr></tfoot></table></div>
          </div>
        </details>
        <details class="fold dash-section" ${this._dashValCatOpen ? 'open' : ''} ontoggle="App._dashValCatOpen=this.open">
          <summary><span>🐕 Valorisation par type (accessoires)</span></summary>
          <div class="fold-body">
          <div class="table-wrap"><table><thead><tr><th class="col-name">Type</th><th class="num">Qté</th><th class="num">Coût de revient</th><th class="num">Val. vente TTC</th><th class="num">Marge pot.</th></tr></thead>
          <tbody>${Object.keys(byCat).sort(U.sortFr).map(k => { const c = byCat[k]; return `<tr><td class="col-name"><b>${U.esc(k)}</b> <span class="muted">(${c.n})</span></td><td class="num">${U.qty(c.q)}</td>
            <td class="num sensitive">${U.eur(c.buy)}</td><td class="num sensitive">${U.eur(c.sell)}</td>
            <td class="num sensitive pos">${U.eur(c.sell - c.buy)}</td></tr>`; }).join('') || '<tr><td colspan="5" class="muted">Aucun accessoire.</td></tr>'}</tbody></table></div>
          </div>
        </details>
      </div>

      ${recapHTML}

      <details class="fold dash-section mt" ${this._dashCAOpen ? 'open' : ''} ontoggle="App._dashCAOpen=this.open">
        <summary><span>💶 Chiffre d'affaires ${caView === 'year' ? 'par an' : 'par mois'}</span></summary>
        <div class="fold-body">
        <div style="display:flex;gap:8px;margin-bottom:10px;">
          <button class="${caView === 'month' ? 'btn-cta' : 'btn-ghost'} btn-sm" onclick="App._caView='month';App.renderDashboard()">Par mois</button>
          <button class="${caView === 'year' ? 'btn-cta' : 'btn-ghost'} btn-sm" onclick="App._caView='year';App.renderDashboard()">Par an</button>
        </div>
        <div class="table-wrap"><table><thead><tr><th class="col-name">${caView === 'year' ? 'Année' : 'Mois'}</th><th class="num">Ventes</th><th class="num">CA total</th><th class="num">Coût revient</th><th class="num">Marge brute</th><th class="num">Frais paiement</th><th class="num">Port encaissé</th><th class="num">Frais d'envoi réel</th><th class="num">Stand, repas & déplac.</th>${Partners.active() ? '<th class="num" title="Pourcentage reversé aux partenaires (codes affiliés)">Reversements partenaires</th>' : ''}<th class="num">Coût cartons</th>${uvMaint ? '<th class="num">Entretien matériel</th>' : ''}<th class="num" title="Frais de livraison facturés par tes fournisseurs (factures Achats) + outillage, frais généraux et investissements non amortis : comme en Compta">Livraison &amp; frais généraux</th><th class="num">Cotisations URSSAF (${U.pct(S.socialTaxRate)} / ${U.pct(Pricing.socialRateHandmade())})</th><th class="num">TVA ${S.vatActive ? '(reversée)' : '(conservée)'}</th><th class="num">Bénéfice net</th></tr></thead>
        <tbody>${caRows.map(x => caRow(caView === 'year' ? x.k : x.k.split('-').reverse().join('/'), x.r)).join('') || `<tr><td colspan="${(uvMaint ? 15 : 14) + (Partners.active() ? 1 : 0)}" class="muted">Aucune vente enregistrée.</td></tr>`}${caRows.length > 1 ? caRow('Total', caTotal, true) : ''}</tbody></table></div>
        <p class="muted help mt">"Coût revient" = coût d'achat/de fabrication des produits vendus (mastication : coût réel des lots ; accessoires : matières + main d'œuvre), figé à la vente ou estimé au coût actuel pour les ventes antérieures. "Marge brute" = CA − coût revient. "Frais paiement" = commission ${U.pct(S.cardFeeRate)} SumUp (ventes directes CB + marchés / retours d'événement) et ${U.pct(S.stripeFeeRate)} Stripe (ventes en ligne du site) ; virement et espèces = 0 frais. "Cotisations URSSAF" = ${U.pct(S.socialTaxRate)} sur la mastication (vente de marchandises) + ${U.pct(Pricing.socialRateHandmade())} sur les accessoires (fait main / artisanat), calculées ligne par ligne selon la nature du produit ; le port encaissé cotise au taux marchandises. Reste à déclarer/payer réellement à l'URSSAF, déjà déduit ici du bénéfice net. "TVA" = TVA contenue dans le CA (au taux ${U.pct(S.vatRate)}) : ${S.vatActive ? '<b>reversée</b> (assujetti) → déduite du bénéfice net.' : '<b>conservée</b> dans ton bénéfice (non assujetti) — elle sera déduite automatiquement le jour où tu coches « Je suis assujetti à la TVA » ci-dessus.'} "Port encaissé" = frais de livraison facturés au client (sous le seuil réglé en Paramètres) ; "Frais d'envoi réel" = ce que tu as payé au transporteur ; "Stand, repas & déplac." = coût de l'emplacement + repas de midi + trajet (km × carburant + péages) d'un marché/événement (saisis au retour d'événement, modifiables dans l'historique des ventes) ; "Coût cartons" = coût des consommables utilisés dans le ticket.${uvMaint ? ` "Entretien matériel" = entretien de l'imprimante UV (filtres + cartouches de nettoyage + main d'œuvre) + amortissement de tout le matériel de l'atelier (imprimante, extracteur, scelleuse… réglés en Paramètres → Réglages financiers), réparti par mois (${U.eur(uvMaint)}/mois) — charge fixe indépendante du volume vendu.` : ''}</p>
        </div>
      </details>

      <p class="muted help mt" style="font-size:.82rem;">📊 Revenus face aux dépenses, rentabilité par activité (mastication / accessoires) : <a href="#/stats" onclick="Stats.tab='ca'">Statistiques → Revenus &amp; dépenses</a>.</p>`}

`);

    this.renderCharts(meatCounts, catCounts);
    this.renderHeroChart();
  },

  /* ================= GRAPHIQUES (camemberts cliquables) ================= */
  _charts: {},
  /* Courbe du bloc héros : chiffre d'affaires (caramel, rempli en dégradé) + marge brute (beige, fine) */
  /* Période choisie pour le bloc « Chiffre d'affaires » (gardée sur cet appareil). Anciennes valeurs 'year' / '12m' toujours comprises. */
  heroPeriod() {
    if (this._heroPeriod === undefined) { try { this._heroPeriod = localStorage.getItem('touffu_heroPeriod') || 'year'; } catch (e) { this._heroPeriod = 'year'; } }
    return this._heroPeriod;
  },
  setHeroPeriod(v) {
    if (!v) return this.renderDashboard();
    if (v === 'custom') {   // dates au choix : du 1er du mois à aujourd'hui pour commencer
      const d = new Date(), iso = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
      v = 'c:' + iso(new Date(d.getFullYear(), d.getMonth(), 1)) + ':' + iso(d);
    }
    this._heroPeriod = v;
    try { localStorage.setItem('touffu_heroPeriod', v); } catch (e) {}
    this.renderDashboard();
  },
  setHeroDates(a, b) {
    const cur = String(this.heroPeriod()), m = /^c:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/.exec(cur) || [];
    const A = a || m[1], B = b || m[2]; if (!A || !B) return;
    this.setHeroPeriod('c:' + A + ':' + B);
  },
  renderHeroChart() {
    const cv = document.getElementById('chartHero'), d = this._heroData;
    if (!cv || !d || typeof Chart === 'undefined') return;
    this._charts.chartHero?.destroy();
    this._charts.chartHero = new Chart(cv, {
      type: 'line',
      data: { labels: d.labels, datasets: [
        { label: "Chiffre d'affaires", data: d.ca, borderColor: '#e0a67f', fill: true, pointBackgroundColor: '#fff' },
        { label: 'Marge brute', data: d.marge, borderColor: 'rgba(242,230,216,.75)', borderWidth: 2, borderDash: [5, 5], fill: false, pointBackgroundColor: '#fff' }
      ] },
      options: {
        maintainAspectRatio: false,
        scales: {
          x: { grid: { display: false }, ticks: { color: '#b9c9d2', maxRotation: 0, autoSkipPadding: 10 } },
          y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,.08)' }, ticks: { color: '#b9c9d2', maxTicksLimit: 4, callback: v => U.eur(v) } }
        },
        plugins: { legend: { display: false }, tooltip: { callbacks: { title: it => it.length ? (d.tips || [])[it[0].dataIndex] || it[0].label : '', label: c => ` ${c.dataset.label} : ${U.eur(c.parsed.y)}` } } }
      }
    });
  },
  renderCharts(meatCounts, catCounts) {
    if (typeof Chart === 'undefined') return; // CDN indisponible (hors-ligne) : pas bloquant
    const dark = Theme.get() === 'dark';
    const textColor = dark ? '#eee3d3' : '#1c2b33';
    const borderColor = dark ? '#1c3844' : '#ffffff';
    const palette = U.CHART_COLORS;

    const build = (id, counts, scopeCat) => {
      const canvas = document.getElementById(id); if (!canvas) return;
      this._charts[id]?.destroy();
      const all = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
      const t = U.donutTop(all, all.map(l => counts[l])), labels = t.labels, data = t.data, oth = t.others.length ? labels.length - 1 : -1;
      // « Autres » : pas de filtre unique possible → on le dit au lieu de filtrer sur rien
      const pick = i => i === oth ? U.toast('Part « Autres » : ' + t.others.join(', ') + '. Choisis un type dans le filtre de la vue d\'ensemble.') : this.filterDashboard(labels[i], scopeCat);
      this._charts[id] = new Chart(canvas, {
        type: 'doughnut',
        plugins: [U.donutCenter(textColor, null, scopeCat === 'Mastication' ? 'produits' : 'accessoires')],
        data: { labels, datasets: [{ data: U.donutShown(data), real: data, backgroundColor: U.donutColors(labels.length, oth >= 0) }] },
        options: {
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'right', labels: { color: textColor, font: { family: 'Quicksand', size: 11 } }, onClick: (evt, item) => pick(item.index) },
            tooltip: { callbacks: { label: (c) => ` ${c.label} : ${U.qty(c.dataset.real[c.dataIndex])}`, afterLabel: (c) => c.dataIndex === oth ? t.others.slice(0, 12).map(l => '  · ' + l + ' : ' + U.qty(counts[l])).concat(t.others.length > 12 ? ['  …'] : []) : '' } }
          },
          onClick: (evt, elements) => { if (elements.length) pick(elements[0].index); }
        }
      });
    };
    build('chartMeat', meatCounts, 'Mastication');
    build('chartCat', catCounts, 'Accessoire');
  },

  /* Clic sur une part de camembert : filtre la vue d'ensemble (et donc les KPI du haut,
     qui en dérivent) sur ce type précis, en restreignant le périmètre à sa catégorie
     (ex: cliquer "Sanglier" ne montre que la Mastication Sanglier, pas des matières homonymes). */
  filterDashboard(label, scopeCat) {
    this._dashQ = label;
    if (scopeCat) this._dashScope = [scopeCat];
    this._dashOverviewOpen = true;
    this.renderDashboard();
    setTimeout(() => document.getElementById('dashOverview')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  },

  setDashSort(field) {
    const cur = this._dashSort || { field: 'type', dir: 'asc' };
    this._dashSort = cur.field === field ? { field, dir: cur.dir === 'asc' ? 'desc' : 'asc' } : { field, dir: 'asc' };
    this.renderDashboard();
  },

  toggleDashScope(cat) {
    const cur = this._dashScope || ['Mastication'];
    const i = cur.indexOf(cat);
    this._dashScope = i >= 0 ? cur.filter(c => c !== cat) : [...cur, cat];
    this.renderDashboard();
  },
  setAllDashScope(all) { this._dashScope = all ? [...this.dashScopeAll] : []; this.renderDashboard(); }
};
window.App = App;
document.addEventListener('DOMContentLoaded', () => App.boot());
