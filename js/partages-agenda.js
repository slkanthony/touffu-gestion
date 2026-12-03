/* Partages de dates avec les partenaires (côté Antho).
   Portage de touffu-caisse/js/partages.js dans touffu-gestion.
   Dépend de : caisse-app.js (Caisse, _U), store-agenda.js (StoreAg), agenda-ev.js (Ag) */

Caisse.partage = { liste: [], demandes: [], charge: false, fait: false, t: 0, err: '' };

Caisse.chargerPartage = function () {
  const P = this.partage;
  if (!StoreAg.sb || !StoreAg.user) return;
  if (P.charge || (P.fait && Date.now() - P.t < 20000)) return;
  P.charge = true;
  Promise.all([
    StoreAg.sb.from('partages').select('*').order('created_at', { ascending: false }),
    StoreAg.sb.from('demandes').select('*').order('debut')
  ]).then(([a, b]) => {
    P.charge = false; P.fait = true; P.t = Date.now();
    if (a.error || b.error) { P.err = 'Les partages ne sont pas lisibles pour le moment.'; }
    else { P.err = ''; P.liste = a.data || []; P.demandes = b.data || []; }
    const h = location.hash;
    try {
      if (h === '' || h === '#/' || h === '#') { /* accueil pas rendu ici */ }
      else if (h.indexOf('#/agenda') === 0) Caisse.agenda();
      else if (h.indexOf('#/partages') === 0) Caisse.partages();
    } catch (e) { console.warn('Affichage des partages', e); }
  }).catch(() => { P.charge = false; P.fait = true; P.t = Date.now(); P.err = 'Les partages ne sont pas lisibles pour le moment.'; });
};

Object.assign(Ag, {
  plage(d) { return d.debut === d.fin ? _U.fmtDate(d.debut) : 'du ' + _U.shortDate(d.debut) + ' au ' + _U.fmtDate(d.fin); },
  nomPartage(id) { const p = Caisse.partage.liste.find(x => x.id === id); return p ? p.nom : 'Partenaire'; },
  lien(p) { return new URL('partage.html#' + p.jeton, location.href).href; },
  enAttente() { return (Caisse.partage.demandes || []).filter(d => d.statut === 'attente'); },
  bloques() {
    const out = [];
    (Caisse.partage.demandes || []).filter(d => d.statut === 'valide').forEach(d => {
      for (let j = d.debut, n = 0; j <= d.fin && n < 40; j = Ag.addDays(j, 1), n++) {
        out.push({ id: 'b' + d.id + j, nom: 'Bloqué — ' + Ag.nomPartage(d.partage_id), date: j, kind: 'bloque', bloque: d });
      }
    });
    return out;
  },
  demandesHtml() {
    const l = Ag.enAttente(); if (!l.length) return '';
    let h = '<div class="card alerte-card"><h2>🔒 Dates demandées <span class="badge bad">' + l.length + '</span></h2>';
    l.forEach(d => {
      h += '<div class="ag-row"><div class="info"><div class="name">' + U.esc(Ag.nomPartage(d.partage_id)) + '</div><div class="meta">' + Ag.plage(d) + (d.note ? ' · ' + U.esc(d.note) : '') + '</div></div>' +
        '<button type="button" class="btn-cta btn-sm" data-dem="' + d.id + '|valide">Valider</button><button type="button" class="btn-ghost btn-sm" data-dem="' + d.id + '|refuse" style="margin-left:6px">Refuser</button></div>';
    });
    return h + '</div>';
  },
  async repondre(id, statut) {
    const d = Caisse.partage.demandes.find(x => x.id === id); if (!d) return;
    const avant = d.statut;
    const maj = async s => { const { error } = await StoreAg.sb.from('demandes').update({ statut: s }).eq('id', id); if (error) { _U.alert('Action impossible', "La réponse n'a pas pu être enregistrée."); return false; } d.statut = s; return true; };
    if (!(await maj(statut))) return;
    Caisse.route();
    U.toast(statut === 'valide' ? 'Dates bloquées dans l\'agenda' : 'Demande refusée');
  },
  bindDemandes(host) {
    host.querySelectorAll('[data-dem]').forEach(b => b.onclick = () => { const p = b.dataset.dem.split('|'); Ag.repondre(p[0], p[1]); });
  }
});

Object.assign(Caisse, {
  partages() {
    const v = Caisse._v, P = Caisse.partage;
    Caisse.chargerPartage();
    if (!StoreAg.sb || !StoreAg.user) {
      v.innerHTML = '<a class="muted" href="#/agenda">← Agenda</a><h1 class="view-title" style="margin-top:6px">Partager</h1><div class="card"><div class="empty">Le partage demande la synchronisation : connecte-toi avec ton compte.</div></div>';
      return;
    }
    const t = U.today(), ym = t.slice(0, 7);
    const finMois = (y, m) => { const d = new Date(y, m, 0); return d.getFullYear() + '-' + Ag.pad(d.getMonth() + 1) + '-' + Ag.pad(d.getDate()); };
    let h = '<a class="muted" href="#/agenda">← Agenda</a><h1 class="view-title" style="margin-top:6px">Partager mon calendrier</h1>' +
      '<p class="muted" style="margin-bottom:12px">Un lien privé par partenaire : il voit seulement la période que tu choisis et, si tu l\'autorises, il peut te proposer des dates bloquées.</p>';
    if (P.err) h += '<div class="banner">' + U.esc(P.err) + '</div>';
    h += Ag.demandesHtml();
    h += '<div class="card"><h2>Nouveau partage</h2>' +
      '<div class="fg"><label for="s-nom">Partenaire</label><input id="s-nom" placeholder="Ex. Boutique du marché" autocomplete="off"></div>' +
      '<div class="fg"><label for="s-deb">Du</label><input type="date" id="s-deb" value="' + t + '"></div>' +
      '<div class="fg"><label for="s-fin">Au (inclus)</label><input type="date" id="s-fin" value="' + finMois(Number(ym.slice(0, 4)), Number(ym.slice(5, 7))) + '"></div>' +
      '<div class="btns" style="margin:0 0 12px"><button type="button" class="btn-ghost btn-sm" data-per="mois">Ce mois</button><button type="button" class="btn-ghost btn-sm" data-per="suivant">Mois suivant</button><button type="button" class="btn-ghost btn-sm" data-per="3">3 mois</button><button type="button" class="btn-ghost btn-sm" data-per="annee">Toute l\'année</button></div>' +
      '<div class="fg"><label>Il peut proposer des dates bloquées</label><div class="seg" id="s-blo"><button type="button" class="btn-ghost" data-v="1">Oui</button><button type="button" class="btn-ghost active" data-v="0">Non, lecture seule</button></div></div>' +
      '<div class="fg"><label>Il voit le nom des événements</label><div class="seg" id="s-noms"><button type="button" class="btn-ghost active" data-v="1">Oui</button><button type="button" class="btn-ghost" data-v="0">Non, seulement « indisponible »</button></div></div>' +
      '<div class="err" id="s-err" style="color:var(--alerte);min-height:1.2em"></div><button type="button" class="btn-cta" id="s-go" style="width:auto">🔗 Créer le lien</button></div>';
    h += '<div class="card"><h2>Mes partages <span class="badge">' + P.liste.length + '</span></h2>';
    if (!P.liste.length) h += '<div class="empty">Aucun partage pour l\'instant.</div>';
    P.liste.forEach(p => {
      const dem = P.demandes.filter(d => d.partage_id === p.id && d.statut !== 'attente');
      h += '<div class="partage" style="padding:10px 0;border-bottom:1px solid var(--row-border)"><div class="name" style="font-weight:700">' + U.esc(p.nom) + (p.actif ? '' : ' <span class="badge">Désactivé</span>') + '</div>' +
        '<div class="meta muted">' + Ag.plage(p) + ' · ' + (p.peut_bloquer ? 'peut proposer des dates' : 'lecture seule') + (p.montrer_noms ? '' : ' · noms masqués') + '</div>' +
        (dem.length ? '<div class="meta muted">' + dem.map(d => (d.statut === 'valide' ? 'Bloqué : ' : 'Refusé : ') + Ag.plage(d)).join(' · ') + '</div>' : '') +
        '<div class="btns" style="margin:8px 0 0"><button type="button" class="btn-ghost btn-sm" data-copier="' + p.id + '">📋 Copier le lien</button>' +
        '<button type="button" class="btn-ghost btn-sm" data-actif="' + p.id + '">' + (p.actif ? 'Désactiver' : 'Réactiver') + '</button>' +
        '<button type="button" class="btn-ghost btn-sm" data-sup="' + p.id + '">🗑 Supprimer</button></div></div>';
    });
    v.innerHTML = h + '</div>';
    Ag.bindDemandes(v);

    const seg = id => { const box = U.$(id); box.querySelectorAll('button').forEach(b => b.onclick = () => { box.querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b)); }); return () => box.querySelector('.active').dataset.v === '1'; };
    const blo = seg('#s-blo'), noms = seg('#s-noms');
    v.querySelectorAll('[data-per]').forEach(b => b.onclick = () => {
      const [Y, M] = [Number(ym.slice(0, 4)), Number(ym.slice(5, 7))]; let d1 = t, d2;
      if (b.dataset.per === 'mois') d2 = finMois(Y, M);
      else if (b.dataset.per === 'suivant') { const nd = new Date(Y, M, 1); d1 = nd.getFullYear() + '-' + Ag.pad(nd.getMonth() + 1) + '-01'; d2 = finMois(nd.getFullYear(), nd.getMonth() + 1); }
      else if (b.dataset.per === '3') { const nd = new Date(Y, M + 2, 1); d2 = finMois(nd.getFullYear(), nd.getMonth() + 1); }
      else d2 = Y + '-12-31';
      U.$('#s-deb').value = d1; U.$('#s-fin').value = d2;
    });
    U.$('#s-go').onclick = async () => {
      const nom = U.$('#s-nom').value.trim(), deb = U.$('#s-deb').value, fin = U.$('#s-fin').value, err = U.$('#s-err');
      if (!nom) { err.textContent = 'Donne un nom au partenaire.'; return; }
      if (!deb || !fin || fin < deb) { err.textContent = 'Vérifie les dates.'; return; }
      const a = new Uint8Array(24); crypto.getRandomValues(a); const jeton = Array.from(a, x => x.toString(16).padStart(2, '0')).join('');
      U.$('#s-go').disabled = true;
      const { data, error } = await StoreAg.sb.from('partages').insert({ nom: nom, jeton: jeton, debut: deb, fin: fin, peut_bloquer: blo(), montrer_noms: noms() }).select().single();
      if (error) { U.$('#s-go').disabled = false; err.textContent = 'Création impossible : ' + error.message; return; }
      P.liste.unshift(data); Caisse.partages();
      Caisse.copierLien(data);
    };
    v.querySelectorAll('[data-copier]').forEach(b => b.onclick = () => Caisse.copierLien(P.liste.find(x => x.id === b.dataset.copier)));
    v.querySelectorAll('[data-actif]').forEach(b => b.onclick = async () => {
      const p = P.liste.find(x => x.id === b.dataset.actif);
      const { error } = await StoreAg.sb.from('partages').update({ actif: !p.actif }).eq('id', p.id);
      if (error) return _U.alert('Action impossible', "Le changement n'a pas pu être enregistré.");
      p.actif = !p.actif; Caisse.partages(); U.toast(p.actif ? 'Lien réactivé' : 'Lien désactivé');
    });
    v.querySelectorAll('[data-sup]').forEach(b => b.onclick = async () => {
      const p = P.liste.find(x => x.id === b.dataset.sup);
      if (!(await _U.confirm('Supprimer ce partage ?', 'Le lien de <b>' + U.esc(p.nom) + '</b> ne marchera plus.', 'Supprimer', true))) return;
      const { error } = await StoreAg.sb.from('partages').delete().eq('id', p.id);
      if (error) return _U.alert('Suppression impossible', "Le partage n'a pas pu être supprimé.");
      P.liste = P.liste.filter(x => x.id !== p.id); P.demandes = P.demandes.filter(d => d.partage_id !== p.id); Caisse.partages(); U.toast('Partage supprimé');
    });
  },
  async copierLien(p) {
    const url = Ag.lien(p);
    try { await navigator.clipboard.writeText(url); U.toast('Lien copié : colle-le dans un message à ' + p.nom); }
    catch (e) { _U.modal('Lien de ' + p.nom, '<p>Copie ce lien :</p><input readonly value="' + U.esc(url) + '" onclick="this.select()">', [{ label: 'OK', cls: 'btn-cta' }]); }
  }
});
