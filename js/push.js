/* ============================================================
   NOTIFICATIONS SUR LE TÉLÉPHONE ET L'ORDINATEUR (Web Push, 2026-12-15)
   · Chaque appareil s'abonne une fois (cloche → « Notifications sur cet appareil ») : le navigateur fournit une adresse
     de livraison que le relais Supabase « woo-commandes » range dans la table push_abonnements.
   · Le relais prévient alors l'appareil même appli fermée : nouvelle commande du site payée, commande annulée (admin) ;
     demande d'étiquettes, étiquettes faites, tâche confiée ou terminée (envoyé par l'appli via Push.notify).
   · sw.js (à la racine) affiche la notification et rouvre l'appli sur la bonne page.
   · Exige une adresse https:// (ou localhost) : pas de notification depuis un fichier ouvert en double-clic.
   ============================================================ */
const Push = {
  KEY: 'touffu_push',   // { endpoint, prefs } de cet appareil, pour l'affichage et pour ne pas se prévenir soi-même
  TYPES: [
    { id: 'commandes', admin: true, ico: 'shopping-bag', l: 'Nouvelles commandes du site', d: 'Dès qu’une commande est payée (ou en attente de virement).' },
    { id: 'annulations', admin: true, ico: 'ban', l: 'Commandes annulées sur le site', d: 'Pour retirer le panier en attente.' },
    { id: 'etiquettes', ico: 'tag', l: 'Étiquettes', d: 'Demande d’étiquettes reçue (admin), étiquettes faites (pour qui les a demandées).' },
    { id: 'taches', ico: 'clipboard-list', l: 'Tâches de l’équipe', d: 'Tâche qui t’est confiée, tâche que tu as créée et qui est terminée.' }
  ],
  local() { try { return JSON.parse(localStorage.getItem(this.KEY) || 'null') || {}; } catch (e) { return {}; } },
  _saveLocal(o) { try { if (o) localStorage.setItem(this.KEY, JSON.stringify(o)); else localStorage.removeItem(this.KEY); } catch (e) {} },
  /* Cet appareil reçoit-il déjà les notifications par le relais ? (sert à éviter les doublons avec l'alerte de l'onglet ouvert) */
  active() { return !!this.local().endpoint && typeof Notification !== 'undefined' && Notification.permission === 'granted'; },
  isAdmin() { return typeof App === 'undefined' || (!App.isTeam && !App.isViewer); },

  /* Pourquoi ce navigateur ne peut pas recevoir de notification ('' = il peut) */
  why() {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent), standalone = window.matchMedia && matchMedia('(display-mode: standalone)').matches;
    if (location.protocol === 'file:') return 'L’appli est ouverte depuis un fichier de l’ordinateur. Les notifications ne marchent que depuis l’adresse https:// de ton serveur.';
    if (!window.isSecureContext) return 'L’appli est ouverte en http://. Les navigateurs n’envoient de notifications qu’aux sites en https:// : il faut un certificat sur ton serveur (voir le guide, § Notifications).';
    if (ios && !standalone) return 'Sur iPhone / iPad : ouvre l’appli dans Safari, bouton Partager → « Sur l’écran d’accueil », puis active les notifications depuis l’icône ajoutée.';
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || typeof Notification === 'undefined') return 'Ce navigateur ne sait pas recevoir de notifications. Sur Android, utilise Chrome ; sur PC, Chrome, Edge ou Firefox.';
    if (!Store.sb) return 'Les notifications passent par ta base Supabase : elles ne sont pas disponibles en mode local.';
    return '';
  },
  appareil() {
    const ua = navigator.userAgent;
    const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
    const nav = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
    const mobile = /Android|iPhone|iPod/.test(ua) && /Mobile/.test(ua);
    return [(mobile ? 'Téléphone' : /iPad|Android/.test(ua) ? 'Tablette' : 'PC') + (os ? ' ' + os : ''), nav].filter(Boolean).join(' · ');
  },
  async _call(body) {
    const { data, error } = await Store.sb.functions.invoke('woo-commandes', { body });
    if (error) {
      let msg = error.message || String(error);
      try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) {}
      throw new Error(msg);
    }
    if (data && data.ok === false) throw new Error(data.error || 'refusé');
    return data || {};
  },
  _b64(s) { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); },
  async _reg() { return navigator.serviceWorker.register('sw.js?v=20261215a', { scope: './' }); },
  async _sub() {
    if (this.why()) return null;
    const r = await navigator.serviceWorker.getRegistration('./');
    return r ? r.pushManager.getSubscription() : null;
  },

  /* Au démarrage : écoute les clics sur une notification (aller à la page) et remet l'abonnement à jour s'il a changé. */
  start() {
    if (this._started) return; this._started = true;
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.addEventListener('message', e => { const go = e.data && e.data.touffuGo; if (typeof go === 'string' && /^#\/[\w\-/]*$/.test(go)) { location.hash = go; window.focus(); } });
    const loc = this.local();
    if (!loc.endpoint || this.why()) return;
    setTimeout(async () => {
      try {
        const s = await this._sub();
        if (!s || Notification.permission !== 'granted') { this._saveLocal(null); return; }   // permission retirée dans le navigateur
        if (s.endpoint !== loc.endpoint || loc.membre !== this._membre()) await this._send(s, loc.prefs);   // nouvelle adresse ou autre personne sur l'appareil
      } catch (e) { console.warn('Notifications', e); }
    }, 5000);
  },
  _membre() { try { return typeof Team !== 'undefined' ? Team.meId() : ''; } catch (e) { return ''; } },
  async _send(s, prefs) {
    const r = await this._call({ action: 'push-abonner', sub: s.toJSON(), membre: this._membre(), appareil: this.appareil(), prefs });
    this._saveLocal({ endpoint: s.endpoint, prefs: r.prefs || prefs, membre: this._membre() });
  },
  prefs() {
    const p = Object.assign({}, this.local().prefs || {});
    this.TYPES.forEach(t => { if (p[t.id] === undefined) p[t.id] = true; });
    return p;
  },

  async enable(prefs) {
    const w = this.why(); if (w) throw new Error(w);
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error(perm === 'denied'
      ? 'Les notifications sont bloquées pour ce site. Autorise-les dans les réglages du navigateur (cadenas à gauche de l’adresse → Notifications), puis réessaie.'
      : 'Autorisation non donnée.');
    const reg = await this._reg();
    await navigator.serviceWorker.ready;
    let s = await reg.pushManager.getSubscription();
    if (!s) {
      const { cle } = await this._call({ action: 'push-cle' });
      s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: this._b64(cle) });
    }
    await this._send(s, prefs || this.prefs());
  },
  async disable() {
    const s = await this._sub().catch(() => null), ep = (s && s.endpoint) || this.local().endpoint;
    if (ep) await this._call({ action: 'push-desabonner', endpoint: ep }).catch(e => console.warn(e));
    if (s) await s.unsubscribe().catch(() => {});
    this._saveLocal(null);
  },
  async test() { return this._call({ action: 'push-test', endpoint: this.local().endpoint }); },

  /* Prévenir d'autres personnes de l'équipe (appelé par equipe.js). Ne bloque jamais l'action : en cas d'échec, la cloche suffit. */
  notify(msg) {
    if (!Store.sb || !msg || !msg.titre) return;
    const body = Object.assign({ action: 'push-envoyer', de: this._membre(), endpoint: this.local().endpoint || '' }, msg);
    this._call(body).catch(e => console.warn('Notification non envoyée', e.message || e));
  },

  /* ---------- Fenêtre « Notifications sur cet appareil » ---------- */
  async form() {
    const w = this.why();
    const on = !w && this.active() && !!(await this._sub().catch(() => null));
    const p = this.prefs(), admin = this.isAdmin();
    const types = this.TYPES.filter(t => admin || !t.admin);
    U.modal({
      title: 'Notifications sur cet appareil', okLabel: on ? 'Enregistrer' : 'Activer les notifications', hideOk: !!w,
      body: `<div class="push-head">${U.icon(on ? 'bell-ring' : 'bell')}<div><b>${U.esc(this.appareil())}</b>
          <span class="badge ${on ? 'ok' : w ? 'warn' : 'info'}">${on ? 'activées' : w ? 'pas disponible ici' : 'désactivées'}</span></div></div>
        ${w ? `<p class="push-why">${U.esc(w)}</p>` : `<p class="muted help">Reçois une alerte comme un SMS, même appli fermée et téléphone en veille. À activer sur chaque appareil (téléphone, PC…).</p>
        <div class="push-types">${types.map(t => `<label class="push-type"><input type="checkbox" id="pushT_${t.id}" ${p[t.id] ? 'checked' : ''}>
          <span class="push-ico">${U.icon(t.ico)}</span><span><b>${U.esc(t.l)}</b><small>${U.esc(t.d)}</small></span></label>`).join('')}</div>
        ${on ? `<div class="push-act"><button type="button" class="btn-ghost btn-sm" onclick="Push._test(this)">${U.icon('send')} M’envoyer un test</button>
          <button type="button" class="btn-ghost btn-sm" style="color:var(--alerte)" onclick="Push._off()">${U.icon('bell-off')} Désactiver sur cet appareil</button></div>` : ''}`}
        <div id="pushDevs" class="push-devs"></div>`,
      onOk: () => {
        const prefs = {}; this.TYPES.forEach(t => { const c = document.getElementById('pushT_' + t.id); prefs[t.id] = c ? c.checked : p[t.id]; });
        const ok = document.querySelector('#modalBg .modal-actions .btn-primary, #modalBg [data-ok]');
        if (ok) ok.disabled = true;
        this.enable(prefs).then(() => { U.closeModal(); U.toast(on ? 'Préférences enregistrées.' : 'Notifications activées sur cet appareil.'); if (!on) this.test().catch(() => {}); })
          .catch(e => { if (ok) ok.disabled = false; U.toast(e.message || String(e), true); });
        return false;
      }
    });
    if (!w) this._devices();
  },
  async _devices() {
    const box = document.getElementById('pushDevs'); if (!box) return;
    let list = [];
    try { list = (await this._call({ action: 'push-appareils' })).appareils || []; } catch (e) { box.innerHTML = ''; return; }
    if (!list.length) { box.innerHTML = ''; return; }
    const me = this.local().endpoint, admin = this.isAdmin();
    this._devs = list;
    box.innerHTML = `<div class="ng">${admin ? 'Appareils abonnés' : 'Mes appareils abonnés'}</div>` + list.map((d, i) => {
      const who = typeof Team !== 'undefined' && d.membre ? Team.name(d.membre) : (d.email || '');
      return `<div class="push-dev"><span class="push-ico">${U.icon(/Téléphone/.test(d.appareil || '') ? 'smartphone' : 'monitor')}</span>
        <span class="push-dev-t"><b>${U.esc(d.appareil || 'Appareil')}${d.endpoint === me ? ' <span class="badge info">cet appareil</span>' : ''}</b>
        <small>${admin && who ? U.esc(who) + ' · ' : ''}${d.last_ok ? 'dernière alerte ' + U.esc(Notif._ago(new Date(d.last_ok).getTime())) : 'abonné ' + U.esc(Notif._ago(new Date(d.created_at).getTime()))}</small></span>
        ${d.endpoint === me ? '' : `<button type="button" class="btn-icon" title="Retirer cet appareil" aria-label="Retirer cet appareil" onclick="Push._drop(${i})">${U.icon('trash-2')}</button>`}</div>`;
    }).join('');
  },
  async _drop(i) {
    const d = (this._devs || [])[i]; if (!d) return;
    try { await this._call({ action: 'push-desabonner', endpoint: d.endpoint }); U.toast('Appareil retiré.'); this._devices(); } catch (e) { U.toast(e.message || String(e), true); }
  },
  async _test(btn) {
    if (btn) btn.disabled = true;
    try { await this.test(); U.toast('Test envoyé : il doit arriver dans quelques secondes.'); } catch (e) { U.toast(e.message || String(e), true); }
    if (btn) btn.disabled = false;
  },
  async _off() {
    try { await this.disable(); U.closeModal(); U.toast('Notifications désactivées sur cet appareil.'); } catch (e) { U.toast(e.message || String(e), true); }
  }
};
