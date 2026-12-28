/* ============================================================
   INVENTAIRE — inventaire rapide stock général & événement
   Brouillon en mémoire · validation en bloc · journal
   ============================================================ */
const Inventaire = {

  /* ── brouillon en mémoire (jamais persisté) ── */
  _draft: null,  // {type:'event'|'general', entries:{key:qty}, touched:Set<key>}
  // key = varId + ':' + lotId

  /* ── état UI autocomplete emplacements (dans Params) ── */
  _locAcQ: {},    // slotKey → texte tapé
  _locAcHi: {},   // slotKey → index surligné dans le dropdown

  /* ── état UI inventaire ── */
  _secOpen: {},   // id-section → bool
  _meatOpen: {},  // locId → bool (dropdown types de viande ouvert)

  /* ───── Utilitaires clé ───── */
  _domKey(key) { return 'inv_' + key.replace(/[^a-zA-Z0-9]/g, '_'); },
  _lotKey(varId, lotId) { return varId + ':' + lotId; },
  _slotKey(locId, idx) { return locId + '_s' + idx; },

  /* ───── Paramétrage des emplacements (rendu dans Params) ───── */

  locsCard() {
    const locs = Store.state.inventory.inventoryLocations || [];
    // Migration : ancien loc.products → loc.slots
    let needsSave = false;
    locs.forEach(loc => {
      if (!loc.slots) {
        const floors = loc.type === 'box' ? 1 : (loc.floors || 1);
        loc.slots = Array(Math.max(floors, (loc.products || []).length)).fill(null);
        (loc.products || []).forEach((pid, i) => { if (pid) loc.slots[i] = pid; });
        delete loc.products;
        needsSave = true;
      }
    });
    // Migration : slots string|null → string[] (colonnes seulement)
    locs.forEach(loc => {
      if (loc.type === 'column') {
        if (loc.slots && loc.slots.some(s => !Array.isArray(s))) {
          loc.slots = loc.slots.map(s => Array.isArray(s) ? s : (s ? [s] : []));
          needsSave = true;
        }
        if (!loc.meatTypes) {
          loc.meatTypes = loc.name ? [loc.name] : [];
          needsSave = true;
        }
      }
    });
    if (needsSave) Store.save('inventory');

    const rows = locs.map((loc, i) => this._locRowHTML(loc, i, locs.length)).join('');
    return `<div>
      ${rows || '<p class="muted">Aucun emplacement — clique sur un bouton ci-dessous pour commencer.</p>'}
      <div class="frow mt" style="gap:6px;">
        <button class="btn btn-ghost btn-sm" onclick="Inventaire.addLoc('column')">${U.icon('plus',{size:.9})} Colonne</button>
        <button class="btn btn-ghost btn-sm" onclick="Inventaire.addLoc('box')">${U.icon('plus',{size:.9})} Boîte</button>
      </div>
      <p class="muted help" style="margin-top:8px;">Ces emplacements servent dans l'inventaire rapide du stock événement. Chaque étage d'une colonne correspond à un tiroir ou compartiment physique. Le menu « Format » dit si l'emplacement range des sachets ou du vrac : l'inventaire classe ses produits dans ce format (filtre Sachets / Vrac et pièces) ; en « auto », c'est la variante qui décide.</p>
    </div>`;
  },

  _locRowHTML(loc, i, total) {
    const lid   = U.esc(loc.id);
    const isCol = loc.type === 'column';
    const slots = loc.slots || [];

    const isOpen  = this._secOpen[loc.id] !== false;
    const filled  = slots.filter(s => Array.isArray(s) ? s.length > 0 : !!s).length;
    const slotSection = isCol
      ? (slots.length
          ? `<div style="margin-top:8px;border-top:1px solid var(--ligne);padding-top:4px;">
               <button id="slotSecBtn_${lid}" onclick="Inventaire.toggleSec('${lid}')"
                 style="cursor:pointer;background:none;border:none;padding:2px 0;font-size:.82em;color:var(--caramel);display:flex;align-items:center;gap:5px;width:100%;text-align:left;">
                 <span id="slotSecCaret_${lid}">${isOpen?'▾':'▸'}</span>
                 <span>${filled}/${slots.length} étage${slots.length>1?'s':''}</span>
               </button>
               <div id="slotSec_${lid}" style="display:${isOpen?'block':'none'};">${slots.map((prods, idx) => this._slotRowHTML(loc, lid, prods, idx, slots.length)).join('')}</div>
             </div>`
          : '')
      : `<div style="margin-top:6px;">${this._boxSlotHTML(loc, lid, slots[0] || null)}</div>`;

    return `<div class="card" style="margin-bottom:8px;padding:10px 14px;">
      <div class="frow" style="gap:8px;align-items:center;flex-wrap:wrap;">
        <button style="cursor:pointer;background:none;border:none;padding:0 2px;font-size:.85em;line-height:1;color:var(--caramel);opacity:${i===0?'.3':'1'};" onclick="Inventaire.moveLoc('${lid}',-1)" ${i===0?'disabled':''} title="Monter">↑</button>
        <button style="cursor:pointer;background:none;border:none;padding:0 2px;font-size:.85em;line-height:1;color:var(--caramel);opacity:${i===total-1?'.3':'1'};" onclick="Inventaire.moveLoc('${lid}',1)" ${i===total-1?'disabled':''} title="Descendre">↓</button>
        ${isCol ? (() => {
          const mts    = loc.meatTypes || [];
          const allMts = [...new Set(Store.state.stockM.map(p => p.meatType).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr'));
          const chips  = mts.map(m =>
            `<span style="display:inline-flex;align-items:center;gap:2px;background:rgba(166,113,83,.18);border:1px solid var(--caramel);border-radius:12px;padding:2px 6px 2px 9px;font-size:.82em;white-space:nowrap;">
              ${U.esc(m)}
              <button type="button" onclick="event.stopPropagation();Inventaire.toggleMeatType('${lid}','${U.esc(m)}')" style="cursor:pointer;background:none;border:none;padding:0 1px;line-height:1;color:var(--caramel);font-size:.9em;">×</button>
            </span>`
          ).join('');
          const isMeatOpen = this._meatOpen[loc.id];
          const opts = allMts.map(m =>
            `<div class="ac-item" onmousedown="event.preventDefault();Inventaire.toggleMeatType('${lid}','${U.esc(m)}',true)"
              style="${mts.includes(m) ? 'font-weight:700;color:var(--caramel);' : ''}">
              ${mts.includes(m) ? U.icon('check',{size:.8}) + ' ' : ''} ${U.esc(m)}
            </div>`
          ).join('');
          return `<div class="autocomplete" style="flex:1;min-width:140px;"${isMeatOpen ? ` data-onclose="Inventaire._closeMeatDrops"` : ''}>
            <div style="display:flex;flex-wrap:wrap;gap:4px;align-items:center;padding:3px 6px;border:1px solid var(--input-border);border-radius:var(--radius,8px);min-height:34px;background:var(--fond-carte);">
              ${chips}
              <button type="button" onclick="Inventaire._toggleMeatDrop('${lid}')"
                style="cursor:pointer;background:none;border:1px dashed var(--caramel);border-radius:10px;padding:1px 8px;font-size:.82em;color:var(--caramel);white-space:nowrap;line-height:1.6;">
                + viande
              </button>
            </div>
            <div id="meatDrop_${lid}" class="ac-list" style="z-index:9999;display:${isMeatOpen?'block':'none'};width:100%;min-width:0;max-width:none;">${opts}</div>
          </div>`;
        })() : `<input value="${U.esc(loc.name)}" placeholder="Nom de la boîte" style="flex:1;min-width:140px;" onchange="Inventaire.renameLoc('${lid}',this.value)">`}
        <select style="flex:0 0 auto;width:110px;" onchange="Inventaire.setLocType('${lid}',this.value)">
          <option value="column" ${loc.type==='column'?'selected':''}>Colonne</option>
          <option value="box" ${loc.type==='box'?'selected':''}>Boîte</option>
        </select>
        <select style="flex:0 0 auto;width:150px;" onchange="Inventaire.setLocFmt('${lid}',this.value)" title="Format rangé ici : l'inventaire classe chaque ligne de cet emplacement dans ce format (filtre Sachets / Vrac et pièces)">
          <option value="" ${!loc.fmt?'selected':''}>Format : auto</option>
          <option value="gram" ${loc.fmt==='gram'?'selected':''}>Sachets</option>
          <option value="vrac" ${loc.fmt==='vrac'?'selected':''}>Vrac et pièces</option>
        </select>
        ${isCol ? `<div class="frow" style="gap:4px;align-items:center;flex-shrink:0;">
          <span class="muted" style="white-space:nowrap;font-size:.88em;">Étages :</span>
          <input type="number" min="1" max="20" value="${loc.floors||1}" style="width:52px;text-align:center;" onchange="Inventaire.setLocFloors('${lid}',this.value)">
        </div>` : ''}
        <button class="btn btn-danger btn-sm fit" onclick="Inventaire.delLoc('${lid}')" title="Supprimer">${U.icon('trash-2',{size:.9})}</button>
      </div>
      ${slotSection}
    </div>`;
  },

  _slotRowHTML(loc, lid, prods, idx, total) {
    const prodList = Array.isArray(prods) ? prods : (prods ? [prods] : []);
    const key  = this._slotKey(loc.id, idx);
    const dk   = key.replace(/[^a-zA-Z0-9]/g, '_');
    const acQ  = this._locAcQ[key] || '';
    const locs = Store.state.inventory.inventoryLocations || [];
    const hasOtherCol = locs.some(l => l.id !== loc.id && l.type === 'column');

    const chips = prodList.map(pid => {
      const p = Store.state.stockM.find(x => x.id === pid);
      if (!p) return '';
      return `<span style="display:inline-flex;align-items:center;gap:2px;background:var(--fond);border:1px solid var(--ligne);border-radius:12px;padding:1px 5px 1px 7px;font-size:.80em;white-space:nowrap;max-width:160px;">
        <span style="overflow:hidden;text-overflow:ellipsis;">${U.esc(p.name)}</span>
        <button style="cursor:pointer;background:none;border:none;padding:0 2px;font-size:.9em;line-height:1;color:var(--gris);flex-shrink:0;" onclick="Inventaire.clearSlotProd('${U.esc(loc.id)}',${idx},'${U.esc(pid)}')" title="Retirer">×</button>
      </span>`;
    }).join('');

    return `<div style="display:flex;align-items:flex-start;gap:4px;padding:4px 0;border-bottom:1px solid var(--ligne);">
      <span style="width:20px;text-align:right;font-size:.78em;color:var(--gris);flex-shrink:0;user-select:none;padding-top:6px;">${idx+1}</span>
      <button style="cursor:pointer;background:none;border:none;padding:0 2px;font-size:.85em;line-height:1;color:var(--caramel);opacity:${idx===0?'.3':'1'};padding-top:5px;" onclick="Inventaire.moveSlot('${lid}',${idx},-1)" ${idx===0?'disabled':''} title="Monter">↑</button>
      <button style="cursor:pointer;background:none;border:none;padding:0 2px;font-size:.85em;line-height:1;color:var(--caramel);opacity:${idx===total-1?'.3':'1'};padding-top:5px;" onclick="Inventaire.moveSlot('${lid}',${idx},1)" ${idx===total-1?'disabled':''} title="Descendre">↓</button>
      ${prodList.length > 0 && hasOtherCol ? `<button style="cursor:pointer;background:none;border:none;padding:0 3px;line-height:1;color:var(--caramel);padding-top:5px;" onclick="Inventaire.transferSlot('${lid}',${idx})" title="Échanger avec une autre colonne">${U.icon('shuffle',{size:.82})}</button>` : ''}
      <div style="flex:1;min-width:0;display:flex;flex-wrap:wrap;align-items:center;gap:4px;">
        ${chips}
        <div class="autocomplete" style="flex:1;min-width:110px;">
          <input id="lac_${dk}" type="text" autocomplete="off" placeholder="${prodList.length ? 'Ajouter…' : 'Produit…'}" value="${U.esc(acQ)}" style="height:28px;font-size:.88em;"
            oninput="Inventaire._slotInput('${U.esc(loc.id)}',${idx},this.value)"
            onblur="setTimeout(()=>Inventaire._slotBlur('${U.esc(loc.id)}',${idx}),160)"
            onkeydown="if(event.key==='ArrowDown'){event.preventDefault();Inventaire._slotKey_nav('${U.esc(loc.id)}',${idx},1);}else if(event.key==='ArrowUp'){event.preventDefault();Inventaire._slotKey_nav('${U.esc(loc.id)}',${idx},-1);}else if(event.key==='Enter'){event.preventDefault();Inventaire._slotKey_pick('${U.esc(loc.id)}',${idx});}">
          <div id="lac_drop_${dk}" class="ac-list" style="z-index:9999;display:none;width:100%;min-width:0;max-width:none;"></div>
        </div>
      </div>
    </div>`;
  },

  _boxSlotHTML(loc, lid, prodId) {
    const prod = prodId ? Store.state.stockM.find(p => p.id === prodId) : null;
    const key  = this._slotKey(loc.id, 0);
    const dk   = key.replace(/[^a-zA-Z0-9]/g, '_');
    const acQ  = this._locAcQ[key] || '';
    if (prod) {
      return `<div style="display:flex;align-items:center;gap:6px;">
        <span style="flex:1;font-size:.9em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${U.esc(prod.name)}</span>
        <button class="btn btn-ghost btn-sm fit" style="padding:0 6px;" onclick="Inventaire.clearSlot('${lid}',0)" title="Retirer">×</button>
      </div>`;
    }
    return `<div class="autocomplete">
      <input id="lac_${dk}" type="text" autocomplete="off" placeholder="Ajouter un produit…" value="${U.esc(acQ)}"
        oninput="Inventaire._slotInput('${U.esc(loc.id)}',0,this.value)"
        onblur="setTimeout(()=>Inventaire._slotBlur('${U.esc(loc.id)}',0),160)"
        onkeydown="if(event.key==='ArrowDown'){event.preventDefault();Inventaire._slotKey_nav('${U.esc(loc.id)}',0,1);}else if(event.key==='ArrowUp'){event.preventDefault();Inventaire._slotKey_nav('${U.esc(loc.id)}',0,-1);}else if(event.key==='Enter'){event.preventDefault();Inventaire._slotKey_pick('${U.esc(loc.id)}',0);}">
      <div id="lac_drop_${dk}" class="ac-list" style="z-index:9999;display:none;"></div>
    </div>`;
  },

  _slotInput(locId, idx, q) {
    const key = this._slotKey(locId, idx);
    const dk  = key.replace(/[^a-zA-Z0-9]/g, '_');
    this._locAcQ[key] = q;
    this._locAcHi[key] = -1;
    const loc = (Store.state.inventory.inventoryLocations || []).find(l => l.id === locId);
    const existing  = loc ? (loc.slots || []).flatMap(s => Array.isArray(s) ? s : (s ? [s] : [])) : [];
    const meatTypes = loc ? (loc.meatTypes || []) : [];
    let res = [];
    if (q.trim()) {
      res = Store.state.stockM.filter(p => {
        if (existing.includes(p.id)) return false;
        if (!U.has(p.name, q)) return false;
        if (meatTypes.length && !meatTypes.includes(p.meatType)) return false;
        return true;
      }).slice(0, 10);
    }
    const items = res.map((p, i) =>
      `<div class="ac-item" data-idx="${i}" onmousedown="event.preventDefault();Inventaire._slotPick('${U.esc(locId)}',${idx},'${U.esc(p.id)}')">${U.esc(p.name)}</div>`
    ).join('');
    const drop = document.getElementById('lac_drop_' + dk);
    if (drop) { drop.innerHTML = items; drop.style.display = items ? 'block' : 'none'; }
    this._locAcRes = res;
  },

  _slotKey_nav(locId, idx, dir) {
    const key  = this._slotKey(locId, idx);
    const dk   = key.replace(/[^a-zA-Z0-9]/g, '_');
    const drop = document.getElementById('lac_drop_' + dk);
    if (!drop || drop.style.display === 'none') return;
    const items = drop.querySelectorAll('.ac-item');
    if (!items.length) return;
    let hi = this._locAcHi[key] ?? -1;
    if (items[hi]) items[hi].style.background = '';
    hi = (hi + dir + items.length) % items.length;
    this._locAcHi[key] = hi;
    items[hi].style.background = 'rgba(166,113,83,.22)';
    items[hi].scrollIntoView({ block: 'nearest' });
  },

  _slotKey_pick(locId, idx) {
    const key  = this._slotKey(locId, idx);
    const dk   = key.replace(/[^a-zA-Z0-9]/g, '_');
    const drop = document.getElementById('lac_drop_' + dk);
    if (!drop || drop.style.display === 'none') return false;
    const hi   = this._locAcHi[key] ?? -1;
    const items = drop.querySelectorAll('.ac-item');
    const target = hi >= 0 ? items[hi] : items[0];
    if (target) { target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); return true; }
    return false;
  },

  _slotPick(locId, idx, prodId) {
    const loc = (Store.state.inventory.inventoryLocations || []).find(l => l.id === locId);
    if (!loc) return;
    if (!loc.slots) loc.slots = [];
    while (loc.slots.length <= idx) loc.slots.push([]);
    if (!Array.isArray(loc.slots[idx])) loc.slots[idx] = loc.slots[idx] ? [loc.slots[idx]] : [];
    if (!loc.slots[idx].includes(prodId)) loc.slots[idx].push(prodId);
    const key = this._slotKey(locId, idx);
    this._locAcQ[key] = '';
    Store.save('inventory');
    Params.render();
  },

  _slotBlur(locId, idx) {
    const key = this._slotKey(locId, idx);
    const dk  = key.replace(/[^a-zA-Z0-9]/g, '_');
    this._locAcQ[key] = '';
    const drop = document.getElementById('lac_drop_' + dk);
    if (drop) { drop.innerHTML = ''; drop.style.display = 'none'; }
  },

  moveSlot(locId, idx, dir) {
    const loc = (Store.state.inventory.inventoryLocations || []).find(l => l.id === locId);
    if (!loc || !loc.slots) return;
    const j = idx + dir;
    if (j < 0 || j >= loc.slots.length) return;
    [loc.slots[idx], loc.slots[j]] = [loc.slots[j], loc.slots[idx]];
    Store.save('inventory');
    Params.render();
  },

  clearSlot(locId, idx) {
    const loc = (Store.state.inventory.inventoryLocations || []).find(l => l.id === locId);
    if (!loc || !loc.slots) return;
    loc.slots[idx] = loc.type === 'column' ? [] : null;
    Store.save('inventory');
    Params.render();
  },

  clearSlotProd(locId, idx, prodId) {
    const loc = (Store.state.inventory.inventoryLocations || []).find(l => l.id === locId);
    if (!loc || !loc.slots) return;
    const s = loc.slots[idx];
    if (Array.isArray(s)) loc.slots[idx] = s.filter(id => id !== prodId);
    Store.save('inventory');
    Params.render();
  },

  transferSlot(srcLocId, srcIdx) {
    const locs   = Store.state.inventory.inventoryLocations || [];
    const srcLoc = locs.find(l => l.id === srcLocId);
    if (!srcLoc) return;
    const srcSlot = Array.isArray((srcLoc.slots || [])[srcIdx]) ? (srcLoc.slots[srcIdx] || []) : [];
    const srcNames = srcSlot.map(id => Store.state.stockM.find(p => p.id === id)?.name).filter(Boolean);
    const otherCols = locs.filter(l => l.id !== srcLocId && l.type === 'column');
    if (!otherCols.length) { U.alert('Aucune autre colonne disponible pour l\'échange.'); return; }

    const colRows = otherCols.map(col => {
      const slots = col.slots || [];
      if (!slots.length) return '';
      const items = slots.map((s, idx) => {
        const pids  = Array.isArray(s) ? s : (s ? [s] : []);
        const names = pids.map(id => Store.state.stockM.find(p => p.id === id)?.name).filter(Boolean);
        return `<div style="display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:6px;cursor:pointer;border:1px solid var(--ligne);margin-bottom:3px;background:var(--fond);"
          onmouseenter="this.style.borderColor='var(--caramel)'" onmouseleave="this.style.borderColor='var(--ligne)'"
          onclick="U.closeModal();Inventaire._doTransfer('${U.esc(srcLocId)}',${srcIdx},'${U.esc(col.id)}',${idx})">
          <span style="color:var(--gris);font-size:.8em;width:16px;text-align:right;flex-shrink:0;">${idx+1}</span>
          <span style="flex:1;font-size:.9em;">${names.length ? names.map(n => U.esc(n)).join(', ') : '<em class="muted">Vide</em>'}</span>
        </div>`;
      }).join('');
      return `<div style="margin-bottom:14px;">
        <div style="font-weight:600;font-size:.88em;margin-bottom:5px;color:var(--caramel);">${U.esc(col.name || 'Sans nom')}</div>
        ${items}
      </div>`;
    }).join('');

    U.modal({
      title: `Échanger l'étage ${srcIdx+1}${srcNames.length ? ' — ' + srcNames.join(', ') : ''}`,
      body: `<p class="muted" style="margin-bottom:12px;">Choisir l'étage avec lequel échanger (échange mutuel si l'étage cible est occupé, déplacement sinon) :</p>${colRows}`,
      hideOk: true
    });
  },

  _doTransfer(srcLocId, srcIdx, dstLocId, dstIdx) {
    const locs   = Store.state.inventory.inventoryLocations || [];
    const srcLoc = locs.find(l => l.id === srcLocId);
    const dstLoc = locs.find(l => l.id === dstLocId);
    if (!srcLoc || !dstLoc) return;
    const tmp = Array.isArray((srcLoc.slots || [])[srcIdx]) ? [...srcLoc.slots[srcIdx]] : [];
    srcLoc.slots[srcIdx] = Array.isArray((dstLoc.slots || [])[dstIdx]) ? [...dstLoc.slots[dstIdx]] : [];
    if (!dstLoc.slots) dstLoc.slots = [];
    dstLoc.slots[dstIdx] = tmp;
    Store.save('inventory');
    Params.render();
  },

  addLoc(type) {
    const S = Store.state.inventory;
    if (!S.inventoryLocations) S.inventoryLocations = [];
    const floors = type === 'column' ? 2 : 1;
    const slots  = type === 'column'
      ? Array.from({ length: floors }, () => [])
      : Array(floors).fill(null);
    S.inventoryLocations.push({ id: 'loc_' + Date.now(), name: '', type, floors, meatTypes: [], slots, fmt: Store.defaultLocFmt({ type, floors }) });
    Store.save('inventory');
    Params.render();
  },

  /* close = choix fait dans la liste : elle se referme (Antho 2026-12-10, « le menu reste là »). */
  toggleMeatType(lid, meat, close) {
    if (close) this._meatOpen[lid] = false;
    const loc = (Store.state.inventory.inventoryLocations || []).find(l => l.id === lid);
    if (!loc) return;
    if (!loc.meatTypes) loc.meatTypes = [];
    const i = loc.meatTypes.indexOf(meat);
    if (i >= 0) loc.meatTypes.splice(i, 1); else loc.meatTypes.push(meat);
    loc.name = loc.meatTypes.join(' / ');
    Store.save('inventory');
    Params.render();
  },

  _toggleMeatDrop(lid) {
    const on = !this._meatOpen[lid];
    this._closeMeatDrops();
    this._meatOpen[lid] = on;
    const el = document.getElementById('meatDrop_' + lid);
    if (el) { el.style.display = on ? 'block' : 'none'; if (el.parentNode) { if (on) el.parentNode.setAttribute('data-onclose', 'Inventaire._closeMeatDrops'); else el.parentNode.removeAttribute('data-onclose'); } }
  },
  /* Clic / toucher en dehors : toutes les listes « + viande » se referment (voir data-onclose dans utils.js). */
  _closeMeatDrops() {
    Object.keys(this._meatOpen).forEach(k => {
      if (!this._meatOpen[k]) return;
      this._meatOpen[k] = false;
      const el = document.getElementById('meatDrop_' + k);
      if (el) { el.style.display = 'none'; if (el.parentNode) el.parentNode.removeAttribute('data-onclose'); }
    });
  },

  renameLoc(id, name) {
    const loc = (Store.state.inventory.inventoryLocations || []).find(l => l.id === id);
    if (loc) { loc.name = name; Store.save('inventory'); }
  },

  setLocType(id, type) {
    const loc = (Store.state.inventory.inventoryLocations || []).find(l => l.id === id);
    if (!loc) return;
    loc.type = type;
    if (type === 'box') {
      if (!loc.fmtSet) loc.fmt = 'vrac';
      loc.floors = 1;
      const first = (loc.slots || []).flat().find(Boolean) || null;
      loc.slots  = [first];
    } else {
      const floors = loc.floors || 2;
      if (!loc.slots) loc.slots = [];
      loc.slots = loc.slots.map(s => Array.isArray(s) ? s : (s ? [s] : []));
      while (loc.slots.length < floors) loc.slots.push([]);
      if (!loc.meatTypes) loc.meatTypes = [];
      if (!loc.fmtSet) loc.fmt = Store.defaultLocFmt(loc);
    }
    Store.save('inventory');
    Params.render();
  },

  /* Format de l'emplacement (Antho 2026-12-20 : « choisir si c'est une colonne vrac ou une colonne sachet, c'est plus sûr ») :
     '' = auto (d'après la variante), 'gram' = sachets, 'vrac' = vrac et pièces. */
  setLocFmt(id, fmt) {
    const loc = (Store.state.inventory.inventoryLocations || []).find(l => l.id === id);
    if (!loc) return;
    if (fmt === 'gram' || fmt === 'vrac') loc.fmt = fmt; else delete loc.fmt;
    loc.fmtSet = 1;   // choisi à la main : ne suit plus le nombre d'étages
    Store.save('inventory');
    Params.render();
  },

  setLocFloors(id, n) {
    const loc = (Store.state.inventory.inventoryLocations || []).find(l => l.id === id);
    if (!loc) return;
    const newFloors = Math.max(1, Math.min(20, parseInt(n) || 1));
    if (!loc.slots) loc.slots = [];
    while (loc.slots.length < newFloors) loc.slots.push(loc.type === 'column' ? [] : null);
    if (loc.slots.length > newFloors) loc.slots = loc.slots.slice(0, newFloors);
    loc.floors = newFloors;
    if (!loc.fmtSet) loc.fmt = Store.defaultLocFmt(loc);   // pas choisi à la main : 6 étages = sachets, sinon vrac
    Store.save('inventory');
    Params.render();
  },

  toggleSec(lid) {
    const isOpen = this._secOpen[lid] !== false;
    this._secOpen[lid] = !isOpen;
    const sec  = document.getElementById('slotSec_' + lid);
    const btn  = document.getElementById('slotSecCaret_' + lid);
    if (sec)  sec.style.display  = isOpen ? 'none' : 'block';
    if (btn)  btn.textContent    = isOpen ? '▸' : '▾';
  },

  moveLoc(id, dir) {
    const locs = Store.state.inventory.inventoryLocations || [];
    const i = locs.findIndex(l => l.id === id);
    if (i < 0) return;
    const j = i + dir;
    if (j < 0 || j >= locs.length) return;
    [locs[i], locs[j]] = [locs[j], locs[i]];
    Store.save('inventory');
    Params.render();
  },

  delLoc(id) {
    U.confirm({ title: 'Supprimer cet emplacement ?', html: 'Les produits ne seront pas supprimés du stock — seulement retirés de cet emplacement.' }).then(ok => {
      if (!ok) return;
      const S = Store.state.inventory;
      S.inventoryLocations = (S.inventoryLocations || []).filter(l => l.id !== id);
      Store.save('inventory');
      Params.render();
    });
  },

  /* ═════════════════════════════════════════════════════════════════════════
     INVENTAIRE EN PLUSIEURS FOIS (Antho 2026-12-10)
     « Je ne peux pas faire un inventaire complet d'une traite » : on compte par type de viande ou par
     emplacement, on valide ce qu'on a compté, on revient plus tard pour la suite.
     - Tournée (inventory.inventoryRounds[pool].start, partagée entre appareils) : une ligne est « comptée »
       si son lot a été validé depuis le début de la tournée (lot.lastInvG = box, lot.lastInvE = stock événement).
     - Saisie en cours (brouillon) : sur l'appareil seulement (localStorage), une par stock.
     - Le stock n'est jamais bloqué : on retient la quantité de l'appli au moment du comptage (base) ;
       ce qui est vendu entre le comptage et la validation est retiré du compté (finalQty).
     - Après validation : bouton séparé « Envoyer au site » qui ne pousse QUE les SKU comptés
       (inventory.inventoryWoo, vidé au fur et à mesure des envois réussis).
     ═════════════════════════════════════════════════════════════════════════ */

  _drafts: {},   // { general: draft, event: draft }

  POOLS: {
    general: { pool: 'qtyGeneral', stamp: 'lastInvG', label: 'Box (stock général)', short: 'Box', icon: 'package' },
    event:   { pool: 'qtyEvent',   stamp: 'lastInvE', label: 'Stock événement (maison)', short: 'Stock événement', icon: 'tent' }
  },

  /* ───── Calculs (testés dans tests/run.js §44) ───── */

  /* Quantité à enregistrer : le compté, corrigé de ce qui a bougé dans l'appli depuis le comptage (vente, commande, transfert). */
  finalQty(counted, base, now) {
    const c = U.num(counted);
    if (base === undefined || base === null) return Math.max(0, c);
    return Math.max(0, Math.round((c + (U.num(now) - U.num(base))) * 1000) / 1000);
  },

  /* SKU du site touchés par le comptage d'une variante : la sienne + celles des déclinaisons sans stock propre qui en dépendent. */
  skusOf(p, v) {
    const out = [];
    const add = s => { s = String(s || '').trim().toUpperCase(); if (s && !out.includes(s)) out.push(s); };
    add(v.sku);
    (p.variants || []).forEach(x => { if (x !== v && x.virtual && x.parentId === v.id) add(x.sku); });
    return out;
  },

  /* Les 3 listes de l'inventaire (Antho 2026-12-20 : « la liste, on sait que c'est la liste à faire ») :
     todo = à compter · counted = compté, en attente de « Valider » · done = déjà validé dans cette tournée. */
  /* Format d'une variante (Antho 2026-12-20 : « trier les sachets et le vrac » ; les colonnes de 6 étages = grammages,
     boîtes et colonnes de 2 = vrac) : 'gram' = sachet au grammage, 'vrac' = tout le reste (vrac, pièces, tailles). */
  fmtOf(v) { return v && v.mode === 'gram' ? 'gram' : 'vrac'; },
  /* Format d'une ligne : celui de son emplacement quand il est choisi dans Paramètres → Emplacements, sinon celui de la variante. */
  rowFmt(v, loc) { return loc && (loc.fmt === 'gram' || loc.fmt === 'vrac') ? loc.fmt : this.fmtOf(v); },
  /* Emplacement d'une variante parmi ceux du produit : celui du même format (un produit peut être en colonne sachets ET en colonne vrac),
     sinon un emplacement sans format choisi, sinon le premier. */
  _locForVar(list, v) {
    if (!list || !list.length) return null;
    const f = this.fmtOf(v);
    return list.find(l => l.fmt === f) || list.find(l => !l.fmt) || list[0];
  },
  _setFmt(v) { this._draft.filters.fmt = v === 'gram' || v === 'vrac' ? v : ''; this._stay.clear(); this._saveDraft(); this.render(); },

  viewOf(set, done) { return set ? 'counted' : done ? 'done' : 'todo'; },

  /* Une ligne qu'on vient de toucher reste à sa place (clé → liste où elle était) jusqu'à ce que la saisie se calme :
     pas de ligne qui saute sous le doigt pendant qu'on compte. Voir _settle. */
  _stay: new Map(),
  SETTLE_MS: 2500,

  progress(items) {
    return { done: items.filter(r => r.done || r.set).length, total: items.length };
  },

  /* ───── Brouillon ───── */

  _pool() { return this.POOLS[this._draft.type].pool; },
  _stamp() { return this.POOLS[this._draft.type].stamp; },
  _emptyDraft(type) {
    return { type, view: 'todo', entries: {}, base: {}, touched: new Set(), newLots: {}, filters: { q: '', meats: new Set(), locs: new Set(), fmt: '', zero: false } };
  },

  _rounds() {
    const S = Store.state.inventory;
    if (!S.inventoryRounds || typeof S.inventoryRounds !== 'object') S.inventoryRounds = {};
    return S.inventoryRounds;
  },
  _roundStart() {
    const R = this._rounds(), pool = this._pool();
    if (!R[pool] || !R[pool].start) { R[pool] = { start: Date.now() }; Store.save('inventory'); }
    return R[pool].start;
  },
  _newRound(at) {
    this._rounds()[this._pool()] = { start: at || Date.now() };
    Store.save('inventory');
  },
  newRound() {
    U.confirm(`Toutes les lignes du <b>${U.esc(this.POOLS[this._draft.type].label)}</b> repassent « à compter ». Les quantités ne changent pas.`,
      { title: 'Commencer une nouvelle tournée ?', okLabel: 'Nouvelle tournée' }).then(ok => {
      if (!ok) return;
      this._newRound(); this.render();
      U.toast('Nouvelle tournée d\'inventaire commencée.');
    });
  },

  /* ───── Ouverture ───── */

  /* Page #/inventaire (onglet « Inventaire » de la barre du haut, 2026-12-20). Ailleurs dans l'appli : App.go('inventaire'). */
  open() {
    if (typeof App !== 'undefined' && App.current !== 'inventaire' && App.go && typeof location !== 'undefined') return App.go('inventaire');
    if (!this._draft) this._restoreDraft();
    if (!this._draft) {
      let type = 'general';
      try { type = localStorage.getItem('touffu_inv_pool') === 'event' ? 'event' : 'general'; } catch (e) {}
      return this.start(type);
    }
    this._isOpen = true;
    this._saveDraft();
    this.render();
  },

  start(type) {
    type = type === 'event' ? 'event' : 'general';
    if (!this._drafts[type]) this._drafts[type] = this._emptyDraft(type);
    this._draft = this._drafts[type];
    this._isOpen = true;
    try { localStorage.setItem('touffu_inv_pool', type); } catch (e) {}
    this._roundStart();
    this._saveDraft();
    this.render();
  },

  switchPool(type) {
    if (this._draft && this._draft.type === type) return;
    this._stay.clear();
    this.start(type);
  },

  /* ───── Lignes à compter ───── */

  _find(key) {
    const [varId, lotId] = key.split(':');
    for (const p of Store.state.stockM) {
      const v = (p.variants || []).find(x => x.id === varId);
      if (v) {
        const l = (v.lots || []).find(x => x.id === lotId);
        if (l) return { p, v, l };
        const n = this._draft && this._draft.newLots && this._draft.newLots[key];
        return n ? { p, v, l: n.lot, isNew: true } : null;
      }
    }
    return null;
  },

  /* ───── ＋ Autre lot (Antho 2026-12-20) ─────
     « Il n'y a pas que ce numéro de lot là, il y en a un autre » : pendant l'inventaire, on ajoute à un produit
     un lot qui n'était pas prévu dans ce stock (lot connu, à 0 ici) ou un tout nouveau n° de lot, avec sa quantité.
     Un nouveau lot reste dans la saisie (draft.newLots) : il n'est créé dans le stock qu'à « Valider ».
     (Antho 2026-12-28) Comme « ＋ Ajouter un lot » du Stock : il peut venir d'une réception d'achat à ranger (n.src),
     et l'emballage utilisé est demandé juste après « Valider » (voir packNeed / _askPacks). */

  /* Variantes avec un stock propre (celles qu'on compte) */
  _countVars(p) { return (p.variants || []).filter(v => !(v.virtual && Stock.isVirtual(p, v))); },

  /* Lots de la variante pas encore dans la liste : vides dans ce stock et pas saisis */
  otherLots(pId, vId) {
    const p = Store.state.stockM.find(x => x.id === pId), v = p && (p.variants || []).find(x => x.id === vId);
    if (!v || !this._draft) return [];
    const pool = this._pool(), d = this._draft;
    return (v.lots || []).filter(l => U.num(l[pool]) <= 0 && !d.touched.has(this._lotKey(v.id, l.id)));
  },

  /* lotId = lot existant ; sinon fields = { lotNumber, dluo } pour un nouveau lot (repris s'il existe déjà sur la variante).
     Renvoie la clé de la ligne saisie, ou null. */
  addLotEntry(pId, vId, lotId, fields, qty) {
    const d = this._draft;
    const p = Store.state.stockM.find(x => x.id === pId), v = p && (p.variants || []).find(x => x.id === vId);
    if (!d || !v) return null;
    if (!d.newLots) d.newLots = {};
    let id = lotId;
    if (!id) {
      const num = String((fields && fields.lotNumber) || '').trim(), dluo = String((fields && fields.dluo) || '').trim();
      const same = l => String(l.lotNumber || '').trim().toLowerCase() === num.toLowerCase() && String(l.dluo || '').trim() === dluo;
      const ex = (v.lots || []).find(same)
        || Object.values(d.newLots).filter(n => n.vId === v.id).map(n => n.lot).find(same);
      if (ex) id = ex.id;
      else {
        id = U.uid();
        d.newLots[this._lotKey(v.id, id)] = { pId: p.id, vId: v.id, lot: { id, lotNumber: num, dluo, qtyGeneral: 0, qtyEvent: 0 } };
        if (fields && fields.src) d.newLots[this._lotKey(v.id, id)].src = fields.src;
      }
    }
    const key = this._lotKey(v.id, id);
    this.setQty(key, qty);
    if (!d.touched.has(key)) { delete d.newLots[key]; this._saveDraft(); return null; }
    return key;
  },

  /* Fenêtre « ＋ Autre lot » d'un produit */
  addLot(pId) {
    const p = Store.state.stockM.find(x => x.id === pId);
    if (!p || !this._draft) return;
    const vars = this._countVars(p);
    if (!vars.length) return;
    this._alP = p.id;
    // Réceptions d'achat à ranger pour ce produit : n° de lot + DLUO proposés, comme dans le Stock
    this._alPend = (typeof Achats !== 'undefined' && !App.isViewer && !App.isTeam) ? Achats.pendingFor(p.id) : [];
    const P = this.POOLS[this._draft.type];
    U.modal({
      title: '＋ Autre lot — ' + U.esc(p.name),
      okLabel: 'Ajouter à l\'inventaire',
      body: `<p class="muted" style="margin:0 0 10px;">Un lot présent dans le <b>${U.esc(P.short.toLowerCase())}</b> mais pas dans la liste. Il ne sera enregistré qu'avec « Valider ».</p>
        ${vars.length > 1 ? `<div class="fg"><label>Variante</label><select id="al_var" onchange="Inventaire._alDraw()">${vars.map(v => `<option value="${U.esc(v.id)}">${U.esc(Pricing.labelVariant(v))}</option>`).join('')}</select></div>` : `<input type="hidden" id="al_var" value="${U.esc(vars[0].id)}">`}
        <div id="al_lots"></div>
        <div class="fg"><label>Quantité comptée</label><input id="al_qty" class="num" type="text" inputmode="decimal" autocomplete="off" placeholder="compté"></div>`,
      onOk: () => {
        const vId = U.val('al_var'), pick = document.querySelector('input[name="al_lot"]:checked');
        const qty = String(U.val('al_qty')).trim().replace(',', '.');
        if (qty === '' || isNaN(parseFloat(qty))) { U.toast('Indique la quantité comptée.', true); return false; }
        const isNew = !pick || pick.value === '_new';
        if (isNew && !String(U.val('al_num')).trim()) { U.toast('Indique le n° du nouveau lot.', true); return false; }
        const key = this.addLotEntry(p.id, vId, isNew ? null : pick.value, isNew ? { lotNumber: U.val('al_num'), dluo: U.val('al_dluo'), src: this._alSrc() } : null, qty);
        U.closeModal();
        this.render();
        if (key) {
          const el = document.getElementById(this._domKey(key) + '_row');
          if (el) try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
          U.toast('Lot ajouté à la saisie : « Valider » pour l\'enregistrer.');
        }
      }
    });
    this._alDraw();
  },
  _alDraw() {
    const box = document.getElementById('al_lots'); if (!box) return;
    const p = Store.state.stockM.find(x => x.id === this._alP); if (!p) return;
    const vId = U.val('al_var'), v = (p.variants || []).find(x => x.id === vId); if (!v) return;
    const lots = this.otherLots(p.id, v.id);
    const other = this._draft.type === 'event' ? 'qtyGeneral' : 'qtyEvent', otherLbl = this._draft.type === 'event' ? 'box' : 'stock événement';
    const opt = (val, checked, html) => `<label class="inv-lotpick"><input type="radio" name="al_lot" value="${U.esc(val)}" ${checked ? 'checked' : ''} onchange="Inventaire._alNew()"> <span>${html}</span></label>`;
    const pend = this._alPend || [];
    box.innerHTML = `<div class="fg"><label>Lot</label><div class="inv-lotpicks">
        ${lots.map((l, i) => opt(l.id, i === 0, `<b>Lot ${U.esc(l.lotNumber || 'sans n°')}</b>${l.dluo ? ' · DLUO ' + U.frDate(l.dluo) : ''}${U.num(l[other]) > 0 ? ` <span class="muted">· ${U.qty ? U.qty(l[other]) : l[other]} dans le ${otherLbl}</span>` : ''}`)).join('')}
        ${opt('_new', !lots.length, `${U.icon('plus', { size: .9 })} <b>Nouveau n° de lot</b>${pend.length ? ` <span class="muted">· ${pend.length} réception${pend.length > 1 ? 's' : ''} à ranger</span>` : ''}`)}
      </div></div>
      <div id="al_newf" style="display:${lots.length ? 'none' : 'block'};">
        ${pend.length ? `<div class="fg"><label>Provenance (achat à ranger)</label><select id="al_src" onchange="Inventaire._alRecv()"><option value="">— aucune —</option>${pend.map(r => `<option value="${U.esc(r.pid + '|' + r.lid)}" ${pend.length === 1 ? 'selected' : ''}>${U.esc(r.label)}</option>`).join('')}</select></div>` : ''}
        <div class="fg"><label>N° de lot</label><input id="al_num" placeholder="lot fournisseur" autocomplete="off" oninput="Inventaire._alSug()"><div id="al_sug" class="date-quick-btns" style="margin-top:6px;"></div></div>
        ${U.datePickerHTML('al_dluo', 'DLUO')}
      </div>`;
    if (pend.length === 1) this._alRecv();
  },
  /* Réception choisie (val du menu « Provenance ») → { pid, lid }, ou null */
  _alSrc() {
    const val = String(U.val('al_src') || ''); if (!val) return null;
    const [pid, lid] = val.split('|'); return { pid, lid };
  },
  _alRecv() {
    const s = this._alSrc(), r = s && (this._alPend || []).find(x => x.pid === s.pid && x.lid === s.lid); if (!r) return;
    const n = document.getElementById('al_num'), dl = document.getElementById('al_dluo');
    if (n) n.value = r.lot || '';
    if (dl) { dl.value = r.dluo || ''; dl.dispatchEvent(new Event('change')); }
  },
  _alNew() {
    const pick = document.querySelector('input[name="al_lot"]:checked'), f = document.getElementById('al_newf');
    if (f) f.style.display = pick && pick.value === '_new' ? 'block' : 'none';
  },
  /* Suggestions : n° de lot déjà connus (stock, achats) avec leur DLUO */
  _alSug() {
    const box = document.getElementById('al_sug'), q = String(U.val('al_num')).trim().toLowerCase();
    if (!box) return;
    if (!q) { box.innerHTML = ''; return; }
    const all = Stock.knownLots().filter(k => k.lot.toLowerCase().includes(q));
    all.sort((a, b) => (b.lot.toLowerCase() === q) - (a.lot.toLowerCase() === q) || (b.dluo || '').localeCompare(a.dluo || ''));
    this._alSugList = all.slice(0, 8);
    box.innerHTML = this._alSugList.map((k, i) => `<button type="button" class="btn-date-quick" onclick="Inventaire._alPick(${i})">${U.esc(k.lot)}${k.dluo ? ' · DLUO ' + U.frDate(k.dluo) : ' · sans DLUO'}</button>`).join('');
  },
  _alPick(i) {
    const k = (this._alSugList || [])[i]; if (!k) return;
    const n = document.getElementById('al_num'), dl = document.getElementById('al_dluo');
    if (n) n.value = k.lot;
    if (dl && k.dluo) { dl.value = k.dluo; dl.dispatchEvent(new Event('change')); }
    const box = document.getElementById('al_sug'); if (box) box.innerHTML = '';
  },

  /* Emplacements du stock événement : produit → [{ id, name, floor, fmt }] (dans l'ordre des emplacements, un par emplacement) */
  _locOf() {
    const map = new Map();
    (Store.state.inventory.inventoryLocations || []).forEach(loc => {
      (loc.slots || loc.products || []).forEach((s, idx) => {
        (Array.isArray(s) ? s : (s ? [s] : [])).forEach(pid => {
          const list = map.get(pid) || [];
          if (list.some(x => x.id === loc.id)) return;
          list.push({ id: loc.id, name: loc.name || '(sans nom)', floor: loc.type === 'column' ? idx + 1 : 0, fmt: loc.fmt || '' });
          map.set(pid, list);
        });
      });
    });
    return map;
  },

  /* Toutes les lignes (un lot = une ligne) du stock choisi, filtres de viande / emplacement / recherche appliqués.
     opts.view = seulement la liste « todo » / « counted » / « done » (voir viewOf ; sans = toutes les lignes, pour les compteurs). */
  _items(opts = {}) {
    const d = this._draft, pool = this._pool(), stampK = this._stamp(), start = this._roundStart();
    const f = d.filters, locOf = d.type === 'event' ? this._locOf() : null;
    const out = [];
    Store.state.stockM.forEach(p => {
      const meat = p.meatType || 'Autre';
      if (!opts.noMeat && f.meats.size && !f.meats.has(meat)) return;
      if (f.q && f.q.trim() && !U.has(p.name, f.q)) return;
      const pLocs = locOf ? (locOf.get(p.id) || []) : null;
      (p.variants || []).forEach(v => {
        if (v.virtual && Stock.isVirtual(p, v)) return;   // lot sans stock propre : compté via sa variante principale
        const loc = pLocs ? this._locForVar(pLocs, v) : null;
        if (locOf && !opts.noLoc && f.locs.size && !f.locs.has(loc ? loc.id : '_nc')) return;
        const fmt = this.rowFmt(v, loc);
        if (!opts.noFmt && f.fmt && fmt !== f.fmt) return;
        const lots = (v.lots || []).concat(Object.values(d.newLots || {}).filter(n => n.vId === v.id).map(n => n.lot));
        const last = (v.lots || [])[(v.lots || []).length - 1];
        lots.forEach(l => {
          const key = this._lotKey(v.id, l.id), cur = U.num(l[pool]);
          const set = d.touched.has(key);
          const other = U.num(pool === 'qtyGeneral' ? l.qtyEvent : l.qtyGeneral);
          // Lots vides ici : montrés si on le demande (produit retrouvé, mal rangé…) — lot présent dans l'autre stock, ou dernier lot de la variante
          if (cur <= 0 && !set && !(f.zero && (other > 0 || l === last))) return;
          const done = U.num(l[stampK]) >= start;
          if (opts.view && (this._stay.get(key) || this.viewOf(set, done)) !== opts.view) return;   // opts.view = une des 3 listes (affichage)
          out.push({ key, p, v, l, cur, meat, loc, fmt, set, done, at: U.num(l[stampK]) });
        });
      });
    });
    return out;
  },

  /* ───── Affichage ───── */

  render() {
    if (!this._draft) return this.open();
    const d = this._draft, f = d.filters;
    const items = this._items({ view: d.view || 'todo' });
    const scope = this._items();
    const prog  = this.progress(scope);
    const pct   = prog.total ? Math.round(prog.done / prog.total * 100) : 0;
    const start = this._roundStart();
    const startStr = new Date(start).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
    const nSet  = d.touched.size;
    const pendL = Store.state.inventory.inventoryWoo || [];
    const pend  = pendL.length && Woo._canPush() ? this.siteReport(pendL).rows.length : 0;   // le nombre du bouton = le nombre de produits du listing

    // Groupes : par emplacement (stock événement) ou par type de viande (box)
    const groups = new Map();
    items.forEach(r => {
      const gk = d.type === 'event' ? (r.loc ? r.loc.id : '_nc') : r.meat;
      if (!groups.has(gk)) groups.set(gk, { title: d.type === 'event' ? (r.loc ? r.loc.name : 'Pas encore rangé') : r.meat, rows: [] });
      groups.get(gk).rows.push(r);
    });
    let gList = [...groups.entries()];
    if (d.type === 'event') {
      const order = (Store.state.inventory.inventoryLocations || []).map(l => l.id);
      gList.sort(([a], [b]) => (a === '_nc' ? 1e9 : order.indexOf(a)) - (b === '_nc' ? 1e9 : order.indexOf(b)));
    } else gList.sort(([a], [b]) => a.localeCompare(b, 'fr'));

    const body = gList.map(([gk, g]) => {
      const gp = this.progress(g.rows);
      const byProd = new Map();
      g.rows.forEach(r => { if (!byProd.has(r.p.id)) byProd.set(r.p.id, []); byProd.get(r.p.id).push(r); });
      const prods = [...byProd.values()].sort((a, b) => d.type === 'event'
        ? ((a[0].loc ? a[0].loc.floor : 0) - (b[0].loc ? b[0].loc.floor : 0)) || a[0].p.name.localeCompare(b[0].p.name, 'fr')
        : a[0].p.name.localeCompare(b[0].p.name, 'fr'));
      return `<section class="card inv-group">
        <header class="inv-group-head">
          <h2>${gk === '_nc' ? U.icon('triangle-alert', { tone: 'warn' }) : U.icon(d.type === 'event' ? 'warehouse' : 'beef')} ${U.esc(g.title)}</h2>
          <span class="badge ${gp.done === gp.total ? 'ok' : ''}">${gp.done === gp.total ? U.icon('circle-check') + ' ' : ''}${gp.done}/${gp.total} compté${gp.done > 1 ? 's' : ''}</span>
        </header>
        ${prods.map(rows => this._prodHTML(rows)).join('')}
      </section>`;
    }).join('');

    const view = d.view || 'todo';
    const nView = { todo: 0, counted: 0, done: 0 };
    scope.forEach(r => { nView[this.viewOf(r.set, r.done)]++; });
    const tab = (v, ico, label, help) => `<button type="button" class="inv-tab${view === v ? ' on' : ''}" onclick="Inventaire.setView('${v}')" aria-pressed="${view === v}" title="${help}">${U.icon(ico)} <span>${label}</span> <b class="num" id="inv-tab-${v}">${nView[v]}</b></button>`;
    const tabs = `<div class="inv-tabs" role="group" aria-label="Liste affichée">
        ${tab('todo', 'clipboard-list', 'À compter', 'Ce qui reste à compter')}
        ${tab('counted', 'hourglass', 'Comptés, à valider', 'Comptés mais pas encore enregistrés : « Valider » les enregistre')}
        ${tab('done', 'circle-check', 'Validés', 'Déjà enregistrés dans cette tournée')}
      </div>`;
    const sel = f.q || f.meats.size || f.locs.size;
    const emptyMsg = {
      todo: !scope.length ? 'Aucune ligne ne correspond à cette sélection.'
        : nView.counted ? `${U.icon('circle-check', { tone: 'ok' })} Tout est compté${sel ? ' dans cette sélection' : ''}. Il ne reste qu'à valider. <button class="btn-cta btn-sm" onclick="Inventaire.validate()">${U.icon('circle-check')} Valider (${nView.counted})</button>`
        : `${U.icon('circle-check', { tone: 'ok' })} Tout est compté et validé${sel ? ' dans cette sélection' : ''} pour cette tournée.`,
      counted: 'Rien en attente : les lignes comptées arrivent ici quelques secondes après la saisie.',
      done: 'Rien de validé dans cette tournée pour l\'instant.'
    }[view];
    const empty = !items.length
      ? `<div class="card empty" style="padding:18px;">${emptyMsg}${d.type === 'event' && view === 'todo' && !(Store.state.inventory.inventoryLocations || []).length ? ` <button class="btn btn-ghost btn-sm" onclick="App.go('params')">Ranger les produits : Paramètres → Emplacements</button>` : ''}</div>`
      : '';

    App.mount(`
      <div class="view-title inv-title">
        <div><h1>${U.icon('clipboard-list')} Inventaire</h1>
          <p class="muted">Compte une partie, valide, reviens plus tard pour la suite. Le stock reste utilisable pendant ce temps.</p>${this._sitePillHTML()}</div>
        ${U.seg(['general', 'event'].map(t => ({ l: U.icon(this.POOLS[t].icon) + ' ' + this.POOLS[t].short, on: d.type === t, js: `Inventaire.switchPool('${t}')` })), { label: 'Stock à compter' })}
      </div>

      <div class="card inv-bar">
        <button class="btn btn-ghost btn-sm inv-back" onclick="Inventaire.close()">← Stock</button>
        <div class="inv-prog" title="Lignes comptées dans la tournée commencée le ${startStr}">
          <div class="inv-prog-txt"><b class="num">${prog.done}/${prog.total}</b> compté${prog.done > 1 ? 's' : ''} <span class="muted">· tournée du ${startStr}</span></div>
          <div class="inv-prog-bar"><span style="width:${pct}%"></span></div>
        </div>
        ${nSet ? `<button class="btn btn-ghost btn-sm" onclick="Inventaire.clearEntries()" title="Effacer les saisies pas encore validées">${U.icon('x')} Effacer</button>` : ''}
        <button type="button" class="btn btn-ghost btn-sm inv-next" onpointerdown="event.preventDefault()" onmousedown="event.preventDefault()" onclick="Inventaire._nextFromFocus()" title="Ligne suivante (le pavé numérique du téléphone n'a pas de touche Entrée)">Suivant ↓</button>
        <button id="inv-validate" class="btn-cta btn-sm" onclick="Inventaire.validate()" ${nSet ? '' : 'disabled'}>${U.icon('circle-check')} Valider <span id="inv-nset" class="num">${nSet ? '(' + nSet + ')' : ''}</span></button>
        ${pend && Woo._canPush() ? `<button class="btn btn-ghost btn-sm inv-site" onclick="Inventaire.pushSite()" title="Envoyer au site le stock des produits comptés (et seulement eux)">${U.icon('globe')} Envoyer au site <span class="num">(${pend})</span></button>` : ''}
        ${tabs}
      </div>

      ${this._filtersHTML(scope)}
      <div id="invBody">${body}${empty}</div>
      <div class="frow inv-foot">
        <button class="btn btn-ghost btn-sm" onclick="Inventaire.newRound()">${U.icon('refresh-cw')} Nouvelle tournée</button>
      </div>
      ${this._historyHTML()}`);
    // La barre de l'inventaire se colle JUSTE sous la barre du haut (elle-même collée) : sa hauteur change avec la largeur
    try { const nav = document.querySelector('.topnav'); if (nav && nav.getBoundingClientRect) document.documentElement.style.setProperty('--inv-top', Math.round(nav.getBoundingClientRect().height + 16) + 'px'); } catch (e) {}
    this._watchTyping();
  },
  /* Téléphone (2026-12-10) : pendant la saisie d'une quantité, la barre du haut montre « Suivant » (le pavé numérique n'a pas de touche Entrée). */
  _watchTyping() {
    if (this._typingOn || typeof document === 'undefined' || !document.addEventListener) return;
    this._typingOn = true;
    const sync = () => { const a = document.activeElement; document.body.classList.toggle('inv-typing', !!(a && a.classList && a.classList.contains('inv-qty'))); };
    document.addEventListener('focusin', sync);
    document.addEventListener('focusout', () => { setTimeout(sync, 0); if (this._stay.size) this._scheduleSettle(); });
    /* (Antho 2026-12-20) La barre collée (progression, Valider, 3 listes) s'efface quand on descend et revient dès qu'on remonte un peu :
       plus besoin de remonter toute la page pour passer d'une liste à l'autre. Jamais cachée pendant la saisie (bouton « Suivant »). */
    let lastY = window.scrollY || 0;
    window.addEventListener('scroll', () => {
      const y = window.scrollY || 0, dy = y - lastY;
      if (Math.abs(dy) < 8) return;
      const hide = dy > 0 && y > 260 && typeof App !== 'undefined' && App.current === 'inventaire' && !document.body.classList.contains('inv-typing');
      document.body.classList.toggle('inv-bar-hide', hide);
      lastY = y;
    }, { passive: true });
  },
  _nextFromFocus() {
    const a = document.activeElement;
    if (a && a.classList && a.classList.contains('inv-qty')) return this._focusNext(a, 1);
    const first = [...document.querySelectorAll('.inv-qty')].find(x => !String(x.value).trim());
    if (first) { first.focus(); try { first.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {} }
  },

  _filtersHTML(scope) {
    const d = this._draft, f = d.filters;
    // Compteurs par viande / emplacement : sur tout le stock choisi (sans ce filtre-là)
    const base = this._items({ all: true, noMeat: true, noLoc: true });
    const fmts = { gram: { done: 0, total: 0 }, vrac: { done: 0, total: 0 } };
    this._items({ noFmt: true }).forEach(r => { const m = fmts[r.fmt]; m.total++; if (r.done || r.set) m.done++; });
    const meats = new Map();
    base.forEach(r => { const m = meats.get(r.meat) || { done: 0, total: 0 }; m.total++; if (r.done || r.set) m.done++; meats.set(r.meat, m); });
    const chip = (on, js, label, c) => `<button type="button" class="inv-chip${on ? ' on' : ''}${c && c.total && c.done === c.total ? ' full' : ''}" onclick="${js}" aria-pressed="${on}">
        ${c && c.total && c.done === c.total ? U.icon('circle-check') : ''}${label}${c ? ` <span class="num">${c.done}/${c.total}</span>` : ''}</button>`;
    const meatChips = [...meats.entries()].sort(([a], [b]) => a.localeCompare(b, 'fr'))
      .map(([m, c]) => chip(f.meats.has(m), `Inventaire._toggleMeat('${U.esc(m).replace(/'/g, "\\'")}')`, U.esc(m), c)).join('');
    let locChips = '';
    if (d.type === 'event') {
      const locs = new Map();
      base.forEach(r => { const k = r.loc ? r.loc.id : '_nc'; const m = locs.get(k) || { name: r.loc ? r.loc.name : 'Pas encore rangé', done: 0, total: 0 }; m.total++; if (r.done || r.set) m.done++; locs.set(k, m); });
      const order = (Store.state.inventory.inventoryLocations || []).map(l => l.id);
      locChips = [...locs.entries()].sort(([a], [b]) => (a === '_nc' ? 1e9 : order.indexOf(a)) - (b === '_nc' ? 1e9 : order.indexOf(b)))
        .map(([k, c]) => chip(f.locs.has(k), `Inventaire._toggleLoc('${U.esc(k)}')`, U.esc(c.name), c)).join('');
    }
    const fmtChips = fmts.gram.total && fmts.vrac.total ? `<div class="inv-chips"><span class="inv-lbl">Format</span>${chip(!f.fmt, "Inventaire._setFmt('')", 'Tous')}${chip(f.fmt === 'gram', "Inventaire._setFmt('gram')", 'Sachets', fmts.gram)}${chip(f.fmt === 'vrac', "Inventaire._setFmt('vrac')", 'Vrac et pièces', fmts.vrac)}</div>` : '';
    return `<div class="card inv-filters">
      <input id="inv-search" type="search" placeholder="Rechercher un produit…" value="${U.esc(f.q)}" autocomplete="off"
        oninput="Inventaire._setQ(this.value)">
      ${locChips ? `<div class="inv-chips"><span class="inv-lbl">Emplacement</span>${chip(!f.locs.size, 'Inventaire._clearLocs()', 'Tous')}${locChips}</div>` : ''}
      ${fmtChips}
      <div class="inv-chips"><span class="inv-lbl">Viande</span>${chip(!f.meats.size, 'Inventaire._clearMeats()', 'Toutes')}${meatChips}</div>
      <div class="inv-chips">
        <label class="inv-check"><input type="checkbox" ${f.zero ? 'checked' : ''} onchange="Inventaire._setFlag('zero',this.checked)"> Montrer aussi les lots à 0 ici</label>
      </div>
    </div>`;
  },

  _prodHTML(rows) {
    const p = rows[0].p, loc = rows[0].loc;
    return `<div class="inv-prod">
      <div class="inv-prod-head"><b>${U.esc(p.name)}</b>${loc && loc.floor ? ` <span class="badge">étage ${loc.floor}</span>` : ''}</div>
      ${rows.map(r => this._rowHTML(r)).join('')}
      ${this._countVars(p).length ? `<button type="button" class="btn btn-ghost btn-sm inv-addlot" onclick="Inventaire.addLot('${U.esc(p.id)}')" title="Un autre n° de lot de ce produit est là : l'ajouter avec sa quantité">${U.icon('plus', { size: .9 })} Autre lot</button>` : ''}
    </div>`;
  },

  _rowHTML(r) {
    const d = this._draft, k = r.key, dk = this._domKey(k);
    const lots = (r.v.lots || []).filter(l => U.num(l[this._pool()]) > 0).length;
    const meta = [
      r.l.lotNumber ? 'Lot ' + U.esc(r.l.lotNumber) : '',
      d.newLots && d.newLots[k] ? '<b>nouveau lot</b>' : '',
      r.l.dluo ? 'DLUO ' + U.esc(U.fmtDate ? U.fmtDate(r.l.dluo) : r.l.dluo) : '',
      lots > 1 ? `${lots} lots` : ''
    ].filter(Boolean).join(' · ');
    const doneStr = r.done && !r.set
      ? `<span class="inv-state ok">${U.icon('circle-check')} compté le ${new Date(r.at).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })}</span>`
      : r.set ? '<span class="inv-state ok">compté, à valider</span>' : '<span class="inv-state">à compter</span>';
    const val = r.set ? d.entries[k] : '';
    const delta = r.set ? U.num(d.entries[k]) - U.num(d.base[k] !== undefined ? d.base[k] : r.cur) : 0;
    return `<div class="inv-row${r.set ? ' is-set' : ''}${r.done && !r.set ? ' is-done' : ''}" id="${dk}_row">
      <div class="inv-what">
        <div class="inv-var">${U.esc(Pricing.labelVariant(r.v))}</div>
        <div class="inv-meta muted">${meta}${meta ? ' · ' : ''}<span id="${dk}_st">${doneStr}</span></div>
      </div>
      <div class="inv-cur"><small>Appli</small><b class="num">${U.qty ? U.qty(r.cur) : r.cur}</b></div>
      <button type="button" id="${dk}_eq" class="inv-same${this._isSame(k) ? ' on' : ''}" onclick="Inventaire.confirmQty('${k}', true, true)" title="Même quantité que l'appli (${r.cur}). Retoucher pour annuler." aria-label="Quantité juste : ${r.cur}" aria-pressed="${this._isSame(k)}">${U.icon('circle-check')}<span>=</span></button>
      <div class="inv-in">
        <input id="${dk}" class="inv-qty num" type="text" inputmode="${r.v.mode === 'vrac' ? 'decimal' : 'numeric'}"${r.v.mode === 'vrac' ? '' : ' pattern="[0-9]*"'} enterkeyhint="next" autocomplete="off" placeholder="compté"
          value="${val}" aria-label="Quantité comptée" onfocus="this.select()"
          oninput="Inventaire.setQty('${k}',this.value)" onkeydown="Inventaire._key(event,'${k}')">
        <span id="${dk}_d" class="inv-delta ${delta > 0 ? 'up' : delta < 0 ? 'down' : ''}">${r.set && delta ? (delta > 0 ? '+' : '−') + Math.abs(delta) : ''}</span>
      </div>
    </div>`;
  },

  /* ───── Historique (2026-12-20, Antho) : deux onglets, « Mises à jour du site » (chaque envoi de stock à WooCommerce fait par l'appli,
     Woo.pushLog) et « Inventaires » (validations). En tête : la dernière mise à jour du site et si le dernier inventaire y est parti,
     pour décider d'envoyer / forcer maintenant ou pas. ───── */
  _histTab: 'site',
  setHistTab(t) { this._histTab = t === 'inv' ? 'inv' : 'site'; this.render(); },
  goHist() {
    this._histTab = 'site'; this.render();
    const el = document.getElementById('invHist'); if (el && el.scrollIntoView) try { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) {}
  },
  /* « à l'instant », « il y a 12 min », « il y a 3 h », « hier à 18:02 », « il y a 4 jours », puis la date */
  ago(ts, now = Date.now()) {
    const d = new Date(ts), min = Math.floor((now - ts) / 60000);
    const hm = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    if (min < 1) return 'à l\'instant';
    if (min < 60) return `il y a ${min} min`;
    const day = x => { const y = new Date(x); y.setHours(0, 0, 0, 0); return y.getTime(); };
    const days = Math.round((day(now) - day(ts)) / 86400000);
    if (days === 0) return `il y a ${Math.floor(min / 60)} h`;
    if (days === 1) return `hier à ${hm}`;
    if (days < 7) return `il y a ${days} jours`;
    return 'le ' + d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  },
  _dateStr(ts) {
    const d = new Date(ts);
    return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' à ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  },
  /* État résumé pour la pastille du titre et l'en-tête de l'historique */
  siteStatus() {
    const last = Woo.lastSitePush(), lastInv = (Store.state.inventory.inventoryHistory || [])[0] || null;
    const pend = (Store.state.inventory.inventoryWoo || []).length;
    return { last, lastInv, pend, invWaiting: !!(lastInv && lastInv.siteWait) };
  },
  _sitePillHTML() {
    const st = this.siteStatus();
    if (!st.last && !st.lastInv) return '';
    const warn = st.pend > 0;
    return `<button type="button" class="badge inv-site-pill${warn ? ' warn' : ''}" onclick="Inventaire.goHist()" title="Voir l'historique des mises à jour du site">
      ${U.icon('globe')} ${st.last ? 'Site mis à jour ' + this.ago(st.last.at) : 'Site jamais mis à jour depuis l\'appli'}${warn ? ` · <span class="num">${st.pend}</span> compté${st.pend > 1 ? 's' : ''} à envoyer` : ''}</button>`;
  },
  _historyHTML() {
    const st = this.siteStatus(), can = Woo._canPush(), tab = this._histTab;
    const lastLine = st.last
      ? `Dernière mise à jour du site : <b>${this.ago(st.last.at)}</b> <span class="muted">(${this._dateStr(st.last.at)} · ${U.esc(Woo.PUSH_SRC[st.last.src] || st.last.src)} · <span class="num">${st.last.updated}</span> stock${st.last.updated > 1 ? 's' : ''} modifié${st.last.updated > 1 ? 's' : ''})</span>`
      : 'Aucune mise à jour du site enregistrée depuis l\'appli.';
    const inv = st.lastInv;
    const invLine = !inv ? '' : `Dernier inventaire validé : <b>${this.ago(inv.date)}</b> <span class="muted">(${inv.type === 'qtyEvent' ? 'stock événement' : 'box'}${(inv.meatTypes || []).length ? ' · ' + U.esc(inv.meatTypes.join(', ')) : ''})</span> ·
      ${inv.siteWait ? `<span class="inv-site-state warn">${U.icon('triangle-alert')} pas encore envoyé au site</span>`
        : inv.siteAt ? `<span class="inv-site-state ok">${U.icon('circle-check')} envoyé au site ${this.ago(inv.siteAt)}</span>`
        : (inv.skus || []).length ? '<span class="muted">envoi non suivi (avant l\'historique)</span>' : '<span class="muted">rien à envoyer</span>'}`;
    const acts = can ? `<div class="inv-site-acts">
        ${st.pend ? `<button class="btn-cta btn-sm" onclick="Inventaire.pushSite()">${U.icon('globe')} Envoyer les produits comptés <span class="num">(${st.pend})</span></button>` : ''}
        <button class="btn btn-ghost btn-sm" onclick="Woo.forceAll()" title="Renvoie au site le stock de tous les produits avec SKU (choix de la catégorie dans Synchro → Site)">${U.icon('refresh-cw')} Forcer tout le stock · ${U.esc(Woo.FORCE_CATS[Woo.forceCat()])}</button>
      </div>` : '';

    let list = '';
    if (tab === 'site') {
      const log = Woo.pushLog();
      if (!log.length) list = '<p class="muted inv-hist-empty">Aucun envoi enregistré pour l\'instant : le prochain envoi de stock au site (inventaire, vente, bouton globe, Forcer) apparaîtra ici.</p>';
      else {
        const names = new Map(Woo.lines().map(l => [String(l.sku).toUpperCase(), l.name]));
        const rows = log.map(e => {
          const by = e.by ? (typeof Team !== 'undefined' ? Team.name(e.by) : e.by) : '';
          const what = e.err
            ? `<span class="inv-site-state warn">${U.icon('triangle-alert')} échec : ${U.esc(e.err)}</span>`
            : `<span class="num">${e.sent}</span> envoyé${e.sent > 1 ? 's' : ''} · <b class="num">${e.updated}</b> modifié${e.updated > 1 ? 's' : ''}${e.unchanged ? ` · <span class="num">${e.unchanged}</span> déjà juste${e.unchanged > 1 ? 's' : ''}` : ''}${e.notFound ? ` · <span class="inv-site-state warn"><span class="num">${e.notFound}</span> introuvable${e.notFound > 1 ? 's' : ''}</span>` : ''}${e.errors ? ` · <span class="inv-site-state warn"><span class="num">${e.errors}</span> refusé${e.errors > 1 ? 's' : ''}</span>` : ''}`;
          const head = `<span class="num"><b>${this._dateStr(e.at)}</b></span>
            <span class="badge">${U.esc(Woo.PUSH_SRC[e.src] || e.src)}${e.cat && Woo.FORCE_CATS[e.cat] ? ' · ' + U.esc(Woo.FORCE_CATS[e.cat]) : ''}</span>
            ${by ? `<span class="muted">${U.esc(by)}</span>` : ''}
            <span class="inv-hist-what muted">${what}</span>`;
          const det = [...(e.up || []).map(k => `<li>${U.esc(names.get(String(k).toUpperCase()) || k)} <span class="muted">(${U.esc(k)})</span></li>`),
            ...(e.nf || []).map(k => `<li class="inv-site-state warn">${U.esc(k)} : introuvable sur le site</li>`)];
          return det.length
            ? `<details class="inv-hist-row inv-push"><summary>${head}</summary><ul class="inv-push-list">${det.join('')}${e.updated > (e.up || []).length ? '<li class="muted">…</li>' : ''}</ul></details>`
            : `<div class="inv-hist-row">${head}</div>`;
        });
        list = U.fold('invPushLog', rows.length, rows.join(''), { unit: 'envois' });
      }
    } else {
      const hist = (Store.state.inventory.inventoryHistory || []).slice(0, 30);
      if (!hist.length) list = '<p class="muted inv-hist-empty">Aucun inventaire validé pour l\'instant.</p>';
      else {
        const rows = hist.map(h => `<div class="inv-hist-row">
          <span class="num"><b>${this._dateStr(h.date)}</b></span>
          <span class="badge">${h.type === 'qtyEvent' ? 'Stock événement' : 'Box'}</span>
          <span class="inv-hist-what">${U.esc((h.meatTypes || []).join(', '))}</span>
          <span class="muted num">${h.checked !== undefined ? h.checked + ' compté' + (h.checked > 1 ? 's' : '') + ' · ' : ''}${h.count} écart${h.count > 1 ? 's' : ''}</span>
          ${h.siteWait ? `<span class="inv-site-state warn">${U.icon('globe')} pas encore sur le site</span>` : h.siteAt ? `<span class="inv-site-state ok">${U.icon('globe')} site ${this.ago(h.siteAt)}</span>` : ''}
        </div>`);
        list = U.fold('invHistList', rows.length, rows.join(''), { unit: 'inventaires' });
      }
    }
    return `<section class="card inv-hist" id="invHist">
      <header class="inv-hist-head">
        <h2>${U.icon('clock')} Historique</h2>
        ${U.seg([{ l: U.icon('globe') + ' Mises à jour du site', on: tab === 'site', js: "Inventaire.setHistTab('site')" }, { l: U.icon('clipboard-list') + ' Inventaires', on: tab === 'inv', js: "Inventaire.setHistTab('inv')" }], { sm: true, label: 'Historique affiché' })}
      </header>
      <div class="inv-site-status">
        <p>${U.icon('globe')} ${lastLine}</p>
        ${invLine ? `<p>${U.icon('clipboard-list')} ${invLine}</p>` : ''}
        ${acts}
      </div>
      <div class="inv-hist-body">${list}</div>
      ${tab === 'site' ? '<p class="muted inv-hist-note">Seuls les envois faits par l\'appli sont notés. Une commande passée sur le site baisse son stock toute seule, sans passer par ici.</p>' : ''}
    </section>`;
  },

  /* ───── Filtres ───── */

  _toggleMeat(m) { const s = this._draft.filters.meats; s.has(m) ? s.delete(m) : s.add(m); this._saveDraft(); this.render(); },
  _clearMeats()  { this._draft.filters.meats.clear(); this._saveDraft(); this.render(); },
  _toggleLoc(k)  { const s = this._draft.filters.locs; s.has(k) ? s.delete(k) : s.add(k); this._saveDraft(); this.render(); },
  _clearLocs()   { this._draft.filters.locs.clear(); this._saveDraft(); this.render(); },
  _setFlag(k, v) { this._draft.filters[k] = !!v; this._saveDraft(); this.render(); },
  _setQ(q) {
    this._draft.filters.q = q; this._saveDraft();
    clearTimeout(this._qT);
    this._qT = setTimeout(() => { this.render(); U.refocus('inv-search'); }, 180);
  },

  /* ───── Saisie ───── */

  /* Entrée = ligne suivante (champ vide + Entrée = « quantité juste ») ; Maj+Entrée = ligne précédente. */
  _key(ev, key) {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    if (!ev.shiftKey && String(ev.target.value).trim() === '') this.confirmQty(key, true);
    this._focusNext(ev.target, ev.shiftKey ? -1 : 1);
  },
  _focusNext(el, dir) {
    const all = [...document.querySelectorAll('.inv-qty')];
    const i = all.indexOf(el);
    const n = all[i + dir];
    if (n) { n.focus(); try { n.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {} }
    else if (dir > 0) { el.blur(); U.toast('Fin de la liste : « Valider » enregistre ce qui est compté.'); }
  },

  /* Bouton vert « = » (toggle = true) : 1er toucher = quantité juste, 2e toucher = annulé (Antho 2026-12-20, « si c'est un misclick »).
     Il ne déplace plus le curseur ni la page : avant, la ligne suivante remontait sous le doigt et un 2e toucher la validait par erreur. */
  confirmQty(key, keepFocus, toggle) {
    if (!this._draft) return;
    const it = this._find(key);
    if (!it) return;
    const cur = U.num(it.l[this._pool()]);
    const inp = typeof document !== 'undefined' && document.getElementById ? document.getElementById(this._domKey(key)) : null;
    if (toggle && this._isSame(key)) {
      if (inp) inp.value = '';
      this.setQty(key, '');
      return;
    }
    if (inp) inp.value = cur;
    this.setQty(key, String(cur));
    if (!keepFocus && inp) this._focusNext(inp, 1);
  },
  /* Ligne confirmée « quantité juste » (saisie = stock de l'appli au moment du comptage) */
  _isSame(key) {
    const d = this._draft;
    return !!(d && d.touched.has(key) && key in d.base && U.num(d.entries[key]) === U.num(d.base[key]));
  },

  setView(v) {
    if (!this._draft || !['todo', 'counted', 'done'].includes(v)) return;
    this._stay.clear(); clearTimeout(this._settleT);
    this._draft.view = v; this._saveDraft(); this.render();
    try { const b = document.querySelector('.inv-bar'); if (b && window.scrollY > b.offsetTop) window.scrollTo(0, 0); } catch (e) {}
  },

  /* Quelques secondes après la dernière saisie (et quand plus aucun champ n'est en cours), les lignes touchées rejoignent leur liste :
     « À compter » ne garde que ce qui reste à faire. Jamais pendant qu'on tape ni avec une fenêtre ouverte. */
  _scheduleSettle() {
    clearTimeout(this._settleT);
    if (!this._stay.size || typeof setTimeout === 'undefined') return;
    this._settleT = setTimeout(() => this._settle(), this.SETTLE_MS);
  },
  _settle() {
    if (!this._draft || !this._stay.size) return;
    if (typeof document === 'undefined' || !document.querySelector) { this._stay.clear(); return; }
    if (typeof App !== 'undefined' && App.current !== 'inventaire') { this._stay.clear(); return; }
    const a = document.activeElement;
    if ((a && a.classList && a.classList.contains('inv-qty')) || (typeof Store !== 'undefined' && Store._modalOpen && Store._modalOpen())) return this._scheduleSettle();
    const d = this._draft, start = this._roundStart(), stampK = this._stamp(), view = d.view || 'todo';
    let moving = 0;
    this._stay.forEach((was, key) => {
      const it = this._find(key);
      const now = it ? this.viewOf(d.touched.has(key), U.num(it.l[stampK]) >= start) : null;
      if (was === view && now !== view) {
        const row = document.getElementById(this._domKey(key) + '_row');
        if (row && row.classList) { row.classList.add('is-leaving'); moving++; }
      }
    });
    const go = () => { this._stay.clear(); const y = window.scrollY; this.render(); try { window.scrollTo(0, y); } catch (e) {} };
    if (moving) setTimeout(go, 260); else go();
  },

  setQty(key, val) {
    if (!this._draft) return;
    const d = this._draft, it = this._find(key);
    if (!this._stay.has(key)) this._stay.set(key, d.view || 'todo');
    this._scheduleSettle();
    const s = String(val === undefined || val === null ? '' : val).trim().replace(',', '.');
    if (s === '' || isNaN(parseFloat(s))) {
      delete d.entries[key]; delete d.base[key]; d.touched.delete(key);
      if (d.newLots && d.newLots[key]) { delete d.newLots[key]; this._saveDraft(); if (typeof document !== 'undefined' && document.getElementById && document.getElementById(this._domKey(key) + '_row')) this.render(); return; }
    } else {
      d.entries[key] = Math.max(0, parseFloat(s));
      if (!d.touched.has(key) || !(key in d.base)) d.base[key] = it ? U.num(it.l[this._pool()]) : 0;   // quantité de l'appli au moment du comptage
      d.touched.add(key);
    }
    this._saveDraft();
    this._paintRow(key);
  },

  /* Mise à jour sur place (pas de redessin : le clavier du téléphone reste ouvert) */
  _paintRow(key) {
    if (typeof document === 'undefined' || !document.getElementById) return;
    const d = this._draft, dk = this._domKey(key);
    const row = document.getElementById(dk + '_row');
    const set = d.touched.has(key);
    if (row && row.classList) { row.classList.toggle('is-set', set); if (set) row.classList.remove('is-done'); }
    const st = document.getElementById(dk + '_st');
    if (st) st.innerHTML = set ? `<span class="inv-state ok">compté, à valider</span>` : '<span class="inv-state">à compter</span>';
    const dEl = document.getElementById(dk + '_d');
    if (dEl) {
      const delta = set ? U.num(d.entries[key]) - U.num(d.base[key]) : 0;
      dEl.textContent = set && delta ? (delta > 0 ? '+' : '−') + Math.abs(delta) : '';
      dEl.className = 'inv-delta ' + (delta > 0 ? 'up' : delta < 0 ? 'down' : '');
    }
    this._paintTabs();
    const eq = document.getElementById(dk + '_eq');
    if (eq && eq.classList) { const on = this._isSame(key); eq.classList.toggle('on', on); eq.setAttribute('aria-pressed', String(on)); }
    const n = d.touched.size;
    const nEl = document.getElementById('inv-nset'); if (nEl) nEl.textContent = n ? '(' + n + ')' : '';
    const b = document.getElementById('inv-validate'); if (b) b.disabled = !n;
  },

  /* Compteurs des 3 listes, mis à jour à chaque saisie (la ligne, elle, ne bouge qu'après _settle) */
  _paintTabs() {
    if (!document.getElementById('inv-tab-todo')) return;
    const n = { todo: 0, counted: 0, done: 0 };
    this._items().forEach(r => { n[this.viewOf(r.set, r.done)]++; });
    Object.keys(n).forEach(v => { const el = document.getElementById('inv-tab-' + v); if (el) el.textContent = n[v]; });
  },

  clearEntries() {
    const n = this._draft.touched.size;
    U.confirm(`Effacer les ${n} saisie${n > 1 ? 's' : ''} pas encore validée${n > 1 ? 's' : ''} ? Le stock n'est pas modifié.`, { title: 'Effacer les saisies', okLabel: 'Effacer', danger: true }).then(ok => {
      if (!ok) return;
      const d = this._draft; d.entries = {}; d.base = {}; d.touched = new Set(); d.newLots = {};
      this._stay.clear(); this._saveDraft(); this.render();
    });
  },

  /* ───── Persistance du brouillon (cet appareil) ───── */

  _saveDraft() {
    try {
      const pack = d => d ? {
        type: d.type, view: d.view || 'todo', entries: d.entries, base: d.base, touched: [...d.touched], newLots: d.newLots || {},
        filters: { q: d.filters.q || '', meats: [...d.filters.meats], locs: [...d.filters.locs], fmt: d.filters.fmt || '', zero: !!d.filters.zero }
      } : null;
      localStorage.setItem('touffu_inv_draft', JSON.stringify({
        v: 2, open: !!this._isOpen, cur: this._draft ? this._draft.type : null,
        drafts: { general: pack(this._drafts.general), event: pack(this._drafts.event) }
      }));
    } catch (e) {}
  },
  /* only = true : restaure seulement si l'inventaire était ouvert (retour sur la page Stock, F5) */
  _restoreDraft(onlyOpen) {
    try {
      const raw = localStorage.getItem('touffu_inv_draft');
      if (!raw) return false;
      const j = JSON.parse(raw);
      if (!j) return false;
      const unpack = (d, type) => {
        if (!d) return null;
        const f = d.filters || {};
        return { type, view: ['todo', 'counted', 'done'].includes(d.view) ? d.view : 'todo', entries: d.entries || {}, base: d.base || {}, touched: new Set(d.touched || []), newLots: d.newLots || {},
          filters: { q: f.q || '', meats: new Set(f.meats || []), locs: new Set(f.locs || []), fmt: ['gram', 'vrac'].includes(f.fmt) ? f.fmt : '', zero: !!f.zero } };
      };
      let cur, open;
      if (j.v === 2) {
        this._drafts = { general: unpack(j.drafts && j.drafts.general, 'general'), event: unpack(j.drafts && j.drafts.event, 'event') };
        cur = j.cur; open = j.open;
      } else if (j.type) {   // ancien format (une seule saisie, toujours ouverte)
        this._drafts = {}; this._drafts[j.type] = unpack(j, j.type); cur = j.type; open = true;
      } else return false;
      Object.keys(this._drafts).forEach(k => { if (!this._drafts[k]) delete this._drafts[k]; });
      if (!cur || !this._drafts[cur]) return false;
      if (onlyOpen && !open) return false;
      this._draft = this._drafts[cur];
      this._isOpen = !!open;
      return true;
    } catch (e) { return false; }
  },
  _clearDraft() { try { localStorage.removeItem('touffu_inv_draft'); } catch (e) {} },
  /* Lignes saisies pas encore validées (pour le bouton « Inventaire » de la page Stock) */
  pendingCount() {
    if (this._drafts && Object.keys(this._drafts).length) return Object.values(this._drafts).reduce((a, d) => a + (d ? d.touched.size : 0), 0);
    try {
      const j = JSON.parse(localStorage.getItem('touffu_inv_draft') || 'null');
      if (!j) return 0;
      if (j.v === 2) return ['general', 'event'].reduce((a, k) => a + ((j.drafts && j.drafts[k] && j.drafts[k].touched) || []).length, 0);
      return (j.touched || []).length;
    } catch (e) { return 0; }
  },

  /* ───── Validation (seulement les lignes saisies) ───── */

  _changes() {
    const d = this._draft, pool = this._pool(), out = [];
    [...d.touched].forEach(key => {
      const it = this._find(key);
      if (!it) return;
      const now = U.num(it.l[pool]), base = d.base[key] !== undefined ? U.num(d.base[key]) : now;
      const qty = this.finalQty(d.entries[key], base, now);
      out.push({ key, ...it, counted: U.num(d.entries[key]), base, now, qty, delta: qty - now, moved: now - base });
    });
    return out;
  },

  validate() {
    if (!this._draft || !this._draft.touched.size) return;
    const list = this._changes();
    const diff = list.filter(c => c.delta !== 0);
    const moved = list.filter(c => c.moved !== 0);
    const P = this.POOLS[this._draft.type];
    const rows = diff.map(c => `<div class="inv-chg">
        <span>${U.esc(c.p.name)} · ${U.esc(Pricing.labelVariant(c.v))}${c.l.lotNumber ? ' <span class="muted">(lot ' + U.esc(c.l.lotNumber) + ')</span>' : ''}</span>
        <span class="muted num">${c.now} → ${c.qty}</span>
        <span class="num inv-delta ${c.delta > 0 ? 'up' : 'down'}">${c.delta > 0 ? '+' : '−'}${Math.abs(c.delta)}</span>
      </div>`).join('');
    const skus = [...new Set(list.flatMap(c => this.skusOf(c.p, c.v)))];
    const canSite = Woo._canPush() && Woo.stockItems(skus).length;
    U.modal({
      title: 'Valider ce qui est compté',
      wide: true,
      body: `<p class="muted" style="margin-bottom:10px;">${U.esc(P.label)} · <b>${list.length}</b> ligne${list.length > 1 ? 's' : ''} comptée${list.length > 1 ? 's' : ''} · <b>${diff.length}</b> écart${diff.length > 1 ? 's' : ''}. Le reste du stock n'est pas touché.</p>
        ${diff.length ? `<div class="inv-chg-list">${rows}</div>` : '<p class="muted">Aucun écart : tout ce qui est compté correspond à l\'appli. Les lignes passent quand même en « compté ».</p>'}
        ${moved.length ? `<p class="muted help" style="margin-top:10px;">${U.icon('info')} ${moved.length} ligne${moved.length > 1 ? 's ont' : ' a'} bougé depuis le comptage (vente, commande…) : c'est pris en compte dans le résultat.</p>` : ''}
        ${canSite ? `<p class="muted help" style="margin-top:6px;">${U.icon('globe')} Ensuite, tu pourras envoyer au site le stock de ces produits seulement.</p>` : ''}`,
      okLabel: diff.length ? `Enregistrer ${diff.length} écart${diff.length > 1 ? 's' : ''}` : 'Marquer comme compté',
      onOk: () => {
        const r = this.commit();
        U.closeModal();
        this.render();
        this._askPacks(r.packs, () => this._afterCommit(r));
      }
    });
  },
  _afterCommit(r) {
    if (r && r.skus.length && Woo._canPush() && Woo.stockItems(r.skus).length) this._askSite(r);
    else U.toast(`Inventaire enregistré : ${r.checked} ligne${r.checked > 1 ? 's' : ''} comptée${r.checked > 1 ? 's' : ''}, ${r.changes} écart${r.changes > 1 ? 's' : ''}.`);
  },

  /* ───── Emballage des nouveaux lots (Antho 2026-12-28) ─────
     « Je passe par l'inventaire pour renseigner les produits que j'ai conditionnés, mais il n'y a pas la question des sachets » :
     après « Valider », la fenêtre de conditionnement du Stock (Stock.packLot) s'ouvre pour chaque lot qui vient d'ENTRER en stock.
     packNeed = nombre de pièces à emballer pour une ligne validée (0 = pas de question), calculé AVANT d'écrire la quantité :
       - lot vide partout et jamais conditionné (nouveau n° de lot) → tout ce qui est compté ;
       - lot créé par un inventaire (lot.viaInv) et compté pour la 1re fois dans l'autre stock → ce qui s'ajoute ;
       - sinon (simple écart de comptage) → rien. */
  packNeed(v, lot, pool, delta) {
    if (!(delta > 0) || v.noPack) return 0;
    const before = U.num(lot.qtyGeneral) + U.num(lot.qtyEvent);
    if (before <= 0 && !lot.pack) return delta;
    return lot.viaInv && !lot[pool === 'qtyGeneral' ? 'lastInvG' : 'lastInvE'] ? delta : 0;
  },
  /* Une fenêtre par lot, l'une après l'autre (« Fermer » = passer ce lot), puis next(). */
  _askPacks(list, next) {
    const todo = Stock.packConsos().length ? (list || []) : [];
    const step = i => {
      while (i < todo.length) {   // lot disparu entre-temps, ou variante notée « sans conditionnement » à la fenêtre d'avant
        const f = Stock.findLot(todo[i].pId, todo[i].vId, todo[i].lId);
        if (f && !f.v.noPack) break;
        i++;
      }
      if (i >= todo.length) return next();
      const t = todo[i];
      Stock.packLot(t.pId, t.vId, t.lId, false, { units: t.units, step: todo.length > 1 ? `${i + 1}/${todo.length}` : '', done: () => step(i + 1) });
    };
    step(0);
  },

  /* Applique les lignes saisies du stock en cours. Renvoie { checked, changes, skus, packs } (packs = lots dont l'emballage est à demander). L'inventaire reste ouvert pour la suite. */
  commit() {
    const d = this._draft;
    if (!d || !d.touched.size) return { checked: 0, changes: 0, skus: [], packs: [] };
    const pool = this._pool(), stampK = this._stamp(), now = Date.now();
    // Nouveaux n° de lot saisis pendant l'inventaire : créés maintenant dans le stock (à 0), la quantité comptée s'applique ensuite
    Object.entries(d.newLots || {}).forEach(([key, n]) => {
      if (!d.touched.has(key)) return;
      const it = this._find(key);
      if (!it || !it.isNew) return;
      it.v.lots = it.v.lots || [];
      it.v.lots.push({ id: n.lot.id, lotNumber: n.lot.lotNumber, dluo: n.lot.dluo, qtyGeneral: 0, qtyEvent: 0, costUnit: U.num(it.v.costUnit), costFinal: true, viaInv: true, ...(n.src ? { src: n.src } : {}) });
    });
    d.newLots = {};
    const list = this._changes();
    let changes = 0;
    const packs = [];
    list.forEach(c => {
      const units = this.packNeed(c.v, c.l, pool, c.delta);
      if (units > 0) packs.push({ pId: c.p.id, vId: c.v.id, lId: c.l.id, units });
      // Lot venu d'un achat à ranger : ce qui entre ici compte dans le tri de cet achat (coût réel par pièce)
      if (c.l.viaInv && c.l.src && c.delta > 0 && !c.l[stampK] && Achats.pendingFor(c.p.id).some(r => r.pid === c.l.src.pid && r.lid === c.l.src.lid)) Achats.addDist(c.l.src.pid, c.l.src.lid, { lotId: c.l.id, vId: c.v.id, qty: c.delta });
      if (c.delta !== 0) { c.l[pool] = c.qty; changes++; }
      c.l[stampK] = now; c.l.lastInv = now;
    });
    const skus = [...new Set(list.flatMap(c => this.skusOf(c.p, c.v)))];
    // SKU à envoyer au site : seulement ceux que l'envoi saura traiter (SKU connu, pas exclu du site)
    const S = Store.state.inventory;
    const sendable = new Set(Woo.stockItems(skus).map(i => i.sku.toUpperCase()));
    const keep = skus.filter(s => sendable.has(s));
    S.inventoryWoo = [...new Set([...(S.inventoryWoo || []), ...keep])];
    if (!S.inventoryHistory) S.inventoryHistory = [];
    S.inventoryHistory.unshift(Object.assign({ date: now, type: pool, meatTypes: [...new Set(list.map(c => c.p.meatType || 'Autre'))], count: changes, checked: list.length, skus: keep }, keep.length ? { siteWait: true } : {}));
    if (S.inventoryHistory.length > 30) S.inventoryHistory.length = 30;
    d.entries = {}; d.base = {}; d.touched = new Set(); d.newLots = {};
    this._stay.clear(); clearTimeout(this._settleT);
    Store.save('stockM');
    Store.save('inventory');
    Store.log('inventaire', `Inventaire ${pool === 'qtyEvent' ? 'stock événement' : 'box'} — ${list.length} ligne${list.length > 1 ? 's' : ''} comptée${list.length > 1 ? 's' : ''}, ${changes} écart${changes > 1 ? 's' : ''}`, null);
    this._saveDraft();
    return { checked: list.length, changes, skus: keep, packs };
  },

  /* ───── Envoi au site : uniquement les produits comptés ───── */

  /* Listing de ce qui part au site (Antho 2026-12-20 : « 89 en validé, il me propose d'en envoyer 92 : énumère-moi les produits ») :
     une ligne par SKU, avec le stock envoyé. L'écart vient des lots sans stock propre (lot de 3…) qui suivent leur variante,
     et des comptages précédents pas encore envoyés ; plusieurs lots d'une même variante ne font qu'un SKU. */
  siteReport(skus) {
    const up = s => String(s || '').trim().toUpperCase();
    const want = [...new Set((skus || []).map(up).filter(Boolean))];
    const items = Woo.stockItems(want);
    const info = new Map();
    Store.state.stockM.forEach(p => (p.variants || []).forEach(v => { const k = up(v.sku); if (k && !info.has(k)) info.set(k, { p, v }); }));
    const names = new Map(Woo.lines().map(l => [up(l.sku), l.name]));
    const rows = items.map(i => {
      const K = up(i.sku), x = info.get(K);
      return { sku: i.sku, stock: i.stock, name: x ? x.p.name : (names.get(K) || i.sku), variant: x ? Pricing.labelVariant(x.v) : '',
               pack: !!(x && Stock.isVirtual(x.p, x.v)), extra: !want.includes(K) };
    }).sort((a, b) => a.name.localeCompare(b.name, 'fr') || (a.pack - b.pack) || a.variant.localeCompare(b.variant, 'fr', { numeric: true }));
    const sent = new Set(rows.map(r => up(r.sku)));
    return { rows, main: rows.filter(r => !r.pack).length, packs: rows.filter(r => r.pack).length, skipped: want.filter(k => !sent.has(k)) };
  },

  _siteListHtml(rep) {
    const rows = rep.rows.map(r => `<div class="inv-chg">
        <span>${U.esc(r.name)}${r.variant ? ' · ' + U.esc(r.variant) : ''}${r.pack ? ' <span class="badge info inv-pack" title="Lot sans stock propre : son stock sur le site se calcule sur celui de sa variante">lot, stock commun</span>' : ''}
          <span class="muted inv-sku">${U.esc(r.sku)}</span></span>
        <span class="muted">stock</span><b class="num">${r.stock}</b>
      </div>`).join('');
    const why = [`<b>${rep.main}</b> variante${rep.main > 1 ? 's' : ''} comptée${rep.main > 1 ? 's' : ''}`];
    if (rep.packs) why.push(`<b>${rep.packs}</b> lot${rep.packs > 1 ? 's' : ''} sans stock propre (lot de 2, de 5…) qui prenne${rep.packs > 1 ? 'nt' : ''} leur stock sur ces variantes`);
    return `<p style="margin:0 0 8px;">Le site WooCommerce recevra le stock de <b>${rep.rows.length}</b> produit${rep.rows.length > 1 ? 's' : ''} : ${why.join(' + ')}.</p>
      <div class="inv-chg-list">${rows}</div>
      <p class="muted help" style="margin:8px 0 0;">${U.icon('info')} Le compte se fait par SKU du site, pas par ligne d'inventaire : plusieurs lots d'une même variante ne font qu'un produit, et ce qui a été compté avant sans être envoyé est dans la liste. Les commandes du site pas encore validées sont déjà retirées du stock envoyé.</p>
      ${rep.skipped.length ? `<p class="muted" style="margin:6px 0 0;">${U.icon('circle-alert')} ${rep.skipped.length} SKU ne parti${rep.skipped.length > 1 ? 'ront' : 'ra'} pas (sorti${rep.skipped.length > 1 ? 's' : ''} du site ou SKU changé depuis) : ${rep.skipped.map(U.esc).join(', ')}.</p>` : ''}
      <p class="muted" style="margin:6px 0 0;font-size:.85rem;">Les autres produits du site ne bougent pas. Les prix ne sont pas touchés.</p>`;
  },

  async _askSite(r) {
    const rep = this.siteReport(r.skus);
    if (!rep.rows.length) return;
    const ok = await U.ask({
      title: 'Inventaire enregistré. Mettre le site à jour ?',
      okLabel: `Envoyer ces ${rep.rows.length} produit${rep.rows.length > 1 ? 's' : ''} au site`, cancelLabel: 'Plus tard',
      html: `<p style="margin:0 0 8px;">${r.checked} ligne${r.checked > 1 ? 's' : ''} comptée${r.checked > 1 ? 's' : ''}, ${r.changes} écart${r.changes > 1 ? 's' : ''}.</p>${this._siteListHtml(rep)}
        <p class="muted" style="margin:6px 0 0;font-size:.85rem;">« Plus tard » : le bouton « Envoyer au site » reste en haut de l'inventaire.</p>`
    });
    if (ok) this.pushSite(r.skus);
  },

  /* skus absent = tout ce qui a été compté et pas encore envoyé (avec le listing avant d'envoyer) */
  async pushSite(skus) {
    const S = Store.state.inventory;
    const want = (skus || S.inventoryWoo || []).map(s => String(s).toUpperCase());
    if (!want.length) return null;
    if (!skus) {
      const rep = this.siteReport(want);
      const ok = await U.ask({
        title: 'Envoyer l\'inventaire au site',
        okLabel: rep.rows.length ? `Envoyer ces ${rep.rows.length} produit${rep.rows.length > 1 ? 's' : ''}` : 'Retirer de la liste', cancelLabel: 'Annuler',
        html: `<p class="muted" style="margin:0 0 8px;">Produits comptés depuis le dernier envoi.</p>${this._siteListHtml(rep)}`
      });
      if (!ok) return null;
    }
    // SKU sortis du site ou disparus depuis le comptage : ils ne partiraient jamais, on les retire de la liste
    const sendable = new Set(Woo.stockItems(want).map(i => String(i.sku).toUpperCase()));
    if (want.some(k => !sendable.has(k))) { S.inventoryWoo = (S.inventoryWoo || []).filter(s => sendable.has(String(s).toUpperCase())); Store.save('inventory'); }
    if (!sendable.size) { if (this._draft && this._isOpen && App.current === 'inventaire') this.render(); return null; }
    const data = await Woo.pushStock(want, { src: 'inventaire' });
    if (data) {
      // reçus, déjà justes, ou inconnus du site (ils ne passeraient jamais) : on les retire de la liste
      const gone = new Set([...(data.updated || []), ...(data.unchanged || []), ...(data.notFound || [])].map(s => String(s).toUpperCase()));
      S.inventoryWoo = (S.inventoryWoo || []).filter(s => !gone.has(String(s).toUpperCase()));
      Store.save('inventory');
      if (this._draft && this._isOpen && typeof App !== 'undefined' && App.current === 'inventaire') this.render();
    }
    return data;
  },

  close() {
    const n = this._draft ? this._draft.touched.size : 0;
    this._isOpen = false;
    this._saveDraft();
    this._draft = null;
    this._stay.clear(); clearTimeout(this._settleT);
    if (n) U.toast(`${n} saisie${n > 1 ? 's' : ''} gardée${n > 1 ? 's' : ''} sur cet appareil : onglet « Inventaire » pour reprendre.`);
    App.go('stock');
  }
};
