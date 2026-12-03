/* Accueil (vue long terme) : calendrier de l'année, statistiques par partenaire.
   Portage de touffu-caisse/js/accueil.js dans touffu-gestion.
   Dépend de : caisse-app.js (Caisse, _U, TYPES, CalcCaisse), store-agenda.js (StoreAg), agenda-ev.js (Ag, KINDS) */

Object.assign(Caisse, {
  an: null,
  statTout: false,

  accueil() {
    Caisse._v = document.getElementById('main');
    const v = Caisse._v; const t = U.today();
    const an = Caisse.an || (Caisse.an = +t.slice(0, 4));
    let h = _agSubnav('accueil') + '<h1 class="view-title">Tableau de bord agenda</h1>';
    if (StoreAg.status === 'local') h += '<div class="banner">Mode local : les données restent sur cet appareil (pas de synchronisation).</div>';
    h += '<div class="btns" style="margin:0 0 14px"><a class="btn btn-cta" href="#/ajout/' + t + '">＋ Ajouter à l\'agenda</a><a class="btn btn-ghost" href="#/caisse">' + U.icon('euro') + ' Caisse</a></div>';
    h += Ag.alertesHtml() + Caisse.calAnnee(an) + Ag.prochainsHtml() + Caisse.stats(an);
    v.innerHTML = h;
    const pd = v.querySelector('#prochDet'); if (pd) pd.ontoggle = () => { Caisse._prochOuvert = pd.open; };
    Ag.bindAlertes(v);
    v.querySelectorAll('.md[data-d]').forEach(b => b.onclick = () => { Caisse.ag = { mois: b.dataset.d.slice(0, 7), jour: b.dataset.d }; Caisse.go('#/agenda'); });
    v.querySelectorAll('[data-an]').forEach(b => b.onclick = () => { Caisse.an = an + (+b.dataset.an); Caisse.accueil(); });
    v.querySelectorAll('[data-tout]').forEach(b => b.onclick = () => { Caisse.statTout = b.dataset.tout === '1'; Caisse.accueil(); });
    Caisse.chargerGestion(); Caisse.chargerPartage();
  },

  calAnnee(an) {
    const t = U.today(); const par = {};
    Ag.tous().forEach(e => { if (e.date && e.date.slice(0, 4) === String(an)) (par[e.date] = par[e.date] || []).push(Ag.kind(e)); });
    const COUL = { evenement: 'var(--caramel)', livraison: 'var(--ok)', echeance: 'var(--alerte)' };
    const fond = l => { const k = Object.keys(COUL).filter(x => l.indexOf(x) >= 0), p = 100 / k.length;
      return k.length < 2 ? '' : ' style="background:linear-gradient(135deg,' + k.map((x, i) => COUL[x] + ' ' + (i * p) + '% ' + ((i + 1) * p) + '%').join(',') + ')"'; };
    let h = '<div class="card"><div class="cal-nav"><button type="button" class="btn-ghost btn-sm" data-an="-1" aria-label="Année précédente">‹</button><b class="cal-titre">' + an + '</b><button type="button" class="btn-ghost btn-sm" data-an="1" aria-label="Année suivante">›</button></div><div class="year">';
    for (let m = 1; m <= 12; m++) {
      const nbj = new Date(an, m, 0).getDate(); const dec = (new Date(an, m - 1, 1).getDay() + 6) % 7;
      const nom = new Date(an, m - 1, 1).toLocaleDateString('fr-FR', { month: 'long' });
      let g = '<div></div>'.repeat(dec);
      for (let d = 1; d <= nbj; d++) {
        const s = an + '-' + Ag.pad(m) + '-' + Ag.pad(d); const l = par[s];
        g += '<button type="button" class="md' + (l ? ' ' + (new Set(l).size > 1 ? 'k-multi' : { evenement: 'k-ev', livraison: 'k-liv', echeance: 'k-ech', bloque: 'k-blo' }[l[0]]) : '') + (s === t ? ' today' : '') + '" data-d="' + s + '"' + (l ? fond(l) : '') + ' aria-label="' + Ag.jour(s) + '">' + d + '</button>';
      }
      h += '<div class="mini"><div class="mini-t">' + nom.charAt(0).toUpperCase() + nom.slice(1) + '</div><div class="mini-g">' + g + '</div></div>';
    }
    return h + '</div><div class="legend" style="margin-top:10px">' + Object.keys(KINDS).map(k => '<span><i class="dot ' + KINDS[k].cls + '"></i>' + KINDS[k].label + '</span>').join('') + '</div></div>';
  },

  stats(an) {
    const t = U.today(); const tout = Caisse.statTout;
    const tousEv = Ag.tous().filter(e => Ag.kind(e) === 'evenement' && e.date);
    const evs = tousEv.filter(e => (tout || e.date.slice(0, 4) === String(an)));
    const fin = evs.filter(e => e.statut === 'termine');
    const gj = (Caisse.gestion && Caisse.gestion.jours) || [], gmap = {}; gj.forEach(j => { gmap[j.date] = j; });
    const gOf = e => gmap[e.date] || null;
    const gBen = j => j.ca - j.cout - j.frais - j.frais_carte;
    const lies = evs.filter(e => gOf(e));
    let recette = 0, benef = 0, nbBenef = 0, caG = 0, benG = 0, partiel = false;
    fin.forEach(e => { if (gOf(e)) return; const r = CalcCaisse.resultat(e); recette += r.recetteEspeces; if (r.benefice !== null) { benef += r.benefice; nbBenef++; } });
    lies.forEach(e => { const j = gOf(e); recette += Math.round(j.especes * 100); caG += j.ca; benG += gBen(j); if (j.sans_cout > 0) partiel = true; });
    const somme = (l, k) => l.reduce((s, e) => s + (CalcCaisse.rempli(e[k]) ? Number(e[k]) : 0), 0);
    const km = somme(evs.filter(e => e.date <= t), 'km'), emp = somme(evs, 'emplacement');
    const avenir = evs.filter(e => e.date >= t && e.statut !== 'termine').length;
    const seg = '<div class="seg compact" style="margin-bottom:12px"><button class="btn-ghost' + (!tout ? ' active' : '') + '" data-tout="0">' + an + '</button><button class="btn-ghost' + (tout ? ' active' : '') + '" data-tout="1">Toutes les années</button></div>';
    let h = '<div class="card"><h2>Statistiques</h2>' + seg;
    if (!evs.length) return h + '<div class="empty">Aucun événement ' + (tout ? '' : 'en ' + an) + ' pour l\'instant.</div></div>';
    h += '<div class="kpis">' +
      '<div class="kpi"><div class="l">Événements</div><div class="v">' + evs.length + '</div><div class="note">' + (avenir ? avenir + ' à venir' : 'aucun à venir') + '</div></div>' +
      '<div class="kpi"><div class="l">Terminés</div><div class="v">' + fin.length + '</div></div>' +
      '<div class="kpi good"><div class="l">Recette espèces</div><div class="v">' + CalcCaisse.euros(recette) + '</div><div class="note">' + (lies.length ? 'Gestion + caisse' : 'retour − départ, événements terminés') + '</div></div>' +
      (lies.length ? '<div class="kpi"><div class="l">Chiffre d\'affaires</div><div class="v">' + CalcCaisse.euros(Math.round(caG * 100)) + '</div><div class="note">ventes de Touffu Gestion, ' + lies.length + ' événement' + (lies.length > 1 ? 's' : '') + '</div></div>' +
        '<div class="kpi ' + (benG >= 0 ? 'good' : 'bad') + '"><div class="l">Bénéfice (Gestion)</div><div class="v">' + CalcCaisse.euros(Math.round(benG * 100)) + '</div><div class="note">après coût des produits, frais de stand/déplacement/repas et de carte' + (partiel ? ' · coût incomplet sur certains articles' : '') + '</div></div>' : '') +
      (nbBenef ? '<div class="kpi ' + (benef >= 0 ? 'good' : 'bad') + '"><div class="l">Bénéfice estimé</div><div class="v">' + CalcCaisse.euros(benef) + '</div><div class="note">sur ' + nbBenef + ' événement' + (nbBenef > 1 ? 's' : '') + ' avec dépenses saisies</div></div>' : '') +
      (km ? '<div class="kpi"><div class="l">Kilomètres</div><div class="v">' + Math.round(km).toLocaleString('fr-FR') + ' km</div><div class="note">aller-retour, jusqu\'à aujourd\'hui</div></div>' : '') +
      (emp ? '<div class="kpi"><div class="l">Emplacements</div><div class="v">' + CalcCaisse.euros(emp) + '</div></div>' : '') + '</div>';
    h += '<div class="btns" style="margin:0 0 14px">' + Object.keys(TYPES).map(k => '<span class="badge">' + TYPES[k] + ' : <b>' + evs.filter(e => (e.type || 'petit') === k).length + '</b></span>').join('') + '</div>';
    const ya = {};
    tousEv.forEach(e => {
      const y = e.date.slice(0, 4), x = ya[y] = ya[y] || { n: 0, ca: 0, ben: 0, nl: 0 }; x.n++;
      const j = gOf(e); if (j) { x.ca += j.ca; x.ben += gBen(j); x.nl++; }
    });
    h += '<h3 style="margin:4px 0 6px;font-size:1rem">Par année ' + _U.tip('Nombre d\'événements de chaque année, avec le chiffre d\'affaires et le bénéfice lus dans Touffu Gestion quand il y a des ventes ce jour-là.') + '</h3>' +
      '<div class="table-wrap" style="margin-bottom:14px"><table class="compact"><tr><th>Année</th><th class="r">Évén.</th><th class="r">CA</th><th class="r">Bénéfice</th></tr>' +
      Object.keys(ya).sort().reverse().map(y => { const x = ya[y]; return '<tr><td>' + y + '</td><td class="r num">' + x.n + '</td><td class="r num">' + (x.nl ? CalcCaisse.euros(Math.round(x.ca * 100)) : '—') + '</td><td class="r num ' + (x.nl ? (x.ben >= 0 ? 'pos' : 'neg') : '') + '">' + (x.nl ? CalcCaisse.euros(Math.round(x.ben * 100)) : '—') + '</td></tr>'; }).join('') + '</table></div>';
    const g = {};
    evs.forEach(e => {
      const nom = (e.partenaire || '').trim(), k = nom.toLowerCase(); const x = g[k] = g[k] || { nom: nom || 'Sans partenaire', vide: !nom, n: 0, rec: 0, fin: 0, ca: 0, ben: 0, nl: 0, der: '' };
      x.n++; if (e.date > x.der) x.der = e.date; const j = gOf(e);
      if (j) { x.ca += j.ca; x.ben += gBen(j); x.nl++; } else if (e.statut === 'termine') { x.fin++; x.rec += CalcCaisse.resultat(e).recetteEspeces; }
    });
    const rows = Object.keys(g).map(k => g[k]).sort((a, b) => (a.vide - b.vide) || (b.n - a.n) || (b.rec - a.rec));
    h += '<h3 style="margin:4px 0 6px;font-size:1rem">Par partenaire ' + _U.tip('Le partenaire se renseigne sur la fiche de chaque événement.') + '</h3>' +
      '<div class="table-wrap"><table class="compact"><tr><th>Partenaire</th><th class="r">Évén.</th><th class="r">CA</th><th class="r">Bénéfice</th><th class="r">Dernier</th></tr>' +
      rows.map(x => '<tr><td>' + (x.vide ? '<span class="muted">' + x.nom + '</span>' : U.esc(x.nom)) + '</td><td class="r num">' + x.n + '</td><td class="r num">' + (x.nl ? CalcCaisse.euros(Math.round(x.ca * 100)) : '—') + '</td><td class="r num ' + (x.nl ? (x.ben >= 0 ? 'pos' : 'neg') : '') + '">' + (x.nl ? CalcCaisse.euros(Math.round(x.ben * 100)) : '—') + '</td><td class="r num">' + _U.shortDate(x.der) + '</td></tr>').join('') + '</table></div>';
    if (StoreAg.sb && StoreAg.user && Caisse.gestion && Caisse.gestion.err && !gj.length) h += '<p class="muted" style="margin-top:12px;font-size:.85rem">Liaison avec Touffu Gestion indisponible : ' + U.esc(Caisse.gestion.err) + '</p>';
    return h + '</div>';
  }
});
