/* ═══════════ SACHETS & BLISTERS (Antho 2026-12-28 : « une seule fenêtre pour tous les lots + stock de sachets ») ═══════════
   - Sachets.open(list)  : UNE fenêtre pour tous les lots à renseigner (inventaire, lots en attente) ; emballage habituel et nombre déjà remplis.
     L'effet sur les prix n'apparaît que si l'emballage diffère de celui de la fiche prix (jamais en profil équipe).
   - Sachets.waiting()   : lots entrés en stock dont l'emballage n'a pas été renseigné. Marque : lot.packWait = { n, d } (nombre à emballer, date),
     posée à l'entrée en stock (Stock.addLot, Stock.conditionner, Inventaire.commit, Achats._applyStock, Etiq.applyStock), retirée par Stock._packDo ou « Déjà compté » (lot.packSkip).
   - Sachets.forecast()  : consommation d'après l'historique de conditionnement (v.packHistory) → jours restants et quantité à racheter.
   L'écriture passe toujours par Stock._packDo (une seule règle de déduction dans l'appli). */
const Sachets = {
  ALERT_DAYS: 30,    // prévenir quand il reste moins d'un mois
  COVER_DAYS: 90,    // quantité conseillée = 3 mois de consommation
  WINDOW_DAYS: 90,   // consommation mesurée sur les 3 derniers mois

  /* ───── Lots sans emballage renseigné ───── */
  mark(lot, n) { lot.packWait = { n: U.num(lot.packWait && lot.packWait.n) + U.num(n), d: U.today() }; delete lot.packSkip; },
  /* Pièces reprises (étiquettes corrigées à la baisse, conditionnement annulé) : autant de sachets en moins à renseigner */
  unmark(lot, n) { if (!lot.packWait) return; lot.packWait.n = U.num(lot.packWait.n) - U.num(n); if (!(lot.packWait.n > 0)) delete lot.packWait; },
  _lots() {
    const out = [];
    (Store.state.stockM || []).forEach(p => (p.variants || []).forEach(v => {
      if (v.noPack || v.mode === 'vrac' || (v.virtual && Stock.isVirtual(p, v))) return;
      (v.lots || []).forEach(l => out.push({ p, v, l, tot: U.num(l.qtyGeneral) + U.num(l.qtyEvent) }));
    }));
    return out;
  },
  /* À renseigner : lots marqués à leur entrée en stock (même déjà vendus en partie : les sachets ont bien servi) */
  waiting() {
    return this._lots().filter(x => x.l.packWait || (x.l.viaInv && !x.l.pack && !x.l.packSkip && x.tot > 0))
      .map(x => ({ pId: x.p.id, vId: x.v.id, lId: x.l.id, units: x.l.packWait ? U.num(x.l.packWait.n) : x.tot }));
  },
  /* Les autres lots en stock sans emballage (entrés avant ce suivi, achats rangés à la pièce…) : souvent déjà déduits à la main */
  older() {
    const w = new Set(this.waiting().map(x => x.lId));
    return this._lots().filter(x => x.tot > 0 && !x.l.pack && !x.l.packSkip && !w.has(x.l.id)).map(x => ({ pId: x.p.id, vId: x.v.id, lId: x.l.id, units: x.tot }));
  },
  /* « Déjà compté » : rien n'est déduit, le lot quitte la liste */
  skip(ids) {
    const set = new Set(ids), snaps = [];
    Store.state.stockM.forEach(p => {
      const lots = (p.variants || []).flatMap(v => v.lots || []).filter(l => set.has(l.id));
      if (!lots.length) return;
      snaps.push(Store.snapshot('stockM', p));
      lots.forEach(l => { l.packSkip = true; delete l.packWait; });
    });
    if (!snaps.length) return null;
    const entry = Store.log('stock', `Emballage déjà compté — ${set.size} lot${set.size > 1 ? 's' : ''} (rien déduit)`, { type: 'restoreBatch', data: snaps });
    Store.save('stockM');
    return entry;
  },
  skipOne(id) { const e = this.skip([id]); App.rerender(); if (e) U.toast('Lot marqué « déjà compté ».', false, e.id); },
  async skipOlder() {
    const ids = this.older().map(x => x.lId); if (!ids.length) return;
    if (!await U.confirm(`${ids.length} lot${ids.length > 1 ? 's' : ''} : aucun sachet ne sera déduit et ils quitteront cette liste. Le stock ne change pas.`, { title: 'Tout marquer « déjà compté » ?', okLabel: 'Tout marquer' })) return;
    const e = this.skip(ids); App.rerender(); if (e) U.toast('Liste vidée.', false, e.id);
  },

  /* ───── Fenêtre unique ───── */
  open(list, next) {
    const done = r => { if (next) next(r || null); };   // r = résultat de apply (null = fermé ou rien choisi)
    const rows = (list || []).map(x => ({ ...x, f: Stock.findLot(x.pId, x.vId, x.lId) })).filter(x => x.f && !x.f.v.noPack);
    const po = Stock.packOptions();
    if (!rows.length || !po.all.length) return done();
    const team = Stock._packTeam();
    this._rows = rows.map(({ pId, vId, lId, units }) => ({ pId, vId, lId, units }));
    const opt = (o, def) => `<option value="${o.key}" ${o.key === def ? 'selected' : ''} data-a="${U.esc((o.flag ? '🚩 ' : '') + o.label)}" data-b="stock ${U.esc(o.stock)}" ${team ? '' : `data-c="${U.esc(U.eur(o.cost))}"`}>${U.esc(o.label)} (stock ${U.esc(o.stock)})</option>`;
    const line = (x, i) => {
      const { p, v, lot } = x.f, def = this.defaultKey(p, v, po);
      return `<div class="sac-row" id="sac_r${i}">
        <div class="sac-what"><b>${U.esc(p.name)}</b> · ${U.esc(Pricing.labelVariant(v))}<div class="muted">Lot ${U.esc(lot.lotNumber || 'sans n°')} · <span class="num">${U.qty(x.units)}</span> ${x.units > 1 ? 'entrés' : 'entré'} en stock</div></div>
        <div class="fg mb0 sac-pk"><label for="sac_k${i}">Emballage</label><select id="sac_k${i}" onchange="Sachets._refresh()">
          <option value="">— à renseigner plus tard —</option>
          <option value="skip">Déjà compté (ne rien déduire)</option>
          <option value="none">Sans conditionnement (toujours, pour cette variante)</option>
          ${po.sachets.length ? `<optgroup label="Sachets">${po.sachets.map(o => opt(o, def)).join('')}</optgroup>` : ''}
          ${po.blisters.length ? `<optgroup label="Blisters (découpe)">${po.blisters.map(o => opt(o, def)).join('')}</optgroup>` : ''}
        </select></div>
        <div class="fg mb0 sac-n"><label for="sac_q${i}">Nombre</label><input id="sac_q${i}" class="num" type="text" inputmode="numeric" autocomplete="off" value="${U.num(x.units)}" onfocus="this.select()" oninput="Sachets._refresh()"></div>
        <div class="sac-note" id="sac_i${i}"></div>
      </div>`;
    };
    U.modal({
      title: `${U.icon('package')} Sachets utilisés${rows.length > 1 ? ` <span class="muted num">(${rows.length} lots)</span>` : ''}`,
      okLabel: 'Valider', wide: true,
      body: `<p class="muted" style="margin:0 0 10px;">L'emballage habituel est déjà choisi : corrige si besoin, puis valide une seule fois. Les quantités en stock ne changent pas. <b>Fermer</b> = plus tard (les lots restent dans Stock → Consommables).</p>
        <div class="sac-list">${rows.map(line).join('')}</div>
        <div id="sac_tot"></div>`,
      onOk: () => {
        const choices = this._choices();
        if (choices.some(c => c.o && !(c.qty > 0))) { U.toast('Indique le nombre de sachets (ou choisis « à renseigner plus tard »).', true); return false; }
        const r = this.apply(choices);
        U.closeModal(); App.rerender();
        if (r) U.toast(r.msg, false, r.entry.id);
        done(r);
      },
      onCancel: () => done()
    });
    this._refresh();
  },
  /* Emballage proposé : le dernier utilisé pour cette variante, sinon celui de la fiche prix (seulement s'il existe encore) */
  defaultKey(p, v, po) {
    const info = Stock._packCatInfo(p, v);
    return [v.lastPackKey, v.lastSachetConsoId && 'c:' + v.lastSachetConsoId, info && info.key].find(k => k && po.all.some(o => o.key === k)) || '';
  },
  _choices() {
    const all = Stock.packOptions().all;
    return (this._rows || []).map((x, i) => {
      const key = U.val('sac_k' + i);
      return { ...x, key, o: all.find(o => o.key === key) || null, qty: Math.max(0, Math.round(U.num(String(U.val('sac_q' + i)).replace(',', '.')))) };
    });
  },
  /* Total par consommable, tous lots confondus : [{ conso, need, left }] (left < 0 = il en manque) */
  totals(choices) {
    const m = new Map();
    choices.forEach(({ o, qty }) => {
      if (!o || !o.conso || !(qty > 0)) return;
      const need = o.type === 'blister' ? Stock._blisterRollQty(o.dims, o.conso, qty) : qty;
      const e = m.get(o.conso.id) || { conso: o.conso, need: 0 };
      e.need = Math.round((e.need + need) * 1000) / 1000; m.set(o.conso.id, e);
    });
    return [...m.values()].map(e => ({ ...e, left: Math.round((U.num(e.conso.qty) - e.need) * 1000) / 1000 }));
  },
  _refresh() {
    const box = document.getElementById('sac_tot'); if (!box) return;
    const ch = this._choices(), team = Stock._packTeam();
    ch.forEach((c, i) => {
      const el = document.getElementById('sac_i' + i), f = Stock.findLot(c.pId, c.vId, c.lId); if (!el || !f) return;
      const row = document.getElementById('sac_r' + i); if (row) row.classList.toggle('off', !c.o);
      let h = '';
      if (c.o && c.o.type === 'blister' && !c.o.conso) h += `<div class="warn-txt">${U.icon('triangle-alert')} Aucun rouleau lié à cette largeur (Paramètres → Blisters) : rien ne sera déduit.</div>`;
      if (c.o && c.o.flag) h += `<div class="warn-txt">${U.icon('triangle-alert')} Emballage marqué « à ne plus racheter ».</div>`;
      const info = c.o && !team ? Stock._packCatInfo(f.p, f.v) : null;
      if (info && info.key !== c.o.key) {
        const im = Stock._packImpact(info, Stock._packCostTTC(c.o));
        h += `<div class="sensitive">Différent de la fiche prix : coût <b class="num">${U.eur(im.before.cost)} → ${U.eur(im.after.cost)}</b>, bénéfice <b class="num">${U.eur(im.before.profit)} → ${U.eur(im.after.profit)}</b> par pièce. Le prix de vente reste à ${U.eur(im.priceTTC)}, la fiche prix passera sur cet emballage.</div>`;
        if (im.after.profit < 0 || im.after.profitB2B < 0) h += `<div class="neg">${U.icon('triangle-alert', { tone: 'bad' })} Vente à perte${im.after.profit < 0 ? '' : ' en revente pro'}.</div>`;
        else if (im.after.coeff < im.thr || im.after.coeffB2B < im.thr) h += `<div class="warn-txt">${U.icon('triangle-alert')} Coeff critique${im.after.coeff < im.thr ? '' : ' en revente pro'} (sous ${im.thr}).</div>`;
      }
      el.innerHTML = h;
    });
    const tot = this.totals(ch);
    box.innerHTML = tot.length ? `<div class="sac-tot"><b>À déduire</b>${tot.map(t => `<div><span>${U.esc(Stock.consoLabel(t.conso))}</span><span class="num">− ${U.qty(t.need)}</span><span class="num ${t.left < 0 ? 'neg' : 'muted'}">${t.left < 0 ? `il en manque ${U.qty(-t.left)}, stock mis à 0` : `reste ${U.qty(t.left)}`}</span></div>`).join('')}</div>` : '';
  },
  /* Applique tous les choix en UNE action (un seul « Annuler »). choices = [{ pId, vId, lId, key, o, qty }] */
  apply(choices) {
    const snaps = [], seen = new Set(), done = [];
    const keep = list => list.forEach(s => { const k = s.domain + '|' + s.id; if (!seen.has(k)) { seen.add(k); snaps.push(s); } });   // seul l'état d'AVANT la fenêtre compte pour l'annulation
    let nSkip = 0, nFiche = 0, nPack = 0;
    choices.forEach(c => {
      const f = Stock.findLot(c.pId, c.vId, c.lId); if (!f || !c.key) return;
      const name = `${f.p.name}/${Pricing.labelVariant(f.v)}`;
      if (c.key === 'none' || c.key === 'skip') {
        keep([Store.snapshot('stockM', f.p)]);
        if (c.key === 'none') f.v.noPack = true; else f.lot.packSkip = true;
        delete f.lot.packWait; nSkip++; done.push(`${name} : ${c.key === 'none' ? 'sans conditionnement' : 'déjà compté'}`);
        return;
      }
      if (!c.o || !(c.qty > 0)) return;
      const r = Stock._packDo(f, c.o, c.qty, { inv: true });
      keep(r.snaps); nPack++; if (r.changeFiche) nFiche++;
      done.push(`${name} : ${c.qty} × ${c.o.label}${r.changeFiche ? ' (fiche prix mise à jour)' : r.otherPack ? ' (autre emballage que la fiche prix, fiche non modifiée)' : ''}`);
    });
    if (!done.length) return null;
    const entry = Store.log('stock', `Lots conditionnés — ${done.join(' ; ')}`, { type: 'restoreBatch', data: snaps });
    Store.save('stockM', 'consumables');
    const msg = nPack ? `Emballage enregistré pour ${nPack} lot${nPack > 1 ? 's' : ''}${nFiche ? `, ${nFiche} fiche${nFiche > 1 ? 's' : ''} prix mise${nFiche > 1 ? 's' : ''} à jour (prix de vente inchangé)` : ''}.` : `${nSkip} lot${nSkip > 1 ? 's' : ''} noté${nSkip > 1 ? 's' : ''}, rien déduit.`;
    return { entry, msg, nPack, nSkip };
  },

  /* ───── Prévision de rachat ─────
     Consommation par jour = emballages posés sur les 90 derniers jours ÷ nombre de jours suivis (30 au minimum, pour qu'une seule grosse
     journée de conditionnement au début ne fasse pas croire à une rupture). Renvoie [{ c, perMonth, days, buy, low }], du plus urgent au moins urgent. */
  forecast() {
    const day = iso => Math.round(new Date(String(iso).slice(0, 10) + 'T12:00:00').getTime() / 86400000);
    const today = day(U.today()), use = {}; let first = today;
    (Store.state.stockM || []).forEach(p => (p.variants || []).forEach(v => (v.packHistory || []).forEach(h => {
      const d = day(h.date); if (!h.consoId || isNaN(d)) return;
      if (d < first) first = d;
      if (today - d >= this.WINDOW_DAYS) return;
      const c = Store.state.consumables.find(x => x.id === h.consoId); if (!c) return;
      use[c.id] = (use[c.id] || 0) + (h.type === 'blister' ? Stock._blisterRollQty({ lengthMm: U.num(h.lengthMm) }, c, U.num(h.qty)) : U.num(h.qty));
    })));
    const span = Math.min(this.WINDOW_DAYS, Math.max(30, today - first + 1));
    const rolls = new Set(Object.values(Store.state.settings.blisterRolls || {}).map(r => r && r.consumableId).filter(Boolean));
    return (Store.state.consumables || []).filter(c => use[c.id] || rolls.has(c.id) || /sachet/i.test(c.category || '')).map(c => {
      const rate = U.num(use[c.id]) / span, qty = U.num(c.qty);
      return { c, perMonth: Math.round(rate * 30 * 10) / 10, days: rate > 0 ? Math.floor(qty / rate) : null, buy: rate > 0 ? Math.max(0, Math.ceil(rate * this.COVER_DAYS - qty)) : 0, low: U.num(c.low) > 0 && qty <= U.num(c.low) };
    }).sort((a, b) => (a.days === null ? 1e9 : a.days) - (b.days === null ? 1e9 : b.days) || U.sortFr(a.c.name, b.c.name));
  },
  toBuy() { return this.forecast().filter(r => r.low || (r.days !== null && r.days <= this.ALERT_DAYS)); },

  /* Cloche : seulement ce que l'alerte « sous le seuil » ne dit pas déjà */
  notifItems() {
    const out = [], go = "Stock.tab='conso';App.go('stock')";
    const soon = this.toBuy().filter(r => !r.low), w = this.waiting().length;
    if (soon.length) out.push({ key: 'sacbuy:' + soon.length, group: 'Stock', ico: 'package', title: soon.length + (soon.length > 1 ? ' emballages bientôt épuisés' : ' emballage bientôt épuisé'), sub: Stock.consoLabel(soon[0].c) + (soon[0].days > 0 ? ' · environ ' + soon[0].days + ' j' : ' · épuisé'), go });
    if (w) out.push({ key: 'sacwait:' + w, group: 'Stock', ico: 'package', title: w + ' lot' + (w > 1 ? 's' : '') + ' sans sachet renseigné', sub: 'À compléter en une fois', go });
    return out;
  },

  /* ───── Carte en haut de Stock → Consommables ───── */
  openWaiting() { this.open(this.waiting()); },
  openOne(lId) { const x = this.waiting().concat(this.older()).find(y => y.lId === lId); if (x) this.open([x]); },
  card() {
    if (typeof App !== 'undefined' && App.isViewer) return '';
    const buy = this.toBuy(), wait = this.waiting(), old = this.older();
    if (!buy.length && !wait.length && !old.length) return '';
    const lotRow = x => {
      const f = Stock.findLot(x.pId, x.vId, x.lId);
      return `<div class="sac-lot"><span><b>${U.esc(f.p.name)}</b> · ${U.esc(Pricing.labelVariant(f.v))} <span class="muted">lot ${U.esc(f.lot.lotNumber || 'sans n°')} · <span class="num">${U.qty(x.units)}</span></span></span>
        <span class="sac-acts"><button class="btn btn-ghost btn-sm" onclick="Sachets.openOne('${U.esc(x.lId)}')">Renseigner</button><button class="btn btn-ghost btn-sm" title="Ne rien déduire et retirer de la liste" onclick="Sachets.skipOne('${U.esc(x.lId)}')">Déjà compté</button></span></div>`;
    };
    const unit = c => (!c.unit || c.unit === 'pc' || c.unit === 'pcs' ? '' : ' ' + U.esc(c.unit));
    const buyRow = r => `<div class="sac-buy"><span><b>${U.esc(Stock.consoLabel(r.c))}</b>${Stock.replaceBadge(r.c)}<div class="muted"><span class="num">${U.qty(r.c.qty)}</span>${unit(r.c)} en stock${r.perMonth ? ` · <span class="num">${U.qty(r.perMonth)}</span>${unit(r.c)} par mois` : ' · pas de consommation récente'}</div></span>
        <span class="sac-acts"><span class="badge ${U.num(r.c.qty) <= 0 ? 'bad' : 'warn'}">${U.num(r.c.qty) <= 0 ? 'Épuisé' : r.days !== null && r.days <= this.ALERT_DAYS ? `encore ${r.days} j environ` : 'sous le seuil'}</span>${r.buy ? `<span class="muted">racheter <b class="num">${U.qty(r.buy)}</b>${unit(r.c)} pour 3 mois</span>` : ''}</span></div>`;
    return `<section class="card sac-card"><h2>${U.icon('package')} Sachets et blisters</h2>
      ${wait.length ? `<div class="sac-sec"><div class="sac-head"><h3>À renseigner <span class="badge warn num">${wait.length}</span></h3><button class="btn-cta btn-sm" onclick="Sachets.openWaiting()">Tout renseigner</button></div>${U.fold('sacWait', wait.length, wait.map(lotRow).join(''), { unit: 'lots' })}</div>` : ''}
      ${buy.length ? `<div class="sac-sec"><div class="sac-head"><h3>À racheter bientôt <span class="badge warn num">${buy.length}</span></h3></div>${U.fold('sacBuy', buy.length, buy.map(buyRow).join(''), { unit: 'emballages' })}</div>` : ''}
      ${old.length ? `<details class="sac-sec" ${this._oldOpen ? 'open' : ''} ontoggle="Sachets._oldOpen=this.open"><summary>Autres lots en stock sans sachet noté <span class="badge num">${old.length}</span></summary>
        <p class="muted">Souvent des lots entrés avant ce suivi : leurs sachets sont sans doute déjà sortis de ton stock. Dans ce cas, marque-les « déjà compté ».</p>
        <button class="btn btn-ghost btn-sm" onclick="Sachets.skipOlder()">Tout marquer « déjà compté »</button>
        ${U.fold('sacOld', old.length, old.map(lotRow).join(''), { unit: 'lots' })}</details>` : ''}
    </section>`;
  }
};
