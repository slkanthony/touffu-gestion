/* ═══════════ AVOIRS : ce que je dois à un client ou à un partenaire, avec un code perso sur le site (Antho 2026-12-29) ═══════════
   · Le solde de la fiche client (c.balance = somme de c.balanceLog) reste LA référence ; le code du site n'en est qu'une copie.
   · c.avoir = { code, since, adopt?, prev?: [anciens codes] } : code promo du site réservé à cette personne. Le relais Supabase (avoir.ts, action « avoirs-synchro »)
     lit la fiche dans la base et pose le montant : l'appli dit seulement « regarde ces fiches », après chaque enregistrement qui change un solde.
   · Avoir dépensé en ligne : la commande porte le montant de chaque code (coupons_det) ; reconcile() écrit UNE ligne par commande sur la fiche ({ woo: id }).
     C'est un PAIEMENT, pas une réduction : la vente garde son total, avec balanceApplied + avoirWoo (jamais déduit une 2e fois).
     Commande annulée / remboursée sur le site : la ligne est compensée. Tout est recalculé à partir des commandes, donc rejouable sans risque.
   · Partenaire en « avoir automatique » : voir Partners.autoTick(). */
const Avoirs = {
  OK: ['processing', 'on-hold', 'completed'],
  _st: {}, _sent: {}, _busy: false, _t: null, _tries: 0,

  key(c) { return String(c || '').trim().toLowerCase(); },
  _r(v) { return Math.round(U.num(v) * 100) / 100; },
  _admin() { return typeof App !== 'undefined' && !App.isViewer && !App.isTeam; },
  _online() { return !!(Store.sb && Store.remote && Store.session && typeof App !== 'undefined' && !App.isViewer); },
  /* Fiche à qui appartient ce code (code actuel ou ancien) */
  byCode(code) {
    const k = this.key(code); if (!k) return null;
    return Clients.list().find(c => c.avoir && (this.key(c.avoir.code) === k || (c.avoir.prev || []).some(x => this.key(x) === k))) || null;
  },
  /* Part d'une commande du site payée avec un avoir (€) */
  ofOrder(o) { return this._r(((o && o.coupons_det) || []).reduce((a, x) => a + (this.byCode(x.code) ? U.num(x.amount) : 0), 0)); },

  /* ---------- commandes du site → fiche client ---------- */
  reconcile(rows) {
    let n = 0;
    (rows || []).forEach(row => {
      const o = row.data || {}, per = new Map();
      (o.coupons_det || []).forEach(x => { const c = this.byCode(x.code); if (c) per.set(c, (per.get(c) || 0) + U.num(x.amount)); });
      per.forEach((amt, c) => {
        const id = String(row.id), had = (c.balanceLog || []).filter(l => String(l.woo || '') === id);
        if (!had.length && U.num(c.avoir.since) && Date.parse(o.date) < U.num(c.avoir.since)) return;   // avant la liaison : déjà compté à la main
        const want = this.OK.includes(row.status || o.status) ? this._r(amt) : 0, got = this._r(-had.reduce((a, l) => a + U.num(l.amount), 0)), d = this._r(got - want);
        if (!d) return;
        Clients.adjustBalance(c.name, d, `${d < 0 ? 'Avoir utilisé sur le site' : 'Avoir rendu'} — commande n° ${o.number || id}${want ? '' : ' annulée'}`, { woo: row.id });
        n++;
      });
    });
    return n;
  },
  async fromSite() {
    if (!this._admin() || !this._online() || !Clients.list().some(c => c.avoir)) return;
    const { data, error } = await Store.sb.from('woo_commandes').select('id,status,data').not('data->coupons_det', 'is', null).order('id', { ascending: false }).limit(1000);
    if (error) { console.warn('Avoirs.fromSite', error); return; }
    if (this.reconcile(data)) this._draw();
  },

  /* ---------- fiches → site ---------- */
  start() { this._sent = {}; this.touch(1500); },
  onSave(domains) { if (domains.some(d => d === 'clients' || d === 'sales' || d === 'settings')) this.touch(); },
  touch(ms = 900) { this._tries = 0; clearTimeout(this._t); this._t = setTimeout(() => this.run(), ms); },
  _sig(c) { return JSON.stringify([c.avoir.code, this._r(c.balance), this.key(c.email), !!c.avoir.adopt]); },
  async run() {
    if (typeof App === 'undefined' || App.isViewer || !Store.state) return;
    if (this._admin() && Partners.autoTick()) { Store.save('clients', 'settings'); this._draw(); return; }   // l'enregistrement relance run()
    if (!this._online() || this._busy) return;
    const list = Clients.list().filter(c => c.avoir && c.avoir.code && this._sent[c.id] !== this._sig(c));
    if (!list.length) return;
    // Le relais lit la fiche dans la base : on attend que l'enregistrement soit vraiment parti
    if (Store._dirty.size || Store._flushing) { if (this._tries++ < 60) { clearTimeout(this._t); this._t = setTimeout(() => this.run(), 700); } return; }
    const sig = {}; list.forEach(c => { sig[c.id] = this._sig(c); });
    this._busy = true;
    let r;
    try { r = await WooCmd._invoke({ action: 'avoirs-synchro', ids: list.map(c => c.id) }); } catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
    finally { this._busy = false; }
    const by = new Map(((r && r.list) || []).map(x => [x.id, x]));
    list.forEach(c => {
      const x = by.get(c.id) || { state: 'erreur', error: (r && r.error) || 'pas de réponse du site' };
      this._st[c.id] = x; this._sent[c.id] = sig[c.id];   // pas de nouvel essai en boucle : prochain changement, prochaine ouverture ou « Réessayer »
      if (x.state === 'erreur') U.toast(`Code d'avoir de ${c.name} pas mis à jour sur le site : ${x.error}`, true);
    });
    this._draw();
    if (Clients.list().some(c => c.avoir && c.avoir.code && this._sent[c.id] !== this._sig(c))) this.touch();   // un solde a bougé pendant l'envoi
  },
  retry(cid) { delete this._sent[cid]; delete this._st[cid]; this._draw(); this.touch(50); },
  _draw() {
    if (App.current !== 'repertoire' || document.getElementById('modalBg')) return;
    const a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;   // ne jamais couper une saisie
    Repertoire.render();
  },
  stateBadge(c) {
    if (!c.avoir || !c.avoir.code) return '';
    if (!Store.remote) return '<span class="badge info">Mode local : pas d’envoi</span>';
    const s = this._st[c.id];
    if (!s || this._sent[c.id] !== this._sig(c)) return '<span class="badge info">Mise à jour…</span>';
    const again = `<button class="btn-ghost btn-sm fit" onclick="Avoirs.retry('${c.id}')">Réessayer</button>`;
    if (s.state === 'ok') return `<span class="badge ok" title="Montant du code sur le site">Site : ${U.eur(s.amount)}</span>`;
    if (s.state === 'vide') return '<span class="badge info" title="Rien à dépenser pour l’instant : le code s’active tout seul sur le site au premier avoir">Code prêt, en attente d’un avoir</span>';
    if (s.state === 'existe') return `<span class="badge warn">Existe déjà sur le site (${U.eur(s.amount)})</span> <button class="btn-cta btn-sm fit" onclick="Avoirs.adopt('${c.id}')">Reprendre ce code</button>`;
    if (s.state === 'autre') return '<span class="badge warn">Code déjà pris par une autre fiche</span>';
    if (s.state === 'type') return '<span class="badge warn">Ce code est une réduction en % : choisis un autre nom</span>';
    return `<span class="badge warn" title="${U.esc(s.error || '')}">Pas à jour sur le site</span> ${again}`;
  },

  /* ---------- actions ---------- */
  _c(cid) { return Clients.list().find(x => x.id === cid) || null; },
  async adopt(cid) {
    const c = this._c(cid), s = this._st[cid]; if (!c || !c.avoir) return;
    if (!await U.confirm(`Reprendre le code « ${c.avoir.code} » du site ?\n\nSon montant (${U.eur(s && s.amount)}) sera remplacé par l'avoir de la fiche (${U.eur(Math.max(0, U.num(c.balance)))}) et il sera réservé à ${c.name}. Vérifie que ce n'est pas un code que d'autres clients utilisent.`, { okLabel: 'Reprendre ce code', danger: false })) return;
    c.avoir.adopt = true; Store.save('clients'); this._draw();
  },
  suggest(c) {
    const base = 'AVOIR-' + (U.normSearch(c.firstName || c.name).replace(/[^a-z0-9]+/gi, '').toUpperCase() || 'CLIENT').slice(0, 18);
    let k = base, i = 2; while (this.byCode(k) || Partners.byCode(k)) k = base + i++;
    return k;
  },
  _check(code, cid) {
    if (!/^[a-z0-9_-]{4,30}$/i.test(code)) return 'Code : 4 à 30 lettres sans accent, chiffres ou tirets.';
    if (Partners.byCode(code)) return 'Ce code est déjà un code de réduction : l’avoir a besoin de son propre code.';
    const o = this.byCode(code); return o && o.id !== cid ? `Ce code est déjà celui de ${o.name}.` : '';
  },
  /* Code préparé à l'avance (Antho 2026-12-29) : à 0 € rien n'est encore sur le site, le relais crée le code au premier avoir */
  async prepare() {
    const name = String((document.getElementById('av_pre') || {}).value || '').trim();
    if (!name) { U.toast('Choisis un client.', true); return; }
    let c = Clients.find(name);
    if (!c) { if (!await U.confirm(`« ${name} » n'a pas encore de fiche client. La créer ?`, { okLabel: 'Créer la fiche' })) return; c = Clients.ensure(name); }
    this.openCode(c.id);
  },
  openCode(cid) {
    const c = this._c(cid); if (!c || !this._admin()) return;
    const has = !!(c.avoir && c.avoir.code);
    U.modal({
      title: `${U.icon('tag')} Code du site · ${U.esc(c.name)}`, okLabel: has ? 'Enregistrer' : 'Créer le code',
      body: `<p class="muted mt-0">Le code vaut toujours l'avoir de la fiche (${U.eur(Math.max(0, this._r(c.balance)))} aujourd'hui). ${this._r(c.balance) > 0 ? '' : 'Il s’activera tout seul sur le site au premier avoir. '}Il se met à jour tout seul et ne couvre pas les frais de port.</p>
        <div class="fg"><label>Code ${U.info('Si tu as déjà créé un code pour cette personne dans WooCommerce, tape son nom exact : l’appli te proposera de le reprendre.')}</label><input id="av_code" value="${U.esc(has ? c.avoir.code : this.suggest(c))}" autocomplete="off" style="text-transform:uppercase;"></div>
        <div class="fg"><label>Email de la personne</label><input id="av_mail" type="email" value="${U.esc(c.email || '')}" placeholder="l'email utilisé pour commander" autocomplete="off"></div>
        <p class="muted help">Avec un email, le code ne marche que pour lui. Sans email, toute personne qui connaît le code peut dépenser l'avoir.</p>
        ${has ? `<button class="btn-danger btn-sm" onclick="Avoirs.unlink('${c.id}')">Retirer le code du site</button>` : ''}`,
      onOk: () => { this._saveCode(cid); return false; }
    });
  },
  async _saveCode(cid) {
    const c = this._c(cid); if (!c) return;
    const code = document.getElementById('av_code').value.trim().toUpperCase(), mail = document.getElementById('av_mail').value.trim();
    const err = this._check(code, cid) || (mail && !/^\S+@\S+\.\S+$/.test(mail) ? 'Email incomplet.' : '');
    if (err) { U.toast(err, true); return; }
    const old = c.avoir && c.avoir.code;
    if (old && this.key(old) !== this.key(code)) {   // changement de nom : l'ancien code est éteint d'abord
      if (!await this._off(c)) return;
      c.avoir = { code, since: c.avoir.since, prev: [...(c.avoir.prev || []), old] };
    } else if (!old) c.avoir = { code, since: Date.now(), ...(c.avoir && c.avoir.prev ? { prev: c.avoir.prev } : {}) };
    c.email = mail; U.closeModal(); Clients._recalc(c); delete this._sent[cid]; Store.save('clients'); Repertoire.render();
  },
  async _off(c) {
    if (!c.avoir || !c.avoir.code || !Store.remote) return true;
    let r; try { r = await WooCmd._invoke({ action: 'avoirs-retirer', id: c.id, code: c.avoir.code }); } catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
    if (!r || !r.ok) { U.toast('Le code n’a pas pu être désactivé sur le site : ' + ((r && r.error) || 'pas de réponse') + '. Rien n’a été changé.', true); return false; }
    return true;
  },
  async unlink(cid) {
    const c = this._c(cid); if (!c || !c.avoir) return;
    if (!await U.confirm(`Retirer le code « ${c.avoir.code} » du site ?\n\nIl ne marchera plus. L'avoir de ${c.name} reste sur sa fiche.`, { okLabel: 'Retirer le code' })) return;
    if (!await this._off(c)) return;
    c.avoir = { prev: [...(c.avoir.prev || []), c.avoir.code], since: c.avoir.since }; delete this._st[cid];   // gardé : une commande déjà passée avec ce code doit encore être reconnue
    U.closeModal(); Store.save('clients'); Repertoire.render(); U.toast('Code retiré du site.');
  },
  openUse(cid) {
    const c = this._c(cid); if (!c || Clients.ro()) return;
    Clients._recalc(c);
    U.modal({
      title: `${U.icon('euro')} Avoir utilisé · ${U.esc(c.name)}`, okLabel: 'Déduire de l’avoir',
      body: `<p class="muted mt-0">Avoir disponible : <b>${U.eur(c.balance)}</b>. Pour une vente saisie dans Ventes avec le nom du client, ne fais rien : l'avoir y est déjà déduit.</p>
        <div class="grid c2"><div class="fg"><label>Montant utilisé (€)</label><input id="av_amt" type="number" inputmode="decimal" step="0.01" min="0.01" max="${c.balance}" value="${c.balance.toFixed(2)}"></div>
        <div class="fg"><label>Où ?</label><input id="av_note" data-clcombo="dl:av_ev" autocomplete="off" placeholder="ex : marché de Doué"><datalist id="av_ev">${Store.eventList().map(n => `<option value="${U.esc(n)}"></option>`).join('')}</datalist></div></div>`,
      onOk: () => this.use(cid, (document.getElementById('av_amt') || {}).value, (document.getElementById('av_note') || {}).value)
    });
  },
  use(cid, amt, where) {
    const c = this._c(cid); if (!c) return false;
    amt = this._r(amt);
    if (!(amt > 0)) { U.toast('Indique le montant utilisé.', true); return false; }
    if (amt > this._r(c.balance)) { U.toast(`L'avoir n'est que de ${U.eur(c.balance)}.`, true); return false; }
    Clients.adjustBalance(c.name, -amt, 'Avoir utilisé' + (String(where || '').trim() ? ' — ' + String(where).trim() : ' en présentiel'));
    U.closeModal(); Repertoire.render(); U.toast(`${U.eur(amt)} déduits. Reste ${U.eur(c.balance)} pour ${c.name}.`);
    return true;
  },
  give() {
    const v = id => String((document.getElementById(id) || {}).value || '').trim(), name = v('av_who'), a = this._r(v('av_give'));
    if (!name) { U.toast('Choisis un client.', true); return; }
    if (!(a > 0)) { U.toast('Indique le montant de l’avoir.', true); return; }
    Clients.adjustBalance(name, a, v('av_why') || 'Avoir offert'); Repertoire.render(); U.toast(`${U.eur(a)} d'avoir ajoutés à ${name}.`);
  },
  goClient(cid) { Clients._open[cid] = true; Clients._balOpen[cid] = true; Clients._q = ''; Repertoire.setTab('clients'); setTimeout(() => { const f = document.getElementById('clf_' + cid); if (f) f.scrollIntoView({ block: 'center' }); }, 80); },

  /* ---------- rendu ---------- */
  /* Ceux qui ont un avoir ou un code, + les partenaires affiliés reliés à une fiche (leur code peut être préparé avant le premier gain) */
  list() { const aff = new Set(Partners.list().filter(p => p.clientId && Partners.isAff(p)).map(p => p.clientId)); return Clients.list().filter(c => U.num(c.balance) > 0.005 || (c.avoir && c.avoir.code) || aff.has(c.id)).sort((a, b) => U.num(b.balance) - U.num(a.balance) || U.sortFr(a.name, b.name)); },
  codeLine(c) {   // fiche client : le code du site sous le solde
    if (!this._admin()) return '';
    return `<div class="av-site mt">${c.avoir && c.avoir.code ? `Code du site : <span class="tag">${U.esc(c.avoir.code)}</span> ${this.stateBadge(c)}` : '<span class="muted">Pas de code sur le site.</span>'} <button class="btn-ghost btn-sm fit" onclick="Avoirs.openCode('${c.id}')">${c.avoir && c.avoir.code ? 'Modifier' : 'Créer un code'}</button></div>`;
  },
  render() {
    const l = this.list(), tot = l.reduce((a, c) => a + Math.max(0, U.num(c.balance)), 0);
    const row = c => {
      const p = Partners.list().find(x => x.clientId === c.id), has = c.avoir && c.avoir.code;
      return `<div class="pt-card av-row"><div class="av-who"><button type="button" class="av-name" onclick="Avoirs.goClient('${c.id}')" title="Ouvrir la fiche et le détail de l'avoir">${U.esc(c.name)}</button>${p ? ` <span class="badge info">${U.icon('handshake')} ${U.esc(p.name)}</span>` : ''}
          <div class="av-site">${has ? `<span class="tag">${U.esc(c.avoir.code)}</span> ${this.stateBadge(c)}${c.email ? '' : ' <span class="badge warn" title="Sans email, toute personne qui connaît le code peut l’utiliser">Email manquant</span>'}` : '<span class="muted">Pas de code sur le site</span>'}</div></div>
        <span class="pt-due num sensitive">${U.eur(Math.max(0, U.num(c.balance)))}</span>
        <div class="av-act">${U.num(c.balance) > 0 ? `<button class="btn-cta btn-sm" onclick="Avoirs.openUse('${c.id}')">Avoir utilisé</button>` : ''}<button class="btn-ghost btn-sm" onclick="Avoirs.openCode('${c.id}')">${has ? 'Modifier le code' : 'Créer un code'}</button></div></div>`;
    };
    return `<div class="card"><h2>${U.icon('euro')} Avoirs ${U.info('Ce que tu dois à tes clients et partenaires. Il se déduit tout seul d’une vente saisie avec leur nom ou d’une commande du site payée avec leur code. Pour un marché encaissé avec SumUp, clique « Avoir utilisé ».')}</h2>
        <div class="kpi good sensitive" style="max-width:260px;"><div class="v">${U.eur(tot)}</div><div class="l">Avoirs à dépenser</div></div>
        ${l.map(row).join('') || '<p class="muted mt">Personne n’a d’avoir pour l’instant.</p>'}</div>
      <div class="card"><h2>${U.icon('tag')} Préparer un code à l'avance ${U.info('Pour une personne qui n’a pas encore d’avoir. Son code s’active tout seul sur le site dès son premier avoir, avec le bon montant.')}</h2>
        <div class="frow" style="align-items:flex-end;gap:10px;flex-wrap:wrap;">
          <div class="fg" style="max-width:280px;margin:0;"><label>Client</label><input id="av_pre" data-clcombo autocomplete="off" placeholder="client ou chien…"></div>
          <button class="btn-cta fit" onclick="Avoirs.prepare()">Préparer son code</button></div></div>
      <div class="card"><h2>${U.icon('gift')} Donner un avoir</h2>
        <div class="frow" style="align-items:flex-end;gap:10px;flex-wrap:wrap;">
          <div class="fg" style="max-width:280px;margin:0;"><label>Client</label><input id="av_who" data-clcombo autocomplete="off" placeholder="client ou chien…"></div>
          <div class="fg" style="max-width:140px;margin:0;"><label>Montant (€)</label><input id="av_give" type="number" inputmode="decimal" step="0.01" min="0.01"></div>
          <div class="fg" style="max-width:280px;margin:0;"><label>Motif</label><input id="av_why" placeholder="ex : client fidèle"></div>
          <button class="btn-cta fit" onclick="Avoirs.give()">Ajouter l'avoir</button></div></div>`;
  }
};
