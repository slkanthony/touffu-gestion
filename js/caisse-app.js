/* Module Agenda/Caisse pour Touffu Gestion — portage de Touffu Caisse.
   Contient : _U (compat U), TYPES, Grid, Draft, kpisHtml, Caisse (ecrans caisse+calculette+historique). */

// --- Adaptateur de l'API U de Touffu Caisse vers celle de Touffu Gestion ---
const _U = {
  ls(k, v) {
    if (v === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
    if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v));
  },
  inputEuros(c) { return (CalcCaisse.rempli(c) ? (Math.round(Number(c)) / 100).toFixed(2).replace('.', ',') : ''); },
  tip(t) { return '<span class="muted help">' + t + '</span>'; },
  shortDate(s) { return s ? new Date(s + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : ''; },
  fmtDate(s) { return s ? new Date(s + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : ''; },
  modal(title, bodyHtml, actions) {
    const extra = (actions || []).map(a => ({ label: a.label, cls: a.cls || 'btn-ghost', onclick: a.fn || (() => {}) }));
    U.modal({ title: title, body: bodyHtml, hideOk: true, extraButtons: extra });
  },
  /* 2026-12-09 : titre et libellé du bouton transmis (avant : perdus → « Confirmer » sans titre) ; le message est du HTML déjà échappé par l'appelant. */
  confirm(titre, msg, okLabel, danger) {
    return U.ask({ title: titre || 'Confirmer', html: '<p style="margin:0;line-height:1.5;">' + (msg || '') + '</p>', okLabel: okLabel || 'Valider', cancelLabel: 'Annuler', danger: !!danger });
  },
  alert(titre, msg) {
    if (msg === undefined) return U.alert(titre);
    return U.ask({ title: titre, html: '<p style="margin:0;line-height:1.5;">' + msg + '</p>', okLabel: 'OK', cancelLabel: '' });
  },
  /* Toast avec bouton « Annuler » qui rappelle undoFn (6 s). L'agenda n'est pas dans le journal de Gestion : l'annulation se fait en mémoire. */
  _undo: null,
  toast(msg, undoLabel, undoFn) {
    if (!undoFn) { U.toast(msg); return; }
    const t = document.getElementById('toast'); if (!t) return;
    _U._undo = undoFn;
    t.innerHTML = '<span>' + U.esc(msg) + '</span><button class="btn-ghost btn-sm toast-undo" onclick="_U._doUndo()">↺ ' + U.esc(undoLabel || 'Annuler') + '</button>';
    t.classList.remove('err'); t.classList.add('show');
    clearTimeout(U._tt); U._tt = setTimeout(() => { t.classList.remove('show'); _U._undo = null; }, 6000);
  },
  _doUndo() {
    const f = _U._undo; _U._undo = null;
    const t = document.getElementById('toast'); if (t) t.classList.remove('show'); clearTimeout(U._tt);
    if (f) f();
  }
};

const _$ = (s, r) => (r || document).querySelector(s);
if (!U.$) U.$ = s => document.querySelector(s);
if (!U.clone) U.clone = x => JSON.parse(JSON.stringify(x));
const _agSubnav = active => '<div class="seg scroll" style="margin-bottom:20px;max-width:100%"><a href="#/accueil"' + (active==='accueil' ? ' class="on"' : '') + ' style="text-decoration:none">' + U.icon('house') + ' Accueil</a><a href="#/agenda"' + (active==='agenda' ? ' class="on"' : '') + ' style="text-decoration:none">' + U.icon('calendar') + ' Agenda</a><a href="#/caisse"' + (active==='caisse' ? ' class="on"' : '') + ' style="text-decoration:none">' + U.icon('euro') + ' Caisse</a><a href="#/calculette"' + (active==='calculette' ? ' class="on"' : '') + ' style="text-decoration:none">' + U.icon('calculator') + ' Calculette</a><a href="#/historique"' + (active==='historique' ? ' class="on"' : '') + ' style="text-decoration:none">' + U.icon('trending-up') + ' Historique</a><a href="#/partages"' + (active==='partages' ? ' class="on"' : '') + ' style="text-decoration:none">' + U.icon('link') + ' Partager</a></div>';

const TYPES = { petit: 'Petit marché', grand: 'Grand marché', autre: 'Autre' };

const Grid = {
  hidden() { return false; },
  html(counts, editHide) {
    const bills = CalcCaisse.DENOMS.filter(d => d.kind === 'billet');
    const coins = CalcCaisse.DENOMS.filter(d => d.kind === 'piece');
    const row = d => {
      const q = CalcCaisse.qte(counts && counts[d.v]);
      if (editHide && editHide[d.v]) return '';
      return '<div class="denom-row" data-v="' + d.v + '">' +
        '<span class="denom-label">' + d.label + '</span>' +
        '<div class="denom-ctrl">' +
        '<button type="button" class="btn-ghost denom-btn denom-minus" data-v="' + d.v + '" aria-label="Moins">−</button>' +
        '<input type="text" inputmode="numeric" value="' + (q || '') + '" placeholder="0" aria-label="' + d.label + '" data-v="' + d.v + '" class="denom-input">' +
        '<button type="button" class="btn-cta denom-btn denom-plus" data-v="' + d.v + '" aria-label="Plus">+</button>' +
        '</div>' +
        '<span class="denom-total">' + (q ? CalcCaisse.euros(d.v * q) : '') + '</span></div>';
    };
    return '<div class="denom-section"><div class="denom-section-title">Billets</div>' + bills.map(row).join('') + '</div>' +
      '<div class="denom-section"><div class="denom-section-title">Pièces</div>' + coins.map(row).join('') + '</div>';
  },
  bind(host, counts, onChange) {
    const refresh = (v, q) => {
      const row = host.querySelector('.denom-row[data-v="' + v + '"]');
      const tot = row && row.querySelector('.denom-total');
      if (tot) tot.textContent = q ? CalcCaisse.euros(v * q) : '';
    };
    host.querySelectorAll('.denom-input').forEach(inp => {
      const upd = () => {
        const v = Number(inp.dataset.v);
        const q = Math.max(0, Math.floor(Number(inp.value.replace(/\D/g, ''))) || 0);
        counts[v] = q || undefined;
        if (!q) delete counts[v];
        refresh(v, q);
        if (onChange) onChange(counts);
      };
      inp.addEventListener('input', upd);
      inp.addEventListener('change', upd);
    });
    host.querySelectorAll('.denom-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const v = Number(btn.dataset.v);
        const inp = host.querySelector('.denom-input[data-v="' + v + '"]');
        if (!inp) return;
        const delta = btn.classList.contains('denom-plus') ? 1 : -1;
        const q = Math.max(0, (parseInt(inp.value || '0') || 0) + delta);
        inp.value = q || '';
        counts[v] = q || undefined;
        if (!q) delete counts[v];
        refresh(v, q);
        if (onChange) onChange(counts);
      });
    });
  }
};

const Draft = {
  get(k) { return _U.ls('caisse.draft.' + k); },
  set(k, v) { _U.ls('caisse.draft.' + k, v); },
  clear(k) { localStorage.removeItem('caisse.draft.' + k); }
};

function kpisHtml(r, ev) {
  let h = '<div class="kpis">';
  h += '<div class="kpi"><div class="l">Espèces encaissées</div><div class="v ' + (r.ecart ? 'warn' : 'ok') + '">' + CalcCaisse.euros(r.recetteEspeces) + '</div></div>';
  if (r.ecart) h += '<div class="kpi"><div class="l">Écart (manque)</div><div class="v bad">' + CalcCaisse.euros(r.ecart) + '</div></div>';
  if (r.recetteTotale !== null) h += '<div class="kpi"><div class="l">Recette totale</div><div class="v">' + CalcCaisse.euros(r.recetteTotale) + '</div></div>';
  if (r.benefice !== null) h += '<div class="kpi"><div class="l">Bénéfice' + (r.beneficeAvecCout ? '' : ' (sans coût)') + '</div><div class="v ok">' + CalcCaisse.euros(r.benefice) + '</div></div>';
  h += '</div>';
  return h;
}

const Caisse = {
  editing: false, _v: null, ag: null,
  gestion: { jours: null, err: '', charge: false, fait: false },
  partage: { liste: [], demandes: [], charge: false, fait: false, t: 0, err: '' },
  _prochOuvert: false,

  go(h) {
    const path = (h || '').replace(/^#\/?/, '');
    if (location.hash.replace(/^#\/?/, '') === path) { App._onHashChange(); return; }
    location.hash = '/' + path;
  },
  route() { App._onHashChange(); },

  /* Ventes d'événement de Touffu Gestion, regroupées par jour (2026-12-09) : depuis la fusion, elles sont dans la même appli → lues directement
     dans Store.state.sales (avant : fonction agenda_resume() du projet Gestion, appelée depuis l'ancien projet Agenda ; laissée vide à la fusion).
     Même forme qu'avant : { date, nom, ca, especes, cout, frais, frais_carte, sans_cout }, en euros. Recalculé à chaque affichage (rapide).
     Profils lecture seule / équipe : rien (coûts et marges masqués pour eux). */
  chargerGestion() {
    const g = this.gestion;
    g.charge = false; g.fait = true; g.err = '';
    if (typeof App !== 'undefined' && (App.isViewer || App.isTeam)) { g.jours = []; return; }
    const map = {};
    (Store.state.sales || []).forEach(s => {
      if (!s || s.cancelled || !Ventes._isEventSale(s)) return;
      const d = U.dayKey(s.ts), p = Pricing.saleProfit(s);
      const j = map[d] || (map[d] = { date: d, nom: '', ca: 0, especes: 0, cout: 0, frais: 0, frais_carte: 0, sans_cout: 0 });
      j.ca += p.ca; if (s.payment === 'cash') j.especes += p.ca;
      j.cout += p.cogs; j.frais += p.eventFee; j.frais_carte += p.fee;
      j.sans_cout += (s.items || []).filter(i => i.kind !== 'C' && !(U.num(i.cost) > 0)).length;
      if (!j.nom && s.eventName) j.nom = s.eventName;
    });
    g.jours = Object.keys(map).sort().map(k => map[k]);
  },

  // --- ECRAN CAISSE : liste des événements ---
  caisse() {
    const v = Caisse._v; if (!v) return;
    Caisse.chargerGestion();
    const list = StoreAg.caisses().sort((a, b) => {
      const ad = a.date || '', bd = b.date || '';
      if (ad !== bd) return ad < bd ? 1 : -1;
      return (a.nom || '').localeCompare(b.nom || '', 'fr');
    });
    const enCours = list.filter(e => e.statut === 'en_cours');
    const prevus = StoreAg.actifs().filter(e => (!e.kind || e.kind === 'evenement') && e.statut === 'prevu')
      .sort((a, b) => (a.date || '') < (b.date || '') ? -1 : 1).slice(0, 3);
    const passés = list.filter(e => e.statut === 'termine').slice(0, 10);
    let h = _agSubnav('caisse') + '<h1 class="view-title">Caisse</h1>';
    if (enCours.length) {
      h += '<div class="card"><h2>▶ En cours</h2>' + enCours.map(e => this._ligneCaisse(e)).join('') + '</div>';
    }
    if (prevus.length) {
      h += '<div class="card"><h2>Prévus</h2>' + prevus.map(e => this._ligneCaisse(e)).join('') + '</div>';
    }
    h += '<div class="btns"><a class="btn btn-cta" href="#/ajout/' + U.today() + '">＋ Nouvel événement</a></div>';   // Agenda / Calculette / Historique : déjà dans les onglets au-dessus (2026-12-09)
    if (passés.length) {
      h += '<div class="card"><h2>Récents</h2>' + passés.map(e => this._ligneCaisse(e)).join('') + '</div>';
    }
    if (!enCours.length && !prevus.length && !passés.length) h += '<div class="card"><div class="empty">Aucun événement pour l’instant. <a href="#/ajout/' + U.today() + '">En ajouter un</a>.</div></div>';
    v.innerHTML = h;
  },
  _ligneCaisse(e) {
    const statuts = { prevu: ['', 'Prévu'], en_cours: ['warn', 'En cours'], termine: ['ok', 'Terminé'] };
    const st = statuts[e.statut] || ['', e.statut];
    return '<a class="row-link ag-row" href="#/evenement/' + e.id + '"><div class="info"><div class="name">' + U.esc(e.nom) + '</div><div class="meta">' + (e.date ? _U.fmtDate(e.date) : '') + (e.lieu ? ' · ' + U.esc(e.lieu) : '') + '</div></div><span class="badge ' + st[0] + '">' + st[1] + '</span></a>';
  },

  // --- NOUVEAU ÉVÉNEMENT : 2 étapes ---
  nouveau(id, etape) {
    const v = Caisse._v; if (!v) return;
    const ev = StoreAg.get(id); if (!ev) return this.go('#/caisse');
    etape = etape || 'fond';
    Caisse.editing = true;
    const isRetour = etape === 'retour';
    const counts = isRetour ? (ev.retour || {}) : (ev.depart || {});
    const titre = isRetour ? 'Retour (caisse finale)' : 'Fond de caisse';
    const back = isRetour ? '#/evenement/' + id : '#/evenement/' + id;
    const draw = () => {
      const tot = CalcCaisse.total(counts);
      v.innerHTML = '<a class="muted" href="' + back + '">← Annuler</a><h1 class="view-title" style="margin-top:6px">' + U.esc(ev.nom) + ' — ' + titre + '</h1>' +
        '<p class="num kpi-total">' + CalcCaisse.euros(tot) + '</p>' +
        '<div id="grid">' + Grid.html(counts) + '</div>' +
        '<div class="actions"><a class="btn btn-ghost" href="' + back + '">Annuler</a><button class="btn-ok" id="ok">Enregistrer</button></div>';
      Grid.bind(v.querySelector('#grid'), counts, () => {
        const t = v.querySelector('.kpi-total'); if (t) t.textContent = CalcCaisse.euros(CalcCaisse.total(counts));
      });
    };
    draw();
    v.addEventListener('click', e => {
      if (!e.target.matches('#ok')) return;
      if (etape === 'fond') ev.depart = Object.assign({}, counts);
      else ev.retour = Object.assign({}, counts);
      Caisse.editing = false;
      StoreAg.save(ev);
      _U.toast(isRetour ? 'Retour enregistré' : 'Fond de caisse enregistré');
      this.go('#/evenement/' + id);
    }, { once: true });
  },

  // --- RETOUR : saisie du contenu de caisse au retour ---
  retour(id) { this.nouveau(id, 'retour'); },

  // --- CALCULETTE ---
  calculette() {
    const v = Caisse._v; if (!v) return;
    const counts = Draft.get('calculette') || {};
    const hidden = Draft.get('calculette-hide') || {};
    const draw = () => {
      v.innerHTML = _agSubnav('calculette') + '<h1 class="view-title">Calculette</h1>' +
        '<div class="card"><div id="grid">' + Grid.html(counts, hidden) + '</div>' +
        '<div class="denom-row" style="border-top:2px solid var(--card-border);margin-top:4px">' +
        '<span class="denom-label" style="font-weight:700">TOTAL</span><span class="denom-ctrl" style="flex:1"></span>' +
        '<span class="denom-total" id="calc-tot" style="font-size:1.1rem;font-weight:700;color:var(--texte)">' + CalcCaisse.euros(CalcCaisse.total(counts)) + '</span>' +
        '</div></div>' +
        '<div class="btns"><button class="btn-ghost btn-sm" id="choisir">' + U.icon('eye') + ' Choisir les coupures</button>' +
        '<button class="btn-ghost" id="reset">Remettre à zéro</button></div>';
      Grid.bind(v.querySelector('#grid'), counts, () => {
        Draft.set('calculette', counts);
        const t = v.querySelector('#calc-tot'); if (t) t.textContent = CalcCaisse.euros(CalcCaisse.total(counts));
      });
      v.querySelector('#reset').onclick = () => {
        CalcCaisse.DENOMS.forEach(d => { delete counts[d.v]; });
        Draft.clear('calculette'); draw();
      };
      v.querySelector('#choisir').onclick = () => {
        const body = '<p class="muted" style="margin-bottom:12px">Cochez les coupures à afficher dans la calculette.</p>' +
          CalcCaisse.DENOMS.map(d => '<div style="display:flex;align-items:center;gap:8px;padding:5px 0">' +
            '<label style="display:flex;align-items:center;gap:8px;cursor:pointer;width:100%">' +
            '<input type="checkbox" data-v="' + d.v + '" ' + (hidden[d.v] ? '' : 'checked') + ' style="width:18px;height:18px">' +
            d.label + '</label></div>').join('');
        U.modal({ title: 'Choisir les coupures', body, hideOk: true, extraButtons: [
          { label: 'Enregistrer', cls: 'btn-cta', onclick: () => {
            document.querySelectorAll('#modalBg [data-v]').forEach(cb => {
              if (!cb.checked) hidden[Number(cb.dataset.v)] = true;
              else delete hidden[Number(cb.dataset.v)];
            });
            Draft.set('calculette-hide', hidden);
            U.closeModal(); draw();
          }}
        ]});
      };
    };
    draw();
  },

  // --- HISTORIQUE ---
  filtrer(list) {
    const f = Caisse._filtres || (Caisse._filtres = { type: '', partenaire: '' });
    return list.filter(e => {
      if (f.type && e.type !== f.type) return false;
      if (f.partenaire && (e.partenaire || '').toLowerCase().indexOf(f.partenaire.toLowerCase()) < 0) return false;
      return true;
    });
  },
  historique() {
    const v = Caisse._v; if (!v) return;
    const list = StoreAg.caisses().filter(e => e.statut === 'termine')
      .sort((a, b) => (a.date || '') < (b.date || '') ? 1 : -1);
    const f = Caisse._filtres || (Caisse._filtres = { type: '', partenaire: '' });
    const partenaires = [...new Set(list.map(e => e.partenaire || '').filter(Boolean))].sort();
    let h = _agSubnav('historique') + '<h1 class="view-title">Historique</h1>' +
      '<div class="card"><div class="frow">' +
      '<div class="fg"><label>Type</label><select id="f-type"><option value="">Tous</option>' + Object.keys(TYPES).map(k => '<option value="' + k + '"' + (f.type === k ? ' selected' : '') + '>' + TYPES[k] + '</option>').join('') + '</select></div>' +
      '<div class="fg"><label>Partenaire</label><select id="f-part"><option value="">Tous</option>' + partenaires.map(p => '<option value="' + U.esc(p) + '"' + (f.partenaire === p ? ' selected' : '') + '>' + U.esc(p) + '</option>').join('') + '</select></div>' +
      '</div></div>';
    const filtered = this.filtrer(list);
    if (!filtered.length) { h += '<div class="card"><div class="empty">Aucun résultat.</div></div>'; }
    else {
      h += this.chart(filtered);
      h += '<div class="card"><div class="btns" style="margin:0 0 8px"><button class="btn-ghost btn-sm" id="csv">Télécharger CSV</button></div>';
      h += filtered.map(e => {
        const r = CalcCaisse.resultat(e);
        return '<a class="row-link ag-row" href="#/evenement/' + e.id + '"><div class="info"><div class="name">' + U.esc(e.nom) + '</div><div class="meta">' + (e.date ? _U.shortDate(e.date) : '') + (e.partenaire ? ' · ' + U.esc(e.partenaire) : '') + '</div></div>' +
          '<div class="text-right"><div class="num">' + CalcCaisse.euros(r.recetteEspeces) + '</div>' + (r.benefice !== null ? '<div class="muted num" style="font-size:.8rem">' + CalcCaisse.euros(r.benefice) + '</div>' : '') + '</div></a>';
      }).join('');
      h += '</div>';
    }
    v.innerHTML = h;
    _$('#f-type', v).onchange = e => { f.type = e.target.value; this.historique(); };
    _$('#f-part', v).onchange = e => { f.partenaire = e.target.value; this.historique(); };
    if (_$('#csv', v)) _$('#csv', v).onclick = () => this.exportCsv(filtered);
  },

  chart(list) {
    if (list.length < 2) return '';
    const sorted = list.slice().sort((a, b) => (a.date || '') < (b.date || '') ? -1 : 1).slice(-12);
    const vals = sorted.map(e => CalcCaisse.resultat(e).recetteEspeces);
    const max = Math.max(...vals, 1);
    const W = 320, H = 100, PAD = 4;
    const bw = Math.floor((W - PAD * (sorted.length + 1)) / sorted.length);
    let bars = '';
    sorted.forEach((e, i) => {
      const h = Math.max(2, Math.round((vals[i] / max) * (H - 20)));
      const x = PAD + i * (bw + PAD);
      const y = H - h - 16;
      bars += '<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + h + '" rx="2" fill="var(--caramel)" opacity=".8"/>';
      if (sorted.length <= 6) bars += '<text x="' + (x + bw / 2) + '" y="' + (H - 2) + '" text-anchor="middle" font-size="9" fill="var(--gris)">' + _U.shortDate(e.date) + '</text>';
    });
    return '<div class="card"><svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:80px">' + bars + '</svg></div>';
  },

  exportCsv(liste) {
    const header = 'Date,Nom,Partenaire,Espèces,Recette totale,Bénéfice,' + CalcCaisse.DENOMS.map(d => d.label).join(',');
    const rows = liste.map(e => {
      const r = CalcCaisse.resultat(e);
      const f = v => v !== null && v !== undefined ? (v / 100).toFixed(2).replace('.', ',') : '';
      return [e.date || '', e.nom || '', e.partenaire || '', f(r.recetteEspeces), f(r.recetteTotale), f(r.benefice), ...CalcCaisse.DENOMS.map(d => CalcCaisse.qte((e.retour || {})[d.v]))].join(';');
    });
    const csv = '﻿' + header + '\n' + rows.join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'touffu-caisse-' + U.today() + '.csv'; a.click();
  },

  // --- ROUTEURS (appelés par App.renderers) ---
  renderAgenda() {
    this._v = document.getElementById('main');
    const path = location.hash.replace(/^#\/?/, '');
    const parts = path.split('/');
    const sub = parts[0], p1 = parts[1], p2 = parts[2];
    if (sub === 'evenement' && p1) return this.detail(p1);
    if (sub === 'fiche' && p1) return this.fiche(p1);
    if (sub === 'ajout') return this.ajout(p1 || U.today());
    if (sub === 'modele') return this.modele();
    if (sub === 'nouveau' && p1) return this.nouveau(p1, p2);
    if (sub === 'retour' && p1) return this.retour(p1);
    return this.agenda();
  },
  renderCaisse() { this._v = document.getElementById('main'); this.caisse(); },
  renderCalculette() { this._v = document.getElementById('main'); this.calculette(); },
  renderHistorique() { this._v = document.getElementById('main'); this.historique(); },
  renderPartages() { this._v = document.getElementById('main'); this.partages(); }
};
