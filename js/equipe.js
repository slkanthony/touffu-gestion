/* ═══════════ ÉQUIPE (Antho 2026-12-09) : pastilles des membres, to-do list de l'équipe, demandes d'étiquettes ═══════════
   Trois clés dans app_state (règle d'écriture du profil équipe : supabase_equipe_2026-12-09.sql) :
   · Store.state.team   = { members: [{ id, email, name, color, photo, role }] }
       id = email en minuscules (membre qui s'est connecté) ou « m_… » (ajouté à la main par l'admin, sans compte).
       Plusieurs membres peuvent partager un même compte (ex. un compte « équipe ») : chacun choisit « c'est moi » sur son appareil (localStorage touffu_teamMe).
   · Store.state.todos  = [{ id, title, desc, productId, productName, lot, more, to, due, prio, status, by, ts, upd, updBy, doneAt, doneBy }]
       more = [{ productId, productName, lot }] : 2e produit lié et suivants. prio = niveau d'urgence : absent / '' = normal | high = important | urgent.
       to = '*' (toute l'équipe) | id d'un membre ; vide = la personne qui l'a créée. status = todo | doing | done.
   · Store.state.labels = [{ id, ts, by, productId, productName, lot, dluo, src, lines: [{ vId, label, qty }], note, status, upd, updBy, doneAt, doneBy, applied }]
       src = { pid, lid } : lot venu d'un achat pas encore rangé en stock. applied = { vId: { lotId, qty } } : ce qui a été entré en stock en marquant « faites ».
   Les étiquettes elles-mêmes se font hors de l'appli (skill Claude / Canva) : l'appli ne sert qu'à demander, prévenir et suivre. */

/* ---------------- Membres et pastilles ---------------- */
const Team = {
  ME_KEY: 'touffu_teamMe',
  colors() { return U.CHART_COLORS; },
  data() { const s = Store.state; if (!s.team || !Array.isArray(s.team.members)) s.team = { members: [] }; return s.team; },
  members() { return this.data().members; },
  email() { return String((Store.session && Store.session.user && Store.session.user.email) || '').trim().toLowerCase(); },
  byId(id) { return this.members().find(m => m.id === id) || null; },
  /* Prénom deviné depuis l'adresse : « clemence.dupont@… » → « Clemence » */
  guessName(email) { const w = String(email || '').split('@')[0].split(/[._\-+0-9]+/).filter(Boolean)[0] || ''; return w ? w.charAt(0).toUpperCase() + w.slice(1) : ''; },
  /* Membres rattachés au compte connecté (plusieurs = compte partagé) */
  mine() { const e = this.email(); return this.members().filter(m => e ? m.email === e : m.id === 'local'); },
  meId() {
    const mine = this.mine(); let pick = null;
    try { pick = localStorage.getItem(this.ME_KEY); } catch (e) {}
    if (pick && mine.some(m => m.id === pick)) return pick;
    return mine.length ? mine[0].id : (this.email() || 'local');
  },
  me() { return this.byId(this.meId()) || { id: this.meId(), name: this.guessName(this.email()) || 'Moi', color: this.colors()[0] }; },
  isMe(id) { return !!id && id === this.meId(); },
  name(id) { if (id === '*') return 'Toute l’équipe'; const m = this.byId(id); return m ? m.name : (id && id.includes('@') ? this.guessName(id) : 'Ancien membre'); },
  _color(c) { return /^#[0-9a-f]{6}$/i.test(String(c || '')) ? c : '#7d8f99'; },
  _freeColor() { const used = new Set(this.members().map(m => m.color)); return this.colors().find(c => !used.has(c)) || this.colors()[this.members().length % this.colors().length]; },
  /* À l'ouverture de l'appli : le compte connecté apparaît dans l'équipe (prénom deviné, couleur libre) — modifiable ensuite par la personne. */
  ensureMe() {
    if (!Store.state || (window.App && App.isViewer)) return;
    const e = this.email(), role = (window.App && App.role) || 'admin';
    const mine = this.mine();
    if (mine.length) { if (mine.some(m => m.role !== role)) { mine.forEach(m => { m.role = role; }); Store.save('team'); } return; }
    this.members().push({ id: e || 'local', email: e, name: this.guessName(e) || (role === 'admin' ? 'Antho' : 'Moi'), color: this._freeColor(), photo: '', role });
    Store.save('team');
  },
  /* Pastille ronde : photo, sinon première lettre du prénom sur la couleur choisie. id = '*' → toute l'équipe. */
  dot(id, o = {}) {
    const sz = o.size ? ` pz-${o.size}` : '';
    if (id === '*') return `<span class="pastille all${sz}" title="Toute l’équipe" aria-label="Toute l’équipe">${U.icon('users')}</span>`;
    const m = this.byId(id), name = this.name(id), col = this._color(m && m.color);
    const photo = m && /^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(m.photo || '') ? m.photo : '';
    const letter = U.esc((name || '?').trim().charAt(0).toUpperCase() || '?');
    return `<span class="pastille${sz}${photo ? ' photo' : ''}" style="--pc:${col};${photo ? `background-image:url('${photo}')` : ''}" title="${U.esc(name)}" aria-label="${U.esc(name)}">${photo ? '' : letter}</span>`;
  },
  canEdit(id) { return window.App && (App.role === 'admin' || this.mine().some(m => m.id === id)); },
  /* Bandeau des membres (haut de la page Équipe) */
  strip() {
    const list = this.members(), me = this.meId(), shared = this.mine().length > 1;
    return `<div class="team-strip">${list.map(m => `<button type="button" class="team-chip${m.id === me ? ' me' : ''}" onclick="${this.canEdit(m.id) ? `Team.edit('${m.id}')` : ''}" ${this.canEdit(m.id) ? '' : 'disabled'} title="${this.canEdit(m.id) ? 'Modifier la pastille' : U.esc(m.name)}">
        ${this.dot(m.id)}<span><b>${U.esc(m.name)}</b>${m.id === me ? '<small>c’est moi</small>' : m.role === 'admin' ? '<small>admin</small>' : ''}</span></button>`).join('')}
      ${App.role === 'admin' ? `<button type="button" class="team-chip add" onclick="Team.edit('')">${U.icon('plus')}<span><b>Ajouter</b></span></button>` : ''}
      ${shared ? `<button type="button" class="btn-ghost btn-sm" onclick="Team.pickMe()">${U.icon('user')} Ce n’est pas moi ?</button>` : ''}</div>`;
  },
  /* Compte partagé par plusieurs membres : qui utilise cet appareil ? */
  pickMe() {
    const mine = this.mine();
    U.modal({ title: 'Qui es-tu ?', hideOk: true, body: `<p class="muted">Ce compte est partagé : choisis ton prénom. C’est retenu sur cet appareil.</p>
      <div class="team-strip">${mine.map(m => `<button type="button" class="team-chip" onclick="Team.setMe('${m.id}')">${this.dot(m.id)}<span><b>${U.esc(m.name)}</b></span></button>`).join('')}</div>` });
  },
  setMe(id) { try { localStorage.setItem(this.ME_KEY, id); } catch (e) {} U.closeModal(); App.rerender(); },
  _draft: null,
  edit(id) {
    const m = id ? this.byId(id) : null;
    if (id && !m) return;
    const isAdmin = App.role === 'admin';
    this._draft = { color: (m && m.color) || this._freeColor(), photo: (m && m.photo) || '' };
    U.modal({
      title: m ? 'Pastille de ' + U.esc(m.name) : 'Ajouter un membre', okLabel: 'Enregistrer',
      body: `<div class="team-edit-head"><span id="tmPrev">${this._prev(m ? m.name : '')}</span><div style="flex:1">
          <div class="fg"><label>Prénom</label><input id="tmName" value="${U.esc((m && m.name) || '')}" placeholder="Prénom" autocomplete="off" oninput="Team._redraw()"></div></div></div>
        ${isAdmin && (!m || !m.email || m.id.startsWith('m_')) ? `<div class="fg"><label>Adresse de connexion (facultatif)</label><input id="tmEmail" type="email" value="${U.esc((m && m.email) || '')}" placeholder="adresse du compte de l’appli"><p class="muted help">Les membres qui partagent le même compte s’y retrouvent tous : chacun choisit « c’est moi » sur son appareil.</p></div>` : ''}
        <div class="fg"><label>Couleur de la pastille</label><div class="team-colors" id="tmColors">${this._swatches()}</div></div>
        <div class="fg"><label>Photo (facultatif)</label><div class="frow" style="align-items:center;">
          <label class="btn-ghost btn-sm" style="cursor:pointer;">${U.icon('image')} Choisir une photo<input type="file" accept="image/*" style="display:none" onchange="Team._photo(this)"></label>
          <button type="button" class="btn-ghost btn-sm" onclick="Team._draft.photo='';Team._redraw()">Retirer la photo</button></div></div>
        ${m && isAdmin && !this.isMe(m.id) ? `<button type="button" class="btn-ghost btn-sm" style="color:var(--alerte)" onclick="Team.remove('${m.id}')">${U.icon('trash-2')} Retirer ce membre</button>` : ''}`,
      onOk: () => {
        const name = U.val('tmName').trim(); if (!name) { U.toast('Indique le prénom.', true); return false; }
        const emailEl = document.getElementById('tmEmail'), email = emailEl ? emailEl.value.trim().toLowerCase() : null;
        let t = m;
        if (!t) { t = { id: email && !this.members().some(x => x.id === email) ? email : 'm_' + U.uid(), email: email || '', role: 'team' }; this.members().push(t); }
        else if (email !== null) t.email = email;
        t.name = name; t.color = this._color(this._draft.color); t.photo = this._draft.photo || '';
        Store.save('team'); U.closeModal(); App.rerender();
      }
    });
  },
  _prev(name) { const d = this._draft || {}; const ph = d.photo ? ` photo" style="--pc:${this._color(d.color)};background-image:url('${d.photo}')` : `" style="--pc:${this._color(d.color)}`; return `<span class="pastille pz-xl${ph}">${d.photo ? '' : U.esc((name || '?').charAt(0).toUpperCase())}</span>`; },
  _swatches() { const cur = this._draft.color; return this.colors().map(c => `<button type="button" class="swatch${c === cur ? ' on' : ''}" style="--pc:${c}" aria-label="Couleur ${c}" onclick="Team._draft.color='${c}';Team._redraw()"></button>`).join('') + `<label class="swatch custom" title="Autre couleur" style="--pc:${this._color(cur)}">${U.icon('palette')}<input type="color" value="${this._color(cur)}" onchange="Team._draft.color=this.value;Team._redraw()"></label>`; },
  _redraw() { const p = document.getElementById('tmPrev'); if (p) p.innerHTML = this._prev(U.val('tmName')); const c = document.getElementById('tmColors'); if (c) c.innerHTML = this._swatches(); },
  /* Photo réduite à 128 px (JPEG) : quelques Ko dans les données, rien n'est envoyé ailleurs */
  _photo(inp) {
    const f = inp.files && inp.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => { const img = new Image(); img.onload = () => {
      const s = 128, cv = document.createElement('canvas'); cv.width = cv.height = s; const ctx = cv.getContext('2d');
      const k = Math.max(s / img.width, s / img.height), w = img.width * k, h = img.height * k;
      ctx.drawImage(img, (s - w) / 2, (s - h) / 2, w, h);
      this._draft.photo = cv.toDataURL('image/jpeg', .82); inp.value = ''; this._redraw();
    }; img.src = r.result; };
    r.readAsDataURL(f);
  },
  async remove(id) {
    const m = this.byId(id); if (!m) return;
    if (!await U.confirm('Retirer ' + m.name + ' de l’équipe ?\nSes tâches et demandes restent, avec son prénom.')) return;
    this.data().members = this.members().filter(x => x.id !== id); Store.save('team'); U.closeModal(); App.rerender();
  }
};

/* ---------------- To-do list de l'équipe ---------------- */
const Todo = {
  STATUS: [['todo', 'À faire'], ['doing', 'En cours'], ['done', 'Terminé']],
  /* Niveau d'urgence (Antho 2026-12-28) : [valeur, libellé, icône], du moins au plus urgent */
  PRIO: [['', 'Normal', ''], ['high', 'Important', 'flag'], ['urgent', 'Urgent', 'siren']],
  SORT_KEY: 'touffu_todoSort',
  filter: 'me',   // me | team | all
  rank(t) { return Math.max(0, this.PRIO.findIndex(p => p[0] === (t.prio || ''))); },
  prio(t) { return this.PRIO[this.rank(t)][0]; },   // niveau inconnu ou tâche d'avant = normal
  /* Tri des colonnes, mémorisé sur l'appareil : prio (urgence, puis date butoir) | due (date butoir, puis urgence) */
  sort() { let s = ''; try { s = localStorage.getItem(this.SORT_KEY); } catch (e) {} return s === 'due' ? 'due' : 'prio'; },
  setSort(s) { try { localStorage.setItem(this.SORT_KEY, s); } catch (e) {} App.rerender(); },
  sorted(rows, st, by) {
    const due = (a, b) => (a.due || '9999').localeCompare(b.due || '9999'), pr = (a, b) => this.rank(b) - this.rank(a);
    return rows.slice().sort((a, b) => st === 'done' ? (b.doneAt || b.upd || 0) - (a.doneAt || a.upd || 0)
      : (by === 'due' ? due(a, b) || pr(a, b) : pr(a, b) || due(a, b)) || (b.ts || 0) - (a.ts || 0));
  },
  list() { return Store.state.todos || (Store.state.todos = []); },
  get(id) { return this.list().find(t => t.id === id); },
  to(t) { return t.to || t.by; },   // personne choisie = la personne qui l'a créée
  /* Tâche qui me concerne : pour moi, pour toute l'équipe, ou créée par moi */
  concerns(t, me) { const to = this.to(t); return to === me || to === '*' || t.by === me; },
  visible() {
    const me = Team.meId();
    return this.list().filter(t => this.filter === 'all' ? true : this.filter === 'team' ? this.to(t) === '*' : (this.to(t) === me || this.to(t) === '*'));
  },
  late(t) { return t.status !== 'done' && t.due && U.daysTo(t.due) < 0; },
  render() {
    const me = Team.meId(), all = this.list(), n = f => all.filter(t => t.status !== 'done' && (f === 'all' || (f === 'team' ? this.to(t) === '*' : (this.to(t) === me || this.to(t) === '*')))).length;
    const rows = this.visible(), by = this.sort();
    const col = st => {
      const r = this.sorted(rows.filter(t => (t.status || 'todo') === st), st, by), urg = st === 'done' ? 0 : r.filter(t => this.prio(t) === 'urgent').length;
      const lab = this.STATUS.find(s => s[0] === st)[1];
      const body = r.map(t => this.card(t)).join('') || `<p class="muted todo-empty">${st === 'done' ? 'Rien de terminé pour l’instant.' : 'Rien ici.'}</p>`;
      return `<section class="card todo-col st-${st}"><header class="card-head"><div><h2>${lab} <span class="badge info">${r.length}</span>${urg ? ` <span class="badge todo-lvl urgent">${U.icon('siren')} ${urg} urgente${urg > 1 ? 's' : ''}</span>` : ''}</h2></div></header>${st === 'done' ? U.fold('todoDone', r.length, body, { limit: 6, unit: 'tâches' }) : body}</section>`;
    };
    return `<div class="toolbar todo-bar">${U.seg([
        { l: `Pour moi (${n('me')})`, on: this.filter === 'me', js: "Todo.filter='me';App.rerender()" },
        { l: `Toute l’équipe (${n('team')})`, on: this.filter === 'team', js: "Todo.filter='team';App.rerender()" },
        { l: `Tout (${n('all')})`, on: this.filter === 'all', js: "Todo.filter='all';App.rerender()" }], { label: 'Filtrer les tâches', scroll: true })}
      ${U.seg([{ l: 'Par urgence', on: by === 'prio', js: "Todo.setSort('prio')" }, { l: 'Par date', on: by === 'due', js: "Todo.setSort('due')" }], { label: 'Trier les tâches', sm: true })}
      <button class="btn-cta" onclick="Todo.form('')">${U.icon('plus')} Nouvelle tâche</button></div>
      <div class="todo-board">${col('todo')}${col('doing')}${col('done')}</div>`;
  },
  card(t) {
    const ps = this.prods(t), max = 6;
    const d = t.due ? U.daysTo(t.due) : null, late = this.late(t);
    const st = t.status || 'todo', next = st === 'todo' ? 'doing' : st === 'doing' ? 'done' : 'todo';
    const nextLbl = { doing: 'Commencer', done: 'Terminer', todo: 'Rouvrir' }[next];
    return `<article class="todo-card${late ? ' late' : ''}${st === 'done' ? ' done' : ''}" onclick="if(!event.target.closest('button'))Todo.form('${t.id}')" tabindex="0">
      <div class="todo-top"><b class="todo-title">${U.esc(t.title)}</b>
        <span class="todo-who" title="De ${U.esc(Team.name(t.by))} pour ${U.esc(Team.name(this.to(t)))}">${Team.dot(t.by, { size: 'sm' })}<span class="arr">›</span>${Team.dot(this.to(t))}</span></div>
      ${t.desc ? `<p class="todo-desc">${U.esc(t.desc)}</p>` : ''}
      <div class="todo-meta">
        ${this.prioTag(t)}
        ${ps.slice(0, max).map(p => { const n = this._prodName(p); return `<span class="badge info">${n ? U.icon('package') + ' ' + U.esc(n) : ''}${n && p.lot ? ' · ' : ''}${p.lot ? 'lot ' + U.esc(p.lot) : ''}</span>`; }).join('')}
        ${ps.length > max ? `<span class="badge info">+ ${ps.length - max} autre${ps.length - max > 1 ? 's' : ''}</span>` : ''}
        ${t.due ? `<span class="badge ${late ? 'bad' : d !== null && d <= 1 && st !== 'done' ? 'warn' : 'info'}">${U.icon('calendar')} ${late ? 'en retard · ' : ''}${U.frDate(t.due)}</span>` : ''}
        ${st === 'done' && t.doneBy ? `<span class="muted">terminé par ${U.esc(Team.name(t.doneBy))}</span>` : ''}
      </div>
      <div class="todo-act"><button type="button" class="btn-ghost btn-sm" onclick="Todo.setStatus('${t.id}','${next}')">${U.icon(next === 'done' ? 'circle-check' : next === 'doing' ? 'clock' : 'refresh-cw')} ${nextLbl}</button>
        <span class="todo-act-r"><button type="button" class="btn-icon" title="Dupliquer" aria-label="Dupliquer la tâche" onclick="Todo.dup('${t.id}')">${U.icon('files')}</button>
        <button type="button" class="btn-icon" title="Supprimer" aria-label="Supprimer" onclick="Todo.del('${t.id}')">${U.icon('trash-2')}</button></span></div>
    </article>`;
  },
  /* Niveau sur la carte : pastille-menu (un toucher → Normal / Important / Urgent) ; simple rappel une fois la tâche terminée */
  prioTag(t) {
    const [v, l, ico] = this.PRIO[this.rank(t)];
    if (t.status === 'done') return v ? `<span class="badge info">${U.icon(ico)} ${l}</span>` : '';
    return `<span class="todo-prio todo-lvl ${v}">${ico ? U.icon(ico) : ''}<select title="Niveau d’urgence" aria-label="Niveau d’urgence" onchange="Todo.setPrio('${t.id}',this.value)">${this.PRIO.map(p => `<option value="${p[0]}"${p[0] === v ? ' selected' : ''}>${p[1]}</option>`).join('')}</select></span>`;
  },
  setPrio(id, p) {
    const t = this.get(id); if (!t || this.prio(t) === p) return;
    t.prio = p; this._touch(t);
    Store.save('todos'); App.rerender();
    if (p === 'urgent' && t.status !== 'done' && typeof Push !== 'undefined') Push.notify(Equipe.pushMsg('todourgent', t));
  },
  _touch(t) { t.upd = Date.now(); t.updBy = Team.meId(); },
  setStatus(id, st) {
    const t = this.get(id); if (!t) return;
    t.status = st; this._touch(t);
    if (st === 'done') { t.doneAt = Date.now(); t.doneBy = Team.meId(); } else { delete t.doneAt; delete t.doneBy; }
    Store.save('todos'); App.rerender();
    if (st === 'done') U.toast('Tâche terminée.');
    if (st === 'done' && typeof Push !== 'undefined') Push.notify(Equipe.pushMsg('tododone', t));
  },
  async del(id) {
    const t = this.get(id); if (!t) return;
    if (!await U.confirm('Supprimer la tâche « ' + t.title + ' » ?')) return;
    Store.state.todos = this.list().filter(x => x.id !== id); Store.save('todos'); U.closeModal(); App.rerender();
  },
  /* Produits proposés dans la recherche : ceux déjà dans la liste n'y sont plus (Antho 2026-12-28, « je vais avoir tendance à le cliquer deux fois »). Pour un 2e lot du même produit, taper son nom en entier. */
  productOptions() { const on = new Set(this._fp.map(p => this._prodName(p).trim().toLowerCase())); return (Store.state.stockM || []).filter(p => !on.has(String(p.name || '').trim().toLowerCase())).sort((a, b) => U.sortFr(a.name, b.name)).map(p => `<option value="${U.esc(p.name)}"></option>`).join(''); },
  lotOptions(pId) { const p = (Store.state.stockM || []).find(x => x.id === pId); return p ? Etiq.lotsFor(p).map(l => `<option value="${U.esc(l.lot)}">${l.inStock ? 'en stock' : 'achat'}${l.dluo ? ' · DLUO ' + U.frDate(l.dluo) : ''}</option>`).join('') : ''; },
  _pid(name) { const n = String(name || '').trim().toLowerCase(); const p = n && (Store.state.stockM || []).find(x => String(x.name || '').trim().toLowerCase() === n); return p ? p.id : ''; },
  /* Nom affiché dans le champ « Produit lié » : produit du stock, sinon le texte libre gardé sur la tâche. */
  _prodName(t) { const p = t && t.productId ? (Store.state.stockM || []).find(x => x.id === t.productId) : null; return p ? p.name : String((t && t.productName) || ''); },
  /* Produit choisi ou tapé dans le champ : produit du stock, sinon texte libre. */
  _prodOf(txt) { txt = String(txt || '').trim(); const pid = this._pid(txt); return { productId: pid, productName: pid ? '' : txt }; },
  /* Produits liés d'une tâche (plusieurs depuis le 2026-12-28), chacun avec son lot. Le premier reste dans productId / productName / lot (anciennes tâches), les suivants dans `more`. */
  prods(t) { return (t.productId || t.productName || t.lot ? [t] : []).concat(t.more || []).map(p => ({ productId: p.productId || '', productName: p.productName || '', lot: p.lot || '' })); },
  _setProds(o, list) {
    const [a, ...more] = list.map(p => ({ productId: p.productId || '', productName: p.productName || '', lot: String(p.lot || '').trim() }));
    Object.assign(o, a || { productId: '', productName: '', lot: '' });
    if (more.length) o.more = more; else delete o.more;
    return o;
  },
  /* ----- Produits liés dans la fenêtre : une ligne par produit (this._fp), le champ de recherche en ajoute ----- */
  _fp: [],
  _phProd() { return this._fp.length ? 'Ajouter un autre produit' : 'Rechercher un produit du stock'; },
  _prodRows() {
    return this._fp.map((p, i) => `<div class="td-prod">${U.icon('package')}<b>${U.esc(this._prodName(p) || 'Sans produit')}</b>
      <input data-clcombo="dl:tdLots${i}" placeholder="N° de lot" aria-label="N° de lot (facultatif)" value="${U.esc(p.lot)}" autocomplete="off" oninput="Todo._fp[${i}].lot=this.value"><datalist id="tdLots${i}">${this.lotOptions(p.productId)}</datalist>
      <button type="button" class="btn-icon" title="Retirer ce produit" aria-label="Retirer ce produit" onclick="Todo._rmProd(${i})">${U.icon('x')}</button></div>`).join('');
  },
  _drawProds() { const b = document.getElementById('tdProds'), i = document.getElementById('tdProd'); if (b) b.innerHTML = this._prodRows(); if (i) i.placeholder = this._phProd(); const l = document.getElementById('tdProdList'); if (l) l.innerHTML = this.productOptions(); },
  _addProd(txt) {
    const i = document.getElementById('tdProd'); if (i) i.value = '';
    if (!String(txt || '').trim()) return;
    const p = Object.assign(this._prodOf(txt), { lot: '' }), n = this._prodName(p).toLowerCase();
    // … et un début de nom qui ne désigne plus qu'un produit déjà choisi (« boud ») n'ajoute pas une ligne « boud »
    if (this._fp.some(x => !String(x.lot).trim() && this._prodName(x).toLowerCase() === n) || (!p.productId && this._fp.some(x => U.has(this._prodName(x), n)))) { U.toast('Ce produit est déjà dans la liste.'); return; }   // le même produit reste possible pour un 2e lot
    this._fp.push(p); this._drawProds();
  },
  _rmProd(i) { this._fp.splice(i, 1); this._drawProds(); },
  /* Entrée dans la recherche : ajoute la proposition choisie aux flèches, sinon la première (sinon le texte tapé), sans valider toute la fenêtre */
  _prodKey(e) {
    const v = e.target.value.trim(), cb = Clients._cb;
    if (e.key !== 'Enter' || !(v || (cb && cb.i >= 0))) return;
    e.preventDefault(); e.stopPropagation(); Clients.cbClose();   // sans stopPropagation, Entrée validerait aussi la fenêtre (utils.js)
    const r = cb && (cb.i >= 0 ? cb.rows[cb.i] : !this._pid(v) && cb.rows[0]);
    this._addProd(r ? r.show : v);
  },
  /* Contenu d'une tâche à dupliquer : nouvelle tâche « à faire », sans l'historique d'origine. */
  _copy(t) { return { title: t.title || '', desc: t.desc || '', ...this._setProds({}, this.prods(t)), to: t.to || '', due: t.due || '', ...(this.prio(t) ? { prio: this.prio(t) } : {}), status: 'todo' }; },
  dup(id) { const t = this.get(id); if (!t) return; U.closeModal(); this.form('', this._copy(t)); },
  form(id, preset) {
    const t = id ? this.get(id) : null; if (id && !t) return;
    const me = Team.meId(), v = Object.assign({ title: '', desc: '', productId: '', lot: '', to: me, due: '', status: 'todo' }, t || {}, preset || {});
    if (t && !t.to) v.to = t.by;
    this._fp = this.prods(v);
    const opts = [{ id: '*', name: 'Toute l’équipe' }].concat(Team.members().map(m => ({ id: m.id, name: m.name + (m.id === me ? ' (moi)' : '') })));
    if (v.to && !opts.some(o => o.id === v.to)) opts.push({ id: v.to, name: Team.name(v.to) });
    U.modal({
      title: t ? 'Modifier la tâche' : preset && preset.title ? 'Dupliquer la tâche' : 'Nouvelle tâche', okLabel: t ? 'Enregistrer' : 'Ajouter la tâche',
      body: `<div class="fg"><label>Titre</label><input id="tdTitle" value="${U.esc(v.title)}" placeholder="Ex. : conditionner le lot de trachées" autocomplete="off"></div>
        <div class="fg"><label>Description (facultatif)</label><textarea id="tdDesc" rows="3">${U.esc(v.desc)}</textarea></div>
        <div class="fg"><label>Niveau d’urgence</label>${U.seg(this.PRIO.map(p => ({ l: (p[2] ? U.icon(p[2]) + ' ' : '') + p[1], on: p[0] === this.prio(v), js: `Todo._pickSeg(this,'tdPrio','${p[0]}')` })), { full: true, label: 'Niveau d’urgence' })}<input type="hidden" id="tdPrio" value="${this.prio(v)}"></div>
        <div class="fg"><label>Pour qui ?</label><div class="todo-assign" id="tdTo">${opts.map(o => `<button type="button" class="team-chip${o.id === v.to ? ' on' : ''}" data-to="${U.esc(o.id)}" onclick="Todo._pickTo(this)">${Team.dot(o.id)}<span><b>${U.esc(o.name)}</b></span></button>`).join('')}</div></div>
        <div class="fg"><label>Produits liés (facultatif)</label><div id="tdProds" class="td-prods">${this._prodRows()}</div>
          <input id="tdProd" data-clcombo="dl:tdProdList" placeholder="${this._phProd()}" autocomplete="off" aria-label="Ajouter un produit lié" onclick="Clients._cbOpen(this)" onkeydown="Todo._prodKey(event)" onchange="Todo._addProd(this.value)"><datalist id="tdProdList">${this.productOptions()}</datalist></div>
        <div class="frow">
          <div class="fg" style="flex:1 1 160px"><label>Date butoir (facultatif)</label><input id="tdDue" type="date" value="${U.esc(v.due)}"></div>
          <div class="fg" style="flex:2 1 260px"><label>Statut</label>${U.seg(this.STATUS.map(s => ({ l: s[1], on: s[0] === v.status, js: `Todo._pickSeg(this,'tdSt','${s[0]}')` })), { full: true })}<input type="hidden" id="tdSt" value="${v.status}"></div>
        </div>
        ${t ? `<p class="muted help">Créée par ${U.esc(Team.name(t.by))} le ${U.frDateTime(t.ts)}${t.updBy && t.upd !== t.ts ? ' · modifiée par ' + U.esc(Team.name(t.updBy)) + ' le ' + U.frDateTime(t.upd) : ''}.</p>
          <div class="todo-form-act"><button type="button" class="btn-ghost btn-sm" onclick="Todo.dup('${t.id}')">${U.icon('files')} Dupliquer la tâche</button>
          <button type="button" class="btn-ghost btn-sm" style="color:var(--alerte)" onclick="Todo.del('${t.id}')">${U.icon('trash-2')} Supprimer la tâche</button></div>` : ''}`,
      onOk: () => {
        const title = U.val('tdTitle').trim(); if (!title) { U.toast('Donne un titre à la tâche.', true); return false; }
        if (U.val('tdProd').trim()) this._addProd(U.val('tdProd'));
        const o = t || { id: U.uid(), ts: Date.now(), by: me };
        const st = U.val('tdSt') || 'todo', prevTo = t ? this.to(t) : null, prevSt = t ? t.status : null, prevPrio = t ? this.prio(t) : '';
        Object.assign(o, { title, desc: U.val('tdDesc').trim(), to: ((document.querySelector('#tdTo .team-chip.on') || {}).dataset || {}).to || me, due: U.val('tdDue') || '', prio: U.val('tdPrio') || '' });
        this._setProds(o, this._fp);
        if (o.status !== st) { o.status = st; if (st === 'done') { o.doneAt = Date.now(); o.doneBy = me; } else { delete o.doneAt; delete o.doneBy; } }
        this._touch(o);
        if (!t) this.list().unshift(o);
        Store.save('todos'); U.closeModal(); App.rerender();
        if (typeof Push !== 'undefined') {
          if (o.status !== 'done' && this.to(o) !== me && this.to(o) !== prevTo) Push.notify(Equipe.pushMsg('todo', o));
          else if (o.status !== 'done' && this.prio(o) === 'urgent' && prevPrio !== 'urgent') Push.notify(Equipe.pushMsg('todourgent', o));
          else if (o.status === 'done' && prevSt !== 'done') Push.notify(Equipe.pushMsg('tododone', o));
        }
        U.toast(t ? 'Tâche modifiée.' : 'Tâche ajoutée' + (o.to !== me ? ' pour ' + Team.name(o.to) + '.' : '.'));
      }
    });
    if (!t) setTimeout(() => { const i = document.getElementById('tdTitle'); if (i) i.focus(); }, 30);
  },
  _pickTo(b) { b.parentNode.querySelectorAll('.team-chip').forEach(x => x.classList.toggle('on', x === b)); },
  _pickSeg(b, id, val) { b.parentNode.querySelectorAll('button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); document.getElementById(id).value = val; }
};

/* ---------------- Demandes d'étiquettes ---------------- */
const Etiq = {
  OUTBOX: 'touffu_labOutbox',
  filter: 'todo',
  _s: null,
  list() { return Store.state.labels || (Store.state.labels = []); },
  get(id) { return this.list().find(r => r.id === id); },
  isAdmin() { return window.App && App.role === 'admin'; },
  _norm(s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, ''); },
  product(id) { return (Store.state.stockM || []).find(p => p.id === id) || null; },
  /* Conditionnements proposés = variantes du produit qui ont leur propre stock (100G, 250G, 500G…), dans l'ordre de l'appli */
  variantsFor(p) { return (p && p.variants || []).filter(v => !(typeof Stock !== 'undefined' && Stock.isVirtual(p, v))).slice().sort((a, b) => U.sortFr(Pricing.labelVariant(a), Pricing.labelVariant(b))); },
  /* Lots d'un produit : en stock (toutes tailles confondues) + achats pas encore rangés en stock */
  lotsFor(p) {
    const map = new Map();
    this.variantsFor(p).forEach(v => (v.lots || []).forEach(l => {
      const k = this._norm(l.lotNumber); if (!k) return;
      const e = map.get(k) || { lot: String(l.lotNumber).trim(), dluo: l.dluo || '', qty: 0, inStock: true };
      e.qty += U.num(l.qtyGeneral) + U.num(l.qtyEvent); if (!e.dluo && l.dluo) e.dluo = l.dluo; e.inStock = true;
      map.set(k, e);
    }));
    this.pendingFor(p.id).forEach(a => {
      const k = this._norm(a.lot) || 'achat:' + a.src.pid + a.src.lid;
      const e = map.get(k);
      if (e) { e.src = e.src || a.src; e.buy = a.date; if (!e.dluo) e.dluo = a.dluo; }
      else map.set(k, { lot: a.lot, dluo: a.dluo, qty: 0, inStock: false, src: a.src, buy: a.date });
    });
    return [...map.values()].sort((a, b) => (!a.inStock || a.qty > 0 ? 0 : 1) - (!b.inStock || b.qty > 0 ? 0 : 1) || String(b.buy || b.dluo || '').localeCompare(String(a.buy || a.dluo || '')));
  },
  /* Achats de ce produit pas encore (entièrement) rangés en stock. Admin : factures ; équipe : copie sans prix « Réception » (lignes avec ref). */
  pendingFor(pId) {
    const out = [];
    if (this.isAdmin() && typeof Achats !== 'undefined') Achats.list().forEach(p => (p.lines || []).forEach(l => {
      if (l.cat === 'mastication' && l.ref === pId && (p.pending || (l.recv && !l.recv.closed))) out.push({ lot: l.lot || '', dluo: l.dluo || '', date: p.date || '', src: { pid: p.id, lid: l.id } });
    }));
    else (Store.state.receptions || []).forEach(r => (r.lines || []).forEach(l => { if (l.ref === pId) out.push({ lot: l.lot || '', dluo: l.dluo || '', date: r.date || '', src: { pid: r.id, lid: l.id } }); }));
    return out;
  },
  total(r) { return (r.lines || []).reduce((a, l) => a + U.num(l.qty), 0); },
  linesTxt(r) { return (r.lines || []).filter(l => U.num(l.qty) > 0).map(l => U.num(l.qty) + ' × ' + l.label).join(' · '); },
  /* Texte à coller dans le skill Claude d'impression : « Spratt — lot 338126 — DLUO 12/05/2027 : 24 × 100G, 12 × 250G » */
  copyTxt(r) { const p = this.product(r.productId); return `${p ? p.name : r.productName}${r.lot ? ' — lot ' + r.lot : ''}${r.dluo ? ' — DLUO ' + U.frDate(r.dluo) : ''} : ${(r.lines || []).filter(l => U.num(l.qty) > 0).map(l => U.num(l.qty) + ' × ' + l.label).join(', ')}${r.note ? ' (' + r.note + ')' : ''}`; },
  copy(id) {
    const r = this.get(id); if (!r) return; const t = this.copyTxt(r);
    const done = () => U.toast('Copié : ' + t);
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, () => U.alert(t, 'À copier'));
    else U.alert(t, 'À copier');
  },

  /* ----- Fenêtre de demande (bouton « Étiquettes » de la barre du haut) : produit → lot → quantités ----- */
  open(editId) {
    if (window.App && App.isViewer) return;
    if (editId) {
      const r = this.get(editId); if (!r) return;
      const qty = {}; (r.lines || []).forEach(l => { if (l.vId) qty[l.vId] = U.num(l.qty); });
      this._s = { step: 'qty', editId, pId: r.productId, lot: r.lot || '', dluo: r.dluo || '', src: r.src || null, qty, extra: (r.lines || []).filter(l => !l.vId).map(l => ({ label: l.label, qty: U.num(l.qty) })), note: r.note || '', q: '' };
    } else this._s = { step: 'search', q: '', qty: {}, extra: [], note: '' };
    U.modal({ title: `${U.icon('tag')} ${editId ? 'Modifier la demande' : 'Demander des étiquettes'}`, body: '<div id="etqBody"></div>', hideOk: true });
    const bg = document.getElementById('modalBg'); if (bg) bg.querySelector('.modal').classList.add('etq-modal');
    this.draw();
  },
  /* Raccourci depuis une ligne de lot du Stock (Antho 2026-12-28) : produit et lot déjà choisis, on arrive sur les quantités. Lot sans numéro : choix du lot. */
  openLot(pId, vId, lId) {
    if (window.App && App.isViewer) return;
    const p = this.product(pId), v = p && (p.variants || []).find(x => x.id === vId), l = v && (v.lots || []).find(x => x.id === lId); if (!l) return;
    this.open();
    const k = this._norm(l.lotNumber), known = k && this.lotsFor(p).find(x => this._norm(x.lot) === k);
    Object.assign(this._s, { pId, qty: {}, extra: [] }, k ? { step: 'qty', lot: String(l.lotNumber).trim(), dluo: l.dluo || (known && known.dluo) || '', src: (known && known.src) || null } : { step: 'lot' });
    this.draw();
  },
  draw() {
    const box = document.getElementById('etqBody'); if (!box) return;
    const s = this._s, p = s.pId ? this.product(s.pId) : null;
    const md = box.closest('.modal'); if (md) md.classList.toggle('etq-qty-step', s.step === 'qty');
    if (s.step === 'search') {
      box.innerHTML = `<div class="etq-search">${U.icon('search')}<input id="etqQ" type="search" inputmode="search" enterkeyhint="search" placeholder="Nom du produit…" autocomplete="off" value="${U.esc(s.q)}" oninput="Etiq._s.q=this.value;Etiq._results()"></div><div id="etqRes" class="etq-list"></div>`;
      this._results();
      setTimeout(() => { const i = document.getElementById('etqQ'); if (i) i.focus(); }, 30);
      return;
    }
    const head = `<button type="button" class="etq-prod" onclick="Etiq._s.step='search';Etiq.draw()" title="Changer de produit">${U.icon('package')}<span><b>${U.esc(p ? p.name : 'Produit supprimé')}</b>${s.step === 'qty' ? `<small>${s.lot ? 'lot ' + U.esc(s.lot) : 'sans n° de lot'}${s.dluo ? ' · DLUO ' + U.frDate(s.dluo) : ''}</small>` : '<small>choisis le lot</small>'}</span><span class="muted">changer</span></button>`;
    if (s.step === 'lot') {
      const lots = this.lotsFor(p);
      box.innerHTML = head + `<div class="etq-list">${lots.map((l, i) => `<button type="button" class="etq-row" onclick="Etiq._pickLot(${i})"><span class="etq-lot">${l.lot ? 'Lot ' + U.esc(l.lot) : 'Achat sans n° de lot'}</span>
          <span class="muted">${l.inStock ? (l.qty > 0 ? U.qty(l.qty) + ' en stock' : 'épuisé') : 'achat pas encore en stock'}${l.buy ? ' · acheté le ' + U.frDate(l.buy) : ''}${l.dluo ? ' · DLUO ' + U.frDate(l.dluo) : ''}</span>
          ${!l.inStock ? '<span class="badge warn">nouveau</span>' : ''}</button>`).join('') || '<p class="muted">Aucun lot connu pour ce produit.</p>'}</div>
        <div class="etq-other"><input id="etqLot" placeholder="Autre n° de lot" autocomplete="off" inputmode="text"><button type="button" class="btn-cta" onclick="Etiq._pickLot(-1)">OK</button></div>
        <button type="button" class="btn-ghost btn-sm" onclick="Etiq._pickLot(-2)">Sans n° de lot</button>`;
      this._lots = lots;
      return;
    }
    // step qty
    const vars = this.variantsFor(p);
    const row = (key, label, q) => `<div class="etq-qty"><span class="etq-v">${U.esc(label)}</span>
      <button type="button" class="etq-step" aria-label="Moins" onclick="Etiq._add('${key}',-1)">${U.icon('minus')}</button>
      <input id="etqN_${key}" type="number" inputmode="numeric" min="0" step="1" value="${q || ''}" placeholder="0" oninput="Etiq._set('${key}',this.value)">
      <button type="button" class="etq-step" aria-label="Plus" onclick="Etiq._add('${key}',1)">${U.icon('plus')}</button></div>`;
    box.innerHTML = head + `<p class="muted etq-hint">Combien d’étiquettes pour chaque conditionnement ?</p>
      <div class="etq-qtys">${vars.map(v => row(v.id, Pricing.labelVariant(v), s.qty[v.id])).join('')}
        ${s.extra.map((e, i) => `<div class="etq-qty"><input class="etq-v" value="${U.esc(e.label)}" placeholder="Format" oninput="Etiq._s.extra[${i}].label=this.value"><button type="button" class="etq-step" onclick="Etiq._add('x${i}',-1)">${U.icon('minus')}</button><input id="etqN_x${i}" type="number" inputmode="numeric" min="0" value="${e.qty || ''}" placeholder="0" oninput="Etiq._set('x${i}',this.value)"><button type="button" class="etq-step" onclick="Etiq._add('x${i}',1)">${U.icon('plus')}</button></div>`).join('')}</div>
      <button type="button" class="btn-ghost btn-sm" onclick="Etiq._s.extra.push({label:'',qty:0});Etiq.draw()">${U.icon('plus')} Autre format</button>
      <div class="fg mt"><label>Note (facultatif)</label><input id="etqNote" value="${U.esc(s.note)}" placeholder="Ex. : urgent pour le marché de samedi" oninput="Etiq._s.note=this.value"></div>
      <div class="etq-foot"><button type="button" class="btn-ghost" onclick="${s.editId ? 'U.closeModal()' : "Etiq._s.step='lot';Etiq.draw()"}">${s.editId ? 'Fermer' : 'Retour'}</button>
        <button type="button" class="btn-cta etq-send" id="etqSend" onclick="Etiq.submit()">${s.editId ? 'Enregistrer' : 'Envoyer la demande'}<span id="etqTot"></span></button></div>`;
    this._tot();
  },
  _results() {
    const box = document.getElementById('etqRes'); if (!box) return;
    const q = this._s.q.trim(), all = Store.state.stockM || [];
    let list;
    if (q) list = all.filter(p => U.has((p.name || '') + ' ' + (p.meatType || ''), q)).sort((a, b) => U.sortFr(a.name, b.name)).slice(0, 40);
    else { const seen = new Set(); list = this.list().slice().sort((a, b) => (b.ts || 0) - (a.ts || 0)).map(r => r.productId).filter(id => id && !seen.has(id) && seen.add(id)).slice(0, 8).map(id => this.product(id)).filter(Boolean); }
    box.innerHTML = (!q && list.length ? '<div class="ng">Récents</div>' : '') + list.map(p => `<button type="button" class="etq-row" onclick="Etiq._pickProd('${p.id}')"><span class="etq-lot">${U.esc(p.name)}</span><span class="muted">${U.esc(p.meatType || '')}${(p.variants || []).length ? ' · ' + this.variantsFor(p).map(v => Pricing.labelVariant(v)).join(', ') : ''}</span></button>`).join('')
      + (q && !list.length ? '<p class="muted">Aucun produit trouvé.</p>' : '') + (!q && !list.length ? '<p class="muted">Tape le nom du produit.</p>' : '');
  },
  _pickProd(id) {
    const s = this._s; s.pId = id; s.qty = {}; s.extra = [];
    const lots = this.lotsFor(this.product(id));
    s.step = 'lot'; this.draw();
    if (!lots.length) { const i = document.getElementById('etqLot'); if (i) i.focus(); }
  },
  _pickLot(i) {
    const s = this._s;
    if (i === -1) { const v = U.val('etqLot').trim(); if (!v) { U.toast('Tape le n° de lot.', true); return; } s.lot = v; s.dluo = ''; s.src = null; }
    else if (i === -2) { s.lot = ''; s.dluo = ''; s.src = null; }
    else { const l = this._lots[i]; s.lot = l.lot; s.dluo = l.dluo || ''; s.src = l.src || null; }
    s.step = 'qty'; this.draw();
  },
  _get(key) { const s = this._s; return key[0] === 'x' && /^x\d+$/.test(key) ? U.num((s.extra[+key.slice(1)] || {}).qty) : U.num(s.qty[key]); },
  _set(key, v) { const s = this._s, n = Math.max(0, Math.round(U.num(v))); if (/^x\d+$/.test(key)) { if (s.extra[+key.slice(1)]) s.extra[+key.slice(1)].qty = n; } else s.qty[key] = n; this._tot(); },
  _add(key, d) { const n = Math.max(0, this._get(key) + d); this._set(key, n); const i = document.getElementById('etqN_' + key); if (i) i.value = n || ''; },
  _lines() {
    const s = this._s, p = this.product(s.pId), out = [];
    this.variantsFor(p).forEach(v => { const q = U.num(s.qty[v.id]); if (q > 0) out.push({ vId: v.id, label: Pricing.labelVariant(v), qty: q }); });
    s.extra.forEach(e => { if (U.num(e.qty) > 0 && String(e.label || '').trim()) out.push({ vId: '', label: String(e.label).trim(), qty: U.num(e.qty) }); });
    return out;
  },
  _tot() { const n = this._lines().reduce((a, l) => a + l.qty, 0), t = document.getElementById('etqTot'), b = document.getElementById('etqSend'); if (t) t.textContent = n ? ' · ' + n + ' étiquette' + (n > 1 ? 's' : '') : ''; if (b) b.disabled = !n && !this._s.editId; },
  submit() {
    const s = this._s, lines = this._lines(), p = this.product(s.pId), me = Team.meId(), now = Date.now();
    if (!lines.length && !s.editId) { U.toast('Indique au moins une quantité.', true); return; }
    if (s.editId) {
      const r = this.get(s.editId); if (!r) { U.closeModal(); return; }
      r.lines = lines; r.note = String(s.note || '').trim(); r.upd = now; r.updBy = me;
      Store.save('labels'); U.closeModal(); App.rerender(); U.toast('Demande modifiée.');
      if (r.applied && this.canStock(r) && this.stockPlan(r, r.lines).length) this.askFix(r.id);
      return;
    }
    const r = { id: U.uid(), ts: now, by: me, productId: s.pId, productName: p ? p.name : '', lot: s.lot || '', dluo: s.dluo || '', src: s.src || null, lines, note: String(s.note || '').trim(), status: 'todo', upd: now, updBy: me };
    this.list().unshift(r);
    this._outbox(o => { o.push(r); return o; });
    Store.save('labels'); U.closeModal(); App.rerender();
    U.toast('Demande envoyée : ' + this.linesTxt(r));
    if (typeof Push !== 'undefined') Push.notify(Equipe.pushMsg('label', r));
  },
  /* Filet : une demande refusée par le serveur (données modifiées ailleurs au même moment) est renvoyée toute seule, sans que la personne ait à la refaire. */
  _outbox(fn) { let o = []; try { o = JSON.parse(localStorage.getItem(this.OUTBOX) || '[]'); } catch (e) {} if (fn) { o = fn(o); try { localStorage.setItem(this.OUTBOX, JSON.stringify(o)); } catch (e) {} } return o; },
  reconcile() {
    if (!Store.state || Store._flushing || (Store._dirty && Store._dirty.has('labels'))) return;
    const o = this._outbox(); if (!o.length) return;
    let resent = 0; const keep = [];
    o.forEach(r => {
      if (this.get(r.id)) return;   // arrivée sur le serveur (l'état chargé la contient) : sortie du filet
      if (Date.now() - (r.ts || 0) > 2 * 86400000) return;
      this.list().unshift(r); keep.push(r); resent++;
    });
    this._outbox(() => keep);
    if (resent) { Store.save('labels'); U.toast(resent > 1 ? resent + ' demandes d’étiquettes renvoyées.' : 'Demande d’étiquettes renvoyée.'); }
  },

  /* ----- Étiquettes faites → entrée en stock ----- */
  /* Plan (sans rien modifier) : pour chaque conditionnement, écart entre la quantité voulue et celle déjà entrée en stock pour cette demande. */
  stockPlan(r, lines) {
    const p = this.product(r.productId); if (!p) return [];
    const want = {}; (lines || []).forEach(l => { if (l.vId) want[l.vId] = (want[l.vId] || 0) + Math.max(0, Math.round(U.num(l.qty))); });
    const applied = r.applied || {}, ids = [...new Set(Object.keys(want).concat(Object.keys(applied)))];
    return ids.map(vId => {
      const v = p.variants.find(x => x.id === vId); if (!v) return null;
      const prev = applied[vId] || { lotId: '', qty: 0 }, delta = (want[vId] || 0) - U.num(prev.qty);
      const lot = (prev.lotId && (v.lots || []).find(l => l.id === prev.lotId)) || (r.lot ? (v.lots || []).find(l => this._norm(l.lotNumber) === this._norm(r.lot)) : null) || null;
      return { vId, label: Pricing.labelVariant(v), lotId: lot ? lot.id : '', newLot: !lot, delta, qty: want[vId] || 0 };
    }).filter(x => x && x.delta !== 0);
  },
  /* « Ajouter au stock » possible : admin, produit toujours là, au moins une quantité d'un conditionnement suivi en stock. */
  canStock(r) { return this.isAdmin() && !!this.product(r.productId) && (!!r.applied || (r.lines || []).some(l => l.vId)); },
  /* Applique le plan : ajoute (ou retire, jamais sous 0) la différence au stock général du lot ; crée le lot s'il n'existe pas encore dans cette taille.
     Lot venu d'un achat pas encore rangé : le lot créé est inscrit dans le tri de cet achat (comme « ＋ Ajouter un lot » du Stock). Renvoie le nombre de lignes touchées. */
  applyStock(r, lines, dluo) {
    const p = this.product(r.productId); if (!p) return 0;
    const plan = this.stockPlan(r, lines); r.applied = r.applied || {};
    this._packs = [];   // lots qui viennent d'entrer : la question des sachets suit (markDone)
    if (dluo !== undefined) r.dluo = dluo || '';
    plan.forEach(x => {
      const v = p.variants.find(y => y.id === x.vId); v.lots = v.lots || [];
      let lot = x.lotId ? v.lots.find(l => l.id === x.lotId) : null;
      if (!lot) {
        if (x.delta <= 0) { r.applied[x.vId] = { lotId: '', qty: x.qty }; return; }
        lot = { id: U.uid(), lotNumber: r.lot || '', dluo: r.dluo || '', qtyGeneral: 0, qtyEvent: 0, costUnit: U.num(v.costUnit), costFinal: true };
        if (r.src && this._recvOpen(r.src)) lot.src = { pid: r.src.pid, lid: r.src.lid };
        v.lots.push(lot);
      } else if (!lot.dluo && r.dluo) lot.dluo = r.dluo;
      const before = U.num(lot.qtyGeneral);
      lot.qtyGeneral = Math.max(0, before + x.delta);
      if (lot.src) this._distAdd(lot.src, lot.id, v.id, lot.qtyGeneral - before);
      if (x.delta < 0) Sachets.unmark(lot, -x.delta);
      else if (!v.noPack) { Sachets.mark(lot, x.delta); this._packs.push({ pId: p.id, vId: v.id, lId: lot.id, units: x.delta }); }
      r.applied[x.vId] = { lotId: lot.id, qty: x.qty };
    });
    Object.keys(r.applied).forEach(k => { if (!r.applied[k].qty) delete r.applied[k]; });
    if (!Object.keys(r.applied).length) delete r.applied;
    if (plan.length) { Store.save('stockM'); if (r.src && this._recvOpen(r.src)) Store.save('purchases'); }
    return plan.length;
  },
  _recvOpen(src) { if (!this.isAdmin() || typeof Achats === 'undefined') return false; const p = Achats.list().find(x => x.id === src.pid), l = p && (p.lines || []).find(x => x.id === src.lid); return !!(l && l.recv && !l.recv.closed); },
  _distAdd(src, lotId, vId, d) {
    if (!d || !this._recvOpen(src)) return;
    const p = Achats.list().find(x => x.id === src.pid), l = p.lines.find(x => x.id === src.lid), dist = l.recv.dist = l.recv.dist || [];
    const e = dist.find(x => x.lotId === lotId);
    if (e) e.qty = Math.max(0, U.num(e.qty) + d); else if (d > 0) dist.push({ lotId, vId, qty: d });
  },
  _snaps(r) {
    const out = [Store.snapshot('labels', r)], p = this.product(r.productId);
    if (p) out.push(Store.snapshot('stockM', p));
    if (r.src && this._recvOpen(r.src)) { const ps = Achats.snapPurchase(r.src.pid); if (ps) out.push(ps); }
    return out;
  },
  _logStock(r, snaps, what) { const e = Store.log('stock', `${what} — ${r.productName || ''}${r.lot ? ' lot ' + r.lot : ''} : ${this.linesTxt(r)}`, { type: 'restoreBatch', data: snaps }); return e; },
  /* Demande déjà entrée en stock puis modifiée : le stock ne suit que si on dit oui. */
  async askFix(id) {
    let r = this.get(id); if (!r) return;
    const txt = this.stockPlan(r, r.lines).map(x => (x.delta > 0 ? '+' : '−') + Math.abs(x.delta) + ' × ' + x.label).join(', ');
    if (!await U.ask({ title: 'Corriger aussi le stock ?', html: `<p>Ces étiquettes ont déjà été entrées en stock. Différence à appliquer : <b>${U.esc(txt)}</b>.</p>`, okLabel: 'Corriger le stock', cancelLabel: 'Laisser le stock' })) return;
    r = this.get(id); if (!r) return;
    const snaps = this._snaps(r), n = this.applyStock(r, r.lines); if (!n) return;
    r.stockAt = Date.now(); r.stockBy = Team.meId(); Store.save('labels');
    const e = this._logStock(r, snaps, 'Étiquettes modifiées → stock corrigé');
    App.rerender(); U.toast('Stock corrigé.', false, e && e.id);
  },
  /* « Étiquettes faites », et la même fenêtre depuis l'historique (demande déjà faite) pour entrer le stock après coup.
     La case du stock n'est JAMAIS cochée d'avance, et décochée = le stock ne bouge pas (Antho 2027-01-01). */
  markDone(id) {
    const r = this.get(id); if (!r) return;
    const hist = r.status === 'done', p = this.product(r.productId), canStock = this.canStock(r);
    const known = canStock && !r.applied ? this.stockPlan(r, r.lines).filter(x => !x.newLot).map(x => x.label) : [];
    U.modal({
      title: hist ? `${U.icon('arrow-down-to-line')} ${r.applied ? 'Corriger le stock' : 'Ajouter au stock'}` : `${U.icon('circle-check')} Étiquettes faites`, okLabel: 'Valider',
      body: `<p><b>${U.esc(p ? p.name : r.productName)}</b>${r.lot ? ' · lot ' + U.esc(r.lot) : ''}</p>
        <p class="muted help">Nombre d’étiquettes réellement imprimées (modifiable).</p>
        <div class="etq-qtys">${(r.lines || []).map((l, i) => `<div class="etq-qty"><span class="etq-v">${U.esc(l.label)}</span><input id="edN_${i}" type="number" inputmode="numeric" min="0" value="${U.num(l.qty)}"></div>`).join('')}</div>
        ${canStock ? `<label class="ach-chk mt"><input type="checkbox" id="edStock" onchange="document.getElementById('edDl').style.display=this.checked?'':'none'"> ${U.icon('arrow-down-to-line')} Entrer ces quantités en stock${r.lot ? ' (lot ' + U.esc(r.lot) + ')' : ''}${r.applied ? ' <span class="muted">— déjà fait : seule la différence est appliquée</span>' : ''}</label>
          ${known.length ? `<p class="muted help">Lot déjà en stock en ${U.esc(known.join(', '))} : ne coche que si ce sont de nouveaux produits, pas pour un simple ré-étiquetage.</p>` : ''}
          <div id="edDl" class="fg" style="display:none"><label>DLUO du lot</label><input id="edDluo" type="date" value="${U.esc(r.dluo || '')}"></div>
          <p class="muted help">${r.src && this._recvOpen(r.src) ? 'Lot venu d’un achat pas encore rangé : il est inscrit dans le tri de cet achat (Achats).' : 'Les quantités s’ajoutent au stock général du lot ; le lot est créé dans la taille s’il n’existe pas.'}</p>` : ''}`,
      onOk: () => {
        const st = document.getElementById('edStock'), toStock = canStock && !!(st && st.checked);
        if (hist && !toStock) { U.toast('Coche « Entrer ces quantités en stock » pour valider, ou ferme la fenêtre.', true); return; }
        const snaps = this._snaps(r);
        (r.lines || []).forEach((l, i) => { l.qty = Math.max(0, Math.round(U.numVal('edN_' + i))); });
        r.lines = r.lines.filter(l => l.qty > 0);
        r.upd = Date.now(); r.updBy = Team.meId();
        if (!hist) { r.status = 'done'; r.doneAt = r.upd; r.doneBy = r.updBy; }   // depuis l'historique : la date de validation reste celle d'origine
        const n = toStock ? this.applyStock(r, r.lines, document.getElementById('edDluo') ? U.val('edDluo') : undefined) : 0;
        if (n) { r.stockAt = r.upd; r.stockBy = r.updBy; }
        Store.save('labels');
        if (!hist && typeof Push !== 'undefined' && r.by && r.by !== Team.meId()) Push.notify(Equipe.pushMsg('labdone', r));
        const e = n ? this._logStock(r, snaps, hist ? 'Historique des étiquettes → stock' : 'Étiquettes faites → stock') : null;
        if (n && typeof Woo !== 'undefined') {
          const pWoo = this.product(r.productId);
          const skusIn = pWoo ? Object.keys(r.applied || {}).map(vId => { const v = pWoo.variants.find(x => x.id === vId); return v ? String(v.sku || '').trim() : ''; }).filter(Boolean) : [];
          if (skusIn.length) Woo.trackStockIn(skusIn);
        }
        U.closeModal(); App.rerender();
        U.toast(hist ? (n ? 'Stock mis à jour.' : 'Rien à changer : ces quantités sont déjà en stock.') : n ? 'Étiquettes faites, stock mis à jour.' : canStock ? 'Étiquettes faites, stock non modifié.' : 'Étiquettes marquées faites.', false, e && e.id);
        if (n && this._packs.length) Sachets.open(this._packs);
      }
    });
  },
  reopen(id) { const r = this.get(id); if (!r) return; r.status = 'todo'; delete r.doneAt; delete r.doneBy; r.upd = Date.now(); r.updBy = Team.meId(); Store.save('labels'); App.rerender(); },
  async del(id) {
    const r = this.get(id); if (!r) return;
    if (!await U.confirm('Supprimer la demande « ' + this.linesTxt(r) + ' » ?')) return;
    if (r.applied && this.isAdmin() && await U.ask({ title: 'Et le stock ?', html: '<p>Ces étiquettes ont été entrées en stock. Retirer aussi ces quantités du stock ?</p>', okLabel: 'Retirer du stock', cancelLabel: 'Laisser le stock' })) {
      const snaps = this._snaps(r); this.applyStock(r, []); this._logStock(r, snaps, 'Demande d’étiquettes supprimée → stock retiré');
    }
    Store.state.labels = this.list().filter(x => x.id !== id); this._outbox(o => o.filter(x => x.id !== id));
    Store.save('labels'); App.rerender();
  },
  _when(ts) { return ts ? new Date(ts).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'; },
  render() {
    const all = this.list(), todo = all.filter(r => r.status !== 'done').length;
    const rows = all.filter(r => this.filter === 'all' ? true : this.filter === 'done' ? r.status === 'done' : r.status !== 'done')
      .sort((a, b) => this.filter === 'done' ? (b.doneAt || 0) - (a.doneAt || 0) : (b.ts || 0) - (a.ts || 0));
    const card = r => {
      const p = this.product(r.productId), done = r.status === 'done';
      const ap = r.applied ? Object.entries(r.applied).map(([vId, a]) => { const v = p && p.variants.find(x => x.id === vId); return '+' + a.qty + ' ' + (v ? Pricing.labelVariant(v) : ''); }).join(', ') : '';
      const ecart = ap && this.stockPlan(r, r.lines).length;   // quantités corrigées sans toucher au stock
      return `<article class="etq-card${done ? ' done' : ''}">
        ${Team.dot(r.by, { size: 'lg' })}
        <div class="etq-main"><div class="etq-what"><b>${U.esc(this.linesTxt(r))}</b></div>
          <div><b>${U.esc(p ? p.name : r.productName || 'Produit')}</b>${r.lot ? ` <span class="badge info">lot ${U.esc(r.lot)}</span>` : ''}${r.dluo ? ` <span class="badge info">DLUO ${U.frDate(r.dluo)}</span>` : ''}${r.src && !ap ? ' <span class="badge warn">achat pas encore en stock</span>' : ''}</div>
          ${r.note ? `<div class="etq-note">${U.icon('notebook-pen')} ${U.esc(r.note)}</div>` : ''}
          <div class="muted etq-when">${U.esc(Team.name(r.by))} · ${Notif._ago(r.ts)}${done ? ` · faites par ${U.esc(Team.name(r.doneBy))} le ${this._when(r.doneAt)}` : ''}</div>
          ${ap || done ? `<div class="etq-stock">${ap ? `<span class="badge ok">${U.icon('arrow-down-to-line')} Entré en stock : ${U.esc(ap)}</span>${r.stockAt ? ` <span class="muted">le ${this._when(r.stockAt)}</span>` : ''}` : '<span class="badge warn">Stock non mis à jour</span>'}${ecart ? ' <span class="badge warn">Quantités différentes du stock entré</span>' : ''}</div>` : ''}</div>
        <div class="etq-acts">
          ${done && this.canStock(r) ? `<button type="button" class="${ap ? 'btn-ghost' : 'btn-cta'} btn-sm" onclick="Etiq.markDone('${r.id}')">${U.icon('arrow-down-to-line')} ${ap ? 'Corriger le stock' : 'Ajouter au stock'}</button>` : ''}
          ${done ? `<button type="button" class="btn-ghost btn-sm" onclick="Etiq.reopen('${r.id}')">${U.icon('refresh-cw')} Remettre à faire</button>` : `<button type="button" class="btn-cta btn-sm" onclick="Etiq.markDone('${r.id}')">${U.icon('circle-check')} Étiquettes faites</button>`}
          <button type="button" class="btn-ghost btn-sm" onclick="Etiq.copy('${r.id}')" title="Copier le texte pour le skill d’impression">${U.icon('files')} Copier</button>
          <button type="button" class="btn-icon" title="Modifier les quantités" aria-label="Modifier" onclick="Etiq.open('${r.id}')">${U.icon('pencil')}</button>
          <button type="button" class="btn-icon" title="Supprimer" aria-label="Supprimer" onclick="Etiq.del('${r.id}')">${U.icon('trash-2')}</button></div>
      </article>`;
    };
    const perm = typeof Push !== 'undefined' && !Push.active() && !Push.why() && this.isAdmin();
    return `<div class="toolbar todo-bar">${U.seg([
        { l: `À faire (${todo})`, on: this.filter === 'todo', js: "Etiq.filter='todo';App.rerender()" },
        { l: 'Historique', on: this.filter === 'done', js: "Etiq.filter='done';App.rerender()" },
        { l: 'Toutes', on: this.filter === 'all', js: "Etiq.filter='all';App.rerender()" }], { label: 'Filtrer les demandes', scroll: true })}
      <button class="btn-cta" onclick="Etiq.open()">${U.icon('tag')} Demander des étiquettes</button></div>
      ${perm ? `<div class="card etq-perm">${U.icon('bell')}<span>Être prévenu sur ce téléphone ou cet ordinateur quand une demande arrive, même appli fermée.</span><button class="btn-ghost btn-sm" onclick="Push.form()">Activer</button></div>` : ''}
      <section class="card">${rows.length ? U.fold('etqList', rows.length, rows.map(card).join(''), { limit: 12, unit: 'demandes', h: 720 }) : `<div class="empty">${U.icon('tag', { size: 1.6 })}<p>${this.filter === 'done' ? 'Historique vide : les demandes marquées « faites » s’affichent ici.' : 'Aucune étiquette à faire.'}</p></div>`}</section>`;
  }
};

/* ---------------- Page Équipe + notifications ---------------- */
const Equipe = {
  tab: 'taches',
  render() {
    Team.ensureMe();
    const me = Team.meId(), todoN = (Store.state.todos || []).filter(t => t.status !== 'done' && (Todo.to(t) === me || Todo.to(t) === '*')).length;
    const labN = (Store.state.labels || []).filter(r => r.status !== 'done').length;
    App.mount(`<div class="view-title"><h1>Équipe</h1><span class="sub">to-do list et demandes d’étiquettes</span></div>
      <section class="card team-card">${Team.strip()}</section>
      <div class="equipe-tabs">${U.seg([
        { l: `${U.icon('clipboard-list')} Tâches${todoN ? ` <span class="seg-n">${todoN}</span>` : ''}`, on: this.tab === 'taches', js: "event.preventDefault();Equipe.go('taches')", href: '#/equipe/taches' },
        { l: `${U.icon('tag')} Étiquettes${labN ? ` <span class="seg-n">${labN}</span>` : ''}`, on: this.tab === 'etiquettes', js: "event.preventDefault();Equipe.go('etiquettes')", href: '#/equipe/etiquettes' }], { label: 'Équipe' })}</div>
      ${this.tab === 'etiquettes' ? Etiq.render() : Todo.render()}`);
  },
  go(tab) { this.tab = tab; if (App.current === 'equipe') { history.replaceState(null, '', '#/equipe/' + tab); App.rerender(); } else App.go('equipe'); },
  /* Bouton « Étiquettes » de la barre du haut : un toucher, et la recherche de produit s'ouvre (pensé pour les mains occupées au conditionnement). */
  button() {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'notif-btn etq-btn'; b.id = 'etqBtn';
    b.title = 'Demander des étiquettes'; b.setAttribute('aria-label', 'Demander des étiquettes');
    b.innerHTML = U.icon('tag');
    b.onclick = (e) => { e.stopPropagation(); Etiq.open(); };
    return b;
  },
  /* Lignes de la cloche (ajoutées par Notif.items) */
  notifItems() {
    const out = [], me = Team.meId(), admin = Etiq.isAdmin(), recent = ts => Date.now() - (ts || 0) < 3 * 86400000;
    (Store.state.labels || []).slice().sort((a, b) => (b.ts || 0) - (a.ts || 0)).forEach(r => {
      const p = Etiq.product(r.productId), name = (p ? p.name : r.productName) + (r.lot ? ' · lot ' + r.lot : '');
      if (r.status !== 'done' && admin && r.by !== me) out.push({ key: 'lab:' + r.id + ':' + (r.upd || r.ts), group: 'Étiquettes à faire', ico: 'tag', title: Team.name(r.by) + ' demande ' + Etiq.linesTxt(r), sub: name + ' · ' + Notif._ago(r.upd || r.ts) + (r.note ? ' · ' + r.note : ''), go: "Equipe.go('etiquettes')" });
      if (r.status === 'done' && r.by === me && r.doneBy !== me && recent(r.doneAt)) out.push({ key: 'labdone:' + r.id, group: 'Étiquettes', ico: 'circle-check', title: 'Étiquettes faites : ' + Etiq.linesTxt(r), sub: name + ' · ' + Notif._ago(r.doneAt), go: "Etiq.filter='done';Equipe.go('etiquettes')" });
    });
    (Store.state.todos || []).slice().sort((a, b) => Todo.rank(b) - Todo.rank(a)).forEach(t => {
      if (!t.updBy || t.updBy === me) return;
      const to = Todo.to(t), mine = to === me || to === '*', created = t.by === me;
      if (!mine && !created) return;
      if (t.status === 'done' && !(created && recent(t.doneAt))) return;
      const isNew = (t.upd || t.ts) === t.ts;
      const sub = t.status === 'done' ? 'Terminée par ' + Team.name(t.doneBy || t.updBy) : (isNew ? Team.name(t.by) + (to === '*' ? ' pour toute l’équipe' : ' te l’a confiée') : 'Modifiée par ' + Team.name(t.updBy)) + (t.due ? ' · pour le ' + U.frDate(t.due) : '');
      out.push({ key: 'todo:' + t.id + ':' + (t.upd || t.ts), group: 'Tâches', ico: Todo.late(t) ? 'triangle-alert' : t.status !== 'done' && Todo.prio(t) ? Todo.PRIO[Todo.rank(t)][2] : 'clipboard-list', title: (t.status !== 'done' && Todo.prio(t) ? Todo.PRIO[Todo.rank(t)][1] + ' : ' : '') + t.title, sub, go: "Todo.filter='me';Equipe.go('taches')" });
    });
    return out;
  },
  /* Alerte de l'ordinateur (Notification du navigateur) pour une nouvelle demande / tâche, quand l'appli est ouverte en arrière-plan */
  SYS_KEY: 'touffu_sysAnn',
  announce(items) {
    try { Etiq.reconcile(); } catch (e) { console.error(e); }
    const keys = items.filter(i => /^(lab|todo|labdone):/.test(i.key));
    let known = null; try { known = JSON.parse(localStorage.getItem(this.SYS_KEY) || 'null'); } catch (e) {}
    const set = new Set(known || []);
    const fresh = known ? keys.filter(i => !set.has(i.key)) : [];
    keys.forEach(i => set.add(i.key));
    try { localStorage.setItem(this.SYS_KEY, JSON.stringify([...set].slice(-300))); } catch (e) {}
    if (!fresh.length || typeof Notification === 'undefined' || Notification.permission !== 'granted' || !document.hidden) return;
    if (typeof Push !== 'undefined' && Push.active()) return;   // cet appareil reçoit déjà la notification par le relais (pas de doublon)
    fresh.slice(0, 3).forEach(i => { try { const n = new Notification(i.title, { body: i.sub || '', tag: i.key }); n.onclick = () => { window.focus(); Equipe.go(i.key.startsWith('todo') ? 'taches' : 'etiquettes'); n.close(); }; } catch (e) {} });
  },
  /* Notification du téléphone / de l'ordinateur pour une action de l'équipe (envoyée par Push.notify au relais). null = personne à prévenir. */
  pushMsg(kind, x) {
    const me = Team.meId(), qui = Team.name(me);
    if (kind === 'label' || kind === 'labdone') {
      const p = Etiq.product(x.productId), name = (p ? p.name : x.productName || '') + (x.lot ? ' · lot ' + x.lot : '');
      return kind === 'label'
        ? { type: 'etiquettes', roles: ['admin'], titre: qui + ' demande des étiquettes', texte: Etiq.linesTxt(x) + (name ? ' · ' + name : '') + (x.note ? ' · ' + x.note : ''), url: '#/equipe/etiquettes', tag: 'lab-' + x.id }
        : x.by && x.by !== me ? { type: 'etiquettes', membres: [x.by], titre: 'Étiquettes faites', texte: Etiq.linesTxt(x) + (name ? ' · ' + name : '') + ' · par ' + qui, url: '#/equipe/etiquettes', tag: 'lab-' + x.id } : null;
    }
    const to = Todo.to(x);
    if (kind === 'todo') return to === me ? null : { type: 'taches', tous: to === '*', membres: to === '*' ? [] : [to], titre: ({ urgent: 'Tâche urgente : ', high: 'Tâche importante : ' }[Todo.prio(x)] || 'Nouvelle tâche : ') + x.title, texte: qui + (to === '*' ? ' pour toute l’équipe' : ' te l’a confiée') + (x.due ? ' · pour le ' + U.frDate(x.due) : ''), url: '#/equipe/taches', tag: 'todo-' + x.id };
    if (kind === 'todourgent') return to === me ? null : { type: 'taches', tous: to === '*', membres: to === '*' ? [] : [to], titre: 'Tâche urgente : ' + x.title, texte: 'Passée en urgent par ' + qui + (x.due ? ' · pour le ' + U.frDate(x.due) : ''), url: '#/equipe/taches', tag: 'todo-' + x.id };
    if (kind === 'tododone') return x.by && x.by !== me ? { type: 'taches', membres: [x.by], titre: 'Tâche terminée : ' + x.title, texte: 'Terminée par ' + qui, url: '#/equipe/taches', tag: 'todo-' + x.id } : null;
    return null;
  },
  askPermission() { if (typeof Notification === 'undefined') return; Notification.requestPermission().then(() => App.rerender()); }
};
