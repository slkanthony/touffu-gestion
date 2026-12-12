/* ============================================================
   PRICING — formules reprises du Calculateur de Prix existant
   Coût unitaire = produit + sachet/blister + étiquette
   Prix HT = coût × coefficient × (1 − décote palier)
   Prix TTC = HT × (1 + TVA)   ·   Marge = HT − coût
   Profit = Marge − cotisations sociales − TVA
   ============================================================
   Produit catalogM :
   { id, name, meatType, mainSupplierId,
     suppliers: [{ id, supplierId, price, taxType('HT'|'TTC'), vatRate,
                   unit('kilo'|'piece'), weight, quantity, piecesPerKilo }],
     variants: [{ id, label, mode('gram'|'piece'|'size'), value, weight,
                  sachetId, coeff, priceTTCManual, enabled, sku }],
     coefficient, labelCost, vatRate, bulkDiscount, notes }
   mainSupplierId désigne le fournisseur (parmi `suppliers`) dont le prix
   sert de base à tous les calculs de revient ; les autres entrées ne
   servent qu'à comparer, saisies et mises à jour à la main par Antho.
   Une variante avec `priceTTCManual` renseigné garde un prix de vente
   FIXE quel que soit le fournisseur principal actif : c'est le coefficient
   affiché qui devient informatif (dérivé du coût courant), pas l'inverse.
   `vatRate`/`bulkDiscount` sur le produit sont optionnels et surchargent
   les réglages globaux (S.vatRate/S.bulkDiscount) — vide = hérite du global.
   ============================================================ */
const Pricing = {

  /* Taux de cotisations URSSAF pour le fait main (accessoires) : les
     accessoires cousus main relèvent des BIC prestation de services
     artisanale (21,2 %), pas de la vente de marchandises (12,3 % =
     `socialTaxRate`, utilisé pour la mastication). Repli sur le taux
     standard si le champ n'a jamais été renseigné. */
  socialRateHandmade() {
    const S = Store.state.settings;
    const h = S.socialTaxRateHandmade;
    return (h !== undefined && h !== '' && h !== null) ? U.num(h) : U.num(S.socialTaxRate);
  },

  /* Fiche prix du fournisseur principal du produit (ou le 1er à défaut).
     overrideSupId : si fourni, utilise ce fournisseur au lieu du principal
     (prévisualisation temporaire, aucune donnée modifiée). */
  mainEntry(p, overrideSupId) {
    const list = p.suppliers || [];
    const target = overrideSupId || p.mainSupplierId;
    return list.find(s => s.supplierId === target) || list[0] || null;
  },

  /* Prix d'achat HT unitaire de base (au kg ou à la pièce), d'après la
     fiche du fournisseur principal (ou overrideSupId si fourni). */
  /* TVA d'ACHAT (%) d'une ligne fournisseur de fiche, du plus précis au plus général :
     1) taux de la ligne de la fiche (surcharge ce produit) · 2) taux du fournisseur (Paramètres → Référentiels) · 3) taux global. */
  purchaseVatOf(supplierId, lineVat) {
    const S = Store.state.settings, has = x => x !== undefined && x !== null && x !== '';
    if (has(lineVat)) return U.num(lineVat);
    const sup = (S.suppliers || []).find(x => x.id === supplierId);
    if (sup && has(sup.purchaseVatRate)) return U.num(sup.purchaseVatRate);
    return U.num(S.vatRate);
  },
  baseUnitCost(p, overrideSupId) {
    const S = Store.state.settings;
    const b = this.mainEntry(p, overrideSupId);
    if (!b) return { unitHT: 0, unitCost: 0, k: 1, unit: 'kilo', src: 'aucun fournisseur', ppk: 0 };
    const vat = 1 + this.purchaseVatOf(b.supplierId, b.vatRate) / 100;
    let price = U.num(b.price);
    if ((b.taxType || 'HT') === 'TTC') price /= vat;
    const div = b.unit === 'kilo' ? (U.num(b.weight) || 1) : (U.num(b.quantity) || 1);
    // Tant qu'Antho n'est PAS assujetti à la TVA (S.vatActive faux), la TVA d'achat n'est pas récupérable : elle fait partie du COÛT (taux de la ligne fournisseur : 10 %, 20 %…,
    // indépendant du taux de vente). Assujetti → coût HT. `k` = coefficient TVA d'achat ; `unitHT` = prix HT pur (comparaisons d'achat, affichages « HT »).
    const k = S.vatActive ? 1 : vat;
    return { unitHT: price / div, unitCost: price / div * k, k, unit: b.unit || 'kilo', src: Store.supplierName(b.supplierId), ppk: U.num(b.piecesPerKilo) };
  },

  /* Coefficient « TVA d'achat non récupérable » (Antho 2026-10-07) : tant qu'il n'est pas assujetti, tout coût stocké HT (matières, consommables) compte avec sa TVA d'achat ;
     assujetti → 1 (HT). `vatPct` vide = taux global. */
  /* Mention légale des devis tant qu'on n'est PAS assujetti (franchise en base) ; vide dès que la case « assujetti » est cochée. */
  vatMention() { return this.vatActive() ? '' : 'TVA non applicable, art. 293 B du CGI'; },
  /* Points d'entrée uniques pour le code NEUF (Revente pro, devis) : statut « assujetti » et taux de TVA de vente (taux de la fiche sinon taux global). */
  vatActive() { return !!Store.state.settings.vatActive; },
  vatRate(p) { const S = Store.state.settings; return U.num(p && p.vatRate !== undefined && p.vatRate !== '' ? p.vatRate : S.vatRate); },
  /* Base de calcul des cotisations URSSAF : le CA encaissé TTC tant que non assujetti (la TVA reste à Antho, donc cotise), le CA HT une fois assujetti (la TVA est reversée). Multiplier un CA TTC par ce coefficient. */
  urssafK() { const S = Store.state.settings; return S.vatActive && U.num(S.vatRate) > 0 ? 1 / (1 + U.num(S.vatRate) / 100) : 1; },
  vatK(vatPct) { const S = Store.state.settings; return S.vatActive ? 1 : 1 + U.num(vatPct !== undefined && vatPct !== null && vatPct !== '' ? vatPct : S.vatRate) / 100; },
  /* Sachet / blister dont le coût vient d'un consommable (coût stocké HT) ; un coût saisi à la main est pris tel quel. */
  _packLinked(s) {
    if ((s.type || 'sachet') === 'blister') {
      const d = typeof Params !== 'undefined' && Params._blisterDims ? Params._blisterDims(s) : null;
      return !!(d && ((Store.state.settings.blisterRolls || {})[String(d.widthMm)] || {}).consumableId);
    }
    return !!s.consumableId;
  },
  /* Coût de production d'une variante (hors emballage) : prix d'achat + TVA d'achat tant que non assujetti (b.unitCost), sinon HT */
  variantProdCost(p, v, base) {
    const b = base || this.baseUnitCost(p);
    if (v.mode === 'gram') {
      if (b.unit === 'kilo') return b.unitCost * (U.num(v.value) / 1000);
      return b.unitCost; // achat à la pièce revendu au poids : approximation 1 pièce
    }
    if (v.mode === 'piece') {
      const ratio = b.unit === 'kilo' ? U.num(v.value) / (b.ppk || 1) : U.num(v.value);
      return b.unitCost * ratio;
    }
    // mode 'size' : coût saisi sur la variante (valeur = prix d'achat HT de la taille,
    // cas "acheté à la pièce, prix différent par taille") — prioritaire si renseigné
    if (U.num(v.value) > 0) return U.num(v.value) * (b.k || 1);   // prix d'achat saisi HT sur la taille : + TVA d'achat tant que non assujetti
    // cas "acheté au kilo, poids différent par taille" (v.weight en grammes) : permet
    // de refléter les grosses variations de poids entre tailles sur un même achat au kilo
    if (b.unit === 'kilo' && U.num(v.weight) > 0) return b.unitCost * (U.num(v.weight) / 1000);
    return b.unit === 'kilo' && b.ppk > 0 ? b.unitCost / b.ppk : b.unitCost;
  },

  /* Calcul complet d'une variante.
     idxActive = position parmi les variantes actives (décote dès la 2e)
     nActive   = nombre total de variantes actives (pour décote progressive)
     Si v.priceTTCManual est renseigné, le prix de vente est FIXE (ne
     bouge pas quand le coût change, ex: changement de fournisseur
     principal) et le coefficient affiché devient une valeur dérivée. */
  /* Coûts d'un événement portés par une vente : frais de stand + déplacement + repas (2026-09-27,
     repas ajouté le 2026-09-30 — Antho paie le repas de midi pour lui + sa compagne qui l'aide
     sur les événements, coût variable selon ce qu'ils trouvent à manger). */
  partnerCost(s) { return typeof Partners !== 'undefined' ? Partners.cost(s) : 0; },   // reversement au partenaire (code affilié) : charge de la vente, hors cotisations
  eventCost(s) { return U.num(s && s.eventFee) + U.num(s && s.travelCost) + U.num(s && s.mealFee); },

  /* Taux « port à l'achat » (Paramètres → Réglages financiers → 🚚) par catégorie : mastication · matiere · conso (en %, 0 par défaut).
     Il s'ajoute au coût de revient POUR LE CALCUL DES PRIX seulement : `cost` = coût de revient avec port estimé ; `costBase` = sans port
     (c'est lui qui alimente le stock et le coût des marchandises vendues : le vrai port est une charge à part dans la Compta). */
  portRate(cat) { const r = (Store.state.settings.portRates || {})[cat]; return Math.max(0, U.num(r)) / 100; },

  variantCalc(p, v, idxActive, base, nActive, _noRec) {
    const S = Store.state.settings;
    const vat = U.num(p.vatRate !== undefined && p.vatRate !== '' ? p.vatRate : S.vatRate) / 100;
    const prodCost = this.variantProdCost(p, v, base);
    const sac = Store.sachet(v.sachetId);
    const sacCost = sac ? U.num(sac.cost) * (this._packLinked(sac) ? this.vatK() : 1) : 0;   // sachet / blister lié à un consommable (coût stocké HT) : + TVA d'achat tant que non assujetti
    const labelCost = Store.labelCostOf(p) * (Store.labelConso(p) ? this.vatK() : 1);   // étiquette liée à un consommable (coût HT) : + TVA d'achat tant que non assujetti
    const costBase = prodCost + sacCost + labelCost;
    const portCost = prodCost * this.portRate('mastication') + (sacCost + labelCost) * this.portRate('conso');
    const cost = costBase + portCost;
    /* BASE DE PRIX UNIVERSELLE (Antho 2026-11-08) : `costHT` = même coût mais TOUT en HT (sans la TVA d'achat du fournisseur) ; avec l'interrupteur `priceBaseHT`, c'est lui que multiplie le coefficient
       (prix HT = costHT × coeff, puis + TVA de vente) : le coefficient ne dépend plus du fournisseur ni de la TVA d'achat, et la TVA n'est plus comptée deux fois. `cost` (TVA d'achat comprise) reste le coût RÉEL des marges, du stock et des seuils. */
    const bk = (base || this.baseUnitCost(p)).k || 1, prodHT = prodCost / bk, sacHT = sac ? U.num(sac.cost) : 0, labHT = Store.labelCostOf(p);
    const costHT = prodHT + sacHT + labHT + prodHT * this.portRate('mastication') + (sacHT + labHT) * this.portRate('conso');
    const costP = S.priceBaseHT ? costHT : cost;

    const bulkPct = U.num(p.bulkDiscount !== undefined && p.bulkDiscount !== '' ? p.bulkDiscount : S.bulkDiscount);
    const n = nActive || 1;
    let discount = (idxActive > 0 && n > 1) ? (bulkPct / 100) * (idxActive / (n - 1)) : 0;
    let coeff, priceHT, priceTTC;
    const priceFixed = U.num(v.priceTTCManual) > 0;
    if (priceFixed) {
      priceTTC = U.num(v.priceTTCManual);
      priceHT = priceTTC / (1 + vat);
      coeff = costP > 0 ? priceHT / costP : 0;
    } else {
      // Coefficient propre à la ligne = coefficient final (la décote paliers ne s'y ajoute pas) ;
      // sinon coefficient commun du produit, diminué de la décote du palier (2026-09-27).
      if (U.num(v.coeff) > 0) { coeff = U.num(v.coeff); discount = 0; }
      else coeff = U.num(p.coefficient) || 2;
      priceHT = costP * coeff * (1 - discount);
      priceTTC = priceHT * (1 + vat);
      // Prix TTC calculé toujours arrondi à 0,10 € (4,50 / 4,70…) — demande d'Antho. Un prix saisi
      // à la main (prix fixé) reste exactement tel quel.
      if (priceTTC > 0) {
        priceTTC = Math.round(priceTTC * 10) / 10;
        priceHT = priceTTC / (1 + vat);
        if (discount > 0) discount = costP > 0 && coeff > 0 ? 1 - priceHT / (costP * coeff) : discount;
      }
    }
    const margin = priceHT - cost;
    const social = priceHT * (U.num(S.socialTaxRate) / 100);
    const vatAmt = priceTTC - priceHT;
    const socialTTC = priceTTC * (U.num(S.socialTaxRate) / 100);
    const profitAssujetti = margin - social;               // bénéfice si assujetti (TVA mise de côté) = base de fixation des prix
    const profitActuel = priceTTC - cost - socialTTC;      // bénéfice réel aujourd'hui, TVA conservée = Stats
    const effCoeff = cost > 0 ? priceHT / cost : 0;   // coefficient sur le coût RÉEL (seuils, Revente pro, Stats)
    const coeffU = costP > 0 ? priceHT / costP : 0;   // coefficient de PRIX (celui de la fiche) : = effCoeff tant que l'interrupteur `priceBaseHT` est éteint
    // Réglage propre à la ligne (coeff ou prix tapé) : signalé (↺) seulement s'il donne un prix DIFFÉRENT du calcul automatique
    let own = priceFixed || U.num(v.coeff) > 0;
    if (own && !_noRec) { const auto = this.variantCalc(p, { ...v, coeff: '', priceTTCManual: undefined }, idxActive, base, nActive, true); if (Math.abs(auto.priceTTC - priceTTC) < 0.005) own = false; }
    return { prodCost, sacCost, labelCost, costBase, portCost, cost, costHT, costP, coeffU, coeff, discount, priceHT, priceTTC, margin, social, vatAmt, profitAssujetti, profitActuel, effCoeff, priceFixed, ownCoeff: own, critical: effCoeff < U.num(S.b2bCoeffThreshold) };
  },

  labelVariant(v) {
    if (v.label) return v.label;
    if (v.mode === 'gram') {
      const auto = U.num(v.value) >= 1000 ? (U.num(v.value) / 1000) + 'KG' : v.value + 'G';
      // Variante renommée à la main (ex. créée en « 30 g » puis corrigée en « 30CM ») : le nom fait foi.
      const lab = String(v.label || '').toUpperCase().replace(/\s+/g, '');
      return lab && lab !== auto.toUpperCase() && !/^\d+([.,]\d+)?(G|KG)$/.test(lab) ? lab : auto;
    }
    if (v.mode === 'piece') return U.num(v.value) > 1 ? 'Lot de ' + v.value + ' pc' : '1 pièce';
    return 'Taille';
  },

  /* ---------- Accessoires (fabrication) ----------
     { bom:[{materialId, qty}], laborMinutes, extraCost, coefficient } */
  /* Coût de l'impression UV au millilitre (tout compris) :
     encre (prix cartouche ÷ volume) + entretien/solvant par ml. */
  /* Cartouches d'encre UV = consommables de catégorie « Encre UV » (Stock → Consommables). Coût d'une cartouche = MOYENNE de leurs coûts unitaires
     (couleurs différentes, prix différents), TVA d'achat comprise tant que non assujetti. n = 0 → prix saisi à la main (Paramètres). */
  uvInkCartridge() { return this.uvCatAvg('encre uv'); },
  /* Même principe pour « Filtre UV » (filtre charbon…) et « Nettoyant UV » de l'entretien imprimante. `cat` = nom de catégorie normalisé (minuscules, sans accents). */
  uvCatAvg(cat) {
    const list = (Store.state.consumables || []).filter(c => U.normSearch(c.category || '').trim() === cat);
    const avg = list.length ? list.reduce((a, c) => a + U.num(c.costUnit), 0) / list.length * this.vatK() : 0;
    return { n: list.length, avg, names: list.map(c => c.name) };
  },
  // Coût encre au ml (prix cartouche ÷ volume).
  uvInkPerMl() {
    const S = Store.state.settings;
    const vol = U.num(S.uvCartridgeVolume);
    // Cartouche reliée à un consommable du Stock : son coût unitaire (HT, suit les achats) + TVA d'achat tant que non assujetti
    const lk = this.uvInkCartridge();
    if (lk.n) return vol > 0 ? lk.avg / vol : 0;
    // Prix saisi TTC (défaut) ou HT : le coût compte la TVA d'achat tant que non assujetti (comme les matières et consommables), HT une fois assujetti.
    const vat = 1 + U.num(S.vatRate) / 100, p = U.num(S.uvCartridgePrice);
    const price = S.uvCartridgeTax === 'HT' ? p * this.vatK() : (S.vatActive ? p / vat : p);
    return vol > 0 ? price / vol : 0;
  },
  // Entretien (filtres/nettoyage/main d'œuvre) = simple majoration % du coût encre — pas de données annuelles.
  uvMaintPerMl() {
    return this.uvInkPerMl() * U.num(Store.state.settings.uvMaintPct) / 100;
  },
  uvCostPerMl() {
    return this.uvInkPerMl() + this.uvMaintPerMl();
  },
  /* Coût de la gravure laser à l'HEURE : électricité (puissance en kW × prix du kWh) + usure/entretien du laser (€/h, facultatif).
     Le temps d'Antho reste dans « Main d'œuvre », l'amortissement de la machine dans « Amortissement du matériel ». */
  laserElecPerHour() { const S = Store.state.settings; return U.num(S.laserWatts) / 1000 * U.num(S.kwhPrice); },
  laserCostPerHour() { return this.laserElecPerHour() + U.num(Store.state.settings.laserWearPerHour); },
  /* Impression 3D (2026-10-17) : même principe que le laser (électricité + usure/h) ; le filament est une matière de la nomenclature (grammes). */
  print3dElecPerHour() { const S = Store.state.settings; return U.num(S.print3dWatts) / 1000 * U.num(S.kwhPrice); },
  print3dCostPerHour() { return this.print3dElecPerHour() + U.num(Store.state.settings.print3dWearPerHour); },
  // Amortissement du matériel — liste GÉNÉRALE (imprimante UV, extracteur, scelleuse mastication…), pas propre à l'UV.
  // Charge fixe de l'atelier, déduite du bénéfice net mensuel global. Migre l'ancien slot unique uvEquipPrice/uvEquipYears.
  equipItems() {
    const S = Store.state.settings;
    if (Array.isArray(S.uvEquip) && S.uvEquip.length) return S.uvEquip;
    if (U.num(S.uvEquipPrice) > 0) return [{ id: 'legacy', name: 'Imprimante', price: U.num(S.uvEquipPrice), years: U.num(S.uvEquipYears), buyYear: 0 }];
    return [];
  },
  // Amortissement annuel = somme de (prix ÷ durée) par équipement, arrêté une fois entièrement amorti si l'année d'achat est renseignée.
  equipAmortAnnual() {
    const nowY = new Date().getFullYear();
    let amort = 0;
    this.equipItems().forEach(e => {
      const yrs = U.num(e.years); if (yrs <= 0) return;
      const by = U.num(e.buyYear); if (by > 0 && nowY >= by + yrs) return; // entièrement amorti → ne compte plus
      amort += U.num(e.price) / yrs;
    });
    return amort;
  },
  equipAmortMonthly() { return this.equipAmortAnnual() / 12; },
  /* Amortissement DATÉ d'un mois 'AAAA-MM' (source unique : Compta, Statistiques, rentabilité par activité), réparti par activité.
     Date d'achat (buyDate 'AAAA-MM-JJ') : amorti de ce mois-là pendant `years` ans ; sinon année d'achat (buyYear) ; sans date : chaque mois. */
  equipAmortFor(k) {
    const [y, m] = String(k).split('-').map(Number), idx = y * 12 + m - 1, out = { mastication: 0, accessoires: 0, commun: 0, total: 0 };
    this.equipItems().forEach(e => {
      const yrs = U.num(e.years); if (yrs <= 0) return;
      const monthly = U.num(e.price) / yrs / 12;
      let on;
      if (e.buyDate) { const [by, bm] = String(e.buyDate).split('-').map(Number), s = by * 12 + bm - 1; on = idx >= s && idx < s + yrs * 12; }
      else { const by = U.num(e.buyYear); on = !by || (y >= by && y < by + yrs); }
      if (!on) return;
      const cat = e.category === 'mastication' || e.category === 'accessoires' ? e.category : 'commun';
      out[cat] += monthly; out.total += monthly;
    });
    return out;
  },
  // Entretien imprimante UV — coût ANNUEL (filtres + cartouches de nettoyage + main d'œuvre), propre à l'UV.
  // Charge fixe machine : déduite du bénéfice net mensuel (÷12), JAMAIS du prix d'un accessoire.
  uvMaintenanceAnnual() {
    const S = Store.state.settings;
    const fk = this.uvCatAvg('filtre uv'), ck = this.uvCatAvg('nettoyant uv');   // consommables de la catégorie → prix moyen ; sinon prix saisi
    const filters = (fk.n ? fk.avg : U.num(S.uvFilterPrice)) * U.num(S.uvFilterPerYear);
    const clean = (ck.n ? ck.avg : U.num(S.uvCleanPrice)) * U.num(S.uvCleanPerYear);
    const labor = U.num(S.uvMaintHoursPerYear) * U.num(S.laborRate);
    // autres consommables d'entretien (alcool, tampons feutre, tapis adhésif…) : coût unitaire × nombre utilisé par an (`c.uvPerYear`, saisi dans la fiche du consommable)
    const items = (Store.state.consumables || []).filter(c => U.normSearch(c.category || '').trim() === 'entretien uv' && U.num(c.uvPerYear) > 0);
    const other = items.reduce((a, c) => a + U.num(c.costUnit) * this.vatK() * U.num(c.uvPerYear), 0);
    return { filters, clean, labor, other, otherN: items.length, total: filters + clean + other + labor };
  },
  uvMaintenanceMonthly() {
    return this.uvMaintenanceAnnual().total / 12;
  },
  // Charge fixe mensuelle totale déduite du bénéfice net (Tableau de bord + Stats) : entretien UV + amortissement de TOUT le matériel.
  fixedOverheadMonthly() { return this.uvMaintenanceMonthly() + this.equipAmortMonthly(); },

  /* Rentabilité PAR ACTIVITÉ (mastication vs accessoires) sur un ensemble de ventes + N mois de charges fixes.
     Règle : chaque article selon son type ; tout le commun (frais paiement, port, frais d'envoi, frais stand, cartons,
     TVA, charges fixes « commun ») réparti au PRORATA du CA. L'entretien UV → accessoires ; un équipement tagué →
     son activité, « commun » → prorata. La somme des 2 activités = le bénéfice net global (mêmes formules). */
  /* `charges` (optionnel) = Compta.chargesPeriod(...) de la même période : frais de livraison sur achats + frais généraux, ajoutés au bénéfice net comme en Compta.
     Livraison mastication → mastication, livraison matières → accessoires, le reste (consommables, frais généraux) au prorata du CA. Sans `charges` : inchangé (ex. saleProfit d'une vente). */
  /* monthsCount = nombre de mois (ancien calcul : amortissement au taux d'aujourd'hui) OU liste des mois 'AAAA-MM' de la période
     (amortissement daté mois par mois, comme la Compta : c'est ce que passe la page Statistiques). */
  activityPnL(sales, monthsCount, charges) {
    const monthKeys = Array.isArray(monthsCount) ? monthsCount : null;
    if (monthKeys) monthsCount = monthKeys.length;
    const S = Store.state.settings;
    const socStd = U.num(S.socialTaxRate) / 100;
    const socHM = (U.num(S.socialTaxRateHandmade) || U.num(S.socialTaxRate)) / 100;
    const vatRate = U.num(S.vatRate), vatActive = S.vatActive;
    const cardRate = U.num(S.cardFeeRate) / 100, stripeRate = U.num(S.stripeFeeRate) / 100;
    const blank = () => ({ labor: 0, ca: 0, cogs: 0, fee: 0, shipFee: 0, shipping: 0, eventFee: 0, partner: 0, box: 0, cotis: 0, tva: 0, fixed: 0, charges: 0 });
    const M = blank(), A = blank();
    (sales || []).forEach(s => {
      if (s.cancelled) return;
      let mCA = 0, aCA = 0, mCogs = 0, aCogs = 0, box = 0;
      (s.items || []).forEach(i => {
        if (i.kind === 'A') { aCA += U.num(i.price) * U.num(i.qty); aCogs += this.saleItemCost(i); A.labor += this.saleItemLabor(i); }
        else if (i.kind === 'C') { box += this.saleItemCost(i); }
        else { mCA += U.num(i.price) * U.num(i.qty); mCogs += this.saleItemCost(i); }
      });
      const ca = mCA + aCA;
      const mSh = ca > 0 ? mCA / ca : 0.5, aSh = 1 - mSh;
      const shipFee = U.num(s.shippingFeeCollected), shipping = U.num(s.shippingCost), eventFee = Pricing.eventCost(s), partner = Pricing.partnerCost(s);
      const cardBase = (s.payment === 'sumup' || s.payment === 'stripe') ? ca + shipFee : 0;
      const fee = s.payment === 'sumup' ? cardBase * cardRate : s.payment === 'stripe' ? cardBase * stripeRate : 0;
      const tva = vatRate > 0 ? ca * vatRate / (100 + vatRate) : 0;
      M.ca += mCA; A.ca += aCA; M.cogs += mCogs; A.cogs += aCogs;
      M.box += box * mSh; A.box += box * aSh;
      M.fee += fee * mSh; A.fee += fee * aSh;
      M.shipFee += shipFee * mSh; A.shipFee += shipFee * aSh;
      M.shipping += shipping * mSh; A.shipping += shipping * aSh;
      M.eventFee += eventFee * mSh; A.eventFee += eventFee * aSh;
      M.partner += partner * mSh; A.partner += partner * aSh;
      M.tva += tva * mSh; A.tva += tva * aSh;
      // cotisations : port encaissé cotise au taux marchandises (mastication), comme dans la compta globale
      const kU = this.urssafK();   // assujetti : cotisations sur le CA HT
      M.cotis += (mCA + shipFee) * socStd * kU; A.cotis += aCA * socHM * kU;
    });
    // Charges fixes réparties sur monthsCount mois
    const totCA = M.ca + A.ca, mShT = totCA > 0 ? M.ca / totCA : 0.5, aShT = 1 - mShT;
    A.fixed += this.uvMaintenanceMonthly() * monthsCount; // entretien imprimante UV → accessoires
    if (monthKeys) monthKeys.forEach(k => { const a = this.equipAmortFor(k); M.fixed += a.mastication + a.commun * mShT; A.fixed += a.accessoires + a.commun * aShT; });
    else {
      const nowY = new Date().getFullYear();
      this.equipItems().forEach(e => {
        const yrs = U.num(e.years); if (yrs <= 0) return;
        const by = U.num(e.buyYear); if (by > 0 && nowY >= by + yrs) return;
        const monthly = (U.num(e.price) / yrs / 12) * monthsCount;
        const cat = e.category || 'commun';
        if (cat === 'mastication') M.fixed += monthly;
        else if (cat === 'accessoires') A.fixed += monthly;
        else { M.fixed += monthly * mShT; A.fixed += monthly * aShT; }
      });
    }
    if (charges) {
      const pb = charges.portBy || {}, pm = U.num(pb.mastication), pa = U.num(pb.matiere);
      const common = U.num(charges.portBuy) - pm - pa + U.num(charges.expensed);   // consommables + frais généraux : au prorata du CA
      M.charges = pm + common * mShT; A.charges = pa + common * aShT;
    }
    [M, A].forEach(x => {
      x.marge = x.ca - x.cogs;
      x.net = x.ca - x.cogs + x.shipFee - x.fee - x.shipping - x.box - x.eventFee - x.partner - x.cotis - x.fixed - x.charges - (vatActive ? x.tva : 0);
    });
    return { masti: M, acc: A };
  },

  /* Résultat d'UNE vente (même formules que la compta mensuelle / rentabilité par activité, sans charges fixes). */
  saleProfit(s) {
    const r = this.activityPnL([s], 0), M = r.masti, A = r.acc;
    const sum = k => U.num(M[k]) + U.num(A[k]);
    const S = Store.state.settings;
    return { ca: sum('ca'), cogs: sum('cogs'), marge: sum('ca') - sum('cogs'), shipFee: sum('shipFee'), fee: sum('fee'), shipping: sum('shipping'), box: sum('box'), eventFee: sum('eventFee'), partner: sum('partner'), cotis: sum('cotis'), tva: sum('tva'), labor: sum('labor'), tvaActive: !!S.vatActive, net: sum('net') };
  },

  accCost(a) {
    const S = Store.state.settings;
    const matCost = (a.bom || []).reduce((acc, l) => {
      const unitCost = Accessoires.bomLineCost(l);
      return acc + unitCost * U.num(l.qty);
    }, 0);
    const laborCost = (U.num(a.laborMinutes) / 60) * U.num(S.laborRate);
    const uvCost = U.num(a.uvMl) * this.uvCostPerMl();   // perso UV : ml d'encre × coût/ml
    const laserCost = a.laser ? U.num(a.laserMin) / 60 * this.laserCostPerHour() : 0;   // gravure laser : minutes ÷ 60 × (électricité + usure)/h
    const print3dCost = U.num(a.print3dMin) / 60 * this.print3dCostPerHour();   // impression 3D : minutes ÷ 60 × (électricité + usure)/h
    const costBase = matCost + laborCost + U.num(a.extraCost) + uvCost + laserCost + print3dCost;
    const portCost = matCost * this.portRate('matiere');
    // Base de prix universelle (voir variantCalc) : matières HT (sans la TVA d'achat), le reste (main d'œuvre, encre, laser…) tel quel
    const matHT = (a.bom || []).reduce((acc, l) => acc + Accessoires.bomLineCostHT(l) * U.num(l.qty), 0);
    const costHT = matHT + laborCost + U.num(a.extraCost) + uvCost + laserCost + print3dCost + matHT * this.portRate('matiere');
    return { matCost, matHT, laborCost, extraCost: U.num(a.extraCost), uvCost, laserCost, print3dCost, portCost, costBase, cost: costBase + portCost, costHT, costP: S.priceBaseHT ? costHT : costBase + portCost };
  },
  /* ---------- SKU automatique ---------- */
  slugify(text) {
    return String(text || '').replace(/œ/gi, 'oe').replace(/æ/gi, 'ae')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  },

  meatAbbrevMap() {
    const S = Store.state.settings;
    const custom = S.meatAbbrev || {};
    const slugs = (S.meatTypes || []).map(mt => ({
      mt, slug: this.slugify(mt)
    }));
    const map = {};
    for (const { mt, slug } of slugs) {
      if (custom[mt]) { map[slug] = custom[mt]; continue; }
      let len = 3;
      while (len < slug.length && slugs.some(o => o.mt !== mt && o.slug.substring(0, len) === slug.substring(0, len))) len++;
      map[slug] = slug.substring(0, Math.max(3, len));
    }
    return map;
  },

  categoryAbbrevMap(categories, customAbbrev) {
    const custom = customAbbrev || {};
    const slugs = categories.map(c => ({ c, slug: this.slugify(c) }));
    const map = {};
    for (const { c, slug } of slugs) {
      if (custom[c]) { map[slug] = custom[c]; continue; }
      let len = 3;
      while (len < slug.length && slugs.some(o => o.c !== c && o.slug.substring(0, len) === slug.substring(0, len))) len++;
      map[slug] = slug.substring(0, Math.max(3, len));
    }
    return map;
  },

  matAbbrevMap() {
    const S = Store.state.settings;
    return this.categoryAbbrevMap(Object.keys(Stock.matKindLabel), S.matAbbrev || {});
  },

  consoAbbrevMap() {
    const S = Store.state.settings;
    return this.categoryAbbrevMap(S.consCategories || [], S.consoAbbrev || {});
  },

  /* Le texte entre parenthèses (ex. le nom chez le fournisseur : « Beige Ocre (Selle havane) ») n'entre PAS dans le SKU (2026-10-04).
     `legacy` = ancienne règle (parenthèses comprises) : sert seulement à repérer les anciens SKU auto à mettre à jour. */
  autoSkuGeneric(productName, category, variantLabel, abbrevMap, legacy) {
    let slug = this.slugify(legacy ? productName : String(productName == null ? '' : productName).replace(/\([^)]*\)/g, ' '));
    const catSlug = this.slugify(category);
    const entries = Object.entries(abbrevMap).sort((a, b) => b[0].length - a[0].length);
    const parts = slug.split('-');
    for (let i = 0; i < parts.length; i++) {
      for (const [full, abbr] of entries) {
        if (full !== abbr && parts[i].length >= full.length && parts[i].startsWith(full)) {
          parts[i] = abbr; break;
        }
      }
    }
    const noise = new Set(['DE', 'D', 'DU', 'DES', 'LE', 'LA', 'LES', 'AU', 'AUX', 'AVEC', 'ET', 'EN']);
    slug = parts.filter(w => !noise.has(w)).join('-');
    slug = slug.replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');
    const prefix = abbrevMap[catSlug] || catSlug.substring(0, 3);
    if (!slug.startsWith(prefix)) slug = prefix + '-' + slug;
    const vLabel = this.slugify(variantLabel);
    return (vLabel ? slug + '-' + vLabel : slug).replace(/-{2,}/g, '-');
  },

  autoSkuMat(productName, kind, variantLabel, legacy) {
    return this.autoSkuGeneric(productName, kind, variantLabel, this.matAbbrevMap(), legacy);
  },
  autoSkuConso(name, category, dims) {
    return this.autoSkuGeneric(name, category, dims, this.consoAbbrevMap());
  },

  /* SKU d'un ACCESSOIRE (Antho 2026-10-11) : TYPE-LARGEUR-NOM, ex. « Longe — 5m » (type Longe, sangle 20mm) → LONGE-20MM-5M.
     Largeur = la largeur PRINCIPALE de la fiche (mainWidth, sinon la 1re). Le type et la largeur déjà écrits dans le nom ne sont pas répétés ; le texte entre parenthèses est ignoré.
     1 SKU par modèle ET par variation (taille, longueur, largeur, UV = fiche à part) : la COULEUR n'entre jamais dans le SKU. Impression UV (case `a.uv` cochée, ou `a.uvMl` > 0 sur une ancienne fiche) → suffixe « -UV », gravure laser (`a.laser`) → « -LASER » (après -UV) (Antho 2026-10-13). */
  autoSkuAcc(a) {
    const noise = new Set(['DE', 'D', 'DU', 'DES', 'LE', 'LA', 'LES', 'AU', 'AUX', 'AVEC', 'ET', 'EN']);
    const type = this.slugify(a.category), w = this.slugify(a.mainWidth || (a.strapWidths || [])[0] || '');
    // le séparateur décimal du nom (1,2m / 1.2m) est gardé en « . » dans le SKU : LAISSE-20MM-1.2M (et non 1-2M, qui se lit « 12 M »)
    const nm0 = String(a.name || '').replace(/(\s*[—–-]\s*(personnalisation\s+uv|cr[ée]ation\s+th[èe]me\s+uv|gravure\s+laser))+\s*$/i, '');
    let parts = this.slugify((a.sizeLabel ? nm0.replace(/\s*(?:[—–-]\s*)?\btaille\s+[A-Za-z0-9]{1,4}\b/gi, '') : nm0).replace(/\([^)]*\)/g, ' ').replace(/(\d)[.,](?=\d)/g, '$1XDOTX')).replace(/XDOTX/g, '.').split('-').filter(x => x && !noise.has(x));
    const tp = type.split('-').filter(Boolean);
    while (parts.length && tp.some(t => t === parts[0] || (parts[0].length >= 3 && (t.startsWith(parts[0]) || parts[0].startsWith(t))))) parts.shift();   // « Collier » / « Colliers » ; correspondance exacte aussi pour les tokens courts (ex. « 3 » dans « Laisse 3 points »)
    parts = parts.filter(x => x !== w);
    // longueur du produit fini (champ « Longueur produit fini ») : ajoutée seulement si le nom n'en cite pas déjà une
    const plen = U.num(a.productLength);
    if (!a.sizeLabel && plen > 0 && !/(^|[^A-Za-z0-9.])\d+([.,]\d+)?\s*m(?![A-Za-z])/i.test(String(a.name || '').replace(/\([^)]*\)/g, ' '))) parts.push(String(Math.round(plen * 100) / 100).replace(',', '.') + 'M');
    if (a.sizeLabel) parts.push(this.slugify(a.sizeLabel));   // taille S / M / L / XL (Antho 2026-11-01) : c'est elle qui distingue la fiche, à la place de la longueur de référence
    return [type, w, parts.join('-'), (a.uv || a.theme || U.num(a.uvMl) > 0) ? 'UV' : '', a.theme ? 'THEME' : '', a.laser ? 'LASER' : ''].filter(Boolean).join('-');   // impression UV (personnalisation) = SKU à part, suffixe -UV
  },

  autoSku(productName, meatType, variantLabel) {
    let slug = this.slugify(productName);
    const abbrevMap = this.meatAbbrevMap();
    const entries = Object.entries(abbrevMap).sort((a, b) => b[0].length - a[0].length);
    const parts = slug.split('-');
    for (let i = 0; i < parts.length; i++) {
      for (const [full, abbr] of entries) {
        if (full !== abbr && parts[i].length >= full.length && parts[i].startsWith(full)) {
          parts[i] = abbr; break;
        }
      }
    }
    const noise = new Set(['DE', 'D', 'DU', 'DES', 'LE', 'LA', 'LES', 'AU', 'AUX', 'AVEC', 'ET', 'EN']);
    slug = parts.filter(w => !noise.has(w)).join('-');
    slug = slug.replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');
    const vLabel = this.slugify(variantLabel);
    return vLabel ? slug + '-' + vLabel : slug;
  },

  /* SKU d'une variante déduit du SKU d'une AUTRE variante du même produit (2026-09-30) :
     « SABOTS-VEAU » (1 pièce) → base « SABOTS-VEAU » → Lot de 2 = « SABOTS-VEAU-LOT2 » ;
     « FRIANDISE-LAP-50G » → base « FRIANDISE-LAP » → 100 g = « FRIANDISE-LAP-100G ».
     ref = variante qui a déjà un SKU ; renvoie la base (sans suffixe de variante) ou '' si indéductible. */
  skuBaseFrom(ref) {
    const s = String(ref && ref.sku || '').trim().toUpperCase(); if (!s) return '';
    const lab = this.slugify(this.skuVariantLabel(ref));
    if (!lab) return s;
    if (s.endsWith('-' + lab)) return s.slice(0, -(lab.length + 1));
    return '';
  },
  skuWithBase(base, v) { const lab = this.slugify(this.skuVariantLabel(v)); return lab ? base + '-' + lab : base; },
  skuVariantLabel(v) {
    // Le NOM affiché de la variante fait foi (le type poids / pièce / taille n'est jamais choisi par l'utilisateur
    // et une même variante peut changer de nom). Repli sur la valeur seulement si le nom est vide.
    const lab = String(v.label || '').toUpperCase().replace(/\s+/g, '');
    // « Unité » / « Pièce » / « 1 pièce » seul = variante unique : AUCUN suffixe, quel que soit le type de variante
    if (v.mode !== 'gram' && U.num(v.value) <= 1 && /^(1|UN|UNE)?(PC|PCS|PI[EÈ]CES?|UNIT[EÉ]S?|UNIT|U)$/.test(lab.normalize('NFC'))) return '';
    if (v.mode === 'gram') {
      if (lab) return lab;
      return U.num(v.value) >= 1000 ? (U.num(v.value) / 1000) + 'KG' : v.value + 'G';
    }
    // Une seule pièce → AUCUN suffixe (le « -1PC » est redondant). Lot de 2+ → LOT2, LOT5…
    if (v.mode === 'piece') {
      if (lab && !/^[AÀ]?L['’]UNIT[EÉ]$/.test(lab) && !/^(LOTDE|LOT|PC|PCS|PI[EÈ]CES?|UNIT[EÉ]S?|UNIT|U)?\d*(LOT|PC|PCS|PI[EÈ]CES?|UNIT[EÉ]S?|UNIT|U)?$/.test(lab)) return lab;
      return U.num(v.value) > 1 ? 'LOT' + v.value : '';
    }
    return v.label || '';
  },

  /* Arrondi du prix TTC calculé d'un accessoire (Paramètres → Accessoires, 0,50 € par défaut : 20 € / 20,50 €). Prix tapé à la main = jamais arrondi. */
  accPriceStep() { const st = U.num(Store.state.settings.accPriceStep); return st > 0 ? st : 0.5; },
  roundAccPrice(x) { const st = this.accPriceStep(); return Math.round(Math.round(x / st) * st * 100) / 100; },
  /* Supplément de PRIX TTC d'une personnalisation (Antho 2026-10-14, Paramètres → Accessoires) : impression UV, gravure laser, création de thème UV (le thème REMPLACE le supplément UV : il inclut l'impression). Le coefficient s'applique à TOUT le coût (encre et laser compris) ; le supplément s'y ajoute. */
  persoSupplement(a) {
    const S = Store.state.settings, uv = (a.uv !== undefined ? !!a.uv : U.num(a.uvMl) > 0) || !!a.theme;
    return (a.theme ? U.num(S.accPersoTheme) : uv ? U.num(S.accPersoUv) : 0) + (a.laser ? U.num(S.accPersoLaser) : 0);
  },
  /* Prix TTC AUTOMATIQUE d'un accessoire (coefficient) : tout le coût × coeff × (1+TVA), arrondi au prix rond le plus proche (0,50 € par défaut) + supplément de personnalisation.
     Règle d'Antho (2026-10-14) : le coefficient est une INDICATION ; si l'arrondi au plus proche fait passer le coefficient réel SOUS le seuil critique des accessoires, le prix monte
     d'un cran (+0,50 €) quand cela suffit à repasser au-dessus (ex. 26,50 → 27,00) ; un coefficient volontairement très bas n'est pas « remonté ». */
  accAutoTTC(a, c, coeff) {
    const S = Store.state.settings, vat = U.num(S.vatRate) / 100, st = this.accPriceStep(), thr = U.num(S.accCoeffThreshold || S.b2bCoeffThreshold);
    const pb = S.priceBaseHT && c.costP > 0 ? c.costP : c.cost;   // base du coefficient : coût HT universel (interrupteur `priceBaseHT`) ; les seuils restent sur le coût RÉEL
    let p = this.roundAccPrice(pb * coeff * (1 + vat)) + this.persoSupplement(a);
    if (thr > 0 && c.cost > 0 && p / (1 + vat) / c.cost < thr && (p + st) / (1 + vat) / c.cost >= thr) p = Math.round((p + st) * 100) / 100;
    return p;
  },
  accCalc(a) {
    const S = Store.state.settings;
    const vat = U.num(S.vatRate) / 100;
    const c = this.accCost(a);
    const sup = this.persoSupplement(a);   // le coefficient s'applique à TOUT le coût (encre et laser compris, décision d'Antho 2026-10-14) ; le supplément choisi s'ajoute ensuite au prix
    const storedCoeff = U.num(a.coefficient) || 2;
    let coeff, priceHT, priceTTC, priceFixed = false;
    if (a.manual || U.num(a.priceTTCManual) > 0) {   // pièce « prête à finir » ajoutée à la main : son prix est celui saisi (0 si vide), jamais calculé par coefficient
      priceFixed = true;
      priceTTC = U.num(a.priceTTCManual);
      priceHT = priceTTC / (1 + vat);
      coeff = c.costP > 0 ? priceHT / c.costP : 0;
    } else {
      coeff = storedCoeff;
      priceTTC = this.accAutoTTC(a, c, coeff);   // prix « rond » (0,50 € par défaut) quand on passe par le coefficient ; un prix tapé reste exact
      priceHT = priceTTC / (1 + vat);
    }
    const margin = priceHT - c.cost;
    const social = priceHT * (this.socialRateHandmade() / 100);
    const vatAmt = priceTTC - priceHT;
    const socialTTC = priceTTC * (this.socialRateHandmade() / 100);
    const profitAssujetti = margin - social;
    const profitActuel = priceTTC - c.cost - socialTTC;
    const effCoeff = c.cost > 0 ? priceHT / c.cost : 0;
    const coeffU = c.costP > 0 ? priceHT / c.costP : 0;
    const thr = U.num(S.accCoeffThreshold || S.b2bCoeffThreshold);
    return { ...c, coeffU, coeff, storedCoeff, persoSup: sup, priceFixed, priceHT, priceTTC, margin, social, vatAmt, profitAssujetti, profitActuel, effCoeff, critical: effCoeff < thr };
  },

  /* ───── Passage à la BASE DE PRIX HT UNIVERSELLE (Antho 2026-11-08, option 1 : « mes prix TTC ne bougent pas ») ─────
     Avant : coût (TVA d'achat du fournisseur comprise) × coeff, puis + TVA de vente = TVA comptée deux fois, coefficient dépendant du fournisseur.
     Après (`settings.priceBaseHT`) : coût HT × coeff, puis + TVA de vente. Pour que AUCUN prix TTC ne bouge, on recalcule les coefficients ; si un prix tombait quand même
     à côté (arrondi, sachet plus cher…), il est FIGÉ à son prix actuel (prix fixé, ↺ pour revenir au calcul). Ne modifie rien : renvoie le plan (et l'applique avec `applyPriceBase`). */
  _withBase(on, fn) { const S = Store.state.settings, was = S.priceBaseHT; S.priceBaseHT = on; try { return fn(); } finally { S.priceBaseHT = was; } },
  _calcAllM(p, on) {
    return this._withBase(on, () => {
      const base = this.baseUnitCost(p), vs = p.variants || [], na = vs.filter(v => v.enabled !== false).length; let idx = 0;
      return vs.map(v => { const en = v.enabled !== false; const c = this.variantCalc(p, v, en ? idx : 0, base, na); if (en) idx++; return c; });
    });
  },
  priceBasePlan() {
    const S = Store.state.settings, r4 = x => Math.round(x * 10000) / 10000, cl = o => JSON.parse(JSON.stringify(o));
    const ratio = c => (c.costHT > 0 && c.cost > 0) ? c.cost / c.costHT : 1;
    const plan = { mast: [], acc: [], products: 0, lines: 0, frozen: 0, changedCoeff: 0 };
    (Store.state.catalogM || []).forEach(p => {
      const vs = p.variants || []; if (!vs.length) return;
      const old = this._calcAllM(p, false), np = cl(p), fixed = v => U.num(v.priceTTCManual) > 0;
      np.variants.forEach((v, i) => { if (!fixed(v) && U.num(v.coeff) > 0) v.coeff = r4(U.num(v.coeff) * ratio(old[i])); });
      const autoIdx = vs.map((v, i) => (v.enabled !== false && !fixed(v) && !(U.num(v.coeff) > 0)) ? i : -1).filter(i => i >= 0);
      const common = U.num(p.coefficient) || 2;
      const cands = [...new Set(autoIdx.map(i => r4(common * ratio(old[i]))))];
      let best = cands[0], bestN = -1;
      if (!cands.length) best = r4(common * ratio(old[0]));
      cands.forEach(cd => {
        np.coefficient = cd;
        const nc = this._calcAllM(np, true), n = autoIdx.filter(i => Math.abs(nc[i].priceTTC - old[i].priceTTC) < 0.001).length;
        if (n > bestN) { bestN = n; best = cd; }
      });
      np.coefficient = best;
      let nc = this._calcAllM(np, true);
      const rows = vs.map((v, i) => {
        let frozen = false;
        if (v.enabled !== false && Math.abs(nc[i].priceTTC - old[i].priceTTC) > 0.001) { np.variants[i].priceTTCManual = Math.round(old[i].priceTTC * 100) / 100; np.variants[i].coeff = ''; frozen = true; }
        return { v, i, frozen };
      });
      if (rows.some(r => r.frozen)) nc = this._calcAllM(np, true);
      const out = rows.map(r => ({ label: this.labelVariant(r.v), enabled: r.v.enabled !== false, oldTTC: old[r.i].priceTTC, newTTC: nc[r.i].priceTTC, oldCoeff: old[r.i].effCoeff, newCoeff: nc[r.i].coeffU, wasFixed: fixed(r.v), frozen: r.frozen }));
      plan.mast.push({ p, np, name: p.name, rows: out });
      out.forEach(r => { if (r.enabled) { plan.lines++; if (r.frozen) plan.frozen++; } });
      plan.products++;
    });
    // Accessoires : un coefficient par fiche (commun à la famille s'il la suit)
    const allA = (Store.state.catalogA || []), groups = {};
    allA.forEach(a => { (groups[a.groupId || ('solo:' + a.id)] = groups[a.groupId || ('solo:' + a.id)] || []).push(a); });
    const calcA = (a, on) => this._withBase(on, () => this.accCalc(a));
    Object.values(groups).forEach(mem => {
      const olds = mem.map(a => calcA(a, false)), nms = mem.map(a => cl(a));
      const fixedA = a => a.manual || U.num(a.priceTTCManual) > 0;
      const followers = mem.map((a, i) => (!fixedA(a) && (Accessoires._follows(a) || mem.length === 1)) ? i : -1).filter(i => i >= 0);
      mem.forEach((a, i) => { if (!fixedA(a) && !followers.includes(i)) nms[i].coefficient = r4((U.num(a.coefficient) || 2) * ratio(olds[i])); });
      const gc = U.num(mem[0].groupCoeff) || U.num(mem[followers[0]] && mem[followers[0]].coefficient) || 2;
      const cands = [...new Set(followers.map(i => r4((U.num(mem[i].coefficient) || gc) * ratio(olds[i]))))];
      let best = cands[0] || r4(gc), bestN = -1;
      cands.forEach(cd => {
        const n = followers.filter(i => { const t = cl(nms[i]); t.coefficient = cd; return Math.abs(calcA(t, true).priceTTC - olds[i].priceTTC) < 0.001; }).length;
        if (n > bestN) { bestN = n; best = cd; }
      });
      mem.forEach((a, i) => {
        if (followers.includes(i)) nms[i].coefficient = best;
        if (a.groupId) nms[i].groupCoeff = best;
        const base = calcA(nms[i], true);
        let frozen = false;
        if (!fixedA(a) && Math.abs(base.priceTTC - olds[i].priceTTC) > 0.001) { nms[i].priceTTCManual = Math.round(olds[i].priceTTC * 100) / 100; frozen = true; }
        const nc = frozen ? calcA(nms[i], true) : base;
        if (a.manual) return;   // pièce « prête à finir » : prix saisi, rien à changer
        plan.acc.push({ a, na: nms[i], name: a.name, group: a.groupName || '', oldTTC: olds[i].priceTTC, newTTC: nc.priceTTC, oldCoeff: olds[i].coeff, newCoeff: nc.coeff, wasFixed: fixedA(a), frozen });
        plan.lines++; if (frozen) plan.frozen++;
      });
    });
    return plan;
  },
  /* Applique le plan : remplace coefficients / prix fixés, allume l'interrupteur, UNE seule entrée « Annuler » (fiches + réglage). */
  applyPriceBase() {
    const S = Store.state.settings; if (S.priceBaseHT) return null;
    const plan = this.priceBasePlan(), snaps = [], cl = o => JSON.parse(JSON.stringify(o));
    // Garde-fou : si un seul prix TTC devait bouger, on n'applique RIEN (l'ancien calcul reste en place)
    const bad = plan.mast.reduce((n, m) => n + m.rows.filter(r => r.enabled && Math.abs(r.newTTC - r.oldTTC) > 0.001).length, 0) + plan.acc.filter(r => Math.abs(r.newTTC - r.oldTTC) > 0.001).length;
    if (bad > 0) return { blocked: true, bad, plan };
    plan.mast.forEach(m => {
      snaps.push({ domain: 'catalogM', id: m.p.id, before: cl(m.p) });
      m.p.coefficient = m.np.coefficient; m.p.variants.forEach((v, i) => { v.coeff = m.np.variants[i].coeff; if (U.num(m.np.variants[i].priceTTCManual) > 0) v.priceTTCManual = m.np.variants[i].priceTTCManual; });
    });
    plan.acc.forEach(r => {
      snaps.push({ domain: 'catalogA', id: r.a.id, before: cl(r.a) });
      r.a.coefficient = r.na.coefficient; if (r.a.groupId) r.a.groupCoeff = r.na.groupCoeff; if (r.frozen) r.a.priceTTCManual = r.na.priceTTCManual;
    });
    S.priceBaseHT = true;
    Store.state.catalogM.forEach(c => Stock.syncPricesFromCatalog(c.id));
    const entry = Store.log('paramètres', `Prix calculés sur une base HT universelle : ${plan.products} produit(s) mastication, ${plan.acc.length} accessoire(s), ${plan.frozen} prix figé(s) pour ne pas bouger`, { type: 'restoreBatch', data: snaps, settingsBefore: { priceBaseHT: false } });
    Store.save('settings', 'catalogM', 'catalogA', 'stockM');
    return { plan, entry };
  },

  /* Coût de revient TOTAL d'une ligne de vente (pour la marge).
     Ventes récentes : `i.cost` a été figé à la vente (exact, coût réel des lots). Ventes
     passées (avant cette fonctionnalité) : estimation avec le coût de revient ACTUEL —
     variante stock (`v.costUnit`) pour la mastication, `accCalc` pour l'accessoire,
     coût unitaire pour le consommable. Renvoie le coût de la ligne entière (× qté). */
  /* Part « ton temps de fabrication » du coût d'un accessoire vendu (minutes × taux horaire de la fiche, ESTIMÉE d'après la fiche actuelle) : déjà comprise dans le coût de revient, donc retirée du bénéfice ;
     sert seulement à afficher « bénéfice avec ton temps » (Compta, Stats, Tableau de bord). N'entre dans AUCUN calcul de coût ni de bénéfice. */
  saleItemLabor(i) {
    if (i.kind !== 'A') return 0;
    const a = Store.state.catalogA.find(x => x.id === i.pId);
    return a ? U.num(this.accCalc(a).laborCost) * U.num(i.qty) : 0;
  },
  saleItemCost(i) {
    if (i.cost !== undefined && i.cost !== null && i.cost !== '') return U.num(i.cost);
    const qty = U.num(i.qty);
    if (i.kind === 'A') { const a = Store.state.catalogA.find(x => x.id === i.pId); return a ? U.num(this.accCalc(a).costBase) * qty : 0; }
    if (i.kind === 'C') { const co = Store.state.consumables.find(x => x.id === i.pId); return co ? U.num(co.costUnit) * this.vatK() * qty : 0; }
    const p = Store.state.stockM.find(x => x.id === i.pId);
    const v = p && (p.variants || []).find(x => x.id === i.vId);
    return v ? U.num(v.costUnit) * qty : 0;
  }
};
