/* ═══════════ Tests automatiques des CALCULS (audit 2026-11-16, chantier 3) ═══════════
   Lancer :   node tests/run.js      (depuis le dossier touffu-gestion ; aucun navigateur, aucune base, aucune donnée réelle)
   Charge les vrais fichiers de l'appli (utils, store, pricing, achats, accessoires, compta…) dans un faux navigateur minimal, pose des données
   FICTIVES en mémoire, puis compare chaque résultat à une valeur CALCULÉE À LA MAIN (le détail du calcul est en commentaire de chaque cas).
   Règle : toute modification d'une formule commence par ajouter ou adapter son test ici. Sortie : code 1 si un seul test échoue. */
process.env.TZ = 'Europe/Paris';   // les ventes sont datées en heure française (cas « vente à 00 h 30 le 1er du mois »)
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');

/* ---------- faux navigateur : juste de quoi charger les fichiers sans erreur ---------- */
const noop = () => {};
const el = () => new Proxy(function () {}, { get: (t, k) => k === 'style' || k === 'classList' || k === 'dataset' ? el() : k === 'length' ? 0 : k === Symbol.iterator ? function* () {} : k === Symbol.toPrimitive ? () => '' : el(), apply: () => el(), set: () => true });
const store = {};
const sandbox = {
  console, setTimeout: noop, clearTimeout: noop, setInterval: noop, clearInterval: noop, URL, Blob: function () {}, Intl, Date, Math, JSON,
  localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  sessionStorage: { getItem: () => null, setItem: noop, removeItem: noop },
  navigator: { userAgent: 'node', onLine: true }, location: { hash: '', href: '', reload: noop }, indexedDB: {},
  document: { addEventListener: noop, removeEventListener: noop, querySelectorAll: () => [], querySelector: () => null, getElementById: () => null, createElement: () => el(), documentElement: el(), body: el(), head: el() },
  MutationObserver: function () { return { observe: noop, disconnect: noop }; }, ResizeObserver: function () { return { observe: noop, disconnect: noop }; }, IntersectionObserver: function () { return { observe: noop, disconnect: noop }; },
  addEventListener: noop, removeEventListener: noop, matchMedia: () => ({ matches: false, addEventListener: noop }), requestAnimationFrame: noop, getComputedStyle: () => ({})
};
['HTMLElement', 'Element', 'Node', 'HTMLSelectElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLDetailsElement'].forEach(n => {
  const C = function () {};
  ['value', 'selectedIndex', 'checked', 'open', 'valueAsNumber'].forEach(k => Object.defineProperty(C.prototype, k, { configurable: true, get() { return undefined; }, set() {} }));
  sandbox[n] = C;
});
sandbox.document.readyState = 'complete';
sandbox.window = sandbox; sandbox.globalThis = sandbox;
const ctx = vm.createContext(sandbox);
const FILES = ['config', 'icons', 'utils', 'store', 'pricing', 'visite', 'catalogue', 'accessoires', 'stock', 'mouvements', 'sachets', 'inventaire', 'ventes', 'paniers', 'b2b', 'woo', 'params', 'achats', 'compta', 'urssaf', 'ship', 'devis', 'facture', 'races', 'clients', 'partners', 'avoirs', 'stats', 'calc', 'backup', 'woo-commandes', 'calc-caisse', 'store-agenda', 'caisse-app', 'agenda-ev', 'equipe', 'promos', 'gaspi', 'push'];
FILES.forEach(f => { const p = path.join(root, 'js', f + '.js'); vm.runInContext(fs.readFileSync(p, 'utf8'), ctx, { filename: 'js/' + f + '.js' }); });
const run = code => vm.runInContext(code, ctx);
run(`Store.__save = Store.save;`);   // le vrai enregistrement, remis en place pour les cas « deux appareils »

/* ---------- outils de test ---------- */
let ok = 0, ko = 0; const fails = [];
const near = (a, b, tol) => Math.abs(a - b) <= (tol === undefined ? 0.005 : tol);
function eq(label, got, want, tol) {
  const good = typeof want === 'number' ? (typeof got === 'number' && near(got, want, tol)) : JSON.stringify(got) === JSON.stringify(want);
  if (good) ok++; else { ko++; fails.push(`✗ ${label}\n    obtenu  : ${JSON.stringify(got)}\n    attendu : ${JSON.stringify(want)}`); }
}
/* Remet des données propres avant chaque groupe. `S` = réglages à surcharger. */
function reset(S) {
  run(`Store.state = Store.merge(null); Store.remote = false; Store.session = null; Store.save = function () {}; window.App = { isViewer: false, isTeam: false, role: 'admin', rerender() {} };`);
  const base = {
    vatRate: 20, vatActive: false, priceBaseHT: true, socialTaxRate: 12.3, socialTaxRateHandmade: 21.2, cardFeeRate: 1.75, stripeFeeRate: 1.5, bulkDiscount: 0,
    portRates: { mastication: 0, matiere: 0, conso: 0 }, b2bCoeffThreshold: 1, accCoeffThreshold: 2, accPriceStep: 0.5, laborRate: 20, labelCost: 0.05, labelTypes: [], labelDefaultId: '',
    suppliers: [{ id: 's1', name: 'Fournisseur test', types: ['mastication'] }], sachets: [{ id: 'sc', name: 'Sachet test', cost: 0.10, type: 'sachet' }], uvEquip: [], uvMaintPct: 0
  };
  sandbox.__S = Object.assign(base, S || {});
  run(`Object.assign(Store.state.settings, __S);`);
}
const prod = over => Object.assign({
  id: 'p1', name: 'Produit test', meatType: 'Boeuf', mainSupplierId: 's1', coefficient: 2, labelTypeId: '', labelCost: 0.05,
  suppliers: [{ id: 'l1', supplierId: 's1', price: 10, taxType: 'HT', vatRate: 10, unit: 'kilo', weight: 1, quantity: 1, piecesPerKilo: '' }],
  variants: [{ id: 'v1', mode: 'gram', value: 100, sachetId: 'sc', enabled: true }]
}, over || {});
function calcAll(p) { sandbox.__p = p; return run(`Pricing._calcAllM(__p, !!Store.state.settings.priceBaseHT)`); }
function saleProfit(s) { sandbox.__s = s; return run(`Pricing.saleProfit(__s)`); }

/* ══════════ 0. ÉTIQUETTES FAITES → STOCK (equipe.js, 2026-12-09) ══════════
   Produit avec 100G (lot 338126 : 5 en stock) et 250G (pas encore ce lot). Demande : 24 × 100G + 12 × 250G, lot 338126.
   Étiquettes faites + entrée en stock : 100G → 5 + 24 = 29 sur le lot existant ; 250G → lot 338126 créé avec 12 (DLUO de la demande).
   Puis correction à 20 × 100G (4 étiquettes ratées) : seule la différence part du stock → 29 − 4 = 25 ; 250G inchangé.
   Puis suppression de la demande (stock retiré) : 100G → 25 − 20 = 5 (le stock d'avant) ; 250G → 0. */
reset();
run(`Store.state.stockM = [{ id: 'sp', name: 'Spratt', variants: [
  { id: 'v100', mode: 'gram', value: 100, costUnit: 0.8, lots: [{ id: 'L1', lotNumber: '338126', dluo: '2027-05-12', qtyGeneral: 5, qtyEvent: 2 }] },
  { id: 'v250', mode: 'gram', value: 250, costUnit: 1.9, lots: [] }] }];
  __r = { id: 'r1', productId: 'sp', productName: 'Spratt', lot: '338126', dluo: '2027-05-12', lines: [{ vId: 'v100', label: '100G', qty: 24 }, { vId: 'v250', label: '250G', qty: 12 }], status: 'todo' };
  Store.state.labels = [__r];`);
eq('0a plan : +24 sur le lot existant, +12 sur un lot à créer', run(`Etiq.stockPlan(__r, __r.lines).map(x => [x.vId, x.delta, x.newLot])`), [['v100', 24, false], ['v250', 12, true]]);
eq('0a deux lignes appliquées', run(`Etiq.applyStock(__r, __r.lines)`), 2);
eq('0a 100G : 5 + 24 = 29 sur le lot 338126 (stock événement intact)', run(`(() => { const l = Store.state.stockM[0].variants[0].lots[0]; return [l.qtyGeneral, l.qtyEvent]; })()`), [29, 2]);
eq('0a 250G : lot 338126 créé avec 12, DLUO et coût de la variante', run(`(() => { const l = Store.state.stockM[0].variants[1].lots[0]; return [l.lotNumber, l.qtyGeneral, l.dluo, l.costUnit]; })()`), ['338126', 12, '2027-05-12', 1.9]);
eq('0a ré-appliquer la même demande ne change rien', run(`Etiq.applyStock(__r, __r.lines)`), 0);
run(`__r.lines[0].qty = 20;`);
eq('0b correction 24 → 20 : seule la différence (−4)', run(`Etiq.stockPlan(__r, __r.lines).map(x => [x.vId, x.delta])`), [['v100', -4]]);
run(`Etiq.applyStock(__r, __r.lines)`);
eq('0b 100G : 29 − 4 = 25', run(`Store.state.stockM[0].variants[0].lots[0].qtyGeneral`), 25);
eq('0b 250G inchangé', run(`Store.state.stockM[0].variants[1].lots[0].qtyGeneral`), 12);
run(`Etiq.applyStock(__r, [])`);
eq('0c tout retiré : 100G revient à 5, 250G à 0, plus rien d’appliqué', run(`[Store.state.stockM[0].variants[0].lots[0].qtyGeneral, Store.state.stockM[0].variants[1].lots[0].qtyGeneral, !!__r.applied]`), [5, 0, false]);
/* Retrait plus grand que le lot (stock vendu entre-temps) : jamais sous 0. */
run(`__r.applied = { v100: { lotId: 'L1', qty: 20 } }; Store.state.stockM[0].variants[0].lots[0].qtyGeneral = 3; Etiq.applyStock(__r, []);`);
eq('0d jamais de stock négatif', run(`Store.state.stockM[0].variants[0].lots[0].qtyGeneral`), 0);
/* Case du stock jamais cochée d'avance, décochée = le stock ne bouge pas ; l'historique entre le stock après coup (Antho 2027-01-01).
   Lot L1 à 5, demande de 24. Faites sans cocher → 5. Historique sans cocher → 5. Historique coché → 29. Remise à faire, 20 sans cocher → 29. Historique coché → 25. */
run(`__k0 = { modal: U.modal, close: U.closeModal, num: U.numVal, val: U.val, toast: U.toast, get: document.getElementById, open: Sachets.open };
  __chk = false; __q = 24; U.modal = m => { __m = m; }; U.closeModal = () => {}; U.numVal = () => __q; U.val = () => '2027-05-12'; U.toast = () => {}; Sachets.open = () => {};
  document.getElementById = i => i === 'edStock' ? { checked: __chk } : i === 'edDluo' ? {} : null;
  __l0 = { id: 'L1', lotNumber: '338126', dluo: '', qtyGeneral: 5, qtyEvent: 0 }; Store.state.stockM[0].variants[0].lots = [__l0];
  __h = { id: 'h1', productId: 'sp', lot: '338126', lines: [{ vId: 'v100', label: '100G', qty: 24 }], status: 'todo' }; Store.state.labels = [__h];
  __go = (q, c) => { __q = q; __chk = c; Etiq.markDone('h1'); __m.onOk(); return [__l0.qtyGeneral, __h.status]; };
  __box = () => { Etiq.markDone('h1'); return /id="edStock"/.test(__m.body) && !/checked/.test(__m.body.match(/<input type="checkbox"[^>]*?onchange/)[0]); };`);
eq('0a case présente et décochée, lot déjà en stock', run(`__box()`), true);
eq('0a case présente et décochée, lot nouveau', run(`(__h.lot = 'NOUVEAU', __x = __box(), __h.lot = '338126', __x)`), true);
eq('0a faites sans cocher : stock inchangé', run(`__go(24, false)`), [5, 'done']);
run(`__h.doneAt = 111;`);
eq('0a historique sans cocher : stock inchangé', run(`[__go(24, false)[0], !!__h.applied]`), [5, false]);
eq('0a historique coché : 5 + 24 = 29, date de validation gardée', run(`[__go(24, true)[0], __h.doneAt, __h.stockAt > 0]`), [29, 111, true]);
eq('0a déjà entrée, toujours décochée', run(`__box()`), true);
eq('0a refaite à 20 sans cocher : stock inchangé', run(`(__h.status = 'todo', __go(20, false))`), [29, 'done']);
eq('0a historique coché ensuite : seule la différence, 25', run(`__go(20, true)[0]`), 25);
run(`U.modal = __k0.modal; U.closeModal = __k0.close; U.numVal = __k0.num; U.val = __k0.val; U.toast = __k0.toast; document.getElementById = __k0.get; Sachets.open = __k0.open; Store.state.labels = [];`);
/* Lots proposés : en stock (toutes tailles, même n°) regroupés ; texte à copier pour le skill d'impression. */
eq('0e lots regroupés par n°', run(`Etiq.lotsFor(Store.state.stockM[0]).map(l => [l.lot, l.inStock])`), [['338126', true]]);
eq('0f texte à copier', run(`Etiq.copyTxt({ productId: 'sp', lot: '338126', dluo: '2027-05-12', lines: [{ label: '100G', qty: 24 }, { label: '250G', qty: 12 }] })`), 'Spratt — lot 338126 — DLUO 12/05/2027 : 24 × 100G, 12 × 250G');
/* Tâches : « personne » = la personne qui l'a créée ; une tâche pour toute l'équipe concerne tout le monde. */
eq('0g tâche sans destinataire = pour son auteur', run(`Todo.to({ by: 'a@x.fr', to: '' })`), 'a@x.fr');
eq('0g tâche pour toute l’équipe concerne chacun', run(`Todo.concerns({ by: 'a@x.fr', to: '*' }, 'c@x.fr')`), true);
/* Produit lié d'une tâche (2026-12-15) : en modifiant une tâche, le produit déjà lié ne doit pas disparaître,
   même s'il a été tapé à la main (pas dans le stock) ou si le produit a été renommé / supprimé du stock depuis. */
eq('0h produit du stock reconnu', run(`Todo._prodOf('spratt')`), { productId: 'sp', productName: '' });
eq('0h texte libre gardé tel quel', run(`Todo._prodOf('Eglefin')`), { productId: '', productName: 'Eglefin' });
eq('0h le lien vers un produit disparu du stock est gardé', run(`Todo._setProds({}, Todo.prods({ productId: 'zz', productName: 'Ancien nom' }))`), { productId: 'zz', productName: 'Ancien nom', lot: '' });
eq('0h le champ de la fenêtre affiche le produit libre', run(`Todo._prodName({ productId: '', productName: 'Eglefin' })`), 'Eglefin');
eq('0h le champ affiche le nom du stock', run(`Todo._prodName({ productId: 'sp' })`), 'Spratt');
/* Dupliquer : même contenu, nouvelle tâche « à faire », sans l'historique de la tâche d'origine. */
eq('0i copie d’une tâche', run(`Todo._copy({ id: 't1', ts: 1, by: 'a@x.fr', title: 'Fiche produit', desc: 'd', productId: '', productName: 'Eglefin', lot: '12', to: 'b@x.fr', due: '2026-12-20', status: 'done', doneAt: 5, doneBy: 'b@x.fr', upd: 5, updBy: 'b@x.fr' })`),
  { title: 'Fiche produit', desc: 'd', productId: '', productName: 'Eglefin', lot: '12', to: 'b@x.fr', due: '2026-12-20', status: 'todo' });
/* Niveau d'urgence (Antho 2026-12-28) : Normal / Important / Urgent, tri des colonnes, copie, alerte. */
/* Plusieurs produits liés (Antho 2026-12-28), chacun avec son lot ; les tâches d'avant (un seul produit) se lisent sans rien changer. */
eq('0k ancienne tâche : un seul produit', run(`Todo.prods({ productId: 'sp', lot: '12' })`), [{ productId: 'sp', productName: '', lot: '12' }]);
eq('0k aucun produit', run(`Todo.prods({ title: 'x' })`), []);
run(`__tp = Todo._setProds({ id: 't' }, [{ productId: 'sp', lot: ' 12 ' }, { productName: 'Eglefin' }, { productId: 'sp', lot: '13' }])`);
eq('0k trois produits enregistrés puis relus', run(`[__tp.productId, __tp.lot, Todo.prods(__tp)]`), ['sp', '12', [{ productId: 'sp', productName: '', lot: '12' }, { productId: '', productName: 'Eglefin', lot: '' }, { productId: 'sp', productName: '', lot: '13' }]]);
eq('0k la copie garde tous les produits, sans les partager', run(`(() => { const c = Todo._copy(__tp); c.more[0].lot = 'zz'; return [Todo.prods(c).length, __tp.more[0].lot]; })()`), [3, '']);
eq('0k produits retirés : il n’en reste rien', run(`Todo._setProds(__tp, [])`), { id: 't', productId: '', productName: '', lot: '' });
run(`__toast = U.toast; U.toast = () => {}; Todo._fp = []; Todo._addProd('spratt'); Todo._addProd('Spratt'); Todo._addProd('Eglefin'); Todo._addProd(' '); U.toast = __toast`);
eq('0k ajout dans la fenêtre : pas de doublon, texte libre accepté', run(`Todo._fp.map(p => Todo._prodName(p))`), ['Spratt', 'Eglefin']);
eq('0k un produit déjà choisi n’est plus proposé', run(`Todo.productOptions().includes('Spratt')`), false);
run(`__toast = U.toast; U.toast = () => {}; Todo._addProd('sprat'); U.toast = __toast`);
eq('0k début du nom d’un produit déjà choisi : pas de ligne en plus', run(`Todo._fp.length`), 2);
eq('0k retiré de la liste, il est de nouveau proposé', run(`(() => { const s = Todo._fp; Todo._fp = []; const r = Todo.productOptions().includes('Spratt'); Todo._fp = s; return r; })()`), true);
run(`Todo._fp[0].lot = '12'; Todo._addProd('Spratt'); Todo._rmProd(1)`);
eq('0k même produit pour un 2e lot, retrait d’une ligne', run(`Todo._fp.map(p => Todo._prodName(p) + p.lot)`), ['Spratt12', 'Spratt']);
eq('0j une ancienne tâche (sans niveau) ou un niveau inconnu = normal', run(`[Todo.prio({}), Todo.prio({ prio: 'zz' }), Todo.prio({ prio: 'high' }), Todo.prio({ prio: 'urgent' })]`), ['', '', 'high', 'urgent']);
run(`__td = [{ id: 'n1', ts: 1, due: '2026-01-01' }, { id: 'h2', ts: 2, prio: 'high', due: '2026-03-01' }, { id: 'u0', ts: 3, prio: 'urgent' }, { id: 'h1', ts: 4, prio: 'high', due: '2026-02-01' }, { id: 'u1', ts: 5, prio: 'urgent', due: '2026-05-01' }, { id: 'n0', ts: 6 }]`);
eq('0j tri par urgence, puis date butoir, sans date en dernier', run(`Todo.sorted(__td, 'todo', 'prio').map(t => t.id)`), ['u1', 'u0', 'h1', 'h2', 'n1', 'n0']);
eq('0j tri par date butoir ; à date égale, le plus urgent d’abord', run(`Todo.sorted(__td, 'todo', 'due').map(t => t.id)`), ['n1', 'h1', 'h2', 'u1', 'u0', 'n0']);
eq('0j terminées : la dernière terminée en premier, quel que soit le niveau', run(`Todo.sorted([{ id: 'a', prio: 'urgent', doneAt: 1 }, { id: 'b', doneAt: 2 }], 'done', 'prio').map(t => t.id)`), ['b', 'a']);
eq('0j la copie garde le niveau', run(`Todo._copy({ title: 'x', prio: 'urgent' }).prio`), 'urgent');
eq('0g prénom deviné depuis l’adresse', run(`Team.guessName('clemence.dupont@exemple.fr')`), 'Clemence');

/* ══════════ 66. HISTORIQUE DES MOUVEMENTS DE STOCK (mouvements.js, Antho 2026-12-21) ══════════
   Oreille 100G, lot A : box 20, événement 5 ; lot B : box 4. Chaque action doit laisser une ligne juste (quantité, reste, origine). */
reset();
run(`Store.state.stockM = [{ id: 'mp', name: 'Oreille', meatType: 'Boeuf', variants: [{ id: 'mv', mode: 'gram', value: 100, sku: 'ORE-100', costUnit: 1, lots: [
    { id: 'mA', lotNumber: 'A1', dluo: '2027-03-01', qtyGeneral: 20, qtyEvent: 5 }, { id: 'mB', lotNumber: 'B1', dluo: '2027-06-01', qtyGeneral: 4, qtyEvent: 0 }] }] }];
  localStorage.removeItem(Moves.LS); Moves._pend = []; Moves._seen = new Map(); Moves._last = null; Moves.rebase();
  __m = () => Moves.take().map(r => [r.lot, r.dg, r.de, r.ag, r.ae, r.reste, r.src]);
  __sale = (s, lines, src) => { const x = Object.assign({ id: U.uid(), ts: Date.now(), items: [], total: 0, undoOps: [] }, s); Ventes._deductSale(x, lines, src); Store.state.sales.unshift(x); Store.log('vente', 'Sortie 12,50 € — 3× Oreille', { type: 'sale', data: { saleId: x.id } }); return x; };
  __l = q => [{ kind: 'M', pId: 'mp', vId: 'mv', name: 'Oreille', label: '100G', qty: q, price: 1 }];
  __A = () => Store.state.stockM[0].variants[0].lots[0];`);
eq('66a rien n\'a bougé : rien de noté', run(`Store.log('stock', 'Produit modifié'); __m()`), []);
/* Commande du site, 3 pièces dans la box : 20 − 3 = 17 ; reste variante 17 + 5 + 4 = 26 */
run(`__s1 = __sale({ channel: 'online', source: 'general', wooOrder: '115400', customerName: 'Léa' }, __l(3), 'general')`);
eq('66b commande du site : −3 box, lot A', run(`Moves._pend.map(r => [r.txt, r.sale_id === __s1.id, r.viande, r.variante, r.sku])`), [['Commande du site n° 115400 · Léa', true, 'Boeuf', run(`Pricing.labelVariant(Store.state.stockM[0].variants[0])`), 'ORE-100']]);
eq('66b quantités et reste', run(`__m()`), [['A1', -3, 0, 17, 5, 26, 'site']]);
/* Événement, 7 pièces : 5 du stock événement, puis 2 de la box → une seule ligne pour le lot */
run(`__sale({ channel: 'direct', source: 'event', eventName: 'Marché de Noël' }, __l(7), 'event')`);
eq('66c événement : −2 box, −5 événement', run(`__m()`), [['A1', -2, -5, 15, 0, 19, 'evenement']]);
/* Transfert 6 box → événement */
run(`__A().qtyGeneral -= 6; __A().qtyEvent += 6; Store.log('transfert', 'Transfert 6', { type: 'lotTransfer', data: { pId: 'mp', vId: 'mv', lId: 'mA', n: 6, dir: 'ge' } });`);
eq('66d transfert : −6 box, +6 événement, total inchangé', run(`__m()`), [['A1', -6, 6, 9, 6, 19, 'transfert']]);
/* Inventaire : lot A compté 8 (au lieu de 9), lot B vidé puis retiré */
run(`__A().qtyGeneral = 8; Store.state.stockM[0].variants[0].lots.pop(); Store.log('inventaire', 'Inventaire box', null);`);
eq('66e inventaire : écart −1, lot B retiré −4', run(`__m()`), [['A1', -1, 0, 8, 6, 14, 'inventaire'], ['B1', -4, 0, 0, 0, 14, 'inventaire']]);
/* Annulation de la commande du site : +3 */
run(`__s1.undoOps.forEach(o => Ventes.applyUndoOp(o)); __s1.cancelled = true; Store.log('vente', 'Sortie annulée — 12,50 € du 21/12/26');`);
eq('66f annulation, sans montant dans le texte', run(`Moves._pend.map(r => r.txt)`), ['Sortie annulée du 21/12/26']);
eq('66f stock remis : +3', run(`__m()`), [['A1', 3, 0, 11, 6, 17, 'annulation']]);
eq('66g ventes déjà notées par le suivi : pas relues une 2e fois', run(`Moves.past().length`), 0);
/* Données reçues d'un autre appareil : la photo suit, rien n'est noté ici */
run(`__A().qtyGeneral = 50; Moves.rebase(); Store.log('stock', 'x');`);
eq('66h autre appareil : rien de noté', run(`__m()`), []);
/* Mouvement enregistré sans entrée de journal : noté quand même */
run(`Moves._last = null; __A().qtyGeneral = 48; Moves.onSave(['stockM']);`);
eq('66i sans journal : correction −2', run(`__m()`), [['A1', -2, 0, 48, 6, 54, 'correction']]);

/* Avant le suivi : vente de 4 dont 1 manquante, transfert et correction relus ; article « à traiter » signalé non déduit */
run(`Store.state.sales = [
    { id: 'o1', ts: 1000, channel: 'online', wooOrder: '9', items: [{ kind: 'M', pId: 'mp', vId: 'mv', name: 'Oreille', qty: 4, missing: 1 }], undoOps: [{ kind: 'M', pId: 'mp', vId: 'mv', lId: 'mA', field: 'qtyGeneral', qty: 2, lotMeta: { lotNumber: 'A1' } }, { kind: 'M', pId: 'mp', vId: 'mv', lId: 'mA', field: 'qtyEvent', qty: 1, lotMeta: { lotNumber: 'A1' } }] },
    { id: 'o2', ts: 900, source: 'event', fromImport: true, eventName: 'Foire', items: [{ kind: 'M', pId: 'mp', vId: 'mv', name: 'Oreille', qty: 2, deducted: false, todo: 'open' }], undoOps: [] },
    { id: 'o3', ts: 800, historical: true, items: [{ kind: 'M', pId: 'mp', vId: 'mv', qty: 9, missing: 9 }], undoOps: [] }];
  Store.state.journal = [{ id: 'j1', ts: 700, action: 'transfert', label: 'T', undo: { type: 'lotTransfer', data: { pId: 'mp', vId: 'mv', lId: 'mA', n: 5, dir: 'eg' } } },
    { id: 'j2', ts: 600, action: 'ajustement', label: 'Oreille / 100G lot A1 : gén. 1 010 → 1 002,5', undo: { type: 'setQty', data: { pId: 'mp', vId: 'mv', lId: 'mA', field: 'qtyGeneral', before: 1010 } } },
    { id: 'j3', ts: 650, mv: 1, action: 'transfert', label: 'déjà suivi', undo: { type: 'lotTransfer', data: { pId: 'mp', vId: 'mv', lId: 'mA', n: 5, dir: 'eg' } } }];`);
eq('66j passé relu', run(`Moves.past().sort((a, b) => b.ts - a.ts || (a.miss || 0) - (b.miss || 0)).map(r => [r.src, r.dg, r.de, r.miss || 0])`),
  [['site', -2, -1, 0], ['site', 0, 0, 1], ['evenement', 0, 0, 2], ['transfert', 5, -5, 0], ['correction', -7.5, 0, 0]]);
/* Filtres : viande, grammage, origine par la recherche, période */
run(`Moves.f.per = 'all'; __n = o => { const f = Object.assign({}, Moves.f); Object.assign(Moves.f, o); const n = Moves.filtered().length; Moves.f = f; return n; };`);
eq('66k filtres : tout, boeuf, porc, autre grammage, n° de commande, lot, 7 jours', run(`[__n({}), __n({ meat: 'Boeuf' }), __n({ meat: 'Porc' }), __n({ variants: ['250G'] }), __n({ q: '9' }), __n({ q: 'A1' }), __n({ per: '7' })]`), [5, 5, 0, 0, 2, 3, 0]);
run(`Store.state.baskets = [{ id: 'b', ts: 1, name: 'Zoé', woo: { id: 7, number: '7' }, items: [{ kind: 'M', pId: 'mp', vId: 'mv', qty: 2 }] }, { id: 'c', woo: { id: 8, cancelled: true }, items: [{ kind: 'M', pId: 'mp', vId: 'mv', qty: 2 }] }, { id: 'd', items: [{ kind: 'M', pId: 'mp', vId: 'mv', qty: 2 }] }];`);
eq('66l commandes du site en attente : seulement les vraies', run(`Moves.waiting().map(r => [r.nom, r.q, r.txt])`), [['Oreille', 2, 'Commande du site n° 7 · Zoé']]);
/* Enregistrement : accepté → gardé ; refusé (droits) → oublié ; pas encore parti → en attente */
eq('66m rangement', run(`(() => { Moves._pend = []; localStorage.removeItem(Moves.LS); Moves.done([{ id: '1', kind: 'M' }, { id: '2', kind: 'A' }, { id: '3', kind: 'C' }], ['stockM'], ['catalogA']); const r = [Moves.box().map(x => x.id), Moves._pend.map(x => x.id)]; Moves._pend = []; localStorage.removeItem(Moves.LS); Moves._base = null; return r; })()`), [['1'], ['3']]);

/* ══════════ 1. PRIX D'UNE VARIANTE (mastication) ══════════ */
/* Achat 10 € HT/kg, TVA d'achat 10 %, non assujetti → coût réel 11 €/kg. Variante 100 g + sachet 0,10 + étiquette 0,05.
   Coût réel = 1,10 + 0,10 + 0,05 = 1,25.  Coût HT (base du coefficient) = 1,00 + 0,10 + 0,05 = 1,15.
   Prix HT = 1,15 × 2 = 2,30 → TTC = 2,76 → arrondi à 0,10 € = 2,80.  HT réel = 2,80 / 1,2 = 2,3333. */
reset();
let c = calcAll(prod())[0];
eq('1a coût réel 100 g', c.cost, 1.25);
eq('1a coût HT (base du coefficient)', c.costHT, 1.15);
eq('1a prix TTC arrondi à 0,10', c.priceTTC, 2.8);
eq('1a prix HT', c.priceHT, 2.3333, 0.0001);
eq('1a marge = HT − coût réel', c.margin, 1.0833, 0.0001);
eq('1a bénéfice actuel = TTC − coût − 12,3 % du TTC', c.profitActuel, 2.8 - 1.25 - 2.8 * 0.123, 0.0001);   // 1,2056
eq('1a coefficient réel (HT ÷ coût réel)', c.effCoeff, 1.8667, 0.0001);
eq('1a prix non fixé', c.priceFixed, false);

/* Ancienne base (coefficient sur le coût TVA d'achat comprise) : 1,25 × 2 = 2,50 → TTC 3,00. */
reset({ priceBaseHT: false });
eq('1b ancienne base de prix', calcAll(prod())[0].priceTTC, 3.0);

/* Même achat saisi TTC : 11 € TTC à 10 % = 10 € HT → même prix. */
reset();
eq('1c fournisseur saisi en TTC', calcAll(prod({ suppliers: [{ id: 'l1', supplierId: 's1', price: 11, taxType: 'TTC', vatRate: 10, unit: 'kilo', weight: 1, quantity: 1 }] }))[0].priceTTC, 2.8);

/* Assujetti à la TVA : la TVA d'achat n'est plus un coût → coût réel = 1,15 ; le prix ne change pas. */
reset({ vatActive: true });
c = calcAll(prod())[0];
eq('1d assujetti : coût réel HT', c.cost, 1.15);
eq('1d assujetti : même prix TTC', c.priceTTC, 2.8);
eq('1d assujetti : marge', c.margin, 2.8 / 1.2 - 1.15, 0.0001);

/* Deux variantes, décote par palier 10 % : la 2e (250 g) → coût HT 2,50 + 0,15 = 2,65 ; HT = 2,65 × 2 × 0,9 = 4,77 → TTC 5,724 → 5,70. */
reset({ bulkDiscount: 10 });
let all = calcAll(prod({ variants: [{ id: 'v1', mode: 'gram', value: 100, sachetId: 'sc', enabled: true }, { id: 'v2', mode: 'gram', value: 250, sachetId: 'sc', enabled: true }] }));
eq('1e 1re variante sans décote', all[0].priceTTC, 2.8);
eq('1e 2e variante décote 10 %', all[1].priceTTC, 5.7);

/* Coefficient propre à la ligne (3) : 1,15 × 3 = 3,45 → TTC 4,14 → 4,10. Pas de décote. */
reset({ bulkDiscount: 10 });
eq('1f coefficient propre à la variante', calcAll(prod({ variants: [{ id: 'v1', mode: 'gram', value: 100, sachetId: 'sc', enabled: true, coeff: 3 }] }))[0].priceTTC, 4.1);

/* Prix fixé à la main : jamais arrondi, jamais recalculé. */
reset();
c = calcAll(prod({ variants: [{ id: 'v1', mode: 'gram', value: 100, sachetId: 'sc', enabled: true, priceTTCManual: 4.99 }] }))[0];
eq('1g prix fixé gardé tel quel', c.priceTTC, 4.99);
eq('1g prix fixé signalé', c.priceFixed, true);

/* Achat à la pièce : 6 € HT les 3 → 2 € HT pièce, TVA d'achat = taux global 20 %. Lot de 2 sans sachet :
   coût HT = 4,00 + 0,05 = 4,05 → HT 8,10 → TTC 9,72 → 9,70. Coût réel = 4,80 + 0,05 = 4,85. */
reset();
c = calcAll(prod({ suppliers: [{ id: 'l1', supplierId: 's1', price: 6, taxType: 'HT', unit: 'piece', weight: 1, quantity: 3 }], variants: [{ id: 'v1', mode: 'piece', value: 2, sachetId: '', enabled: true }] }))[0];
eq('1h achat à la pièce : coût réel du lot de 2', c.cost, 4.85);
eq('1h achat à la pièce : prix TTC', c.priceTTC, 9.7);

/* Achat au kilo, 20 pièces au kilo, vente par 2 pièces sans sachet : 2/20 kg = 1,00 € HT ; coût HT 1,05 → HT 2,10 → TTC 2,52 → 2,50. */
reset();
eq('1i pièces au kilo', calcAll(prod({ suppliers: [{ id: 'l1', supplierId: 's1', price: 10, taxType: 'HT', vatRate: 10, unit: 'kilo', weight: 1, quantity: 1, piecesPerKilo: 20 }], variants: [{ id: 'v1', mode: 'piece', value: 2, sachetId: '', enabled: true }] }))[0].priceTTC, 2.5);

/* Port à l'achat 10 % sur la mastication : coût HT = 1,00 + 0,10 + 0,05 + 0,10 (port) = 1,25 → HT 2,50 → TTC 3,00. */
reset({ portRates: { mastication: 10, matiere: 0, conso: 0 } });
eq('1j port à l\'achat 10 %', calcAll(prod())[0].priceTTC, 3.0);

/* ══════════ 2. ACCESSOIRE (fait main) ══════════ */
/* Matière 2 € HT/m, TVA d'achat 20 % (non assujetti → 2,40 réel), 1,5 m ; 30 min à 20 €/h = 10 € ; frais 1 €.
   Coût réel = 3,60 + 10 + 1 = 14,60. Coût HT = 3,00 + 10 + 1 = 14,00. Coefficient 2,5 → HT 35 → TTC 42,00 (pas de 0,50 €). */
reset();
run(`Store.state.materials = [{ id: 'm1', name: 'Sangle test', kind: 'sangle', unit: 'm', costUnit: 2, costTax: 'HT', costVat: 20, qty: 10, rolls: [{ id: 'r', qty: 10 }] }];
     Store.state.catalogA = [{ id: 'a1', name: 'Laisse test', category: 'Laisse', bom: [{ materialId: 'm1', qty: 1.5 }], laborMinutes: 30, extraCost: 1, coefficient: 2.5 }];`);
let a = run(`Pricing.accCalc(Store.state.catalogA[0])`);
eq('2a accessoire : coût matières réel', a.matCost, 3.6);
eq('2a accessoire : main d\'œuvre', a.laborCost, 10);
eq('2a accessoire : coût réel', a.cost, 14.6);
eq('2a accessoire : prix TTC', a.priceTTC, 42);
eq('2a accessoire : cotisations 21,2 % du HT', a.social, 35 * 0.212, 0.0001);
/* Arrondi au pas de 0,50 € : coefficient 2,53 → 14 × 2,53 × 1,2 = 42,504 → 42,50. */
run(`Store.state.catalogA[0].coefficient = 2.53;`);
eq('2b accessoire : arrondi à 0,50 €', run(`Pricing.accCalc(Store.state.catalogA[0])`).priceTTC, 42.5);

/* ══════════ 3. RÉSULTAT D'UNE VENTE ══════════ */
/* Carte SumUp, 2 × 5 € (coût total figé 3 €) : CA 10 ; frais 1,75 % = 0,175 ; cotisations 12,3 % = 1,23 ; net = 10 − 3 − 0,175 − 1,23 = 5,595. */
reset();
let r = saleProfit({ id: 's', ts: Date.now(), payment: 'sumup', items: [{ kind: 'M', pId: 'x', vId: 'y', price: 5, qty: 2, cost: 3 }] });
eq('3a vente carte : CA', r.ca, 10);
eq('3a vente carte : frais de paiement', r.fee, 0.175, 0.0001);
eq('3a vente carte : cotisations', r.cotis, 1.23, 0.0001);
eq('3a vente carte : bénéfice net', r.net, 5.595, 0.0001);
/* Espèces, accessoire 30 € (coût 10) : cotisations 21,2 % = 6,36 ; net = 13,64. */
r = saleProfit({ id: 's', ts: Date.now(), payment: 'cash', items: [{ kind: 'A', pId: 'zz', price: 30, qty: 1, cost: 10 }] });
eq('3b vente accessoire : cotisations fait main', r.cotis, 6.36, 0.0001);
eq('3b vente accessoire : bénéfice net', r.net, 13.64, 0.0001);
/* Événement : stand 20 + déplacement 5 + repas 10 = 35 ; 100 € de ventes (coût 40), espèces : net = 100 − 40 − 35 − 12,30 = 12,70. */
r = saleProfit({ id: 's', ts: Date.now(), payment: 'cash', eventFee: 20, travelCost: 5, mealFee: 10, items: [{ kind: 'M', pId: 'x', vId: 'y', price: 100, qty: 1, cost: 40 }] });
eq('3c vente événement : frais', r.eventFee, 35);
eq('3c vente événement : bénéfice net', r.net, 12.7, 0.0001);
/* Port encaissé 6 €, envoi payé 5 €, Stripe 1,5 % sur 26 € = 0,39 ; cotisations sur 20 + 6 = 26 × 12,3 % = 3,198 ; net = 20 − 8 + 6 − 0,39 − 5 − 3,198 = 9,412. */
r = saleProfit({ id: 's', ts: Date.now(), payment: 'stripe', shippingFeeCollected: 6, shippingCost: 5, items: [{ kind: 'M', pId: 'x', vId: 'y', price: 20, qty: 1, cost: 8 }] });
eq('3d vente en ligne : bénéfice net', r.net, 9.412, 0.0001);
/* Assujetti : 12 € TTC (coût 4), espèces. Cotisations sur le HT : 10 × 12,3 % = 1,23 ; TVA reversée 2 ; net = 12 − 4 − 1,23 − 2 = 4,77. */
reset({ vatActive: true });
r = saleProfit({ id: 's', ts: Date.now(), payment: 'cash', items: [{ kind: 'M', pId: 'x', vId: 'y', price: 12, qty: 1, cost: 4 }] });
eq('3e assujetti : TVA reversée', r.tva, 2, 0.0001);
eq('3e assujetti : bénéfice net', r.net, 4.77, 0.0001);
/* Vente annulée : ne compte pas. */
reset();
eq('3f vente annulée ignorée', saleProfit({ id: 's', ts: Date.now(), cancelled: true, payment: 'cash', items: [{ kind: 'M', price: 9, qty: 1, cost: 1 }] }).ca, 0);

/* ══════════ 4. COMPTA DU MOIS ══════════ */
/* Deux ventes ce mois-ci : carte 10 € (coût 3) et espèces 30 € accessoire (coût 10). Un achat d'outillage 24 € TTC ce mois-ci.
   Entrées 40 ; marge 27 ; frais de paiement 0,175 ; cotisations 1,23 + 6,36 = 7,59 ; dépenses 24.
   Résultat = 27 − 0,175 − 7,59 − 24 = −4,765.  Trésorerie : sorties = 24 + 0,175 + 7,59 = 31,765 ; solde = 8,235. */
reset();
const now = new Date(), mk = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0'), day = mk + '-' + String(now.getDate()).padStart(2, '0');
sandbox.__now = now.getTime(); sandbox.__day = day;
run(`Store.state.sales = [
       { id: 'a', ts: __now, payment: 'sumup', items: [{ kind: 'M', pId: 'x', vId: 'y', price: 5, qty: 2, cost: 3 }] },
       { id: 'b', ts: __now, payment: 'cash', items: [{ kind: 'A', pId: 'zz', price: 30, qty: 1, cost: 10 }] }];
     Store.state.purchases = [{ id: 'f1', date: __day, supplierId: 's1', tax: 'TTC', lines: [{ id: 'l', cat: 'outillage', label: 'Outil test', qty: 1, price: 24 }] }];
     Compta.f.period = 'year';`);
let d = run(`Compta.data()`);
eq('4a compta : le mois courant est présent', d.months.includes(mk), true);
eq('4a compta : entrées du mois', d.M[mk].inc, 40);
eq('4a compta : marge brute', d.M[mk].marge, 27);
eq('4a compta : cotisations', d.M[mk].cotis, 7.59, 0.0001);
eq('4a compta : dépenses du mois', d.M[mk].expensed, 24);
eq('4a compta : bénéfice net', d.M[mk].net, -4.765, 0.0001);
eq('4a compta : achats payés (trésorerie)', d.M[mk].buyPaid, 24);
eq('4a compta : solde de trésorerie', d.M[mk].solde, 8.235, 0.0001);

/* Une vente à 00 h 30 le 1er du mois (heure française) appartient à CE mois, pas au précédent. */
const y = now.getFullYear(), first = new Date(y, 5, 1, 0, 30).getTime();   // 1er juin, 00 h 30
sandbox.__first = first;
eq('4b vente à 00 h 30 le 1er juin → mois de juin', run(`Compta.mk(__first)`), y + '-06');
eq('4b jour local d\'une vente à 00 h 30', run(`U.dayKey(__first)`), y + '-06-01');
eq('4b mois local d\'une vente à 23 h 30 le 31 mai', run(`U.monthKey(${new Date(y, 4, 31, 23, 30).getTime()})`), y + '-05');

/* Amortissement daté : machine 1 200 € sur 2 ans achetée en janvier de l'an dernier → 50 €/mois, de janv. N−1 à déc. N ; plus rien en janvier N+1. */
reset({ uvEquip: [{ id: 'e', name: 'Machine test', price: 1200, years: 2, buyDate: (y - 1) + '-01-15' }] });
eq('4c amortissement : mois d\'achat', run(`Compta._amortFor('${y - 1}-01')`), 50);
eq('4c amortissement : dernier mois', run(`Compta._amortFor('${y}-12')`), 50);
eq('4c amortissement : terminé ensuite', run(`Compta._amortFor('${y + 1}-01')`), 0);
eq('4c amortissement : rien avant l\'achat', run(`Compta._amortFor('${y - 2}-12')`), 0);

/* ══════════ 5. COPIE DU COMPTE VISITE : rien de sensible, mêmes prix ══════════ */
reset();
run(`Store.state.settings.payIban = 'IBANTEST'; Store.state.settings.suppliers[0].name = 'NOMSECRET';
     Store.state.catalogM = [${JSON.stringify(prod({ notes: 'NOTESECRETE', suppliers: [{ id: 'l1', supplierId: 's1', price: 10, taxType: 'HT', vatRate: 10, unit: 'kilo', weight: 1, quantity: 1, url: 'https://exemple.test/secret', ref: 'REFSECRETE' }] }))}];
     Store.state.sales = [{ id: 'a', ts: 1, payment: 'cash', customerName: 'CLIENTSECRET', items: [{ kind: 'M', price: 5, qty: 1, cost: 3.21 }] }];`);
const copy = JSON.stringify(run(`Visite.allKeys().map(k => Visite.wire(k))`));
eq('5 copie visite : aucune valeur sensible', ['IBANTEST', 'NOMSECRET', 'NOTESECRETE', 'REFSECRETE', 'CLIENTSECRET', 'exemple.test', '3.21'].filter(x => copy.includes(x)), []);
eq('5 copie visite : prix de vente figé identique', run(`Visite.catalogM()[0].variants[0].priceTTCManual`), 2.8);

/* ══════════ 7. GÉNÉRATEUR DE PANIERS : le raisonnement (Antho 2026-11-17) ══════════ */
const dayIso = n => { const d = new Date(Date.now() + n * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
/* Produit de stock fictif : une variante « pièce » à 5 €, un lot de 10. `o` = { meat, days (jours avant la date ; négatif = dépassée), tags, price, mode, value } */
const sp = (id, name, o) => ({ id, name, meatType: o.meat || 'Boeuf', tags: o.tags || {}, variants: [{ id: id + 'v', mode: o.mode || 'piece', value: o.value || 1, label: o.label || '', priceTTC: o.price || 5, costUnit: 2, lots: [{ id: id + 'l', lotNumber: 'L', dluo: o.days === undefined ? '' : dayIso(o.days), qtyGeneral: 10, qtyEvent: 0 }] }] });
function paniers(stock, cfg, clients) {
  reset();
  sandbox.__stock = stock; sandbox.__cfg = Object.assign({ budget: 10, livraison: 0, reduction: 0, nbChiens: 1, priority: 'mix', excludeMeats: [], excludeProducts: [], poilFilter: 'all', hypoOnly: false, resistanceInclude: ['faible', 'moyenne', 'forte', 'tres-forte', 'longue'], risks: { glouton: false, choke: false, teeth: false, surpoids: false, energique: false, tendre: false }, races: [], kind: 'vente', typeFilter: 'all', ageInclude: ['0-3', '3-5', '6-10', '11+', 'senior'], gabaritInclude: ['petit', 'moyen', 'grand'], odeurInclude: ['faible', 'moyenne', 'forte'], grasInclude: ['non', 'peu', 'moyen', 'gras'], maxPerProduct: 1, client: '', basket: [], proposals: null }, cfg || {});
  sandbox.__clients = clients || [];
  run(`Store.state.stockM = __stock; Store.state.clients = __clients; window.App.visitMode = false; Object.assign(Paniers, __cfg);`);
}
const build = budget => run(`Paniers._buildBasket(${budget}, [])`).map(b => b.name);
const cand = name => run(`Paniers.candidates()`).find(c => c.name === name);

/* 7z. Âge d'une commande du site = date de la commande WooCommerce, pas celle de l'import ni de la dernière modification (Antho 2026-12-16, n° 115316 du 29/11 affichée « depuis 6 jours ») */
reset();
eq('7z commande site : âge depuis la date WooCommerce', run(`Paniers._ageTxt({ ts: Date.now() - 6 * 86400000, updated: Date.now() - 1 * 86400000, woo: { date: new Date(Date.now() - 17 * 86400000 - 3600000).toISOString() } }).txt`), 'depuis 17 jours');
eq('7z commande site sans date : repli sur la date d\'arrivée', run(`Paniers._ageTxt({ ts: Date.now() - 6 * 86400000, updated: Date.now() - 86400000, woo: { date: '' } }).d`), 6);
eq('7z devis ici : inchangé (dernière modification)', run(`Paniers._ageTxt({ ts: Date.now() - 6 * 86400000, updated: Date.now() - 2 * 86400000 }).d`), 2);

/* 7a. Note de date : ne dépend plus de la date la plus lointaine du stock. */
eq('7a date dépassée = 1', run(`Paniers._dluoScore(-10)`), 1);
eq('7a à 30 jours = 0,9', run(`Paniers._dluoScore(30)`), 0.9);
eq('7a à 90 jours = 0,5', run(`Paniers._dluoScore(90)`), 0.5);
eq('7a à 6 mois = 0,2', run(`Paniers._dluoScore(180)`), 0.2);
eq('7a à 2 ans = 0,05', run(`Paniers._dluoScore(700)`), 0.05);
eq('7a sans date = 0,05', run(`Paniers._dluoScore(9999)`), 0.05);

/* 7b. Dates dépassées et courtes D'ABORD : budget 10 € = 2 produits à 5 € → les deux urgents, pas les autres. */
paniers([sp('a', 'Loin 1', { days: 400, meat: 'Canard' }), sp('b', 'Dépassé', { days: -15, meat: 'Boeuf' }), sp('c', 'Loin 2', { days: 300, meat: 'Lapin' }), sp('d', 'Court', { days: 20, meat: 'Cerf' }), sp('e', 'Moyen', { days: 80, meat: 'Dinde' })]);
eq('7b les 2 produits urgents passent en premier', build(10).sort(), ['Court', 'Dépassé']);
eq('7b puis le suivant par date (80 jours) quand le budget le permet', build(15).sort(), ['Court', 'Dépassé', 'Moyen']);
run(`Paniers.priority = 'coeff';`);
eq('7b priorité « rentabilité » : pas de passage forcé des urgents', build(10).length, 2);

/* 7c. Âge : tout coché = âge inconnu = aucune préférence (avant : tout panier noté comme pour un chiot). */
paniers([sp('a', 'Cerf dur', { meat: 'Cerf', days: 200 }), sp('b', 'Poulet', { meat: 'Poulet', days: 200 })]);
eq('7c adulte / âge inconnu : cerf neutre', run(`Paniers._meatAgePrefScore(Paniers.candidates().find(c => c.name === 'Cerf dur'))`), 0.5);
eq('7c adulte / âge inconnu : poulet neutre', run(`Paniers._meatAgePrefScore(Paniers.candidates().find(c => c.name === 'Poulet'))`), 0.5);
run(`Paniers.ageInclude = ['0-3'];`);
eq('7c chiot choisi : poulet favorisé', run(`Paniers._meatAgePrefScore(Paniers.candidates().find(c => c.name === 'Poulet'))`), 1);
eq('7c chiot choisi : cerf pénalisé', run(`Paniers._meatAgePrefScore(Paniers.candidates().find(c => c.name === 'Cerf dur'))`), 0.1);

/* 7d. Fiche du chien : âge, mâcheur, viandes aimées, produits déjà goûtés. */
const chiot = { id: 'c1', name: 'Cliente Test', dogs: [{ id: 'd1', name: 'Chiot Test', birth: dayIso(-60), gabarit: 'petit', chew: 'doux', meats: { Lapin: 'like' }, tried: [{ id: 't', name: 'Pas aimé', verdict: 'avoid' }, { id: 'u', name: 'Adoré', verdict: 'like' }] }] };
paniers([sp('a', 'Bois dur', { meat: 'Cerf', days: 200, tags: { resistance: 'tres-forte' } }), sp('b', 'Tendre', { meat: 'Lapin', days: 200, tags: { resistance: 'faible' } }), sp('c', 'Pas aimé', { meat: 'Boeuf', days: -5 }), sp('d', 'Adoré', { meat: 'Boeuf', days: 200 }), sp('e', 'Neutre', { meat: 'Dinde', days: 200, tags: { resistance: 'moyenne' } })], { client: 'Cliente Test' }, [chiot]);
eq('7d chiot de 2 mois : âge lu sur la fiche', cand('Tendre').ages, ['0-3']);
eq('7d chiot : produit très dur écarté', cand('Bois dur'), undefined);
eq('7d produit noté « pas aimé » écarté, même à date dépassée', cand('Pas aimé'), undefined);
eq('7d viande aimée repérée', cand('Tendre').liked, true);
eq('7d produit noté « aimé » repéré', cand('Adoré').liked, true);
eq('7d produit neutre', cand('Neutre').liked, false);
eq('7d mâcheur doux : tendre = 1', run(`Paniers._gabaritResistScore(Paniers.candidates().find(c => c.name === 'Tendre'))`), 1);
eq('7d mâcheur doux : résistance moyenne = 0,6', run(`Paniers._gabaritResistScore(Paniers.candidates().find(c => c.name === 'Neutre'))`), 0.6);
/* Gros destructeur adulte : le dur est favorisé, et la résistance souhaitée se coche toute seule en choisissant la cliente. */
const gros = { id: 'c2', name: 'Cliente Deux', dogs: [{ id: 'd2', name: 'Grand Test', birth: dayIso(-900), gabarit: 'grand', chew: 'gros', meats: {} }] };
paniers([sp('a', 'Bois dur', { meat: 'Cerf', days: 200, tags: { resistance: 'tres-forte' } }), sp('b', 'Tendre', { meat: 'Lapin', days: 200, tags: { resistance: 'faible' } })], {}, [gros]);
run(`Paniers.render = function () {}; U.toast = function () {}; Paniers.resistanceInclude = Paniers.resistanceInclude.filter(r => r !== 'longue'); Paniers.setClient('Cliente Deux');`);
eq('7d gros destructeur : résistance souhaitée réglée (mastication longue jamais d\'office)', run(`Paniers.resistanceInclude`), ['moyenne', 'forte', 'tres-forte']);
eq('7d gros destructeur : très dur = 1', run(`Paniers._gabaritResistScore(Paniers.candidates().find(c => c.name === 'Bois dur'))`), 1);
eq('7d gros destructeur : le tendre est écarté par la résistance', cand('Tendre'), undefined);
/* Gros destructeur : plusieurs produits durs dans le même panier (la limite « un seul produit dur » ne vaut que pour les autres chiens) → le budget est utilisé. */
paniers([sp('a', 'Bois dur', { meat: 'Cerf', days: 200, tags: { resistance: 'tres-forte' } }), sp('b', 'Corne dure', { meat: 'Boeuf', days: 200, tags: { resistance: 'forte' } }), sp('c', 'Sabot dur', { meat: 'Buffle', days: 200, tags: { resistance: 'forte' } })], { client: 'Cliente Deux' }, [gros]);
eq('7e gros destructeur : 3 produits durs pour 15 €', build(15).sort(), ['Bois dur', 'Corne dure', 'Sabot dur']);
paniers([sp('a', 'Dur 1', { meat: 'Cerf', days: 200, tags: { resistance: 'tres-forte' } }), sp('b', 'Dur 2', { meat: 'Boeuf', days: 200, tags: { resistance: 'forte' } }), sp('c', 'Tendre', { meat: 'Lapin', days: 200, tags: { resistance: 'faible' } })]);
eq('7e chien inconnu : un seul produit dur par panier', build(15).filter(n => n.startsWith('Dur')).length, 1);

/* ══════════ 8. PANIERS : le budget au plus près (Antho 2026-11-17) ══════════ */
const total = budget => run(`Paniers._buildBasket(${budget}, [])`).reduce((a, b) => a + b.price * b.qty, 0);
/* A et B urgents à 7 €, D à 6 € (100 j), E à 8 € (300 j), C à 9 € (400 j) ; budget 22 €, 1 exemplaire par produit.
   Choix normal : A + B (14) puis D (date plus proche que E) = 20 €, reste 2 €. Finition : D (6) remplacé par E (8) → 22 € pile. */
const st8 = () => [sp('a', 'A', { days: -5, price: 7, meat: 'Boeuf' }), sp('b', 'B', { days: 10, price: 7, meat: 'Canard' }), sp('c', 'C', { days: 400, price: 9, meat: 'Lapin' }), sp('d', 'D', { days: 100, price: 6, meat: 'Dinde' }), sp('e', 'E', { days: 300, price: 8, meat: 'Cerf' })];
paniers(st8());
eq('8a budget 22 € : total pile au budget', total(22), 22);
eq('8a … les deux urgents sont toujours là', build(22).filter(n => n === 'A' || n === 'B').length, 2);
eq('8a … composé de A, B et E', build(22).sort(), ['A', 'B', 'E']);
/* Jamais un produit urgent remplacé par un produit à date longue : budget 9 €, A (7 €, dépassé) reste, C (9 €, 400 j) ne le remplace pas. */
paniers([sp('a', 'A', { days: -5, price: 7 }), sp('c', 'C', { days: 400, price: 9, meat: 'Lapin' })]);
eq('8b un urgent n\'est jamais remplacé par une date longue', build(9), ['A']);
/* Jamais au-dessus du plafond, quel que soit le budget. */
paniers(st8());
eq('8c jamais au-dessus du budget (21 €)', total(21) <= 21.005, true);
eq('8c jamais au-dessus du budget (25 €)', total(25) <= 25.005, true);
/* Deux propositions : « pile budget » ≤ 30 €, « un peu au-dessus » entre 30 et 33 € (10 %). */
paniers([sp('a', 'A', { days: -5, price: 7, meat: 'Boeuf' }), sp('b', 'B', { days: 10, price: 7, meat: 'Canard' }), sp('c', 'C', { days: 400, price: 9, meat: 'Lapin' }), sp('d', 'D', { days: 100, price: 6, meat: 'Dinde' }), sp('e', 'E', { days: 300, price: 8, meat: 'Cerf' }), sp('f', 'F', { days: 200, price: 4.5, meat: 'Poulet' })], { budget: 30 });
run(`Paniers.render = function () {}; U.toast = function () {}; Paniers._generateNow();`);
const props = run(`Paniers.proposals`);
eq('8d deux propositions', !!props && props.length, 2);
if (props) {
  const t1 = props[0].reduce((a, b) => a + b.price * b.qty, 0), t2 = props[1].reduce((a, b) => a + b.price * b.qty, 0);
  eq('8d proposition 1 : jamais au-dessus de 30 €', t1 <= 30.005, true);
  eq('8d proposition 2 : au-dessus de 30 €', t2 > 30.005, true);
  eq('8d proposition 2 : au plus 33 € (+10 %)', t2 <= 33.005, true);
}

/* ══════════ 9. PANIERS : produits déjà achetés par la cliente (Antho 2026-11-17) ══════════ */
const habituee = { id: 'c9', name: 'Cliente Habituée', dogs: [{ id: 'd9', name: 'Chien Neuf', birth: dayIso(-900), meats: {}, tried: [] }] };
const st9 = () => [sp('a', 'Produit A', { days: 200, meat: 'Boeuf' }), sp('b', 'Produit B', { days: 200, meat: 'Canard' }), sp('c', 'Produit C', { days: 200, meat: 'Lapin' }), sp('d', 'Produit D', { days: 200, meat: 'Dinde' }), sp('e', 'Produit E', { days: 200, meat: 'Cerf' })];
/* A (avec identifiant) et B (ancienne vente, SANS identifiant) achetés il y a 30 jours ; C il y a 40 jours ; E il y a 400 jours ; D jamais ; une vente annulée ne compte pas. */
const vente9 = [{ id: 'old', ts: Date.now() - 40 * 86400000, payment: 'cash', customerName: 'cliente habituée', items: [{ kind: 'M', pId: 'c', vId: 'cv', name: 'Produit C', price: 4, qty: 1, cost: 1 }] },
  { id: 'tres', ts: Date.now() - 400 * 86400000, payment: 'cash', customerName: 'Cliente Habituée', items: [{ kind: 'M', pId: 'e', vId: 'ev', name: 'Produit E', price: 4, qty: 1, cost: 1 }] },
  { id: 'last', ts: Date.now() - 30 * 86400000, payment: 'cash', customerName: 'Cliente Habituée', items: [{ kind: 'M', pId: 'a', vId: 'av', name: 'Produit A', label: '', price: 4, qty: 2, cost: 1 }, { kind: 'M', name: 'Produit B', price: 4, qty: 1, cost: 1 }] },
  { id: 'ann', ts: Date.now() - 5 * 86400000, cancelled: true, payment: 'cash', customerName: 'Cliente Habituée', items: [{ kind: 'M', pId: 'd', vId: 'dv', name: 'Produit D', price: 5, qty: 1 }] }];
sandbox.__v9 = vente9;
paniers(st9(), { client: 'Cliente Habituée' }, [habituee]); run(`Store.state.sales = __v9;`);
eq('9a dernier panier = la dernière vente non annulée', run(`Paniers._lastSale().id`), 'last');
eq('9a jours depuis le dernier achat de chaque produit', run(`Paniers._boughtAgo()`), { c: 40, e: 400, a: 30, b: 30 });
eq('9b acheté il y a moins d\'un mois : plus proposé (A, et B retrouvé par le nom)', !cand('Produit A') && !cand('Produit B'), true);
eq('9b acheté il y a plus d\'un mois : proposé comme un produit nouveau', !!cand('Produit C'), true);
run(`Paniers.__pm = Paniers._popMult; Paniers.__lm = Paniers._learnMult; Paniers._popMult = () => 1; Paniers._learnMult = () => 1;`);
eq('9b même note qu\'un produit jamais acheté', run(`(() => { const c = Paniers.candidates(); const s = x => Paniers._itemScore(c.find(k => k.name === x), new Set(), {}, Paniers._weights(), 1); return Math.abs(s('Produit C') - s('Produit D')) < 0.001; })()`), true);
run(`Paniers._popMult = Paniers.__pm; Paniers._learnMult = Paniers.__lm;`);
eq('9b budget pour 3 produits : ni A ni B', build(15).filter(n => n === 'Produit A' || n === 'Produit B').length, 0);
/* Même à date DÉPASSÉE, un produit acheté le mois dernier n'est pas reproposé (doublon). */
paniers([sp('a', 'Agneau A', { days: -5, meat: 'Boeuf' }), sp('d', 'Dinde D', { days: 200, meat: 'Dinde' })], { client: 'Cliente Habituée' }, [habituee]); run(`Store.state.sales = __v9;`);
eq('9c date dépassée mais achetée le mois dernier : écartée', build(5), ['Dinde D']);
/* … sauf s'il est ajouté à la main avant de générer (ligne verrouillée = base du panier). */
eq('9c ajouté à la main : il reste dans le panier', run(`Paniers._buildBasket(10, [{ pId: 'a', vId: 'av', lotId: 'al', name: 'Agneau A', meat: 'Boeuf', price: 5, qty: 1, locked: true }]).map(b => b.name).sort()`), ['Agneau A', 'Dinde D']);
/* Refaire le dernier panier : mêmes produits et quantités, prix d'aujourd'hui, produit manquant signalé. */
paniers([sp('a', 'Produit A', { days: 200, price: 6 }), sp('c', 'Produit C', { days: 200 })], { client: 'Cliente Habituée' }, [habituee]); run(`Store.state.sales = __v9; Paniers.render = function () {}; U.toast = (m, e) => __msg.push(m);`);
sandbox.__msg = [];
run(`Paniers.redoLast()`);
eq('9e refaire : produit A ×2', run(`Paniers.basket.map(b => b.name + ' x' + b.qty)`), ['Produit A x2']);
eq('9e refaire : prix d\'aujourd\'hui', run(`Paniers.basket[0].price`), 6);
eq('9e refaire : produit B manquant signalé', /Produit B/.test(sandbox.__msg.join(' ')), true);
/* Voir le dernier panier : une fenêtre, sans toucher au panier en cours. */
sandbox.__modal = null; run(`U.modal = o => { __modal = o; }; Paniers.showLast();`);
eq('9f voir : fenêtre avec le contenu du dernier panier', !!sandbox.__modal && /Produit A/.test(sandbox.__modal.body) && /Produit B/.test(sandbox.__modal.body), true);
eq('9f voir : le panier en cours ne change pas', run(`Paniers.basket.length`), 1);

/* ══════════ 10. PANIERS : mastication longue (cornes, bois naturels) ══════════ */
paniers([sp('a', 'Corne test', { meat: 'Cornes', days: 200, tags: { resistance: 'longue' } }), sp('b', 'Tendre', { meat: 'Lapin', days: 200, tags: { resistance: 'faible' } })], {}, [chiot]);
run(`Paniers.client = 'Cliente Test';`);
eq('10a chiot de 2 mois : pas de mastication longue', cand('Corne test'), undefined);
paniers([sp('a', 'Corne test', { meat: 'Cornes', days: 200, tags: { resistance: 'longue' } }), sp('b', 'Bois test', { meat: 'Bois Naturel', days: 200, tags: { resistance: 'longue' } }), sp('c', 'Tendre', { meat: 'Lapin', days: 200, tags: { resistance: 'faible' } })]);
eq('10b chien inconnu : une seule mastication dure par panier', build(15).filter(n => n !== 'Tendre').length, 1);
paniers([sp('a', 'Corne test', { meat: 'Cornes', days: 200, tags: { resistance: 'longue' } })], {}, [gros]);
run(`Paniers.render = function () {}; U.toast = function () {}; Paniers.resistanceInclude = Paniers.resistanceInclude.filter(r => r !== 'longue'); Paniers.setClient('Cliente Deux');`);
eq('10c gros destructeur : mastication longue PAS cochée d\'office', run(`Paniers.resistanceInclude.includes('longue')`), false);
run(`Paniers.resistanceInclude.push('longue');`);
eq('10c gros destructeur : mastication longue très bien notée', run(`Paniers._gabaritResistScore(Paniers.candidates().find(c => c.name === 'Corne test'))`), 1);

/* ══════════ 11. PANIERS : particularités du chien et races (Antho 2026-11-17) ══════════ */
const sz = (id, name, label, o) => { const x = sp(id, name, o); x.variants[0].mode = 'size'; x.variants[0].label = label; x.variants[0].value = label; return x; };
const st11 = () => [sp('a', 'Peau', { days: 200, meat: 'Boeuf', tags: { ramollit: 'oui', resistance: 'moyenne' } }), sz('b', 'Bois', 'S', { days: 200, meat: 'Cerf', tags: { resistance: 'longue' } }),
  sz('c', 'Bois L', 'L', { days: 200, meat: 'Buffle', tags: { resistance: 'longue' } }), sp('d', 'Oreille grasse', { days: 200, meat: 'Porc', tags: { gras: 'gras', resistance: 'faible' } }),
  sp('e', 'Tendon', { days: 200, meat: 'Lapin', tags: { resistance: 'faible', gras: 'peu' } }), sp('f', 'Poisson', { days: 200, meat: 'Poisson', tags: { resistance: 'faible' } })];
const names11 = () => run(`Paniers.candidates().map(c => c.name).sort()`);
paniers(st11());
eq('11a sans particularité : tout est proposé', names11(), ['Bois', 'Bois L', 'Oreille grasse', 'Peau', 'Poisson', 'Tendon']);
run(`Paniers.risks.glouton = true;`);
eq('11b glouton : ni « se ramollit » ni petite taille', names11(), ['Bois L', 'Oreille grasse', 'Poisson', 'Tendon']);
run(`Paniers.gabaritInclude = ['petit'];`);
eq('11b glouton mais petit chien : la petite taille revient (la taille L est pour moyen / grand)', names11(), ['Bois', 'Oreille grasse', 'Poisson', 'Tendon']);
paniers(st11()); run(`Paniers.risks.teeth = true;`);
eq('11c dents fragiles : rien de dur', names11(), ['Oreille grasse', 'Peau', 'Poisson', 'Tendon']);
paniers(st11()); run(`Paniers.risks.surpoids = true;`);
eq('11d surpoids : rien de gras', names11(), ['Bois', 'Bois L', 'Peau', 'Poisson', 'Tendon']);
paniers(st11()); run(`Paniers.risks.energique = true;`);
eq('11e très énergique sans fiche : mastication longue très bien notée', run(`Paniers._gabaritResistScore(Paniers.candidates().find(c => c.name === 'Bois L'))`), 1);
/* Fiche chien avec une race : particularités et viandes à éviter de la race, cochées toutes seules. */
const racee = { id: 'c11', name: 'Cliente Race', dogs: [{ id: 'd11', name: 'Molosse Test', birth: dayIso(-1500), breeds: ['dogue-de-bordeaux'], meats: {}, tried: [] }] };
paniers(st11(), {}, [racee]);
run(`Store.state.settings.breeds = JSON.parse(JSON.stringify(RACES_DEFAULT)); Store.state.settings.breeds.find(r => r.id === 'dogue-de-bordeaux').avoidMeats = ['Poisson'];
     Paniers.render = function () {}; U.toast = function () {}; Paniers.setClient('Cliente Race');`);
eq('11f race molosse : glouton et risque d\'étouffement cochés', run(`Paniers.risks.glouton && Paniers.risks.choke`), true);
eq('11f race : viande à éviter écartée, « se ramollit » écarté', names11().includes('Poisson') || names11().includes('Peau'), false);
/* La fiche du chien l'emporte sur la race. */
const corr = JSON.parse(JSON.stringify(racee)); corr.dogs[0].glouton = 'non'; corr.dogs[0].choke = 'non';
paniers(st11(), {}, [corr]); run(`Store.state.settings.breeds = null; Paniers.render = function () {}; U.toast = function () {}; Paniers.setClient('Cliente Race');`);
eq('11g fiche « non glouton, pas de risque » : rien de coché', run(`Paniers.risks.glouton || Paniers.risks.choke`), false);

/* ══════════ 12. PANIERS : une mastication longue par panier, types de panier (Antho 2026-11-17) ══════════ */
const longs = () => [sp('a', 'Corne 1', { meat: 'Cornes', days: 200, tags: { resistance: 'longue' } }), sp('b', 'Corne 2', { meat: 'Buffle', days: 200, tags: { resistance: 'longue' } }), sp('c', 'Bois 3', { meat: 'Cerf', days: 200, tags: { resistance: 'longue' } }), sp('d', 'Tendre', { meat: 'Lapin', days: 200, tags: { resistance: 'faible' } })];
paniers(longs(), {}, [gros]); run(`Paniers.render = function () {}; U.toast = function () {}; Paniers.resistanceInclude = Paniers.resistanceInclude.filter(r => r !== 'longue'); Paniers.setClient('Cliente Deux'); Paniers.resistanceInclude.push('longue');`);
eq('12a gros destructeur : jamais deux mastications longues', build(20).filter(n => n !== 'Tendre').length, 1);
paniers(longs(), {}, [gros]); run(`Paniers.render = function () {}; U.toast = function () {}; Paniers.resistanceInclude = Paniers.resistanceInclude.filter(r => r !== 'longue'); Paniers.setClient('Cliente Deux');`);
eq('12b mastication longue décochée : aucune, même pour un chien très énergique', build(20).filter(n => n !== 'Tendre').length, 0);
/* Types de panier : budget 10 €, produits à 4 € → 8 € au plus près ; la vente propose aussi 12 € (≤ 11 €… non : +10 % = 11 €, donc pas de 2e) */
const kinds = () => [sp('a', 'A', { days: 200, price: 4, meat: 'Boeuf' }), sp('b', 'B', { days: 200, price: 4, meat: 'Canard' }), sp('c', 'C', { days: 200, price: 3, meat: 'Lapin' }), sp('d', 'D', { days: 200, price: 2.5, meat: 'Dinde' })];
const gen = k => { paniers(kinds(), { budget: 10, kind: k }); run(`Paniers.render = function () {}; U.toast = function () {}; Paniers._generateNow();`); const ps = run(`Paniers.proposals`) || [run(`Paniers.basket`)]; return ps.map(b => Math.round(b.reduce((a, x) => a + x.price * x.qty, 0) * 100) / 100); };
eq('12c vente : deux propositions (au plus près, puis au-dessus)', gen('vente').length, 2);
eq('12d commande site : une seule proposition, JAMAIS sous le montant payé (Antho 2026-11-17)', gen('site').length === 1 && gen('site')[0] >= 9.995, true);
eq('12d commande site : le plus petit dépassement possible sans répéter un produit (4 + 4 + 2,5 = 10,50 €)', gen('site')[0], 10.5);
eq('12e lot à gagner : une seule proposition, jamais au-dessus', gen('lot').every(t => t <= 10.005) && gen('lot').length === 1, true);
/* Lot à gagner : à date égale, le plus fort coefficient d'abord ; une date dépassée passe quand même en premier. */
const lotSt = () => { const a = sp('a', 'Faible coeff', { days: 200, price: 4, meat: 'Boeuf' }), b = sp('b', 'Fort coeff', { days: 200, price: 4, meat: 'Canard' }), c = sp('c', 'Dépassé', { days: -3, price: 4, meat: 'Lapin' }); return [a, b, c]; };
paniers(lotSt(), { budget: 4, kind: 'lot' });
run(`Pricing._calcAllM = Pricing._calcAllM; Paniers.candidates = (orig => function (...a) { const out = orig.apply(this, a); out.forEach(c => { c.coeff = c.name === 'Fort coeff' ? 3 : c.name === 'Faible coeff' ? 1.2 : 2; }); return out; })(Paniers.candidates);`);
eq('12f lot : une date dépassée passe en premier', build(4), ['Dépassé']);
eq('12f lot : puis le plus fort coefficient', build(8).sort(), ['Dépassé', 'Fort coeff']);
run(`Paniers.kind = 'site';`);
eq('12g commande site : la date dépassée passe toujours, puis le plus fort coefficient', build(8).sort(), ['Dépassé', 'Fort coeff']);
run(`Paniers.kind = 'vente';`);
eq('12g vente (mix) : deux produits pour 8 €', build(8).sort().length, 2);

/* ══════════ 13. PANIERS : « préfère le tendre », race sans fiche (Antho 2026-11-17) ══════════ */
const st13 = () => [sp('a', 'Dur', { days: 200, meat: 'Boeuf', tags: { resistance: 'forte' } }), sp('b', 'Tendre', { days: 200, meat: 'Lapin', tags: { resistance: 'faible' } }), sp('c', 'Moyen', { days: 200, meat: 'Dinde', tags: { resistance: 'moyenne' } })];
paniers(st13()); run(`Paniers.render = function () {}; U.toast = function () {}; Paniers.toggleRisk('energique'); Paniers.toggleRisk('tendre');`);
eq('13a « préfère le tendre » décoche « très énergique »', run(`Paniers.risks.energique`), false);
eq('13a « préfère le tendre » : rien de dur', names11().includes('Dur'), false);
eq('13a « préfère le tendre » : le tendre mieux noté que le moyen', run(`(() => { const c = Paniers.candidates(); return Paniers._gabaritResistScore(c.find(k => k.name === 'Tendre')) > Paniers._gabaritResistScore(c.find(k => k.name === 'Moyen')); })()`), true);
paniers(st13()); run(`Paniers.render = function () {}; U.toast = function () {}; Store.state.settings.breeds = JSON.parse(JSON.stringify(RACES_DEFAULT)); Store.state.settings.breeds.find(r => r.id === 'border-collie').avoidMeats = ['Dinde']; Paniers.resistanceInclude = ['faible', 'moyenne']; Paniers.addRace('border-collie');`);
eq('13b race choisie sans fiche : très énergique coché', run(`Paniers.risks.energique`), true);
eq('13b race : gabarit pré-rempli', run(`Paniers.gabaritInclude`), ['moyen']);
eq('13b race : résistance de gros mâcheur, sans mastication longue', run(`Paniers.resistanceInclude`), ['moyenne', 'forte', 'tres-forte']);
eq('13b race : viande à éviter ajoutée aux exclusions', run(`Paniers.excludeMeats`), ['Dinde']);
run(`Store.state.settings.breeds = null;`);

/* ══════════ 14. PANIERS : commande site = juste milieu ; compléter le panier (Antho 2026-11-17) ══════════ */
/* Date courte (20 j) à faible coefficient contre date lointaine à très fort coefficient : le lot prend la date courte d'office, la commande site pèse les deux. */
const mid = () => [sp('a', 'Court faible', { days: 20, price: 4, meat: 'Boeuf' }), sp('b', 'Loin fort', { days: 300, price: 4, meat: 'Canard' })];
const coefPatch = `Paniers.candidates = (orig => function (...a) { const out = orig.apply(this, a); out.forEach(c => { c.coeff = c.name === 'Loin fort' ? 4 : 1.1; }); return out; })(Paniers.candidates);`;
paniers(mid(), { kind: 'lot' }); run(coefPatch);
eq('14a lot : la date courte d\'office', build(4), ['Court faible']);
paniers(mid(), { kind: 'site' }); run(coefPatch);
eq('14a commande site : coefficients plus élevés (Antho 2026-11-18) — coeff 4 contre 1,1 passe devant une date à 20 j', build(4), ['Loin fort']);
paniers([sp('a', 'Court faible', { days: 60, price: 4, meat: 'Boeuf' }), sp('b', 'Loin fort', { days: 300, price: 4, meat: 'Canard' })], { kind: 'site' }); run(coefPatch);
eq('14a commande site : à 2 mois, le gros coefficient passe devant (juste milieu)', build(4), ['Loin fort']);
/* Compléter : les produits déjà là restent, on ajoute jusqu'au budget, jamais au-dessus. */
paniers([sp('a', 'A', { days: 200, price: 5, meat: 'Boeuf' }), sp('b', 'B', { days: 200, price: 3, meat: 'Canard' }), sp('c', 'C', { days: 200, price: 1, meat: 'Lapin' })], { budget: 10 });
run(`Paniers.render = function () {}; U.toast = function () {}; Paniers.basket = [{ pId: 'a', vId: 'av', lotId: 'al', name: 'A', meat: 'Boeuf', price: 5, qty: 1, locked: false }]; Paniers.complete();`);
eq('14b compléter : le produit déjà là reste (non verrouillé)', run(`Paniers.basket[0].name + ' ' + Paniers.basket[0].locked`), 'A false');
eq('14b compléter : tout ce qui rentre est ajouté (5 + 3 + 1), jamais au-dessus', run(`Paniers.basket.reduce((a, b) => a + b.price * b.qty, 0)`), 9);

/* ══════════ 15. PASTILLES : tailles « comme le produit » (Antho 2026-11-17) ══════════ */
/* Formats au gramme = même produit : les pastilles propres à une taille sont ignorées (d'office), sauf si Antho décoche. Tailles S/M/L : chacune garde les siennes. */
paniers([{ id: 'g', name: 'Poumon', meatType: 'Agneau', tags: { age: ['11+'] }, variants: [
  { id: 'g1', mode: 'gram', value: 50, priceTTC: 2, costUnit: 1, lots: [], tags: { age: ['0-3'] } },
  { id: 'g2', mode: 'gram', value: 100, priceTTC: 4, costUnit: 1, lots: [] }] },
  { id: 's', name: 'Bâton', meatType: 'Boeuf', tags: {}, variants: [
  { id: 's1', mode: 'size', value: 'S', label: 'S', priceTTC: 2, costUnit: 1, lots: [], tags: { age: ['0-3'] } },
  { id: 's2', mode: 'size', value: 'L', label: 'L', priceTTC: 4, costUnit: 1, lots: [] }] }]);
eq('15a au gramme : comme le produit d\'office', run(`Stock.sameTags(Store.state.stockM[0])`), true);
eq('15a au gramme : l\'âge propre à la taille est ignoré', run(`Stock.variantTags(Store.state.stockM[0], Store.state.stockM[0].variants[0])`), null);
eq('15b tailles S/L : chacune garde ses pastilles', run(`Stock.sameTags(Store.state.stockM[1])`), false);
eq('15b tailles S/L : âge propre gardé', run(`Stock.variantTags(Store.state.stockM[1], Store.state.stockM[1].variants[0]).age`), ['0-3']);
run(`Store.state.stockM[0].tags.sameAll = false;`);
eq('15c décoché par Antho : l\'âge de la taille revient', run(`Stock.variantTags(Store.state.stockM[0], Store.state.stockM[0].variants[0]).age`), ['0-3']);

/* ══════════ 16. PANIERS : grand chien, dents fragiles ; pastilles chiot ↔ sénior (Antho 2026-11-17) ══════════ */
paniers([sp('a', 'Pour tous', { days: 200, price: 4, meat: 'Agneau', tags: { gabarit: ['petit', 'moyen', 'grand'], resistance: 'forte' } }),
         sp('b', 'Pour les grands', { days: 200, price: 4, meat: 'Boeuf', tags: { gabarit: ['moyen', 'grand'], resistance: 'forte' } })], { gabaritInclude: ['grand'] });
eq('16a grand chien : le produit sans « Petit » passe devant', build(4), ['Pour les grands']);
run(`Paniers.gabaritInclude = ['moyen'];`);
run(`Paniers.__pm = Paniers._popMult; Paniers.__lm = Paniers._learnMult; Paniers._popMult = () => 1; Paniers._learnMult = () => 1;`);
eq('16a chien moyen : aucune préférence (pénalité nulle)', run(`Paniers._fitMult(Paniers.candidates().find(c => c.name === 'Pour tous'))`), 1);
run(`Paniers._popMult = Paniers.__pm; Paniers._learnMult = Paniers.__lm;`);
paniers([sp('a', 'Adulte seul', { days: 200, price: 4, meat: 'Agneau', tags: { age: ['11+'], resistance: 'faible' } }),
         sp('b', 'Sénior aussi', { days: 200, price: 4, meat: 'Boeuf', tags: { age: ['11+', 'senior'], resistance: 'faible' } })], { risks: { teeth: true } });
eq('16b dents fragiles : le produit « Sénior » passe devant', build(4), ['Sénior aussi']);
const ageG = `Stock._pastGroups().find(g => g.k === 'age')`;
eq('16c cocher 3-5 mois coche aussi Sénior', run(`Stock._pastToggle(${ageG}, [], '3-5')`), ['3-5', 'senior']);
eq('16c cocher Sénior coche aussi 0-3 et 3-5', run(`Stock._pastToggle(${ageG}, ['11+'], 'senior')`), ['11+', 'senior', '0-3', '3-5']);
eq('16c décocher Sénior ne recoche rien', run(`Stock._pastToggle(${ageG}, ['0-3', '3-5', 'senior'], 'senior')`), ['0-3', '3-5']);

/* ══════════ 17. PASTILLES : produits incomplets (Antho 2026-11-17) ══════════ */
paniers([{ id: 'n', name: 'Nerf', meatType: 'Agneau', tags: { resistance: 'moyenne', age: ['0-3'], gabarit: ['petit'] }, variants: [{ id: 'n1', mode: 'piece', value: 1, priceTTC: 3, costUnit: 1, lots: [] }] },
  { id: 'b', name: 'Bâton', meatType: 'Boeuf', tags: { hypo: 'non', resistance: 'forte', odeur: 'faible', gras: 'non', ramollit: 'non' }, variants: [
    { id: 's', mode: 'size', value: 'S', label: 'S', priceTTC: 3, costUnit: 1, lots: [], tags: { age: ['11+'], gabarit: ['petit'] } },
    { id: 'l', mode: 'size', value: 'L', label: 'L', priceTTC: 5, costUnit: 1, lots: [] }] }]);
eq('17a il manque odeur, gras, se ramollit (hypo = agneau par défaut)', run(`Stock.pastMissing(Store.state.stockM[0])`), ['odeur', 'gras', 'ramollit']);
eq('17b tailles réglées à part : la taille L sans âge est signalée', run(`Stock.pastMissing(Store.state.stockM[1])`), ['age']);
run(`Store.state.stockM[1].variants[1].tags = { age: ['11+'] };`);
eq('17b chaque taille a son âge (gabarit L déduit de la taille) : complet', run(`Stock.pastMissing(Store.state.stockM[1])`), []);
/* Tailles réglées à part : l'âge / le gabarit du PRODUIT ne comptent plus (Antho : « qui est prioritaire ? » → les tailles). */
run(`Store.state.stockM[1].tags.gabarit = ['petit', 'moyen', 'grand']; Store.state.stockM[1].tags.age = ['0-3'];`);
eq('17c gabarit du produit ignoré : la taille L garde le sien (L = moyen + grand)', run(`Paniers._mergeTags(Stock.effTags(Store.state.stockM[1]), Stock.variantTags(Store.state.stockM[1], Store.state.stockM[1].variants[1])).gabarit`), ['moyen', 'grand']);
eq('17c âge du produit ignoré', run(`Stock.effTags(Store.state.stockM[1]).age`), []);

/* ══════════ 18. PASTILLES : double-clic sur la partie grisée = toutes les tailles (Antho 2026-11-17) ══════════ */
paniers([{ id: 'm', name: 'Museau', meatType: 'Boeuf', tags: {}, variants: ['S', 'M', 'L'].map(z => ({ id: 'm' + z, mode: 'size', value: z, label: z, priceTTC: 3, costUnit: 1, lots: [] })) }]);
run(`Stock.render = Stock.renderM = function () {}; U.toast = function () {}; Store.save = function () {};`);
run(`Stock.setPastAllV('m', 'age', '11+');`);
eq('18a 11 mois + écrit sur les 3 tailles', run(`Store.state.stockM[0].variants.map(v => (v.tags.age || []).join())`), ['11+', '11+', '11+']);
run(`Stock.setPastAllV('m', 'age', '11+');`);
eq('18a re-double-clic : retiré partout', run(`Store.state.stockM[0].variants.map(v => !!(v.tags && v.tags.age))`), [false, false, false]);
run(`Stock.setPastAllV('m', 'age', '*');`);
eq('18b « Tous » : tous les âges sur chaque taille', run(`Store.state.stockM[0].variants.every(v => v.tags.age.length === 5)`), true);
eq('18c le gabarit déduit de chaque taille ne bouge pas', run(`Store.state.stockM[0].variants.map(v => Stock.variantTags(Store.state.stockM[0], v).gabarit.join())`), ['petit', 'moyen', 'moyen,grand']);

/* ══════════ 19. HYPOALLERGÉNIQUE par défaut (Antho 2026-11-17) ══════════ */
eq('19a autruche = oui', run(`Stock.hypoDefault('Autruche')`), 'oui');
eq('19a bœuf = non', run(`Stock.hypoDefault('Bœuf')`), 'non');
eq('19a chèvre = à vérifier (non renseigné)', run(`Stock.hypoDefault('Chèvre')`), '');
paniers([sp('a', 'Bœuf non', { days: 200, price: 4, meat: 'Boeuf' }), sp('b', 'Autruche oui', { days: 200, price: 4, meat: 'Autruche' })], { hypoOnly: true });
eq('19b « hypoallergénique uniquement » : le « non » ne passe plus', run(`Paniers.candidates().map(c => c.name)`), ['Autruche oui']);

/* ══════════ 20. PRODUITS JUMEAUX avec / sans poils (Antho 2026-11-17) ══════════ */
paniers([sp('a', 'Museaux de bœuf', { days: 200, price: 4, meat: 'Boeuf', tags: { resistance: 'moyenne', odeur: 'forte' } }),
         sp('b', 'Museaux de bœuf avec poils', { days: 200, price: 4, meat: 'Boeuf', tags: { poil: 'avec' } }),
         sp('c', 'Oreille de lapin', { days: 200, price: 4, meat: 'Lapin' })]);
run(`Stock.render = Stock.renderM = function () {}; U.toast = function () {}; Store.save = function () {};`);
eq('20a la paire est proposée', run(`Stock.twinSuggestions().map(g => g.map(p => p.id).join('+'))`), ['a+b']);
run(`Stock.linkTwin('a', 'b');`);
eq('20b liés dans les deux sens', run(`[Stock.twinIdOf('a'), Stock.twinIdOf('b')]`), ['b', 'a']);
eq('20b à la liaison, le jumeau vide reçoit les pastilles (pas le poil)', run(`[Store.state.stockM[1].tags.resistance, Store.state.stockM[1].tags.poil]`), ['moyenne', 'avec']);
run(`Stock.setPast('b', 'gras', 'peu');`);
eq('20c une pastille réglée sur l\'un suit sur l\'autre', run(`Store.state.stockM[0].tags.gras`), 'peu');
eq('20d jamais les deux dans le même panier', build(12).sort(), ['Museaux de bœuf', 'Oreille de lapin']);

/* ══════════ 21. STATS : avec ou sans poils (Antho 2026-11-17) ══════════ */
paniers([sp('a', 'Museaux', { days: 200, price: 4, meat: 'Boeuf' }), sp('b', 'Museaux avec poils', { days: 200, price: 5, meat: 'Boeuf', tags: { poil: 'avec' } })]);
run(`Stock.render = Stock.renderM = function () {}; U.toast = function () {}; Store.save = function () {}; Stock.linkTwin('a', 'b');`);
eq('21a quantités et CA par version', run(`(r => [r.name, r.sans.qty, r.avec.qty, r.avec.ca, Math.round(r.pctAvec)])(Stats._twinStats([{ items: [{ kind: 'M', pId: 'a', qty: 3, price: 4 }, { kind: 'M', pId: 'b', qty: 1, price: 5 }] }, { items: [{ kind: 'M', name: 'Museaux avec poils', qty: 1, price: 5 }] }])[0])`), ['Museaux', 3, 2, 10, 40]);

/* ══════════ 22. FRIANDISES D'ÉDUCATION : 5 pastilles masquées (Antho 2026-11-17) ══════════ */
paniers([sp('a', 'Saucisse', { days: 200, price: 4, meat: 'Boeuf', tags: { type: 'education', resistance: 'forte', age: ['11+'], gras: 'peu', hypo: 'non' } })], { resistanceInclude: ['faible'], ageInclude: ['0-3'] });
eq('22a jamais « incomplète » pour résistance / odeur / ramollit / âge / gabarit', run(`Stock.pastMissing(Store.state.stockM[0])`), []);
eq('22b la résistance et l\'âge saisis avant sont ignorés : proposée à un chiot', run(`Paniers.candidates().map(c => c.name)`), ['Saucisse']);
eq('22c valeurs gardées en réserve', run(`Store.state.stockM[0].tags.resistance`), 'forte');

/* ══════════ 23. ÂGE DU CHIEN : borne atteinte = tranche suivante (Antho 2026-11-17) ══════════ */
{ const born = m => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - m); return d.toISOString().slice(0, 10); };
  eq('23 4 mois révolus = 3-5 mois', run(`Paniers._dogAges({ birth: '${born(4)}' })`), ['3-5']);
  eq('23 5 mois révolus = 6-10 mois', run(`Paniers._dogAges({ birth: '${born(5)}' })`), ['6-10']);
  eq('23 10 mois révolus = 11 mois +', run(`Paniers._dogAges({ birth: '${born(10)}' })`), ['11+']);
  eq('23 2 mois = 0-3 mois', run(`Paniers._dogAges({ birth: '${born(2)}' })`), ['0-3']); }

/* ══════════ 24. PRODUITS CHAT SEUL : 6 pastilles masquées (Antho 2026-11-17) ══════════ */
paniers([sp('a', 'Bâtonnet', { days: 200, price: 4, meat: 'Bois Naturel', tags: { species: ['chat'] } }), sp('b', 'Mixte', { days: 200, price: 4, meat: 'Bois Naturel', tags: { species: ['chien', 'chat'] } })]);
eq('24a chat seul : rien à compléter sauf l\'hypo (déjà « non » d\'office)', run(`Stock.pastMissing(Store.state.stockM[0])`), []);
eq('24b chien + chat : pastilles toujours demandées', run(`Stock.pastMissing(Store.state.stockM[1]).length`), 6);

/* ══════════ 25. JUMEAUX de structures différentes : l'âge suit taille par taille (Antho 2026-11-17) ══════════ */
paniers([sp('a', 'Oreille de cerf', { days: 200, price: 4, meat: 'Cerf', tags: { age: ['11+'] } }),
  { id: 'b', name: 'Oreille de cerf avec poils', meatType: 'Cerf', tags: { poil: 'avec' }, variants: ['S', 'M'].map(z => ({ id: 'b' + z, mode: 'size', value: z, label: z, priceTTC: 4, costUnit: 1, lots: [], tags: { gabarit: [z === 'S' ? 'petit' : 'moyen'] } })) }]);
run(`Stock.render = Stock.renderM = function () {}; U.toast = function () {}; Store.save = function () {}; Store.state.stockM[0].twinId = 'b'; Store.state.stockM[1].twinId = 'a';`);
run(`Stock.setPast('a', 'age', '6-10');`);
eq('25a l\'âge du produit simple arrive sur chaque taille de l\'autre', run(`Store.state.stockM[1].variants.map(v => v.tags.age.join())`), ['11+,6-10', '11+,6-10']);
eq('25a le gabarit des tailles ne bouge pas', run(`Store.state.stockM[1].variants.map(v => v.tags.gabarit.join())`), ['petit', 'moyen']);
run(`Stock.setPastAllV('b', 'age', 'senior');`);
eq('25b dans l\'autre sens : toutes les tailles réunies sur le produit simple', run(`Store.state.stockM[0].tags.age.slice().sort()`), ['0-3', '11+', '3-5', '6-10', 'senior']);

/* ══════════ 26. PRODUITS LIÉS : pastille séparée (Antho 2026-11-17) ══════════ */
paniers([sp('a', 'Museau de chèvre', { days: 200, price: 4, meat: 'Chevre', tags: { resistance: 'moyenne', gras: 'peu' } }), sp('b', 'Museau de chèvre avec poils', { days: 200, price: 4, meat: 'Chevre', tags: { poil: 'avec', resistance: 'moyenne', gras: 'peu' } })]);
run(`Stock.render = Stock.renderM = function () {}; U.toast = function () {}; Store.save = function () {}; Store.state.stockM[0].twinId = 'b'; Store.state.stockM[1].twinId = 'a';`);
run(`Stock.toggleTwinFree('b', 'resistance'); Stock.setPast('b', 'resistance', 'forte'); Stock.setPast('b', 'gras', 'moyen');`);
eq('26a résistance séparée : l\'autre garde la sienne', run(`Store.state.stockM[0].tags.resistance`), 'moyenne');
eq('26a gras toujours commun', run(`Store.state.stockM[0].tags.gras`), 'moyen');
run(`Stock.toggleTwinFree('a', 'resistance');`);
eq('26b reliée depuis l\'autre : sa valeur est reprise', run(`[Store.state.stockM[1].tags.resistance, Stock.twinFree(Store.state.stockM[1]).length]`), ['moyenne', 0]);

/* ══════════ 27. VARIÉTÉ DU PANIER (Antho 2026-11-17) ══════════ */
eq('27a morceau : 1er mot, singulier, hareng = sprat', run(`[Paniers._cutKey("Oreilles d'agneaux"), Paniers._cutKey("Cou d'oie"), Paniers._cutKey('Sprat'), Paniers._cutKey('Trachée de bœuf')]`), ['oreille', 'cou', 'hareng', 'trachee']);
paniers([sp('a', 'Trachée d\'agneau', { days: 200, price: 2, meat: 'Agneau', tags: { resistance: 'faible' } }),
         sp('b', 'Trachée d\'autruche', { days: 200, price: 2, meat: 'Autruche', tags: { resistance: 'faible' } }),
         sp('c', 'Oreille d\'agneau', { days: 200, price: 2, meat: 'Agneau', tags: { resistance: 'faible' } }),
         sp('d', 'Oreille de bœuf', { days: 200, price: 2, meat: 'Boeuf', tags: { resistance: 'moyenne' } }),
         sp('e', 'Cou d\'oie', { days: 200, price: 2, meat: 'Oie', tags: { resistance: 'faible' } }),
         sp('f', 'Cou de dinde', { days: 200, price: 2, meat: 'Dinde', tags: { resistance: 'faible' } })], { maxPerProduct: 2 });
{ const b = build(8); 
  eq('27b 4 produits différents, jamais deux fois le même', new Set(b).size, 4);
  eq('27b jamais deux trachées ni deux cous de même dureté', [b.filter(n => /Trach/.test(n)).length <= 1, b.filter(n => /^Cou/.test(n)).length <= 1], [true, true]); }
eq('27c oreille d\'agneau (faible) + oreille de bœuf (moyenne) : pas trop proches', run(`Paniers._tooClose(Paniers.candidates().find(c => c.pId === 'd'), [{ pId: 'c', vId: 'cv' }])`), false);

/* ══════════ 28. PANIER : retiré / remplacé jamais remis, remplacer sans doublon (Antho 2026-11-18) ══════════ */
paniers([sp('a', 'Cou d\'oie', { days: 200, price: 2, meat: 'Oie', tags: { resistance: 'faible' } }), sp('b', 'Cou de dinde', { days: 200, price: 3, meat: 'Dinde', tags: { resistance: 'faible' } }),
         sp('c', 'Museau de bœuf', { days: 200, price: 5, meat: 'Boeuf', tags: { resistance: 'moyenne' } }), sp('d', 'Groin de porc', { days: 200, price: 2, meat: 'Porc', tags: { resistance: 'moyenne' } }),
         sp('e', 'Fletan', { days: 200, price: 5, meat: 'Poisson', tags: { resistance: 'faible' } })], { budget: 30 });
run(`Paniers.render = function () {}; U.toast = function () {}; Paniers._dropped = []; Paniers.basket = [
  { pId: 'b', vId: 'bv', lotId: 'bl', name: 'Cou de dinde', meat: 'Dinde', price: 3, qty: 1 }, { pId: 'a', vId: 'av', lotId: 'al', name: "Cou d'oie", meat: 'Oie', price: 2, qty: 1 }];`);
run(`Paniers.swapItem(0);`);
eq('28a remplacer « Cou de dinde » : ni un 2e « Cou d\'oie » ni un autre cou', run(`Paniers.basket.map(b => b.name).filter(n => /^Cou/.test(n)).length`), 1);
eq('28a le remplaçant est d un autre type (pas un cou)', run(`/^Cou/.test(Paniers.basket[0].name)`), false);
run(`Paniers.excludeItem(Paniers.basket.findIndex(b => b.pId === 'a')); Paniers.complete();`);
eq('28b écarté (🚫) puis « Compléter » : pas remis', run(`Paniers.basket.some(b => b.pId === 'a')`), false);
eq('28c remplacé (🔄) : pas écarté, il reste proposable (2026-11-19)', run(`[Paniers._dropped.includes('b'), Paniers.candidates().some(c => c.pId === 'b')]`), [false, true]);
eq('28d écarté (🚫) : dans « Écartés de ce panier », pas dans les réglages', run(`[Paniers._dropped.includes('a'), Paniers.excludeProducts.includes('a')]`), [true, false]);

/* ══════════ 29. REMPLACER = un ou plusieurs produits pour le même budget (Antho 2026-11-18) ══════════ */
paniers([sp('a', 'Museau de bœuf', { days: 200, price: 6, meat: 'Boeuf', tags: { resistance: 'moyenne' } }), sp('b', 'Groin de porc', { days: 200, price: 3, meat: 'Porc', tags: { resistance: 'moyenne' } }),
         sp('c', 'Fletan', { days: 200, price: 3, meat: 'Poisson', tags: { resistance: 'faible' } }), sp('d', 'Queue de bœuf', { days: 200, price: 4, meat: 'Boeuf', tags: { resistance: 'moyenne' } })], { budget: 10 });
run(`Paniers.render = function () {}; U.toast = function () {}; Paniers._dropped = []; Paniers.basket = [
  { pId: 'a', vId: 'av', lotId: 'al', name: 'Museau de bœuf', meat: 'Boeuf', price: 6, qty: 1 }, { pId: 'd', vId: 'dv', lotId: 'dl', name: 'Queue de bœuf', meat: 'Boeuf', price: 4, qty: 1 }];`);
run(`Paniers.swapItem(0);`);
eq('29a museau (6 €) remplacé par deux produits à 3 €', run(`Paniers.basket.map(b => b.name).slice(0, 2).sort()`), ['Fletan', 'Groin de porc']);
eq('29a la queue de bœuf reste en dernier, le museau est parti', run(`[Paniers.basket[Paniers.basket.length - 1].name, Paniers.basket.some(b => b.pId === 'a')]`), ['Queue de bœuf', false]);
eq('29a total inchangé', run(`Paniers.basket.reduce((a, b) => a + b.price * b.qty, 0)`), 10);

/* ══════════ 30. CHIOT : taille actuelle estimée (Antho 2026-11-18) ══════════ */
{ const born = m => new Date(Date.now() - m * 30.44 * 86400000).toISOString().slice(0, 10);
  run(`Store.state.settings.breeds = [{ id: 'bc', name: 'Border collie', wMin: 14, wMax: 20 }, { id: 'lab', name: 'Labrador retriever', wMin: 25, wMax: 36 }, { id: 'chi', name: 'Chihuahua', wMin: 1, wMax: 3 }];`);
  eq('30a croisé moyen de 5,5 mois ≈ 11 kg → moyen', run(`(g => [g.cur, g.adult, g.kg])(Paniers._growGab({ birth: '${born(5.5)}', breeds: ['bc', 'lab'] }))`), ['moyen', 'moyen', 11]);
  eq('30a même chiot à 3 mois ≈ 6 kg → petit', run(`Paniers._growGab({ birth: '${born(3)}', breeds: ['bc', 'lab'] }).cur`), 'petit');
  eq('30a un an ou plus : taille adulte (rien à estimer)', run(`Paniers._growGab({ birth: '${born(13)}', breeds: ['bc', 'lab'] })`), null);
  eq('30b églefin (moyen, grand) trop gros pour un chiot qui grandit', run(`Paniers._tooBigForGrowing({ cur: 'moyen' }, { gabarit: ['moyen', 'grand'] })`), true);
  eq('30b merlan (petit, moyen) : ok', run(`Paniers._tooBigForGrowing({ cur: 'moyen' }, { gabarit: ['petit', 'moyen'] })`), false);
  paniers([sp('a', 'Eglefin', { days: 200, price: 5, meat: 'Poisson', tags: { gabarit: ['moyen', 'grand'], resistance: 'faible' } }),
           sp('b', 'Merlan', { days: 200, price: 4, meat: 'Poisson', tags: { gabarit: ['petit', 'moyen'], resistance: 'faible' } })], { client: 'Cliente Chiot' },
    [{ id: 'k1', name: 'Cliente Chiot', dogs: [{ id: 'dk', name: 'Brida', birth: born(5.5), breeds: ['bc', 'lab'] }] }]);
  run(`Store.state.settings.breeds = [{ id: 'bc', name: 'Border collie', wMin: 14, wMax: 20 }, { id: 'lab', name: 'Labrador retriever', wMin: 25, wMax: 36 }];`);
  eq('30c panier pour le chiot : le merlan oui, l\'églefin non', run(`Paniers.candidates().map(c => c.name)`), ['Merlan']); }

/* ══════════ 31. RETIRER UN PRODUIT = AUSSI SA VERSION AVEC / SANS POILS (Antho 2026-11-18) ══════════ */
paniers([sp('a', 'Patte de chevreuil', { days: 200, price: 4, meat: 'Chevreuil' }), sp('b', 'Patte de chevreuil avec poils', { days: 200, price: 4, meat: 'Chevreuil', tags: { poil: 'avec' } }),
         sp('c', 'Oreille de lapin', { days: 200, price: 3, meat: 'Lapin' }), sp('d', 'Museau de bœuf', { days: 200, price: 5, meat: 'Boeuf' })], { budget: 12 });
run(`Paniers.render = function () {}; U.toast = function () {}; Store.save = function () {}; Store.state.stockM[0].twinId = 'b'; Store.state.stockM[1].twinId = 'a'; Paniers._dropped = [];
  Paniers.basket = [{ pId: 'a', vId: 'av', lotId: 'al', name: 'Patte de chevreuil', meat: 'Chevreuil', price: 4, qty: 1 }]; Paniers.excludeItem(0); Paniers.complete();`);
eq('31 patte écartée (🚫) puis « Compléter » : ni elle ni sa version avec poils', run(`Paniers.basket.some(b => b.pId === 'a' || b.pId === 'b')`), false);
run(`Paniers.excludeProducts = []; Paniers._dropped = []; Paniers.basket = [{ pId: 'a', vId: 'av', lotId: 'al', name: 'Patte de chevreuil', meat: 'Chevreuil', price: 4, qty: 1 }]; Paniers.removeItem(0);`);
eq('31b corbeille (2026-11-19) : rien d écarté', run(`[Paniers._dropped.length, Paniers.excludeProducts.length, Paniers.basket.length]`), [0, 0, 0]);
run(`Paniers.complete();`);
eq('31b corbeille puis « Compléter » : il peut revenir', run(`Paniers.candidates().some(c => c.pId === 'a')`), true);

/* ══════════ 31c. MÊME PRODUIT, AUTRE FORMAT INDÉPENDANT (Antho 2026-11-19, Trachée « Lot de 2 pc » sans lien avec « 1 pièce ») ══════════ */
paniers([sp('t', 'Trachée de bœuf', { days: 200, price: 3.5, meat: 'Boeuf' }), sp('f', 'Fletan', { days: 200, price: 3, meat: 'Poisson' }), sp('g', 'Groin de porc', { days: 200, price: 2, meat: 'Porc' })], { budget: 20, maxPerProduct: 2, nbChiens: 2 });
run(`Paniers.render = function () {}; U.toast = function () {}; Paniers._dropped = []; Store.state.stockM[0].variants.push({ id: 't2', label: 'Lot de 2 pc', mode: 'piece', priceTTC: 6.5, lots: [{ id: 't2l', qtyGeneral: 5, qtyEvent: 0, dluo: Store.state.stockM[0].variants[0].lots[0].dluo }] });
  Paniers.basket = [{ pId: 't', vId: 't2', lotId: 't2l', name: 'Trachée de bœuf', meat: 'Boeuf', variant: 'Lot de 2 pc', price: 6.5, qty: 1, locked: true }]; Paniers.complete();`);
eq('31c lot de 2 dans le panier (2 chiens) : la pièce seule n est pas reproposée', run(`Paniers.basket.filter(b => b.pId === 't').map(b => b.vId)`), ['t2']);

eq('31d ligne verrouillée : « Compléter » ne touche pas à sa quantité', run(`Paniers.basket.find(b => b.vId === 't2').qty`), 1);
run(`Paniers.basket = [{ pId: 't', vId: 't2', lotId: 't2l', name: 'Trachée de bœuf', meat: 'Boeuf', variant: 'Lot de 2 pc', price: 6.5, qty: 1, locked: false }]; Paniers.complete();`);
eq('31e ligne NON verrouillée : « Compléter » peut en remettre (2 chiens)', run(`Paniers.basket.find(b => b.vId === 't2').qty >= 1 && !('_frozen' in Paniers.basket[0])`), true);

/* ══════════ 32. COMMANDE SITE : « Compléter » au plus juste (Antho 2026-11-18) ══════════ */
paniers([sp('a', 'Groin de porc', { days: 200, price: 2, meat: 'Porc' }), sp('b', 'Fromage a croquer', { days: 200, price: 11, meat: 'Fromages' }), sp('c', 'Museau de bœuf', { days: 200, price: 4.5, meat: 'Boeuf' })], { kind: 'site', budget: 40, maxPerProduct: 2 });
run(`Paniers.render = function () {}; U.toast = function () {}; Paniers._dropped = []; Paniers.basket = [
  { pId: 'a', vId: 'av', lotId: 'al', name: 'Groin de porc', meat: 'Porc', price: 2, qty: 1 }, { pId: 'c', vId: 'cv', lotId: 'cl', name: 'Museau de bœuf', meat: 'Boeuf', price: 4.5, qty: 1 },
  { pId: 'x', vId: 'xv', lotId: 'xl', name: 'Autre', meat: 'Agneau', price: 31.8, qty: 1, locked: true }]; Paniers.complete();`);
eq('32 il manque 1,70 € : un 2e groin (+0,30 €) plutôt que le fromage à 11 €', run(`Math.round(Paniers.basket.reduce((a, b) => a + b.price * b.qty, 0) * 100) / 100`), 40.3);

/* ══════════ 33. LOT DE 2 plutôt que 2 exemplaires ; synchro fiche stable (Antho 2026-11-18) ══════════ */
paniers([{ id: 'r', name: 'Rouleau de porc', meatType: 'Porc', tags: {}, variants: [
  { id: 'r25', mode: 'size', value: '25CM', label: '25CM', priceTTC: 4, costUnit: 1.76, lots: [{ id: 'r25l', lotNumber: 'L', dluo: '', qtyGeneral: 5, qtyEvent: 0 }] },
  { id: 'r25x2', mode: 'piece', value: 2, label: '25CM LOT 2', parentId: 'r25', packQty: 2, priceTTC: 7.5, costUnit: 3.43, lots: [{ id: 'r25x2l', lotNumber: 'L', dluo: '', qtyGeneral: 3, qtyEvent: 0 }] }] }], { maxPerProduct: 2 });
eq('33a 2 × 25CM → 1 × 25CM LOT 2', run(`(() => { const c = Paniers.candidates(); const b = [{ pId: 'r', vId: 'r25', lotId: 'r25l', name: 'Rouleau de porc', price: 4, qty: 2, family: c.find(x => x.vId === 'r25').family }]; const d = Paniers._packUp(b, c); return [b[0].vId, b[0].qty, d]; })()`), ['r25x2', 1, -0.5]);
/* Deux produits du stock reliés à la même fiche : la synchro ne doit pas changer la fiche à chaque passage. */
paniers([{ id: 'p1', name: 'Museau', meatType: 'Boeuf', catalogId: 'cat', tags: {}, variants: [{ id: 'v1', mode: 'piece', value: 1, sku: 'MUS-1', lots: [] }] },
         { id: 'p2', name: 'Museau poils', meatType: 'Boeuf', catalogId: 'cat', tags: {}, variants: [{ id: 'v2', mode: 'piece', value: 1, sku: 'MUS-2', lots: [] }] }]);
run(`Store.save = function () {}; Store.state.catalogM = [{ id: 'cat', name: 'Museau', meatType: 'Boeuf', coefficient: 2, suppliers: [], variants: [{ id: 'cv', mode: 'piece', value: 1, sku: 'X' }] }];`);
run(`Stock.syncPricesFromCatalog('cat');`);
eq('33b 2e passage : la fiche ne change plus', run(`Stock.syncPricesFromCatalog('cat')`), false);

/* ══════════ 34. QUANTITÉ BAISSÉE À LA MAIN = PLAFOND (Antho 2026-11-18) ══════════ */
paniers([sp('m', 'Merlan', { days: 200, price: 4, meat: 'Poisson' }), sp('g', 'Groin de porc', { days: 200, price: 2, meat: 'Porc' })], { kind: 'site', budget: 10, maxPerProduct: 2 });
run(`Paniers.render = function () {}; U.toast = function () {}; Paniers._dropped = []; Paniers._qtyCap = {}; Paniers.basket = [{ pId: 'm', vId: 'mv', lotId: 'ml', name: 'Merlan', meat: 'Poisson', price: 4, qty: 2 }]; Paniers.changeQty(0, -1); Paniers.complete();`);
eq('34 merlan baissé à 1 : « Compléter » ne le remet pas à 2', run(`Paniers.basket.filter(b => b.pId === 'm').reduce((a, b) => a + b.qty, 0)`), 1);

/* ══════════ 35. ÉCARTÉS GARDÉS AVEC LE BROUILLON / LE PANIER EN ATTENTE (Antho 2026-11-19) ══════════ */
paniers([sp('m', 'Merlan', { days: 200, price: 4, meat: 'Poisson' }), sp('g', 'Groin de porc', { days: 200, price: 2, meat: 'Porc' })]);
run(`Paniers._dropped = ['g']; Paniers._qtyCap = { m: 1 };`);
eq('35a panier en attente : écartés et plafonds rangés avec', run(`(d => [d.dropped, d.qtyCap.m])(Paniers._pendingData({}, 'Cliente', 1))`), [['g'], 1]);
run(`Paniers._dropped = []; Paniers._qtyCap = {}; Paniers._loadRec({ items: [], dropped: ['g'], qtyCap: { m: 1 }, name: 'Cliente' });`);
eq('35b « Reprendre » : retrouvés', run(`[Paniers._dropped, Paniers._qtyCap.m]`), [['g'], 1]);

/* ══════════ 36. OBJECTIF ÉCOULER + RAISONS DES DATES COURTES (Antho 2026-11-19) ══════════ */
paniers([sp('a', 'Court faible', { days: 20, price: 4, meat: 'Boeuf' }), sp('b', 'Loin fort', { days: 300, price: 4, meat: 'Canard' }), sp('c', 'Chat seul', { days: 10, price: 3, meat: 'Lapin', tags: { species: ['chat'] } })], { kind: 'site', priority: 'dluo' });
run(`Paniers.candidates = (orig => function (d) { const out = orig.call(this, d); out.forEach(c => { c.coeff = c.name === 'Loin fort' ? 4 : 1.1; }); return out; })(Paniers.candidates);`);
eq('36a commande site + « Écouler » : la date à 20 j passe devant le gros coefficient', build(4), ['Court faible']);
eq('36b raison donnée pour une date courte non retenue', run(`(r => r && r.reason)(Paniers._shortDates().find(r => r.p.id === 'c'))`), 'pour chat');

/* ══════════ 37. LE GÉNÉRATEUR APPREND D'ANTHO (étape 2, 2026-11-19) ══════════ */
paniers([sp('a', 'Oreille de lapin', { days: 200, price: 4, meat: 'Lapin' }), sp('b', 'Museau de bœuf', { days: 200, price: 4, meat: 'Boeuf' })]);
run(`Store.isAdmin = () => true; Store.save = function () {}; Paniers.render = function () {}; U.toast = function () {}; Store.state.panLearn = { p: {} }; Store.state.sales = [];`);
{ const pick1 = () => build(4)[0];
const first = pick1(), other = first === 'Oreille de lapin' ? 'b' : 'a', firstId = first === 'Oreille de lapin' ? 'a' : 'b';
run(`for (let i = 0; i < 3; i++) Paniers._learn('${firstId}', 'r');`);
eq('37a retiré 3 fois : il passe derrière', pick1() !== first, true);
run(`Paniers.forgetLearn('${firstId}');`);
eq('37b « Oublier » : retour à zéro', pick1(), first);
run(`for (let i = 0; i < 4; i++) Paniers._learn('${other}', 'a');`);
eq('37c ajouté à la main 4 fois : il passe devant', pick1() !== first, true);
eq('37d profil enregistré à part', run(`Object.keys(Store.state.panLearn.p['${other}']).sort()`), ['*', 'tout âge · toute taille']); }

/* ══════════ 38. SOUVENT PRIS ENSEMBLE (étape 3, 2026-11-19) ══════════ */
paniers([sp('s', 'Sprat', { days: 200, price: 3, meat: 'Poisson' }), sp('m', 'Moule séchée', { days: 200, price: 3, meat: 'Poisson' }), sp('c', 'Peau de cerf avec poils', { days: 200, price: 3, meat: 'Cerf' }),
         sp('c2', 'Peau de cerf', { days: 200, price: 3, meat: 'Cerf' }), sp('b', 'Sabot  de bœuf', { days: 200, price: 3, meat: 'Boeuf' })]);
run(`Store.isAdmin = () => true; Store.save = function () {}; Store.state.panLearn = { p: {} }; Store.state.sales = [];`);
eq('38a noms SumUp → produits du stock', run(`['SPRATS 100g', 'PEAUX DE CERF + POILS 100g', 'Sabot de boeuf  PCS', 'MINI SAUCISSE', 'Peau de cerf L', 'MOULES 50G'].map(n => Paniers._matchName(n))`), ['s', 'c', 'b', '', 'c2', 'm']);
run(`Paniers.learnFromSumup([{ ref: 'T1', desc: 'SPRATS 100g' }, { ref: 'T1', desc: 'Sabot de boeuf PCS' }, { ref: 'T2', desc: 'SPRATS 100g' }, { ref: 'T2', desc: 'Sabot de boeuf PCS' }]);`);
eq('38b paire comptée par paiement', run(`Store.state.panLearn.pairs['b|s']`), 2);
run(`Paniers.learnFromSumup([{ ref: 'T1', desc: 'SPRATS 100g' }, { ref: 'T1', desc: 'Sabot de boeuf PCS' }]);`);
eq('38c un paiement déjà appris n\'est pas recompté', run(`Store.state.panLearn.pairs['b|s']`), 2);
eq('38d avec un sabot dans le panier, le sprat passe devant', run(`Paniers._pairMult({ pId: 's' }, [{ pId: 'b' }]) > Paniers._pairMult({ pId: 'm' }, [{ pId: 'b' }])`), true);
/* ══════════ 39. COEFF VISÉ (étape 4, 2026-11-19) ══════════ */
run(`Store.state.settings.panCoeffTarget = 2; Paniers.priority = 'mix';`);
// panier à 1,5 de moyenne (écart 0,5 ≥ 0,4 → pleine force) : produit à 2,6 → 1 + 0,5 × (2,6 − 2) / 2 = 1,15 ; produit à 1,4 → 1 − 0,15 = 0,85
eq('39a sous la cible : coeff fort favorisé', run(`Paniers._coeffMult({ coeff: 2.6 }, [{ coeff: 1.5, qty: 2, price: 3 }])`), 1.15);
eq('39b sous la cible : coeff faible reculé', run(`Paniers._coeffMult({ coeff: 1.4 }, [{ coeff: 1.5, qty: 2, price: 3 }])`), 0.85);
eq('39c cible atteinte : plus d effet', run(`Paniers._coeffMult({ coeff: 3 }, [{ coeff: 2.2, qty: 1, price: 3 }])`), 1);
eq('39d objectif Écouler : sans effet', run(`Paniers.priority = 'dluo'; const r39d = Paniers._coeffMult({ coeff: 3 }, [{ coeff: 1, qty: 1, price: 3 }]); Paniers.priority = 'mix'; r39d`), 1);
eq('39e pas de cible (0) : sans effet', run(`Store.state.settings.panCoeffTarget = 0; const r39e = Paniers._coeffMult({ coeff: 3 }, [{ coeff: 1, qty: 1, price: 3 }]); Store.state.settings.panCoeffTarget = 2; r39e`), 1);
// stats : 1 vente de panier 24 € TTC (20 € HT) coût 8 + 1 vente directe 12 € TTC (10 € HT) coût 10 → paniers 20/8 = 2,5 ; tout 30/18 = 1,667
run(`Store.state.settings.vatRate = 20; Store.state.sales = [{ id: 'k1', ts: Date.now(), fromBasket: true, total: 24, items: [{ kind: 'M', qty: 1, price: 24, cost: 8 }] }, { id: 'k2', ts: Date.now(), total: 12, items: [{ kind: 'M', qty: 1, price: 12, cost: 10 }] }]; Stats.salesPeriod = 'all'; Stats.tab = 'ca';`);
eq('39f stats : coeff des paniers', run(`const m39f = Stats._salesAgg().months; m39f.reduce((a, x) => a + x.cbHT, 0) / m39f.reduce((a, x) => a + x.cbCost, 0)`), 2.5);
eq('39g stats : coeff de toute la mastication', run(`const m39g = Stats._salesAgg().months; m39g.reduce((a, x) => a + x.cmHT, 0) / m39g.reduce((a, x) => a + x.cmCost, 0)`), 30 / 18);
run(`Store.state.sales = [];`);
// 2026-11-19 : coeff du panier pondéré par les euros — trachée 1 € coeff 7 + sprat 6 € coeff 1,6 → 7 ÷ (1/7 + 6/1,6) = 7 ÷ 3,893 = 1,80 (et non 4,3)
eq('39h coeff du panier pondéré par les euros', run(`Paniers._avgCoeff([{ price: 1, qty: 1, coeff: 7 }, { price: 6, qty: 1, coeff: 1.6 }])`), 7 / (1 / 7 + 6 / 1.6));
// note « rentabilité » = 1 − coût par euro affiché, échelle fixe : coeff 1,4 → 0 ; 2 → (0,5 − 0,3) ÷ 0,7 = 0,29 ; 5 → 0,71 ; 12 → 0,88
eq('39i note de rentabilité', run(`[1.4, 2, 5, 12].map(k => Math.round(Paniers._marginScore(k) * 100) / 100)`), [0, 0.29, 0.71, 0.88]);

/* ══════════ 6. DEUX APPAREILS : numéros de version, rien n'est écrasé ══════════ */
/* Fausse base qui applique les mêmes règles que la fonction SQL app_state_put_many (voir supabase_versions_2026-11-16.sql). */
function fakeDb() {
  const rows = {}, log = { selects: [], puts: [] }; let moves = null;   // moves : table des mouvements de stock (null = pas encore créée)
  const put = (k, data) => { rows[k] = { data: JSON.parse(JSON.stringify(data)), rev: rows[k] ? rows[k].rev + 1 : 1 }; return rows[k].rev; };
  const sb = {
    from(t) {
      if (t === 'stock_mouvements') return { async upsert(l) { if (!moves) return { error: { code: 'PGRST205' } }; l.forEach(r => { if (!moves.some(x => x.id === r.id)) moves.push(r); }); return { error: null }; } };
      return {
        async upsert(row) { log.puts.push('direct:' + row.key); put(row.key, row.data); return { error: null }; },
        select(cols) {
          const q = { cols, keys: null, in(col, list) { this.keys = list; return this; },
            then(res) {
              const ks = Object.keys(rows).filter(k => !q.keys || q.keys.includes(k));
              log.selects.push(cols === 'key,rev' ? 'revs' : ks.slice().sort().join(','));
              res({ data: ks.map(k => cols === 'key,rev' ? { key: k, rev: rows[k].rev } : { key: k, data: JSON.parse(JSON.stringify(rows[k].data)), rev: rows[k].rev }), error: null });
            } };
          return q;
        }
      };
    },
    async rpc(name, args) {
      if (name !== 'app_state_put_many') return { data: null, error: { message: 'fonction inconnue' } };
      const items = args.p_items, conflicts = items.filter(it => it.rev !== null && rows[it.key] && rows[it.key].rev !== it.rev).map(it => it.key);
      log.puts.push(items.map(it => it.key + '@' + it.rev).join(','));
      if (conflicts.length) return { data: { ok: false, conflicts }, error: null };
      const revs = {}; items.forEach(it => { revs[it.key] = put(it.key, it.data); });
      return { data: { ok: true, revs, denied: [] }, error: null };
    }
  };
  return { rows, log, sb, put, moves: () => moves, createMoves() { moves = []; } };
}
async function twoDevices() {
  reset();
  const db = fakeDb(); sandbox.__db = db; sandbox.__alerts = [];
  const lot = q => [{ id: 'st', name: 'Produit test', variants: [{ id: 'sv', lots: [{ id: 'l', qtyGeneral: q, qtyEvent: 0 }] }] }];
  db.put('settings', run(`Store.state.settings`)); db.put('stockM', lot(10)); db.put('sales', []); db.put('journal', []); db.put('meta', {});
  run(`Store.state = null; Store._rev = {}; Store._dirty = new Set(); Store.sb = __db.sb; Store.remote = true; Store.session = { user: { email: 't@exemple.test', app_metadata: { role: 'admin' } } };
       Store.save = Store.__save; U.alert = (m, t) => { __alerts.push(t); }; U.toast = () => {}; window.App = { isViewer: false, isTeam: false, role: 'admin', rerender() {} };
       Visite.VER = 0; Visite._tried = true;`);   // copie « visite » neutralisée ici (testée au point 5)
  await run(`Store.loadRemote()`);
  eq('6a premier chargement : tout est lu', run(`Store.state.stockM[0].variants[0].lots[0].qtyGeneral`), 10);
  eq('6a numéros de version mémorisés', run(`Store._rev.stockM`), 1);

  /* Rien n'a changé ailleurs : le rechargement ne télécharge que les numéros. */
  db.log.selects.length = 0;
  eq('6b rechargement sans changement : rien de téléchargé', await run(`Store.loadRemote()`), false);
  eq('6b … une seule petite requête', db.log.selects, ['revs']);

  /* Un autre appareil modifie le stock : seul le stock est retéléchargé. */
  db.put('stockM', lot(7)); db.log.selects.length = 0;
  await run(`Store.loadRemote()`);
  eq('6c rechargement partiel : seulement la clé modifiée', db.log.selects, ['revs', 'stockM']);
  eq('6c … et sa nouvelle valeur est là', run(`Store.state.stockM[0].variants[0].lots[0].qtyGeneral`), 7);

  /* Enregistrement normal : la vente et le stock partent ensemble, les numéros avancent. */
  run(`Store.state.stockM[0].variants[0].lots[0].qtyGeneral = 6; Store.state.sales.push({ id: 'v1', ts: 1, items: [] }); Store.save('stockM', 'sales');`);
  await run(`Store.flush()`);
  eq('6d enregistrement normal : stock écrit', db.rows.stockM.data[0].variants[0].lots[0].qtyGeneral, 6);
  eq('6d … vente écrite', db.rows.sales.data.length, 1);
  eq('6d … numéro du stock avancé', run(`Store._rev.stockM`), 3);
  eq('6d … rien en attente', run(`Store._dirty.size`), 0);
  eq('6d … mouvement −1 gardé une fois le stock écrit', run(`Moves.box().map(r => [r.dg, r.ag])`), [[-1, 6]]);

  /* CONFLIT : pendant ce temps, l'autre appareil a enregistré une vente (v2). Ici on vend aussi (v3, stock 6 → 5) sans avoir rechargé.
     Avant : la liste des ventes d'ici écrasait v2. Maintenant : RIEN n'est écrit (ni la vente, ni le stock), l'écran reprend la version à jour. */
  db.put('sales', [{ id: 'v1', ts: 1, items: [] }, { id: 'v2', ts: 2, items: [] }]);
  run(`Store.state.stockM[0].variants[0].lots[0].qtyGeneral = 5; Store.state.sales.push({ id: 'v3', ts: 3, items: [] }); Store.save('stockM', 'sales');`);
  await run(`Store.flush()`);
  eq('6e conflit : la vente de l\'autre appareil est toujours en base', db.rows.sales.data.map(x => x.id), ['v1', 'v2']);
  eq('6e conflit : le stock n\'a PAS été écrit seul', db.rows.stockM.data[0].variants[0].lots[0].qtyGeneral, 6);
  eq('6e conflit : l\'écran reprend les ventes à jour', run(`Store.state.sales.map(x => x.id)`), ['v1', 'v2']);
  eq('6e conflit : l\'écran reprend le stock à jour', run(`Store.state.stockM[0].variants[0].lots[0].qtyGeneral`), 6);
  eq('6e conflit : message affiché', sandbox.__alerts.length, 1);
  eq('6e conflit : aucun faux mouvement noté', run(`[Moves.box().length, Moves._pend.length]`), [1, 0]);
  eq('6e conflit : rien en attente', run(`Store._dirty.size`), 0);

  /* Mouvements : table pas encore créée → gardés sur l'appareil ; dès qu'elle existe, ils partent (une seule fois). */
  eq('6e table des mouvements absente : signalé', run(`Moves.noTable`), true);
  db.createMoves(); await run(`Moves.send()`); await run(`Moves.send()`);
  eq('6e table créée : le mouvement en attente est parti', [db.moves().map(r => [r.dg, r.ag, typeof r.ts]), run(`Moves.box().length`)], [[[-1, 6, 'string']], 0]);

  /* Après le rechargement, refaire l'action fonctionne. */
  run(`Store.state.stockM[0].variants[0].lots[0].qtyGeneral = 5; Store.state.sales.push({ id: 'v3', ts: 3, items: [] }); Store.save('stockM', 'sales');`);
  await run(`Store.flush()`);
  eq('6f action refaite : les 3 ventes sont en base', db.rows.sales.data.map(x => x.id), ['v1', 'v2', 'v3']);
  eq('6f action refaite : stock à 5', db.rows.stockM.data[0].variants[0].lots[0].qtyGeneral, 5);

  /* Coupure réseau : rien n'est perdu, tout reste en attente. */
  const rpc = db.sb.rpc; db.sb.rpc = async () => ({ data: null, error: { message: 'réseau' } });
  run(`Store.state.sales.push({ id: 'v4', ts: 4, items: [] }); Store.save('sales');`);
  const errLog = console.error; console.error = () => {};
  await run(`Store.flush()`);
  console.error = errLog;
  eq('6g coupure réseau : la vente reste en attente', run(`Store._dirty.has('sales')`), true);
  db.sb.rpc = rpc; await run(`Store.flush()`);
  eq('6g réseau revenu : la vente part', db.rows.sales.data.map(x => x.id), ['v1', 'v2', 'v3', 'v4']);

  /* Filet de sécurité : si la base refuse l'appel lui-même (fonction absente…), l'enregistrement repasse par l'ancien envoi et la cause est notée. */
  db.sb.rpc = async () => ({ data: null, error: { code: 'PGRST202', message: 'fonction introuvable' } });
  run(`Store.state.sales.push({ id: 'v5', ts: 5, items: [] }); Store.save('sales');`);
  console.error = () => {}; await run(`Store.flush()`); console.error = errLog;
  eq('6i filet de sécurité : la vente est quand même enregistrée', db.rows.sales.data.map(x => x.id).includes('v5'), true);
  eq('6i filet de sécurité : la cause est notée', run(`Store.state.meta.putErr`), 'PGRST202 fonction introuvable');
  db.sb.rpc = rpc; await run(`Store.loadRemote()`); await run(`Store.flush()`);

  /* Le coffre du journal (copie calculée) part sans contrôle de version, avec le journal. */
  db.log.puts.length = 0;
  run(`Store.log('achat', 'Facture test', { type: 'restoreItem', data: { domain: 'purchases', id: 'f', before: { total: 1 } } });`);
  await run(`Store.flush()`);
  eq('6h coffre du journal envoyé sans contrôle', db.log.puts[0].split(',')[0], 'journalAdmin@null');
  eq('6h journal en base sans la copie d\'achat', db.rows.journal.data[0].undo.type, 'vault');
}

/* ══════════ 91. COMMANDE RANGÉE PAR VIANDE (Antho 2026-12-31) ══════════ */
reset();
run(`Store.state.stockM = [{ id: 'po', name: 'Ailes de Poulet', meatType: 'poulet', variants: [] }, { id: 'fl', name: 'Flétan', meatType: 'Poisson', variants: [] }, { id: 'ha', name: 'Harengs', meatType: 'Poisson', variants: [] }, { id: 'bo', name: 'Peau', meatType: 'Boeuf', variants: [] }];`);
const g91 = run(`U.byMeat([['A', 'x', 'Longe'], ['M', 'po', 'Ailes de Poulet 250g'], ['M', 'fl', 'Flétan L'], ['M', '?', 'Inconnu'], ['M', 'ha', 'Harengs 100g'], ['M', 'po', 'Ailes de Poulet 100g'], ['M', 'bo', 'Peau 100g']], r => ({ meat: Stock.meatGroup(r[0], r[1]), name: r[2] })).map(g => [g.meat, g.rows.map(r => r[2])])`);
eq('91 viandes par ordre alphabétique, le reste à la fin, petit format avant le grand', g91, [['Boeuf', ['Peau 100g']], ['Poisson', ['Flétan L', 'Harengs 100g']], ['Poulet', ['Ailes de Poulet 100g', 'Ailes de Poulet 250g']], ['Autre', ['Inconnu']], ['Accessoires', ['Longe']]]);
eq('91 ligne du site retrouvée dans le panier, panier personnalisé à part', run(`(() => { const rec = { items: [{ kind: 'M', pId: 'po', wooLine: 0 }] }, by = { bySku: new Map(), byKey: new Map() }; return [WooCmd.lineGroup(rec, { name: 'x', sku: '' }, 0, by), WooCmd.lineGroup(rec, { name: 'y', sku: '', panier: true }, 1, by), WooCmd.lineGroup(rec, { name: 'z', sku: 'RIEN' }, 2, by)]; })()`), ['Poulet', 'Paniers personnalisés', 'Non reconnus']);

/* ══════════ 38. COMMANDES DU SITE → PANIER EN ATTENTE (2026-12-09) ══════════ */
reset();
sandbox.__stock = [sp('m', 'Museau', { price: 6 })]; sandbox.__stock[0].variants[0].sku = 'MUS-1';
run(`Store.state.stockM = __stock; Store.state.catalogA = [{ id: 'acc', name: 'Longe', category: 'Longe', sku: 'LONGE-5M', bom: [], stockGeneral: 2, stockEvent: 0 }];
     Store.state.clients = [{ id: 'c1', name: 'Julie Martin', phone: '06 12 34 56 78', email: '', note: '', dogs: [] }];`);
/* 2 museaux à 6 € TTC + 1 longe à 25 € = 37 € ; code ZOOM −3,70 € = 10 % ; port 5,90 € ; 1 article sans SKU connu. Téléphone au format +33 → retrouve la fiche existante. */
sandbox.__o = { id: 501, number: '1042', status: 'processing', total: 39.2, shipping_total: 5.9, discount_total: 3.7, coupons: ['ZOOM'], payment: 'Carte (Stripe)', note: 'Merci !',
  billing: { first_name: 'Julie', last_name: 'Martin', email: 'julie@exemple.test', phone: '+33612345678', address_1: '', city: '' },
  shipping: { first_name: 'Julie', last_name: 'Martin', address_1: '3 rue des Lilas', address_2: 'Bât B', postcode: '69001', city: 'Lyon', country: 'FR' },
  shipping_lines: [{ method: 'Mondial Relay', total: 5.9 }],
  items: [{ name: 'Museau', sku: 'mus-1', qty: 2, subtotal: 12, total: 10.8 }, { name: 'Longe 5 m', sku: 'LONGE-5M', qty: 1, subtotal: 25, total: 22.5 }, { name: 'Bandana', sku: 'BAND', qty: 1, subtotal: 0, total: 0 }] };
let wb = run(`WooCmd.toBasket(__o)`);
eq('38a client retrouvé par téléphone (+33 = 06)', wb.rec.name, 'Julie Martin');
eq('38a pas de doublon de fiche', run(`Store.state.clients.length`), 1);
eq('38a adresse de livraison reprise', run(`[Store.state.clients[0].address, Store.state.clients[0].postcode, Store.state.clients[0].city]`), ['3 rue des Lilas, Bât B', '69001', 'Lyon']);
eq('38a email complété, téléphone existant gardé', run(`[Store.state.clients[0].email, Store.state.clients[0].phone]`), ['julie@exemple.test', '06 12 34 56 78']);
eq('38b articles retrouvés par SKU (casse ignorée)', wb.rec.items.map(i => [i.kind, i.pId, i.qty, i.price]), [['M', 'm', 2, 6], ['A', 'acc', 1, 25]]);
eq('38b article sans SKU reconnu signalé', wb.missing.length, 1);
eq('38c réduction du code promo en % (3,70 / 37)', wb.rec.reduction, 10);
eq('38c code promo et port repris', [wb.rec.reductionCode, wb.rec.livraison, wb.rec.mode], ['ZOOM', 5.9, 'livraison']);
eq('38c n° de commande gardé', wb.rec.woo.number, '1042');
/* Nouveau client sans fiche : créé avec son nom. */
sandbox.__o2 = { id: 502, number: '1043', status: 'processing', billing: { first_name: 'Léa', last_name: 'Petit', email: 'lea@exemple.test', phone: '' }, shipping: {}, items: [] };
eq('38d nouveau client créé', run(`WooCmd.toBasket(__o2).rec.name`), 'Léa Petit');
eq('38d fiche ajoutée', run(`Store.state.clients.length`), 2);
/* Commandes du site (2026-12-12) : total TTC, dont port, sans port ; lien vers la commande WordPress. */
sandbox.__o9 = { id: 700, number: '1050', status: 'processing', total: '62.50', shipping_total: '5.90', discount_total: '0', billing: { first_name: 'Ana', last_name: 'C' }, shipping: {}, items: [{ name: 'Mariage', sku: 'x', qty: 1, subtotal: '56.60', total: '56.60' }], shipping_lines: [{ method: 'Livraison' }] };
eq('38e montants : total, port, produits sans port', run(`WooCmd.amounts(WooCmd.toBasket(__o9).rec)`), { total: 62.5, ship: 5.9, produits: 56.6 });
eq('38e lien vers la commande WordPress', run(`WooCmd.adminUrl(602)`), 'https://www.touffu-shop.com/wp-admin/post.php?post=602&action=edit');

/* ══════════ 39. ACHATS : ajouter un taux de TVA (2026-12-09) ══════════ */
reset();
run(`Achats.render = function () {}; Achats._touch = function () {}; Achats._d = { taxMode: 'ht', vat: [{ rate: 20, amount: 4, auto: true }], lines: [] };`);
run(`Achats.addVat()`);
eq('39 deuxième taux ajouté (10 %, 20 déjà pris)', run(`Achats._d.vat.map(v => v.rate)`), [20, 10]);
eq('39 le premier montant n\'est plus recalculé tout seul', run(`Achats._d.vat[0].auto`), false);

/* ══════════ 40. AGENDA : ventes d'événement de Gestion par jour (2026-12-09) ══════════ */
reset();
run(`Store.state.sales = [
  { id: 'e1', ts: new Date(2026, 5, 6, 10).getTime(), source: 'event', eventName: 'Marché de Noël', payment: 'cash', items: [{ kind: 'M', price: 30, qty: 1, cost: 10 }] },
  { id: 'e2', ts: new Date(2026, 5, 6, 15).getTime(), source: 'event', eventName: 'Marché de Noël', payment: 'sumup', items: [{ kind: 'M', price: 20, qty: 1, cost: 0 }] },
  { id: 'x', ts: new Date(2026, 5, 6, 16).getTime(), source: 'event', eventName: 'Marché de Noël', cancelled: true, payment: 'cash', items: [{ kind: 'M', price: 99, qty: 1, cost: 1 }] }];`);
run(`Caisse.chargerGestion()`);
const gj = run(`Caisse.gestion.jours`);
eq('40 un jour, annulée ignorée', gj.length, 1);
eq('40 CA, espèces, coût, sans coût', [gj[0].date, gj[0].ca, gj[0].especes, gj[0].cout, gj[0].sans_cout, gj[0].nom], ['2026-06-06', 50, 30, 10, 1, 'Marché de Noël']);
eq('40 frais de carte (1,75 % de 20)', gj[0].frais_carte, 0.35, 0.0001);

/* ══════════ 41. STOCK DE L'APPLI → SITE PAR SKU (2026-12-09) ══════════ */
reset();
run(`Store.state.catalogA = []; Store.state.stockM = [
  { id: 'acc', name: 'Longe', meatType: 'Test', variants: [{ id: 'v', mode: 'piece', value: 1, sku: 'LONGE-5M', lots: [{ id: 'l', qtyGeneral: 3, qtyEvent: 1 }] }] },
  { id: 'acc2', name: 'Collier', meatType: 'Test', variants: [{ id: 'v', mode: 'piece', value: 1, sku: 'COL-1', lots: [{ id: 'l', qtyGeneral: 5, qtyEvent: 0 }] }] }];
  Store.state.settings.wooExclude = ['COL-1'];`);
/* Commande du site pas encore validée : 1 longe déjà retirée du stock du site → on ne la lui rend pas. Une commande annulée ne compte pas. */
sandbox.__o3 = { id: 601, number: '2001', status: 'processing', billing: { first_name: 'Ana', last_name: 'B' }, shipping: {}, items: [{ name: 'Longe', sku: 'longe-5m', qty: 1, subtotal: 25, total: 25 }] };
run(`Store.state.baskets = [WooCmd.toBasket(__o3).rec, Object.assign(WooCmd.toBasket(__o3).rec, { woo: { id: 602, cancelled: true } })]`);
eq('41a stock envoyé = général + événement − commande du site en attente', run(`Woo.stockItems(['longe-5m'])`), [{ sku: 'LONGE-5M', stock: 3 }]);
eq('41a produit exclu du site jamais envoyé', run(`Woo.stockItems(null).map(i => i.sku)`), ['LONGE-5M']);
/* Envoi : les SKU reçus par le site quittent la liste « à mettre à jour », les introuvables y restent. */
run(`App.isViewer = false; Store.session = { user: {} }; Store.state.inventory.wooStockPending = ['LONGE-5M', 'COL-1'];
     Store.sb = { functions: { invoke: async (n, o) => { __sent = o.body; return { data: { ok: true, updated: ['LONGE-5M'], unchanged: [], notFound: [], errors: [] } }; } } };
     Woo.render = function () {};`);
/* Retour d'événement avec un article « à traiter » (lot à confirmer) : déjà vendu, pas encore sorti du stock de l'appli → retiré aussi de ce qu'on envoie au site. */
run(`Store.state.sales = [{ id: 'r1', source: 'event', items: [{ kind: 'M', pId: 'acc', vId: 'v', sku: 'LONGE-5M', qty: 2, deducted: false, todo: 'open', reason: 'multiLot' }] }]`);
eq('41f article à traiter retiré du stock envoyé', run(`Woo.stockItems(['LONGE-5M'])`), [{ sku: 'LONGE-5M', stock: 1 }]);
run(`Store.state.sales = []`);
eq('41c après une vente : question par défaut', run(`Woo.stockMode()`), 'ask');
eq('41d détail de commande gardé (article sans SKU, adresse)', run(`(() => { const w = WooCmd.toBasket(Object.assign({}, __o3, { items: [{ name: 'Bâton', sku: '', qty: 1, total: 57 }], shipping: { first_name: 'Ana', address_1: '1 rue', postcode: '75001', city: 'Paris' } })).rec.woo; return [w.lines.length, w.lines[0].name, w.addr.city]; })()`), [1, 'Bâton', 'Paris']);
/* Code promo d'un partenaire utilisé sur le site → repris sur la vente, partenaire et % de reversement reconnus. */
run(`Store.state.settings.partners = [{ id: 'pz', name: 'Zoomies', codes: [{ id: 'c1', code: 'ZOOMIES10', discPct: 10, affPct: 15 }], paid: {} }]`);
eq('41e code partenaire choisi parmi plusieurs codes', run(`WooCmd.toBasket(Object.assign({}, __o3, { coupons: ['noel', 'zoomies10'], discount_total: 2.5 })).rec.reductionCode`), 'zoomies10');
eq('41e partenaire reconnu par le code', run(`Partners.link({ discountCode: 'zoomies10', discountPct: 10 }).name`), 'Zoomies');
/* 41g STOCK PARTAGÉ (2026-12-15, sabot de bœuf) : unité 12 pièces (10 box + 2 événement), lot de 2 et lot de 5 sans stock propre.
   Vendre / commander un lot de 2 change aussi l'unité et le lot de 5 sur le site. */
run(`Store.state.catalogA = []; Store.state.baskets = []; Store.state.sales = []; Store.state.catalogM = [];
  Store.state.stockM = [{ id: 'sab', name: 'Sabot de bœuf', meatType: 'Bœuf', variants: [
    { id: 'u', mode: 'piece', value: 1, sku: 'SABOT', lots: [{ id: 'l1', qtyGeneral: 10, qtyEvent: 2 }] },
    { id: 'l2', mode: 'piece', value: 2, parentId: 'u', packQty: 2, virtual: true, sku: 'SABOT-LOT2', lots: [] },
    { id: 'l5', mode: 'piece', value: 5, parentId: 'u', packQty: 5, virtual: true, sku: 'SABOT-LOT5', lots: [] }] }];`);
eq('41g un SKU du stock partagé entraîne toute la famille', run(`Woo.familySkus(['sabot-lot2'])`), ['SABOT-LOT2', 'SABOT', 'SABOT-LOT5']);
eq('41g stock envoyé pour toute la famille', run(`Woo.stockItems(['SABOT-LOT2'])`), [{ sku: 'SABOT', stock: 12 }, { sku: 'SABOT-LOT2', stock: 6 }, { sku: 'SABOT-LOT5', stock: 2 }]);
/* Commande du site en attente : 1 lot de 2 → 2 pièces retirées à toute la famille (10 pièces restantes) */
sandbox.__o7 = { id: 650, number: '2050', status: 'processing', billing: { first_name: 'Léo', last_name: 'C' }, shipping: {}, items: [{ name: 'Sabot lot de 2', sku: 'SABOT-LOT2', qty: 1, subtotal: 9, total: 9 }] };
run(`Store.state.baskets = [WooCmd.toBasket(__o7).rec]`);
eq('41g commande du site en attente comptée en pièces sur la famille', run(`Woo.stockItems(['SABOT'])`), [{ sku: 'SABOT', stock: 10 }, { sku: 'SABOT-LOT2', stock: 5 }, { sku: 'SABOT-LOT5', stock: 2 }]);
run(`Store.state.settings.wooStockMode = 'off'; Store.state.inventory.wooStockPending = [];`);
eq('41g commande reçue au stock partagé : famille mise en attente d\'envoi', run(`(Woo.trackSiteOrder(Store.state.baskets[0].items), Store.state.inventory.wooStockPending)`), ['SABOT', 'SABOT-LOT2', 'SABOT-LOT5']);
run(`Store.state.inventory.wooStockPending = []; Woo.trackSale([{ kind: 'M', sku: 'SABOT', qty: 3 }])`);
eq('41g vente directe de 3 unités : lots à mettre à jour aussi', run(`Store.state.inventory.wooStockPending`), ['SABOT', 'SABOT-LOT2', 'SABOT-LOT5']);
run(`Store.state.inventory.wooStockPending = []; delete Store.state.settings.wooStockMode; Store.state.baskets = [];
  Store.state.stockM.push({ id: 'seul', name: 'Oreille', variants: [{ id: 'o', mode: 'piece', value: 1, sku: 'ORE', lots: [{ id: 'o1', qtyGeneral: 4, qtyEvent: 0 }] }] });`);
eq('41g commande d\'un produit sans stock partagé : rien de plus à envoyer', run(`Woo.trackSiteOrder([{ sku: 'ORE', qty: 1 }])`), []);
run(`Store.state.catalogA = []; Store.state.stockM = [
  { id: 'acc', name: 'Longe', meatType: 'Test', variants: [{ id: 'v', mode: 'piece', value: 1, sku: 'LONGE-5M', lots: [{ id: 'l', qtyGeneral: 3, qtyEvent: 1 }] }] },
  { id: 'acc2', name: 'Collier', meatType: 'Test', variants: [{ id: 'v', mode: 'piece', value: 1, sku: 'COL-1', lots: [{ id: 'l', qtyGeneral: 5, qtyEvent: 0 }] }] }];
  Store.state.baskets = [WooCmd.toBasket(__o3).rec]; Store.state.inventory.wooStockPending = ['LONGE-5M', 'COL-1'];`);
sandbox.__sent = null;
async function t41() {
await run(`Woo.pushPending()`);
eq('41b action stock envoyée avec les SKU en attente non exclus', run(`__sent`), { action: 'stock', items: [{ sku: 'LONGE-5M', stock: 3 }] });
eq('41b SKU mis à jour retiré de la liste', run(`Store.state.inventory.wooStockPending`), ['COL-1']);
  /* 41h bouton « Mettre le site à jour » du Stock : toutes les variantes du produit partent, lots au stock partagé compris */
  run(`Store.state.baskets = []; Store.state.stockM = [{ id: 'sab', name: 'Sabot de bœuf', meatType: 'Bœuf', variants: [
    { id: 'u', mode: 'piece', value: 1, sku: 'SABOT', lots: [{ id: 'l1', qtyGeneral: 7, qtyEvent: 0 }] },
    { id: 'l2', mode: 'piece', value: 2, parentId: 'u', packQty: 2, virtual: true, sku: 'SABOT-LOT2', lots: [] },
    { id: 'l5', mode: 'piece', value: 5, parentId: 'u', packQty: 5, virtual: true, sku: 'SABOT-LOT5', lots: [] }] }];
    __askU = U.ask; U.ask = async () => true;`);
  await run(`Woo.forceProduct('sab')`);
  eq('41h produit forcé : unité, lot de 2 et lot de 5 envoyés', run(`__sent`), { action: 'stock', items: [{ sku: 'SABOT', stock: 7 }, { sku: 'SABOT-LOT2', stock: 3 }, { sku: 'SABOT-LOT5', stock: 1 }] });
  run(`U.ask = __askU; Store.state.stockM = [];`);
  /* 42. Commandes TERMINÉES sur le site : jamais importées (rattrapage de 30 jours), et le panier d'une commande passée « Terminée » est retiré. */
  run(`Store.state.baskets = [WooCmd.toBasket(Object.assign({}, __o3, { id: 700, number: '700' })).rec];
       __rows = [{ id: 701, status: 'completed', traite: false, data: Object.assign({}, __o3, { id: 701, number: '701', status: 'completed' }) }, { id: 700, status: 'completed', traite: true, data: {} }];
       const q = () => { const f = {}, ins = {}; const o = { select() { return o; }, eq(k, v) { f[k] = v; return o; }, in(k, v) { ins[k] = v; return o; },
         order() { return Promise.resolve({ data: __rows.filter(r => Object.keys(f).every(k => r[k] === f[k])), error: null }); },
         then(res) { return res({ data: __rows.filter(r => Object.keys(ins).every(k => ins[k].includes(r[k]))).map(r => ({ id: r.id })), error: null }); },
         update(vals) { const g = {}; const u = { eq(k, v) { g[k] = v; return u; }, select() { const m = __rows.filter(r => Object.keys(g).every(k => r[k] === g[k])); m.forEach(r => Object.assign(r, vals)); return Promise.resolve({ data: m.map(r => ({ id: r.id })), error: null }); } }; return u; } }; return o; };
       Store.sb = { from: q }; Store.session = { user: {} }; App.isViewer = false; App.isTeam = false;`);
  await run(`WooCmd.sync()`);
  eq('42 commande terminée : pas importée, panier existant retiré', run(`Store.state.baskets.length`), 0);
  eq('42 commande terminée marquée traitée (plus relue)', run(`__rows[0].traite`), true);
run(`Store.sb = null; Store.session = null;`);
}

/* ══════════ 43. COMMANDES DU SITE : PANIERS PERSONNALISÉS, PRODUITS ASSOCIÉS À LA MAIN, QUESTIONNAIRE (2026-12-09) ══════════ */
function t43() {
  reset();
  sandbox.__stock = [sp('m', 'Museau', { price: 6 }), sp('o', 'Oreille', { price: 4 })]; sandbox.__stock[0].variants[0].sku = 'MUS-1';
  run(`Store.state.stockM = __stock; Store.state.catalogA = []; Store.state.clients = []; Store.state.baskets = [];
       Store.state.settings.wooPaniers = [{ id: 'pm', sku: 'PANIER-M', name: 'Panier M', budget: 40 }];`);
  /* Panier M (SKU déclaré) payé 40 € + 1 museau + 1 « Bâton de Noël » sans SKU ; QCM sur la commande et sur la ligne du panier. */
  sandbox.__o4 = { id: 801, number: '3001', status: 'processing', billing: { first_name: 'Zoé', last_name: 'Roux' }, shipping: {},
    meta: [{ k: 'Allergies', v: 'poulet' }],
    items: [{ name: 'Panier M', sku: 'panier-m', qty: 1, subtotal: 40, total: 40, meta: [{ k: 'Taille du chien', v: 'Moyen' }] },
            { name: 'Museau', sku: 'MUS-1', qty: 1, subtotal: 6, total: 6 }, { name: 'Bâton de Noël', sku: '', qty: 2, subtotal: 10, total: 10 }] };
  let r = run(`(() => { const w = WooCmd.toBasket(__o4); Store.state.baskets.push(w.rec); return w; })()`);
  eq('43a panier du site reconnu par son SKU (pas « sans SKU »)', r.missing.map(l => l.name), ['Bâton de Noël']);
  eq('43a panier à composer : budget du réglage, prix payé', run(`WooCmd.pendingPaniers(Store.state.baskets[0]).map(p => [p.label, p.budget, p.paid])`), [['Panier M', 40, 40]]);
  eq('43a seuls les articles du stock sont dans la commande', r.rec.items.map(i => i.pId), ['m']);
  eq('43a note : produit à associer + panier à composer', /sans SKU reconnu.*Bâton de Noël.*Panier\(s\) à composer : Panier M/.test(r.rec.note), true);
  eq('43e réponses du questionnaire gardées', [r.rec.woo.meta, r.rec.woo.lines[0].meta], [[{ k: 'Allergies', v: 'poulet' }], [{ k: 'Taille du chien', v: 'Moyen' }]]);
  /* Association manuelle : « Bâton de Noël » → Oreille. La commande ouverte est complétée, l'avertissement disparaît, et la suivante est rangée toute seule. */
  run(`WooCmd.link(Store.state.baskets[0].woo.lines[2], 'M|o|ov')`);
  const b0 = run(`Store.state.baskets[0]`);
  eq('43b commande ouverte complétée (2 × prix payé 5 €)', b0.items.map(i => [i.pId, i.qty, i.price]), [['m', 1, 6], ['o', 2, 5]]);
  eq('43b plus d\'avertissement « sans SKU »', [/sans SKU/.test(b0.note), /Panier\(s\) à composer/.test(b0.note)], [false, true]);
  eq('43b association mémorisée par nom', run(`WooCmd.links()['nom:baton de noel']`), 'M|o|ov');
  const r2 = run(`WooCmd.toBasket(Object.assign({}, __o4, { id: 802, number: '3002', items: [{ name: 'Bâton  de noël', sku: '', qty: 1, subtotal: 5, total: 5 }] }))`);
  eq('43c commande suivante rangée toute seule', [r2.missing.length, r2.rec.items.map(i => i.pId)], [0, ['o']]);
  /* Panier composé (2 museaux 6 € + 7 oreilles 4 € = 40 € ; puis 41 € → ramené à 40 € payés) rattaché à la commande. */
  const pid = run(`Store.state.baskets[0].woo.paniers[0].id`);
  sandbox.__bk = [{ kind: 'M', pId: 'm', vId: 'v1', name: 'Museau', price: 6, qty: 2 }, { kind: 'M', pId: 'o', vId: 'v1', name: 'Oreille', price: 4, qty: 7 }, { kind: 'M', pId: 'o', vId: 'v2', name: 'Oreille', price: 1, qty: 1 }];
  const ci = run(`WooCmd.composedItems(__bk, 40, '${pid}')`);
  eq('43d prix ramenés au montant payé (41 € → 40 €)', Math.round(ci.reduce((a, i) => a + i.price * i.qty, 0) * 100) / 100, 40);
  eq('43d prix du stock gardés pour recomposer', ci.map(i => i.price0), [6, 4, 1]);
  run(`App.current = 'woo'; Paniers.render = function () {}; Paniers._wooLink = { recId: Store.state.baskets[0].id, pid: '${pid}', prev: { kind: 'vente', budget: 30 }, budget: 40 }; Paniers.basket = __bk.slice(0, 2);`);
  run(`WooCmd.attachComposed()`);
  const b1 = run(`Store.state.baskets[0]`);
  eq('43d panier rattaché : articles ajoutés à la commande', b1.items.filter(i => i.wooPanier === pid).map(i => [i.pId, i.qty, i.price]), [['m', 2, 6], ['o', 7, 4]]);
  eq('43d plus de panier à composer, note à jour', [run(`WooCmd.pendingPaniers(Store.state.baskets[0]).length`), /Panier\(s\) à composer/.test(b1.note)], [0, false]);
  eq('43d générateur remis comme avant', run(`[Paniers._wooLink, Paniers.kind, Paniers.budget, Paniers.basket.length]`), [null, 'vente', 30, 0]);
  /* Ancienne commande (importée avant cette version, sans v: 2) : une ligne au SKU connu y est déjà, on ne la rajoute pas. */
  run(`Store.state.baskets = [{ id: 'old', items: [{ kind: 'M', pId: 'm', vId: 'v1', qty: 1, price: 6 }], note: '⚠️ Article(s) sans SKU reconnu dans le stock, à ajouter à la main : 1× Bâton de Noël (sans SKU). Livraison : Colissimo.',
       woo: { id: 900, number: '900', lines: [{ name: 'Museau', sku: 'MUS-1', qty: 1, total: 6 }, { name: 'Bâton de Noël', sku: '', qty: 1, total: 5 }] } }]; WooCmd.applyAll();`);
  eq('43f ancienne commande : SKU connu pas doublé, association appliquée', run(`Store.state.baskets[0].items.map(i => i.pId)`), ['m', 'o']);
  eq('43f ancienne note nettoyée, livraison gardée', run(`Store.state.baskets[0].note`), 'Livraison : Colissimo.');
  /* 43g SKU automatique des paniers du site : depuis le nom, unique (stock et autres paniers), suit le nom tant qu'il n'est pas tapé à la main. */
  run(`Store.state.settings.wooPaniers = [{ id: 'p1', name: 'Panier S', sku: 'PANIER-S', skuAuto: true, budget: 20 }]; App.rerender = function () {}; Store.state.stockM[0].variants[0].sku = 'PANIER-MOYEN';`);
  run(`WooCmd._pfAdd()`);
  eq('43g nouveau panier : SKU créé depuis le nom', run(`Store.state.settings.wooPaniers[1].sku`), 'PANIER-2');
  run(`WooCmd._pfSet(1, 'name', 'Panier Moyen')`);
  eq('43g renommé : SKU suit le nom, -2 si déjà pris dans le stock', run(`Store.state.settings.wooPaniers[1].sku`), 'PANIER-MOYEN-2');
  run(`WooCmd._pfSet(1, 'sku', 'BOX-M'); WooCmd._pfSet(1, 'name', 'Panier M');`);
  eq('43g SKU tapé à la main : gardé quand on renomme', run(`Store.state.settings.wooPaniers[1].sku`), 'BOX-M');
  run(`WooCmd._pfSet(1, 'sku', '')`);
  eq('43g SKU vidé : retour au SKU automatique', run(`Store.state.settings.wooPaniers[1].sku`), 'PANIER-M');
  run(`Store.state.settings.wooPaniers.push({ id: 'p3', name: 'Panier L', sku: '', budget: 60 }); WooCmd.paniersFold();`);
  eq('43g panier enregistré sans SKU : complété à l\'affichage', run(`Store.state.settings.wooPaniers[2].sku`), 'PANIER-L');
}

/* ══════════ 44. INVENTAIRE PARTIEL EN PLUSIEURS FOIS + ENVOI AU SITE DES SEULS PRODUITS COMPTÉS (2026-12-10) ══════════ */
async function t44() {
  reset();
  sandbox.__stock = [sp('a', 'Oreille', { meat: 'Porc' }), sp('b', 'Trachée', { meat: 'Boeuf' })];
  sandbox.__stock[0].variants[0].sku = 'ORE-1'; sandbox.__stock[1].variants[0].sku = 'TRA-1';
  /* Déclinaison « lot de 3 » sans stock propre de l'oreille : son stock sur le site dépend aussi du comptage → son SKU part avec. */
  sandbox.__stock[0].variants.push({ id: 'av3', mode: 'piece', value: 3, virtual: true, parentId: 'av', packQty: 3, sku: 'ORE-3', priceTTC: 12, lots: [] });
  run(`Store.state.stockM = __stock; Store.state.catalogA = []; Store.state.baskets = []; Store.state.sales = []; Store.log = function () {}; App.mount = function () {}; App.current = 'stock';`);
  /* 44a Calcul de la quantité finale : ce qui a bougé ENTRE le comptage et la validation (vente sur le marché, commande) est gardé. */
  eq('44a compté 7, rien n\'a bougé → 7', run(`Inventaire.finalQty(7, 10, 10)`), 7);
  eq('44a compté 7 quand l\'appli disait 10, vendu 2 depuis → 5', run(`Inventaire.finalQty(7, 10, 8)`), 5);
  eq('44a jamais en dessous de 0', run(`Inventaire.finalQty(1, 10, 6)`), 0);
  eq('44a SKU à envoyer : la variante + ses lots sans stock propre', run(`Inventaire.skusOf(Store.state.stockM[0], Store.state.stockM[0].variants[0])`), ['ORE-1', 'ORE-3']);
  /* 44b Inventaire du box par type de viande : on ne compte que le porc. */
  run(`Inventaire.start('general'); Inventaire._draft.filters.meats = new Set(['Porc']);`);
  eq('44b filtre Porc : seules les lignes de porc', run(`Inventaire._items().map(r => r.key)`), ['av:al']);
  eq('44b progression avant comptage', run(`Inventaire.progress(Inventaire._items())`), { done: 0, total: 1 });
  run(`Inventaire.setQty('av:al', '7'); Store.state.stockM[0].variants[0].lots[0].qtyGeneral = 8;`);   // une vente de 2 pendant le comptage
  const r = run(`Inventaire.commit()`);
  const lot = run(`Store.state.stockM[0].variants[0].lots[0]`);
  eq('44c vente pendant le comptage gardée : 7 comptés − 2 vendus = 5', lot.qtyGeneral, 5);
  eq('44c lot marqué compté dans le box (pas dans le stock événement)', [lot.lastInvG > 0, lot.lastInvE === undefined], [true, true]);
  eq('44c le bœuf pas compté n\'est pas touché', run(`[Store.state.stockM[1].variants[0].lots[0].qtyGeneral, Store.state.stockM[1].variants[0].lots[0].lastInvG]`), [10, undefined]);
  eq('44c SKU de CE comptage seulement', r.skus, ['ORE-1', 'ORE-3']);
  eq('44c SKU gardés pour l\'envoi au site', run(`Store.state.inventory.inventoryWoo`), ['ORE-1', 'ORE-3']);
  eq('44c inventaire toujours ouvert, saisie vidée', run(`[!!Inventaire._draft, Inventaire._draft.touched.size]`), [true, 0]);
  eq('44c progression : porc compté dans cette tournée', run(`Inventaire.progress(Inventaire._items())`), { done: 1, total: 1 });
  eq('44c historique : box, Porc, 1 ligne', run(`(h => [h.type, h.meatTypes, h.checked, h.count])(Store.state.inventory.inventoryHistory[0])`), ['qtyGeneral', ['Porc'], 1, 1]);
  /* 44d Deuxième passage, plus tard : le bœuf, quantité juste (bouton =) → aucun écart mais compté, et son SKU s'ajoute. */
  run(`Inventaire._draft.filters.meats = new Set(['Boeuf']); Inventaire.confirmQty('bv:bl');`);
  const r2 = run(`Inventaire.commit()`);
  eq('44d quantité juste : pas d\'ajustement, ligne comptée', [r2.changes, run(`Store.state.stockM[1].variants[0].lots[0].lastInvG > 0`)], [0, true]);
  eq('44d liste d\'envoi cumulée', run(`Store.state.inventory.inventoryWoo`), ['ORE-1', 'ORE-3', 'TRA-1']);
  /* 44d2 (Antho 2026-12-20) Avant « Envoyer au site » : le listing des produits qui partent, avec la raison de l'écart entre lignes validées et SKU envoyés. */
  const rep = run(`Inventaire.siteReport(['ORE-1', 'ORE-3', 'TRA-1'])`);
  eq('44d2 listing : produit, variante, SKU, lot sans stock propre', rep.rows.map(x => [x.name, x.sku, x.pack]), [['Oreille', 'ORE-1', false], ['Oreille', 'ORE-3', true], ['Trachée', 'TRA-1', false]]);
  eq('44d2 stock envoyé : le lot de 3 = stock de l\'oreille ÷ 3', rep.rows.map(x => x.stock), [5, 1, 10]);
  eq('44d2 compte : 2 variantes comptées + 1 lot qui suit', [rep.main, rep.packs, rep.skipped.length], [2, 1, 0]);
  run(`Store.state.settings.wooExclude = ['TRA-1']`);
  eq('44d2 SKU sorti du site depuis : signalé, pas envoyé', run(`(r => [r.rows.length, r.skipped])(Inventaire.siteReport(['ORE-1', 'ORE-3', 'TRA-1']))`), [2, ['TRA-1']]);
  run(`delete Store.state.settings.wooExclude`);
  /* 44e Saisie effacée : la ligne redevient « à compter ». */
  run(`Inventaire.setQty('bv:bl', '4'); Inventaire.setQty('bv:bl', '');`);
  eq('44e champ vidé = pas compté', run(`Inventaire._draft.touched.size`), 0);
  /* 44f Envoi au site : seulement les SKU demandés ; ceux reçus quittent la liste, un SKU inconnu du site aussi (il ne passerait jamais). */
  run(`App.isViewer = false; Store.session = { user: {} }; Woo.render = function () {};
       Store.sb = { functions: { invoke: async (n, o) => { __sent = o.body; return { data: { ok: true, updated: ['ORE-1'], unchanged: [], notFound: ['ORE-3'], errors: [] } }; } } };`);
  await run(`Inventaire.pushSite(['ORE-1', 'ORE-3'])`);
  eq('44f action stock avec les SKU comptés', run(`__sent.items.map(i => i.sku)`), ['ORE-1', 'ORE-3']);
  eq('44f stock envoyé = après inventaire', run(`__sent.items[0].stock`), 5);
  eq('44f la trachée attend toujours son envoi', run(`Store.state.inventory.inventoryWoo`), ['TRA-1']);
  /* 44f2 (Antho 2026-12-20) Historique des mises à jour du site : chaque envoi est noté (source, résultat) ; l'inventaire n'est « envoyé » qu'une fois tous ses SKU partis. */
  eq('44f2 envoi noté dans l\'historique du site', run(`(e => [e.src, e.sent, e.updated, e.notFound, e.err, e.up, e.nf])(Woo.pushLog()[0])`), ['inventaire', 2, 1, 1, '', ['ORE-1'], ['ORE-3']]);
  eq('44f2 dernière mise à jour réussie = cet envoi', run(`Woo.lastSitePush().src`), 'inventaire');
  eq('44f2 1er inventaire (porc) envoyé, 2e (trachée) pas encore', run(`Store.state.inventory.inventoryHistory.map(h => [!!h.siteAt, !!h.siteWait])`), [[false, true], [true, false]]);
  run(`Store.sb = { functions: { invoke: async () => ({ data: { ok: true, updated: [], unchanged: ['TRA-1'], notFound: [], errors: [] } }) } };`);
  run(`__askI = U.ask; U.ask = async () => true;`);
  await run(`Woo.forceProduct('b')`);
  run(`U.ask = __askI;`);
  eq('44f2 un autre envoi (bouton globe) vide aussi la liste de l\'inventaire', [run(`Store.state.inventory.inventoryWoo`), run(`Store.state.inventory.inventoryHistory[0].siteAt > 0`)], [[], true]);
  eq('44f2 source du bouton globe notée', run(`Woo.pushLog()[0].src`), 'produit');
  run(`Store.sb = { functions: { invoke: async () => ({ data: null, error: { message: 'relais injoignable' } }) } };`);
  await run(`Woo.pushStock(['TRA-1'], { src: 'force' })`);
  eq('44f2 échec noté, la dernière mise à jour réussie ne change pas', [run(`Woo.pushLog()[0].err`), run(`Woo.lastSitePush().src`)], ['relais injoignable', 'produit']);
  eq('44f2 temps relatif', [run(`Inventaire.ago(1000, 1000 + 5 * 60000)`), run(`Inventaire.ago(Date.now() - 1000)`)], ['il y a 5 min', 'à l\'instant']);
  /* 44g Stock événement : nouvelle tournée indépendante, aucune ligne comptée. */
  run(`Store.state.stockM[1].variants[0].lots[0].qtyEvent = 3; Inventaire.switchPool('event');`);
  eq('44g stock événement : tournée à part', run(`Inventaire.progress(Inventaire._items())`), { done: 0, total: 1 });
  /* 44h Nouvelle tournée dans le box : tout redevient « à compter ». */
  run(`Inventaire.switchPool('general'); Inventaire._draft.filters.meats = new Set(); Inventaire._newRound(Date.now() + 1000);`);
  eq('44h nouvelle tournée : rien de compté', run(`Inventaire.progress(Inventaire._items())`), { done: 0, total: 2 });
  /* 44i (Antho 2026-12-20) Stock événement : « il n'y a pas que ce lot-là » → ＋ Autre lot pendant l'inventaire.
     Lot déjà connu (ici dans le box, à 0 dans le stock événement) ou nouveau n° de lot, avec la quantité comptée. */
  run(`Inventaire.switchPool('event'); Inventaire._draft.filters.meats = new Set();`);
  eq('44i au départ : seul le lot de la trachée est dans le stock événement', run(`Inventaire._items().map(r => r.key)`), ['bv:bl']);
  eq('44i lots proposés pour l\'oreille : le lot du box', run(`Inventaire.otherLots('a', 'av').map(l => l.id)`), ['al']);
  eq('44i lot déjà affiché : pas proposé', run(`Inventaire.otherLots('b', 'bv').map(l => l.id)`), []);
  eq('44i lot connu ajouté avec sa quantité', run(`Inventaire.addLotEntry('a', 'av', 'al', null, '2')`), 'av:al');
  eq('44i il apparaît dans la liste, saisi', run(`Inventaire._items().filter(r => r.set).map(r => r.key)`), ['av:al']);
  const nk = run(`Inventaire.addLotEntry('b', 'bv', null, { lotNumber: 'L2', dluo: '2027-03-01' }, '4')`);
  eq('44i nouveau n° de lot : rien n\'est créé dans le stock avant « Valider »', run(`Store.state.stockM[1].variants[0].lots.length`), 1);
  eq('44i nouveau lot visible et saisi', run(`Inventaire._items().filter(r => r.key === '${nk}').map(r => [r.l.lotNumber, r.cur, r.set])`), [['L2', 0, true]]);
  eq('44i n° de lot déjà sur la variante (même DLUO) : on reprend ce lot', run(`Inventaire.addLotEntry('b', 'bv', null, { lotNumber: ' l ', dluo: '' }, '3')`), 'bv:bl');
  run(`Inventaire._saveDraft(); Inventaire._drafts = {}; Inventaire._draft = null; Inventaire._restoreDraft();`);
  eq('44i nouveau lot gardé sur l\'appareil (rechargement)', run(`Inventaire._draft.newLots['${nk}'].lot.lotNumber`), 'L2');
  const r3 = run(`Inventaire.commit()`);
  const tl = run(`Store.state.stockM[1].variants[0].lots`);
  eq('44i validé : le nouveau lot est créé avec sa quantité dans le stock événement', tl.map(l => [l.lotNumber, l.dluo, l.qtyGeneral, l.qtyEvent]), [['L', '', 10, 3], ['L2', '2027-03-01', 0, 4]]);
  eq('44i nouveau lot : prix d\'achat de la variante repris', tl[1].costUnit, 2);
  eq('44i nouveau lot marqué compté (stock événement)', tl[1].lastInvE > 0, true);
  eq('44i lot du box : quantité événement comptée, box intact', run(`(l => [l.qtyGeneral, l.qtyEvent])(Store.state.stockM[0].variants[0].lots[0])`), [5, 2]);
  eq('44i 3 lignes comptées, 2 écarts', [r3.checked, r3.changes], [3, 2]);
  eq('44i plus de lot en attente dans la saisie', run(`Object.keys(Inventaire._draft.newLots)`), []);
  const nk2 = run(`Inventaire.addLotEntry('a', 'av', null, { lotNumber: 'X9', dluo: '' }, '1')`);
  run(`Inventaire.setQty('${nk2}', '')`);
  eq('44i quantité effacée : le nouveau lot est abandonné', [run(`Object.keys(Inventaire._draft.newLots).length`), run(`Inventaire._draft.touched.size`)], [0, 0]);
  /* 44k (Antho 2026-12-28) Nouveau lot saisi dans l'inventaire → la question des sachets, comme « ＋ Ajouter un lot » du Stock.
     100 sachets en stock ; nouveau lot N1 : 12 comptés dans le box, 13 sachets utilisés (1 raté) → 87 sachets, lot toujours à 12.
     Puis 5 du même lot comptés à la maison → question pour ces 5 seulement → 82 sachets, 18 conditionnés au total. */
  run(`__st = Store.state; __keep = JSON.stringify([__st.stockM, __st.consumables, __st.purchases, __st.inventory]); __uv = U.val; __un = U.numVal; __sn = Store.snapshot; __f = {};
    U.val = k => __f[k] || ''; U.numVal = k => U.num(__f[k]); Store.log = () => ({ id: 'e' });
    __st.consumables = [{ id: 'cs', name: 'Sachet kraft', category: 'Sachets', dimensions: '10×15', qty: 100, costUnit: 0.1, unit: 'pcs' }];
    __st.purchases = [{ id: 'pu', date: '2026-12-20', lines: [{ id: 'li', cat: 'mastication', ref: 'a', qty: 3, unit: 'kg', lot: 'N1', dluo: '2028-01-01', recv: { dist: [], closed: false } }] }];
    Inventaire.switchPool('general'); __k = Inventaire.addLotEntry('a', 'av', null, { lotNumber: 'N1', dluo: '2028-01-01', src: { pid: 'pu', lid: 'li' } }, '12'); Inventaire.setQty('bv:bl', '99');
    __r = Inventaire.commit(); __lot = __st.stockM[0].variants[0].lots.find(l => l.lotNumber === 'N1');`);
  eq('44k question pour le nouveau lot seulement (pas pour un écart de comptage)', run(`__r.packs.map(x => [x.pId, x.vId, x.lId === __lot.id, x.units])`), [['a', 'av', true, 12]]);
  eq('44k réception d\'achat : les 12 sont comptés dans son tri', run(`__st.purchases[0].lines[0].recv.dist.map(x => [x.lotId === __lot.id, x.qty])`), [[true, 12]]);
  run(`__f = { pk_conso: 'c:cs', pk_qty: '13' }; Stock._packCtx = { pId: 'a', vId: 'av', lId: __lot.id, units: 12, inv: true }; Sachets.apply([{ ...Stock._packCtx, key: __f.pk_conso, o: Stock._packSel(), qty: U.num(__f.pk_qty) }]);`);
  eq('44k 13 sachets déduits, quantité comptée inchangée', run(`[__st.consumables[0].qty, __lot.qtyGeneral, __lot.pack.qty]`), [87, 12, 13]);
  eq('44k historique lu par Statistiques → Emballages', run(`__st.stockM[0].variants[0].packHistory.map(e => [e.consoId, e.qty, e.lotNumber])`), [['cs', 13, 'N1']]);
  run(`Inventaire.setQty(__k, '14'); __r = Inventaire.commit();`);
  eq('44k recompté plus tard dans le même stock : simple écart, pas de question', run(`__r.packs`), []);
  run(`Inventaire.switchPool('event'); Inventaire.addLotEntry('a', 'av', __lot.id, null, '5'); __r = Inventaire.commit();`);
  eq('44k même lot trouvé aussi à la maison : question pour ces 5', run(`__r.packs.map(x => x.units)`), [5]);
  run(`__f.pk_qty = '5'; Stock._packCtx = { pId: 'a', vId: 'av', lId: __lot.id, units: 5, inv: true }; Sachets.apply([{ ...Stock._packCtx, key: __f.pk_conso, o: Stock._packSel(), qty: U.num(__f.pk_qty) }]);`);
  eq('44k sachets cumulés sur le lot, stock intact', run(`[__st.consumables[0].qty, __lot.qtyGeneral, __lot.qtyEvent, __lot.pack.qty]`), [82, 14, 5, 18]);
  eq('44k variante « sans conditionnement » : pas de question', run(`Inventaire.packNeed({ noPack: true }, { qtyGeneral: 0, qtyEvent: 0 }, 'qtyGeneral', 6)`), 0);
  /* Fenêtre unique : deux lots, même sachet → un total, une écriture, un seul « Annuler » qui garde l'état d'AVANT (82 sachets). */
  run(`__ch = [{ pId: 'a', vId: 'av', lId: __lot.id, key: 'c:cs', o: Stock.packOptions().all[0], qty: 10 }, { pId: 'b', vId: 'bv', lId: 'bl', key: 'c:cs', o: Stock.packOptions().all[0], qty: 90 }]; __logs = []; Store.log = (a, l, u) => { __logs.push(u); return { id: 'e' }; };`);
  eq('44l total par sachet, manque signalé : 82 − 100 = −18', run(`Sachets.totals(__ch).map(t => [t.need, t.left])`), [[100, -18]]);
  run(`__ap = Sachets.apply(__ch);`);
  eq('44l un seul enregistrement, stock jamais négatif', run(`[__ap.nPack, __logs.length, __st.consumables[0].qty]`), [2, 1, 0]);
  eq('44l annulation : sachets tels qu\'avant la fenêtre', run(`__logs[0].data.filter(x => x.domain === 'consumables').map(x => x.before.qty)`), [82]);
  /* Lots sans sachet : marqué à l'entrée, plus tard = reste ; déjà compté = parti ; nombre d'origine gardé même si une partie est vendue. */
  run(`__st.stockM.forEach(p => p.variants.forEach(v => v.lots.forEach(l => { delete l.packWait; if (l !== __lot) l.packSkip = l.id !== 'al' && l.id !== 'bl'; })));
    __l2 = { id: 'l2', lotNumber: 'W', qtyGeneral: 3, qtyEvent: 0 }; Sachets.mark(__l2, 8); __st.stockM[1].variants[0].lots.push(__l2, { id: 'l3', lotNumber: 'V', qtyGeneral: 4, qtyEvent: 0 });`);
  eq('44l à renseigner : le lot marqué, pour ses 8 pièces', run(`Sachets.waiting().map(x => [x.lId, x.units])`), [['l2', 8]]);
  eq('44l « plus tard » : il reste dans la liste', run(`[Sachets.apply([{ pId: 'b', vId: 'bv', lId: 'l2', key: '', qty: 8 }]), Sachets.waiting().length]`), [null, 1]);
  eq('44l autres lots sans sachet noté : V, et l\'ancien lot du box', run(`Sachets.older().map(x => x.lId)`), ['al', 'l3']);
  run(`Sachets.skip(['l2', 'l3']);`);
  eq('44l « déjà compté » : partis des listes, rien déduit', run(`[Sachets.waiting().length, Sachets.older().map(x => x.lId), __st.consumables[0].qty]`), [0, ['al'], 0]);
  /* Prévision : 90 sachets en 45 jours de suivi = 2 par jour ; 40 en stock → 20 jours, 60 par mois, racheter 2 × 90 − 40 = 140.
     Un seul conditionnement de 30 aujourd'hui (suivi < 30 jours) : compté sur 30 jours = 1 par jour, pas 30. */
  run(`__dayAgo = n => { const d = new Date(U.today() + 'T12:00:00'); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
    __st.stockM.forEach(p => p.variants.forEach(v => { v.packHistory = []; })); __st.consumables = [{ id: 'cs', name: 'S', category: 'Sachets', qty: 40, costUnit: 0.1 }, { id: 'cz', name: 'Z', category: 'Sachets', qty: 5, low: 0 }];
    __st.stockM[0].variants[0].packHistory = [{ type: 'sachet', consoId: 'cs', qty: 50, date: __dayAgo(44) }, { type: 'sachet', consoId: 'cs', qty: 40, date: __dayAgo(3) }];`);
  eq('44l prévision : 60 par mois, 20 jours, 140 à racheter', run(`(r => [r.c.id, r.perMonth, r.days, r.buy])(Sachets.forecast()[0])`), ['cs', 60, 20, 140]);
  eq('44l alerte : seulement celui qui se vide', run(`Sachets.toBuy().map(r => r.c.id)`), ['cs']);
  run(`__st.stockM[0].variants[0].packHistory = [{ type: 'sachet', consoId: 'cs', qty: 30, date: __dayAgo(0) }];`);
  eq('44l début de suivi : une grosse journée ne fait pas une fausse alerte', run(`[Sachets.forecast()[0].perMonth, Sachets.forecast()[0].days, Sachets.toBuy().length]`), [30, 40, 0]);
  run(`__st.consumables = [{ id: 'cs', name: 'Sachet kraft', category: 'Sachets', qty: 82, costUnit: 0.1 }]; Store.log = () => ({ id: 'e' });`);
  /* Profil équipe : même déduction, mais la fiche prix ne bouge pas ; seul le coût du lot suit l'emballage réel.
     Fiche : sachet 0,10 ; choisi : 0,30 € HT × 1,20 = 0,36 → coût du lot = coût de base + 0,26. */
  run(`__sv = Store.save; __saved = []; Store.save = (...d) => __saved.push(...d); __ci = Stock._packCatInfo; App.isTeam = true; __st.consumables.push({ id: 'cx', name: 'Grand', category: 'Sachets', qty: 50, costUnit: 0.3 });
    __cv = { sachetId: 'sc' }; Stock._packCatInfo = () => ({ cat: { id: 'zz' }, cv: __cv, key: 'c:cs', calc: { costBase: 1, sacCost: 0.1, priceTTC: 4 } });
    __va = [__st.settings.vatActive, __st.settings.vatRate]; __st.settings.vatActive = false; __st.settings.vatRate = 20;
    __f = { pk_conso: 'c:cx', pk_qty: '4' }; Stock._packCtx = { pId: 'a', vId: 'av', lId: __lot.id, units: 4, inv: true }; Sachets.apply([{ ...Stock._packCtx, key: __f.pk_conso, o: Stock._packSel(), qty: U.num(__f.pk_qty) }]);`);
  eq('44k équipe : sachets déduits, fiche prix intacte', run(`[__st.consumables[1].qty, __cv, __saved]`), [46, { sachetId: 'sc' }, ['stockM', 'consumables']]);
  eq('44k équipe : coût du lot = emballage réellement utilisé', run(`__lot.costUnit`), 1.26, 1e-9);
  run(`App.isTeam = false; Stock._packCatInfo = __ci; Store.save = __sv; [__st.settings.vatActive, __st.settings.vatRate] = __va;`);
  /* Sachet à 0,10 € HT, TVA d'achat 20 % non récupérée → 0,12 € dans la fiche prix ET dans la comparaison (même sachet = écart 0). */
  const __vat = run(`[Store.state.settings.vatActive, Store.state.settings.vatRate]`); run(`Store.state.settings.vatActive = false; Store.state.settings.vatRate = 20;`);
  eq('44k coût du sachet comparé TVA comprise, comme la fiche', run(`Stock._packCostTTC({ cost: 0.1, conso: {} })`), 0.12, 1e-9);
  run(`[Store.state.settings.vatActive, Store.state.settings.vatRate] = ${JSON.stringify(__vat)};`);
  run(`[__st.stockM, __st.consumables, __st.purchases, __st.inventory] = JSON.parse(__keep); U.val = __uv; U.numVal = __un; Store.log = function () {};`);
  /* 44j (Antho 2026-12-20) Bouton vert « = » : un 2e toucher annule ; 3 listes À compter / Comptés, à valider / Validés ;
     une ligne touchée reste à sa place tant que la saisie n'est pas calmée (pas de ligne qui saute sous le doigt). */
  run(`Inventaire.switchPool('general'); Inventaire._draft.filters.meats = new Set(); Inventaire._newRound(Date.now() + 1000); Inventaire._draft.view = 'todo';`);
  const todo = () => run(`Inventaire._items({ view: 'todo' }).map(r => r.key)`);
  eq('44j au départ : tout est à compter', todo(), ['av:al', 'bv:bl']);
  run(`Inventaire.confirmQty('av:al', true, true)`);
  eq('44j « = » : quantité de l\'appli saisie', run(`[Inventaire._draft.entries['av:al'], Inventaire._isSame('av:al')]`), [5, true]);
  eq('44j juste après le toucher : la ligne reste dans « À compter »', todo(), ['av:al', 'bv:bl']);
  run(`Inventaire.confirmQty('av:al', true, true)`);
  eq('44j 2e toucher sur « = » : annulé, plus rien de saisi', run(`[Inventaire._draft.touched.has('av:al'), Inventaire._isSame('av:al')]`), [false, false]);
  run(`Inventaire.setQty('av:al', '4')`);
  run(`Inventaire.confirmQty('av:al', true, true)`);
  eq('44j quantité tapée différente puis « = » : remplacée par celle de l\'appli (pas annulée)', run(`Inventaire._draft.entries['av:al']`), 5);
  run(`Inventaire._stay.clear()`);   // la saisie s'est calmée
  eq('44j ensuite : la ligne comptée quitte « À compter »', todo(), ['bv:bl']);
  eq('44j elle est dans « Comptés, à valider »', run(`Inventaire._items({ view: 'counted' }).map(r => r.key)`), ['av:al']);
  run(`Inventaire.commit(); Store.state.stockM[1].variants[0].lots[0].lastInvG = 0; Inventaire._rounds().qtyGeneral.start = Store.state.stockM[0].variants[0].lots[0].lastInvG;`);   // tournée commencée juste avant cette validation
  eq('44j après « Valider » : dans « Validés », plus rien en attente', [run(`Inventaire._items({ view: 'done' }).map(r => r.key)`), run(`Inventaire._items({ view: 'counted' }).length`)], [['av:al'], 0]);
  eq('44j la liste « À compter » ne montre que le reste', todo(), ['bv:bl']);
  run(`Inventaire._draft.view = 'counted'; Inventaire._saveDraft(); Inventaire._drafts = {}; Inventaire._draft = null; Inventaire._restoreDraft();`);
  eq('44j liste choisie gardée sur l\'appareil', run(`Inventaire._draft.view`), 'counted');
  /* 44k (Antho 2026-12-20) Filtre Format : sachets (grammage) / vrac et pièces, ligne par ligne. */
  run(`Store.state.stockM[1].variants[0].mode = 'gram'; Inventaire._draft.filters.fmt = 'gram';`);
  eq('44k Sachets : seule la variante au grammage', run(`Inventaire._items().map(r => r.key)`), ['bv:bl']);
  run(`Inventaire._draft.filters.fmt = 'vrac';`);
  eq('44k Vrac et pièces : le reste', run(`Inventaire._items().map(r => r.key)`), ['av:al']);
  run(`Inventaire._saveDraft(); Inventaire._drafts = {}; Inventaire._draft = null; Inventaire._restoreDraft();`);
  eq('44k filtre gardé sur l\'appareil', run(`Inventaire._draft.filters.fmt`), 'vrac');
  run(`Inventaire._draft.filters.fmt = ''; Store.state.stockM[1].variants[0].mode = 'piece';`);
  /* 44l (Antho 2026-12-20) Format choisi par emplacement dans Paramètres : « colonne vrac » ou « colonne sachet », plus sûr que la variante. */
  run(`Inventaire.switchPool('event'); Inventaire._draft.filters.meats = new Set(); Inventaire._draft.view = ''; Params.render = function () {};
    Store.state.stockM.forEach(p => p.variants[0].lots[0].qtyEvent = 3);
    Store.state.inventory.inventoryLocations = [{ id: 'cS', name: 'Sachets', type: 'column', floors: 1, meatTypes: [], slots: [['a']] }, { id: 'cV', name: 'Vrac', type: 'column', floors: 1, meatTypes: [], slots: [['b']] }];`);
  const fmts = () => run(`Inventaire._items().filter(r => ['al', 'bl'].includes(r.l.id)).map(r => r.key + '=' + r.fmt)`);
  eq('44l sans format choisi : d\'après la variante (pièce)', fmts(), ['av:al=vrac', 'bv:bl=vrac']);
  run(`Inventaire.setLocFmt('cS', 'gram'); Inventaire.setLocFmt('cV', 'vrac');`);
  eq('44l colonne Sachets : ses lignes sont des sachets, même variante à la pièce', fmts(), ['av:al=gram', 'bv:bl=vrac']);
  run(`Inventaire._draft.filters.fmt = 'gram';`);
  eq('44l filtre Sachets : seulement la colonne sachets', run(`Inventaire._items().map(r => r.loc.id)`), ['cS']);
  run(`Inventaire._draft.filters.fmt = ''; Inventaire.setLocFmt('cS', ''); Store.state.inventory.inventoryLocations[1].slots = [['b', 'a']]; Inventaire.setLocFmt('cS', 'gram'); Store.state.stockM[0].variants[0].mode = 'piece';`);
  eq('44l format enregistré / effacé', run(`Store.state.inventory.inventoryLocations.map(l => l.fmt || '')`), ['gram', 'vrac']);
  eq('44l produit dans les deux colonnes : variante à la pièce rangée dans la colonne vrac', run(`Inventaire._items().filter(r => r.p.id === 'a').map(r => r.loc.id + '=' + r.fmt)`), ['cV=vrac']);
  run(`Store.state.stockM[0].variants[0].mode = 'gram';`);
  eq('44l variante au grammage : dans la colonne sachets', run(`Inventaire._items().filter(r => r.p.id === 'a').map(r => r.loc.id + '=' + r.fmt)`), ['cS=gram']);
  run(`Store.state.stockM[0].variants[0].mode = 'piece'; Store.state.inventory.inventoryLocations = [];`);
  /* 44m (Antho 2026-12-20) Pré-rempli : colonnes de 6 étages = sachets, le reste = vrac ; une seule fois, un choix fait ensuite est gardé. */
  const seed = run(`(() => { const s = { settings: {}, inventory: { migrated: 1, inventoryLocations: [{ id: 'x', type: 'column', floors: 6 }, { id: 'y', type: 'column', floors: 2 }, { id: 'z', type: 'box', floors: 1 }, { id: 'w', type: 'column', floors: 6, fmt: 'vrac' }] } }; Store.migrateInventory(s); const a = s.inventory.inventoryLocations.map(l => l.fmt); s.inventory.inventoryLocations[0].fmt = 'vrac'; Store.migrateInventory(s); return [a, s.inventory.inventoryLocations[0].fmt]; })()`);
  eq('44m pré-rempli une fois, choix existant gardé', seed, [['gram', 'vrac', 'vrac', 'vrac'], 'vrac']);
  run(`Inventaire.addLoc('column'); Inventaire.setLocFloors(Store.state.inventory.inventoryLocations[0].id, '6');`);
  eq('44m nouvelle colonne passée à 6 étages : sachets', run(`Store.state.inventory.inventoryLocations[0].fmt`), 'gram');
  run(`Inventaire.setLocFmt(Store.state.inventory.inventoryLocations[0].id, 'vrac'); Inventaire.setLocFloors(Store.state.inventory.inventoryLocations[0].id, '5'); Inventaire.setLocFloors(Store.state.inventory.inventoryLocations[0].id, '6');`);
  eq('44m choisi à la main : ne bouge plus avec les étages', run(`Store.state.inventory.inventoryLocations[0].fmt`), 'vrac');
  run(`Store.state.inventory.inventoryLocations = [];`);
  run(`Store.sb = null; Store.session = null; Inventaire._draft = null; Inventaire._drafts = {};`);
}

/* ══════════ 45. PROFIL ÉQUIPE : INVENTAIRE ET EMPLACEMENTS ENREGISTRABLES (2026-12-10) ══════════ */
function t45() {
  /* 45a Ancienne base : les emplacements, tournées et SKU à renvoyer étaient dans settings → recopiés une fois dans la clé inventory. */
  const old = { settings: { inventoryLocations: [{ id: 'loc1', name: 'Colonne A', type: 'column', floors: 3 }], inventoryRounds: { general: { start: 5 } }, inventoryWoo: ['ORE-1'], wooStockPending: ['COL-1'], vatRate: 20 } };
  sandbox.__old = old;
  const m = run(`Store.merge(JSON.parse(JSON.stringify(__old)))`);
  eq('45a emplacements repris', m.inventory.inventoryLocations.map(l => l.name), ['Colonne A']);
  eq('45a tournée, SKU inventaire et SKU vendus repris', [m.inventory.inventoryRounds.general.start, m.inventory.inventoryWoo, m.inventory.wooStockPending], [5, ['ORE-1'], ['COL-1']]);
  eq('45a recopie faite une seule fois', m.inventory.migrated, 1);
  /* 45b Déjà migré : un ancien champ de settings ne revient jamais écraser l'inventaire (ex. liste d'envoi vidée depuis). */
  sandbox.__old2 = { settings: { inventoryWoo: ['VIEUX'] }, inventory: { migrated: 1, inventoryWoo: [] } };
  eq('45b settings ignoré après la recopie', run(`Store.merge(JSON.parse(JSON.stringify(__old2))).inventory.inventoryWoo`), []);
  eq('45b base neuve : valeurs par défaut', run(`(i => [i.inventoryLocations, i.inventoryRounds, i.wooStockPending])(Store.merge(null).inventory)`), [[], {}, []]);
  /* 45c Le profil équipe a le droit d'enregistrer l'inventaire (et toujours pas les réglages). */
  eq('45c équipe : inventory autorisé, settings refusé', run(`[Store.TEAM_DOMAINS.includes('inventory'), Store.TEAM_DOMAINS.includes('settings')]`), [true, false]);
  /* 45d Emplacement créé en profil équipe : il part bien à l'enregistrement. */
  run(`reset_t45 = Store.state; Store.state = Store.merge(null); window.App = { isTeam: true, isViewer: false, role: 'team', rerender() {} }; Store._dirty = new Set(); Store._quiet = false; Store.save = Store.__save; Store.remote = false; Store.flush = function () {};`);
  run(`__pr = Params.render; Params.render = function () {}; Inventaire.addLoc('column'); Params.render = __pr;`);
  eq('45d équipe : emplacement ajouté et marqué à enregistrer', run(`[Store.state.inventory.inventoryLocations.length, Store._dirty.has('inventory'), Store._dirty.has('settings')]`), [1, true, false]);
  run(`clearTimeout(Store._saveT); Store._dirty = new Set(); Store.state = reset_t45; window.App = { isViewer: false, isTeam: false, role: 'admin', rerender() {} }; Store.save = function () {};`);
}

/* ══════════ 46. ARTISANAT : GARDE-FOU DE X, QUINCAILLERIE, NOMS / SKU DE FAMILLE (2026-12-10) ══════════ */
function t46() {
  reset();
  run(`Store.state.materials = [
    { id: 's20', name: 'Noir 20mm', kind: 'sangle', variant: '20mm', unit: 'm', costUnit: 1, costTax: 'HT', costVat: 20, qty: 50 },
    { id: 'mq1', name: 'mousqueton 20mm noir', product: 'mousqueton 20mm noir', kind: 'mousqueton', unit: 'piece', costUnit: 1, costTax: 'HT', costVat: 20, qty: 10 },
    { id: 'mq2', name: 'mousqueton 20mm Laiton', product: 'mousqueton 20mm Laiton', kind: 'mousqueton', unit: 'piece', costUnit: 2, costTax: 'HT', costVat: 20, qty: 10 }];`);
  /* 46d (fiches de la famille Laisse Classique, reprises pour la quincaillerie ci-dessous ; l'ancien garde-fou de X est remplacé par la recette de famille, cas 47) */
  run(`__seg = () => [{ label: 'Rabat', value: 12.5 }, { label: 'Poignée', value: 51.5 }];
    Store.state.catalogA = [[1.2, 82.5], [1.5, 112.5], [2, 162.5], [2.5, 212.5]].map(([L, X], i) => ({ id: 'c' + i, groupId: 'gC', groupName: 'Laisse Classique 20mm', name: 'Laisse Classique — ' + L + 'm', category: 'Laisse', mainWidth: '20mm', strapWidths: ['20mm'], productLength: L, internalLength: X, fabSegments: __seg(), bom: [{ familyKey: 'sangle:20mm', qty: 0 }], sku: '', laborMinutes: 20, coefficient: 2 }));`);
  /* 46f Quincaillerie de la famille : famille « Mousqueton 20mm » (toutes finitions, coût moyen (1 + 2) / 2 × 1,2 = 1,80 €) ajoutée à toutes les longueurs ; la sangle n'est pas touchée. */
  run(`Accessoires._famC = null; Accessoires._gmHwInit(Store.state.catalogA); Accessoires._gmHw.push({ key: 'size:mousqueton:20mm', qty: 1, n: 0 });`);
  eq('46f famille « mousqueton 20mm » (toutes finitions) au coût moyen', run(`(() => { const f = Accessoires.families().find(x => x.key === 'size:mousqueton:20mm'); return f && [f.bySize, f.count, Math.round(f.avgCost * 100) / 100]; })()`), [true, 2, 1.8]);
  eq('46f ligne de quincaillerie prête à appliquer', run(`Accessoires._gmHwLines()`), [{ familyKey: 'size:mousqueton:20mm', qty: 1 }]);
  run(`(() => { const hw = Accessoires._gmHwLines(); Store.state.catalogA.forEach(a => { const keep = new Set(Accessoires._strapIdxs(a)); a.bom = a.bom.filter((l, i) => keep.has(i)).concat(hw.map(l => ({ ...l }))); }); })();`);
  eq('46f chaque fiche : sangle + mousqueton, et la pièce est reconnue comme quincaillerie', run(`Store.state.catalogA.map(a => [a.bom.length, Accessoires._hwLines(a).length])`), [[2, 1], [2, 1], [2, 1], [2, 1]]);
  /* 46g Noms / SKU de famille : produit renommé « Collier Simple 20mm » mais fiches « Collier nomade — Taille L » et « Collier nomade (copie) (copie) » →
     « Collier Simple — Taille L » et « Collier Simple » ; SKU automatique refait COLLIER-20MM-SIMPLE-L ; un SKU tapé à la main n'est pas « automatique ». */
  run(`__m = [{ id: 'k1', groupId: 'gK', name: 'Collier nomade — Taille L', sizeLabel: 'L', category: 'Collier', mainWidth: '20mm', sku: 'COLLIER-20MM-NOMADE-L' },
    { id: 'k2', groupId: 'gK', name: 'Collier nomade (copie) (copie)', category: 'Collier', mainWidth: '20mm', sku: 'COLLIER-20MM-NOMADE-2' },
    { id: 'k3', groupId: 'gK', name: 'Collier Simple — Taille M', sizeLabel: 'M', category: 'Collier', mainWidth: '20mm', sku: 'MON-SKU' }];`);
  eq('46g fiches à renommer d\'après le produit', run(`Accessoires._gmRenPlan(__m, 'Collier Simple 20mm', '20mm').map(x => [x.a.id, x.to])`), [['k1', 'Collier Simple — Taille L'], ['k2', 'Collier Simple']]);
  eq('46g SKU automatique / tapé à la main', run(`__m.map(a => Accessoires._isAutoSku(a))`), [true, true, false]);
  eq('46g SKU refait après renommage', run(`(() => { const a = Object.assign({}, __m[0], { name: 'Collier Simple — Taille L' }); return Pricing.autoSkuAcc(a); })()`), 'COLLIER-20MM-SIMPLE-L');
  /* 46h SKU d'une fiche « Création thème UV » : -UV-THEME (et non -UV, qui est celui de la version « Personnalisation UV »). */
  eq('46h SKU thème UV', run(`Pricing.autoSkuAcc({ category: 'Laisse', name: 'Laisse Bi-color — 1.2m — Création thème UV', mainWidth: '20mm', productLength: 1.2, uv: true, theme: true })`), 'LAISSE-20MM-BI-COLOR-1.2M-UV-THEME');
  /* 46i SKU qui ne suit plus le nom : LAISSE-20MM-1.2M pour « Laisse Classique — 1.2m » ; un doublon -2 n'est pas signalé. */
  eq('46i SKU à revoir', run(`[Accessoires._skuStale({ name: 'Laisse Classique— 1.2m', category: 'Laisse', mainWidth: '20mm', productLength: 1.2, sku: 'LAISSE-20MM-1.2M' }), Accessoires._skuStale({ name: 'Laisse Classique— 1.2m', category: 'Laisse', mainWidth: '20mm', productLength: 1.2, sku: 'LAISSE-20MM-CLASSIQUE-1.2M-2' })]`), [true, false]);
}

/* ══════════ 47. ARTISANAT : RECETTE DE FAMILLE (segments, couleurs, pièces, main d'œuvre, écart L − X définis une fois ; 2026-12-10) ══════════ */
function t47() {
  reset();
  run(`Store.log = function (action, label, undo) { const e = { id: U.uid(), action, label, undo: undo || null }; Store.state.journal.unshift(e); return e; };`);   // un test plus haut remplace Store.log
  run(`Store.state.materials = [{ id: 's20', name: 'Noir 20mm', kind: 'sangle', variant: '20mm', unit: 'm', costUnit: 1, costTax: 'HT', costVat: 20, qty: 50 }];
    __seg = () => [{ label: 'Rabat', value: 12.5 }, { label: 'Poignée', value: 51.5 }];
    __mk = (id, L, X, lab) => ({ id, groupId: 'gC', groupName: 'Laisse Classique 20mm', name: 'Laisse Classique — ' + L + 'm', category: 'Laisse', mainWidth: '20mm', strapWidths: ['20mm'], productLength: L, internalLength: X, fabSegments: __seg(), bom: [{ familyKey: 'sangle:20mm', qty: Math.round((64 + X) / 100 * 100) / 100 }], sku: 'S' + id, laborMinutes: lab, coefficient: 2, groupCoeff: 2, stockGeneral: 3 });
    Store.state.catalogA = [__mk('c0', 1.2, 82.5, 20), __mk('c1', 1.5, 112.5, 20), __mk('c2', 2, 162.5, 20), __mk('c3', 2.5, 212.5, 15)];
    __snap = JSON.stringify(Store.state.catalogA.map(a => [a.internalLength, a.bom, a.laborMinutes]));`);
  /* 47a Migration : 3 longueurs identiques (écart 120 − 82,5 = 37,5 cm, 20 min) = la recette ; la 2,5 m (15 min) garde sa recette PROPRE. Aucun chiffre ne change. */
  eq('47a migration faite', run(`Accessoires.ensureRecipes()`), true);
  eq('47a écart 37,5 cm noté partout, la 2,5 m (15 min) a sa recette propre', run(`Store.state.catalogA.map(a => [a.groupOffset, !!a.formulaOwn])`), [[37.5, false], [37.5, false], [37.5, false], [37.5, true]]);
  eq('47a rien n\'est recalculé à la migration', run(`JSON.stringify(Store.state.catalogA.map(a => [a.internalLength, a.bom, a.laborMinutes])) === __snap`), true);
  eq('47a deuxième passage : rien à faire (même résultat sur tous les appareils)', run(`Accessoires.ensureRecipes()`), false);
  eq('47a différence affichée sur la longueur propre', run(`Accessoires._recipeDiff(Store.state.catalogA[3])`), ["main d'œuvre 15 min (recette : 20 min)"]);
  /* 47b Rabat 12,5 → 13,5 cm sur la 1,2 m (qui suit la recette) : appliqué aux 3 longueurs qui la suivent ; sangle 1,5 m = 13,5 + 51,5 + 112,5 = 177,5 cm → 1,78 m (arrondi au cm).
     La 2,5 m (recette propre) n'est pas touchée. Un seul « Annuler » remet tout. */
  run(`Accessoires.setAccSegment('c0', 0, 13.5);`);
  eq('47b rabat changé sur toutes les longueurs qui suivent la recette', run(`Store.state.catalogA.map(a => a.fabSegments[0].value)`), [13.5, 13.5, 13.5, 12.5]);
  eq('47b sangle recalculée : 1,2 m → 13,5 + 51,5 + 82,5 = 1,475 → 1,48 ; 2 m → 2,275 → 2,28', run(`[Store.state.catalogA[0].bom[0].qty, Store.state.catalogA[2].bom[0].qty]`), [1.48, 2.28]);
  eq('47b stock, SKU et prix de chaque longueur gardés', run(`Store.state.catalogA.map(a => [a.sku, a.stockGeneral])`), [['Sc0', 3], ['Sc1', 3], ['Sc2', 3], ['Sc3', 3]]);
  eq('47b un seul « Annuler » : instantanés des 3 longueurs de la recette', run(`(() => { const u = Store.state.journal[0].undo; return [u.type, u.data.length]; })()`), ['restoreBatch', 3]);
  /* 47c Écart changé à 40 cm (fenêtre Recette) : 1,5 m → X = 150 − 40 = 110 ; 2 m → X = 160. */
  run(`(() => { const a = Store.state.catalogA[0]; a.groupOffset = 40; Accessoires._recipeFix(a); Accessoires._recipeSpread(a); })();`);
  eq('47c X = L − écart sur chaque longueur qui suit la recette', run(`Store.state.catalogA.map(a => a.internalLength)`), [80, 110, 160, 212.5]);
  /* 47d Main d'œuvre tapée sur une fiche qui suit la recette : vaut pour toute la recette. */
  run(`Accessoires.setAccInline('c1', 'laborMinutes', 25);`);
  eq('47d main d\'œuvre 25 min sur les 3 longueurs de la recette', run(`Store.state.catalogA.map(a => a.laborMinutes)`), [25, 25, 25, 15]);
  /* 47e Ajouter une longueur : on tape L = 3 m → X = 300 − 40 = 260, sangle 13,5 + 51,5 + 260 = 325 → 3,25 m, stock 0, suit la recette. */
  eq('47e nouvelle longueur 3 m', run(`(() => { const c = Accessoires._lengthCopy(Store.state.catalogA[0], 3); return [c.internalLength, c.bom[0].qty, c.stockGeneral, c.laborMinutes, Accessoires._followsRecipe(c), c.name]; })()`), [260, 3.25, 0, 25, true, 'Laisse Classique — 3m']);
  /* 47f Changer L d'une longueur : X suit (2 m → 2,2 m : X = 220 − 40 = 180 ; sangle 13,5 + 51,5 + 180 = 2,45 m). */
  run(`Accessoires.setAccProdLen('c2', 2.2);`);
  eq('47f L 2,2 m → X 180', run(`[Store.state.catalogA[2].internalLength, Store.state.catalogA[2].bom[0].qty]`), [180, 2.45]);
  /* 47g « Suivre la recette » sur la 2,5 m : reprend 25 min et X = 250 − 40 = 210, garde son SKU et son stock. */
  run(`Accessoires.joinRecipe('c3');`);
  eq('47g la 2,5 m suit la recette', run(`(() => { const a = Store.state.catalogA[3]; return [!!a.formulaOwn, a.laborMinutes, a.internalLength, a.sku, a.stockGeneral]; })()`), [false, 25, 210, 'Sc3', 3]);
  /* 47h Une fiche ajoutée à la main dans une famille déjà migrée : suit la recette si elle est identique, sinon recette propre. */
  run(`Store.state.catalogA.push(Object.assign(__mk('c4', 1, 60, 25), { fabSegments: [{ label: 'Rabat', value: 13.5 }, { label: 'Poignée', value: 51.5 }] }), Object.assign(__mk('c5', 1.8, 150, 25), { fabSegments: [{ label: 'Rabat', value: 13.5 }, { label: 'Poignée', value: 51.5 }] }));
    Store.state.catalogA[4].groupOffset = undefined; Store.state.catalogA[5].groupOffset = undefined;`);
  run(`Accessoires.ensureRecipes();`);
  eq('47h 1 m (écart 40, identique) suit ; 1,8 m avec X = 150 (écart 30) garde sa recette propre', run(`[!!Store.state.catalogA[4].formulaOwn, !!Store.state.catalogA[5].formulaOwn, Store.state.catalogA[4].groupOffset, Store.state.catalogA[5].groupOffset]`), [false, true, 40, 40]);
  /* 47i Famille sans aucune longueur L (ex. Laisse 3 points) : écart « pas encore réglé » (null), X reste celui de la fiche ; le 1er L tapé fixe l'écart. */
  run(`Store.state.catalogA = [{ id: 'p0', groupId: 'gP', groupName: 'Laisse 3 points 20mm', name: 'Laisse 3 points', category: 'Laisse', mainWidth: '20mm', productLength: 0, internalLength: 100, fabSegments: __seg(), bom: [{ familyKey: 'sangle:20mm', qty: 1.64 }], laborMinutes: 20 }];
    Accessoires.ensureRecipes();`);
  eq('47i écart null, X gardé', run(`[Store.state.catalogA[0].groupOffset, Accessoires._xFor(Store.state.catalogA[0])]`), [null, 100]);
  run(`Accessoires.setAccProdLen('p0', 1.2);`);
  eq('47i 1er L (1,2 m) : X gardé à 100 cm, écart = 20 cm', run(`[Store.state.catalogA[0].internalLength, Store.state.catalogA[0].groupOffset]`), [100, 20]);
  /* 47j Colliers (tailles) : pas de recette de longueur (ils ont leur formule par taille). */
  run(`Store.state.catalogA = [{ id: 'k0', groupId: 'gK', name: 'Collier — Taille M', sizeLabel: 'M', category: 'Collier', productLength: 0.4, internalLength: 26, fabSegments: [], bom: [] }]; Accessoires.ensureRecipes();`);
  eq('47j collier non migré', run(`Store.state.catalogA[0].groupOffset`), undefined);
}

/* ══════════ 48. ARTISANAT : COULEUR CHOISIE SEGMENT PAR SEGMENT À LA FABRICATION (2026-12-10) ══════════
   Plus de « 1 / 2 / 3 / 4 couleurs » sur la fiche : une seule ligne de sangle par section ; dans « Fabriquer », chaque segment (rabat, poignée, corps X, segments des sections)
   a son menu de couleur (les sangles de sa largeur en stock), et la sangle est déduite / chiffrée couleur par couleur. */
function t48() {
  reset();
  run(`Store.state.materials = [
    { id: 's20', name: 'Noir 20mm', product: 'Noir', kind: 'sangle', variant: '20mm', unit: 'm', costUnit: 1, costTax: 'HT', costVat: 20, qty: 50 },
    { id: 's20c', name: 'Caramel 20mm', product: 'Caramel', kind: 'sangle', variant: '20mm', unit: 'm', costUnit: 1.5, costTax: 'HT', costVat: 20, qty: 30 },
    { id: 's10', name: 'Noir 10mm', product: 'Noir', kind: 'sangle', variant: '10mm', unit: 'm', costUnit: 0.5, costTax: 'HT', costVat: 20, qty: 20 },
    { id: 'mq1', name: 'mousqueton 20mm noir', product: 'mousqueton 20mm noir', kind: 'mousqueton', unit: 'piece', costUnit: 1, costTax: 'HT', costVat: 20, qty: 10 }];
    Accessoires._famC = null;`);
  /* 48a Migration d'une fiche à 2 couleurs (PR 19) : les 2 lignes de sangle (0,61 + 0,95) deviennent UNE ligne de 1,56 m ; plus de colors / xColor / couleur de segment ;
     « bicolor » (filtres du stock et du site) est gardé ; la quincaillerie ne bouge pas ; 2e passage : rien à faire. */
  run(`__o = { id: 'o', name: 'Laisse Bi-color — 1.2m', category: 'Laisse', bicolor: true, colors: 2, xColor: 2, productLength: 1.2, internalLength: 95,
      fabSegments: [{ label: 'Rabat', value: 12, color: 1 }, { label: 'Poignée', value: 49, color: 1 }],
      bom: [{ familyKey: 'sangle:20mm', qty: 0.61, strapColor: 1 }, { familyKey: 'sangle:20mm', qty: 0.95, strapColor: 2 }, { familyKey: 'mousqueton:mousqueton 20mm noir', qty: 1 }] };`);
  eq('48a migration faite', run(`Accessoires._stripColors(__o)`), true);
  eq('48a une seule ligne de sangle de 1,56 m, quincaillerie gardée', run(`__o.bom`), [{ familyKey: 'sangle:20mm', qty: 1.56 }, { familyKey: 'mousqueton:mousqueton 20mm noir', qty: 1 }]);
  eq('48a plus de champs de couleur, bicolor gardé', run(`[__o.colors, __o.xColor, __o.fabSegments.map(s => s.color), __o.bicolor]`), [undefined, undefined, [undefined, undefined], true]);
  eq('48a 2e passage : rien à faire', run(`Accessoires._stripColors(__o)`), false);
  /* 48b Ancienne fiche bicolor (avant PR 19, une seule ligne) : rien à migrer ; la sangle = segments + X = 12 + 49 + 95 = 1,56 m. */
  eq('48b ancienne fiche bicolor sans colors : inchangée', run(`Accessoires._stripColors({ bicolor: true, fabSegments: [{ label: 'Rabat', value: 12 }], bom: [{ familyKey: 'sangle:20mm', qty: 1 }] })`), false);
  eq('48b sangle à couper = total des longueurs', run(`Accessoires._strapTargets(__o)`), [1.56]);
  /* 48c Fabriquer : Laisse 1,2 m (rabat 17 + poignée 51,5 + X 82,5) + section « Surpiqûre » en 10mm (bande 20 cm). Un menu de couleur par segment ;
     par défaut, la sangle la plus fournie de la largeur (Noir 20mm, Noir 10mm). */
  run(`__f = { id: 'f', name: 'Laisse Classique — 1.2m', category: 'Laisse', mainWidth: '20mm', strapWidths: ['20mm', '10mm'], productLength: 1.2, internalLength: 82.5,
      fabSegments: [{ label: 'Rabat (mousqueton)', value: 17 }, { label: 'Poignée', value: 51.5 }],
      fabSections: [{ id: 'sec1', label: 'Surpiqûre', width: '10mm', segs: [{ label: 'Bande', value: 20 }] }],
      bom: [{ familyKey: 'sangle:20mm', qty: 0 }, { familyKey: 'mousqueton:mousqueton 20mm noir', qty: 1 }] };
    Accessoires._autoStrap(__f); __p = Accessoires._fabParts(__f);`);
  eq('48c un menu par segment, sections comprises', run(`__p.map(p => [p.group, p.label, p.qty, p.selectedId])`), [
    ['Section principale', 'Rabat (mousqueton)', 0.17, 's20'], ['Section principale', 'Poignée', 0.515, 's20'], ['Section principale', 'Longueur interne (X)', 0.825, 's20'],
    ['Surpiqûre', 'Bande', 0.2, 's10']]);
  eq('48c menu de couleur = sangles de la largeur', run(`__p.map(p => p.materials.map(m => m.id))`), [['s20', 's20c'], ['s20', 's20c'], ['s20', 's20c'], ['s10']]);
  /* 48d Poignée en caramel : déduction par couleur — Noir 20mm 0,17 + 0,825 = 0,995 m, Caramel 0,515 m, Noir 10mm 0,2 m ;
     coût de la sangle de cette pièce = (0,995 × 1 + 0,515 × 1,5 + 0,2 × 0,5) × 1,2 (TVA d'achat) = 2,241 €. */
  run(`__p[1].selectedId = 's20c';`);
  eq('48d sangle à couper par couleur', run(`Accessoires._fabCuts(__p).map(c => [c.id, c.qty, c.labels])`), [['s20', 0.995, ['Rabat (mousqueton)', 'Longueur interne (X)']], ['s20c', 0.515, ['Poignée']], ['s10', 0.2, ['Bande']]]);
  eq('48d coût de la sangle aux couleurs choisies', run(`Math.round(Accessoires._fabStrapCost(__p) * 1000) / 1000`), 2.241);
  /* 48e Sangle saisie à la main (2 m, ne correspond pas aux longueurs) : un seul menu pour toute la sangle de la section. */
  run(`__f.bom[0].qty = 2; __f.bom[0].qtyManual = true;`);
  eq('48e quantité à la main : un seul menu de 2 m', run(`Accessoires._fabParts(__f).filter(p => p.group === 'Section principale').map(p => [p.label, p.qty])`), [['Sangle', 2]]);
}

/* ══════════ 49. TICKET EN COURS : lot unique pré-rempli (2026-12-12) ══════════
   Ligne venant d'un panier, stock événement : un seul lot dispo → choisi tout seul ; deux lots → à choisir ; lot vide dans ce stock ignoré. */
function t49() {
  reset();
  sandbox.__stock = [prod({ variants: [
    { id: 'v1', mode: 'size', value: 'S', enabled: true, lots: [{ id: 'L1', lotNumber: 'A1', dluo: '2027-01-01', qtyGeneral: 5, qtyEvent: 3 }, { id: 'L0', lotNumber: 'A0', dluo: '2026-12-20', qtyGeneral: 2, qtyEvent: 0 }] },
    { id: 'v2', mode: 'size', value: 'M', enabled: true, lots: [{ id: 'L2', lotNumber: 'B1', dluo: '2027-02-01', qtyGeneral: 0, qtyEvent: 1 }, { id: 'L3', lotNumber: 'B2', dluo: '2027-03-01', qtyGeneral: 0, qtyEvent: 4 }] }] })];
  run(`Store.state.stockM = __stock; Ventes.source = 'event';
    Ventes.cart = [{ key: 'M|p1|v1', kind: 'M', pId: 'p1', vId: 'v1', lotId: '', lotLabel: '', src: 'event', needLot: true, qty: 1, price: 5 },
                   { key: 'M|p1|v2', kind: 'M', pId: 'p1', vId: 'v2', lotId: '', lotLabel: '', src: 'event', needLot: true, qty: 1, price: 5 }];
    Ventes._autoLots();`);
  eq('49 un seul lot en stock événement : pré-rempli', run(`[Ventes.cart[0].lotId, Ventes.cart[0].lotLabel]`), ['L1', 'A1 · 01/01/2027']);
  eq('49 plusieurs lots : laissé à choisir', run(`Ventes.cart[1].lotId`), '');
  run(`Ventes.cart[0].lotId = ''; Ventes.cart[0].src = 'general'; Ventes._autoLots();`);
  eq('49 deux lots en stock général : laissé à choisir', run(`Ventes.cart[0].lotId`), '');
}

/* ══════════ 50. FAIBLE STOCK : tri par statut des blocs produit (2026-12-12) ══════════
   Niveaux : stock 0 → Rupture (0) ; 0 < stock ≤ seuil → Stock faible (1) ; au-dessus → OK (2).
   A = 2 ruptures (moyenne 0) ; B = 1 rupture + 1 faible (0,5) ; C = 1 rupture + 3 faibles (0,75) ; D = 1 faible (1) ; E = 1 OK (2).
   Attendu croissant : A, B, C, D, E ; dans B la rupture passe devant le stock faible même si elle venait après. Décroissant : l'inverse. */
function t50() {
  reset();
  const row = (produit, variante, s) => ({ produit, variante, s, m: 5 });
  const mk = () => [
    { rows: [row('Dinde', 'S', 1)] },
    { rows: [row('Bâton', 'S', 1), row('Bâton', 'M', 0)] },
    { rows: [row('Cerf', 'S', 2), row('Cerf', 'M', 0), row('Cerf', 'L', 1), row('Cerf', 'XL', 3)] },
    { rows: [row('Élan', 'S', 9)] },
    { rows: [row('Agneau', 'S', 0), row('Agneau', 'M', 0)] }
  ];
  sandbox.__g = mk();
  eq('50 niveaux rupture / faible / OK', run(`[Stock._faibleLevel(0, 5), Stock._faibleLevel(5, 5), Stock._faibleLevel(6, 5)]`), [0, 1, 2]);
  eq('50 tri croissant : tout rupture, mixtes, faible, OK', run(`Stock._faibleSortGroups(__g, 1, r => Stock._faibleLevel(r.s, r.m)).map(g => g.rows[0].produit)`), ['Agneau', 'Bâton', 'Cerf', 'Dinde', 'Élan']);
  eq('50 dans un bloc mixte : rupture en tête', run(`__g.find(g => g.rows[0].produit === 'Bâton').rows.map(r => r.variante)`), ['M', 'S']);
  sandbox.__g = mk();
  eq('50 tri décroissant : l\'inverse', run(`Stock._faibleSortGroups(__g, -1, r => Stock._faibleLevel(r.s, r.m)).map(g => g.rows[0].produit)`), ['Élan', 'Dinde', 'Cerf', 'Bâton', 'Agneau']);
}
/* ══════════ 51. STATISTIQUES « REVENUS & DÉPENSES » = MÊMES CHIFFRES QUE LA COMPTA (2026-12-12) ══════════
   Antho : « Rentabilité par activité » fausse. Cause : chaque écran comptait les charges fixes à sa façon (mois avec ventes seulement,
   amortissement au taux d'aujourd'hui). Désormais la page Stats lit Compta.data sur les mêmes mois, et la rentabilité par activité
   reçoit la liste des mois → amortissement daté mois par mois, comme la Compta. La somme des deux activités = le bénéfice net de la Compta.
   Machine A (accessoires) 1 200 € / 2 ans achetée en janv. N−1 → 50 €/mois jusqu'en déc. N. Machine B (commune) 600 € / 1 an achetée en janv. N → 50 €/mois en N.
   Ventes : mars N−1 mastication 20 € (coût 8, SumUp) ; ce mois-ci accessoire 30 € (coût 10, espèces). Outillage 24 € ce mois-ci. */
function t51() {
  reset({ uvEquip: [{ id: 'a', name: 'Machine A', price: 1200, years: 2, buyDate: (y - 1) + '-01-15', category: 'accessoires' }, { id: 'b', name: 'Machine B', price: 600, years: 1, buyDate: y + '-01-01', category: 'commun' }] });
  sandbox.__mar = new Date(y - 1, 2, 10, 12).getTime();
  run(`Store.state.sales = [
         { id: 'm', ts: __mar, payment: 'sumup', total: 20, items: [{ kind: 'M', pId: 'x', vId: 'y', price: 20, qty: 1, cost: 8 }] },
         { id: 'n', ts: __now, payment: 'cash', total: 30, items: [{ kind: 'A', pId: 'zz', price: 30, qty: 1, cost: 10 }] }];
       Store.state.purchases = [{ id: 'f1', date: __day, supplierId: 's1', tax: 'TTC', lines: [{ id: 'l', cat: 'outillage', label: 'Outil test', qty: 1, price: 24 }] }];`);
  const nMonths = 12 + now.getMonth() - 2 + 1;   // de mars N−1 au mois courant
  const g = run(`Stats._moneyAgg('all')`);
  eq('51a tous les mois depuis la 1re vente (même sans vente)', g.months.length, nMonths);
  eq('51a amortissement daté sur la période', g.T.amort, 50 * nMonths + 50 * (now.getMonth() + 1));
  eq('51b activité : charges fixes = amortissement de la Compta', g.act.masti.fixed + g.act.acc.fixed, g.T.amort + g.T.uv);
  eq('51b activité : machine accessoires toute aux accessoires', g.act.acc.fixed >= 50 * nMonths, true);
  eq('51c somme des deux activités = bénéfice net de la Compta', g.act.masti.net + g.act.acc.net, g.T.net);
  eq('51c chiffre d\'affaires des activités = CA de la Compta', g.act.masti.ca + g.act.acc.ca, g.T.ca);
  eq('51d année dernière : mois de mars à décembre', run(`Stats._moneyAgg('lastyear').months.length`), 10);
  eq('51d année dernière : pas la vente de ce mois', run(`Stats._moneyAgg('lastyear').T.ca`), 20);
  eq('51e cette année : sorties = outillage + cotisations', run(`(t => Math.round(t.out * 100) / 100)(Stats._moneyAgg('year').T)`), Math.round((24 + 30 * 0.212) * 100) / 100);
  /* 50f Ventes : la période « année dernière » existe aussi pour l'onglet Ventes */
  run(`Stats.tab = 'sales'; Stats.salesKind = 'all'; Stats.salesPeriod = 'lastyear';`);
  eq('51f ventes de l\'année dernière', run(`Stats._salesAgg().nSales`), 1);
  /* 50g graphique mois par mois, année par année : une série par année, 12 mois */
  run(`Stats.salesPeriod = 'all'; Stats.salesMetric = 'ca';`);
  eq('51g une série par année', run(`(r => [r.length, r.map(x => x.data.length)])(Stats._yearSeries(Stats._salesAgg()))`), [2, [12, 12]]);
  eq('51g mars de l\'an dernier', run(`Stats._yearSeries(Stats._salesAgg()).find(x => x.label === String(${y - 1})).data[2]`), 20);
}


/* ══════════ 52. STATISTIQUES : PÉRIODES, FRAIS D'ENVOI (2026-12-12) ══════════
   Antho : pas assez de choix de périodes (et « Cette année » doublonnait « 12 derniers mois »), stats sur les frais d'envoi absentes. */
function t52() {
  reset({});
  sandbox.__old = new Date(y - 2, 5, 10, 12).getTime();
  sandbox.__prev = new Date(y - 1, 2, 10, 12).getTime();
  run(`Store.state.sales = [
    { id: 'a', ts: __old, payment: 'cash', total: 10, items: [] },
    { id: 'b', ts: __prev, payment: 'cash', total: 20, shippingCost: 6, shippingFeeCollected: 6, items: [{ kind: 'M', pId: 'x', vId: 'y', price: 20, qty: 1, cost: 8 }] },
    { id: 'c', ts: __now, payment: 'cash', total: 30, shippingCost: 8, shippingFeeCollected: 0, items: [] },
    { id: 'd', ts: __now, payment: 'cash', total: 40, items: [] }];`);
  const opts = run(`Stats._periodOpts().map(o => o.v)`);
  eq('52a options : année en cours, 3 et 6 mois, années passées, depuis le début', opts, ['year', 'm3', 'm6', 'y:' + (y - 1), 'y:' + (y - 2), 'all']);
  eq('52a plus de « 12 derniers mois »', opts.includes('12m'), false);
  eq('52b année précise : 12 mois', run(`Compta._months('y:${y - 1}').filter(k => k.startsWith('${y - 1}')).length`), 12);
  eq('52b année précise : ses ventes seulement', run(`Stats._moneyAgg('y:${y - 1}').T.ca`), 20);
  eq('52c 3 derniers mois = 3 mois', run(`Compta._months('m3').length`), Math.min(3, now.getMonth() + 1 + 12 + 12));
  run(`Stats.tab = 'sales'; Stats.salesKind = 'all'; Stats.salesPeriod = 'y:${y - 2}';`);
  eq('52d ventes d\'une année passée', run(`Stats._salesAgg().nSales`), 1);
  run(`Stats.salesPeriod = 'm3';`);
  eq('52d ventes des 3 derniers mois', run(`Stats._salesAgg().nSales`), 2);
  run(`Stats.salesPeriod = 'lastyear';`);
  eq('52d ancienne valeur « année dernière » toujours comprise', run(`Stats._salesAgg().nSales`), 1);
  const sh = run(`Stats._shipStats(Store.state.sales)`);
  eq('52e envois = commandes avec coût ou port', sh.nShipped, 2);
  eq('52e coût payé / port encaissé', [sh.cost, sh.collected], [14, 6]);
  eq('52e coût moyen', sh.avgCost, 7);
  eq('52e port facturé sur 1 envoi, solde −8', [sh.nCharged, sh.net], [1, -8]);
}

/* ---------- 53 : suivi Boxtal (2026-12-12) ---------- */
eq('53a référence choisie parmi les champs Boxtal', run(`Ship.boxtalPick([{ k: 'bw_note', v: 'avec espaces' }, { k: '_bw_shipping_order', v: 'ORD-123abc' }])`), 'ORD-123abc');
eq('53a aucune référence exploitable', run(`Ship.boxtalPick([{ k: 'x', v: 'a b' }])`), '');
const mr = 'https://www.mondialrelay.fr/suivi-de-colis?codeMarque=M1&numeroExpedition=78903332&language=FR';
eq('53b n° de colis → lien Mondial Relay', run(`Ship.colisUrl('78903332')`), mr);
eq('53b pas de lien pour une réf. Boxtal, vide ou autre', [run(`Ship.colisUrl('2612210110MONRX8UEFR')`), run(`Ship.colisUrl('')`), run(`Ship.colisUrl('7890"332')`)], ['', '', '']);
eq('53b saisie nettoyée ; lien collé → numéro', [run(`Ship.colisNum(' 7890 3332 ')`), run(`Ship.colisNum('https://www.mondialrelay.com/public/permanent/tracking.aspx?ens=X&exp=78903332&language=FR')`), run(`Ship.colisNum('${mr}')`)], ['78903332', '78903332', '78903332']);
eq('53b fiche : vente directe → champ + lien', [run(`Ventes._trackField({ id: 'x', boxtalRef: '78903332' }, '').includes('numeroExpedition=78903332')`), run(`Ventes._trackField({ id: 'x' }, '').includes('mondialrelay')`)], [true, false]);

/* ---------- 53c : vente directe → Boxtal (2026-12-27) ---------- */
{
  const r = run(`(() => {
    const cl0 = Store.state.clients, co0 = Store.state.consumables, can0 = WooCmd._can;
    WooCmd._can = () => true;
    Store.state.clients = [{ id: 'c1', name: 'Marie Le Goff', firstName: 'Marie', lastName: 'Le Goff', address: '1 rue du Port', postcode: '49000', city: 'Angers', country: '', phone: '', email: 'marie@exemple.test', dogs: [] }];
    Store.state.consumables = [{ id: 'k1', name: 'Carton M', qty: 5, dimL: 30, dimW: 20, dimH: 10 }];
    const s = { id: 'v1', customerName: 'marie le goff', delivery: 'livraison', channel: 'direct', items: [
      { kind: 'M', name: 'Sabot', label: 'Lot de 5', sku: 'SAB-5', qty: 10, pack: 5, packs: 2, price: 1.5 },
      { kind: 'A', name: 'Laisse', label: '', sku: 'LAI', qty: 1, price: 0, free: true },
      { kind: 'C', pId: 'k1', name: 'Carton M', qty: 1, price: 0 }] };
    const f = WooCmd.envoiChamps(s), b = WooCmd.envoiBody(s, f);
    const out = { f, manque: WooCmd.envoiManque(f), vente: b.vente, ville: b.ville, art: b.articles,
      pays: ['', 'France', 'belgique', 'CH', 'Quelque part'].map(p => WooCmd.envoiPays(p)),
      possible: [s, { ...s, wooOrder: '115' }, { ...s, channel: 'online' }, { ...s, cancelled: true }, { ...s, delivery: 'clickcollect' }].map(x => WooCmd.envoiPossible(x)),
      suivi: Ventes._trackId({ delivery: 'livraison', boxtalOrder: { id: 555, number: '555' } }), kind: Ventes._saleKind({ ...s, boxtalOrder: { id: 555 } }) };
    Store.state.clients = cl0; Store.state.consumables = co0; WooCmd._can = can0;
    return out;
  })()`);
  eq('53c adresse reprise de la fiche client', [r.f.prenom, r.f.nom, r.f.adresse, r.f.cp, r.f.pays], ['Marie', 'Le Goff', '1 rue du Port', '49000', 'FR']);
  eq('53c champ manquant signalé', r.manque, ['le téléphone']);
  eq('53c articles : lot = 1 pièce, cadeau à 0, sans consommable', [r.vente, r.ville, r.art], ['v1', 'Angers', [{ sku: 'SAB-5', nom: 'Sabot Lot de 5', qte: 2, total: 15 }, { sku: 'LAI', nom: 'Laisse', qte: 1, total: 0 }]]);
  eq('53c pays', r.pays, ['FR', 'FR', 'BE', 'CH', '']);
  eq('53c seulement une livraison directe non annulée', r.possible, [true, false, false, false, false]);
  eq('53c suivi par la commande créée, la vente reste directe', [r.suivi, r.kind], ['555', 'direct']);
}

/* ---------- 53 : lien vers la commande WooCommerce (2026-12-12) ---------- */
eq('53a lien admin de la commande', run(`WooCmd.adminUrl(1234)`), 'https://www.touffu-shop.com/wp-admin/post.php?post=1234&action=edit');
eq('53a pas de lien sans identifiant numérique', run(`WooCmd.adminUrl('')`), '');

/* ---------- 54 : vente saisie à la main + n° de commande → la commande du site complète la vente (2026-12-12) ---------- */
run(`Store.state.clients = [{ id: 'c9', name: 'Marc Durand', phone: '', email: 'marc@exemple.test', note: '', dogs: [] }];`);
sandbox.__o54 = { id: 115324, number: '115324', status: 'completed', total: 45.9, shipping_total: 5.9, coupons: [], boxtal: [{ k: '_bw_shipping_order', v: 'BX-777' }],
  billing: { first_name: 'Marc', last_name: 'Durand', email: 'marc@exemple.test', phone: '0611223344' }, shipping: { address_1: '8 rue Haute', postcode: '33000', city: 'Bordeaux' } };
let s54 = run(`(() => { const s = { id: 'v54', ts: 1, delivery: 'livraison', customerName: '', shippingChargedToCustomer: false, shippingFeeCollected: 0, items: [], total: 40 }; const d = WooCmd.applyToSale(s, __o54); return { s, d }; })()`);
eq('54a lien et identifiant de la commande', [s54.s.wooOrder, s54.s.wooId], ['115324', 115324]);
eq('54a client vide rempli (fiche retrouvée par email)', s54.s.customerName, 'Marc Durand');
eq('54a fiche client complétée', run(`[Store.state.clients.length, Store.state.clients[0].city, Store.state.clients[0].phone]`), [1, 'Bordeaux', '0611223344']);
eq('54b port payé par le client repris', [s54.s.shippingChargedToCustomer, s54.s.shippingFeeCollected], [true, 5.9]);
eq('54b réf. Boxtal reprise', s54.s.boxtalRef, 'BX-777');
eq('54b total et articles inchangés', [s54.s.total, s54.s.items.length], [40, 0]);
eq('54c résumé lisible', s54.d.length, 3);
s54 = run(`(() => { const s = { id: 'v55', ts: 1, delivery: 'retrait', customerName: 'Lucie', boxtalRef: 'MINE', discountCode: 'X', items: [], total: 10 }; const d = WooCmd.applyToSale(s, Object.assign({}, __o54, { coupons: ['NOEL'] })); return { s, d }; })()`);
eq('54d client, réf. et code déjà saisis gardés ; pas de port hors livraison', [s54.s.customerName, s54.s.boxtalRef, s54.s.discountCode, s54.s.shippingFeeCollected], ['Lucie', 'MINE', 'X', undefined]);
eq('54d rien à compléter', s54.d, []);

async function t54() {
  /* Ancienne Edge Function (action inconnue) → la commande est prise dans la table woo_commandes ; introuvable partout → notFound */
  run(`Store.sb = { functions: { invoke: async (n, o) => o.body.numero === '9' ? { data: null, error: { message: 'x', context: { json: async () => ({ ok: false, notFound: true }) } } } : { data: { ok: false, error: 'requête non reconnue' } } },
    from: () => ({ select: () => ({ or: (q) => ({ limit: async () => ({ data: /115324/.test(q) ? [{ data: { id: 115324, number: '115324' } }] : [] }) }) }) }) };`);
  eq('54e repli sur la table si la fonction ne connaît pas l\'action', (await run(`WooCmd.fetchOrder('#115324')`)).order.id, 115324);
  eq('54e commande introuvable', await run(`WooCmd.fetchOrder('9')`), { notFound: true });
  eq('54e numéro invalide', await run(`WooCmd.fetchOrder('12a')`), { error: 'numéro invalide' });
  run(`Store.sb = null;`);
}

/* ══════════ 55. RAPPROCHEMENT AUTOMATIQUE VENTES ↔ COMMANDES DU SITE (2026-12-12) ══════════ */
async function t55() {
reset();
eq('55a nom : casse, accents, ordre des mots', run(`WooCmd.sameName('MARTIN julie', 'Julie Martín')`), true);
eq('55a nom : petite faute de frappe', run(`WooCmd.sameName('Julie Martn', 'Julie Martin')`), true);
eq('55a nom : prénom seul', run(`WooCmd.sameName('Julie', 'Julie Martin')`), true);
eq('55a nom : autre client', run(`WooCmd.sameName('Julie Bernard', 'Julie Martin')`), false);
eq('55a nom : vide', run(`WooCmd.sameName('', 'Julie Martin')`), false);
/* Commande 62,50 € dont 5,90 € de port → articles 56,60 €. Vente saisie : 56,60 € (sans port), ou 62,50 € (port compris), ou 56,58 € (arrondi). */
const D0 = Date.parse('2026-12-05T10:00:00Z');
sandbox.__mo = [{ id: 900, number: '1100', status: 'completed', date: '2026-12-05T10:00:00Z', total: 62.5, shipping_total: 5.9, billing: { first_name: 'Julie', last_name: 'Martin' }, shipping: {}, items: [], coupons: [] }];
const sale55 = over => Object.assign({ id: 'x', ts: D0 + 86400000, channel: 'online', delivery: 'livraison', customerName: 'julie martin', total: 56.6, items: [], cancelled: false }, over);
const m55 = sales => { sandbox.__ms = sales; const r = run(`WooCmd.matchOrders(__mo, __ms)`); return { auto: r.auto.map(a => [a.o.id, a.s.id]), choose: r.choose.map(c => [c.o.id, c.list.map(s => s.id)]) }; };
eq('55b une seule vente : liée toute seule', m55([sale55({ id: 'a' })]), { auto: [[900, 'a']], choose: [] });
eq('55b montant port compris', m55([sale55({ id: 'a', total: 62.5 })]).auto, [[900, 'a']]);
eq('55b arrondi de 2 centimes toléré', m55([sale55({ id: 'a', total: 56.58 })]).auto, [[900, 'a']]);
eq('55b vente + port encaissé = total', m55([sale55({ id: 'a', total: 57.6, shippingFeeCollected: 4.9 })]).auto, [[900, 'a']]);
eq('55c montant différent : rien', m55([sale55({ id: 'a', total: 50 })]), { auto: [], choose: [] });
eq('55c vente saisie 11 jours après la commande : liée', m55([sale55({ id: 'a', ts: D0 + 11 * 86400000 })]).auto, [[900, 'a']]);
eq('55c vente saisie 31 jours après : rien', m55([sale55({ id: 'a', ts: D0 + 31 * 86400000 })]), { auto: [], choose: [] });
eq('55c vente 4 jours AVANT la commande : rien', m55([sale55({ id: 'a', ts: D0 - 4 * 86400000 })]), { auto: [], choose: [] });
eq('55c vente directe (pas en ligne) : rien', m55([sale55({ id: 'a', channel: 'direct', source: 'general' })]), { auto: [], choose: [] });
eq('55c vente annulée : rien', m55([sale55({ id: 'a', cancelled: true })]), { auto: [], choose: [] });
eq('55c vente déjà liée à une autre commande : ignorée', m55([sale55({ id: 'a', wooOrder: '1099', wooId: 899 })]), { auto: [], choose: [] });
eq('55c commande déjà liée à une vente : ignorée', m55([sale55({ id: 'a' }), sale55({ id: 'b', ts: D0, wooOrder: '1100', wooId: 900 })]), { auto: [], choose: [] });
eq('55d deux ventes possibles : au choix', m55([sale55({ id: 'a' }), sale55({ id: 'b', ts: D0 })]), { auto: [], choose: [[900, ['a', 'b']]] });
eq('55d vente sans nom : au choix, jamais toute seule', m55([sale55({ id: 'a', customerName: '' })]), { auto: [], choose: [[900, ['a']]] });
eq('55d nom trouvé + vente sans nom : la nommée est liée', m55([sale55({ id: 'a' }), sale55({ id: 'b', customerName: '' })]), { auto: [[900, 'a']], choose: [] });
sandbox.__mo.push(Object.assign({}, sandbox.__mo[0], { id: 901, number: '1101', date: '2026-12-06T10:00:00Z' }));
eq('55d une vente pour deux commandes identiques : au choix', m55([sale55({ id: 'a' })]), { auto: [], choose: [[900, ['a']], [901, ['a']]] });
sandbox.__mo.pop(); sandbox.__mo[0].status = 'refunded';
eq('55d commande remboursée : ignorée', m55([sale55({ id: 'a' })]), { auto: [], choose: [] });
sandbox.__mo[0].status = 'completed';

  /* Rapprochement de bout en bout : vente liée (n°, id, port), commande marquée traitée, panier en double retiré */
  reset();
  sandbox.__mo[0].status = 'processing'; sandbox.__mo[0].boxtal = [];
  run(`Store.state.sales = [{ id: 'a', ts: ${D0}, channel: 'online', delivery: 'livraison', customerName: 'Julie Martin', total: 56.6, items: [], cancelled: false }];
    Store.state.baskets = [WooCmd.toBasket(__mo[0]).rec];
    window.__upd = [];
    Store.sb = { from: () => ({ select: () => ({ order: () => ({ limit: async () => ({ data: [{ id: 900, status: 'processing', data: __mo[0] }] }) }) }),
      update: (v) => ({ eq: (k, id) => ({ eq: async () => { __upd.push(id); return {}; } }) }) }) };
    Store.session = { user: {} };`);
  const r = await run(`WooCmd.autoLink()`);
  eq('55e une vente rapprochée', r.linked, 1);
  eq('55e n° et id de commande posés, port repris', run(`[Store.state.sales[0].wooOrder, Store.state.sales[0].wooId, Store.state.sales[0].shippingFeeCollected]`), ['1100', 900, 5.9]);
  eq('55e commande marquée traitée (pas de nouveau panier)', run(`__upd`), [900]);
  eq('55e panier en double retiré', run(`Store.state.baskets.length`), 0);
  run(`Store.sb = null; Store.session = null;`);
}

/* ══════════ 56. STOCK PARTAGÉ CÔTÉ RELAIS SUPABASE (2026-12-15) : la commande du site corrige tout de suite l'unité et les lots ══════════ */
async function t56() {
  const P = await import(path.join(__dirname, '..', 'supabase', 'functions', 'woo-commandes', 'partage.ts'));
  const stockM = [
    { id: 'sab', variants: [
      { id: 'u', sku: 'sabot', lots: [] },
      { id: 'l2', sku: 'SABOT-LOT2', virtual: true, parentId: 'u', packQty: 2 },
      { id: 'l5', sku: 'SABOT-LOT5', virtual: true, parentId: 'u', packQty: 5 }] },
    // lot de 3 avec SON stock (conditionné à part) : pas une famille
    { id: 'ore', variants: [{ id: 'o', sku: 'ORE' }, { id: 'o3', sku: 'ORE-LOT3', parentId: 'o', packQty: 3 }] }];
  const fam = P.familles(stockM, []);
  eq('56a seule la famille à stock commun est retenue', [...fam.byKey.values()].map(l => l.map(m => m.sku + '×' + m.n)), [['SABOT×1', 'SABOT-LOT2×2', 'SABOT-LOT5×5']]);
  eq('56a produit exclu du site ignoré', P.familles(stockM, ['sabot-lot2', 'sabot-lot5']).byKey.size, 0);
  eq('56b SKU touchés par une commande', P.skusTouches([{ sku: 'sabot-lot5', qty: 1 }, { sku: 'ORE-LOT3', qty: 1 }], fam), ['SABOT', 'SABOT-LOT2', 'SABOT-LOT5']);
  // Site cohérent avant : 12 / 6 / 2. Commande d'un lot de 5 : le site a déjà retiré le lot de 5 (2 → 1).
  let site = new Map([['SABOT', 12], ['SABOT-LOT2', 6], ['SABOT-LOT5', 1]]);
  eq('56c lot de 5 commandé : 7 pièces, unité, lot de 2 et lot de 5 recalculés', P.ajustements([{ sku: 'SABOT-LOT5', qty: 1 }], -1, fam, site), [{ sku: 'SABOT', stock: 7 }, { sku: 'SABOT-LOT2', stock: 3 }, { sku: 'SABOT-LOT5', stock: 1 }]);
  // 3 unités + 1 lot de 2 : le site a retiré 3 unités (12 → 9) et 1 lot de 2 (6 → 5) → 12 − 5 = 7 pièces
  site = new Map([['SABOT', 9], ['SABOT-LOT2', 5], ['SABOT-LOT5', 2]]);
  eq('56c unités et lot dans la même commande', P.ajustements([{ sku: 'SABOT', qty: 3 }, { sku: 'SABOT-LOT2', qty: 1 }], -1, fam, site), [{ sku: 'SABOT', stock: 7 }, { sku: 'SABOT-LOT2', stock: 3 }, { sku: 'SABOT-LOT5', stock: 1 }]);
  // Annulation du lot de 5 : le site l'a remis (1 → 2), on rend les 5 pièces à l'unité (7 → 12)
  site = new Map([['SABOT', 7], ['SABOT-LOT2', 3], ['SABOT-LOT5', 2]]);
  eq('56d commande annulée : pièces rendues à toute la famille', P.ajustements([{ sku: 'SABOT-LOT5', qty: 1 }], 1, fam, site), [{ sku: 'SABOT', stock: 12 }, { sku: 'SABOT-LOT2', stock: 6 }, { sku: 'SABOT-LOT5', stock: 2 }]);
  // Unité absente du site : estimation prudente par les lots (lot de 2 : 6 → 12 pièces), jamais de stock négatif
  site = new Map([['SABOT', null], ['SABOT-LOT2', 6], ['SABOT-LOT5', 1]]);
  eq('56e sans unité sur le site : estimation par les lots', P.ajustements([{ sku: 'SABOT-LOT5', qty: 1 }], -1, fam, site), [{ sku: 'SABOT-LOT2', stock: 3 }, { sku: 'SABOT-LOT5', stock: 1 }]);
  eq('56e jamais négatif', P.ajustements([{ sku: 'SABOT-LOT5', qty: 3 }], -1, fam, new Map([['SABOT', 4]])), [{ sku: 'SABOT', stock: 0 }]);
  eq('56e produit sans stock commun : rien', P.ajustements([{ sku: 'ORE-LOT3', qty: 1 }], -1, fam, new Map([['ORE', 9]])), []);
  eq('56f passages de statut', [P.sensDuPassage(null, 'processing'), P.sensDuPassage('pending', 'on-hold'), P.sensDuPassage('processing', 'completed'), P.sensDuPassage('processing', 'cancelled'), P.sensDuPassage('pending', 'cancelled'), P.sensDuPassage(null, 'completed')], [-1, -1, 0, 1, 0, 0]);
}

/* ══════════ 57. PROMOTIONS PLANIFIÉES SUR LE SITE (2026-12-15) : prix promo au centime, une promo à la fois par article ══════════ */
async function t57() {
  const P = await import(path.join(__dirname, '..', 'supabase', 'functions', 'woo-commandes', 'promo.ts'));
  reset();
  // Prix promo au centime : 9,90 € − 20 % = 7,92 € ; 4,50 € − 15 % = 3,825 → 3,83 € ; 0,99 € − 50 % = 0,495 → 0,50 €
  eq('57a prix promo arrondi au centime', [P.prixPromo(9.9, 20), P.prixPromo(4.5, 15), P.prixPromo(0.99, 50), P.prixPromo(12, 10)], [7.92, 3.83, 0.5, 10.8]);
  eq('57a remise impossible → 0 (rien envoyé)', [P.prixPromo(9.9, 0), P.prixPromo(9.9, 100), P.prixPromo(0, 20), P.prixPromo('x', 20)], [0, 0, 0, 0]);
  const grid = []; for (let c = 1; c <= 3000; c += 37) for (const pct of [5, 10, 15, 20, 25, 30, 33, 50]) grid.push([c / 100, pct]);
  sandbox.__grid = grid;
  eq('57a appli et relais calculent le même prix', run(`__grid.map(g => Promos.prixPromo(g[0], g[1]))`), grid.map(g => P.prixPromo(g[0], g[1])));
  // Deux semaines qui se suivent sur l'article 1 : A (21→27/12, articles 1 et 2) puis B (28/12→03/01, articles 1 et 3) ; C annulée
  const L = (id, sale, parent = 0) => ({ id, parent, sku: 'S' + id, regular: 10, sale });
  const promos = [
    { id: 'A', name: 'Semaine du Bœuf', pct: 20, from: '2026-12-21', to: '2026-12-27', lines: [L(1, 8), L(2, 8, 50)] },
    { id: 'B', name: 'Spécial seniors', pct: 10, from: '2026-12-28', to: '2027-01-03', lines: [L(1, 9), L(3, 9)] },
    { id: 'C', name: 'Annulée', pct: 50, from: '2026-12-20', to: '2026-12-31', cancelled: true, lines: [L(1, 5)] }];
  const pick = m => [...m.entries()].map(([id, v]) => id + ':' + v.promo).sort();
  eq('57b avant et pendant A : A sur 1 et 2, B attend sur 1, B déjà posée sur 3', pick(P.plan(promos, '2026-12-16')), ['1:A', '2:A', '3:B']);
  eq('57b A finie : B prend le relais sur 1', pick(P.plan(promos, '2026-12-28')), ['1:B', '3:B']);
  eq('57b tout fini : plus rien à poser', pick(P.plan(promos, '2027-01-04')), []);
  sandbox.__pr = promos;
  eq('57b appli = relais (même choix de promo)', run(`[...Promos.plan(__pr, '2026-12-16').entries()].map(([id, v]) => id + ':' + v.promo).sort()`), pick(P.plan(promos, '2026-12-16')));
  // Chevauchement : une promo du 26 au 29/12 sur les articles 2 et 4 → l'article 2 est déjà pris par A
  const cand = { id: 'D', from: '2026-12-26', to: '2026-12-29', lines: [L(2, 7), L(4, 7)] };
  eq('57c article déjà pris sur ces dates', [...P.chevauchements(promos, cand).entries()], [[2, 'Semaine du Bœuf']]);
  sandbox.__cand = cand;
  eq('57c appli = relais (chevauchement)', run(`[...Promos.overlaps(__pr, __cand).entries()]`), [[2, 'Semaine du Bœuf']]);
  eq('57c pas de chevauchement après la fin', P.chevauchements(promos, { ...cand, from: '2027-01-04', to: '2027-01-10' }).size, 0);
  // Écritures : 1 déjà bon sur le site, 2 à poser, 5 retiré (le site affiche encore NOTRE prix), 6 retiré mais promo faite à la main → on n'y touche pas
  const voulu = P.plan(promos, '2026-12-16');
  const site = new Map([[1, { sale: '8.00', from: '2026-12-21T00:00:00', to: '2026-12-27T23:59:59' }], [2, { sale: '', from: '', to: '' }], [3, { sale: '', from: '', to: '' }],
    [5, { sale: '6.50', from: '2026-12-01T00:00:00', to: '2026-12-31T23:59:59' }], [6, { sale: '4.00', from: '', to: '' }]]);
  const w = P.ecritures(voulu, site, [{ id: 5, parent: 0, sale: 6.5 }, { id: 6, parent: 0, sale: 5 }, { id: 1, parent: 0, sale: 8 }]);
  eq('57d prix posés avec leurs dates (journée entière)', w.poser, [
    { id: 2, parent: 50, sale_price: '8.00', date_on_sale_from: '2026-12-21T00:00:00', date_on_sale_to: '2026-12-27T23:59:59' },
    { id: 3, parent: 0, sale_price: '9.00', date_on_sale_from: '2026-12-28T00:00:00', date_on_sale_to: '2027-01-03T23:59:59' }]);
  eq('57d article déjà à jour : rien à écrire', w.pareil, 1);
  eq('57d retrait : seulement si le site affiche encore notre prix promo', w.effacer, [{ id: 5, parent: 0 }]);
  // Pastille du thème (2026-12-15) : promo avec un label → 3 métadonnées sur le produit parent (ou le produit simple), effacées à l'annulation
  const promosP = [
    { id: 'A', name: 'Semaine du Bœuf', label: ' Semaine du Bœuf ', pct: 20, from: '2026-12-14', to: '2026-12-20', lines: [L(1, 8), L(2, 8, 50), L(7, 8, 50)] },
    { id: 'B', name: 'Ponctuelle', pct: 30, from: '2026-12-14', to: '2026-12-31', lines: [L(3, 7, 60)] },
    { id: 'E', name: 'Seniors', label: 'Spécial seniors', pct: 15, from: '2026-12-21', to: '2026-12-27', lines: [L(1, 8.5), L(4, 8.5, 60), L(8, 8, 70)] },
    { id: 'X', name: 'Annulée', label: 'Vieux label', pct: 50, from: '2026-12-10', to: '2026-12-31', cancelled: true, lines: [L(9, 5, 90)] },
    { id: 'Z', name: 'Finie il y a longtemps', label: 'Ancienne', pct: 10, from: '2026-11-01', to: '2026-11-07', lines: [L(11, 5, 110)] }];
  const vP = P.plan(promosP, '2026-12-15');
  const past = P.pastilles(promosP, vP, '2026-12-15');
  eq('57j pastille : sur le parent des variantes et sur le produit simple, label nettoyé, % entier, date de fin', [...past.entries()].sort((a, b) => a[0] - b[0]),
    [[1, { label: 'Semaine du Bœuf', pct: '20', until: '2026-12-20' }], [50, { label: 'Semaine du Bœuf', pct: '20', until: '2026-12-20' }], [70, { label: 'Spécial seniors', pct: '15', until: '2026-12-27' }]]);
  eq('57j produit 60 : la promo en cours (sans label) gagne sur la suivante (avec label) → pas de pastille', past.has(60), false);
  eq('57j produits suivis : en cours, à venir, annulées ou finies depuis moins de 7 jours', [...P.produitsSuivis(promosP, '2026-12-15')].sort((a, b) => a - b), [1, 50, 60, 70, 90]);
  const siteP = new Map([[1, { label: 'Semaine du Bœuf', pct: '20', until: '2026-12-20' }], [50, { label: '', pct: '', until: '' }], [60, { label: 'Spécial seniors', pct: '15', until: '2026-12-27' }],
    [90, { label: 'Vieux label', pct: '50', until: '2026-12-31' }], [95, { label: '', pct: '', until: '' }]]);
  const wP = P.ecrituresPastilles(past, siteP);
  eq('57k pastilles à poser (déjà à jour = rien ; produit absent du site = rien)', wP.poser, [{ id: 50, meta_data: [
    { key: '_touffu_promo_label', value: 'Semaine du Bœuf' }, { key: '_touffu_promo_pct', value: '20' }, { key: '_touffu_promo_until', value: '2026-12-20' }] }]);
  eq('57k pastilles effacées (promo annulée ou plus de label), métadonnées vides laissées telles quelles', wP.effacer, [{ id: 60, meta_data: [
    { key: '_touffu_promo_label', value: '' }, { key: '_touffu_promo_pct', value: '' }, { key: '_touffu_promo_until', value: '' }] }, { id: 90, meta_data: [
    { key: '_touffu_promo_label', value: '' }, { key: '_touffu_promo_pct', value: '' }, { key: '_touffu_promo_until', value: '' }] }]);
  eq('57k lecture des métadonnées d’un produit du site', P.pastilleDuSite([{ key: '_touffu_promo_label', value: 'Semaine' }, { key: '_touffu_promo_pct', value: 20 }, { key: 'autre', value: 'x' }]), { label: 'Semaine', pct: '20', until: '' });
  eq('57e date du jour en heure française (le réveil tourne en UTC)', [P.aujourdhui(new Date('2026-12-27T23:30:00Z')), P.aujourdhui(new Date('2026-06-30T21:59:00Z'))], ['2026-12-28', '2026-06-30']);
  // Semaines rapides (mardi 15/12/2026)
  eq('57f semaine prochaine = lundi → dimanche', run(`Promos.week('2026-12-15', 1)`), { from: '2026-12-21', to: '2026-12-27' });
  eq('57f cette semaine = aujourd’hui → dimanche', run(`Promos.week('2026-12-15', 0)`), { from: '2026-12-15', to: '2026-12-20' });
  // Ciblage par catégories du site : même groupe = OU, groupes différents = ET, sous-catégories comprises, panier sur mesure seulement si visé exprès
  sandbox.__cat = {
    cats: [{ id: 28, name: 'Mastication', parent: 0 }, { id: 29, name: 'Type de viande', parent: 28 }, { id: 30, name: 'Bœuf', parent: 29 }, { id: 43, name: 'Agneau', parent: 29 },
      { id: 462, name: 'Resistance', parent: 0 }, { id: 466, name: 'Très Forte', parent: 462 }, { id: 463, name: 'Faible', parent: 462 },
      { id: 58, name: 'Accessoires', parent: 0 }, { id: 436, name: 'Longes', parent: 58 }, { id: 52, name: 'Les Paniers', parent: 0 }, { id: 54, name: 'Panier personnalisé', parent: 52 }],
    items: [{ id: 1, parent: 0, name: 'Joue de bœuf', regular: 8.5, cats: [30, 466] }, { id: 2, parent: 0, name: 'Trachée de bœuf', regular: 4, cats: [30, 463] },
      { id: 3, parent: 0, name: 'Nerf d’agneau', regular: 2, cats: [43, 466] }, { id: 4, parent: 9, name: 'Longe — 15 m', regular: 25, cats: [58, 436] },
      { id: 5, parent: 8, name: 'Panier sur mesure — 30 €', regular: 30, cats: [58, 54] }, { id: 6, parent: 0, name: 'Sans prix', regular: 0, cats: [30] }]
  };
  run(`Promos._cat = { cats: __cat.cats, byId: new Map(__cat.cats.map(c => [c.id, c])) }; Promos._cat.items = __cat.items.map(i => ({ ...i, panier: Promos._isPanier(i.cats) }));`);
  const ids = d => { sandbox.__d = Object.assign({ cats: [], extra: [], off: [] }, d); return run(`Promos.target(__d).map(i => i.id)`); };
  eq('57g Bœuf ou Agneau', ids({ cats: [30, 43] }), [1, 2, 3]);
  eq('57g Bœuf et Très Forte (gros masticateurs)', ids({ cats: [30, 466] }), [1]);
  eq('57g « Tout type de viande » comprend les sous-catégories', ids({ cats: [29] }), [1, 2, 3]);
  eq('57g accessoires : le panier sur mesure n’est pas pris par « Tout accessoires »', ids({ cats: [58] }), [4]);
  eq('57g panier sur mesure visé exprès : par sa catégorie ou ajouté à la main', [ids({ cats: [54] }), ids({ cats: [52] }), ids({ cats: [436], extra: [8] })], [[5], [5], [4, 5]]);
  eq('57g produit ajouté à la main en plus', ids({ cats: [466], extra: [9] }), [1, 3, 4]);
  sandbox.__d = { pct: 20, from: '2026-12-21', to: '2026-12-27', cats: [30], extra: [], off: [2] };
  eq('57h aperçu : prix promo et article décoché', run(`Promos.rows(__d).map(r => [r.id, r.sale, r.on])`), [[1, 6.8, true], [2, 3.2, false]]);
  // Bilan : ventes du site (n° de commande) pendant la promo, sur ses SKU
  run(`Store.state.sales = [
    { id: 'a', ts: new Date('2026-12-22T10:00:00').getTime(), wooOrder: '1201', items: [{ sku: 's1', price: 8, qty: 2 }, { sku: 'AUTRE', price: 5, qty: 1 }] },
    { id: 'b', ts: new Date('2026-12-23T10:00:00').getTime(), items: [{ sku: 'S1', price: 8, qty: 1 }] },
    { id: 'c', ts: new Date('2026-12-28T10:00:00').getTime(), wooOrder: '1202', items: [{ sku: 'S2', price: 8, qty: 1 }] },
    { id: 'd', ts: new Date('2026-12-24T10:00:00').getTime(), wooOrder: '1203', cancelled: true, items: [{ sku: 'S2', price: 8, qty: 1 }] }];`);
  sandbox.__pA = promos[0];
  eq('57i bilan : seulement les commandes du site, pendant la promo, sur ses articles', run(`Promos.bilan(__pA)`), { qty: 2, ca: 16, orders: 1 });
}

/* ══════════ 58. NOTIFICATIONS DU TÉLÉPHONE ET DE L'ORDINATEUR (Web Push, 2026-12-15) : qui est prévenu, et de quoi ══════════ */
async function t58() {
  const N = await import(path.join(__dirname, '..', 'supabase', 'functions', 'woo-commandes', 'notif.ts'));
  const subs = [
    { endpoint: 'https://p/antho-tel', email: 'antho@x.fr', role: 'admin', membre: 'antho@x.fr', prefs: {} },
    { endpoint: 'https://p/antho-pc', email: 'antho@x.fr', role: 'admin', membre: 'antho@x.fr', prefs: { taches: false } },
    { endpoint: 'https://p/lea', email: 'equipe@x.fr', role: 'team', membre: 'm_lea', prefs: {} },      // compte partagé, Léa sur ce téléphone
    { endpoint: 'https://p/tom', email: 'equipe@x.fr', role: 'team', membre: 'm_tom', prefs: { etiquettes: false } },
    { endpoint: 'https://p/visite', email: 'v@x.fr', role: 'viewer', membre: '', prefs: {} },
    { endpoint: 'https://p/vieux', email: 'antho@x.fr', role: '', membre: '', prefs: { commandes: false } }];   // sans rôle = admin
  const eps = c => N.destinataires(subs, c).map(a => a.endpoint.split('/').pop());
  eq('58a commande du site : seulement les appareils admin qui la veulent', eps({ type: 'commandes', roles: ['admin'] }), ['antho-tel', 'antho-pc']);
  eq('58a commande : jamais l’équipe, même visée', eps({ type: 'commandes', tous: true }), ['antho-tel', 'antho-pc']);
  eq('58b demande d’étiquettes de Léa → admin, pas son propre téléphone', eps({ type: 'etiquettes', roles: ['admin'], sauf: { membre: 'm_lea', endpoint: 'https://p/lea' } }), ['antho-tel', 'antho-pc', 'vieux']);
  eq('58c tâche confiée à Tom (compte partagé) : son téléphone seulement', eps({ type: 'taches', membres: ['m_tom'], sauf: { membre: 'antho@x.fr' } }), ['tom']);
  eq('58c tâche confiée à Antho : appareils où il est choisi ou reconnu par son email, sauf préférence « non »', eps({ type: 'taches', membres: ['ANTHO@x.fr'], sauf: { membre: 'm_lea' } }), ['antho-tel', 'vieux']);
  eq('58d tâche pour toute l’équipe : tout le monde sauf l’auteur et le compte visite', eps({ type: 'taches', tous: true, sauf: { membre: 'm_tom', endpoint: 'https://p/tom' } }), ['antho-tel', 'lea', 'vieux']);
  eq('58d étiquettes faites pour Tom qui les a coupées : rien', eps({ type: 'etiquettes', membres: ['m_tom'] }), []);
  const o = { id: 812, number: '1290', status: 'processing', total: 42.5, billing: { first_name: 'Marie', last_name: 'Dupont', city: 'Lyon' }, shipping: { city: 'Meaux' }, items: [{ qty: 2 }, { qty: 1 }] };
  eq('58e message de nouvelle commande', N.messageCommande(o, -1), { type: 'commandes', titre: 'Nouvelle commande · 42,50 €', texte: 'Marie Dupont (Meaux) · n° 1290 · 3 articles', url: '#/paniers', tag: 'woo-812' });
  eq('58e virement en attente / annulation', [N.messageCommande({ ...o, status: 'on-hold', items: [{ qty: 1 }], shipping: {} }, -1).texte, N.messageCommande(o, 1).titre],
    ['Marie Dupont (Lyon) · n° 1290 · 1 article · paiement en attente', 'Commande annulée sur le site']);
  eq('58f message de l’appli borné : type connu, route interne seulement', [N.messageAppli({ type: 'taches', titre: '  Nouvelle  tâche ', url: 'https://pirate' }), N.messageAppli({ type: 'commandes', titre: 'x' }), N.messageAppli({ type: 'etiquettes', titre: '' })],
    [{ type: 'taches', titre: 'Nouvelle tâche', texte: '', url: '#/', tag: 'taches' }, null, null]);
  // Côté appli : qui prévenir pour une action de l'équipe
  reset();
  run(`Store.session = { user: { email: 'antho@x.fr' } }; Store.state.team = { members: [{ id: 'antho@x.fr', email: 'antho@x.fr', name: 'Antho', role: 'admin' }, { id: 'm_lea', email: 'equipe@x.fr', name: 'Léa', role: 'team' }] };
    Store.state.stockM = [{ id: 'p1', name: 'Trachée de bœuf', variants: [] }];`);
  const pm = (k, x) => { sandbox.__x = x; return run(`Equipe.pushMsg('${k}', __x)`); };
  eq('58g tâche confiée à Léa', pm('todo', { id: 't1', title: 'Conditionner', by: 'antho@x.fr', to: 'm_lea', due: '2026-12-20' }),
    { type: 'taches', tous: false, membres: ['m_lea'], titre: 'Nouvelle tâche : Conditionner', texte: 'Antho te l’a confiée · pour le 20/12/2026', url: '#/equipe/taches', tag: 'todo-t1' });
  eq('58g tâche pour moi-même : personne', pm('todo', { id: 't2', title: 'x', by: 'antho@x.fr', to: 'antho@x.fr' }), null);
  eq('58g tâche de Léa terminée par Antho → Léa', pm('tododone', { id: 't3', title: 'Peser', by: 'm_lea', to: 'antho@x.fr' }).membres, ['m_lea']);
  eq('58g niveau dans le titre de l’alerte', [pm('todo', { id: 't4', title: 'Peser', by: 'antho@x.fr', to: 'm_lea', prio: 'urgent' }).titre, pm('todo', { id: 't4', title: 'Peser', by: 'antho@x.fr', to: 'm_lea', prio: 'high' }).titre], ['Tâche urgente : Peser', 'Tâche importante : Peser']);
  run(`__sent = []; __oldNotify = Push.notify; Push.notify = m => { if (m) __sent.push(m.titre + ' | ' + m.membres.join() + ' | ' + m.texte); }; App.rerender = () => {};
    Store.state.todos = [{ id: 'p1', ts: 1, title: 'Peser', by: 'antho@x.fr', to: 'm_lea', status: 'todo' }, { id: 'p2', ts: 1, title: 'Moi', by: 'antho@x.fr', to: 'antho@x.fr', status: 'todo' }];
    Todo.setPrio('p1', 'high'); Todo.setPrio('p1', 'urgent'); Todo.setPrio('p1', 'urgent'); Todo.setPrio('p2', 'urgent')`);
  eq('58g passer une tâche de Léa en urgent la prévient une seule fois ; pour moi-même : personne', run(`__sent`), ['Tâche urgente : Peser | m_lea | Passée en urgent par Antho']);
  run(`Todo.setPrio('p1', '')`);
  eq('58g retour à normal : le niveau disparaît, la modification est signée', run(`[Todo.prio(Todo.get('p1')), Todo.get('p1').updBy]`), ['', 'antho@x.fr']);
  run(`Push.notify = __oldNotify; Store.state.todos = []`);
  eq('58h étiquettes faites pour Léa', pm('labdone', { id: 'r1', by: 'm_lea', productId: 'p1', lot: 'A12', lines: [{ label: '100 g', qty: 30 }] }).texte, '30 × 100 g · Trachée de bœuf · lot A12 · par Antho');
}

/* ══════════ 59. COMMANDE « TERMINÉE » EN DIFFÉRÉ HORS DES HEURES D'OUVERTURE (2026-12-16) ══════════ */
async function t59() {
  const D = await import(path.join(__dirname, '..', 'supabase', 'functions', 'woo-commandes', 'differe.ts'));
  const r = D.regles(undefined);
  const q = s => { const a = D.quand(new Date(s), r); return a && a.toISOString(); };
  eq('59a réglage par défaut : lun.-sam., 8 h - 17 h', r, { actif: true, debut: 8, fin: 17, jours: [1, 2, 3, 4, 5, 6] });
  eq('59a réglage borné (début après fin, jours vides)', D.regles({ debut: 18, fin: 9, jours: [] }), r);
  eq('59b mercredi 11 h (Paris) : tout de suite', q('2026-12-16T10:00:00Z'), null);
  eq('59b mercredi 16 h 59 : tout de suite', q('2026-12-16T15:59:00Z'), null);
  eq('59c mercredi 17 h : jeudi 8 h', q('2026-12-16T16:00:00Z'), '2026-12-17T07:00:00.000Z');
  eq('59c mercredi 23 h : jeudi 8 h', q('2026-12-16T22:00:00Z'), '2026-12-17T07:00:00.000Z');
  eq('59c jeudi 1 h du matin : jeudi 8 h', q('2026-12-17T00:00:00Z'), '2026-12-17T07:00:00.000Z');
  eq('59d dimanche midi : lundi 8 h', q('2026-12-20T11:00:00Z'), '2026-12-21T07:00:00.000Z');
  eq('59d samedi 23 h 30 : lundi 8 h (dimanche fermé)', q('2026-12-19T22:30:00Z'), '2026-12-21T07:00:00.000Z');
  eq('59e passage à l\'heure d\'été : lundi 8 h = 6 h UTC', q('2026-03-28T21:00:00Z'), '2026-03-30T06:00:00.000Z');
  eq('59e retour à l\'heure d\'hiver : lundi 8 h = 7 h UTC', q('2026-10-24T21:00:00Z'), '2026-10-26T07:00:00.000Z');
  eq('59f différé coupé : toujours tout de suite', D.quand(new Date('2026-12-20T11:00:00Z'), D.regles({ actif: false })), null);
  eq('59f samedi fermé aussi : vendredi 20 h → lundi 8 h', D.quand(new Date('2026-12-18T19:00:00Z'), D.regles({ jours: [1, 2, 3, 4, 5] })).toISOString(), '2026-12-21T07:00:00.000Z');
  // L'appli annonce la même heure que le relais
  reset();
  const cas = ['2026-12-16T10:00:00Z', '2026-12-16T16:00:00Z', '2026-12-20T11:00:00Z', '2026-12-19T22:30:00Z', '2026-03-28T21:00:00Z', '2026-10-24T21:00:00Z', '2026-12-17T00:00:00Z'];
  eq('59g appli = relais', cas.map(c => run(`(a => a && a.toISOString())(WooCmd.differeA(new Date('${c}')))`)), cas.map(q));
  eq('59g annonce lisible', [run(`WooCmd.quandTxt('2026-12-21T07:00:00Z', new Date('2026-12-20T11:00:00Z'))`), run(`WooCmd.quandTxt('2026-12-21T07:00:00Z', new Date('2026-12-19T22:30:00Z'))`), run(`WooCmd.quandTxt('2026-12-17T07:00:00Z', new Date('2026-12-17T00:00:00Z'))`)],
    ['demain à 8 h', 'lundi à 8 h', 'aujourd\'hui à 8 h']);
  eq('59g plage lisible', [run(`WooCmd.plageTxt()`), run(`WooCmd.plageTxt({ debut: 9, fin: 18, jours: [1, 3, 5] })`)], ['du lundi au samedi, 8 h - 17 h', 'lun. mer. ven., 9 h - 18 h']);
}

/* ══════════ 60. TABLEAU DE BORD : PÉRIODE DU CHIFFRE D'AFFAIRES (2026-12-16) ══════════
   Antho : « c'est quoi la différence entre cette année et 12 derniers mois ? il faudrait pouvoir choisir 6 derniers mois, ce mois-ci ou autre ».
   Stats.dashPeriod(période, aujourd'hui, 1re vente) : bornes, maille de la courbe, période de comparaison (même durée juste avant). */
function t60() {
  reset();
  const now = new Date(2026, 11, 16, 15, 0);   // mercredi 16 décembre 2026
  const P = (per, first) => { sandbox.__per = per; sandbox.__nw = now.getTime(); sandbox.__first = first || 0; return run(`Stats.dashPeriod(__per, __nw, __first)`); };
  const d = (y, m, j) => new Date(y, m, j).getTime(), e = (y, m, j) => new Date(y, m, j, 23, 59, 59, 999).getTime();
  let r = P('month');
  eq('60a ce mois-ci : 1er → 16 déc., par jour', [r.from, r.to, r.gran, r.buckets.length, r.buckets[0].label, r.buckets[15].label], [d(2026, 11, 1), e(2026, 11, 16), 'day', 16, '1', '16']);
  eq('60a comparé au 1er → 16 novembre', [r.cmp.from, r.cmp.to, r.months], [d(2026, 10, 1), e(2026, 10, 16), 1]);
  r = P('m3');
  eq('60b 3 derniers mois : 1er oct. → 16 déc., par semaine (du lundi)', [r.from, r.gran, r.months, r.buckets[0].from, r.buckets[1].from, r.buckets[r.buckets.length - 1].to], [d(2026, 9, 1), 'week', 3, d(2026, 9, 1), d(2026, 9, 5), e(2026, 11, 16)]);
  eq('60b comparé au 1er juil. → 16 sept.', [r.cmp.from, r.cmp.to], [d(2026, 6, 1), e(2026, 8, 16)]);
  r = P('m6');
  eq('60c 6 derniers mois : juil. → déc., par mois', [r.from, r.gran, r.months, r.buckets.map(b => b.label)], [d(2026, 6, 1), 'month', 6, ['juil', 'août', 'sept', 'oct', 'nov', 'déc']]);
  r = P('12m');
  eq('60d 12 derniers mois en décembre = janv. → déc.', [r.from, r.buckets.length, r.cmp.from, r.cmp.to], [d(2026, 0, 1), 12, d(2025, 0, 1), e(2025, 11, 16)]);
  sandbox.__nw2 = new Date(2026, 2, 10).getTime();
  const r12 = run(`Stats.dashPeriod('12m', __nw2)`), ry = run(`Stats.dashPeriod('year', __nw2)`);
  eq('60d en mars : 12 mois = avr. 25 → mars 26, cette année = janv. → 10 mars par semaine', [r12.buckets.length, r12.buckets[0].label, r12.buckets[11].label, ry.gran, ry.buckets.length], [12, 'avr 25', 'mars 26', 'week', 11]);
  r = P('year');
  eq('60e cette année : 1er janv. → aujourd\'hui, comparé au 1er janv. → 16 déc. 2025', [r.from, r.to, r.months, r.cmp.from, r.cmp.to], [d(2026, 0, 1), e(2026, 11, 16), 12, d(2025, 0, 1), e(2025, 11, 16)]);
  r = P('lastyear');
  eq('60f année dernière : 2025 entière, comparée à 2024', [r.per, r.from, r.to, r.buckets.length, r.cmp.from, r.cmp.to], ['y:2025', d(2025, 0, 1), d(2026, 0, 1) - 1, 12, d(2024, 0, 1), d(2025, 0, 1) - 1]);
  eq('60f « y:2026 » = cette année', P('y:2026').per, 'year');
  r = P('all', new Date(2025, 4, 20).getTime());
  eq('60g depuis le début : mai 2025 → déc. 2026, sans comparaison', [r.from, r.months, r.buckets.length, r.cmp], [d(2025, 4, 1), 20, 20, null]);
  r = P('c:2026-12-10:2026-11-26');
  eq('60h dates au choix (dans le désordre) : 26 nov. → 10 déc., par jour, comparé aux 15 jours d\'avant', [r.from, r.to, r.gran, r.buckets.length, r.cmp.from, r.cmp.to], [d(2026, 10, 26), e(2026, 11, 10), 'day', 15, d(2026, 10, 11), d(2026, 10, 26) - 1]);
  eq('60h valeur inconnue → cette année', P('n\'importe quoi').per, 'year');
}

/* ══════════ 61. SKU INTROUVABLES SUR LE SITE : RAISON PROBABLE (2026-12-16) ══════════
   Après « Forcer la mise à jour du stock », chaque SKU que le site ne connaît pas reçoit sa raison, en comparant avec les produits publiés du site. */
async function t61() {
  reset();
  run(`Store.state.catalogM = []; Store.state.catalogA = [];
    Store.state.stockM = [
      { id: 'bo', name: "Boudin d'agneau", meatType: 'Agneau', variants: [{ id: 'b1', mode: 'piece', value: 1, sku: 'BOUDIN-AGN', lots: [{ id: 'x', qtyGeneral: 3, qtyEvent: 0 }] }] },
      { id: 'or', name: 'Oreille de cerf poils', meatType: 'Cerf', variants: [
        { id: 'os', mode: 'piece', value: 1, sku: 'OREILLE-CER-POILS-S', lots: [{ id: 'y', qtyGeneral: 2, qtyEvent: 0 }] },
        { id: 'ol', mode: 'piece', value: 1, sku: 'OREILLE-CER-POILS-L', lots: [{ id: 'z', qtyGeneral: 2, qtyEvent: 0 }] }] },
      { id: 'me', name: 'Merlan séché', meatType: 'Poisson', variants: [{ id: 'm1', mode: 'piece', value: 1, sku: 'MERLAN', lots: [{ id: 'w', qtyGeneral: 1, qtyEvent: 0 }] }] },
      { id: 'jo', name: 'Joue de bœuf', meatType: 'Bœuf', variants: [{ id: 'j1', mode: 'piece', value: 1, sku: 'JOUE-BOE', lots: [{ id: 'v', qtyGeneral: 1, qtyEvent: 0 }] }] },
      { id: 'fl', name: 'Flétan', meatType: 'Poisson', variants: [{ id: 'f1', mode: 'piece', value: 1, sku: 'FLETAN-XL', lots: [{ id: 'u', qtyGeneral: 1, qtyEvent: 0 }] }] },
      { id: 'mu', name: 'Museau de chèvre', meatType: 'Chèvre', variants: [{ id: 'mu1', mode: 'piece', value: 1, sku: 'MUSEAU-CHEVRE', lots: [{ id: 't', qtyGeneral: 1, qtyEvent: 0 }] }] }];
    Store.state.settings.wooExclude = ['MUSEAU-CHEVRE'];`);
  const lbl = run(`Pricing.labelVariant(Store.state.stockM[0].variants[0])`);
  sandbox.__site = [
    { id: 10, parent: 0, name: 'Boudin d\'agneau', sku: 'boudin_agn' },                 // même SKU, autre écriture
    { id: 21, parent: 20, name: 'Oreille de cerf poils — S', sku: 'OREILLE-CER-POILS-M' }, // autre taille (M) : pas une faute de frappe
    { id: 22, parent: 20, name: 'Oreille de cerf poils — L', sku: 'OREILLE-CER-POILS-L' }, // SKU d'un autre produit de l'appli : jamais proposé
    { id: 30, parent: 0, name: 'Merlan séché', sku: '' },                                // même nom, sans SKU
    { id: 40, parent: 0, name: 'Joue de bœuf', sku: 'JOUE-BOEUF-1' },                   // même nom, autre SKU
    { id: 51, parent: 50, name: 'Flétan — M', sku: 'FLETAN-MOYEN' }];                    // le produit existe, pas ce format
  const d = run(`Woo.nfDiagnose(['BOUDIN-AGN', 'OREILLE-CER-POILS-S', 'MERLAN', 'JOUE-BOE', 'FLETAN-XL', 'MUSEAU-CHEVRE', 'INCONNU'], __site)`);
  const by = k => d.find(x => x.sku === k);
  eq('61a SKU écrit autrement (casse / tiret)', [by('BOUDIN-AGN').why, by('BOUDIN-AGN').site.id], ['sku', 10]);
  eq('61a autre taille en fin de SKU (-S / -M) : pas une faute de frappe → format absent', [by('OREILLE-CER-POILS-S').why, by('OREILLE-CER-POILS-S').site.id], ['variation', 20]);
  eq('61a SKU à une lettre près (même format)', run(`Woo.nfDiagnose(['MERLAN'], [{ id: 9, parent: 0, name: 'Merlan séché', sku: 'MERLANS' }])[0].why`), 'sku');
  eq('61a autres chiffres (100G / 500) : pas une faute de frappe', run(`Woo.nfDiagnose(['JOUE-BOE'], [{ id: 9, parent: 8, name: 'Joue de bœuf — 500 g', sku: 'JOUE-BOE5' }])[0].why`), 'variation');
  eq('61b même nom sans SKU sur le site', [by('MERLAN').why, by('MERLAN').site.id], ['nosku', 30]);
  eq('61c même nom avec un autre SKU', [by('JOUE-BOE').why, by('JOUE-BOE').site.sku], ['other', 'JOUE-BOEUF-1']);
  eq('61d produit présent, format absent → fiche parente', [by('FLETAN-XL').why, by('FLETAN-XL').site.id], ['variation', 50]);
  eq('61e aucune fiche + réglage « ne plus envoyer » repris', [by('MUSEAU-CHEVRE').why, by('MUSEAU-CHEVRE').excluded], ['missing', true]);
  eq('61e SKU inconnu de l\'appli : aucune fiche, pas de lien', [by('INCONNU').why, by('INCONNU').go], ['missing', '']);
  eq('61f lien vers le produit dans l\'appli', by('MERLAN').go, '#/stock/mastication/me/m1');
  eq('61g site pas encore lu : raison générique', run(`Woo.nfDiagnose(['MERLAN'], null)[0].why`), 'unknown');
  eq('61h nom complet de l\'appli affiché', by('BOUDIN-AGN').name, 'Boudin d\'agneau — ' + lbl);
  /* Dernier envoi gardé sur l'appareil (survit à un F5) */
  run(`Woo._saveLastPush({ at: 1, updated: [], unchanged: ['A'], notFound: ['MERLAN'], errors: [], err: '' }); Woo.lastPush = undefined;`);
  eq('61i dernier envoi relu après rechargement', run(`Woo.lastPushInfo().notFound`), ['MERLAN']);
}

/* ══════════ 62. PANIER SUR MESURE : RÉPONSES DU QUESTIONNAIRE → FICHE DU CHIEN (2026-12-17) ══════════
   À l'arrivée d'une commande du site, les réponses (race, date de naissance, poids, allergies, destruction, poils…) remplissent
   les cases VIDES du chien du client (jamais écrasées). Chien choisi : même nom, sinon même race, sinon le seul chien, sinon un nouveau chien. */
/* ---------- 67 : suivi Boxtal d'une commande, lu par le site (2026-12-22) ---------- */
async function t67() {
  sandbox.__env = [{ ref: '78976718', colis: [{ ref: '78976718', url: 'https://suivi.test/78976718', etapes: [
    { date: '2026-12-21T00:00:00', label: 'Envoi préparé' }, { date: '2026-12-22T19:18:53', label: 'Expédié vers <Agence>' }, { date: '2026-12-22T08:45:41', label: 'Envoi expédié' }] }] }];
  const n = run(`WooCmd.trackNorm(__env)`);
  eq('67a étapes de la plus récente à la plus ancienne', n.envois[0].colis[0].events.map(e => e.label), ['Expédié vers <Agence>', 'Envoi expédié', 'Envoi préparé']);
  eq('67a statut = dernière étape', n.status, 'Expédié vers <Agence>');
  eq('67b réponse vide ou inattendue', [run(`WooCmd.trackNorm(null).envois.length`), run(`WooCmd.trackNorm([{ ref: 1 }]).envois[0].colis.length`)], [0, 0]);
  eq('67b lien non web refusé', run(`WooCmd.trackNorm([{ colis: [{ ref: 'x', url: 'javascript:alert(1)' }] }]).envois[0].colis[0].url`), '');
  const r = await run(`(async () => {
    const i0 = WooCmd._invoke, calls = []; WooCmd._trk = {};
    WooCmd._invoke = async b => { calls.push(b); return b.id === '2' ? { ok: false, error: 'panne' } : { ok: true, envois: b.id === '3' ? [] : __env }; };
    await Promise.all([WooCmd.track('1'), WooCmd.track('1')]); await WooCmd.track('1');
    const once = calls.length; await WooCmd.track('1', true); const forced = calls.length;
    await WooCmd.track('2'); await WooCmd.track('3');
    const out = { body: calls[0], once, forced, card: WooCmd.trackCard('1'), err: WooCmd.trackCard('2'), none: WooCmd.trackChip('3') };
    WooCmd._invoke = i0; WooCmd._trk = {}; return out;
  })()`);
  eq('67c demande par n° de commande', r.body, { action: 'suivi-commande', id: '1' });
  eq('67c une seule lecture tant que le suivi est récent ; « Actualiser » relit', [r.once, r.forced], [1, 2]);
  eq('67d fiche : lien du colis, texte échappé', [r.card.includes('href="https://suivi.test/78976718"'), r.card.includes('&lt;Agence&gt;'), r.card.includes('<Agence>')], [true, true, false]);
  eq('67d panne affichée avec sa raison', r.err.includes('panne'), true);
  eq('67d commande pas encore expédiée', r.none.includes('pas encore'), true);
  eq('67e vente sans commande du site : référence à la main', run(`Ventes._trackId({ delivery: 'livraison' })`), '');
}
async function t62() {
reset();
run(`Store.state.clients = [{ id: 'c1', name: 'Paul Durand', phone: '', email: 'paul@exemple.test', note: '', dogs: [{ id: 'd1', name: 'Odin', breed: '', breeds: [], birth: '', gabarit: '', chew: '', meats: {}, allergies: 'poulet', health: '', food: '', hair: '', odor: '', fat: '', note: '' }] }];`);
const q = (extra) => [{ k: 'Taille box', v: 'M' }, { k: 'Race de ton poilu', v: 'Bouledogue anglais' }, { k: 'Date de naissance de ton poilu', v: '31/12/2018' },
  { k: 'Poids de ton poilu', v: '12,5 kg' }, { k: 'Allergies connues', v: 'bœuf' }, { k: 'Ton poilu a-t-il déjà mastiqué ?', v: 'Oui' },
  { k: 'Problème de destruction ?', v: 'Oui' }, { k: 'Problème de solitude ?', v: 'Non' }, { k: 'Les produits avec poils te dérangent-ils ?', v: 'Oui' }].concat(extra || []);
sandbox.__oq = { id: 901, number: '4001', status: 'processing', billing: { first_name: 'Paul', last_name: 'Durand', email: 'paul@exemple.test' }, shipping: {},
  items: [{ name: 'Le panier sur mesure', sku: 'PANIER-SUR-MESURE', qty: 1, subtotal: 40, total: 40, meta: q() }] };
let rq = run(`WooCmd.toBasket(__oq)`);
let dq = run(`Store.state.clients[0].dogs`);
eq('62a un seul chien : complété, pas de nouveau chien', dq.length, 1);
eq('62a race reconnue (liste des races) et date au format ISO', [dq[0].breeds, dq[0].breed, dq[0].birth], [['bouledogue-anglais'], 'Bouledogue anglais', '2018-12-31']);
eq('62a gabarit d\'après le poids (12,5 kg → moyen), poids gardé', [dq[0].gabarit, dq[0].weight], ['moyen', 12.5]);
eq('62b allergie déjà saisie jamais écrasée', dq[0].allergies, 'poulet');
eq('62b destruction oui → gros destructeur ; poils « dérangent » oui → non', [dq[0].chew, dq[0].hair], ['gros', 'non']);
eq('62c autres réponses gardées dans la note du chien', /n° 4001/.test(dq[0].note) && /solitude/i.test(dq[0].note) && /déjà mastiqué/i.test(dq[0].note), true);
eq('62c commande : ce qui a été repris est signalé', /Fiche de Odin \(race.*complétée/.test(rq.rec.note), true);
/* Même commande relue : la note du chien n'est pas doublée */
run(`WooCmd.fillDogs(Store.state.clients[0], WooCmd.toBasket(__oq).rec)`);
eq('62d pas de doublon dans la note', (run(`Store.state.clients[0].dogs[0].note`).match(/n° 4001/g) || []).length, 1);
/* Deux chiens, autre race, nom donné : nouveau chien ; « aucune » allergie = case laissée vide ; date AAAA-MM-JJ ; croisé reconnu */
run(`Store.state.clients[0].dogs.push({ id: 'd2', name: 'Lune', breed: 'Labrador retriever', breeds: ['labrador-retriever'], birth: '', gabarit: '', chew: '', meats: {}, allergies: '', hair: '', note: '' });`);
sandbox.__oq2 = Object.assign({}, sandbox.__oq, { id: 902, number: '4002', items: [{ name: 'Le panier sur mesure', sku: 'PANIER-SUR-MESURE', qty: 1, total: 40,
  meta: [{ k: 'Prénom de ton poilu', v: 'Pixel' }, { k: 'Race de ton poilu', v: 'Croisé berger australien x border collie' }, { k: 'Date de naissance de ton poilu', v: '2023-05-02' }, { k: 'Allergies connues', v: 'Aucune' }, { k: 'Problème de destruction ?', v: 'Non' }] }] });
run(`WooCmd.toBasket(__oq2)`);
dq = run(`Store.state.clients[0].dogs`);
eq('62e nouveau chien créé avec son nom', [dq.length, dq[2] && dq[2].name], [3, 'Pixel']);
eq('62e croisé : deux races, gabarit de la race', [dq[2].breeds, dq[2].gabarit], [['berger-australien', 'border-collie'], 'moyen']);
eq('62e « aucune » allergie : vide ; destruction non : mâcheur non deviné', [dq[2].allergies, dq[2].chew, dq[2].birth], ['', '', '2023-05-02']);
/* Le chien du même nom est retrouvé (Lune), même avec plusieurs chiens */
sandbox.__oq3 = Object.assign({}, sandbox.__oq, { id: 903, number: '4003', items: [{ name: 'Le panier sur mesure', sku: 'X', qty: 1, total: 40, meta: [{ k: 'Nom de ton poilu', v: 'lune' }, { k: 'Poids de ton poilu', v: '30' }] }] });
run(`WooCmd.toBasket(__oq3)`);
dq = run(`Store.state.clients[0].dogs`);
eq('62f chien retrouvé par son nom, gabarit grand (30 kg)', [dq.length, dq[1].gabarit, dq[1].weight], [3, 'grand', 30]);
/* Commande sans questionnaire de chien : rien ne bouge */
sandbox.__oq4 = Object.assign({}, sandbox.__oq, { id: 904, number: '4004', items: [{ name: 'Longe', sku: 'L', qty: 1, total: 10, meta: [{ k: 'Couleur', v: 'Rouge' }] }] });
run(`WooCmd.toBasket(__oq4)`);
eq('62g commande sans questions sur le chien : aucun chien ajouté', run(`Store.state.clients[0].dogs.length`), 3);
}

/* ═══ 63. Sources de revenus (2026-12-20, Antho : « x % vient des événements, x % du direct, x % du site ») ═══
   Ticket importé de SumUp dont les lignes ne sont que « commande … » = commande d'un client (directe), pas un marché. */
eq('63a import « commande pour X » = vente directe', run(`Ventes._saleKind({ historical: true, fromImport: true, source: 'event', channel: 'direct', items: [{ name: 'commande Touffu pour Boss du 17.04' }, { name: 'Montant personnalisé' }] })`), 'direct');
eq('63b import d\'une journée de marché = événement', run(`Ventes._saleKind({ historical: true, fromImport: true, source: 'event', channel: 'direct', items: [{ name: 'Corne de mouton M' }, { name: 'commande Touffu' }, { name: 'SPRATS 100g' }] })`), 'event');
eq('63c import « Montant personnalisé » seul = événement (inchangé)', run(`Ventes._saleKind({ historical: true, fromImport: true, source: 'event', items: [{ name: 'Montant personnalisé' }] })`), 'event');
eq('63d import nommé (zoomies) = événement même avec « commande »', run(`Ventes._saleKind({ fromImport: true, source: 'event', eventName: 'zoomies', items: [{ name: 'commande Touffu' }] })`), 'event');
eq('63e origine choisie à la main : prime', run(`Ventes._saleKind({ historical: true, origin: 'event', items: [{ name: 'commande Touffu' }] })`), 'event');
/* Répartition : 3 ventes cette année (événement 300, directe 60, site 40) + 1 annulée + 1 l'an dernier (site 100).
   Cette année : total 400 → 75 % / 15 % / 10 %. Période précédente (année dernière jusqu'à la même date) : site 100 % → part du site −90 pts. */
run(`(() => { const y = new Date().getFullYear(), d = (yy, m) => new Date(yy, m, 1, 12).getTime(), m0 = 0;
  Store.state.sales = [
    { id: 's1', ts: d(y, m0), source: 'event', eventName: 'Marché', total: 300, items: [] },
    { id: 's2', ts: d(y, m0), source: 'general', channel: 'direct', customerName: 'Lou', total: 60, items: [] },
    { id: 's3', ts: d(y, m0), channel: 'online', total: 40, items: [] },
    { id: 's4', ts: d(y, m0), channel: 'online', total: 999, cancelled: true, items: [] },
    { id: 's5', ts: d(y - 1, m0), channel: 'online', total: 100, items: [] }];
})()`);
const src = run(`Stats._sourceAgg('year')`);
eq('63f total de l\'année (annulée exclue)', src.total, 400);
eq('63g parts : événements, direct, site', [src.k.event.pct, src.k.direct.pct, src.k.online.pct], [75, 15, 10]);
eq('63h nombre de ventes et panier moyen du site', [src.k.online.n, src.k.online.avg], [1, 40]);
eq('63i période précédente : part du site', src.prev && src.prev.k.online.pct, 100);
eq('63j mois par mois : janvier', (m => [m.event, m.direct, m.online])(src.months.find(m => m.key.endsWith('-01'))), [300, 60, 40]);
eq('63k depuis le début : pas de comparaison', run(`Stats._sourceAgg('all').prev`), null);
eq('63l depuis le début : 500 €', run(`Stats._sourceAgg('all').total`), 500);

/* ---------- 64 : origine des commandes du site (2026-12-20) ----------
   Colonne « Origine » de WooCommerce → canal. 5 commandes payées cette année : Instagram (utm ig) 60, Google organique 40 + 20, Bing (référent) 30,
   Direct 50 ; + 1 annulée (Google, 999) exclue ; + 1 l'an dernier (Instagram, référent l.instagram.com, 10).
   Cette année : 5 commandes, 200 € ; moteurs 3/5 = 60 %, réseaux 1/5 = 20 %, direct 20 %. Détail : Google 2, puis Instagram / Bing / Direct 1. */
eq('64a « Source : ig » → Instagram', run(`Stats._originOf({ type: 'utm', source: 'ig' })`), { g: 'social', name: 'Instagram' });
eq('64b « Organique : Google »', run(`Stats._originOf({ type: 'organic', source: 'google' })`), { g: 'search', name: 'Google' });
eq('64c « Référent : Bing.com » → moteur', run(`Stats._originOf({ type: 'referral', source: 'bing.com' })`), { g: 'search', name: 'Bing' });
eq('64d « Direct »', run(`Stats._originOf({ type: 'typein', source: '(direct)' })`).g, 'direct');
eq('64e référent Facebook mobile', run(`Stats._originOf({ type: 'referral', source: 'm.facebook.com' })`), { g: 'social', name: 'Facebook' });
eq('64f autre site', run(`Stats._originOf({ type: 'referral', source: 'chien-magazine.fr' })`), { g: 'site', name: 'Chien-magazine.fr' });
eq('64g pub Instagram (utm_medium=cpc)', run(`Stats._originOf({ type: 'utm', source: 'instagram', medium: 'cpc' })`), { g: 'ads', name: 'Pub Instagram' });
eq('64h newsletter', run(`Stats._originOf({ type: 'utm', source: 'newsletter', medium: 'email' })`).g, 'mail');
eq('64i sans origine → inconnue', [run(`Stats._originOf(null)`).g, run(`Stats._originOf({ type: 'unknown' })`).g], ['unknown', 'unknown']);
eq('64j commande créée dans l\'admin', run(`Stats._originOf({ type: 'admin' })`).g, 'admin');
const og = run(`(() => { const y = new Date().getFullYear(), d = yy => new Date(yy, 0, 2, 12).toISOString();
  const L = [
    { id: 1, status: 'completed', date: d(y), total: 60, origin: { type: 'utm', source: 'ig' } },
    { id: 2, status: 'completed', date: d(y), total: 40, origin: { type: 'organic', source: 'google' } },
    { id: 3, status: 'processing', date: d(y), total: 20, origin: { type: 'organic', source: 'google' } },
    { id: 4, status: 'on-hold', date: d(y), total: 30, origin: { type: 'referral', source: 'bing.com' } },
    { id: 5, status: 'completed', date: d(y), total: 50, origin: { type: 'typein', source: '(direct)' } },
    { id: 6, status: 'cancelled', date: d(y), total: 999, origin: { type: 'organic', source: 'google' } },
    { id: 7, status: 'completed', date: d(y - 1), total: 10, origin: { type: 'referral', source: 'l.instagram.com' } }];
  return Stats._originAgg(L, 'year'); })()`);
eq('64k commandes et CA de l\'année (annulée exclue)', [og.n, og.ca], [5, 200]);
eq('64l parts : moteurs, réseaux, direct', [og.k.search.pct, og.k.social.pct, og.k.direct.pct], [60, 20, 20]);
eq('64m CA et panier moyen des moteurs', [og.k.search.ca, og.k.search.avg], [90, 30]);
eq('64n détail : Google en tête (2 commandes)', [og.detail[0].name, og.detail[0].n], ['Google', 2]);
eq('64o période précédente : 100 % réseaux', og.prev && og.prev.k.social.pct, 100);
eq('64p mois par mois : janvier', (m => [m.search, m.social, m.direct])(og.months[0]), [3, 1, 1]);

/* 64q-t : commandes WooCommerce comptées dans « D'où vient ton CA » (Antho 2026-12-20 : 0 % de site en 2025 alors que le site vendait).
   Année dernière (janvier) : ventes de l'appli = événement 300 + directe 45 (non reliée) ; commandes du site payées : n° 101 (45 €, même jour → c'est la vente
   directe, qui passe en site), n° 102 (30 €, aucune vente → ajoutée), n° 103 (20 €, reliée à une vente en ligne de 20 € par wooOrder → déjà comptée),
   n° 104 (99 €, annulée → ignorée). Total 300 + 45 + 30 + 20 = 395 ; site = 45 + 30 + 20 = 95 → 24,1 % ; 1 commande lue sur WooCommerce. */
run(`(() => { const y = new Date().getFullYear() - 1, d = day => new Date(y, 0, day, 12).getTime(), iso = day => new Date(d(day)).toISOString();
  Store.state.sales = [
    { id: 'a1', ts: d(10), source: 'event', eventName: 'Marché', total: 300, items: [] },
    { id: 'a2', ts: d(5), source: 'general', channel: 'direct', customerName: 'Léa', total: 45, items: [] },
    { id: 'a3', ts: d(8), channel: 'online', wooOrder: '103', total: 20, items: [] }];
  Stats._orig = { at: Date.now(), busy: false, err: '', orders: [
    { id: 101, number: '101', status: 'completed', date: iso(5), total: 45 },
    { id: 102, number: '102', status: 'completed', date: iso(6), total: 30 },
    { id: 103, number: '103', status: 'completed', date: iso(7), total: 20 },
    { id: 104, number: '104', status: 'cancelled', date: iso(7), total: 99 }] };
})()`);
const sw = run(`Stats._sourceAgg('y:' + (new Date().getFullYear() - 1))`);
eq('64q total avec la commande du site non saisie', sw.total, 395);
eq('64r site internet : 3 ventes, 95 €', [sw.k.online.n, sw.k.online.ca], [3, 95]);
eq('64s vente directe reconnue comme commande du site', sw.k.direct.n, 0);
eq('64t commande lue sur WooCommerce', sw.k.online.woo, 1);
run(`Stats._orig = null; localStorage.removeItem(Stats.ORIGIN_CACHE);`);

/* ---------- 65 : Boxtal proposé pour TOUTE vente en livraison (2026-12-21) ---------- */
eq('65a texte : commande du site', run(`WooCmd.boxtalWhat('115324', 'Lucie')`), 'la commande <b>n° 115324</b>');
eq('65b texte : client', run(`WooCmd.boxtalWhat('', 'Lucie')`), 'la vente de <b>Lucie</b>');
eq('65c texte : ni n° ni client', run(`WooCmd.boxtalWhat('', '')`), 'cette vente');
const b65 = run(`(() => {
  const calls = [], q0 = WooCmd.queueBoxtal, c0 = WooCmd.askComplete, r0 = Ventes.render, t0 = U.toast;
  Ventes.render = () => {}; U.toast = () => {};
  const sales0 = Store.state.sales, cons0 = Store.state.consumables;
  WooCmd.queueBoxtal = (n, c) => calls.push(['boxtal', n || '', c || '']); WooCmd.askComplete = (id, n, l) => calls.push(['complete', n, l]);
  Store.state.sales = []; Store.state.consumables = [{ id: 'c65', name: 'Bandana', unit: 'pc', qty: 10, cost: 1 }];
  const sell = (delivery, name, woo) => { Ventes.cart = [{ key: 'C|c65', kind: 'C', pId: 'c65', vId: '', lotId: '', lotLabel: '', name: 'Bandana', label: 'PCS', sku: '', price: 5, qty: 1 }];
    Ventes.customerName = name; Ventes.thanksOn = false; Ventes._woo = woo || null; Ventes._finalizeSale(woo ? 'online' : 'direct', woo ? 'stripe' : 'cash', delivery); };
  sell('livraison', 'Lucie');                       // vente directe en livraison → Boxtal
  sell('clickcollect', 'Paul');                     // remise en main propre → rien
  sell('livraison', 'Léa', { id: 9, number: '115400', ship: 5.9, delivery: 'livraison' });   // commande du site → passe par « Terminée ? » (qui enchaîne Boxtal)
  WooCmd.queueBoxtal = q0; WooCmd.askComplete = c0; Ventes.render = r0; U.toast = t0; Store.state.sales = sales0; Store.state.consumables = cons0;
  return calls;
})()`);
eq('65d direct en livraison → Boxtal ; click & collect → rien ; site → question « Terminée » puis Boxtal', b65, [['boxtal', '', 'Lucie'], ['complete', '115400', true]]);

/* ---------- 66 : « Cadeau » sur une ligne du ticket en cours (Antho 2026-12-21 : produit offert à date courte) ----------
   Stock : Sabot, lot de 10 pièces à 1 € HT, soit 1,20 € de coût réel (TVA 20 % non récupérée). Ticket : 2 sabots offerts (prix fiche 2,50 €) + 1 sabot payé 4 € + 1 « lot de 2 » offert (4,50 € le lot), réduction 10 %.
   CA = 4 × 0,9 = 3,60 € ; pièces sorties = 2 + 1 + 2 = 5 → reste 5 ; coût des cadeaux = 2 × 1,20 = 2,40 € chacun. Prix d'origine gardé (après réduction, à la pièce) :
   2,50 × 0,9 = 2,25 ; 4,50 × 0,9 / 2 = 2,025. Vente en ligne : seul le cadeau est proposé à la mise à jour du site (le site a déjà déduit ce qu'il a vendu). */
const g66 = run(`(() => {
  const r0 = Ventes.render, t0 = U.toast, tr0 = Woo.trackSale, sales0 = Store.state.sales, st0 = Store.state.stockM, tracked = [];
  Ventes.render = () => {}; U.toast = () => {}; Woo.trackSale = its => tracked.push(its.map(i => i.sku));
  Store.state.sales = [];
  Store.state.stockM = [{ id: 'p66', name: 'Sabot', variants: [{ id: 'v66', mode: 'piece', value: 1, costUnit: 1, lots: [{ id: 'l66', lotNumber: 'L1', dluo: '2027-01-10', qtyGeneral: 10, qtyEvent: 0, costUnit: 1 }] }] }];
  const L = (o) => ({ key: 'M|p66|v66', kind: 'M', pId: 'p66', vId: 'v66', lotId: 'l66', lotLabel: 'L1', name: 'Sabot', label: '1 pièce', sku: 'SABOT', price: 2.5, qty: 1, ...o });
  Ventes.source = 'general'; Ventes.customerName = ''; Ventes.thanksOn = false; Ventes._woo = null;
  Ventes.cart = [L({ qty: 2 }), L({ price: 4, sku: 'PAYE' }), L({ price: 4.5, vLots: 2, sku: 'LOT2' })];
  const out = {};
  Ventes.toggleCartGift(0); Ventes.toggleCartGift(2);
  out.on = [Ventes.cart[0].price, Ventes.cart[0].free, Ventes.cart[0].origPrice];
  Ventes.toggleCartGift(0); out.off = [Ventes.cart[0].price, !!Ventes.cart[0].free, 'origPrice' in Ventes.cart[0]];
  Ventes.toggleCartGift(0); Ventes.setCartPrice(0, '3'); out.typed = [Ventes.cart[0].price, !!Ventes.cart[0].free];
  Ventes.setCartPrice(0, '2.5'); Ventes.toggleCartGift(0);
  Ventes.discOn = true; Ventes.discPct = 10;
  Ventes._finalizeSale('online', 'stripe', 'clickcollect');
  const s = Store.state.sales[0];
  out.total = s.total; out.disc = s.discountAmount; out.left = Store.state.stockM[0].variants[0].lots[0].qtyGeneral;
  out.items = s.items.map(i => [i.qty, Math.round(i.price * 100) / 100, i.cost, !!i.free, i.free ? Math.round(i.origPrice * 1000) / 1000 : null]);
  out.tracked = tracked; out.fact = Facture._lines(s).map(l => l.det.includes('Offert'));
  Ventes.toggleItemFree(s.id, 0, false); out.back = Math.round(s.items[0].price * 100) / 100;
  Ventes.render = r0; U.toast = t0; Woo.trackSale = tr0; Store.state.sales = sales0; Store.state.stockM = st0; Ventes.discPct = 10;
  return out;
})()`);
eq('66a cadeau : prix à 0, prix d\'origine gardé', g66.on, [0, true, 2.5]);
eq('66b re-clic : prix rétabli', g66.off, [2.5, false, false]);
eq('66c prix tapé sur un cadeau : ce n\'est plus un cadeau', g66.typed, [3, false]);
eq('66d total : cadeaux à 0, réduction sur le reste', [g66.total, g66.disc], [3.6, 0.4]);
eq('66e stock déduit, cadeaux compris', g66.left, 5);
eq('66f lignes de la vente : quantité, prix, coût, offert, prix d\'origine', g66.items, [[2, 0, 2.4, true, 2.25], [1, 3.6, 1.2, false, null], [2, 0, 2.4, true, 2.025]]);
eq('66g commande en ligne : seuls les cadeaux partent vers la mise à jour du site', g66.tracked, [['SABOT', 'LOT2']]);
eq('66h facture : « Offert » sur les lignes offertes', g66.fact, [true, false, true]);
eq('66i vente passée : décocher « Offert » rend le prix', g66.back, 2.25);

/* ══════════ 76. LIAISONS ENTRE PAGES (Antho 2026-12-28, « les 4 oublis ») ══════════
   Site : toute quantité qui change rejoint la liste « à envoyer » ; sachets : même question partout ; facture : adresse complète ; cloche = même total que Stock faible. */
async function t76() {
  reset();
  run(`Object.assign(__keep76 = {}, { toast: U.toast, close: U.closeModal, modal: U.modal, val: U.val, num: U.numVal, conf: U.confirm, open: Sachets.open, vr: Ventes.render, ar: Achats.render, sr: Stock.render, sync: Stock.syncPricesFromCatalog });
    U.toast = () => {}; U.closeModal = () => {}; U.modal = o => { __m = o; }; __f = {}; U.val = k => String(__f[k] ?? ''); U.numVal = k => U.num(__f[k]); U.confirm = async () => true;
    __asked = []; Sachets.open = l => { __asked.push(l.map(x => [x.vId, x.units])); }; Ventes.render = Achats.render = Stock.render = () => {};
    Store.state.stockM = [{ id: 'sp', name: 'Spratt', meatType: 'Poisson', variants: [
      { id: 'v1', mode: 'gram', value: 100, sku: 'SP100', low: 3, costUnit: 1, lots: [{ id: 'L1', lotNumber: 'A', dluo: '2027-05-01', qtyGeneral: 10, qtyEvent: 0, costUnit: 1 }] },
      { id: 'vk', mode: 'vrac', label: 'Vrac kg', costUnit: 1, lots: [{ id: 'LV', lotNumber: 'B', dluo: '2027-06-01', qtyGeneral: 5, qtyEvent: 0 }] }] }];
    Store.state.catalogA = [{ id: 'a1', name: 'Laisse', sku: 'LAI', bom: [], stockGeneral: 2, stockEvent: 0, low: 5, coefficient: 2, strapWidths: [] }];
    Store.state.inventory.wooStockPending = []; Store.state.inventory.inventoryWoo = [];
    __wait = () => { const r = Store.state.inventory.wooStockPending.slice().sort(); Store.state.inventory.wooStockPending = []; return r; }; Moves.rebase();`);
  const pend = async () => { await new Promise(r => setImmediate(r)); return run(`__wait()`); };
  run(`Stock.setLotQty('sp', 'v1', 'L1', 'qtyGeneral', 8)`);
  eq('76a correction à la main → SKU à envoyer', await pend(), ['SP100']);
  run(`(l => { l.qtyGeneral -= 3; l.qtyEvent += 3; })(Store.state.stockM[0].variants[0].lots[0]); Store.log('transfert', 'Transfert 3', null)`);
  eq('76a transfert général → événement : rien (le site reçoit le total)', await pend(), []);
  run(`Accessoires.setStockFini('a1', 'general', 4)`);
  eq('76a accessoire corrigé : jamais envoyé au site (fait à la commande)', await pend(), []);
  run(`Store.state.sales = [{ id: 's1', ts: Date.now(), source: 'general', channel: 'online', total: 5, items: [{ kind: 'M', pId: 'sp', vId: 'v1', name: 'Spratt', sku: 'SP100', qty: 1, price: 5 }], undoOps: [{ kind: 'M', pId: 'sp', vId: 'v1', lId: 'L1', field: 'qtyGeneral', qty: 1, lotMeta: {} }] }];
    Store.state.stockM[0].variants[0].lots[0].qtyGeneral -= 1; Store.log('vente', 'Sortie', { type: 'sale', data: { saleId: 's1' } })`);
  eq('76a commande du site validée : rien (le site a déjà déduit)', await pend(), []);
  await run(`Ventes.cancelSale('s1')`);
  eq('76a vente annulée, stock re-crédité', await pend(), ['SP100']);
  run(`Store.state.stockM[0].variants[0].lots[0].qtyGeneral = 6; Store.log('inventaire', 'Inventaire box', null)`);
  eq('76a inventaire : sa propre liste, pas celle-ci', await pend(), []);
  // SKU inconnu du site : reste dans la liste, mais ne compte pas dans le rappel ; compté à l'inventaire = annoncé aussi
  run(`Store.state.inventory.wooStockPending = ['SP100']; Store.state.inventory.inventoryWoo = ['LAI'];`);
  eq('76a rappel : vendus / corrigés + comptés', run(`Woo.pendingItems().map(i => i.sku).sort()`), ['SP100']);
  run(`Woo._logPush({}, 1, { updated: [], unchanged: [], notFound: ['SP100'], errors: [] }, '')`);
  eq('76a SKU introuvable sur le site : plus annoncé', run(`Woo.pendingItems().map(i => i.sku)`), []);
  run(`Woo._logPush({}, 1, { updated: [], unchanged: ['SP100'], notFound: [], errors: [] }, '')`);
  eq('76a SKU corrigé sur le site : de nouveau suivi', run(`[Store.state.inventory.wooNotFound, Woo.pendingItems().length]`), [[], 1]);

  /* Conditionner 6 × 100 g : 0,6 kg de vrac, 6 sachets à renseigner */
  run(`__f = { cd_n: 6, cd_var: 'v1' }; Stock.conditionner('sp', 'vk', 'LV'); __m.onOk()`);
  eq('76b conditionner : question posée pour 6 pièces', run(`__asked.pop()`), [['v1', 6]]);
  eq('76b lot créé marqué « à renseigner », vrac 5 − 0,6', run(`(p => [p.variants[0].lots[1].packWait.n, p.variants[1].lots[0].qtyGeneral])(Store.state.stockM[0])`), [6, 4.4]);
  run(`__l = Store.state.stockM[0].variants[0].lots[1]; Sachets.unmark(__l, 2)`); eq('76b 2 pièces reprises : reste 4 sachets', run(`__l.packWait.n`), 4);
  run(`Sachets.unmark(__l, 4)`); eq('76b tout repris : plus rien à renseigner', run(`__l.packWait === undefined`), true);
  /* Achat à la pièce rangé directement : marqué ; facture modifiée (8 → 9) : même lot, sachets notés gardés, pas de 2e question */
  run(`__rec = q => ({ id: 'pu', date: '2026-12-28', supplierId: 's1', taxMode: 'ttc', lines: [{ id: 'li', cat: 'mastication', ref: 'sp', vId: 'v1', toStock: true, unit: 'pièce', qty: q, price: 1, lot: 'Q', dluo: '' }] });
    __r1 = __rec(8); Achats._oldLots = null; Achats._applyStock(__r1, [], []); __lq = () => Store.state.stockM[0].variants[0].lots.filter(l => l.lotNumber === 'Q');`);
  eq('76c achat à la pièce : 8 sachets à renseigner', run(`[Achats._packs.map(x => x.units), __lq()[0].packWait.n]`), [[8], 8]);
  run(`__id = __lq()[0].id; delete __lq()[0].packWait; __lq()[0].pack = { type: 'sachet', qty: 8 }; Achats._revertStock(__r1, []); Achats._applyStock(__rec(9), [], [])`);
  eq('76c facture modifiée : même lot, 9 pièces, sachets gardés, rien de redemandé', run(`[__lq().length, __lq()[0].id === __id, __lq()[0].qtyGeneral, __lq()[0].pack.qty, Achats._packs.length]`), [1, true, 9, 8, 0]);
  /* Étiquettes faites : 4 pièces d'un nouveau lot, puis corrigées à 3 */
  run(`__e = { id: 'r', productId: 'sp', lot: 'Z', lines: [{ vId: 'v1', qty: 4 }] }; Etiq.applyStock(__e, __e.lines); __lz = Store.state.stockM[0].variants[0].lots.find(l => l.lotNumber === 'Z')`);
  eq('76d étiquettes faites : 4 sachets à renseigner', run(`[Etiq._packs.map(x => x.units), __lz.packWait.n]`), [[4], 4]);
  run(`Etiq.applyStock(__e, [{ vId: 'v1', qty: 3 }])`); eq('76d corrigé à 3 : 3 sachets', run(`__lz.packWait.n`), 3);

  /* Facture */
  run(`__c = { address: '1 rue des Lilas', postcode: '49700', city: 'Doué-en-Anjou', country: '' };`);
  eq('76e adresse complète', run(`Facture._addrOf(__c)`), '1 rue des Lilas\n49700 Doué-en-Anjou');
  eq('76e ancienne fiche tout-en-un : pas doublée', run(`Facture._addrOf({ address: '1 rue X, 49700 Doué', postcode: '49700', city: 'Doué' })`), '1 rue X, 49700 Doué');
  eq('76e pays étranger ajouté', run(`Facture._addrOf({ address: '2 rue Y', postcode: '1000', city: 'Bruxelles', country: 'Belgique' })`), '2 rue Y\n1000 Bruxelles\nBelgique');
  eq('76e adresse inchangée : fiche intacte', run(`(Facture._saveAddr(__c, Facture._addrOf(__c)), [__c.address, __c.postcode, __c.city])`), ['1 rue des Lilas', '49700', 'Doué-en-Anjou']);
  eq('76e adresse corrigée : chaque morceau dans sa case', run(`(Facture._saveAddr(__c, '5 rue Neuve\\nBât. B\\n49000 Angers'), [__c.address, __c.postcode, __c.city])`), ['5 rue Neuve, Bât. B', '49000', 'Angers']);
  eq('76e texte sans code postal : fiche déjà remplie non touchée', run(`(Facture._saveAddr(__c, 'chez Paul'), __c.address)`), '5 rue Neuve, Bât. B');

  /* Seuils : total 2 + 1 = 3 ≤ 3 → 1 ; hors commande → 0 ; accessoire 4 ≤ 5 → à part */
  run(`Store.state.stockM[0].variants[0].lots = [{ id: 'L1', qtyGeneral: 2, qtyEvent: 1 }]`);
  eq('76f au seuil (général + événement)', run(`Stock.lowCounts()`), { M: 1, MT: 0, C: 0, A: 1 });
  run(`Store.state.stockM[0].variants[0].lots[0].qtyEvent = 2`); eq('76f 2 + 2 = 4 : au-dessus du seuil', run(`Stock.lowCounts().M`), 0);
  run(`Store.state.stockM[0].variants[0].lots[0].qtyEvent = 0; Store.state.stockM[0].variants[0].noReorder = true`); eq('76f format hors commande : pas compté', run(`Stock.lowCounts().M`), 0);
  run(`(k => { U.toast = k.toast; U.closeModal = k.close; U.modal = k.modal; U.val = k.val; U.numVal = k.num; U.confirm = k.conf; Sachets.open = k.open; Ventes.render = k.vr; Achats.render = k.ar; Stock.render = k.sr; })(__keep76); Moves._base = null; Moves._pend = [];`);
}

/* ══════════ 78. PROMO SUR UNE VARIANTE ET ANTI-GASPI (gaspi.js, gaspi.ts, Antho 2026-12-28) ══════════
   Sprats 100G, lot A (DLUO courte) : 3 en box + 1 en événement = 4 ; lot B : 10. SKU SPR100. Prix 5,00 €, soit 14 en vente sur le site. */
async function t78() {
  const G = await import(path.join(__dirname, '..', 'supabase', 'functions', 'woo-commandes', 'gaspi.ts'));
  const P = await import(path.join(__dirname, '..', 'supabase', 'functions', 'woo-commandes', 'promo.ts'));
  reset();
  // --- relais : règles pures
  const dem = { ref: 'mabc12xyz9k', sku: 'spr100', qty: 2, sale: 3.5, dluo: '2027-01-15', fin: '2027-01-15' };
  eq('78a demande complète', G.demande(dem), dem);
  eq('78a demandes refusées', [G.demande({ ...dem, qty: 0 }), G.demande({ ...dem, qty: 1.5 }), G.demande({ ...dem, sale: 0 }), G.demande({ ...dem, sku: ' ' }), G.demande({ ...dem, ref: 'a b' })], ['quantité invalide', 'quantité invalide', 'prix invalide', 'SKU manquant', 'référence invalide']);
  eq('78a SKU de la copie : différent de l’original, stable, même règle dans l’appli', [G.skuGaspi('spr100', dem.ref), run(`Gaspi.skuOf('spr100', 'mabc12xyz9k')`)], ['AG-SPR100-XYZ9K', 'AG-SPR100-XYZ9K']);
  const at = o => [{ id: 23, name: 'Conditionnement Poids', option: o }];
  eq('78b bonne variante de la copie', G.bonneVariante({ attributes: at('100g') }, [{ id: 71, attributes: at('250g') }, { id: 72, attributes: at('100g') }, { id: 73, attributes: at('500g') }]), 72);
  eq('78b doute = on ne devine pas', [G.bonneVariante({ attributes: at('100g') }, [{ id: 1, attributes: at('100g') }, { id: 2, attributes: at('100g') }]), G.bonneVariante({ attributes: [] }, [{ id: 1, attributes: [] }])], [null, null]);
  const src = { name: 'Sprats', slug: 'sprats', short_description: '<p>Bon.</p>', categories: [{ id: 44 }, { id: 455 }], attributes: [{ id: 23, name: 'Conditionnement Poids', position: 0, visible: true, variation: true, options: ['50g', '100g', '250g'] }, { id: 5, name: 'Origine', visible: true, variation: false, options: ['UE'] }] };
  const fi = G.fiche(dem, src, { attributes: at('100g') }, 5, 900);
  eq('78c fiche : nom, adresse, publiée, catégories d’origine + anti-gaspi', [fi.name, fi.slug, fi.status, fi.categories], ['Sprats 100g (anti-gaspi)', 'sprats-100g-anti-gaspi', 'publish', [{ id: 44 }, { id: 455 }, { id: 900 }]]);
  eq('78c une seule option, déjà choisie ; les autres attributs restent', [fi.attributes.map(a => a.options), fi.default_attributes[0].option], [[['100g'], ['UE']], '100g']);
  eq('78c date courte écrite pour le client, texte d’origine gardé', fi.short_description, '<p><strong>Anti-gaspi : date courte.</strong> À consommer de préférence avant le 15/01/2027. Quantité limitée.</p><p>Bon.</p>');
  eq('78c repère, retrait et pastille −30 % (3,50 / 5,00)', fi.meta_data.map(m => m.value), ['mabc12xyz9k', '2027-01-15', 'Anti-gaspi', '30', '2027-01-15']);
  eq('78c prix et stock', (x => [x.sku, x.regular_price, x.sale_price, x.manage_stock, x.stock_quantity, x.backorders])(G.prixStock(dem, 5)), ['AG-SPR100-XYZ9K', '5.00', '3.50', true, 2, 'no']);
  const R = (ref, fin, stock) => G.aRetirer({ ref, fin, stock }, '2027-01-10');
  eq('78d à retirer : épuisé, date passée ; pas le dernier jour, ni stock inconnu, ni un produit qui n’est pas une copie', [R('x', '', 0), R('x', '2027-01-09', 2), R('x', '2027-01-10', 2), R('x', '', null), R('', '2027-01-01', 0)], [true, true, false, false, false]);
  eq('78d copies d’une commande', G.copiesCommandees({ line_items: [{ sku: 'AG-SPR100-XYZ9K', product_id: 700 }, { sku: 'SPR100', product_id: 50 }, { sku: null, product_id: 3 }] }), [700]);
  eq('78d catégorie déjà là, quelle que soit l’écriture', [{ name: 'Anti-Gaspi' }, { name: 'ANTI GASPI' }, { name: 'Promo', slug: 'anti-gaspi' }, { name: 'Gaspacho' }].map(G.estCategorie), [true, true, true, false]);

  // --- appli : réservation, commande, vente
  const J = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  sandbox.__d20 = J(20); sandbox.__d200 = J(200);
  run(`App.current = 'x'; App.go = () => {}; Paniers.render = Ventes.render = Stock.render = Promos.render = () => {};
    Store.state.stockM = [{ id: 'sp', name: 'Sprats', meatType: 'Poisson', variants: [
      { id: 'v1', mode: 'gram', value: 100, sku: 'SPR100', costUnit: 1, priceTTC: 5, lots: [{ id: 'A', lotNumber: 'LA', dluo: __d20, qtyGeneral: 3, qtyEvent: 1, costUnit: 1 }, { id: 'B', lotNumber: 'LB', dluo: __d200, qtyGeneral: 10, qtyEvent: 0, costUnit: 1 }] },
      { id: 'v2', mode: 'gram', value: 250, sku: '', costUnit: 1, priceTTC: 11, lots: [{ id: 'C', lotNumber: 'LC', dluo: __d20, qtyGeneral: 2, qtyEvent: 0 }] }] }];
    __site = () => Woo.stockItems(['SPR100'])[0].stock; __pushed = []; Woo.pushStock = async s => { __pushed.push(s[0] + ':' + __site()); return null; };`);
  eq('78e lots proposés : date courte, avec SKU', run(`Gaspi.lots().map(r => r.l.id)`), ['A']);
  eq('78e stock du site avant', run(`__site()`), 14);
  run(`__e = { id: 'mabc12xyz9k', pId: 'sp', vId: 'v1', lId: 'A', lot: 'LA', dluo: __d20, name: 'Sprats', label: '100G', sku: 'SPR100', agSku: 'AG-SPR100-XYZ9K', qty: 2, regular: 5, sale: 3.5, until: __d20, ts: 1, status: 'creating', orders: {} };
    Store.state.inventory.gaspi = [__e]; Store.sb = {}; Store.remote = true; Store.session = {}; __calls = [];
    WooCmd._invoke = async b => { __calls.push(b); return b.action === 'gaspi-creer' ? { ok: true, id: 700, sku: 'AG-SPR100-XYZ9K', url: 'https://x/y', regular: 5 } : { ok: true }; };`);
  await run(`Gaspi.create('mabc12xyz9k')`);
  eq('78f en ligne : 2 réservés, la fiche normale passe à 12, le lot ne bouge pas', run(`[__e.status, __e.siteId, __pushed.pop(), Gaspi.free(Store.state.stockM[0].variants[0].lots[0]), Store.state.stockM[0].variants[0].lots[0].qtyGeneral]`), ['live', 700, 'SPR100:12', 2, 3]);
  // Commande : 1 anti-gaspi + 1 normal du même article
  run(`__o = { id: 9001, number: '9001', status: 'processing', total: 8.5, billing: { first_name: 'Léa', last_name: 'T' }, items: [
      { name: 'Sprats 100g (anti-gaspi)', sku: 'AG-SPR100-XYZ9K', product_id: 700, qty: 1, subtotal: 3.5, total: 3.5 }, { name: 'Sprats - 100g', sku: 'SPR100', product_id: 50, qty: 1, subtotal: 5, total: 5 }] };
    __rec = WooCmd.toBasket(__o).rec; Store.state.baskets = [__rec]; Gaspi.record(9001, __o.items); Gaspi.record(9001, __o.items);`);
  eq('78g panier : lot déjà choisi pour l’anti-gaspi, libre pour l’autre', run(`__rec.items.map(i => [i.sku, i.price, i.lotId, !!i.gaspi])`), [['SPR100', 3.5, 'A', true], ['SPR100', 5, '', false]]);
  eq('78g reste 1 ; commande relue deux fois = comptée une fois', run(`[Gaspi.sold(__e), Gaspi.left(__e), WooCmd.missingLines(__rec).length]`), [1, 1, 0]);
  eq('78g site : 14 − 2 commandés − 1 encore réservé = 11', run(`__site()`), 11);
  run(`U.ask = async () => true; U.confirm = async () => true; Ventes.loadFromBasket = (r, l) => { __lines = l; };`);
  await run(`Paniers._sendRecToSale(__rec)`);
  eq('78h ticket : deux lignes séparées (prix et lot), anti-gaspi pris où est le lot', run(`__lines.map(l => [l.qty, l.price, l.src, l.lotId])`), [[1, 3.5, 'event', 'A'], [1, 5, 'event', '']]);
  run(`__s = { id: 's', ts: Date.now(), items: [], total: 0, undoOps: [] }; Ventes._deductSale(__s, [{ kind: 'M', pId: 'sp', vId: 'v1', name: 'Sprats', label: '100G', qty: 1, price: 3.5, src: 'event', lotId: 'A' }, { kind: 'M', pId: 'sp', vId: 'v1', name: 'Sprats', label: '100G', qty: 1, price: 5, src: 'general', lotId: 'B' }], 'event'); Store.state.baskets = [];`);
  eq('78h vente validée : le vrai lot baisse, le stock du site ne change pas (11)', run(`[Gaspi._lotQty(Store.state.stockM[0].variants[0].lots[0]), __site()]`), [3, 11]);
  // Dernier sachet vendu → la fiche quitte le site, plus rien de réservé
  run(`Gaspi.record(9002, [{ sku: 'AG-SPR100-XYZ9K', product_id: 0, qty: 1 }]); __calls = []`);
  await run(`Gaspi.tick()`);
  eq('78i épuisé : retrait demandé pour NOTRE copie, ligne fermée', run(`[__calls, __e.status, Gaspi.reserved().size]`), [[{ action: 'gaspi-retirer', ref: 'mabc12xyz9k', id: 700 }], 'sold', 0]);
  run(`__pushed = []; Gaspi.record(9002, [], true)`);
  eq('78i commande annulée après le retrait : le stock normal est renvoyé (14 − 2 sortis = 12)', run(`[Gaspi.sold(__e), __pushed]`), [1, ['SPR100:12']]);
  // Date passée : les invendus reviennent ; le site ne répond pas : rien n'est fermé
  run(`__e2 = { ...__e, id: 'e2zzzz', status: 'live', siteId: 701, until: '2020-01-01', orders: {}, qty: 2 }; Store.state.inventory.gaspi = [__e2]; __pushed = []; __ok = false; WooCmd._invoke = async () => __ok ? { ok: true } : { ok: false, error: 'panne' };`);
  await run(`Gaspi.tick()`);
  eq('78j site en panne : toujours en ligne, toujours réservé (12 − 2 = 10)', run(`[__e2.status, __site()]`), ['live', 10]);
  run(`__ok = true; __e2.triedAt = 0`); await run(`Gaspi.tick()`);
  eq('78j date passée : fermée, 2 invendus rendus au stock normal (10 → 12)', run(`[__e2.status, __pushed]`), ['expired', ['SPR100:12']]);
  run(`__e3 = { ...__e2, id: 'e3zzzz', status: 'live', until: __d200, qty: 3 }; Store.state.inventory.gaspi = [__e3]; Store.state.stockM[0].variants[0].lots[0].qtyGeneral = 1; Store.state.stockM[0].variants[0].lots[0].qtyEvent = 0`);
  eq('78j lot vendu ailleurs : il manque 2 sachets', run(`Gaspi.missing(__e3)`), 2);

  // --- étape 1 : promo sur UNE variante, prix tapé à la main
  run(`Promos._cat = { cats: [], byId: new Map(), items: [{ id: 72, parent: 50, name: 'Sprats — 100g', sku: 'spr100', regular: 5, cats: [] }, { id: 73, parent: 50, name: 'Sprats — 250g', sku: 'SPR250', regular: 11, cats: [] }] }; Promos.loadCatalogue = () => {}; Store.state.promos = []; window.scrollTo = () => {};
    Promos.startVariant({ sku: 'SPR100', name: 'Sprats 100G', pct: 22, price: 3.9, ref: 5, lot: { n: 'LA', dluo: __d20 } });`);
  eq('78k seule la variante du lot, au prix tapé (3,90) et pas à −22 % (3,90 = 5 × 0,78)', run(`Promos.rows(Promos.draft).map(r => [r.id, r.sale])`), [[72, 3.9]]);
  run(`Promos.setPrice(72, '3.75')`);
  eq('78k prix tapé gardé, prix impossible refusé', run(`(Promos.setPrice(72, '6'), Promos.rows(Promos.draft)[0].sale)`), 3.75);
  run(`Promos.send = async () => {}`); await run(`Promos.save()`);
  sandbox.__P1 = run(`Store.state.promos[0]`);
  eq('78l promo enregistrée : une ligne, lot noté, remise réelle 25 % (3,75 / 5)', run(`[__P1.lines.length, __P1.lines[0].sale, __P1.prices, __P1.lot.n, Promos.pctOf(__P1)]`), [1, 3.75, { 72: 3.75 }, 'LA', 25]);
  eq('78l pastille du site : même remise que l’appli', P.remise(JSON.parse(JSON.stringify(sandbox.__P1)), 50), 25);
  run(`Promos.edit(__P1.id); Promos.set('pct', 10)`);
  eq('78l nouvelle remise : prix recalculé (5 × 0,9)', run(`Promos.rows(Promos.draft)[0].sale`), 4.5);
  // --- produit entier et filtres (Antho 2026-12-28)
  run(`Promos.startVariant({ sku: 'spr100', name: 'Sprats', whole: true, pct: 20, price: 3.9, ref: 5, lot: { n: 'LA', dluo: __d20 } });`);
  eq('78m tout le produit : toutes les variantes à −20 %, sans prix à la main', run(`[Promos.draft.extra, Promos.rows(Promos.draft).map(r => [r.id, r.sale])]`), [[50], [[72, 4], [73, 8.8]]]);
  run(`__rowsF = [{ p: { name: 'Sprats', meatType: 'Poisson' }, v: { sku: 'SPR100' }, l: { lotNumber: 'LA' }, label: '100G' }, { p: { name: 'Oreille de bœuf', meatType: 'Bœuf' }, v: { sku: 'OBO' }, l: { lotNumber: 'LB' }, label: '200G' }]`);
  const F = (q, meat) => run(`(Gaspi._flt = { q: ${JSON.stringify(q)}, meat: ${JSON.stringify(meat)} }, Gaspi._filterRows(__rowsF).map(r => r.l.lotNumber))`);
  eq('78n filtres des lots : viande, mots dans le désordre, n° de lot, rien', [F('', 'Bœuf'), F('100 sprat', ''), F('lb', ''), F('sprats', 'Bœuf'), F('', '')], [['LB'], ['LA'], ['LB'], [], ['LA', 'LB']]);
  run(`Gaspi._flt = { q: '', meat: '' }; Promos.draft = null`);
}

/* ══════════ 79. RACCOURCIS ENTRE PAGES (Antho 2026-12-28) ══════════
   a) Retour d'événement : emplacement (centimes dans l'agenda) et km de l'agenda, sinon la fiche. 45,50 € et 80 km ; 7 L/100 à 2 €/L → 80 × 0,07 × 2 = 11,20 €, + 5 € de péages (fiche) = 16,20 €.
   b) Stock faible → Achats. Spratt au kilo : 100G + 250G = une ligne de 1 kg. Sabot à la pièce : seuil 10, stock 3 → 7. Boucles : prix pour un lot de 100, seuil 150, stock 20 → il manque 130 = 2 lots.
   d) Étiquettes depuis un lot : produit, lot, DLUO déjà choisis. */
async function t79() {
  reset({ fuelConsumption: 7, fuelPrice: 2, events: ['Marché de Noël', 'Salon'], eventInfo: { 'Marché de Noël': { stand: 30, km: 50, tolls: 5 }, Salon: { stand: 100, km: 200 } }, suppliers: [{ id: 's1', name: 'Alpha', types: ['mastication'], vatRate: 5.5 }, { id: 's2', name: 'Beta', types: ['matiere'] }] });
  run(`Object.assign(__k79 = {}, { toast: U.toast, vr: Ventes.render, ar: Achats.render, pr: Paniers.render, conf: U.confirm, ask: U.ask, modal: U.modal, draw: Etiq.draw, load: Ventes._loadAgenda, lfb: Ventes.loadFromBasket, sw: Paniers._stockWarn });
    __t = []; U.toast = m => __t.push(m); Ventes.render = Achats.render = Paniers.render = () => {}; U.modal = () => {}; Etiq.draw = () => {}; Paniers._stockWarn = () => {}; window.scrollTo = () => {}; App.go = p => { __went = p; };
    StoreAg.events = [{ id: 'e1', kind: 'evenement', nom: 'marché de noel ', date: '2026-12-20', km: 80, emplacement: 4550 }, { id: 'e2', kind: 'livraison', nom: 'Salon', date: '2026-12-20', km: 3 }, { id: 'e3', nom: 'Marché de Noël', date: '2025-12-20', km: 70, emplacement: 0 }, { id: 'e4', nom: 'Marché de Noël', date: '2026-12-21', km: '', emplacement: '', supprime: true }];
    Ventes.retourData = { days: [], cashDate: '2026-12-20', standFees: {}, cashStandFee: '' };`);
  eq('79a emplacement et km de l\'agenda, péages de la fiche', run(`(Ventes.setDayEventName('2026-12-20', 'Marché de Noël'), [Ventes.retourData.standFees['2026-12-20'], Ventes.retourData.travelDet['2026-12-20'].km, Ventes.retourData.travel['2026-12-20'], __t.length])`), [45.5, 80, 16.2, 1]);
  eq('79a rien dans l\'agenda ce jour-là : la fiche, sans message', run(`(Ventes.setDayEventName('2026-12-22', 'Salon'), [Ventes.retourData.standFees['2026-12-22'], Ventes.retourData.travelDet['2026-12-22'].km, __t.length])`), [100, 200, 1]);
  eq('79a emplacement gratuit (0 noté) : pas remplacé par la fiche', run(`(Ventes.setDayEventName('2025-12-20', 'Marché de Noël'), Ventes._eventFees('2025-12-20', 'Marché de Noël').stand)`), 0);
  eq('79a montant déjà tapé : gardé', run(`(Ventes.retourData = { standFees: { '2026-12-20': 12 }, travel: { '2026-12-20': 9 } }, Ventes.setDayEventName('2026-12-20', 'Marché de Noël'), [Ventes.retourData.standFees['2026-12-20'], Ventes.retourData.travel['2026-12-20']])`), [12, 9]);
  eq('79a ventes espèces : même reprise', run(`(Ventes.retourData = { cashDate: '2026-12-20', cashStandFee: '' }, Ventes.setCashEventName('Marché de Noël'), [Ventes.retourData.cashStandFee, Ventes.retourData.cashTravel])`), [45.5, 16.2]);
  eq('79a nouvel événement dans l\'agenda : dernière édition, sinon la fiche, sinon rien', run(`[Ag.habitude('MARCHE de Noël'), Ag.habitude('Salon'), Ag.habitude('Inconnu')]`), [{ km: '80', emplacement: '45,50' }, { km: '200', emplacement: '100,00' }, { km: '', emplacement: '' }]);

  run(`Store.state.catalogM = [{ id: 'c1', name: 'Spratt', mainSupplierId: 's1', suppliers: [{ supplierId: 's1', price: 10, unit: 'kilo' }], variants: [] }, { id: 'c2', name: 'Sabot', mainSupplierId: 's1', suppliers: [{ supplierId: 's1', price: 1, unit: 'piece' }], variants: [] }];
    Store.state.stockM = [{ id: 'sp', name: 'Spratt', meatType: 'Poisson', catalogId: 'c1', variants: [{ id: 'a', mode: 'gram', value: 100, low: 5, lots: [{ id: 'L1', lotNumber: '338', dluo: '2027-05-12', qtyGeneral: 2, qtyEvent: 0 }] }, { id: 'b', mode: 'gram', value: 250, low: 5, lots: [{ id: 'L2', lotNumber: '', qtyGeneral: 1, qtyEvent: 0 }] }] },
      { id: 'sa', name: 'Sabot', catalogId: 'c2', variants: [{ id: 'u', mode: 'piece', value: 1, low: 10, costUnit: 1, lots: [{ id: 'L3', lotNumber: 'S1', qtyGeneral: 3, qtyEvent: 0 }] }] }];
    Store.state.materials = [{ id: 'm1', kind: 'bouclerie', product: 'Boucle', variant: '20 mm', qty: 20, low: 150, costTotal: 10, costQtyPer: 100, supplierId: 's2' }]; Store.state.consumables = []; Store.state.purchases = [];
    Achats._d = null; Achats._editId = ''; Achats._dirty = false; Achats.mode = 'list'; Achats._draftLoaded = true; Achats._touch = function () { this._dirty = true; };`);   // un cas plus haut remplace _touch
  await run(`Achats.orderFrom(['M|sp|a', 'M|sp|b', 'M|sa|u'])`);
  const L = `Achats._d.lines.map(l => [l.cat, l.ref, l.label, l.qty, l.unit, l.vId || '', l.toStock])`;
  eq('79b commande à recevoir, fournisseur et TVA repris', run(`[__went, Achats.mode, Achats._d.pending, Achats._d.supplierId, Achats._d.vatRate]`), ['achats', 'edit', true, 's1', 5.5]);
  eq('79b au kilo : une ligne pour les deux sachets ; à la pièce : ce qui manque', run(L), [['mastication', 'sp', 'Spratt', 1, 'kg', '', true], ['mastication', 'sa', 'Sabot', 7, 'pièce', 'u', true]]);
  await run(`Achats.orderFrom(['M|sa|u'])`);
  eq('79b deuxième clic, même fournisseur : pas de doublon', run(`Achats._d.lines.length`), 2);
  run(`__asked = 0; U.confirm = async () => { __asked++; return false; };`); await run(`Achats.orderFrom(['MT|m1|'])`);
  eq('79b autre fournisseur : on demande, refus = la saisie reste', run(`[__asked, Achats._d.supplierId, Achats._d.lines.length]`), [1, 's1', 2]);
  run(`Achats.save()`);
  eq('79b enregistrée : à recevoir, rien en stock, plus proposée à la commande', run(`[Store.state.purchases.length, Store.state.purchases[0].pending, Store.state.stockM[1].variants[0].lots.length, !!Achats.pendingOf('M|sa|u'), !!Achats.pendingOf('M|sp|b'), !!Achats.pendingOf('MT|m1|')]`), [1, true, 1, true, true, false]);
  await run(`Achats.orderFrom(['MT|m1|'])`);
  eq('79b matière achetée par lot de 100 : 2 lots', run(L), [['matiere', 'm1', 'Boucle 20 mm', 2, 'lot', '', true]]);
  run(`Achats._d = null; Achats.mode = 'list'; Achats._dirty = false; App.isTeam = true; __n = Stock._buyBtn({ key: 'M|sa|u' }); App.isTeam = false;`);
  eq('79b équipe : pas de bouton (Achats réservé à l\'admin)', run(`__n`), '');

  eq('79d étiquettes : lot numéroté → quantités ; sans numéro → choix du lot', run(`(Etiq.openLot('sp', 'a', 'L1'), __e = [Etiq._s.step, Etiq._s.pId, Etiq._s.lot, Etiq._s.dluo], Etiq.openLot('sp', 'b', 'L2'), __e.concat([Etiq._s.step, Etiq._s.pId]))`), ['qty', 'sp', '338', '2027-05-12', 'lot', 'sp']);
  run(`Etiq._s = null; StoreAg.events = []; Ventes.cart = []; Ventes.retourData = null; Paniers.basket = []; U.toast = __k79.toast; Ventes.render = __k79.vr; Achats.render = __k79.ar; Paniers.render = __k79.pr; U.confirm = __k79.conf; U.ask = __k79.ask; U.modal = __k79.modal; Etiq.draw = __k79.draw; Paniers._stockWarn = __k79.sw;`);
}

/* ══════════ 80. ARTISANAT : MOUSQUETONS PAR LARGEUR ET COULEUR (Antho 2026-12-29) ══════════
   mousqueton 20mm : Argent 1 €, Laiton 2 €, noir sans prix (et saisi « en m » par erreur) ; TVA 20 % non récupérée → moyenne (1 + 2) / 2 × 1,2 = 1,80 €, de 1,20 à 2,40 €.
   Tous modèles 20mm (avec le sécurisé à 4 €) : (1 + 2 + 4) / 3 × 1,2 = 2,80 €. Laisse : 1 m de sangle à 1,20 € + 1 mousqueton + 20 min à 12 €/h = 4 € → fiche 7,00 € ; avec le laiton 7,60 €. */
function t80() {
  reset({ laborRate: 12, materialKinds: [{ value: 'sangle', label: 'Sangle' }, { value: 'autre', label: 'Autre' }] });
  run(`__m = (id, kind, product, variant, costUnit, qty, unit) => ({ id, kind, product, variant, name: product + ' ' + variant, costUnit, qty, unit: unit || 'piece', costTax: 'HT', costVat: 20 });
    Store.state.materials = [__m('s', 'sangle', 'Noir', '20mm', 1, 50, 'm'), __m('a', 'mousqueton', 'mousqueton 20mm', 'Argent', 1, 3), __m('l', 'mousqueton', 'mousqueton 20mm', 'Laiton', 2, 9), __m('n', 'mousqueton', 'mousqueton 20mm', 'noir', 0, 0, 'm'),
      __m('x', 'mousqueton', 'mousqueton Securisé 20mm', 'Argent', 4, 5), __m('g', 'mousqueton', 'mousqueton 25mm', 'Argent', 9, 99), __m('b20', 'bouton-de-col', 'Boucle', '20mm', 1, 1), __m('b25', 'bouton-de-col', 'Boucle', '25mm', 1, 80)]; Accessoires._famC = null;
    __f = k => Accessoires.families().find(x => x.key === k); __r = x => Math.round(x * 100) / 100;`);
  eq('80a catégorie absente du référentiel mais utilisée : toujours proposée', run(`Store.materialKinds().map(k => [k.value, k.label])`), [['autre', 'Autre'], ['bouton-de-col', 'Bouton de col'], ['mousqueton', 'Mousqueton'], ['sangle', 'Sangle']]);
  eq('80b moyenne sans les références à 0 €, écart et manquants', run(`(f => [__r(f.avgCost), __r(f.avgCostHT), __r(f.minCost), __r(f.maxCost), f.noPrice, f.count])(__f('mousqueton:mousqueton 20mm'))`), [1.8, 1.5, 1.2, 2.4, 1, 3]);
  eq('80b tous modèles : sécurisé compris, nom distinct', run(`(f => [f.label, __r(f.avgCost)])(__f('size:mousqueton:20mm'))`), ['Mousqueton 20mm (tous modèles)', 2.8]);
  run(`Store.state.materials.filter(m => m.kind === 'mousqueton').forEach(m => { m.__c = m.costUnit; m.costUnit = 0; }); Accessoires._famC = null;`);
  eq('80b aucun prix : 0, pas d\'erreur', run(`__f('mousqueton:mousqueton 20mm').avgCost`), 0);
  run(`Store.state.materials.forEach(m => { if ('__c' in m) { m.costUnit = m.__c; delete m.__c; } }); Accessoires._famC = null; Accessoires._gmHw = []; Accessoires._gmHwW = '20mm'; Accessoires._gmHwN = 1; Accessoires.gmHwAdd();`);
  eq('80c pièce proposée à la famille : le mousqueton de la largeur, sans le sécurisé', run(`Accessoires._gmHw[0].key`), 'mousqueton:mousqueton 20mm');
  run(`__a = { id: 'z', name: 'Laisse', category: 'Laisse', mainWidth: '20mm', strapWidths: ['20mm'], laborMinutes: 20, coefficient: 2, fabSegments: [], bom: [{ familyKey: 'sangle:20mm', qty: 1 }, { familyKey: 'mousqueton:mousqueton 20mm', qty: 1 }] }; Accessoires._fabBuild(__a);`);
  eq('80d fabrication : le plus fourni d\'abord, coût réel et coût de la fiche', run(`(r => [Accessoires._fabBom[0].materials.map(m => m.id), __r(r.cost), __r(r.fiche), r.noPrice])(Accessoires._fabRealCost(__a))`), [['l', 'a', 'n'], 7.6, 7, []]);
  run(`Accessoires._fabBom[0].selectedId = 'n';`);
  eq('80d couleur sans prix : signalée', run(`(r => [__r(r.cost), r.noPrice])(Accessoires._fabRealCost(__a))`), [5.2, ['mousqueton 20mm noir']]);
  run(`__a.bom[1].familyKey = 'bouton-de-col:Boucle'; Accessoires._fabBuild(__a);`);
  eq('80e famille aux largeurs mélangées : seulement celle de la sangle', run(`Accessoires._fabBom[0].materials.map(m => m.id)`), ['b20']);
}

/* ══════════ 81. CALCULATEUR : METTRE LA PESÉE EN STOCK (Antho 2026-12-29) ══════════
   20 mousquetons argent = 500 g → 25 g pièce. 875 g pesés = 35 pièces. Sangle 20mm : 30 m = 600 g → 20 g/m ; 168 g = 8,4 m. */
function t81() {
  reset({ widths: ['20mm'], strapWeights: { 'sangle|Classique 20mm': { w: 600, q: 30 } }, calcRefMode: { sangle: 'shared' } });
  run(`__r0 = Calc.render; __t0 = U.toast; __bad = 0; U.toast = (m, b) => { if (b) __bad++; }; Calc.render = () => {};
    __m = (id, kind, product, variant, qty, unit, x) => ({ id, kind, product, variant, name: product + ' ' + variant, qty, unit, ...(x || {}) });
    Store.state.materials = [__m('a', 'mousqueton', 'mousqueton 20mm', 'Argent', 12, 'piece', { refWeight: 500, refQty: 20 }), __m('n', 'mousqueton', 'mousqueton 20mm', 'noir', 0, 'm'), __m('g', 'mousqueton', 'mousqueton 25mm', 'Argent', 0, 'piece'), __m('x', 'mousqueton', 'mousqueton Securisé 20mm', 'Argent', 0, 'piece'),
      __m('s1', 'sangle', 'Blanc', '20mm', 60, 'm', { rolls: [{ id: 'r1', label: 'Rouleau 1', qty: 30, entame: false }, { id: 'r2', label: 'Rouleau 2', qty: 30, entame: false }] }), __m('s2', 'sangle', 'Noir', '20mm', 0, 'm'), __m('s3', 'sangle', 'Noir', '25mm', 0, 'm')];
    __q = id => Store.material(id).qty;`);
  eq('81a même modèle et largeur : référence reprise ; autre largeur ou sécurisé : non', run(`['a', 'n', 'g', 'x'].map(i => { const r = Calc.itemRef(Store.material(i)); return r ? [r.w / r.q, r.from ? r.from.id : ''] : null; })`), [[25, ''], [25, 'a'], null, null]);
  eq('81b remplacer', run(`(Calc.pickRef('m:a'), Calc.measured = 875, Calc.toStock('set'), [__q('a'), Calc.measured])`), [35, 0]);
  eq('81b double clic : rien de plus', run(`(Calc.toStock('add'), [__q('a'), __bad])`), [35, 1]);
  eq('81b ajouter un deuxième sachet (pièces entières)', run(`(Calc.measured = 260, Calc.toStock('add'), __q('a'))`), 45);
  eq('81c pièce notée en mètres : comptée et enregistrée en pièces', run(`(Calc.pickRef('m:n'), Calc.measured = 250, __md = Calc.mode, Calc.toStock('set'), [__md, __q('n'), Store.material('n').unit])`), ['pcs', 10, 'piece']);
  eq('81d largeur partagée : la couleur doit être choisie', run(`(Calc.pickRef('w:sangle|Classique 20mm'), Calc.measured = 168, __bad = 0, Calc.toStock('add'), [Calc.stockTargets().map(m => m.id), __bad, __q('s1'), __q('s2')])`), [['s1', 's2'], 1, 60, 0]);
  eq('81d nouveau rouleau, noté entamé', run(`(Calc.pickStock('s2'), Calc.toStock('add'), [__q('s2'), Store.material('s2').rolls.map(r => [r.label, r.qty, r.entame])])`), [8.4, [['Rouleau 1', 8.4, true]]]);
  eq('81d rouleau corrigé, l\'autre intact', run(`(Calc.pickStock('s1'), Calc.pickRoll('r2'), Calc.measured = 168, Calc.toStock('set'), [__q('s1'), Store.material('s1').rolls.map(r => [r.qty, r.entame])])`), [38.4, [[30, false], [8.4, true]]]);
  eq('81e référence manuelle : pas de stock possible', run(`(Calc.pickRef(''), Calc.stockTargets().length)`), 0);
  run(`Calc.render = __r0; U.toast = __t0; Calc.refSel = ''; Calc.measured = 0;`);
}

/* ══════════ 90. AVOIRS ET CODE DU SITE (avoirs.js, avoir.ts, Antho 2026-12-29) ══════════
   Zoomies, 5 % reversés : 36,10 → 1,81 (1,805 arrondi) et 17,58 → 0,88. */
async function t90() {
  const A = await import(path.join(__dirname, '..', 'supabase', 'functions', 'woo-commandes', 'avoir.ts'));
  reset({ partners: [{ id: 'z', name: 'Zoomies', clientId: 'c1', autoAvoir: true, codes: [{ id: 'k', code: 'Zoomies', discPct: 5, affPct: 5 }], paid: {} }] });
  run(`Store.state.clients = [{ id: 'c1', name: 'Alizée P', firstName: 'Alizée', email: 'A@x.fr', dogs: [], balance: 0, balanceLog: [], balMig: true }];
    __ts = new Date(2026, 11, 6).getTime();
    __sale = (id, price) => ({ id, ts: __ts, discountPct: 5, discountCode: 'zoomies', partnerId: 'z', partnerPct: 5, customerName: 'G', total: price, items: [{ kind: 'M', price, qty: 1 }] });
    Store.state.sales = [__sale('s1', 36.10), __sale('s2', 17.58)]; __c = Store.state.clients[0]; __p = Store.state.settings.partners[0];`);
  eq('90a gains du mois passés en avoir', run(`[Partners.autoTick(), __c.balance]`), [true, 2.69]);
  eq('90a rejoué : rien ne bouge', run(`[Partners.autoTick(), __c.balance, __c.balanceLog.length]`), [false, 2.69, 1]);
  run(`Store.state.sales[1].cancelled = true`);
  eq('90b vente annulée : gain repris', run(`[Partners.autoTick(), __c.balance]`), [true, 1.81]);
  run(`Store.state.sales[0].cancelled = true`);
  eq('90b dernière vente du mois annulée : retour à 0', run(`[Partners.autoTick(), __c.balance]`), [true, 0]);
  run(`__p.paid = { '2026-12': { amount: 5 } }`);
  eq('90b mois payé en argent : jamais repris', run(`[Partners.autoTick(), __c.balance]`), [false, 0]);
  /* Commande du site : 40 € d'articles, 2 € de code Zoomies (5 %), 8,63 € d'avoir */
  run(`Clients.adjustBalance('Alizée P', 8.63, 'x'); __c.avoir = { code: 'AVOIR-ALIZEE', since: Date.parse('2026-12-01') };
    __o = { id: 900, number: '900', status: 'processing', date: '2026-12-20T10:00:00Z', total: 29.37, discount_total: 10.63, coupons: ['zoomies', 'avoir-alizee'], coupons_det: [{ code: 'zoomies', amount: 2 }, { code: 'avoir-alizee', amount: 8.63 }],
      billing: { first_name: 'Alizée', last_name: 'P' }, shipping: {}, items: [{ name: 'X', sku: '', qty: 1, subtotal: 40, total: 29.37 }] };
    __rec = WooCmd.toBasket(__o).rec;`);
  eq('90c avoir séparé de la réduction', run(`[__rec.reduction, __rec.reductionCode, __rec.woo.avoir, WooCmd.amounts(__rec).produits]`), [5, 'zoomies', 8.63, 38]);
  eq('90c avoir seul : aucun code de réduction', run(`(() => { const r = WooCmd.toBasket({ ...__o, discount_total: 8.63, coupons: ['avoir-alizee'], coupons_det: [__o.coupons_det[1]] }).rec; return [r.reduction, r.reductionCode]; })()`), [0, '']);
  eq('90d avoir dépensé retiré une seule fois', run(`[Avoirs.reconcile([{ id: 900, status: 'processing', data: __o }]), Avoirs.reconcile([{ id: 900, status: 'completed', data: __o }]), __c.balance]`), [1, 0, 0]);
  eq('90d paiement en cours : pas encore retiré', run(`Avoirs.reconcile([{ id: 901, status: 'pending', data: { ...__o, id: 901 } }])`), 0);
  eq('90d commande d’avant la liaison ignorée', run(`Avoirs.reconcile([{ id: 800, status: 'completed', data: { ...__o, id: 800, date: '2026-11-01T10:00:00Z' } }])`), 0);
  eq('90e annulée : avoir rendu, une fois', run(`[Avoirs.reconcile([{ id: 900, status: 'refunded', data: __o }]), Avoirs.reconcile([{ id: 900, status: 'refunded', data: __o }]), __c.balance]`), [1, 0, 8.63]);
  eq('90f ticket : avoir de la commande, sans toucher au solde', run(`(() => { Ventes._woo = { avoir: 8.63 }; Ventes.customerName = 'Alizée P'; Ventes.balOn = false; const r = Ventes._balApplied(38); Ventes._woo = null; return [r, Ventes._balApplied(38)]; })()`), [8.63, 0]);
  eq('90g événement : montant déduit, jamais plus que l’avoir', run(`(() => { Repertoire = { render() {} }; U.toast = () => {}; U.closeModal = () => {}; return [Avoirs.use('c1', 10, ''), Avoirs.use('c1', '5', 'Marché'), __c.balance, __c.balanceLog[0].note]; })()`), [false, true, 3.63, 'Avoir utilisé — Marché']);
  eq('90h noms de code refusés', run(`[Avoirs._check('ZOOMIES', 'c1') !== '', Avoirs._check('a b', 'c1') !== '', Avoirs._check('AVOIR-ALIZEE', 'c2') !== '', Avoirs._check('AVOIR-ALIZEE', 'c1')]`), [true, true, true, '']);
  run(`Store.state.clients.push({ id: 'c5', name: 'Léa', dogs: [], balance: 0, balanceLog: [], balMig: true, avoir: { code: 'AVOIR-LEA', since: 1 } }, { id: 'c6', name: 'Sans rien', dogs: [], balance: 0, balanceLog: [] })`);
  eq('90m code préparé à 0 € : visible dans la liste', run(`Avoirs.list().map(c => c.id)`), ['c1', 'c5']);
  eq('90m premier avoir : la fiche est à renvoyer au site', run(`(() => { const c = Clients.find('Léa'), a = Avoirs._sig(c); Clients.adjustBalance('Léa', 2, 'x'); return a !== Avoirs._sig(c); })()`), true);
  /* Relais */
  const c = { id: 'c1', email: 'A@x.fr', balance: 8.63, balanceLog: [{ amount: 8.63 }], avoir: { code: 'AVOIR-ALIZEE', since: Date.parse('2026-12-01') } };
  const o = (id, status, amount, date) => ({ id, status, data: { date: date || '2026-12-20T10:00:00Z', coupons_det: [{ code: 'avoir-alizee', amount }] } });
  eq('90i commande pas encore reprise par l’appli : déjà retirée', A.restant(c, [o(1, 'processing', 5)]), 3.63);
  eq('90i commande déjà sur la fiche : pas retirée deux fois', A.restant({ ...c, balance: 3.63, balanceLog: [{ amount: 8.63 }, { amount: -5, woo: 1 }] }, [o(1, 'completed', 5)]), 3.63);
  eq('90i annulée, appli fermée : rendue', A.restant({ ...c, balance: 3.63, balanceLog: [{ amount: 8.63 }, { amount: -5, woo: 1 }] }, [o(1, 'cancelled', 5)]), 8.63);
  eq('90i paiement en cours bloqué, ancienne commande ignorée, jamais négatif', [A.restant(c, [o(1, 'pending', 5)]), A.restant(c, [o(1, 'completed', 5, '2026-11-01T00:00:00Z')]), A.restant(c, [o(1, 'processing', 50)])], [3.63, 8.63, 0]);
  const v = A.voulu(c, 3.63, 2);
  eq('90j un seul usage de plus, réservé à son email', [v.amount, v.usage_limit, v.email_restrictions, v.date_expires], ['3.63', 3, ['a@x.fr'], null]);
  eq('90j avoir à 0 : code éteint, jamais illimité', [A.voulu(c, 0, 0).usage_limit, !!A.voulu(c, 0, 0).date_expires], [1, true]);
  eq('90j déjà à jour', [A.pareil({ ...v, date_expires: null }, v), A.pareil({ ...v, amount: '8.63' }, v)], [true, false]);
  const m = r => ({ discount_type: 'fixed_cart', meta_data: r ? [{ key: '_touffu_avoir', value: r }] : [] });
  eq('90k ne touche jamais au code d’un autre', [A.verdict(null, c), A.verdict(m('c1'), c), A.verdict(m('c9'), c), A.verdict(m(), c), A.verdict({ discount_type: 'percent' }, { ...c, avoir: { adopt: true } }), A.verdict(m(), { ...c, avoir: { adopt: true } })], ['creer', 'ok', 'autre', 'existe', 'type', 'ok']);
  eq('90l montant TTC de chaque code', A.detailCodes({ coupon_lines: [{ code: 'x', discount: '4.17', discount_tax: '0.83' }] }), [{ code: 'x', amount: 5 }]);
}

/* ══════════ 82. ACCESSOIRES FAITS À LA COMMANDE (Antho 2026-12-29) : aucun stock envoyé au site, retour SumUp reconnu par SKU ══════════
   Longe : 20 min à 12 €/h = 4 € de coût, jamais de « manque » ni d'article à traiter. */
async function t82() {
  reset({ laborRate: 12 });
  run(`__a = (id, name, sku) => ({ id, name, category: 'Longe', mainWidth: '20mm', sku, bom: [], laborMinutes: 20, coefficient: 2, stockGeneral: 0, stockEvent: 0 });
    Store.state.stockM = []; Store.state.materials = []; Store.state.catalogA = [__a('c', 'Longe — 5m', 'LONGE-20MM-5M'), __a('s', 'Longe sécu — 5m', 'LONGE-20MM-SECU-5M')]; Store.state.sales = []; Store.state.baskets = [];`);
  eq('82a rien à envoyer au site, même demandé ou avec une pièce finie', run(`(Store.state.catalogA[0].stockGeneral = 1, [Woo.stockItems(null), Woo.stockItems(['LONGE-20MM-SECU-5M']), Woo.lines().map(l => [l.sku, l.stock])])`), [[], [], [['LONGE-20MM-5M', null], ['LONGE-20MM-SECU-5M', null]]]);
  eq('82b SumUp : classique et sécurisé reconnus chacun par leur SKU', run(`(x => ['LONGE-20MM-5M', 'LONGE-20MM-SECU-5M'].map(k => x[k].pId))(Ventes._skuIndex().idx)`), ['c', 's']);
  run(`Store.state.catalogA[0].stockGeneral = 0; __s = { id: 'v', items: [], undoOps: [], total: 0 }; Ventes._deductSale(__s, [{ kind: 'A', pId: 's', vId: '', name: 'Longe sécu — 5m', label: 'Longe', sku: 'LONGE-20MM-SECU-5M', price: 27, qty: 1 }], 'event');`);
  eq('82c vendue sans stock : dans le ticket, avec son coût, sans manque', run(`(i => [i.pId, i.price, Math.round(i.cost * 100) / 100, !!i.missing, i.todo || '', Store.state.catalogA[1].stockEvent])(__s.items[0])`), ['s', 27, 4, false, '', 0]);
}

/* ══════════ 91. COMPTE RENDU URSSAF (Antho 2027-01-01) : total facturé, bon mois, jamais deux fois la même vente ══════════
   Site de décembre : 44,61 (37,81 + 6,80 de port) + 30,30 (chèque attendu) + 20 (passée le 1er déc. à 00 h 30, heure de Paris) = 94,91.
   Direct : 70,30 + (50 + 6,80 de port) + 642,80 de marché = 769,90. Général = 864,81. */
async function t91() {
  reset();
  run(`__o = (id, status, date, total, x) => ({ id, number: String(id), status, date, total, shipping_total: 0, billing: { first_name: 'Client', last_name: 'N' + id }, ...x });
    __v = (id, d, total, x) => ({ id, ts: Date.parse(d), total, channel: 'direct', origin: 'direct', payment: 'virement', items: [], ...x });
    __on = { channel: 'online', origin: 'online', payment: 'stripe' };
    __O = [__o(1, 'completed', '2026-11-28T10:00:00Z', 78), __o(2, 'completed', '2026-12-05T10:00:00Z', 44.61, { shipping_total: 6.8 }), __o(3, 'on-hold', '2026-12-28T10:00:00Z', 30.3),
      __o(4, 'completed', '2026-11-30T23:30:00Z', 20), __o(5, 'cancelled', '2026-12-10T10:00:00Z', 99), __o(6, 'refunded', '2026-12-10T10:00:00Z', 99), __o(7, 'completed', '2026-12-31T23:30:00Z', 55), __o(8, 'completed', '2026-11-29T10:00:00Z', 71.25)];
    __S2 = [__v('a', '2026-12-01T10:00:00Z', 78, { ...__on, wooId: 1, wooOrder: '1' }), __v('b', '2026-12-09T10:00:00Z', 37.81, { ...__on, shippingFeeCollected: 6.8 }), __v('c', '2026-12-04T10:00:00Z', 75, __on),
      __v('d', '2026-12-06T10:00:00Z', 70.3), __v('e', '2026-12-07T10:00:00Z', 50, { delivery: 'livraison', shippingFeeCollected: 6.8, payment: 'cash' }), __v('f', '2026-12-08T10:00:00Z', 642.8, { origin: '', source: 'event', eventName: 'Marché', payment: 'sumup' }),
      __v('g', '2026-12-08T10:00:00Z', 500, { cancelled: true }), __v('h', '2026-11-30T22:00:00Z', 12)];
    __d = Urssaf.build('2026-12', __O, __S2, true);`);
  eq('91a site : total facturé port compris, au mois de la commande', run(`__d.site.map(l => [l.key, l.amount, l.on])`), [['w4', 20, true], ['sc', 75, false], ['w2', 44.61, true], ['w3', 30.3, true]]);
  eq('91b direct : port compris, annulée et autre mois exclus', run(`__d.direct.map(l => [l.key, l.amount, l.on])`), [['sd', 70.3, true], ['se', 56.8, true], ['sf', 642.8, true]]);
  eq('91c totaux', run(`(T => [T.site.t, T.direct.t, T.all.t, T.off, T.offAmount])(Urssaf.totals(__d, '2026-12'))`), [94.91, 769.9, 864.81, 1, 75]);
  eq('91d décocher / cocher', run(`(Store.state.meta.urssafPick = { w3: 0, sc: '2026-12', se: 0 }, (T => [T.site.t, T.direct.t, T.all.t, T.off])(Urssaf.totals(__d, '2026-12')))`), [139.61, 713.1, 852.71, 2]);
  run(`Store.state.meta.urssafPick = {};`);
  eq('91e annulées et remboursées comptées à part, paiement attendu signalé', run(`[__d.skipped, __d.site.find(l => l.key === 'w3').flag]`), [2, 'wait']);
  eq('91f site injoignable : la vente de l’appli est la seule trace, elle compte', run(`Urssaf.build('2026-12', [], [__S2[0], __S2[1]], false).site.map(l => [l.key, l.amount, l.on])`), [['sa', 78, true], ['sb', 44.61, true]]);
  eq('91g vente directe du même montant qu’une commande sans vente : signalée, pas retirée', run(`(d => [d.direct[0].flag, d.direct[0].on])(Urssaf.build('2026-12', [__o(9, 'completed', '2026-12-05T10:00:00Z', 70.3)], [__S2[3]], true))`), ['dup', true]);
  eq('91h centimes : pas d’erreur d’arrondi', run(`Urssaf.totals({ site: [0.1, 0.2, 33.335].map((v, i) => ({ key: 'x' + i, amount: Urssaf._r(v), a: 0, on: true })), direct: [] }, '2026-12').all.t`), 33.64, 0.0001);
  /* Nature : commande 30,30 = 2 + 4,50 de mastication + laisse 17 (sans SKU, devinée) + 6,80 de port au prorata → artisanat 30,30 × 17 / 23,50 = 21,92.
     Vente reliée : 30 d'accessoire + 20 de mastication, 50 + 5 de port → artisanat 33. Panier sur mesure sans vente : achat-revente. */
  run(`__l = (name, sku, total) => ({ name, sku, qty: 1, subtotal: total, total });
    Store.state.stockM = [{ id: 'pm', name: 'Moules', meatType: 'Poisson', variants: [{ id: 'v', mode: 'gram', value: 50, sku: 'MOULES', enabled: true, lots: [] }] }]; Store.state.catalogA = [{ id: 'pa', name: 'Longe', category: 'Longe', sku: 'LONGE-X', bom: [], stockGeneral: 0, stockEvent: 0 }];
    Store.state.settings.wooPaniers = [{ id: 'p', sku: 'PANIER-M', name: 'Panier M' }];
    __N = [__o(20, 'on-hold', '2026-12-28T10:00:00Z', 30.3, { items: [__l('Nerf', 'MOULES', 2), __l('Moules', 'MOULES', 4.5), __l('Laisse Classique - 1m20', '', 17)] }), __o(21, 'completed', '2026-12-02T10:00:00Z', 55, { items: [__l('Panier', 'PANIER-M', 50)] }),
      __o(22, 'completed', '2026-12-03T10:00:00Z', 40, { items: [__l('Panier', 'PANIER-M', 40)] }), __o(23, 'completed', '2026-12-04T10:00:00Z', 25, { items: [__l('Autre nom', 'LONGE-X', 25)] })];
    __NS = [__v('n1', '2026-12-04T10:00:00Z', 50, { ...__on, wooId: 21, items: [{ kind: 'A', pId: 'pa', price: 30, qty: 1 }, { kind: 'M', pId: 'pm', price: 10, qty: 2 }] }),
      __v('n2', '2026-12-05T10:00:00Z', 44.9, { payment: 'sumup', source: 'event', origin: '', eventName: 'Marché', items: [{ kind: 'M', name: 'LONGES 19MM 5M', price: 25, qty: 1 }, { kind: 'M', name: 'Poignée', price: 9.9, qty: 1 }, { kind: 'M', pId: 'pm', name: 'Moules', price: 10, qty: 1 }] })];
    __nd = Urssaf.build('2026-12', __N, __NS, true);`);
  eq('91k part artisanat et part devinée', run(`__nd.site.concat(__nd.direct).map(l => [l.key, l.a, l.u, l.g])`), [['w21', 33, 0, 'm'], ['w22', 0, 0, 'm'], ['w23', 25, 0, 'm'], ['w20', 21.92, 21.92, 'a'], ['sn2', 34.9, 34.9, 'a']]);
  eq('91l tableau achat-revente / artisanat × site / direct', run(`(T => [T.site, T.direct, T.all, T.unsure])(Urssaf.totals(__nd, '2026-12'))`), [{ m: 70.38, a: 79.92, t: 150.3 }, { m: 10, a: 34.9, t: 44.9 }, { m: 80.38, a: 114.82, t: 195.2 }, 2]);
  eq('91m nature choisie par Antho', run(`(Store.state.meta.urssafNat = { w20: 'm' }, (l => [l.a, l.u, l.g])(Urssaf.build('2026-12', __N, [], true).site.find(l => l.key === 'w20')))`), [0, 21.92, 'm']);
  /* Report : chèque du 28 décembre décoché, encaissé en janvier → compté une seule fois, en janvier */
  run(`Store.state.meta.urssafNat = {}; Store.state.meta.urssafPick = { w3: 0, '2026-12': { w1: 0 } }; __t = per => (d => [Urssaf.totals(d, per).site.t, (d.site.find(l => l.key === 'w3') || {}).flag || ''])(Urssaf.full(per, __O, [], true));`);
  eq('91n décochée : reproposée en janvier, pas comptée d’office', run(`[__t('2026-12'), __t('2027-01')]`), [[64.61, 'wait'], [55, 'late']]);
  eq('91o cochée en janvier : comptée là seulement', run(`(Store.state.meta.urssafPick.w3 = '2027-01', [__t('2026-12'), __t('2027-01'), __t('2027-02')])`), [[64.61, 'moved'], [85.3, 'late'], [0, '']]);
  eq('91p trimestre = somme des trois mois', run(`(Store.state.meta.urssafPick = {}, ['2026-T4', '2026-10', '2026-11', '2026-12'].map(p => Urssaf.totals(Urssaf.full(p, __O, __S2, true), p).all.t))`), [1026.06, 0, 161.25, 864.81]);
  /* Alerte : du 1er au 15 */
  run(`__due = (d, f) => { Store.state.settings.urssafFreq = f; const x = Urssaf.due(new Date(d)); return [x.per, x.key, x.state]; };`);
  eq('91q chaque mois', run(`[__due('2027-01-01T08:00', 'month'), __due('2027-01-15T22:00', 'month'), __due('2027-01-16T00:10', 'month')]`), [['2026-12', 'm2026-12', 'now'], ['2026-12', 'm2026-12', 'now'], ['2026-12', 'm2026-12', 'late']]);
  eq('91r chaque trimestre', run(`[__due('2027-01-02T08:00', 'quarter'), __due('2027-03-31T08:00', 'quarter'), __due('2027-04-01T08:00', 'quarter')]`), [['2026-T4', 'q2026-10', 'now'], ['2026-T4', 'q2026-10', 'late'], ['2027-T1', 'q2027-01', 'now']]);
  eq('91s jour choisi, mois court, déjà déclarée, coupée', run(`(Store.state.settings.urssafAlert = { on: true, from: 31, to: 31 }, [__due('2027-02-27T08:00', 'month')[2], __due('2027-02-28T08:00', 'month')[2], (Store.state.meta.urssafDone = { 'm2027-01': '2027-02-28' }, __due('2027-02-28T08:00', 'month')[2]), (Store.state.settings.urssafAlert.on = false, Urssaf._active())])`), ['soon', 'now', 'done', null]);
  run(`Store.state.meta.urssafPick = {}; Store.state.meta.urssafDone = {};`);
  /* Remboursements (Antho 2027-01-01), toujours retirés de leur commande. 30 : 50 = 20 mastication + 30 longe, longe remboursée → 20, sans artisanat.
     31 : 60 (40 % / 60 %), 10 remboursés sans article → 50 dont 30 d'artisanat. 32 : 40, 15 de mastication remboursés en janvier → 25 en décembre, rappel en
     janvier. 33 : remboursée en entier en janvier → absente, rappel en janvier. 34 : remboursée en entier le même mois → absente. */
  run(`__rf = (id, date, total, items = []) => ({ id, date, total, items }); __mix = (a, b) => [__l('Moules', 'MOULES', a), __l('Longe', 'LONGE-X', b)];
    __R = [__o(30, 'completed', '2026-12-02T10:00:00Z', 50, { items: __mix(20, 30), refunds: [__rf(1, '2026-12-03T10:00:00Z', 30, [__l('Longe', 'LONGE-X', 30)])] }),
      __o(31, 'completed', '2026-12-03T10:00:00Z', 60, { items: __mix(24, 36), refunds: [__rf(2, '2026-12-31T22:30:00Z', 10)] }),
      __o(32, 'completed', '2026-12-04T10:00:00Z', 40, { items: __mix(20, 20), refunds: [__rf(3, '2026-12-31T23:30:00Z', 15, [__l('Moules', 'MOULES', 15)])] }),
      __o(33, 'refunded', '2026-12-05T10:00:00Z', 25, { items: [__l('Longe', 'LONGE-X', 25)], refunds: [__rf(4, '2027-01-08T10:00:00Z', 25)] }),
      __o(34, 'refunded', '2026-12-06T10:00:00Z', 99, { refunds: [__rf(5, '2026-12-07T10:00:00Z', 99)] })];
    __rl = p => Urssaf.full(p, __R, [], true).site.map(l => [l.key, l.amount, l.a, Urssaf.isOn(l, p)]); __rt = p => Urssaf.totals(Urssaf.full(p, __R, [], true), p).all;`);
  eq('91t remboursements retirés de la commande, nature de l’article remboursé', run(`[__rl('2026-12'), __rt('2026-12'), Urssaf.build('2026-12', __R, [], true).skipped]`), [[['w30', 20, 0, true], ['w31', 50, 30, true], ['w32', 25, 20, true]], { m: 45, a: 50, t: 95 }, 2]);
  eq('91u remboursement fait le mois suivant : rappelé ce mois-là, rien de compté', run(`[__rl('2027-01'), Urssaf.build('2027-01', __R, [], true).back.map(b => [b.num, b.amount, b.month]), Urssaf.build('2026-12', __R, [], true).back.length]`), [[], [['32', 15, '2026-12'], ['33', 25, '2026-12']], 0]);
  eq('91v décochée puis reproposée : montant après remboursement', run(`(Store.state.meta.urssafPick = { w32: 0 }, (x => (Store.state.meta.urssafPick = {}, x))(__rl('2027-01')))`), [['w32', 25, 20, false]]);
  eq('91w commande partiellement remboursée, vente directe inchangée', run(`(d => [d.site[0].info.includes('remboursés sur'), d.direct[0].amount])(Urssaf.build('2026-12', [__R[0]], [__S2[3]], true))`), [true, 70.3]);
  eq('91x vente de l’appli déjà corrigée du remboursement : pas comptée deux fois, nature juste', run(`(d => [d.site.map(l => [l.key, l.amount, l.a]), d.direct.length])(Urssaf.build('2026-12', [__R[0]], [__v('z', '2026-12-04T10:00:00Z', 20, { ...__on, items: [{ kind: 'M', pId: 'pm', price: 20, qty: 1 }] })], true))`), [[['w30', 20, 0]], 0]);
  eq('91y remboursement sans date : déduit de sa commande', run(`Urssaf.build('2026-12', [{ ...__R[1], refunds: [__rf(9, '', 10)] }], [], true).site[0].amount`), 50);
  /* Liquide (Antho 2027-01-02) : marché 149,58 dont 24,58 d'artisanat et 60 en espèces, 642,80 SumUp ; site 30 par carte et 10 « Espèces ». Décochée : pas comptée. */
  run(`__cq = Urssaf.build('2026-12', [__o(40, 'completed', '2026-12-02T10:00:00Z', 30, { payment: 'Carte de crédit/débit' }), __o(41, 'completed', '2026-12-02T10:00:00Z', 10, { payment: 'Espèces au retrait' })], [
      __v('q1', '2026-12-05T10:00:00Z', 149.58, { payment: 'cash', source: 'event', items: [{ kind: 'M', pId: 'pm', price: 125, qty: 1 }, { kind: 'A', pId: 'pa', price: 24.58, qty: 1 }] }), __v('q2', '2026-12-06T10:00:00Z', 60, { payment: 'cash' }),
      __v('q3', '2026-12-07T10:00:00Z', 642.8, { payment: 'sumup', source: 'event' }), __v('q4', '2026-12-08T10:00:00Z', 5, { payment: 'cash' })], true); Store.state.meta.urssafPick = { sq4: 0 };`);
  eq('91z liquide à part, hors liquide = ce qui arrive sur le compte', run(`(T => [T.cash, T.bank.t, T.direct.t, T.all.t])(Urssaf.totals(__cq, '2026-12'))`), [{ m: 195, a: 24.58, t: 219.58 }, { site: 30, direct: 642.8, all: 672.8 }, 852.38, 892.38]);
  eq('91zg hors liquide par nature : total moins liquide, et les deux natures font le cumul', run(`(T => ['m', 'a'].map(k => Math.round((T.all[k] - T.cash[k] - T.bank[k].all) * 100)).concat(['site', 'direct', 'all'].map(x => Math.round((T.bank.m[x] + T.bank.a[x] - T.bank.t[x]) * 100)), T.bank.a.all >= 0))(Urssaf.totals(__cq, '2026-12'))`), [0, 0, 0, 0, 0, true]);
  eq('91zh vente en liquide mêlant les deux natures', run(`(l => { const T = Urssaf.totals({ site: [l('x', 327.44, 0), l('y', 62.5, 62.5)], direct: [l('p', 209.58, 20, 1), l('q', 686.98, 4.8)] }, '2026-11'); return [T.all.m, T.bank.m.all, T.all.a, T.bank.a.all, T.all.t, T.bank.t.all]; })((key, amount, a, cash) => ({ key, amount, a, cash: !!cash, on: true, ts: Date.parse('2026-11-10T10:00:00Z') }))`), [1199.2, 1009.62, 87.3, 67.3, 1286.5, 1076.92]);
  eq('91za nom d’une vente rapprochée seulement au montant : pas affirmé', run(`Urssaf.build('2026-12', [{ id: 50, number: '50', status: 'completed', total: 47.5, date: '2026-12-08T10:00:00Z' }], [__v('w', '2026-12-10T10:00:00Z', 47.5, { ...__on, customerName: 'Autre' })], true).site.map(l => [l.key, l.who])`), [['w50', '']]);
  run(`Store.state.meta.urssafPick = {};`);
  /* Codes promo et clôture (Antho 2027-01-02). 115315 : 75 € saisis, 71,25 € facturés (3,75 € de code). 115287 : même cliente, 47,80 € saisis pour 46,80 €.
     Une autre cliente à 74 € n'est rapprochée de rien ; le montant exact passe avant le reste. */
  run(`__P = [__o(115315, 'completed', '2026-11-28T16:55:35Z', 71.25, { discount_total: 3.75, billing: { first_name: 'KARINE', last_name: 'B' } }), __o(115287, 'completed', '2026-11-14T12:58:11Z', 46.8, { shipping_total: 6.8, billing: { first_name: 'Malvina', last_name: 'O' } }), __o(115268, 'completed', '2026-11-08T12:00:00Z', 47.5, { billing: {} })];
    __PS = [__v('p1', '2026-11-30T23:19:00Z', 75, { ...__on, customerName: 'KARINE B' }), __v('p2', '2026-11-18T23:22:00Z', 41, { ...__on, customerName: 'Malvina O', shippingFeeCollected: 6.8 }), __v('p3', '2026-11-15T13:31:00Z', 47.5, { ...__on, customerName: 'Malvina O' }), __v('p4', '2026-12-02T10:00:00Z', 74, { ...__on, customerName: 'Autre' })];`);
  eq('91zb code promo et faute de saisie : vente rattachée à sa commande, montant du site', run(`['2026-11', '2026-12'].map(p => Urssaf.build(p, __P, __PS, true).site.map(l => [l.key, l.amount, l.flag]))`), [[['w115268', 47.5, ''], ['w115287', 46.8, 'note'], ['w115315', 71.25, 'note']], [['sp4', 74, 'check']]]);
  eq('91zc clôturée : ni comptée ni reproposée, rouverte : reproposée', run(`(() => { const S = [__v('k', '2026-11-27T10:00:00Z', 162.8)], f = p => { const d = Urssaf.full(p, [], S, true); return [d.direct.map(l => l.flag), Urssaf.totals(d, p).all.t]; }, P = Store.state.meta.urssafPick = { sk: 0 }; const a = f('2026-12'); P.sk = 'clos'; const b = [f('2026-11'), f('2026-12'), f('2027-01')]; P.sk = 0; const c = f('2026-12'); Store.state.meta.urssafPick = {}; return [a, b, c]; })()`), [[['late'], 0], [[['closed'], 0], [[], 0], [[], 0]], [['late'], 0]]);
  eq('91zd retirée de la liste : masquée, ni comptée ni dans « non comptées », jamais reproposée', run(`(() => { const S = [__v('k', '2026-11-27T10:00:00Z', 162.8), __v('j', '2026-11-28T10:00:00Z', 20)], P = Store.state.meta.urssafPick = { sk: 'retire' }, d = Urssaf.full('2026-11', [], S, true), T = Urssaf.totals(d, '2026-11'), h = on => { Urssaf.showGone = on; Urssaf.month = '2026-11'; const x = Urssaf._section('t', 'store', d.direct, 'i', 0, ''); return [(x.match(/ur-row/g) || []).length, /1 ligne clôturée et retirée/.test(x)]; }; const r = [d.direct.map(l => !!l.gone), T.all.t, T.off, Urssaf.full('2026-12', [], S, true).direct.length, h(false), h(true)]; Urssaf.showGone = false; Store.state.meta.urssafPick = {}; return r; })()`), [[true, false], 20, 0, 0, [1, true], [2, true]]);
  const inv = [];
  sandbox.__inv = inv;
  run(`App.isViewer = false; WooCmd.__can = WooCmd._can; WooCmd._can = () => true; WooCmd.__i = WooCmd._invoke; WooCmd._invoke = async b => { __inv.push(b); return { ok: true, complet: true, orders: [{ id: 2, number: '2', status: 'completed', total: 44.61, date: '2026-12-05T10:00:00Z' }] }; };
    Store.sb = { from: () => ({ select: () => ({ order: () => ({ limit: async () => ({ data: [{ id: 2, status: 'on-hold', data: { ...__O[1], total: 1 } }, { id: 3, status: 'on-hold', data: __O[2] }] }) }) }) }) }; Urssaf.month = '2026-12';`);
  await run(`Urssaf.load()`);
  eq('91i lecture : depuis 35 jours avant, le site fait foi, nom gardé, commande supprimée du site retirée', run(`[__inv[0].depuis === Urssaf._since('2026-12').toLocaleDateString('sv') + 'T00:00:00', Urssaf.live, Urssaf.build('2026-12', Urssaf.orders, [], true).site.map(l => [l.key, l.who, l.amount, l.flag])]`), [true, true, [['w2', 'Client N2', 44.61, '']]]);
  eq('91ze lecture : un an et 35 jours avant la période, 3 derniers mois toujours couverts', run(`[['2026-12', '2027-01-02T12:00'], ['2026-11', '2027-01-02T12:00'], ['2026-03', '2027-01-02T12:00']].map(([p, n]) => Urssaf._since(p, Date.parse(n)).toLocaleDateString('sv'))`), ['2025-08-27', '2025-08-27', '2025-01-25']);
  run(`WooCmd._invoke = async b => { __inv.push(b); return { ok: true, complet: true, remboursements: true, orders: [] }; }`); await run(`Urssaf.load()`);
  const nb = inv.length; run(`Urssaf.setMonth(U.monthKey(Date.now())); Urssaf.setMonth(Urssaf._lastMonth(U.monthKey(Date.now())))`);
  eq('91zf changer de mois ne relit pas le site ; un mois plus ancien, si', [inv.length - nb, run(`Urssaf.busy`), run(`(() => { Urssaf.setMonth('2020-01'); return [Urssaf.busy, __inv.length]; })()`)], [0, false, [true, nb + 1]]);
  await new Promise(r => setTimeout(r, 0)); run(`Urssaf.month = '2026-12'`);
  run(`WooCmd._invoke = async () => ({ ok: false, error: 'x' })`); await run(`Urssaf.load()`);
  eq('91j site en panne : commandes déjà reçues + avertissement', run(`[Urssaf.live, Urssaf.orders.length, /incomplète/.test(Urssaf.err)]`), [false, 2, true]);
  run(`WooCmd._can = WooCmd.__can; WooCmd._invoke = WooCmd.__i; Store.sb = null;`);
}

t41().catch(e => { ko++; fails.push('✗ 41 envoi du stock : ' + (e && e.stack || e)); }).then(() => t79()).catch(e => { ko++; fails.push('✗ 79 raccourcis : ' + (e && e.stack || e)); }).then(() => t80()).catch(e => { ko++; fails.push('✗ 80 mousquetons : ' + (e && e.stack || e)); }).then(() => t81()).catch(e => { ko++; fails.push('✗ 81 pesée : ' + (e && e.stack || e)); }).then(() => t91()).catch(e => { ko++; fails.push('✗ 91 URSSAF : ' + (e && e.stack || e)); }).then(() => t82()).catch(e => { ko++; fails.push('✗ 82 accessoires : ' + (e && e.stack || e)); }).then(() => t76()).catch(e => { ko++; fails.push('✗ 76 liaisons : ' + (e && e.stack || e)); }).then(() => twoDevices()).catch(e => { ko++; fails.push('✗ 6 deux appareils : ' + (e && e.stack || e)); }).then(() => t43()).catch(e => { ko++; fails.push('✗ 43 commandes du site : ' + (e && e.stack || e)); }).then(() => t44()).catch(e => { ko++; fails.push('✗ 44 inventaire : ' + (e && e.stack || e)); }).then(() => t45()).catch(e => { ko++; fails.push('✗ 45 équipe inventaire : ' + (e && e.stack || e)); }).then(() => t46()).catch(e => { ko++; fails.push('✗ 46 artisanat : ' + (e && e.stack || e)); }).then(() => t47()).catch(e => { ko++; fails.push('✗ 47 recette de famille : ' + (e && e.stack || e)); }).then(() => t48()).catch(e => { ko++; fails.push('✗ 48 couleurs par segment : ' + (e && e.stack || e)); }).then(() => t49()).catch(e => { ko++; fails.push('✗ 49 lot unique pré-rempli : ' + (e && e.stack || e)); }).then(() => t50()).catch(e => { ko++; fails.push('✗ 50 tri par statut : ' + (e && e.stack || e)); }).then(() => t51()).catch(e => { ko++; fails.push('✗ 51 stats revenus & dépenses : ' + (e && e.stack || e)); }).then(() => t52()).catch(e => { ko++; fails.push('✗ 52 stats périodes & envois : ' + (e && e.stack || e)); }).then(() => t54()).catch(e => { ko++; fails.push('✗ 54 synchro d\'une commande : ' + (e && e.stack || e)); }).then(() => t55()).catch(e => { ko++; fails.push('✗ 55 rapprochement : ' + (e && e.stack || e)); }).then(() => t56()).catch(e => { ko++; fails.push('✗ 56 stock partagé (relais) : ' + (e && e.stack || e)); }).then(() => t57()).catch(e => { ko++; fails.push('✗ 57 promotions : ' + (e && e.stack || e)); }).then(() => t58()).catch(e => { ko++; fails.push('✗ 58 notifications : ' + (e && e.stack || e)); }).then(() => t59()).catch(e => { ko++; fails.push('✗ 59 terminée en différé : ' + (e && e.stack || e)); }).then(() => t60()).catch(e => { ko++; fails.push('✗ 60 période du tableau de bord : ' + (e && e.stack || e)); }).then(() => t61()).catch(e => { ko++; fails.push('✗ 61 SKU introuvables : ' + (e && e.stack || e)); }).then(() => t62()).catch(e => { ko++; fails.push('✗ 62 fiche du chien : ' + (e && e.stack || e)); }).then(() => t67()).catch(e => { ko++; fails.push('✗ 67 suivi Boxtal du site : ' + (e && e.stack || e)); }).then(() => t90()).catch(e => { ko++; fails.push('✗ 90 avoirs : ' + (e && e.stack || e)); }).then(() => t78()).catch(e => { ko++; fails.push('✗ 78 anti-gaspi : ' + (e && e.stack || e)); }).then(() => {
  /* ---------- bilan ---------- */
  fails.forEach(f => console.log(f));
  console.log(`\n${ko ? '✗' : '✓'} ${ok} test(s) réussi(s), ${ko} en échec`);
  process.exit(ko ? 1 : 0);
});
