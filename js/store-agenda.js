/* Stockage agenda + synchro Supabase pour le module Agenda de Touffu Gestion.
   Utilise le client Store.sb (Gestion), pas de propre auth. */
const StoreAg = {
  events: [], dirty: {}, KEY: 'caisse.events.v1', DKEY: 'caisse.dirty.v1',
  reglages: {}, dirtyR: {}, RKEY: 'caisse.reglages.v1', RDKEY: 'caisse.dirtyR.v1',
  sb: null, user: null, status: 'local',

  load() {
    try { this.events = JSON.parse(localStorage.getItem(this.KEY) || '[]'); } catch (e) { this.events = []; }
    try { this.dirty = JSON.parse(localStorage.getItem(this.DKEY) || '{}'); } catch (e) { this.dirty = {}; }
    try { this.reglages = JSON.parse(localStorage.getItem(this.RKEY) || '{}'); } catch (e) { this.reglages = {}; }
    try { this.dirtyR = JSON.parse(localStorage.getItem(this.RDKEY) || '{}'); } catch (e) { this.dirtyR = {}; }
  },

  persist() {
    try { localStorage.setItem(this.KEY, JSON.stringify(this.events)); localStorage.setItem(this.DKEY, JSON.stringify(this.dirty)); } catch (e) { console.warn('StoreAg.persist events', e); }
    try { localStorage.setItem(this.RKEY, JSON.stringify(this.reglages)); localStorage.setItem(this.RDKEY, JSON.stringify(this.dirtyR)); } catch (e) { console.warn('StoreAg.persist reglages', e); }
  },

  actifs() { return this.events.filter(e => !e.supprime); },
  caisses() { return this.actifs().filter(e => (!e.kind || e.kind === 'evenement') && e.statut !== 'prevu'); },

  reglage(id) { const r = this.reglages[id]; return r ? r.data : null; },
  saveReglage(id, data) {
    const maj = Date.now();
    this.reglages[id] = { data: data, maj: maj };
    this.dirtyR[id] = maj;
    this.persist();
    if (this.sb && this.user) this.flushReglages();
  },

  get(id) { return this.events.find(e => e.id === id) || null; },

  newId() {
    const a = new Uint8Array(12);
    crypto.getRandomValues(a);
    return Array.from(a, x => x.toString(16).padStart(2, '0')).join('');
  },

  save(ev) {
    ev.maj = Date.now();
    this.dirty[ev.id] = ev.maj;
    const idx = this.events.findIndex(e => e.id === ev.id);
    if (idx >= 0) this.events[idx] = ev; else this.events.push(ev);
    this.persist();
    if (this.sb && this.user) this.flush();
  },

  async flush() {
    if (!this.sb || !this.user) return;
    const dirty = Object.keys(this.dirty);
    if (!dirty.length) return;
    const toUpsert = [], toDelete = [];
    dirty.forEach(id => {
      const ev = this.events.find(e => e.id === id);
      if (ev) toUpsert.push({ id: ev.id, data: ev, updated_at: new Date().toISOString() });
      else toDelete.push(id);
    });
    const errors = [];
    if (toUpsert.length) {
      const { error } = await this.sb.from('evenements').upsert(toUpsert, { onConflict: 'id' });
      if (error) errors.push(error);
      else toUpsert.forEach(r => { delete this.dirty[r.id]; });
    }
    if (toDelete.length) {
      const { error } = await this.sb.from('evenements').delete().in('id', toDelete);
      if (error) errors.push(error);
      else toDelete.forEach(id => { delete this.dirty[id]; });
    }
    this.persist();
    this.setStatus(errors.length ? 'error' : 'synced');
  },

  async flushReglages() {
    if (!this.sb || !this.user) return;
    const dirty = Object.keys(this.dirtyR);
    if (!dirty.length) return;
    const rows = dirty.map(id => ({ id: id, data: (this.reglages[id] || {}).data || {}, updated_at: new Date().toISOString() }));
    const { error } = await this.sb.from('reglages').upsert(rows, { onConflict: 'id' });
    if (!error) dirty.forEach(id => { delete this.dirtyR[id]; });
    this.persist();
  },

  docsDispo() { return !!(this.sb && this.user); },

  async envoyerDoc(evId, file) {
    const path = evId + '/' + this.newId() + '_' + file.name;
    const { error } = await this.sb.storage.from('documents').upload(path, file);
    if (error) throw error;
    return { id: this.newId(), path: path, nom: file.name, type: file.type };
  },

  async urlsDocs(docs) {
    const out = {};
    if (!this.sb || !docs.length) return out;
    const paths = docs.map(d => d.path);
    const { data } = await this.sb.storage.from('documents').createSignedUrls(paths, 3600);
    if (data) data.forEach((r, i) => { if (r.signedUrl) out[paths[i]] = r.signedUrl; });
    return out;
  },

  async supprimerDoc(path) {
    const { error } = await this.sb.storage.from('documents').remove([path]);
    if (error) throw error;
  },

  async loadRemote() {
    if (!this.sb || !this.user) { this.setStatus('local'); return; }
    const [{ data: evs, error: e1 }, { data: rgs, error: e2 }] = await Promise.all([
      this.sb.from('evenements').select('id,data,updated_at'),
      this.sb.from('reglages').select('id,data,updated_at')
    ]);
    if (e1 || e2) { this.setStatus('error'); console.warn('StoreAg.loadRemote error', e1 || e2); return; }
    // reconcile events
    (evs || []).forEach(row => {
      if (this.dirty[row.id]) return;
      const remote = Object.assign({}, row.data || {}, { id: row.id });
      const lmaj = (this.events.find(e => e.id === row.id) || {}).maj || 0;
      const rmaj = new Date(row.updated_at).getTime();
      if (rmaj >= lmaj) {
        const idx = this.events.findIndex(e => e.id === row.id);
        if (idx >= 0) this.events[idx] = remote; else this.events.push(remote);
      }
    });
    this.events = this.events.filter(e => this.dirty[e.id] || (evs || []).some(r => r.id === e.id));
    // reconcile reglages
    (rgs || []).forEach(row => {
      if (this.dirtyR[row.id]) return;
      const lmaj = (this.reglages[row.id] || {}).maj || 0;
      const rmaj = new Date(row.updated_at).getTime();
      if (rmaj >= lmaj) this.reglages[row.id] = { data: row.data, maj: rmaj };
    });
    this.persist();
    this.setStatus('synced');
    // re-render if on an agenda/caisse view
    if (typeof App !== 'undefined' && ['agenda','caisse','calculette','historique','partages'].includes(App.current)) {
      if (!Store._modalOpen() && !(typeof Caisse !== 'undefined' && Caisse.editing)) App.rerender();
    }
  },

  async loadRemoteReglages() {
    if (!this.sb || !this.user) return;
    const { data: rgs, error } = await this.sb.from('reglages').select('id,data,updated_at');
    if (error) return;
    (rgs || []).forEach(row => {
      if (this.dirtyR[row.id]) return;
      const lmaj = (this.reglages[row.id] || {}).maj || 0;
      if (new Date(row.updated_at).getTime() >= lmaj) this.reglages[row.id] = { data: row.data, maj: new Date(row.updated_at).getTime() };
    });
    this.persist();
  },

  setStatus(s) { this.status = s; },

  start() {
    this.sb = Store.sb;
    this.user = Store.session && Store.session.user;
    this.load();   // 2026-12-09 : AVANT le test de connexion — en mode local, l'agenda repartait vide à chaque rechargement (et le 1er enregistrement écrasait l'ancien)
    if (!this.sb || !this.user) return;
    this.loadRemote();
    // Realtime : re-sync quand un autre appareil modifie un événement ou un réglage
    this.sb.channel('ag-evenements').on('postgres_changes', { event: '*', schema: 'public', table: 'evenements' }, () => {
      if (!Store._modalOpen() && !(typeof Caisse !== 'undefined' && Caisse.editing)) this.loadRemote();
    }).subscribe();
    this.sb.channel('ag-reglages').on('postgres_changes', { event: '*', schema: 'public', table: 'reglages' }, () => {
      if (!Store._modalOpen()) this.loadRemoteReglages();
    }).subscribe();
  }
};
