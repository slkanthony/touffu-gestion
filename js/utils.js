/* ============ Thème clair / sombre ============ */
const Theme = {
  KEY: 'touffu_theme',
  get() { return localStorage.getItem(this.KEY) || 'dark'; },
  apply(t) { document.documentElement.setAttribute('data-theme', t); },
  set(t) { localStorage.setItem(this.KEY, t); this.apply(t); },
  toggle() { this.set(this.get() === 'dark' ? 'light' : 'dark'); }
};
Theme.apply(Theme.get()); // appliqué tout de suite pour éviter un flash en thème clair

/* Ferme tout menu multi-sélection ouvert dès qu'on clique ailleurs (y compris sur un autre
   champ/menu déroulant) — capture:true pour passer avant les autres gestionnaires de clic. */
document.addEventListener('click', (e) => {
  document.querySelectorAll('details.multiselect[open]').forEach(d => {
    if (!d.contains(e.target)) {
      d.open = false;
      const fn = d.getAttribute('ontoggle');
      if (fn) try { new Function(fn).call(d); } catch(_) {}
    }
  });
}, true);

/* Ferme les listes autocomplete ouvertes au clic ailleurs. On ne peut pas utiliser onblur
   ici : App.mount() remplace tout le innerHTML à chaque rendu, donc l'input qui vient de
   s'ouvrir est aussitôt détaché puis recréé — ça déclenche un blur "fantôme" qui refermerait
   la liste immédiatement après son ouverture. Comme pour les menus multi-sélection ci-dessus,
   on détecte plutôt le vrai clic hors du widget (data-onclose porte le nom de la fonction
   globale à appeler, ex: "Ventes.closeCatMenu"). */
document.addEventListener('click', (e) => {
  document.querySelectorAll('[data-onclose]').forEach(el => {
    if (el.contains(e.target)) return;
    // Les modules (Ventes, Stock...) sont des `const` de script, absents de `window` :
    // on passe par new Function pour les résoudre via la portée globale, comme le fait
    // déjà chaque attribut inline onclick="Module.methode()" du reste de l'appli.
    new Function(el.getAttribute('data-onclose') + '()')();
  });
}, true);

/* Téléphone / tablette SEULEMENT (écran tactile, Antho 2026-12-10) : toucher à côté d'un champ en cours de saisie le quitte (le clavier se ferme).
   Sur ordinateur (souris), rien ne change : un clic à côté ne fait rien perdre. Les fenêtres ne se ferment jamais ainsi. */
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' || !(window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches)) return;
  const a = document.activeElement, t = e.target;
  if (!a || !a.matches || !a.matches('input:not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable="true"]')) return;
  if (t === a || (t.closest && t.closest('input, textarea, select, label, button, a, [contenteditable="true"], .autocomplete, .ac-list, .nsel-panel, .dsel-panel, .multiselect-panel'))) return;
  a.blur();
}, true);

/* ============ Utilitaires ============ */
const U = {
  uid: () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
  num: (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isNaN(n) ? 0 : n; },
  eur: (v, dec = 2) => (U.num(v)).toLocaleString('fr-FR', { minimumFractionDigits: Math.min(dec, 2), maximumFractionDigits: Math.min(dec, 2) }) + ' €',
  qty: (v) => (U.num(v)).toLocaleString('fr-FR', { maximumFractionDigits: 2 }),
  pct: (v) => (U.num(v)).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' %',
  esc: (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
  today: () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); },   // date LOCALE (toISOString donnait la veille entre minuit et 2 h)
  /* Jour / mois d'un instant EN HEURE LOCALE (jamais `toISOString()`, qui est en UTC : une vente à 00 h 30 le 1er tombait dans le mois précédent — audit 2026-11-16, C2). `t` = timestamp ou Date. */
  dayKey: (t) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); },
  monthKey: (t) => U.dayKey(t).slice(0, 7),
  frDate: (iso) => { if (!iso) return '—'; const [y, m, d] = String(iso).slice(0, 10).split('-'); return d && y ? `${d}/${m}/${y}` : iso; },
  frDateTime: (ts) => new Date(ts).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }),
  daysTo: (iso) => { if (!iso) return null; return Math.ceil((new Date(iso) - new Date(U.today())) / 86400000); },

  /* Persiste un objet de filtres (recherche, viande, tri…) dans localStorage pour qu'il
     survive à un F5 — appelé en tête de chaque render() de page filtrée : recharge UNE
     SEULE fois par chargement de page (flag __fLoaded posé sur l'objet lui-même), puis
     réenregistre à chaque appel pour capter toute mutation faite par les setters (qu'ils
     réassignent la clé ou mutent un tableau en place, peu importe — on relit l'état actuel).
     Les clés finissant par "Open" (état ouvert/fermé d'un menu déroulant) ne sont jamais
     persistées : on ne veut pas rouvrir un panneau de filtre tout seul au chargement.
     `keys` optionnel : liste de propriétés à cibler sur un objet qui n'est pas dédié aux
     filtres (ex: un module entier avec quelques propriétés éparses) — sinon Object.keys(obj). */
  /* (2026-09-30) Les filtres survivent à un F5 (sessionStorage) mais sont REMIS À ZÉRO dès qu'on quitte la page pour une autre
     page de l'appli (App._render → U.resetFiltersExcept). Changer d'onglet à l'intérieur d'une même page (ex. Stock) les garde. */
  _filtReg: {},
  _filtView(name) {
    if (name.startsWith('stock_')) return 'stock';
    return { catalogue: 'catalogue', b2b: 'b2b', woo: 'woo', accessoires: 'accessoires', stats: 'stats', clients_ui: 'stats', paniers: 'paniers', ventes_hist: 'ventes' }[name] || name;
  },
  syncFilters(name, obj, keys) {
    const lsKey = 'touffu_filt_' + name;
    const isSkipped = k => k === '__fLoaded' || /open$/i.test(k);
    if (!this._filtCleaned) {   // ancienne version : filtres gardés indéfiniment dans localStorage
      this._filtCleaned = true;
      try { Object.keys(localStorage).filter(k => k.startsWith('touffu_filt_')).forEach(k => localStorage.removeItem(k)); } catch (e) {}
    }
    if (!obj.__fLoaded) {
      const defs = {};
      (keys || Object.keys(obj)).forEach(k => { if (!isSkipped(k) && obj[k] !== undefined) defs[k] = JSON.parse(JSON.stringify(obj[k])); });
      this._filtReg[name] = { obj, keys, defs, view: this._filtView(name) };
      try {
        const saved = JSON.parse(sessionStorage.getItem(lsKey) || '{}');
        Object.keys(saved).forEach(k => { if (!isSkipped(k) && (!keys || keys.includes(k))) obj[k] = saved[k]; });
      } catch (e) {}
      obj.__fLoaded = true;
    }
    try {
      const list = keys || Object.keys(obj);
      const out = {};
      list.forEach(k => { if (!isSkipped(k)) out[k] = obj[k]; });
      sessionStorage.setItem(lsKey, JSON.stringify(out));
    } catch (e) {}
  },
  resetFiltersExcept(viewId) {
    Object.keys(this._filtReg).forEach(name => {
      const r = this._filtReg[name];
      if (r.view === viewId) return;
      (r.keys || Object.keys(r.defs)).forEach(k => { if (/open$/i.test(k) || k === '__fLoaded') return; r.obj[k] = k in r.defs ? JSON.parse(JSON.stringify(r.defs[k])) : undefined; });
      try { sessionStorage.removeItem('touffu_filt_' + name); } catch (e) {}
    });
  },

  frDateLong(iso) {
    if (!iso) return '';
    const d = new Date(iso + 'T00:00:00');
    return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  },

  datePickerHTML(id, label = 'DLUO') {
    return `<div class="fg">
      <label>${label}</label>
      <div class="date-picker-wrap">
        <input id="${id}" type="date" onchange="U.datePickerSync('${id}')">
        <span class="date-preview" id="${id}_preview"></span>
      </div>
      <div class="date-quick-btns">
        <button type="button" class="btn-date-quick" onclick="U.setDateQuick('${id}',0)">Aujourd'hui</button>
        <button type="button" class="btn-date-quick" onclick="U.setDateQuick('${id}',30)">+1 mois</button>
        <button type="button" class="btn-date-quick" onclick="U.setDateQuick('${id}',90)">+3 mois</button>
        <button type="button" class="btn-date-quick" onclick="U.setDateQuick('${id}',180)">+6 mois</button>
        <button type="button" class="btn-date-quick" onclick="U.setDateQuick('${id}',365)">+1 an</button>
      </div>
    </div>`;
  },

  setDateQuick(id, days) {
    const d = new Date(); d.setDate(d.getDate() + days);
    const iso = d.toISOString().slice(0, 10);
    const el = document.getElementById(id);
    if (el) { el.value = iso; U.datePickerSync(id); }
  },

  datePickerSync(id) {
    const el = document.getElementById(id);
    const preview = document.getElementById(id + '_preview');
    if (!el || !preview) return;
    const v = el.value;
    if (!v) { preview.textContent = ''; preview.className = 'date-preview'; return; }
    const days = U.daysTo(v);
    const txt = U.frDateLong(v);
    const suffix = days === 0 ? " (aujourd'hui)" : days === 1 ? ' (demain)' : days > 0 ? ` (dans ${days} j)` : ` (il y a ${Math.abs(days)} j)`;
    preview.textContent = txt + suffix;
    preview.className = 'date-preview' + (days < 0 ? ' date-past' : days <= 30 ? ' date-soon' : '');
  },

  dluoTag(iso) {
    if (!iso) return `<span class="tag">DLUO —</span>`;
    const d = U.daysTo(iso);
    const cls = d < 0 ? 'dluo-bad' : d <= 30 ? 'dluo-warn' : 'dluo-ok';
    const txt = d < 0 ? `périmé (${U.frDate(iso)})` : `DLUO ${U.frDate(iso)} · ${d} j`;
    return `<span class="tag ${cls}">${txt}</span>`;
  },

  /* journalId (optionnel) : si l'entrée du journal correspondante a un `undo`, affiche un
     bouton "↺ Annuler" directement dans le toast — demande explicite d'Antho (repris de son
     ancienne appli : un "Annuler" apparaît systématiquement en bas à droite juste après
     chaque action, pas seulement dans Paramètres → Journal). Reste affiché plus longtemps
     dans ce cas pour laisser le temps de cliquer. */
  toast(msg, err = false, journalId = null) {
    const t = document.getElementById('toast');
    const j = journalId ? Store.state.journal.find(x => x.id === journalId) : null;
    if (j && j.undo) {
      t.innerHTML = `<span>${U.esc(msg)}</span><button class="btn-ghost btn-sm toast-undo" onclick="U.undoToast('${journalId}')">↺ Annuler</button>`;
    } else {
      t.innerHTML = U.esc(msg);
    }
    t.classList.toggle('err', !!err); t.classList.add('show');
    clearTimeout(U._tt); U._tt = setTimeout(() => t.classList.remove('show'), j && j.undo ? 6000 : 2600);
  },
  undoToast(journalId) {
    document.getElementById('toast').classList.remove('show');
    clearTimeout(U._tt);
    Params.undo(journalId);
  },

  /* Modale générique : U.modal({title, body(html), onOk, onCancel, okLabel, wide}).
     onCancel (optionnel) : appelé sans argument si l'utilisateur ferme sans valider
     (bouton "Fermer" ou clic hors de la modale) — utile quand un contrôle du formulaire
     appelant (ex: un <select>) a déjà changé de valeur avant l'ouverture de la modale et
     doit être remis dans son état d'origine si l'utilisateur annule. */
  modal({ title, body, onOk, onCancel, okLabel = 'Valider', danger = false, hideOk = false, wide = false }) {
    U.closeModal();
    const bg = document.createElement('div');
    bg.className = 'modal-bg'; bg.id = 'modalBg';
    bg.innerHTML = `<div class="modal${wide ? ' wide' : ''}"><h2>${title}</h2><div id="modalBody">${body}</div>
      <div class="actions">
        <button class="btn-ghost" id="modalCancel">Fermer</button>
        ${hideOk ? '' : `<button class="${danger ? 'btn-danger' : 'btn-cta'}" id="modalOk">${okLabel}</button>`}
      </div></div>`;
    document.body.appendChild(bg);
    // Un clic à côté NE FERME PLUS la fenêtre (Antho perdait ses saisies) : seul « Fermer » ferme. Petit rebond visuel.
    bg.addEventListener('mousedown', (e) => { if (e.target === bg) { const m = bg.querySelector('.modal'); m.classList.remove('nudge'); void m.offsetWidth; m.classList.add('nudge'); } });
    document.getElementById('modalCancel').onclick = () => { U.closeModal(); if (onCancel) onCancel(); };
    if (!hideOk) document.getElementById('modalOk').onclick = () => { if (onOk && onOk() === false) return; };
    return bg;
  },
  /* Confirmation aux couleurs de l'appli (remplace le confirm() natif du navigateur), posée AU-DESSUS
     d'une éventuelle fenêtre U.modal déjà ouverte (sans la fermer). Renvoie une promesse → true / false. */
  ask({ title = 'Confirmer', html = '', okLabel = 'Valider', cancelLabel = 'Annuler', danger = false } = {}) {
    return new Promise(resolve => {
      document.getElementById('askBg')?.remove();
      const bg = document.createElement('div');
      bg.className = 'modal-bg ask-bg'; bg.id = 'askBg';
      bg.innerHTML = `<div class="modal ask-modal"><h2>${title}</h2><div>${html}</div>
        <div class="actions">${cancelLabel ? `<button class="btn-ghost" id="askNo">${cancelLabel}</button>` : ''}<button class="${danger ? 'btn-danger' : 'btn-cta'}" id="askYes">${okLabel}</button></div></div>`;
      document.body.appendChild(bg);
      const done = v => { bg.remove(); document.removeEventListener('keydown', key, true); resolve(v); };
      const key = e => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } else if (e.key === 'Enter' && !(e.target && e.target.tagName === 'TEXTAREA') && !(typeof Clients !== 'undefined' && Clients._cb && Clients._cb.i >= 0)) { e.preventDefault(); e.stopPropagation(); done(true); } };
      document.addEventListener('keydown', key, true);
      bg.addEventListener('click', e => { if (e.target === bg) done(false); });
      if (bg.querySelector('#askNo')) bg.querySelector('#askNo').onclick = () => done(false);
      bg.querySelector('#askYes').onclick = () => done(true);
      bg.querySelector('#askYes').focus();
    });
  },
  /* Remplace window.confirm() partout : même question, fenêtre de l'appli. Suppression / effacement → bouton rouge. */
  confirm(msg, o = {}) {
    const txt = String(msg || '');
    const m = txt.match(/^\s*(Supprimer|Effacer|Vider)/i);
    const verb = m ? m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase() : '';
    return U.ask({
      title: o.title || (verb ? '🗑️ ' + verb + ' ?' : '⚠️ Confirmer'),
      html: `<p style="margin:0;line-height:1.5;">${U.esc(txt).replace(/\n/g, '<br>')}</p>`,
      okLabel: o.okLabel || (verb || 'Confirmer'), cancelLabel: o.cancelLabel || 'Annuler', danger: o.danger ?? !!verb
    });
  },
  /* Message simple (remplace window.alert). */
  alert(msg, title = 'ℹ️ Information') {
    return U.ask({ title, html: `<p style="margin:0;line-height:1.5;">${U.esc(String(msg)).replace(/\n/g, '<br>')}</p>`, okLabel: 'OK', cancelLabel: '' });
  },
  /* Alerte de doublons (lien / réf. fournisseur, liaison fiche prix) : jamais bloquante.
     Renvoie true s'il n'y a rien à signaler (ou si on revient après « Enregistrer quand même ») ;
     sinon ouvre la confirmation et renvoie false — si l'utilisateur confirme, retry() relance l'enregistrement. */
  dupGate(msgs, retry) {
    if (!msgs || !msgs.length || U._dupPass) return true;
    U.ask({
      title: '⚠️ Doublon détecté',
      html: `<ul class="ask-list">${msgs.map(m => `<li>${U.esc(String(m).replace(/^⚠️\s*/, ''))}</li>`).join('')}</ul><p class="muted" style="margin:8px 0 0;">Ce n'est qu'une alerte : tu peux enregistrer quand même si c'est voulu.</p>`,
      okLabel: 'Enregistrer quand même', cancelLabel: 'Revenir'
    }).then(ok => { if (!ok) return; U._dupPass = true; try { retry(); } finally { U._dupPass = false; } });
    return false;
  },
  closeModal() { document.getElementById('modalBg')?.remove(); if (typeof Store !== 'undefined' && Store._afterModal) Store._afterModal(); },

  download(filename, text, mime = 'application/json') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = filename; a.click(); URL.revokeObjectURL(a.href);
  },

  /* TRI UNIQUE de toute l'appli (règle d'Antho 2026-10-06) : ALPHABÉTIQUE (accents/casse ignorés), puis par TAILLE pour deux libellés qui ne diffèrent que par leur taille :
     100G < 250G < 500G < 1KG, 10mm < 16mm < 20mm, XS < S < M < L < XL (et plus « 1KG avant 250G » ni « 10mm avant 5mm »). Ne JAMAIS retrier un menu à la main : utiliser U.sortFr. */
  sortFr: (a, b) => U._cmpSmart(a, b),
  /* Préparation d'une commande (Antho 2026-12-31) : lignes rangées par type de viande, pour vider un bac en une seule fois.
     of(ligne) → { meat, name } : viandes par ordre alphabétique, puis les groupes hors viande (LAST) ; dans un groupe, par produit puis format.
     Renvoie [{ meat, rows }] ; la liste d'origine n'est pas modifiée. */
  MEAT_LAST: ['Autre', 'Accessoires', 'Consommables', 'Paniers personnalisés', 'Non reconnus'],
  byMeat(rows, of) {
    const rank = m => U.MEAT_LAST.indexOf(m) + 1, by = new Map();
    rows.map(r => ({ r, k: of(r) })).sort((a, b) => rank(a.k.meat) - rank(b.k.meat) || U.sortFr(a.k.meat, b.k.meat) || U.sortFr(a.k.name, b.k.name))
      .forEach(x => { if (!by.has(x.k.meat)) by.set(x.k.meat, []); by.get(x.k.meat).push(x.r); });
    return [...by].map(([meat, list]) => ({ meat, rows: list }));
  },
  /* ───────── Recherche par MOTS (2026-10-03) — règle UNIQUE de toute l'appli ─────────
     U.has(texte, saisie) : vrai si CHAQUE mot saisi se retrouve dans le texte, dans n'importe quel ordre.
     • accents / majuscules ignorés (« œ » = oe) ; « 100 g » = « 100g » ; « lot 2 » = « lot2 » ; tirets et apostrophes = séparateurs (SKU compris) ;
     • petits mots ignorés dans la saisie (de, du, des, d', la, le, les, l', et, à, au, aux, en, un, une) : « cou canard » trouve « Cou de canard » ;
     • pluriel ignoré : s / x final retiré des mots de plus de 3 lettres (« peau » ↔ « peaux », « patte » ↔ « pattes ») ;
     • un mot saisi peut n'être que le DÉBUT d'un mot du texte (« can » → canard) ; à partir de 4 lettres il peut aussi être au milieu d'un mot ;
     • AUCUNE tolérance aux fautes de frappe (choix d'Antho).
     U.rank(liste, saisie, texteDe) : filtre avec U.has puis met en premier ce qui COMMENCE par le premier mot saisi.
     Ne concerne que ce qui s'affiche quand on cherche : les liaisons stock ↔ catalogue restent des choix manuels. */
  STOPWORDS: new Set(['de', 'du', 'des', 'd', 'la', 'le', 'les', 'l', 'et', 'a', 'au', 'aux', 'en', 'un', 'une']),
  _stem(w) { return w.length > 3 && /[sx]$/.test(w) ? w.slice(0, -1) : w; },
  _toks(s) {
    const t = U.normSearch(s).replace(/(\d)\s+(g|kg|ml|cl|l|cm|mm|m|pc|pcs)\b/g, '$1$2').replace(/\blot\s+(\d)/g, 'lot$1');
    return t.split(/[^a-z0-9]+/).filter(Boolean).map(w => U._stem(w));
  },
  _qc: { s: null, t: null, raw: '' },
  _query(q) {
    if (U._qc.s === q) return U._qc;
    const all = U._toks(q), words = all.filter(w => !U.STOPWORDS.has(w));
    U._qc = { s: q, t: words.length ? words : all, raw: U.normSearch(q).trim() };
    return U._qc;
  },
  has(text, q) {
    if (q == null) return true;
    const Q = U._query(String(q)); if (!Q.t.length) return true;
    const T = U._toks(String(text == null ? '' : text));
    return Q.t.every(w => T.some(x => x.startsWith(w) || (w.length >= 4 && x.includes(w))));
  },
  rank(list, q, textOf) {
    const f = textOf || (x => String(x));
    const Q = U._query(String(q == null ? '' : q)); if (!Q.t.length) return list.slice();
    const first = Q.t[0];
    return list.map((x, i) => ({ x, i })).filter(o => U.has(f(o.x), q))
      .map(o => { const T = U._toks(f(o.x)); return { ...o, s: T.length && T[0].startsWith(first) ? 0 : T.some(w => w.startsWith(first)) ? 1 : 2 }; })   // 0 = le texte COMMENCE par le mot saisi, 1 = un mot commence par, 2 = au milieu
      .sort((a, b) => a.s - b.s || a.i - b.i).map(o => o.x);
  },
  normSearch: s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').toLowerCase(),
  val: (id) => document.getElementById(id)?.value ?? '',
  numVal: (id) => U.num(U.val(id)),

  /* Saisie de longueur en double case « [m] m [cm] cm » (même visuel .cost-split que l'encre UV).
     La valeur est toujours manipulée en CENTIMÈTRES (lenCm). opts.change = code JS exécuté quand on QUITTE
     le bloc (pas entre m et cm, pour ne pas perdre le focus sur un re-rendu) et seulement si la valeur a changé ;
     opts.input = code JS exécuté à chaque frappe (aperçu live, sans re-rendu). */
  lenSplit(id, cm, opts = {}) {
    const v = Math.max(0, U.num(cm));
    const m = Math.floor(v / 100), rest = Math.round((v - m * 100) * 10) / 10;
    const inp = opts.input ? `oninput="${opts.input}"` : '';
    const out = opts.change ? `data-v="${v}" onfocusout="if(!this.contains(event.relatedTarget)&&U.lenCm('${id}')!=this.dataset.v){this.dataset.v=U.lenCm('${id}');${opts.change}}"` : '';
    return `<span class="cost-split len-split" ${out}><input id="${id}_m" type="number" min="0" step="any" inputmode="decimal" value="${m || ''}" placeholder="0" ${inp}><span class="cost-split-sep">m</span><input id="${id}_cm" type="number" min="0" step="any" inputmode="decimal" value="${rest || ''}" placeholder="0" ${inp}><span class="cost-split-sep" style="padding-right:8px;">cm</span></span>`;
  },
  /* Affichage d'une longueur en cm sous forme lisible : 526 → « 5 m 26 cm », 23 → « 23 cm », 600 → « 6 m ». */
  lenTxt(cm) {
    const v = Math.max(0, U.num(cm)), m = Math.floor(v / 100), rest = Math.round((v - m * 100) * 10) / 10;
    return m ? `${m} m${rest ? ' ' + U.qty(rest) + ' cm' : ''}` : `${U.qty(rest)} cm`;
  },
  lenCm: (id) => Math.round((U.numVal(id + '_m') * 100 + U.numVal(id + '_cm')) * 10) / 10,
  lenSet(id, cm) {
    const v = Math.max(0, U.num(cm)), m = Math.floor(v / 100), rest = Math.round((v - m * 100) * 10) / 10;
    const em = document.getElementById(id + '_m'), ec = document.getElementById(id + '_cm');
    if (em) em.value = m || ''; if (ec) ec.value = rest || '';
  },
  chk: (id) => !!document.getElementById(id)?.checked,

  meatFilter({ current, meats, count, setter, openState, openSetter }) {
    const sorted = meats.slice().sort(U.sortFr);
    const main = sorted.filter(m => m.toLowerCase() !== 'autre');
    const autre = sorted.filter(m => m.toLowerCase() === 'autre');
    const all = main.concat(autre);
    const curLabel = current === 'all' ? `Tous (${count})` : U.esc(current);
    return `<details class="multiselect meat-filter" ${openState ? 'open' : ''} ontoggle="${openSetter}=this.open">
      <summary>${curLabel}</summary>
      <div class="multiselect-panel">
        <div class="dluo-opt${current==='all'?' active':''}" onclick="${setter}('all')">Tous (${count})</div>
        ${all.map(m => `<div class="dluo-opt${current.toLowerCase()===m.toLowerCase()?' active':''}" onclick="${setter}('${U.esc(m)}')">${U.esc(m)}</div>`).join('')}
      </div>
    </details>`;
  },

  /* Bascule « un seul choix actif » en bloc fusionné (même style que Entreprise / Micro de Revente pro).
     items = [{ l: libellé HTML, on: actif ?, js: code du onclick, href?: lien (vrai <a>, clic molette), tone?: 'ok' (vert) | 'danger' (rouge) pour un bouton d'action coloré }]
     opts.wrap : libellés sur 2 lignes si la colonne est étroite (au lieu de glisser) ; opts.sm : version compacte (paires d'actions comme Tout déplier / Tout replier, sans `on`) ; opts.full : occupe toute la largeur (boutons de même taille) ; opts.scroll : se fait glisser au doigt si trop étroit (écran de téléphone) ; opts.cols : N colonnes de même largeur en grille (4 choix dans une colonne étroite → cols: 2 = 2 × 2, rien n'est coupé). */
  seg(items, { full, scroll, sm, wrap, label, cols } = {}) {
    return `<div class="seg${full ? ' full' : ''}${scroll ? ' scroll' : ''}${sm ? ' sm' : ''}${wrap ? ' wrap' : ''}${cols ? ' grid' : ''}"${cols ? ` style="--seg-cols:${Math.max(1, Math.round(cols))}"` : ''} role="group"${label ? ` aria-label="${U.esc(label)}"` : ''}>${items.map(it => it.href
      ? `<a href="${it.href}" class="${it.on ? 'on' : ''}" onclick="${it.js}">${it.l}</a>`
      : `<button type="button" class="${it.on ? 'on' : ''}${it.tone ? ' ' + it.tone : ''}"${it.on === undefined ? '' : ` aria-pressed="${it.on}"`} onclick="${it.js}">${it.l}</button>`).join('')}</div>`;
  },

  /* LISTE REPLIÉE (Antho 2026-10-10) : un long tableau / une longue liste ne montre que ses premières lignes (hauteur `h` px, fondu en bas) + un bouton « Afficher toute la liste ».
     `n` = nombre de lignes (≤ `limit`, défaut 8 : pas de repli). L'état ouvert/fermé est mémorisé par `id` (survit aux re-rendus : cocher une ligne ne referme pas la liste).
     À l'impression la liste est toujours dépliée en entier. */
  _foldOpen: {},
  fold(id, n, html, o = {}) {
    if (n <= (o.limit || 8)) return html;
    const key = 'fb_' + String(id).replace(/\W/g, '_'), open = !!this._foldOpen[key], unit = o.unit || 'lignes';
    return `<div id="${key}" class="fold-box${open ? ' open' : ''}" style="--fold-h:${o.h || 340}px"><div>${html}</div></div><button type="button" id="${key}_b" class="btn-ghost btn-sm fold-more" data-n="${n}" data-unit="${unit}" onclick="U.foldToggle('${key}')">${open ? '▴ Réduire la liste' : `▾ Afficher toute la liste (${n} ${unit})`}</button>`;
  },
  foldToggle(key) {
    const box = document.getElementById(key), btn = document.getElementById(key + '_b'); if (!box || !btn) return;
    const open = box.classList.toggle('open'); this._foldOpen[key] = open;
    btn.textContent = open ? '▴ Réduire la liste' : `▾ Afficher toute la liste (${btn.dataset.n} ${btn.dataset.unit})`;
    if (!open) box.scrollIntoView({ block: 'nearest' });
  },

  /* Couleurs des graphiques en anneau (Antho 2026-10-10 : camemberts ternes) : vives, lisibles sur fond sombre comme sur fond clair. TOUS les camemberts de l'appli sont des anneaux (cutout 58 %), légendes en pastilles rondes. */
  /* Total au centre d'un anneau (somme des parts visibles : masquer une part dans la légende met le total à jour). Police réduite si le texte dépasse le trou. */
  /* Parts minuscules (ex. 0,3 % du CA) : leur arc serait invisible et l'anneau semblerait troué → on les dessine avec une taille minimale (1,5 % du total) ; les VRAIS chiffres restent dans `dataset.real` (infobulle, total au centre). */
  donutShown(values, minShare = 0.015) { const tot = values.reduce((a, v) => a + U.num(v), 0), floor = tot * minShare; return values.map(v => U.num(v) > 0 && U.num(v) < floor ? floor : v); },
  donutCenter(color, fmt, label, parts) {   // parts = true : affiche le NOMBRE de parts visibles (ex. 4 fournisseurs) au lieu de leur somme
    return {
      id: 'donutCenter',
      afterDatasetsDraw(chart) {   // pas `afterDraw` : le total serait peint PAR-DESSUS l'infobulle (Antho 2026-10-30, « les indications se superposent »)
        const meta = chart.getDatasetMeta(0), arc = meta && meta.data && meta.data[0]; if (!arc) return;
        const ds = chart.data.datasets[0], data = ds.real || ds.data, tot = data.reduce((a, v, i) => a + (chart.getDataVisibility(i) ? (parts ? 1 : U.num(v)) : 0), 0);
        const txt = fmt ? fmt(tot) : String(Math.round(tot * 100) / 100).replace('.', ','), ctx = chart.ctx, inner = arc.innerRadius * 2 * 0.86;
        let size = 22; ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = color;
        do { ctx.font = `700 ${size}px Quicksand, "Segoe UI", sans-serif`; size -= 1; } while (ctx.measureText(txt).width > inner && size > 9);
        ctx.fillText(txt, arc.x, arc.y - (label ? 7 : 0));
        if (label) { ctx.globalAlpha = .65; ctx.font = '600 11px Quicksand, "Segoe UI", sans-serif'; ctx.fillText(label, arc.x, arc.y + 12); }
        ctx.restore();
      }
    };
  },
  /* Palette des graphiques, accordée à la marque (Antho 2026-12-09 : l'arc-en-ciel « faisait tache » à côté du verre) :
     caramel, lagon, sable, argile, acier, sauge, mauve, abricot… lisibles en sombre comme en clair. Ne pas créer de palette locale. */
  CHART_COLORS: ['#d9976b', '#4fb3a4', '#e6c27a', '#d97b72', '#6fa3c8', '#9cc58a', '#b39ad6', '#f0a77e', '#7fd0c4', '#c9a27e', '#8fb7e0', '#e39aa8'],
  CHART_OTHER: '#7d8f99',   // part « Autres » d'un anneau
  /* Anneau lisible : les N plus grosses parts + une part « Autres » qui regroupe le reste (liste dans l'infobulle).
     labels triés du plus grand au plus petit. Renvoie { labels, data, others } (others = libellés regroupés). */
  donutTop(labels, data, max = 7) {
    if (labels.length <= max + 1) return { labels: labels.slice(), data: data.slice(), others: [] };
    const others = labels.slice(max), rest = data.slice(max).reduce((a, v) => a + U.num(v), 0);
    return { labels: labels.slice(0, max).concat('Autres (' + others.length + ')'), data: data.slice(0, max).concat(rest), others };
  },
  donutColors(n, hasOthers) { return Array.from({ length: n }, (_, i) => hasOthers && i === n - 1 ? U.CHART_OTHER : U.CHART_COLORS[i % U.CHART_COLORS.length]); },

  customSelect({ value, options, onPick, cls }) {
    const cur = options.find(o => !o.g && String(o.v) === String(value)) || options.find(o => !o.g);
    const label = cur ? (cur.s || cur.l) : '—';   // s = libellé court affiché dans le champ fermé (sans le compteur)
    return `<details class="multiselect custom-select${cls ? ' ' + cls : ''}">
      <summary>${U.esc(label)}</summary>
      <div class="multiselect-panel">
        ${options.map(o => { if (o.g) return `<div class="opt-group">${U.esc(o.g)}</div>`; const [a, b, c] = U.optParts(o.l); return `<div class="dluo-opt pp-row${String(o.v)===String(value)?' active':''}" onclick="this.closest('details').open=false;(${onPick})('${U.esc(String(o.v)).replace(/&#39;/g, "\\'")}')"><span class="pp-a">${U.esc(a)}</span><span class="pp-b">${U.esc(b)}</span><span class="pp-c">${U.esc(c)}</span></div>`; }).join('')}
      </div>
    </details>`;
  },

  /* Dropdown à cases à cocher : "Tout cocher/décocher" + liste d'options.
     toggle/setAll sont des noms de fonctions globales : toggle(value), setAll(bool).
     onOpen est un nom de fonction globale appelée avec le nouvel état ouvert/fermé : onOpen(bool),
     à utiliser par l'appelant pour mémoriser l'état et le repasser dans `open` au ré-rendu suivant. */
  _msGroupToggle(gi, isOpen, el) {
    (this._msOpenGroups || (this._msOpenGroups = new Set()));
    if (isOpen) { this._msOpenGroups.add(gi); el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
    else { this._msOpenGroups.delete(gi); }
  },

  multiSelect({ options, groups, selected, toggle, setAll, open, onOpen, placeholder = 'Toutes', labels }) {
    const allItems = groups ? groups.flatMap(g => g.items) : options;
    const lb = (o) => (labels && labels[o]) || o;
    const label = !allItems.length ? placeholder
      : selected.length === 0 ? placeholder
      : selected.length === allItems.length ? 'Toutes' : selected.length + ' sélectionnée(s)';
    const chk = o => `<label class="ms-opt"><input type="checkbox" ${selected.includes(o) ? 'checked' : ''} onchange="${toggle}('${U.esc(o).replace(/&#39;/g, "\\'")}')"> ${U.esc(lb(o))}</label>`;
    let body;
    if (groups && groups.length) {
      body = groups.map((g, gi) => {
        const selCount = g.items.filter(o => selected.includes(o)).length;
        const badge = selCount ? ` <span style="font-size:.75rem;color:var(--caramel);">(${selCount})</span>` : '';
        const gOpen = (U._msOpenGroups || (U._msOpenGroups = new Set())).has(gi);
        return `<details class="ms-group" ${gOpen ? 'open' : ''} ontoggle="U._msGroupToggle(${gi}, this.open, this)"><summary style="cursor:pointer;font-weight:600;font-size:.82rem;padding:4px 0;">${U.esc(g.label)}${badge} <span style="font-size:.7rem;color:var(--gris);">(${g.items.length})</span></summary><div style="padding-left:6px;">${g.items.map(chk).join('')}</div></details>`;
      }).join('');
    } else {
      body = allItems.length ? allItems.map(chk).join('') : '<span class="muted">Aucune variante.</span>';
    }
    return `<details class="multiselect" ${open ? 'open' : ''} ontoggle="${onOpen}(this.open)">
      <summary>${U.esc(label)}</summary>
      <div class="multiselect-panel">
        ${U.seg([{ l: 'Tout cocher', js: `${setAll}(true)` }, { l: 'Tout décocher', js: `${setAll}(false)` }], { sm: true })}
        <hr class="sep">
        ${body}
      </div>
    </details>`;
  },

  /* À appeler APRÈS un re-rendu déclenché par un oninput, en lui passant l'id de l'input.
     App.mount() fait un innerHTML = à chaque rendu : l'input qui vient de déclencher l'événement
     est détaché puis recréé, donc `event.target.focus()` ne fait plus rien (un nœud détaché
     n'est pas focusable) — seule la 1re lettre tapée était prise en compte avant ce correctif.
     Il faut retrouver le nouvel élément (même id) dans le DOM fraîchement recréé et le refocaliser. */
  /* Petite icône ⓘ + bulle d'explication (2026-09-27) : survol = affiche, souris qui part = efface ;
     sur tactile, toucher = ouvre / toucher ailleurs = ferme. Une seule bulle globale (#tipBubble),
     positionnée en fixed et gardée dans l'écran (jamais coupée par un bloc qui défile). */
  /* Images exportées (fiche de contrôle, tarif pro, devis panier) : mode JOUR (fond blanc, économise l'encre) ou NUIT (couleurs de l'appli sombre).
     Choix mémorisé par type d'image (Antho 2026-10-10) : 'sheet' = jour par défaut, 'quote' (tarif pro + devis panier) = nuit par défaut. */
  IMG_THEMES: {
    day: { bg: '#ffffff', fg: '#1c2b33', car: '#a67153', th: '#efe6dc', muted: '#5c6a78', dim: '#9aa5ae', headFg: '#6b4a36', grpBg: '#f1e7dc', grpFg: '#a67153', alt: '#faf7f3', sep: '#cdbfae', foot: '#7a8794' },
    night: { bg: '#1c3844', fg: '#eee3d3', car: '#a67153', th: 'rgba(0,0,0,0.18)', muted: '#93a7b2', dim: '#6f8592', headFg: '#d99a78', grpBg: 'rgba(166,113,83,0.22)', grpFg: '#d99a78', alt: 'rgba(255,255,255,0.04)', sep: '#3a5c6a', foot: '#6f8592' }
  },
  /* Impression sur fond blanc, texte noir, même en thème sombre (Péremptions, Faible stock : Antho imprime ces feuilles) */
  printLight() {
    document.body.classList.add('print-light');
    const done = () => { document.body.classList.remove('print-light'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
    setTimeout(done, 1500);
  },
  imgTheme(key) {
    let v = null; try { v = localStorage.getItem('touffu_imgTheme_' + key); } catch (e) {}
    return v === 'day' || v === 'night' ? v : (key === 'sheet' ? 'day' : 'night');
  },
  imgPalette(key) { return this.IMG_THEMES[this.imgTheme(key)]; },
  imgThemeLabel(key) { return this.imgTheme(key) === 'night' ? '🌙 Images : nuit' : '☀️ Images : jour'; },
  toggleImgTheme(key, btn, quiet) {
    try { localStorage.setItem('touffu_imgTheme_' + key, this.imgTheme(key) === 'night' ? 'day' : 'night'); } catch (e) {}
    if (btn) btn.textContent = this.imgThemeLabel(key);
    if (!quiet) this.toast(this.imgTheme(key) === 'night' ? 'Les prochaines images seront en mode nuit.' : 'Les prochaines images seront en mode jour (fond blanc).');
  },
  /* Copie une image (blob PNG + son data-URL) dans le presse-papiers.
     1) API moderne (HTTPS / localhost) ; 2) sinon l'astuce « image sélectionnée dans une zone éditable + copy »,
     qui marche aussi sur une adresse http:// (ex. http://192.168…). Renvoie true/false. */
  async copyImage(blob, dataUrl) {
    if (navigator.clipboard && window.ClipboardItem) {
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); return true; } catch (e) {}
    }
    if (!window.isSecureContext) return false; // http:// : Chrome refuse la copie d'image (l'astuce ci-dessous « réussit » sans rien copier)
    try {
      const box = document.createElement('div');
      box.contentEditable = 'true';
      box.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0;z-index:-1;';
      const img = document.createElement('img'); img.src = dataUrl;
      box.appendChild(img); document.body.appendChild(box);
      if (!img.complete) await new Promise(r => { img.onload = r; img.onerror = r; });
      box.focus();
      const range = document.createRange(); range.selectNode(img);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
      let ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
      sel.removeAllRanges(); box.remove();
      return ok;
    } catch (e) { return false; }
  },
  info(html) {
    return `<span class="info-tip" tabindex="0" onmousedown="event.stopPropagation()" ontouchstart="event.stopPropagation()" onmouseenter="U.tipShow(this)" onmouseleave="U.tipHide()" onfocus="U.tipShow(this)" onblur="U.tipHide()" onclick="event.preventDefault();event.stopPropagation();U.tipToggle(this)">i<span class="info-src">${html}</span></span>`;
  },
  _tipEl() {
    let b = document.getElementById('tipBubble');
    if (!b) { b = document.createElement('div'); b.id = 'tipBubble'; b.className = 'info-bubble'; document.body.appendChild(b); }
    return b;
  },
  tipShow(el) {
    const b = this._tipEl(), src = el.querySelector('.info-src');
    b.innerHTML = src ? src.innerHTML : ''; b._owner = el; b.classList.add('show');
    const r = el.getBoundingClientRect(), bw = b.offsetWidth, bh = b.offsetHeight, m = 8;
    let left = r.left + r.width / 2 - bw / 2;
    left = Math.max(m, Math.min(left, window.innerWidth - bw - m));
    let top = r.bottom + 8;
    if (top + bh > window.innerHeight - m && r.top - bh - 8 > m) top = r.top - bh - 8;
    b.style.left = left + 'px'; b.style.top = top + 'px';
  },
  tipHide() { const b = document.getElementById('tipBubble'); if (b) { b.classList.remove('show'); b._owner = null; } },
  tipToggle(el) { const b = document.getElementById('tipBubble'); if (b && b._owner === el && b.classList.contains('show')) this.tipHide(); else this.tipShow(el); },
  refocus(id) {
    const el = document.getElementById(id);
    if (el) { el.focus(); el.setSelectionRange(999, 999); }
  },

  /* Champ autocomplete : liste déroulante filtrée sous un input texte.
     options = liste de chaînes déjà filtrées par l'appelant selon `value`.
     onInput/onPick sont des noms de fonctions globales : onInput(value), onPick(value).
     onClose (optionnel) : nom d'une fonction globale sans argument (ex: "Ventes.closeCatMenu"),
     appelée par le listener de clic extérieur défini plus haut pour refermer la liste. */
  autocomplete({ id, value, placeholder, options, open, onInput, onPick, onClose }) {
    /* onfocus rouvre la liste au 1er clic (comme avant), mais U.refocus() appelle .focus() sur le nouveau
       nœud recréé par le render — ce qui redéclenche un vrai événement `focus`, qui rappellerait onInput
       en boucle et referait perdre le focus juste après. `U._acFoc` marque « ce focus est un écho de notre
       propre refocus, ignore-le » (posé juste avant U.refocus, aussi bien depuis oninput que depuis onfocus). */
    return `<div class="autocomplete" ${onClose ? `data-onclose="${U.esc(onClose)}"` : ''}>
      <input id="${id}" type="text" autocomplete="off" placeholder="${U.esc(placeholder || '')}" value="${U.esc(value || '')}"
        oninput="${onInput}(this.value);U._acFoc='${id}';U.refocus('${id}')"
        onfocus="if(U._acFoc==='${id}'){U._acFoc='';}else{${onInput}(this.value);U._acFoc='${id}';U.refocus('${id}');}">
      ${open && options && options.length ? `<div class="ac-list">${options.map(o => `<div class="ac-item" onmousedown="event.preventDefault();${onPick}('${U.esc(o).replace(/&#39;/g, "\\'")}')">${U.esc(o)}</div>`).join('')}</div>` : ''}
    </div>`;
  }
};

document.addEventListener('click', (e) => { if (!e.target.closest || !e.target.closest('.info-tip')) U.tipHide(); });
window.addEventListener('scroll', () => U.tipHide(), true);

/* Aide repliée (2026-09-27) : tout élément marqué class="help" (paragraphe explicatif) est retiré de la page
   et son texte passe dans un ⓘ posé sur le titre le plus proche : data-help-anchor (sélecteur) > libellé parent
   > libellé du champ (.fg) > titre juste avant > dernier titre du bloc (.card, details, fenêtre…). Plusieurs
   aides pour le même titre sont regroupées dans une seule bulle. Marche aussi pour les rendus partiels / fenêtres. */
U._helpAnchor = (el) => {
  const sel = el.getAttribute('data-help-anchor');
  if (sel) {
    // « ~ sélecteur » = cherché dans le bloc de l'aide (fiche repliable, carte, fenêtre), pas dans toute la page
    const a = sel[0] === '~' ? (el.closest('details, .card, .modal') || document).querySelector(sel.slice(1).trim()) : document.querySelector(sel);
    if (a) return a;
  }
  if (el.parentElement && el.parentElement.tagName === 'LABEL') return el.parentElement;
  const fg = el.closest('.fg'); if (fg) { const lb = fg.querySelector(':scope > label'); if (lb && lb !== el) return lb; }
  const prev = el.previousElementSibling;
  if (prev && /^H[1-4]$/.test(prev.tagName)) return prev;
  let box = el.parentElement;
  while (box && box !== document.body) {
    const heads = [...box.querySelectorAll('h1,h2,h3,h4')].filter(h => !el.contains(h) && (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
    if (heads.length) return heads[heads.length - 1];
    if (box.tagName === 'DETAILS') { const sm = box.querySelector(':scope > summary'); if (sm) return sm.querySelector(':scope > span, :scope > b') || sm; }
    box = box.parentElement;
  }
  return null;
};
U.applyHelp = (root) => {
  const list = [...(root || document).querySelectorAll('.help')];
  if (root && root.classList && root.classList.contains('help')) list.unshift(root);
  list.forEach(el => {
    if (!el.isConnected || el._helpDone) return;
    el._helpDone = true;
    const html = el.innerHTML.trim().replace(/^—\s*/, '');
    const a = U._helpAnchor(el);
    if (!a) { el.outerHTML = U.info(html); return; }
    const ex = a.querySelector(':scope > .info-tip[data-auto]');
    if (ex) ex.querySelector('.info-src').insertAdjacentHTML('beforeend', '<br><br>' + html);
    else { a.insertAdjacentHTML('beforeend', ' ' + U.info(html).replace('<span class="info-tip"', '<span class="info-tip" data-auto')); }
    el.remove();
  });
};
new MutationObserver(muts => {
  for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1 && (n.classList.contains('help') || n.querySelector('.help'))) U.applyHelp(n);
}).observe(document.documentElement, { childList: true, subtree: true });

/* ───── Menus déroulants de l'appli (2026-09-29, demande d'Antho : les menus natifs du navigateur
   collaient nom / dimensions / coût dans la même police, illisibles). Tout <select> de l'appli est
   automatiquement doublé d'un menu maison, même présentation que le choix du sachet du bloc 5 :
   colonnes nom · détail · valeur, titres de groupe (optgroup), choix surligné caramel, recherche si
   la liste est longue. Le <select> d'origine reste dans la page (caché) : valeur, onchange, U.val…
   fonctionnent sans rien changer. Colonnes : data-a / data-b / data-c sur l'<option> si fournis,
   sinon découpage du texte sur « — » (1er morceau = nom, dernier = valeur à droite) et parenthèse
   finale contenant un chiffre (ex. « sachets XS (10*3*15) ») = détail. <select data-native> = exclu. */
/* Découpe un libellé de menu en colonnes [nom, détail, valeur] : « — » sépare les morceaux (1er = nom,
   dernier = valeur à droite, milieu = détail) ; une parenthèse finale contenant un chiffre = détail
   (« Tous (141) », « sachets XS (10*3*15) »). Partagé par tous les menus de l'appli. */
U.optParts = (text) => {
  let ps = String(text ?? '').trim().split(' — ');
  // « Poids — tous », « Dim. — toutes » : un seul libellé, pas de colonnes
  if (ps.length === 2 && /^(tous|toutes|tout|aucun|aucune)$/i.test(ps[1].trim())) ps = [ps.join(' — ')];
  let a = ps[0], b = ps.length > 2 ? ps.slice(1, -1).join(' · ') : '', c = ps.length > 1 ? ps[ps.length - 1] : '';
  const m = !b && a.match(/^(.+?)\s*\(([^()]*\d[^()]*)\)$/);
  if (m) { a = m[1]; b = m[2]; }
  return [a, b, c];
};
/* Panneaux des menus maison (<details class="multiselect">) : s'ouvrent vers la gauche s'ils dépassent
   de l'écran (ils prennent la largeur de leur contenu). */
document.addEventListener('toggle', e => {
  const d = e.target;
  if (!d.matches || !d.matches('details.multiselect') || !d.open) return;
  const p = d.querySelector(':scope > .multiselect-panel'); if (!p) return;
  p.style.left = ''; p.style.right = '';
  const r = p.getBoundingClientRect();
  if (r.right > window.innerWidth - 8) { p.style.left = 'auto'; p.style.right = '0'; }
}, true);
U.nsel = {
  cur: null,
  parts(o) {
    const d = o.dataset || {};
    if (d.a || d.b || d.c) return [d.a || o.textContent.trim(), d.b || '', d.c || ''];
    return U.optParts(o.textContent);
  },
  labelHTML(sel) {
    const o = sel.options[sel.selectedIndex];
    if (!o) return '<span class="nsel-a muted">—</span>';
    const [a, b, c] = this.parts(o);
    const extra = [b, c].filter(Boolean).map(U.esc).join(' · ');
    return `<span class="nsel-a">${U.esc(a)}</span>${extra ? `<span class="nsel-x">${extra}</span>` : ''}`;
  },
  sync(sel) {
    const t = sel._nselTrig; if (!t) return;
    t.innerHTML = this.labelHTML(sel);
    t.disabled = sel.disabled;
    t.title = sel.title || '';
    const st = sel.getAttribute('style') || '';
    if (t._st !== st) { t._st = st; t.style.cssText = st; }
  },
  enhance(sel) {
    if (sel._nselTrig || sel.multiple || sel.hasAttribute('data-native')) return;
    const t = document.createElement('button');
    t.type = 'button'; t.className = 'nsel-trig';
    sel._nselTrig = t; t._sel = sel;
    sel.classList.add('nsel-native'); sel.tabIndex = -1;
    sel.after(t);
    this.sync(sel);
    t.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); this.cur && this.cur.sel === sel ? this.close() : this.open(sel); });
    t.addEventListener('keydown', e => { if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); this.open(sel); } });
  },
  open(sel) {
    this.close();
    const t = sel._nselTrig; if (!t || t.disabled) return;
    const items = [];
    [...sel.children].forEach(ch => {
      if (ch.tagName === 'OPTGROUP') { items.push({ head: ch.label }); [...ch.children].forEach(o => items.push({ o })); }
      else if (ch.tagName === 'OPTION') items.push({ o: ch });
    });
    const opts = items.filter(x => x.o && !x.o.hidden);
    const cols3 = opts.some(x => { const p = this.parts(x.o); return p[1] && p[2]; });
    const p = document.createElement('div');
    p.className = 'nsel-panel' + (cols3 ? ' c3' : '') + (sel.dataset.panelClass ? ' ' + sel.dataset.panelClass : '');   // data-panel-class : style propre à un menu (ex. codes partenaires)
    // data-add (sur le <select>) : petit « ＋ » à droite de la recherche ; au clic, l'évènement « nseladd » part du <select> (data-add-title = info-bulle)
    const addBtn = sel.hasAttribute('data-add') ? `<button type="button" class="nsel-add" title="${U.esc(sel.dataset.addTitle || 'Ajouter')}">＋</button>` : '';
    p.innerHTML = (opts.length > 10 || addBtn ? `<div class="nsel-qrow"><input class="nsel-q" placeholder="Rechercher…" autocomplete="off">${addBtn}</div>` : '') + `<div class="nsel-list">${items.map(x => {
      if (x.head) return `<div class="pp-head">${U.esc(x.head)}</div>`;
      if (x.o.hidden) return '';
      const [a, b, c] = this.parts(x.o);
      return `<div class="pp-row${x.o.selected ? ' active' : ''}${x.o.disabled ? ' off' : ''}" data-i="${x.o.index}"${x.o.dataset.s ? ` data-s="${U.esc(x.o.dataset.s)}"` : ''}><span class="pp-a">${U.esc(a) || '&nbsp;'}</span><span class="pp-b">${U.esc(b)}</span><span class="pp-c">${U.esc(c)}</span></div>`;
    }).join('')}</div>`;
    document.body.appendChild(p);
    const r = t.getBoundingClientRect();
    p.style.minWidth = Math.min(Math.max(r.width, 200), window.innerWidth - 16) + 'px';
    p.style.maxWidth = Math.min(620, window.innerWidth - 16) + 'px';
    const w = p.offsetWidth;
    p.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
    const below = window.innerHeight - r.bottom - 8, above = r.top - 8;
    const h = Math.min(p.offsetHeight, 380);
    if (below < h && above > below) { p.style.bottom = (window.innerHeight - r.top + 4) + 'px'; p.style.maxHeight = Math.min(380, above) + 'px'; }
    else { p.style.top = (r.bottom + 4) + 'px'; p.style.maxHeight = Math.min(380, Math.max(160, below)) + 'px'; }
    this.cur = { sel, p, t };
    t.classList.add('open');
    p.addEventListener('mousedown', e => e.stopPropagation());
    p.addEventListener('click', e => {
      if (e.target.closest('.nsel-add')) { this.close(); sel.dispatchEvent(new CustomEvent('nseladd', { bubbles: true })); return; }
      const row = e.target.closest('.pp-row'); if (!row || row.classList.contains('off')) return;
      this.pick(sel, +row.dataset.i);
    });
    const q = p.querySelector('.nsel-q');
    const rows = () => [...p.querySelectorAll('.pp-row:not(.off)')].filter(x => x.style.display !== 'none');
    const hl = (dir) => {
      const rs = rows(); if (!rs.length) return;
      let i = rs.findIndex(x => x.classList.contains('hl'));
      if (i < 0) i = rs.findIndex(x => x.classList.contains('active'));
      rs.forEach(x => x.classList.remove('hl'));
      i = Math.max(0, Math.min(rs.length - 1, i + dir));
      rs[i].classList.add('hl'); this._reveal(p, rs[i]);
    };
    p.tabIndex = -1;
    p.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); hl(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); hl(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); const h = p.querySelector('.pp-row.hl') || (q && rows()[0]); if (h) this.pick(sel, +h.dataset.i); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); t.focus(); }
    });
    if (q) {
      q.addEventListener('input', () => {
        const s = U.normSearch(q.value).trim();
        // data-s (sur l'<option>) = mots de recherche NON affichés (réf. fournisseur, SKU…) : trouvés par la recherche sans changer l'affichage du menu
        p.querySelectorAll('.pp-row').forEach(x => { x.style.display = !s || U.has(x.textContent + ' ' + (x.dataset.s || ''), s) ? '' : 'none'; x.classList.remove('hl'); });
        p.querySelectorAll('.pp-head').forEach(hd => {
          let n = hd.nextElementSibling, any = false;
          while (n && !n.classList.contains('pp-head')) { if (n.style.display !== 'none') any = true; n = n.nextElementSibling; }
          hd.style.display = any ? '' : 'none';
        });
      });
      if (matchMedia('(pointer: coarse)').matches) p.focus({ preventScroll: true }); else q.focus({ preventScroll: true });   // téléphone : on ne force pas le clavier (la page sautait) ; on touche la recherche si on veut taper
    } else p.focus({ preventScroll: true });
    const act = p.querySelector('.pp-row.active'); if (act) p.scrollTop = Math.max(0, act.offsetTop - p.clientHeight / 2 + act.offsetHeight / 2);   // choix actuel au milieu de la liste, sans scrollIntoView (qui peut faire défiler toute la page)
  },
  /* Fait apparaître une ligne DANS le panneau (jamais de défilement de la page) */
  _reveal(p, el) { const t = el.offsetTop, b = t + el.offsetHeight; if (t < p.scrollTop) p.scrollTop = t; else if (b > p.scrollTop + p.clientHeight) p.scrollTop = b - p.clientHeight; },
  pick(sel, i) {
    this.close();
    if (sel.selectedIndex !== i) {
      sel.selectedIndex = i;
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    this.sync(sel);
    if (sel._nselTrig && sel._nselTrig.isConnected) sel._nselTrig.focus({ preventScroll: true });
  },
  close() {
    if (!this.cur) return;
    this.cur.p.remove(); this.cur.t.classList.remove('open');
    this.cur = null;
  },
  scan(root) {
    if (root.tagName === 'SELECT') this.enhance(root);
    else if (root.querySelectorAll) root.querySelectorAll('select').forEach(s => this.enhance(s));
  }
};
(() => {
  // Valeur changée par le code (select.value = …) → libellé du menu mis à jour.
  ['value', 'selectedIndex'].forEach(k => {
    const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, k);
    Object.defineProperty(HTMLSelectElement.prototype, k, { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); if (this._nselTrig) U.nsel.sync(this); } });
  });
  // Clic EXTÉRIEUR seulement : un appui dans le menu lui-même ne doit pas le fermer (sinon le choix est perdu).
  document.addEventListener('mousedown', e => { if (U.nsel.cur && !e.target.closest('.nsel-trig') && !U.nsel.cur.p.contains(e.target)) U.nsel.close(); }, true);
  window.addEventListener('scroll', e => { if (U.nsel.cur && !U.nsel.cur.p.contains(e.target)) U.nsel.close(); }, true);
  window.addEventListener('resize', () => U.nsel.close());
  document.addEventListener('change', e => { if (e.target.tagName === 'SELECT' && e.target._nselTrig) U.nsel.sync(e.target); }, true);
  new MutationObserver(muts => {
    for (const m of muts) {
      if (m.type === 'attributes') { if (m.target._nselTrig) U.nsel.sync(m.target); continue; }
      const s = m.target.closest && m.target.closest('select');
      if (s) { U.nsel.sync(s); continue; }
      for (const n of m.addedNodes) if (n.nodeType === 1) U.nsel.scan(n);
      for (const n of m.removedNodes) if (n.nodeType === 1 && U.nsel.cur && (n === U.nsel.cur.t || n.contains(U.nsel.cur.t))) U.nsel.close();
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'style'] });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => U.nsel.scan(document));
  else U.nsel.scan(document);
})();

/* ════════ CALENDRIER DE L'APPLI (2026-09-29, demande d'Antho) ════════
   Remplace l'affichage de TOUS les <input type="date"> (calendrier du navigateur, blanc et bleu)
   par un champ texte « jj/mm/aaaa » + un calendrier aux couleurs de l'appli. Le champ date
   d'origine reste dans la page (caché) : son `value` (AAAA-MM-JJ), ses onchange/oninput et
   U.val continuent de marcher sans rien changer. Pour garder le natif : attribut data-native. */
U.dsel = {
  cur: null,
  MONTHS: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
  iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); },
  fmt(v) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; },
  parse(txt) {
    const s = String(txt || '').trim(); if (!s) return '';
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    let d, mo, y;
    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = /^(\d{1,2})[\/.\- ](\d{1,2})[\/.\- ](\d{2}|\d{4})$/.exec(s))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
    else if ((m = /^(\d{2})(\d{2})(\d{2}|\d{4})$/.exec(s))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
    else return null;
    if (y < 100) y += 2000;
    const dt = new Date(y, mo - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d ? this.iso(dt) : null;
  },
  sync(inp) {
    const t = inp._dselTrig; if (!t) return;
    if (document.activeElement !== t) t.value = this.fmt(inp.value);
    t.disabled = inp.disabled;
    const st = inp.getAttribute('style') || '';
    if (t._st !== st) { t._st = st; t.style.cssText = st; }
  },
  enhance(inp) {
    if (inp._dselTrig || inp.hasAttribute('data-native')) return;
    const t = document.createElement('input');
    t.type = 'text'; t.className = 'dsel-trig'; t.placeholder = 'jj/mm/aaaa'; t.autocomplete = 'off'; t.inputMode = 'numeric';
    t.title = inp.title || 'Clique pour choisir la date (ou tape-la : jj/mm/aaaa)';
    inp._dselTrig = t; t._inp = inp;
    inp.classList.add('dsel-native'); inp.tabIndex = -1;
    inp.after(t);
    this.sync(inp);
    t.addEventListener('mousedown', () => { if (document.activeElement === t && !(this.cur && this.cur.inp === inp)) setTimeout(() => this.open(inp), 0); });
    t.addEventListener('focus', () => { if (!this.cur || this.cur.inp !== inp) this.open(inp); });
    t.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.commitText(inp); this.close(); }
      else if (e.key === 'Escape') { this.close(); }
      else if (e.key === 'Tab') { this.commitText(inp); this.close(); }
    });
    t.addEventListener('blur', () => setTimeout(() => { if (!this.cur || this.cur.inp !== inp) this.commitText(inp); }, 150));
  },
  commitText(inp) {
    const t = inp._dselTrig; if (!t || !t.isConnected) return;   // champ remplacé par un nouveau rendu : rien à valider
    const v = this.parse(t.value);
    if (v === null) { t.value = this.fmt(inp.value); if (typeof U.toast === 'function') U.toast('Date non reconnue — format jj/mm/aaaa.', true); return; }
    this.set(inp, v, true);
  },
  set(inp, v, keepFocus) {
    // Le texte affiché d'abord : le rendu déclenché par « change » peut détacher ce champ, et son
    // « blur » ne doit alors pas revalider l'ancienne date.
    if (inp._dselTrig) inp._dselTrig.value = this.fmt(v);
    if (inp.value !== v) {
      inp.value = v;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const t = inp._dselTrig;
    if (t && t.isConnected) t.value = this.fmt(inp.value);
  },
  open(inp) {
    this.close();
    const t = inp._dselTrig; if (!t || t.disabled) return;
    const base = inp.value ? new Date(inp.value + 'T12:00:00') : new Date();
    const p = document.createElement('div');
    p.className = 'dsel-panel';
    document.body.appendChild(p);
    this.cur = { inp, t, p, y: base.getFullYear(), m: base.getMonth(), mode: 'days' };
    t.classList.add('open');
    p.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); });
    p.addEventListener('click', e => this._click(e));
    this.draw();
  },
  place() {
    const c = this.cur; if (!c) return;
    const r = c.t.getBoundingClientRect(), p = c.p;
    const w = p.offsetWidth, h = p.offsetHeight;
    p.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
    const below = window.innerHeight - r.bottom - 8;
    p.style.top = (below < h && r.top - 8 > below ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
  },
  draw() {
    const c = this.cur; if (!c) return;
    const today = this.iso(new Date()), sel = c.inp.value;
    let body;
    if (c.mode === 'months') {
      body = `<div class="dsel-head"><button type="button" class="dsel-nav" data-a="py">‹</button><button type="button" class="dsel-title" data-a="days">${c.y}</button><button type="button" class="dsel-nav" data-a="ny">›</button></div>
        <div class="dsel-months">${this.MONTHS.map((n, i) => `<button type="button" class="dsel-mo${i === c.m ? ' on' : ''}" data-a="mo" data-v="${i}">${n.slice(0, 4)}${n.length > 4 ? '.' : ''}</button>`).join('')}</div>`;
    } else {
      const first = new Date(c.y, c.m, 1);
      const start = new Date(c.y, c.m, 1 - ((first.getDay() + 6) % 7));
      const cells = [];
      for (let i = 0; i < 42; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        const v = this.iso(d);
        cells.push(`<button type="button" class="dsel-d${d.getMonth() !== c.m ? ' out' : ''}${v === today ? ' today' : ''}${v === sel ? ' on' : ''}" data-a="d" data-v="${v}">${d.getDate()}</button>`);
      }
      body = `<div class="dsel-head"><button type="button" class="dsel-nav" data-a="pm" title="Mois précédent">‹</button><button type="button" class="dsel-title" data-a="months" title="Choisir le mois / l'année">${this.MONTHS[c.m]} ${c.y} ▾</button><button type="button" class="dsel-nav" data-a="nm" title="Mois suivant">›</button></div>
        <div class="dsel-grid">${['lu', 'ma', 'me', 'je', 've', 'sa', 'di'].map(x => `<span class="dsel-wd">${x}</span>`).join('')}${cells.join('')}</div>`;
    }
    c.p.innerHTML = body + `<div class="dsel-foot"><button type="button" class="dsel-link" data-a="clear">Effacer</button><button type="button" class="dsel-link" data-a="today">Aujourd'hui</button></div>`;
    this.place();
  },
  _click(e) {
    const b = e.target.closest('[data-a]'); const c = this.cur; if (!b || !c) return;
    const a = b.dataset.a;
    if (a === 'pm' || a === 'nm') { c.m += a === 'pm' ? -1 : 1; if (c.m < 0) { c.m = 11; c.y--; } if (c.m > 11) { c.m = 0; c.y++; } this.draw(); }
    else if (a === 'py' || a === 'ny') { c.y += a === 'py' ? -1 : 1; this.draw(); }
    else if (a === 'months') { c.mode = 'months'; this.draw(); }
    else if (a === 'days') { c.mode = 'days'; this.draw(); }
    else if (a === 'mo') { c.m = +b.dataset.v; c.mode = 'days'; this.draw(); }
    else if (a === 'd') { const inp = c.inp; this.close(); this.set(inp, b.dataset.v); }
    else if (a === 'today') { const inp = c.inp; this.close(); this.set(inp, this.iso(new Date())); }
    else if (a === 'clear') { const inp = c.inp; this.close(); this.set(inp, ''); }
  },
  close() {
    if (!this.cur) return;
    this.cur.p.remove(); this.cur.t.classList.remove('open');
    this.cur = null;
  },
  scan(root) {
    if (root.tagName === 'INPUT' && root.type === 'date') this.enhance(root);
    else if (root.querySelectorAll) root.querySelectorAll('input[type="date"]').forEach(i => this.enhance(i));
  }
};
(() => {
  // Valeur posée par le code (input.value = …, ex. boutons « +1 mois ») → champ affiché mis à jour.
  const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  Object.defineProperty(HTMLInputElement.prototype, 'value', { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); if (this._dselTrig) U.dsel.sync(this); } });
  document.addEventListener('mousedown', e => { if (U.dsel.cur && e.target !== U.dsel.cur.t && !U.dsel.cur.p.contains(e.target)) U.dsel.close(); }, true);
  window.addEventListener('scroll', e => { if (U.dsel.cur && !U.dsel.cur.p.contains(e.target)) U.dsel.place(); }, true);
  window.addEventListener('resize', () => U.dsel.close());
  new MutationObserver(muts => {
    for (const m of muts) {
      if (m.type === 'attributes') { if (m.target._dselTrig) U.dsel.sync(m.target); continue; }
      for (const n of m.addedNodes) if (n.nodeType === 1) U.dsel.scan(n);
      for (const n of m.removedNodes) if (n.nodeType === 1 && U.dsel.cur && (n === U.dsel.cur.t || n.contains(U.dsel.cur.t))) U.dsel.close();
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'style'] });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => U.dsel.scan(document));
  else U.dsel.scan(document);
})();

/* Touche Entrée (2026-09-30) : dans une fenêtre, Entrée depuis un champ = bouton principal (Valider/Enregistrer) ;
   sur la page, Entrée dans un champ « au changement » (onchange, sans saisie en direct) = valide la saisie. */
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  const t = e.target;
  if (t && t.tagName === 'TEXTAREA' && t.classList.contains('note-area')) {   // zone de note : Shift+Entrée = nouvelle ligne, Entrée = valider
    if (e.shiftKey) return;
    e.preventDefault();
    const okb = document.getElementById('modalOk');
    if (t.closest('#modalBg') && okb && !okb.disabled) okb.click(); else t.blur();
    return;
  }
  if (e.shiftKey) return;
  if (!t || t.tagName !== 'INPUT' || ['checkbox', 'radio', 'file', 'button', 'submit', 'range', 'color'].includes(t.type)) return;
  if (document.getElementById('askBg') || t.classList.contains('nsel-search') || t.classList.contains('dsel-trig') || t.closest('.autocomplete, .nsel-panel, .dsel-panel')) return;
  const ok = document.getElementById('modalOk');
  if (t.closest('#modalBg')) {
    if (ok && !ok.disabled && ok.offsetParent !== null) { e.preventDefault(); ok.click(); }
    return;
  }
  // Pas de preventDefault : le navigateur valide lui-même (événement « change ») sur Entrée ; on retire juste le focus ensuite.
  if (t.hasAttribute('onchange') && !t.hasAttribute('oninput')) setTimeout(() => { if (document.activeElement === t) t.blur(); }, 0);
});

/* Ctrl+Z / Ctrl+Y (hors champs de saisie et hors fenêtres) : annuler / refaire la dernière action du journal. */
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = String(e.key).toLowerCase();
  if (k !== 'z' && k !== 'y') return;
  const t = e.target;
  if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
  if (document.getElementById('modalBg') || document.getElementById('askBg')) return;
  if (typeof Store === 'undefined' || !Store.state || typeof Params === 'undefined') return;
  e.preventDefault();
  if (k === 'z' && !e.shiftKey && typeof Catalogue !== 'undefined' && Catalogue.undoDraft && Catalogue.undoDraft()) return;   // dans l'éditeur d'une fiche prix : annule d'abord le brouillon
  if (k === 'y' || e.shiftKey) Params.redo(); else Params.undoLast();
});

/* ---------- Tableaux sur téléphone : « fiches empilées » ----------
   Chaque cellule reçoit son titre de colonne (data-l) ; le CSS (≤ 700 px) transforme ensuite chaque ligne en petite fiche
   (titre à gauche, valeur à droite) au lieu d'obliger à défiler à droite. Tableaux de plus de 12 colonnes : on garde le défilement
   (1re colonne figée). Exclus : historique des ventes, emballages, comparaisons SumUp, tableaux déjà compacts. */
(function () {
  const SKIP = 'table.sales-hist, table.pack-tbl, table.pack-table, table.sumup-table, table.sale-sum, table.keep-table, .modal table';
  function label(th) {
    const c = th.cloneNode(true);   // sans les bulles ⓘ (leur texte d'aide s'ajoutait au titre) et avec un espace à la place des <br>
    c.querySelectorAll('.info-tip, .help').forEach(e => e.remove());
    c.querySelectorAll('.b2b-sfx').forEach(e => e.prepend(' '));
    c.querySelectorAll('br').forEach(e => e.replaceWith(' '));
    return (c.textContent || '').replace(/[▲▼⇕↑↓]/g, '').replace(/\s+/g, ' ').trim();
  }
  function prep(t) {
    if (t.matches(SKIP) || t.closest('table.sales-hist')) return;
    if (!t.dataset.stk) {
      const hr = t.tHead && t.tHead.rows.length === 1 ? t.tHead.rows[0] : null;
      if (!hr) { t.dataset.stk = 'no'; return; }
      const labs = [], pri = []; let n = 0;
      Array.from(hr.cells).forEach(th => { const s = Math.max(1, th.colSpan || 1); for (let i = 0; i < s; i++) { labs.push(i ? '' : label(th)); pri.push(th.dataset.p || ''); } n += s; });
      t._pri = pri;
      if (t.querySelector('[rowspan]')) { t.dataset.stk = 'no'; return; }
      t._labs = labs; t.dataset.stk = n > 12 ? 'wide' : 'yes';
      t.classList.add(n > 12 ? 'stk-wide' : 'stk');
    }
    if (t.dataset.stk === 'no') return;
    const labs = t._labs || [];
    t.querySelectorAll(':scope > tbody > tr, :scope > tfoot > tr').forEach(tr => {
      if (tr.dataset.sl) return; tr.dataset.sl = '1';
      let c = 0;
      Array.from(tr.cells).forEach(td => {
        td.setAttribute('data-l', td.colSpan > 1 ? '' : (labs[c] || ''));
        if (td.colSpan <= 1 && t._pri && t._pri[c]) td.dataset.p = t._pri[c];   // priorité de la colonne (data-p du titre) : masquée en premier quand la place manque
        c += Math.max(1, td.colSpan || 1);
        if (t.dataset.stk === 'yes' && td.childNodes.length > 1 && !td.querySelector(':scope > table, :scope > details')) { const w = document.createElement('div'); w.className = 'stk-v'; while (td.firstChild) w.appendChild(td.firstChild); td.appendChild(w); }   // plusieurs éléments (− 1 +) : restent sur une ligne
      });
    });
  }
  /* Ordinateur et tablette (2026-12-12, Antho : « ça m'oblige à scroller de gauche à droite ») : un tableau plus large que sa carte ne défile plus de côté.
     1er palier `fit1` : marges et texte resserrés, titres de colonnes sur 2 lignes, champs rétrécis. S'il déborde encore, 2e palier `fit2` : fiches empilées
     (comme sur téléphone, en grille). Recalculé quand la fenêtre change de taille ou qu'un pli s'ouvre. Seuls les tableaux de plus de 12 colonnes (stk-wide) défilent. */
  const over = w => w.scrollWidth > w.clientWidth + 2;
  function fit(t) {
    if (window.innerWidth <= 700 || t.matches('table.stk-wide, table.sales-hist') || t.closest('table.sales-hist')) return;
    const w = t.closest('.table-wrap'); if (!w || !w.clientWidth) return;
    if (!t.classList.contains('fit1') && !t.classList.contains('fit2') && !over(w)) return;
    if (!t.classList.contains('fit1')) { t.classList.add('fit1'); }
    /* Paliers intermédiaires (2026-12-15, Antho : « que ça s'adapte à la largeur de l'écran ») : avant de passer en fiches, les colonnes
       secondaires se retirent une à une (data-p="3" d'abord, puis "2" ; l'info reste dans « Modifier »). Les fiches = dernier recours. */
    if (over(w) && !t.classList.contains('fit2') && t.querySelector(':scope > thead [data-p="3"]')) t.classList.add('fitp3');
    if (over(w) && !t.classList.contains('fit2') && t.querySelector(':scope > thead [data-p="2"]')) t.classList.add('fitp2');
    if (over(w) && t.classList.contains('stk') && !t.classList.contains('fit2')) { t.classList.remove('fitp3', 'fitp2'); t.classList.add('fit2'); }
  }
  let busy = false;
  function run() { busy = false; const ts = document.querySelectorAll('.table-wrap table'); ts.forEach(prep); ts.forEach(fit); }
  function sched() { if (!busy) { busy = true; requestAnimationFrame(run); } }
  let rz = 0, lastW = window.innerWidth;
  function refit() { if (window.innerWidth === lastW) return; lastW = window.innerWidth; document.querySelectorAll('table.fit1, table.fit2').forEach(t => t.classList.remove('fit1', 'fit2', 'fitp3', 'fitp2')); sched(); }
  function start() {
    new MutationObserver(sched).observe(document.body, { childList: true, subtree: true }); sched();
    window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(refit, 120); });
    document.addEventListener('toggle', sched, true);   // un pli (<details>) qui s'ouvre : ses tableaux deviennent mesurables
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();

/* Champs numériques (2026-10-04, demande d'Antho) :
   1. la molette de la souris ne MODIFIE plus jamais une valeur (un coup de molette sur un champ actif la faisait monter/descendre) : on retire le focus, la page défile normalement ;
   2. une valeur validée est arrondie aux décimales du pas du champ, jamais plus de 2 (pas 0,5 → 1 ; 0,01, 0,001 ou « any » → 2) : plus de 44,6100000001. Affichage (U.eur / U.qty) et saisie = 2 décimales max (2026-10-06) ; les calculs internes gardent toute leur précision. */
(function () {
  document.addEventListener('wheel', e => {
    const t = e.target;
    if (t && t.tagName === 'INPUT' && t.type === 'number' && document.activeElement === t) t.blur();
  }, { capture: true, passive: true });
  document.addEventListener('change', e => {
    const t = e.target;
    if (!t || t.tagName !== 'INPUT' || t.type !== 'number' || t.value === '') return;
    const st = String(t.step || ''), n = parseFloat(t.value); if (!isFinite(n)) return;
    const sd = st && st !== 'any' ? (st.split('.')[1] || '').length : 0, d = sd > 0 ? Math.min(sd, 2) : 2;   // jamais plus de 2 décimales saisies (demande d'Antho 2026-10-06) ; les CALCULS gardent toute leur précision
    const r = Math.round(n * Math.pow(10, d)) / Math.pow(10, d);
    if (r !== n) t.value = String(r);
  }, true);
})();

/* Comparateur « alphabétique puis taille » (voir U.sortFr). Clé = (texte avant le 1er nombre, présence d'un nombre, famille d'unité, valeur en unité de base, reste). */
U._coll = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
U._unitFam = { mg: [0, 0.001], g: [0, 1], kg: [0, 1000], ml: [1, 1], cl: [1, 10], l: [1, 1000], mm: [2, 1], cm: [2, 10], m: [2, 1000], km: [2, 1000000] };
U._smartKey = (v) => {
  const t = String(v == null ? '' : v).trim();
  const up = t.toUpperCase(), so = (typeof Stock !== 'undefined' && Stock.SIZE_ORDER) || ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', '5XL'];
  const si = so.indexOf(up);
  if (si >= 0) return { pre: '', has: 1, fam: 9, val: si, rest: '' };                       // tailles S / M / L… dans l'ordre logique
  const m = t.match(/(\d+(?:[.,]\d+)?)\s*(kg|mg|g|ml|cl|l|km|cm|mm|m)?(?![A-Za-z0-9])/i);
  if (!m) return { pre: t, has: 0, fam: 0, val: 0, rest: '' };
  const f = m[2] ? U._unitFam[m[2].toLowerCase()] : [5, 1];
  return { pre: t.slice(0, m.index).trim(), has: 1, fam: f[0], val: parseFloat(m[1].replace(',', '.')) * f[1], rest: t.slice(m.index + m[0].length).trim() };
};
U._cmpSmart = (a, b) => {
  const x = U._smartKey(a), y = U._smartKey(b);
  return U._coll.compare(x.pre, y.pre) || (x.has - y.has) || (x.has && (x.fam - y.fam || x.val - y.val)) || U._coll.compare(x.rest, y.rest) || U._coll.compare(String(a), String(b));
};

/* Bascules .seg.scroll (téléphone) : au rendu, le bouton actif est ramené au centre du bloc glissant. */
(function () {
  function center(el) {
    if (el.dataset.sc) return; el.dataset.sc = '1';
    const on = el.querySelector('.on'); if (!on || el.scrollWidth <= el.clientWidth) return;
    el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
  }
  let busy = false;
  function run() { busy = false; document.querySelectorAll('.seg.scroll').forEach(center); }
  function sched() { if (!busy) { busy = true; requestAnimationFrame(run); } }
  function start() { new MutationObserver(sched).observe(document.body, { childList: true, subtree: true }); sched(); }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();

/* Touche Échap (2026-10-09, demande d'Antho) : ferme la fenêtre U.modal ouverte = clic sur « Fermer » (onCancel compris), sans scroller
   jusqu'au bas. Priorité aux petits menus ouverts (liste déroulante, calendrier, multi-choix, suggestions) qui gèrent leur propre Échap,
   et aux fenêtres de confirmation (U.ask/confirm/alert), posées au-dessus. */
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
  if (document.getElementById('askBg') || !document.getElementById('modalBg')) return;
  if (document.querySelector('.nsel-panel, .dsel-panel, details.multiselect[open]')) return;
  if (e.target && e.target.closest && e.target.closest('.autocomplete')) return;
  const b = document.getElementById('modalCancel');
  if (b) { e.preventDefault(); b.click(); }
});

/* ============ Icônes uniformes (audit 2026-11-16, design D1 — dessins dans js/icons.js) ============
   · `U.icon('nom', { tone, size, label })` : à utiliser dans tout NOUVEAU code à la place d'un emoji.
   · `U.iconize(élément)` : remplace à l'affichage les emojis historiques par leur icône (table `EMOJI_ICON`). Branché une fois pour toute la page par un
     observateur : aucun écran n'a à l'appeler. Ne touche qu'au TEXTE affiché (jamais aux attributs `title` / `placeholder`, ni aux <option>, <textarea>,
     graphiques, textes copiés ou exportés). Un emoji sans icône dans la table reste tel quel. Pour garder un emoji tel quel : attribut `data-noico` sur un parent. */
U.icon = (name, o = {}) => {
  const d = (typeof ICONS !== 'undefined' && ICONS[name]) || '';
  if (!d) return '';
  const cls = 'ico' + (o.size ? ' ico-' + o.size : '') + (o.tone ? ' ' + String(o.tone).split(' ').map(t => 'ico-' + t).join(' ') : '');
  return `<svg class="${cls}" viewBox="0 0 24 24" ${o.label ? `role="img" aria-label="${U.esc(o.label)}"` : 'aria-hidden="true"'}>${d}</svg>`;
};
U._emoRe = /\uFF0B|\p{Extended_Pictographic}\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*/gu;   // \uFF0B = \u00AB \uFF0B \u00BB pleine largeur (sa police de secours agrandissait les boutons)
U._icoSkip = { OPTION: 1, SELECT: 1, TEXTAREA: 1, SCRIPT: 1, STYLE: 1, TITLE: 1 };
U.iconize = (root) => {
  if (typeof EMOJI_ICON === 'undefined' || !root) return;
  const texts = [];
  if (root.nodeType === 3) texts.push(root);
  else if (root.nodeType === 1) { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) texts.push(n); }
  texts.forEach(t => {
    const s = t.data, p = t.parentNode;
    if (!s || !p || p.nodeType !== 1) return;
    U._emoRe.lastIndex = 0; if (!U._emoRe.test(s)) return;
    if (U._icoSkip[p.tagName] || (p.closest && p.closest('svg, [data-noico], [contenteditable]'))) return;
    let html = '', last = 0, hit = false, m; U._emoRe.lastIndex = 0;
    while ((m = U._emoRe.exec(s))) {
      const def = EMOJI_ICON[m[0].replace(/\uFE0F/g, '')];
      if (!def) continue;
      html += U.esc(s.slice(last, m.index)) + U.icon(def[0], { tone: def[1] }); last = m.index + m[0].length; hit = true;
    }
    if (!hit) return;
    const tpl = document.createElement('template'); tpl.innerHTML = html + U.esc(s.slice(last));
    p.replaceChild(tpl.content, t);
  });
};
(() => {
  if (typeof MutationObserver === 'undefined' || typeof document === 'undefined' || !document.documentElement || !document.createTreeWalker) return;
  const start = () => {
    U.iconize(document.body);
    new MutationObserver(muts => {
      for (const m of muts) {
        if (m.type === 'characterData') U.iconize(m.target);
        else for (const n of m.addedNodes) if (n.nodeType === 1 || n.nodeType === 3) U.iconize(n);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
