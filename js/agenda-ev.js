/* Agenda : rendez-vous, checklists, documents.
   Portage de touffu-caisse/js/agenda.js dans touffu-gestion.
   Dépend de : caisse-app.js (_U, Caisse, TYPES, CalcCaisse), store-agenda.js (StoreAg) */

const KINDS = {
  evenement: { label: 'Événement', ico: 'tent', cls: 'k-ev' },
  livraison: { label: 'Livraison', ico: 'package', cls: 'k-liv' },
  echeance: { label: 'Date butoir', ico: 'clock', cls: 'k-ech' },
  bloque: { label: 'Bloqué (partenaire)', ico: 'lock', cls: 'k-blo' }
};
const MODELE_DEFAUT = [
  { id: 'm1', txt: 'Charger les SumUp', delai: 1 },
  { id: 'm4', txt: 'Prendre les SumUp', delai: 1 },
  { id: 'm5', txt: 'Prendre les lampes', delai: 1 },
  { id: 'm2', txt: 'Charger / prendre la caisse', delai: 1 },
  { id: 'm3', txt: 'Prendre les sacs', delai: 1 },
  { id: 'm6', txt: 'Prendre les batteries portables', delai: 1 },
  { id: 'm7', txt: 'Prendre la tablette', delai: 1 }
];

const Ag = {
  kind(e) { return e.kind || 'evenement'; },
  pad(n) { return String(n).padStart(2, '0'); },
  addDays(s, n) { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + Ag.pad(d.getMonth() + 1) + '-' + Ag.pad(d.getDate()); },
  diff(a, b) { return Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000); },
  delaiLabel(n) { return n === 0 ? 'Jour J' : 'J-' + n; },
  jour(s) { return new Date(s + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }); },
  quand(s) {
    const n = Ag.diff(U.today(), s);
    return n === 0 ? "aujourd'hui" : n === 1 ? 'demain' : n > 1 ? 'dans ' + n + ' j' : 'il y a ' + (-n) + ' j';
  },
  demanderDelai(actuel) {
    return new Promise(res => {
      _U.modal('Rappel',
        '<p class="muted" style="margin-bottom:10px">Combien de jours avant la date ? (0 = le jour même)</p>' +
        '<input id="dl-n" type="text" inputmode="numeric" value="' + (actuel || 0) + '" aria-label="Nombre de jours avant">' +
        '<div class="btns" style="margin-top:10px">' + [0, 1, 2, 3, 7, 14].map(n => '<button type="button" class="btn-ghost btn-sm" data-n="' + n + '">' + Ag.delaiLabel(n) + '</button>').join('') + '</div>',
        [{ label: 'Annuler', fn: () => res(null) }, { label: 'OK', cls: 'btn-cta', fn: () => { const inp = document.getElementById('dl-n'); const n = parseInt((inp.value || '').replace(/\D/g, ''), 10); res(Number.isFinite(n) ? Math.min(n, 365) : null); } }]);
      const inp = document.getElementById('dl-n'); if (inp) { inp.focus(); inp.select(); }
      document.querySelectorAll('[data-n]').forEach(b => b.onclick = () => { const i = document.getElementById('dl-n'); if (i) i.value = b.dataset.n; });
    });
  },
  urlOk(u) { return /^https?:\/\/\S+$/i.test(u || ''); },

  modele() { const m = StoreAg.reglage('checklist_modele'); return m && Array.isArray(m.items) ? m.items : MODELE_DEFAUT; },
  copieModele() { return Ag.modele().map(l => ({ id: StoreAg.newId(), mid: l.id, txt: l.txt, delai: l.delai, fait: false })); },
  modeleManquant(ev) { const ids = (ev.checklist || []).map(l => l.mid).filter(Boolean); return Ag.modele().filter(l => ids.indexOf(l.id) < 0); },
  partenaires() {
    const n = {}, nom = {};
    StoreAg.actifs().forEach(e => { const p = (e.partenaire || '').trim(), k = p.toLowerCase(); if (p) { n[k] = (n[k] || 0) + 1; if (!nom[k]) nom[k] = p; } });
    return Object.keys(n).sort((a, b) => n[b] - n[a] || a.localeCompare(b, 'fr')).map(k => nom[k]);
  },
  norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim(); },
  noms(kind) {
    const n = {}, nom = {}, src = {};
    const ajoute = (txt, origine) => { const t = String(txt || '').trim(), k = Ag.norm(t); if (!k) return; n[k] = (n[k] || 0) + 1; if (!nom[k]) nom[k] = t; if (!src[k]) src[k] = origine; };
    StoreAg.actifs().forEach(e => { if (Ag.kind(e) === kind) ajoute(e.nom, 'agenda'); });
    if (kind === 'evenement') {
      ((Caisse.gestion && Caisse.gestion.jours) || []).forEach(j => ajoute(j.nom, 'gestion'));
      Ag.partenaires().forEach(p => { if (!n[Ag.norm(p)]) ajoute(p, 'partenaire'); });
    }
    return Object.keys(n).sort((a, b) => n[b] - n[a] || a.localeCompare(b, 'fr')).map(k => ({ nom: nom[k], n: n[k], src: src[k] }));
  },
  /* Même événement déjà connu (Antho 2026-12-28) : emplacement et km de la dernière édition où ils étaient notés, sinon la fiche du marché
     (Répertoire → Événements). Renvoie les valeurs prêtes pour les champs ('' = rien de connu). */
  habitude(nom, sauf) {
    const k = Ag.norm(nom), out = { km: '', emplacement: '' }; if (!k) return out;
    StoreAg.actifs().filter(e => e.id !== sauf && Ag.kind(e) === 'evenement' && Ag.norm(e.nom) === k).sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).forEach(e => {
      if (out.km === '' && CalcCaisse.rempli(e.km)) out.km = String(e.km).replace('.', ',');
      if (out.emplacement === '' && CalcCaisse.rempli(e.emplacement)) out.emplacement = _U.inputEuros(e.emplacement);
    });
    const nf = Store.eventList().find(n => Ag.norm(n) === k), f = nf ? Store.eventInfo(nf) : {};
    if (out.km === '' && U.num(f.km)) out.km = String(U.num(f.km)).replace('.', ',');
    if (out.emplacement === '' && U.num(f.stand)) out.emplacement = _U.inputEuros(Math.round(U.num(f.stand) * 100));
    return out;
  },
  combo(input, getList, onPick) {
    const fg = input.parentNode; fg.classList.add('combo');
    const ul = document.createElement('ul'); ul.className = 'combo-list'; ul.id = input.id + '-list'; ul.setAttribute('role', 'listbox'); ul.hidden = true;
    input.insertAdjacentElement('afterend', ul);
    input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-expanded', 'false'); input.setAttribute('aria-controls', ul.id);
    let items = [], act = -1;
    const fermer = () => { ul.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); act = -1; };
    const marquer = i => { act = i; ul.querySelectorAll('li').forEach((li, j) => { li.classList.toggle('on', j === i); li.setAttribute('aria-selected', j === i ? 'true' : 'false'); }); if (i >= 0) { input.setAttribute('aria-activedescendant', ul.id + '-' + i); ul.children[i].scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant'); };
    const ouvrir = () => {
      const mots = Ag.norm(input.value).split(/\s+/).filter(Boolean);
      items = getList().filter(x => { const k = Ag.norm(x.nom); return k !== mots.join(' ') && mots.every(m => k.indexOf(m) >= 0); }).slice(0, 8);
      if (!items.length) { fermer(); return; }
      ul.innerHTML = items.map((x, i) => '<li role="option" id="' + ul.id + '-' + i + '" data-i="' + i + '" aria-selected="false"><span>' + U.esc(x.nom) + '</span><small>' + (x.src === 'partenaire' ? 'Partenaire' : x.n + ' fois') + '</small></li>').join('');
      ul.style.top = (input.offsetTop + input.offsetHeight + 4) + 'px';
      ul.hidden = false; input.setAttribute('aria-expanded', 'true'); act = -1;
    };
    const choisir = i => { if (!items[i]) return; input.value = items[i].nom; fermer(); onPick(items[i].nom); };
    input.addEventListener('input', ouvrir); input.addEventListener('focus', ouvrir);
    input.addEventListener('keydown', e => {
      if (ul.hidden) { if (e.key === 'ArrowDown') { ouvrir(); e.preventDefault(); } return; }
      if (e.key === 'ArrowDown') { marquer((act + 1) % items.length); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { marquer((act - 1 + items.length) % items.length); e.preventDefault(); }
      else if (e.key === 'Enter' && act >= 0) { choisir(act); e.preventDefault(); }
      else if (e.key === 'Escape' || e.key === 'Tab') fermer();
    });
    ul.addEventListener('mousedown', e => { const li = e.target.closest('li'); if (li) { e.preventDefault(); choisir(Number(li.dataset.i)); } });
    if (Ag._comboOut) document.removeEventListener('pointerdown', Ag._comboOut);
    Ag._comboOut = e => { if (!fg.contains(e.target)) fermer(); };
    document.addEventListener('pointerdown', Ag._comboOut);
  },
  progression(ev) { const l = ev.checklist || []; return { fait: l.filter(x => x.fait).length, total: l.length }; },

  alertes() {
    const t = U.today(); const out = [];
    StoreAg.actifs().forEach(e => {
      if (e.statut === 'termine' || !e.date) return;
      if (e.date < t) { if (Ag.kind(e) !== 'evenement') out.push({ ev: e, retard: true, lignes: [] }); return; }
      const lignes = (e.checklist || []).filter(l => !l.fait && Ag.addDays(e.date, -(l.delai || 0)) <= t);
      if (lignes.length) out.push({ ev: e, retard: false, lignes });
    });
    return out.sort((a, b) => a.ev.date < b.ev.date ? -1 : 1);
  },
  alertesHtml() { return Ag.demandesHtml() + Ag.alertesCorps(); },
  alertesCorps() {
    const al = Ag.alertes(); if (!al.length) return '';
    const n = al.reduce((s, g) => s + Math.max(1, g.lignes.length), 0);
    let h = '<div class="card alerte-card"><h2>' + U.icon('bell') + ' À faire <span class="badge bad">' + n + '</span></h2>';
    al.forEach(g => {
      const e = g.ev;
      h += '<div class="al-ev"><a class="al-title" href="#/evenement/' + e.id + '">' + U.icon(KINDS[Ag.kind(e)].ico) + ' ' + U.esc(e.nom) + '</a> <span class="muted">' + Ag.jour(e.date) + ' · ' + Ag.quand(e.date) + '</span>';
      if (g.retard) h += '<div class="al-late">' + U.icon('triangle-alert', 'warn') + ' En retard : à terminer ou à marquer comme fait</div>';
      g.lignes.forEach(l => { h += '<div class="chk-row"><button type="button" class="chk-box" data-al="' + e.id + '|' + l.id + '" aria-label="Cocher : ' + U.esc(l.txt) + '"></button><span class="chk-label">' + U.esc(l.txt) + '</span><span class="chk-delai late" title="À faire ' + Ag.delaiLabel(l.delai || 0) + '">' + Ag.delaiLabel(l.delai || 0) + '</span></div>'; });
      h += '</div>';
    });
    return h + '</div>';
  },
  bindAlertes(host) {
    Ag.bindDemandes(host);
    host.querySelectorAll('[data-al]').forEach(b => b.onclick = () => {
      const p = b.dataset.al.split('|'); const ev = StoreAg.get(p[0]); const l = ev && (ev.checklist || []).find(x => x.id === p[1]); if (!l) return;
      l.fait = true; StoreAg.save(ev); Caisse.route();
      U.toast('Coché : ' + l.txt);
    });
  },
  prochainsHtml() {
    const t = U.today();
    const l = StoreAg.actifs().filter(e => e.date >= t && e.statut !== 'termine').sort((a, b) => (a.date + (a.heure || '')) < (b.date + (b.heure || '')) ? -1 : 1).slice(0, 5);
    if (!l.length) return '';
    const ouvert = Caisse._prochOuvert === true;
    return '<details class="card fold" id="prochDet"' + (ouvert ? ' open' : '') + '><summary><h2 style="display:inline;margin:0">Prochains rendez-vous <span class="muted" style="font-weight:400;font-size:.85rem">(' + l.length + ')</span></h2></summary>' + l.map(e => Ag.ligne(e)).join('') + '<div class="actions"><a class="btn btn-ghost" href="#/agenda">' + U.icon('calendar') + ' Ouvrir l\'agenda →</a></div></details>';
  },
  ventes() {
    const t = U.today(), g = (Caisse.gestion && Caisse.gestion.jours) || [];
    if (!g.length) return [];
    const pris = {}; StoreAg.actifs().forEach(e => { if (Ag.kind(e) === 'evenement') pris[e.date] = 1; });
    return g.filter(j => !pris[j.date] && j.date <= t && (j.ca >= 100 || j.nom)).map(j => ({ id: 'g' + j.date, nom: j.nom || 'Vente en événement', date: j.date, kind: 'evenement', statut: 'termine', gestion: j }));
  },
  tous() { return StoreAg.actifs().concat(Ag.ventes(), Ag.bloques()); },
  ligne(e) {
    if (e.bloque) return '<a class="row-link ag-row" href="#/partages"><span class="ag-ico">' + U.icon('lock') + '</span><div class="info"><div class="name">' + U.esc(e.nom) + '</div><div class="meta">' + Ag.jour(e.date) + (e.bloque.note ? ' · ' + U.esc(e.bloque.note) : '') + '</div></div></a>';
    if (e.gestion) return '<a class="row-link ag-row" href="#/ajout/' + e.date + '" title="Ajouter cet événement à l\'agenda"><span class="ag-ico">' + U.icon('receipt') + '</span><div class="info"><div class="name">' + U.esc(e.nom) + '</div><div class="meta">' + Ag.jour(e.date) + ' · vu dans Touffu Gestion · + l\'ajouter à l\'agenda</div></div><span class="badge ok">' + CalcCaisse.euros(Math.round(e.gestion.ca * 100)) + '</span></a>';
    const k = KINDS[Ag.kind(e)]; const p = Ag.progression(e);
    return '<a class="row-link ag-row" href="#/evenement/' + e.id + '"><span class="ag-ico">' + U.icon(k.ico) + '</span><div class="info"><div class="name">' + U.esc(e.nom) + '</div><div class="meta">' + Ag.jour(e.date) + (e.heure ? ' · ' + U.esc(e.heure) : '') + (e.lieu ? ' · ' + U.esc(e.lieu) : '') + '</div></div>' +
      (e.statut === 'termine' ? '<span class="badge ok">✓</span>' : (p.total ? '<span class="badge ' + (p.fait === p.total ? 'ok' : 'warn') + '">' + p.fait + '/' + p.total + '</span>' : '')) + '</a>';
  },
  itineraire(ev) {
    if (Ag.urlOk(ev.lien)) {
      const lab = /waze/i.test(ev.lien) ? 'Y aller (Waze)' : /google|goo\.gl|maps/i.test(ev.lien) ? 'Y aller (Google Maps)' : 'Y aller';
      return [{ label: U.icon('compass') + ' ' + lab, href: ev.lien }];
    }
    const a = (ev.adresse || '').trim(); if (!a) return [];
    return [{ label: U.icon('compass') + ' Waze', href: 'https://waze.com/ul?q=' + encodeURIComponent(a) + '&navigate=yes' },
      { label: U.icon('compass') + ' Google Maps', href: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a) }];
  },
  infoHtml(ev) {
    const rows = [];
    if (ev.partenaire) rows.push('<div>' + U.icon('users') + ' Partenaire : <b>' + U.esc(ev.partenaire) + '</b></div>');
    if (ev.lieu) rows.push('<div>' + U.icon('compass') + ' <b>' + U.esc(ev.lieu) + '</b></div>');
    if (ev.adresse) rows.push('<div class="muted">' + U.esc(ev.adresse) + '</div>');
    if (CalcCaisse.rempli(ev.km)) rows.push('<div>' + U.icon('car') + ' ' + String(ev.km).replace('.', ',') + ' km aller-retour</div>');
    if (CalcCaisse.rempli(ev.emplacement)) rows.push('<div>' + U.icon('euro') + ' Emplacement : <b class="num">' + CalcCaisse.euros(Number(ev.emplacement)) + '</b></div>');
    if (ev.notes) rows.push('<div class="notes">' + U.esc(ev.notes) + '</div>');
    const it = Ag.itineraire(ev);
    if (!rows.length && !it.length) return '';
    return '<div class="card"><h2>Infos pratiques</h2>' + rows.join('') +
      (it.length ? '<div class="btns">' + it.map(b => '<a class="btn btn-cta" href="' + U.esc(b.href) + '" target="_blank" rel="noopener">' + b.label + '</a>').join('') + '</div>' : '') + '</div>';
  },

  checklist(host, o) {
    let nd = o.defDelai === undefined ? 1 : o.defDelai;
    const row = l => {
      const late = o.cases && o.date && !l.fait && o.date >= U.today() && Ag.addDays(o.date, -(l.delai || 0)) <= U.today();
      return '<div class="chk-row' + (l.fait ? ' done' : '') + '" data-id="' + U.esc(l.id) + '">' +
        (o.cases ? '<button type="button" class="chk-box' + (l.fait ? ' on' : '') + '" data-act="toggle" aria-label="Cocher">' + (l.fait ? '✓' : '') + '</button>' : '') +
        '<textarea class="chk-txt" rows="1" aria-label="Texte de la ligne">' + U.esc(l.txt) + '</textarea>' +
        '<button type="button" class="chk-delai' + (late ? ' late' : '') + '" data-act="delai" title="Rappel : ' + Ag.delaiLabel(l.delai || 0) + '">' + Ag.delaiLabel(l.delai || 0) + '</button>' +
        '<button type="button" class="chk-del" data-act="del" aria-label="Supprimer la ligne">✕</button></div>';
    };
    const fit = el => { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; };
    const draw = focusNew => {
      const l = o.get();
      host.innerHTML = (l.length ? l.map(row).join('') : '<div class="empty">Aucune ligne pour l\'instant.</div>') +
        '<div class="chk-add"><input id="chk-new" placeholder="Ajouter une ligne…" autocomplete="off" aria-label="Nouvelle ligne"><button type="button" class="chk-delai" data-act="newdelai">' + Ag.delaiLabel(nd) + '</button><button type="button" class="btn-cta btn-sm" data-act="add">＋</button></div>';
      host.querySelectorAll('.chk-txt').forEach(fit);
      if (focusNew) { const i = host.querySelector('#chk-new'); if (i) i.focus(); }
      if (o.onDraw) o.onDraw();
    };
    const find = el => { const r = el.closest('.chk-row'); return r ? o.get().find(x => x.id === r.dataset.id) : null; };
    const ajouter = () => {
      const i = host.querySelector('#chk-new'); const txt = i.value.trim(); if (!txt) { i.focus(); return; }
      o.get().push({ id: StoreAg.newId(), txt: txt, delai: nd, fait: false }); o.save(); draw(true);
    };
    host.addEventListener('click', e => {
      const b = e.target.closest('[data-act]'); if (!b) return; const a = b.dataset.act;
      if (a === 'add') return ajouter();
      if (a === 'newdelai') { Ag.demanderDelai(nd).then(n => { if (n !== null) { nd = n; b.textContent = Ag.delaiLabel(nd); } }); return; }
      const l = find(b); if (!l) return;
      if (a === 'toggle') { l.fait = !l.fait; o.save(); draw(); }
      else if (a === 'delai') { Ag.demanderDelai(l.delai || 0).then(n => { if (n !== null) { l.delai = n; o.save(); draw(); } }); }
      else if (a === 'del') {
        const arr = o.get(); const i = arr.indexOf(l); arr.splice(i, 1); o.save(); draw();
        U.toast('Ligne supprimée');
      }
    });
    host.addEventListener('change', e => {
      if (!e.target.matches('.chk-txt')) return; const l = find(e.target); if (!l) return;
      const t = e.target.value.trim(); if (!t) { e.target.value = l.txt; return; }
      l.txt = t; o.save();
    });
    host.addEventListener('input', e => { if (e.target.matches('.chk-txt')) fit(e.target); });
    host.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      if (e.target.id === 'chk-new') { e.preventDefault(); ajouter(); }
      else if (e.target.matches('.chk-txt')) { e.preventDefault(); e.target.blur(); }
    });
    host.addEventListener('focusin', e => { if (e.target.matches('input, textarea')) Caisse.editing = true; });
    host.addEventListener('focusout', e => { if (e.target.matches('input, textarea')) Caisse.editing = false; });
    draw();
    return { draw: draw };
  },

  async docs(ev, host) {
    if (!StoreAg.docsDispo()) { host.innerHTML = '<div class="muted">Les documents demandent la synchro en ligne (indisponible en mode local).</div>'; return; }
    const docs = ev.docs || [];
    const dn = document.getElementById('docs-n'); if (dn) dn.textContent = docs.length || '';
    if (!docs.length) { host.innerHTML = '<div class="empty">Aucun document. Ajoute une vignette, un plan, un PDF…</div>'; return; }
    host.innerHTML = '<div class="muted">Chargement…</div>';
    const urls = await StoreAg.urlsDocs(docs);
    host.innerHTML = '<div class="docs">' + docs.map(d => {
      const u = urls[d.path]; const img = /^image\//.test(d.type || '');
      const del = '<button type="button" class="chk-del" data-del="' + U.esc(d.id) + '" aria-label="Supprimer ce document">✕</button>';
      if (img && u) return '<div class="doc"><button type="button" class="doc-img" data-open="' + U.esc(d.id) + '"><img src="' + U.esc(u) + '" alt="' + U.esc(d.nom) + '" loading="lazy"></button><div class="doc-nom"><span>' + U.esc(d.nom) + '</span>' + del + '</div></div>';
      return '<div class="doc doc-file"><span class="doc-ico">' + (/pdf/.test(d.type || '') ? '📄' : '📎') + '</span><div class="doc-nom"><span>' + (u ? '<a href="' + U.esc(u) + '" target="_blank" rel="noopener">' + U.esc(d.nom) + '</a>' : U.esc(d.nom) + ' <span class="muted">(hors ligne)</span>') + '</span>' + del + '</div></div>';
    }).join('') + '</div>';
    host.querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
      const d = docs.find(x => x.id === b.dataset.open); const u = urls[d.path];
      _U.modal(d.nom, '<img src="' + U.esc(u) + '" alt="" style="width:100%;border-radius:8px">', [{ label: 'Fermer', cls: 'btn-cta' }]);
    });
    host.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      const d = docs.find(x => x.id === b.dataset.del);
      if (!(await _U.confirm('Supprimer ce document ?', U.esc(d.nom) + ' sera effacé définitivement.', 'Supprimer', true))) return;
      try { await StoreAg.supprimerDoc(d.path); } catch (e) { return _U.alert('Suppression impossible', "Le document n'a pas pu être supprimé. Vérifie ta connexion."); }
      ev.docs = (ev.docs || []).filter(x => x.id !== d.id); StoreAg.save(ev); Ag.docs(ev, host);
    });
  },
  async ajouterDocs(ev, files, host) {
    const MAX = 10 * 1024 * 1024; let n = 0;
    for (const f of files) {
      if (f.size > MAX) { _U.alert('Fichier trop lourd', U.esc(f.name) + ' dépasse 10 Mo.'); continue; }
      try { U.toast('Envoi de ' + f.name + '…'); (ev.docs = ev.docs || []).push(await StoreAg.envoyerDoc(ev.id, f)); n++; }
      catch (e) { _U.alert('Envoi impossible', U.esc(f.name) + " n'a pas pu être envoyé. Vérifie ta connexion."); }
    }
    if (n) { StoreAg.save(ev); U.toast(n + ' document' + (n > 1 ? 's ajoutés' : ' ajouté')); }
    Ag.docs(ev, host);
  }
};

Object.assign(Caisse, {
  detail(id) {
    const v = Caisse._v; const ev = StoreAg.get(id);
    if (!ev || ev.supprime) return Caisse.go('#/caisse');
    const k = Ag.kind(ev), K = KINDS[k], isEv = k === 'evenement';
    const fin = ev.statut === 'termine', prevu = ev.statut === 'prevu';
    const badge = isEv ? (fin ? ['ok', 'Terminé'] : prevu ? ['', 'Prévu'] : ['warn', 'En cours']) : (fin ? ['ok', 'Fait'] : ['warn', 'À faire']);
    const tab = (titre, c) => {
      const rows = CalcCaisse.DENOMS.filter(d => CalcCaisse.qte(c && c[d.v])).map(d => '<tr><td>' + d.label + '</td><td class="r num">' + CalcCaisse.qte(c[d.v]) + '</td><td class="r num">' + CalcCaisse.euros(d.v * CalcCaisse.qte(c[d.v])) + '</td></tr>').join('');
      return '<details class="card"><summary style="cursor:pointer;font-weight:600">' + titre + ' — ' + CalcCaisse.euros(CalcCaisse.total(c)) + '</summary><div class="table-wrap" style="margin-top:8px"><table><tr><th>Coupure</th><th class="r">Qté</th><th class="r">Total</th></tr>' + (rows || '<tr><td colspan="3" class="muted">Rien de saisi</td></tr>') + '</table></div></details>';
    };
    let h = '<a class="muted" href="' + (isEv && !prevu ? '#/caisse' : '#/agenda') + '">← ' + (isEv && !prevu ? 'Caisse' : 'Agenda') + '</a><h1 class="view-title" style="margin-top:6px">' + U.icon(K.ico) + ' ' + U.esc(ev.nom) + '</h1>' +
      '<p style="margin-bottom:12px"><span class="badge ' + badge[0] + '">' + badge[1] + '</span> <span class="badge">' + (isEv ? TYPES[ev.type] || K.label : K.label) + '</span> ' + _U.fmtDate(ev.date) + (ev.heure ? ' à ' + U.esc(ev.heure) : '') + '</p>';
    h += Ag.infoHtml(ev);
    if (isEv) {
      if (fin) h += kpisHtml(CalcCaisse.resultat(ev), ev);
      else if (prevu) h += '<div class="kpis"><div class="kpi"><div class="l">Fond de caisse à emporter</div><div class="v">' + CalcCaisse.euros(CalcCaisse.total(ev.depart)) + '</div></div></div>' +
        '<div class="btns"><a class="btn btn-ghost" href="#/nouveau/' + id + '/fond">💶 ' + (CalcCaisse.total(ev.depart) ? 'Modifier' : 'Définir') + ' le fond de caisse</a><button class="btn-ok" id="go">▶ Lancer la caisse (départ)</button></div>';
      else h += '<a class="btn btn-ok btn-big" href="#/retour/' + id + '" style="margin-bottom:14px">Retour</a><div class="kpis"><div class="kpi"><div class="l">Fond de départ</div><div class="v">' + CalcCaisse.euros(CalcCaisse.total(ev.depart)) + '</div></div></div>';
      if (fin && (CalcCaisse.rempli(ev.carte) || CalcCaisse.rempli(ev.autres) || CalcCaisse.rempli(ev.depenses) || CalcCaisse.rempli(ev.coutProduits))) {
        h += '<div class="card"><h2>Autres montants</h2><div class="muted">' + [['Carte', ev.carte], ['Autres encaissements', ev.autres], ['Éléments', ev.depenses], ['Coût des produits', ev.coutProduits]].filter(x => CalcCaisse.rempli(x[1])).map(x => x[0] + ' : <b class="num">' + CalcCaisse.euros(Number(x[1])) + '</b>').join(' · ') + '</div></div>';
      }
    } else {
      h += '<div class="btns" style="margin:0 0 14px">' + (fin ? '<button class="btn-ghost" id="done">↩ Rouvrir</button>' : '<button class="btn-ok" id="done">✓ Marquer comme fait</button>') + '</div>';
    }
    h += '<div class="card"><h2>Checklist <span class="badge" id="chk-prog"></span></h2><div id="chk"></div><div class="btns" id="chk-more"></div></div>';
    h += '<div class="card"><h2>Documents <span class="badge" id="docs-n"></span></h2><div id="docs"></div>' + (StoreAg.docsDispo() ? '<div class="btns"><button class="btn-ghost btn-sm" id="docadd">＋ Ajouter un document</button><input type="file" id="docin" multiple accept="image/*,application/pdf" hidden></div>' : '') + '</div>';
    if (isEv && !prevu) h += tab('Fond de départ', ev.depart) + (fin ? tab('Caisse au retour', ev.retour) : '');
    else if (isEv) h += tab('Fond de caisse prévu', ev.depart);
    h += '<div class="actions"><a class="btn btn-ghost" href="#/fiche/' + id + '">Modifier les infos</a>' + (isEv && fin ? '<a class="btn btn-ghost" href="#/retour/' + id + '">Modifier le retour</a>' : '') + (isEv && !prevu ? '<a class="btn btn-ghost" href="#/nouveau/' + id + '">Modifier le départ</a>' : '') + '<button class="btn-ghost" id="del" style="color:var(--alerte)">Supprimer</button></div>';
    v.innerHTML = h;

    const chkHost = U.$('#chk'); ev.checklist = ev.checklist || [];
    const more = () => {
      const m = Ag.modeleManquant(ev); const b = U.$('#chk-more');
      b.innerHTML = (m.length && isEv) ? '<button class="btn-ghost btn-sm" id="chk-mod">↻ Ajouter les lignes du modèle (' + m.length + ')</button>' : '';
      if (U.$('#chk-mod')) U.$('#chk-mod').onclick = () => { m.forEach(l => ev.checklist.push({ id: StoreAg.newId(), mid: l.id, txt: l.txt, delai: l.delai, fait: false })); StoreAg.save(ev); cl.draw(); };
    };
    const cl = Ag.checklist(chkHost, { cases: true, date: ev.date, get: () => ev.checklist, save: () => StoreAg.save(ev),
      onDraw: () => { const p = Ag.progression(ev); const b = U.$('#chk-prog'); if (b) { b.textContent = p.total ? p.fait + '/' + p.total : ''; b.className = 'badge ' + (p.total && p.fait === p.total ? 'ok' : ''); } more(); } });

    Ag.docs(ev, U.$('#docs'));
    if (U.$('#docadd')) { U.$('#docadd').onclick = () => U.$('#docin').click(); U.$('#docin').onchange = e => { const f = Array.from(e.target.files); e.target.value = ''; if (f.length) Ag.ajouterDocs(ev, f, U.$('#docs')); }; }

    if (U.$('#go')) U.$('#go').onclick = async () => {
      if (!CalcCaisse.total(ev.depart)) return Caisse.go('#/nouveau/' + id + '/fond');
      if (!(await _U.confirm('Lancer la caisse ?', 'Fond de départ : <b>' + CalcCaisse.euros(CalcCaisse.total(ev.depart)) + "</b>. L'événement passera « en cours ».", 'Lancer'))) return;
      ev.statut = 'en_cours'; StoreAg.save(ev); U.toast('Caisse lancée'); Caisse.go('#/caisse');
    };
    if (U.$('#done')) U.$('#done').onclick = () => { ev.statut = fin ? 'prevu' : 'termine'; StoreAg.save(ev); U.toast(fin ? 'Rouvert' : 'Marqué comme fait'); Caisse.route(); };
    U.$('#del').onclick = async () => {
      if (!(await _U.confirm('Supprimer ?', "Tu pourras l'annuler juste après.", 'Supprimer', true))) return;
      const o = U.clone(ev); ev.supprime = true; StoreAg.save(ev);
      Caisse.go(isEv && !prevu ? '#/caisse' : '#/agenda');
      _U.toast('Supprimé', 'Annuler', () => { StoreAg.save(o); U.toast('Rétabli'); Caisse.go('#/evenement/' + o.id); });
    };
  },

  agenda() {
    const v = Caisse._v; const st = Caisse.ag || (Caisse.ag = { mois: U.today().slice(0, 7), jour: null });
    const Y = +st.mois.slice(0, 4), M = +st.mois.slice(5, 7); const t = U.today();
    Caisse.chargerGestion(); Caisse.chargerPartage();
    const items = Ag.tous().filter(e => e.date && e.date.slice(0, 7) === st.mois).sort((a, b) => (a.date + (a.heure || '')) < (b.date + (b.heure || '')) ? -1 : 1);
    const par = {}; items.forEach(e => (par[e.date] = par[e.date] || []).push(e));
    const nbj = new Date(Y, M, 0).getDate(); const dec = (new Date(Y, M - 1, 1).getDay() + 6) % 7;
    const titre = new Date(Y, M - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
    let g = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map(j => '<div class="cal-h">' + j + '</div>').join('') + '<div></div>'.repeat(dec);
    for (let d = 1; d <= nbj; d++) {
      const s = st.mois + '-' + Ag.pad(d); const l = par[s] || [];
      g += '<button type="button" class="cal-day' + (s === t ? ' today' : '') + (s === st.jour ? ' sel' : '') + '" data-d="' + s + '"><span>' + d + '</span><span class="dots">' +
        l.slice(0, 3).map(e => '<i class="dot ' + KINDS[Ag.kind(e)].cls + (e.statut === 'termine' ? ' fait' : '') + '"></i>').join('') + '</span></button>';
    }
    const liste = st.jour ? (par[st.jour] || []) : items;
    const dateAjout = st.jour || (t.slice(0, 7) === st.mois ? t : st.mois + '-01');
    let h = _agSubnav('agenda') + '<h1 class="view-title">Agenda</h1><div class="btns" style="margin:0 0 12px"><a class="btn btn-cta" href="#/ajout/' + dateAjout + '">＋ Ajouter</a><a class="btn btn-ghost" href="#/modele">' + U.icon('circle-check') + ' Checklist modèle</a><a class="btn btn-ghost" href="#/partages">' + U.icon('link') + ' Partager</a></div>' +
      '<div class="card"><div class="cal-nav"><button type="button" class="btn-ghost btn-sm" id="prev" aria-label="Mois précédent">‹</button><b class="cal-titre">' + titre.charAt(0).toUpperCase() + titre.slice(1) + '</b><button type="button" class="btn-ghost btn-sm" id="next" aria-label="Mois suivant">›</button></div>' +
      '<div class="cal">' + g + '</div><div class="legend" style="margin-top:10px">' + Object.keys(KINDS).map(k => '<span><i class="dot ' + KINDS[k].cls + '"></i>' + KINDS[k].label + '</span>').join('') + '</div></div>';
    h += '<div class="card"><h2>' + (st.jour ? Ag.jour(st.jour) : 'Ce mois-ci') + ' <span class="badge">' + liste.length + '</span>' + (st.jour ? '<button type="button" class="btn-ghost btn-sm" id="tout" style="margin-left:auto">Tout le mois</button>' : '') + '</h2>' +
      (liste.length ? liste.map(e => Ag.ligne(e)).join('') : '<div class="empty">Rien de prévu' + (st.jour ? ' ce jour-là' : ' ce mois-ci') + '.</div>') + '</div>';
    v.innerHTML = h;
    const mois = n => { const d = new Date(Y, M - 1 + n, 1); st.mois = d.getFullYear() + '-' + Ag.pad(d.getMonth() + 1); st.jour = null; Caisse.agenda(); };
    U.$('#prev').onclick = () => mois(-1); U.$('#next').onclick = () => mois(1);
    if (U.$('#tout')) U.$('#tout').onclick = () => { st.jour = null; Caisse.agenda(); };
    v.querySelectorAll('.cal-day').forEach(b => b.onclick = () => { st.jour = st.jour === b.dataset.d ? null : b.dataset.d; Caisse.agenda(); });
  },

  ajout(date) { Caisse.fiche(null, date); },
  fiche(id, date) {
    const v = Caisse._v; Caisse.editing = true;
    const base = id ? StoreAg.get(id) : null;
    if (id && (!base || base.supprime)) return Caisse.go('#/agenda');
    const d = base ? { kind: Ag.kind(base), nom: base.nom || '', date: base.date || U.today(), heure: base.heure || '', type: base.type || 'petit', partenaire: base.partenaire || '', lieu: base.lieu || '', adresse: base.adresse || '', lien: base.lien || '',
      km: CalcCaisse.rempli(base.km) ? String(base.km).replace('.', ',') : '', emplacement: _U.inputEuros(base.emplacement), notes: base.notes || '' }
      : { kind: 'evenement', nom: '', date: date || U.today(), heure: '', type: 'petit', partenaire: '', lieu: '', adresse: '', lien: '', km: '', emplacement: '', notes: '' };
    /* Nouvel événement au nom connu : km et emplacement repris, sans jamais écraser ce qui a été tapé à la main */
    let repris = { km: '', emplacement: '' };
    const reprendre = () => {
      if (base || d.kind !== 'evenement') return;
      const h = Ag.habitude(d.nom), mis = [];
      [['km', '#f-km', 'km'], ['emplacement', '#f-emp', 'emplacement']].forEach(([k, sel, lib]) => {
        if (String(d[k]) !== '' && d[k] !== repris[k]) return;
        if (d[k] === h[k]) return;
        d[k] = repris[k] = h[k]; const i = U.$(sel); if (i) i.value = h[k]; if (h[k] !== '') mis.push(lib);
      });
      if (mis.length) U.toast('Repris de la dernière fois : ' + mis.join(' et ') + '.');
    };
    const draw = () => {
      const isEv = d.kind === 'evenement';
      v.innerHTML = '<a class="muted" href="' + (base ? '#/evenement/' + id : '#/agenda') + '">← Annuler</a><h1 class="view-title" style="margin-top:6px">' + (base ? 'Modifier' : 'Nouveau rendez-vous') + '</h1><div class="card">' +
        (base ? '' : '<div class="fg"><label>Type</label><div class="seg kinds" id="f-kind">' + Object.keys(KINDS).filter(k => k !== 'bloque').map(k => '<button type="button" class="btn-ghost' + (d.kind === k ? ' active' : '') + '" data-k="' + k + '">' + U.icon(KINDS[k].ico) + ' ' + KINDS[k].label + '</button>').join('') + '</div></div>') +
        '<div class="fg"><label for="f-nom">Nom</label><input id="f-nom" value="' + U.esc(d.nom) + '" placeholder="' + (isEv ? 'Ex. Marché de printemps' : d.kind === 'livraison' ? 'Ex. Commande click & collect' : 'Ex. Envoyer le devis') + '" autocomplete="off"><div class="err" id="nomerr"></div></div>' +
        '<div class="frow"><div class="fg"><label for="f-date">Date</label><input type="date" id="f-date" value="' + U.esc(d.date) + '"></div><div class="fg"><label for="f-heure">Heure</label><input type="time" id="f-heure" value="' + U.esc(d.heure) + '"></div></div>' +
        (isEv ? '<div class="fg"><label>Type d\'événement</label><div class="seg" id="f-type">' + Object.keys(TYPES).map(k => '<button type="button" class="btn-ghost' + (d.type === k ? ' active' : '') + '" data-t="' + k + '">' + TYPES[k] + '</button>').join('') + '</div></div>' : '') +
        '<div class="fg"><label for="f-part">Partenaire</label><input id="f-part" value="' + U.esc(d.partenaire) + '" placeholder="Facultatif" autocomplete="off"><div class="btns" id="f-partchips"></div></div>' +
        '<div class="fg"><label for="f-lieu">' + (d.kind === 'livraison' ? 'Livré à' : 'Lieu') + '</label><input id="f-lieu" value="' + U.esc(d.lieu) + '" placeholder="Facultatif" autocomplete="off"></div>' +
        '<div class="fg"><label for="f-adresse">Adresse ' + _U.tip('Sert à créer les boutons Waze et Google Maps sur la fiche.') + '</label><input id="f-adresse" value="' + U.esc(d.adresse) + '" placeholder="Facultatif" autocomplete="off"></div>' +
        '<div class="fg"><label for="f-lien">Lien Waze ou Google Maps</label><input id="f-lien" type="url" value="' + U.esc(d.lien) + '" placeholder="Facultatif" autocomplete="off"><div class="err" id="lienerr"></div></div>' +
        '<div class="frow"><div class="fg"><label for="f-km">Km aller-retour</label><input id="f-km" inputmode="decimal" value="' + U.esc(d.km) + '" placeholder="0" autocomplete="off"></div>' +
        (isEv ? '<div class="fg"><label for="f-emp">Emplacement (€)</label><input id="f-emp" inputmode="decimal" value="' + U.esc(d.emplacement) + '" placeholder="0,00" autocomplete="off"></div>' : '') + '</div>' +
        '<div class="fg" style="margin-bottom:0"><label for="f-notes">Notes</label><textarea id="f-notes" rows="3" placeholder="Facultatif">' + U.esc(d.notes) + '</textarea></div></div>' +
        '<div class="actions"><a class="btn btn-ghost" href="' + (base ? '#/evenement/' + id : '#/agenda') + '">Annuler</a><button class="btn-ok" id="ok">Enregistrer</button></div>';
      const bind = (sel, key) => { U.$(sel).oninput = e => { d[key] = e.target.value; }; };
      bind('#f-nom', 'nom'); bind('#f-date', 'date'); bind('#f-heure', 'heure'); bind('#f-lieu', 'lieu'); bind('#f-part', 'partenaire'); bind('#f-adresse', 'adresse'); bind('#f-lien', 'lien'); bind('#f-km', 'km'); bind('#f-notes', 'notes');
      if (U.$('#f-emp')) bind('#f-emp', 'emplacement');
      Caisse.chargerGestion();
      Ag.combo(U.$('#f-nom'), () => Ag.noms(d.kind || 'evenement'), nom => { d.nom = nom; reprendre(); });
      U.$('#f-nom').addEventListener('change', reprendre);
      const chips = () => { const q = d.partenaire.trim().toLowerCase(); const l = Ag.partenaires().filter(p => p.toLowerCase() !== q && (!q || p.toLowerCase().indexOf(q) >= 0)).slice(0, 6);
        U.$('#f-partchips').innerHTML = l.map(p => '<button type="button" class="btn-ghost btn-sm" data-p="' + U.esc(p) + '">' + U.esc(p) + '</button>').join(''); };
      chips(); U.$('#f-part').addEventListener('input', chips);
      U.$('#f-partchips').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; d.partenaire = b.dataset.p; U.$('#f-part').value = d.partenaire; chips(); };
      if (U.$('#f-kind')) U.$('#f-kind').onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; d.kind = b.dataset.k; draw(); };
      if (U.$('#f-type')) U.$('#f-type').onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; d.type = b.dataset.t; document.querySelectorAll('#f-type button').forEach(x => x.classList.toggle('active', x === b)); };
      U.$('#ok').onclick = () => {
        U.$('#nomerr').textContent = ''; U.$('#lienerr').textContent = '';
        if (!d.nom.trim()) { U.$('#nomerr').textContent = 'Donne un nom.'; U.$('#f-nom').focus(); return; }
        if (!d.date) { U.$('#f-date').focus(); return; }
        if (d.lien.trim() && !Ag.urlOk(d.lien.trim())) { U.$('#lienerr').textContent = 'Le lien doit commencer par http:// ou https://'; U.$('#f-lien').focus(); return; }
        const km = String(d.km).replace(',', '.').trim();
        const ev = base || { id: StoreAg.newId(), kind: d.kind, statut: 'prevu' };
        Object.assign(ev, { nom: d.nom.trim(), date: d.date, heure: d.heure, partenaire: d.partenaire.trim(), lieu: d.lieu.trim(), adresse: d.adresse.trim(), lien: d.lien.trim(), km: km !== '' && Number.isFinite(Number(km)) ? Number(km) : '', notes: d.notes.trim() });
        if (ev.kind === 'evenement') { ev.type = d.type; ev.emplacement = CalcCaisse.parseEuros(d.emplacement); if (!ev.depart) ev.depart = {}; }
        if (!base) ev.checklist = ev.kind === 'evenement' ? Ag.copieModele() : [];
        Caisse.editing = false;
        StoreAg.save(ev); U.toast(base ? 'Modifications enregistrées' : 'Ajouté à l\'agenda');
        if (!base && Caisse.ag) { Caisse.ag.mois = ev.date.slice(0, 7); Caisse.ag.jour = ev.date; }
        Caisse.go('#/evenement/' + ev.id);
      };
    };
    draw();
  },

  modele() {
    const v = Caisse._v; const items = U.clone(Ag.modele());
    const al = Object.assign({ actif: false, emails: [] }, StoreAg.reglage('alertes') || {});
    if (!Array.isArray(al.emails)) al.emails = [];
    if (al.email) { if (al.emails.indexOf(al.email) < 0) al.emails.push(al.email); delete al.email; }
    v.innerHTML = '<a class="muted" href="#/agenda">← Agenda</a><h1 class="view-title" style="margin-top:6px">Checklist modèle</h1>' +
      '<p class="muted" style="margin-bottom:12px">Ces lignes sont copiées dans chaque nouvel événement. Le rappel (J-1, J-3…) dit combien de jours avant la ligne remonte dans « À faire ».</p>' +
      '<div class="card"><h2>Lignes du modèle</h2><div id="chk"></div></div>' +
      '<div class="card"><h2>🔔 Alerte par e-mail ' + _U.tip('Chaque matin, un e-mail liste les choses à faire du jour. Rien n\'est envoyé s\'il n\'y a rien à faire.') + '</h2>' +
      '<div class="fg"><label>Alerte</label><div class="seg" id="al-on"><button type="button" class="btn-ghost' + (al.actif ? ' active' : '') + '" data-v="1">Activée</button><button type="button" class="btn-ghost' + (!al.actif ? ' active' : '') + '" data-v="0">Désactivée</button></div></div>' +
      '<div class="fg"><label>Adresses qui reçoivent l\'alerte</label><div id="al-list"></div>' +
      '<div class="chk-add"><input id="al-mail" type="email" placeholder="ton.adresse@exemple.fr" autocomplete="off"><button type="button" class="btn-cta btn-sm" id="al-add">＋</button></div><div class="err" id="al-err"></div></div></div>';
    Ag.checklist(U.$('#chk'), { cases: false, get: () => items, save: () => StoreAg.saveReglage('checklist_modele', { items: items }) });
    const sauve = () => { StoreAg.saveReglage('alertes', al); };
    const liste = () => { U.$('#al-list').innerHTML = al.emails.length ? al.emails.map((m, i) => '<div class="chk-row"><span class="chk-label">' + U.esc(m) + '</span><button type="button" class="chk-del" data-i="' + i + '" aria-label="Retirer">✕</button></div>').join('') : '<div class="muted" style="margin-bottom:6px">Aucune adresse pour l\'instant.</div>'; };
    liste();
    U.$('#al-list').onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; al.emails.splice(+b.dataset.i, 1); sauve(); liste(); };
    const ajouter = () => {
      const i = U.$('#al-mail'); const m = i.value.trim().toLowerCase(); U.$('#al-err').textContent = ''; if (!m) { i.focus(); return; }
      if (!/^\S+@\S+\.\S+$/.test(m)) { U.$('#al-err').textContent = 'Adresse e-mail invalide.'; return; }
      if (al.emails.indexOf(m) < 0) al.emails.push(m); i.value = ''; sauve(); liste(); i.focus();
    };
    U.$('#al-add').onclick = ajouter; U.$('#al-mail').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ajouter(); } };
    U.$('#al-on').onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; al.actif = b.dataset.v === '1'; document.querySelectorAll('#al-on button').forEach(x => x.classList.toggle('active', x === b)); sauve(); };
  }
});
