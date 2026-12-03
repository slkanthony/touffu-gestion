/* Page PUBLIQUE d'un partenaire (partage.html#<jeton>).
   Portage de touffu-caisse/js/partage.js pour Touffu Gestion.
   Utilise TOUFFU_CONFIG au lieu de CAISSE_CONFIG. */
(function () {
  const $ = s => document.querySelector(s);
  const esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const fmt = s => new Date(s + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const court = s => new Date(s + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const plage = d => d.debut === d.fin ? fmt(d.debut) : 'du ' + court(d.debut) + ' au ' + fmt(d.fin);
  const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const view = document.getElementById('view');
  try { if (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) document.documentElement.setAttribute('data-theme', 'dark'); } catch (e) { /* thème clair */ }

  const jeton = decodeURIComponent((location.hash || '').replace(/^#\/?/, ''));
  const cfg = window.TOUFFU_CONFIG || {};
  const msg = t => { view.innerHTML = '<div class="card"><div class="empty">' + esc(t) + '</div></div>'; };
  if (!jeton || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || !window.supabase) {
    msg('Lien incomplet : demande-moi de te renvoyer le lien.'); return;
  }
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

  let D = null, mois = null, sel = null, flash = '';

  async function charger() {
    const { data, error } = await sb.rpc('partage_lire', { p_jeton: jeton });
    if (error) { msg('Impossible de charger le calendrier pour le moment. Réessaie dans un instant.'); return; }
    if (!data) { msg('Ce lien n’est plus valide. Demande-moi un nouveau lien.'); return; }
    D = data; if (!mois) mois = (D.debut > new Date().toISOString().slice(0, 7) + '-01' ? D.debut : new Date().toISOString().slice(0, 10)).slice(0, 7);
    dessiner();
  }

  const statutJour = (s, st) => D.demandes.some(d => d.statut === st && d.debut <= s && s <= d.fin);

  function dessiner() {
    const [Y, M] = mois.split('-').map(Number);
    const premier = new Date(Y, M - 1, 1), nb = new Date(Y, M, 0).getDate(), dec = (premier.getDay() + 6) % 7;
    const titre = premier.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
    const evs = {}; D.evenements.forEach(e => { (evs[e.date] = evs[e.date] || []).push(e); });
    const aujourdhui = new Date().toISOString().slice(0, 10);
    let g = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => '<div class="cal-h">' + x + '</div>').join('') + '<div></div>'.repeat(dec);
    for (let d = 1; d <= nb; d++) {
      const s = Y + '-' + pad(M) + '-' + pad(d);
      const dans = s >= D.debut && s <= D.fin;
      const dots = (evs[s] ? '<i class="dot k-ev"></i>' : '') + (statutJour(s, 'valide') ? '<i class="dot k-blo"></i>' : '') + (statutJour(s, 'attente') ? '<i class="dot k-att dot-att"></i>' : '');
      const choisi = sel && s >= sel.debut && s <= sel.fin;
      g += '<button type="button" class="cal-day' + (s === aujourdhui ? ' today' : '') + (choisi ? ' sel' : '') + '" data-d="' + s + '"' + (dans ? '' : ' disabled style="opacity:.35"') + '><span>' + d + '</span><span class="dots">' + dots + '</span></button>';
    }
    const duMois = D.evenements.filter(e => e.date.slice(0, 7) === mois);
    let h = '<h1 class="view-title">Calendrier partagé</h1><p class="muted" style="margin:-6px 0 12px">Pour ' + esc(D.nom) + ' · du ' + fmt(D.debut) + ' au ' + fmt(D.fin) + '</p>';
    if (flash) { h += '<div class="banner" style="background:#e4efe7;color:#2f5d3c">' + esc(flash) + '</div>'; flash = ''; }
    h += '<div class="card"><div class="cal-nav"><button type="button" class="btn-ghost btn-sm" id="prev" aria-label="Mois précédent">‹</button><b class="cal-titre">' + titre.charAt(0).toUpperCase() + titre.slice(1) + '</b><button type="button" class="btn-ghost btn-sm" id="next" aria-label="Mois suivant">›</button></div>' +
      '<div class="cal">' + g + '</div><div class="legend" style="margin-top:10px"><span><i class="dot k-ev"></i>Pris</span>' + (D.peut_bloquer ? '<span><i class="dot k-blo"></i>Date bloquée (validée)</span><span><i class="dot dot-att"></i>En attente</span>' : '') + '</div></div>';
    h += '<div class="card"><h2>Ce mois-ci <span class="badge">' + duMois.length + '</span></h2>' +
      (duMois.length ? duMois.map(e => '<div class="ag-row"><span class="ag-ico">📅</span><div class="info"><div class="name">' + (e.nom ? esc(e.nom) : 'Indisponible') + '</div><div class="meta">' + fmt(e.date) + '</div></div></div>').join('') : '<div class="empty">Rien de prévu ce mois-ci.</div>') + '</div>';
    if (D.peut_bloquer) {
      const s = sel || { debut: '', fin: '' };
      h += '<div class="card"><h2>Bloquer des dates</h2><p class="muted" style="margin:0 0 10px">Touche un jour (ou deux jours pour une période) dans le calendrier, ou choisis les dates ci-dessous. La demande m’est envoyée : je la valide ou non.</p>' +
        '<div class="fg"><label for="p-deb">Du</label><input type="date" id="p-deb" value="' + s.debut + '" min="' + D.debut + '" max="' + D.fin + '"></div>' +
        '<div class="fg"><label for="p-fin">Au (inclus)</label><input type="date" id="p-fin" value="' + s.fin + '" min="' + D.debut + '" max="' + D.fin + '"></div>' +
        '<div class="fg"><label for="p-note">Précision (facultatif)</label><input id="p-note" maxlength="300" placeholder="Ex. vacances, déjà pris ailleurs" autocomplete="off"></div>' +
        '<div class="err" id="p-err" style="color:var(--alerte);min-height:1.2em"></div><button type="button" class="btn-cta" id="p-go" style="width:auto">Envoyer la demande</button></div>';
      if (D.demandes.length) {
        const lab = { attente: ['warn', 'En attente'], valide: ['ok', 'Validée'], refuse: ['bad', 'Refusée'] };
        h += '<div class="card"><h2>Mes demandes</h2>' + D.demandes.map(d => '<div class="ag-row"><div class="info"><div class="name">' + plage(d) + '</div><div class="meta">' + (d.note ? esc(d.note) : '') + '</div></div><span class="badge ' + lab[d.statut][0] + '">' + lab[d.statut][1] + '</span>' +
          (d.statut === 'attente' ? '<button type="button" class="btn-ghost btn-sm" data-ret="' + d.id + '" style="margin-left:8px">Retirer</button>' : '') + '</div>').join('') + '</div>';
      }
    }
    view.innerHTML = h;
    const aller = n => { const d = new Date(Y, M - 1 + n, 1); mois = d.getFullYear() + '-' + pad(d.getMonth() + 1); dessiner(); };
    $('#prev').onclick = () => aller(-1); $('#next').onclick = () => aller(1);
    view.querySelectorAll('.cal-day:not([disabled])').forEach(b => b.onclick = () => {
      if (!D.peut_bloquer) return;
      const d = b.dataset.d;
      if (!sel || sel.debut !== sel.fin) sel = { debut: d, fin: d };
      else sel = d >= sel.debut ? { debut: sel.debut, fin: d } : { debut: d, fin: sel.debut };
      dessiner();
    });
    if (D.peut_bloquer) {
      $('#p-deb').onchange = () => { sel = { debut: $('#p-deb').value, fin: $('#p-fin').value || $('#p-deb').value }; };
      $('#p-fin').onchange = () => { sel = { debut: $('#p-deb').value || $('#p-fin').value, fin: $('#p-fin').value }; };
      $('#p-go').onclick = async () => {
        const deb = $('#p-deb').value, fin = $('#p-fin').value || deb, err = $('#p-err');
        if (!deb) { err.textContent = 'Choisis au moins une date.'; return; }
        if (fin < deb) { err.textContent = 'La date de fin est avant le début.'; return; }
        $('#p-go').disabled = true; err.textContent = '';
        const { data, error } = await sb.rpc('partage_demander', { p_jeton: jeton, p_debut: deb, p_fin: fin, p_note: $('#p-note').value });
        if (error || !data || !data.ok) { $('#p-go').disabled = false; err.textContent = (data && data.erreur) || 'Envoi impossible pour le moment.'; return; }
        sel = null; flash = 'Demande envoyée : elle apparaît « en attente » jusqu’à ma réponse.'; charger();
      };
      view.querySelectorAll('[data-ret]').forEach(b => b.onclick = async () => { b.disabled = true; await sb.rpc('partage_retirer', { p_jeton: jeton, p_id: b.dataset.ret }); charger(); });
    }
  }
  charger();
  window.addEventListener('hashchange', () => location.reload());
})();
