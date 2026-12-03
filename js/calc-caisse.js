/* Calculs de caisse — portage de Touffu Caisse dans Touffu Gestion.
   Renommé CalcCaisse pour éviter le conflit avec le Calc existant de Gestion. */
(function (root) {
  'use strict';

  const DENOMS = [
    { v: 50000, label: '500 €', kind: 'billet' },
    { v: 20000, label: '200 €', kind: 'billet' },
    { v: 10000, label: '100 €', kind: 'billet' },
    { v: 5000, label: '50 €', kind: 'billet' },
    { v: 2000, label: '20 €', kind: 'billet' },
    { v: 1000, label: '10 €', kind: 'billet' },
    { v: 500, label: '5 €', kind: 'billet' },
    { v: 200, label: '2 €', kind: 'piece' },
    { v: 100, label: '1 €', kind: 'piece' },
    { v: 50, label: '0,50 €', kind: 'piece' },
    { v: 20, label: '0,20 €', kind: 'piece' },
    { v: 10, label: '0,10 €', kind: 'piece' },
    { v: 5, label: '0,05 €', kind: 'piece' },
    { v: 2, label: '0,02 €', kind: 'piece' },
    { v: 1, label: '0,01 €', kind: 'piece' }
  ];

  function qte(x) {
    const n = Math.floor(Number(x));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function total(counts) {
    let t = 0;
    DENOMS.forEach(function (d) { t += d.v * qte(counts && counts[d.v]); });
    return t;
  }

  function rempli(x) {
    return x !== null && x !== undefined && x !== '' && Number.isFinite(Number(x));
  }

  function resultat(ev) {
    const depart = total(ev.depart);
    const retour = total(ev.retour);
    const especes = retour - depart;
    const r = {
      totalDepart: depart,
      totalRetour: retour,
      recetteEspeces: especes,
      ecart: retour < depart ? depart - retour : 0,
      recetteTotale: null,
      benefice: null,
      beneficeAvecCout: false
    };
    const c = rempli(ev.carte), a = rempli(ev.autres), d = rempli(ev.depenses);
    if (c || a || d) {
      r.recetteTotale = especes + (c ? Math.round(Number(ev.carte)) : 0) + (a ? Math.round(Number(ev.autres)) : 0);
      if (d) {
        const cout = rempli(ev.coutProduits) ? Math.round(Number(ev.coutProduits)) : 0;
        r.benefice = r.recetteTotale - Math.round(Number(ev.depenses)) - cout;
        r.beneficeAvecCout = rempli(ev.coutProduits);
      }
    }
    return r;
  }

  function moyenne(liste) {
    if (!liste.length) return null;
    return liste.reduce(function (s, x) { return s + x; }, 0) / liste.length;
  }

  function moyennes(events) {
    const res = events.map(resultat);
    const parCoupure = {};
    DENOMS.forEach(function (d) {
      parCoupure[d.v] = moyenne(events.map(function (e) { return qte(e.depart && e.depart[d.v]); }));
    });
    return {
      nb: events.length,
      departTotal: moyenne(res.map(function (r) { return r.totalDepart; })),
      departParCoupure: parCoupure,
      recetteEspeces: moyenne(res.map(function (r) { return r.recetteEspeces; })),
      benefice: moyenne(res.filter(function (r) { return r.benefice !== null; }).map(function (r) { return r.benefice; })),
      nbBenefice: res.filter(function (r) { return r.benefice !== null; }).length
    };
  }

  function euros(c) {
    if (c === null || c === undefined || !Number.isFinite(c)) return '—';
    const neg = c < 0; const a = Math.abs(Math.round(c));
    const ent = Math.floor(a / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const dec = (a % 100).toString().padStart(2, '0');
    return (neg ? '−' : '') + ent + ',' + dec + ' €';
  }

  function parseEuros(s) {
    if (s === null || s === undefined) return '';
    const t = String(s).replace(/\s/g, '').replace(',', '.');
    if (t === '' || !Number.isFinite(Number(t))) return '';
    return Math.round(Number(t) * 100);
  }

  const api = { DENOMS: DENOMS, qte: qte, total: total, rempli: rempli, resultat: resultat, moyenne: moyenne, moyennes: moyennes, euros: euros, parseEuros: parseEuros };
  root.CalcCaisse = api;
})(window);
