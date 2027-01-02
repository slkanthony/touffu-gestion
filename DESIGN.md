# DESIGN.md — Brief design permanent de Touffu Gestion

> **À lire avant toute modification visuelle, tout nouvel écran ou toute nouvelle fonctionnalité qui touche l'interface.**
> Ce document est la référence unique du style de l'application. Si une page existante ne le respecte pas, on la rapproche de ce brief quand on y touche ; on n'invente pas un nouveau style à côté.

Statut : **validé par Antho le 2026-12-09** sur la maquette « Prototype verre » (« j'adore ! »), puis appliqué à toute l'appli.
- L'habillage vit dans **`css/glass.css`** (chargé après `style.css` et `agenda.css`) et **`js/ui-glass.js`** (graphiques, compteurs, cloche). Une nouvelle page n'a rien à ajouter : elle hérite de tout en utilisant les classes existantes (`.card`, `.kpi`, `.seg`, `.btn-*`, tableaux…).
- Ne jamais refaire une couleur, un rayon ou une ombre dans une page : si un réglage manque, il s'ajoute dans `css/glass.css`.
- Typographie : Quicksand partout (texte **et** titres de page), Berkshire Swash réservé au logo. La maquette proposait aussi Outfit et Plus Jakarta Sans : Antho n'a pas demandé à changer, on reste sur Quicksand.

---

## 1. Intentions

Touffu Gestion est l'outil de travail quotidien de Touffu Shop (stock, ventes, marchés, agenda, caisse, compta). Le design doit :

1. **Être cohérent partout.** Agenda, Caisse, Calculette, Statistiques… doivent avoir l'air de la même application que le Tableau de bord. Aujourd'hui ce n'est pas le cas : c'est le premier chantier.
2. **Être moderne et vivant.** Surfaces en verre dépoli (glassmorphism), reflets doux (effet glossy), coins bien arrondis, graphiques animés. Fini les widgets plats et les camemberts « Excel ».
3. **Rester lisible et rapide sur un marché** : téléphone en plein soleil, gros doigts, réseau faible. La beauté ne doit jamais coûter la lisibilité d'un prix ou d'une quantité.
4. **Respecter la marque Touffu** : bleu nuit, caramel, beige rosé.

Inspirations fournies par Antho (déc. 2026) : tableaux de bord bancaires / e-commerce récents — cartes arrondies flottantes, pastilles de navigation « pilule » en haut, grands chiffres clés, graphiques épurés, fonds dégradés derrière des panneaux translucides.

---

## 2. Couleurs officielles de la marque

Source : `css/style.css` (`:root`). **Ne jamais écrire une couleur en dur dans une page** : toujours passer par une variable CSS. Si une teinte manque, on l'ajoute dans `:root` (et dans le thème sombre) avec un nom clair.

### Couleurs de marque

| Variable | Valeur | Rôle |
|---|---|---|
| `--nuit` | `#133340` | Bleu nuit Touffu : barre du haut, titres, boutons principaux (clair) |
| `--nuit-2` | `#0e2833` (sombre : `#060f13`) | Fond profond, fond de page du thème sombre |
| `--caramel` | `#a67153` | Couleur d'accent : onglet actif, bouton d'action, sélection, focus |
| `--caramel-2` | `#8a5a41` (sombre : `#d99a78`) | Caramel foncé / caramel lumineux en sombre (texte d'accent) |
| `--beige` | `#f2e6d8` | Beige rosé : fond de page clair, texte sur bleu nuit |
| `--creme` | `#fbf6ee` | Fond de modale (clair) |
| `--blanc` | `#fffdf9` | Blanc cassé |
| `--gris` | `#5c6a78` (sombre : `#8fa3b0`) | Texte secondaire, libellés (bleu gris de la charte : `#718096`) |
| `--texte` | `#1c2b33` (sombre : `#eee3d3`) | Texte courant |

### Couleurs d'état

| Variable | Valeur | Rôle |
|---|---|---|
| `--ok` | `#4a7c59` | Positif : bénéfice, stock OK, payé |
| `--warn` | `#b97a24` | Attention : DLUO proche, stock bas |
| `--alerte` | `#c0564a` | Négatif : perte, rupture, retard, suppression |

### Palette des graphiques

`U.CHART_COLORS` (`js/utils.js`) : palette catégorielle partagée par **tous** les graphiques, accordée à la marque depuis le 2026-12-09 (caramel, lagon, sable, argile, acier, sauge, mauve, abricot… ; plus d'arc-en-ciel). Part « Autres » : `U.CHART_OTHER`. Ne pas créer de palette locale dans une page. Pour une série unique, utiliser le caramel ; pour « cette période vs période précédente », caramel plein + bleu gris translucide.

### Thème

Le **thème sombre est le thème par défaut** (`Theme.get()` renvoie `dark`). Toute nouvelle page doit être vérifiée dans **les deux thèmes**. Le verre dépoli se règle par des variables (§4) qui ont une valeur claire et une valeur sombre.

---

## 3. Typographie

Polices hébergées dans `fonts/` (aucun appel à Google, à conserver ainsi).

| Usage | Police | Règle |
|---|---|---|
| Logo « Touffu » | **Berkshire Swash** | Uniquement le logo de la barre du haut et de l'écran de connexion |
| Titres de page | **Quicksand 700**, 1.9 à 2.6rem, interlettrage −0.02em | Variable `--font-title` dans `css/glass.css` (validé avec la maquette) |
| Tout le reste | **Quicksand** (400 à 700) | Texte, boutons, tableaux, libellés, chiffres |

Règles :
- **Une seule police de texte** dans toute l'appli. `Questrial` est encore cité dans `css/agenda.css` mais n'est pas chargé : c'est une incohérence à supprimer (remplacer par Quicksand) lors de la passe design de l'Agenda.
- Hiérarchie : titre de page (Quicksand 700, grand) → titre de carte `h2` (Quicksand 600, ~1.05rem) → libellé (Quicksand 600–700, petit, gris) → texte (Quicksand 400–500, 15px).
- **Chiffres** (prix, quantités, KPI, tableaux) : toujours `font-variant-numeric: tabular-nums` (classe `.num`) pour que les colonnes s'alignent.
- Grands chiffres clés (KPI) : gros, gras, une seule ligne ; les décimales et le « € » peuvent être plus petits et plus pâles (comme dans les inspirations : **84 250**`,80 €`).
- Pas de texte en majuscules sur plus de 3 mots ; les majuscules sont réservées aux petits libellés (en-têtes de tableau, sur-titres).
- La typographie de texte courant reste à confirmer par Antho après la maquette : si elle change, on change **uniquement** les `@font-face` et la variable de police, jamais page par page.

---

## 4. Direction visuelle : verre dépoli, glossy, arrondis

### Fond de page
- Un fond **légèrement dégradé** aux couleurs de la marque, pas un aplat : en sombre, bleu nuit profond avec halos diffus bleu nuit / caramel ; en clair, beige rosé avec halos crème / caramel très pâle.
- Le fond est fixe (`background-attachment: fixed`) : ce sont les panneaux qui défilent par-dessus.

### Surfaces en verre (cartes, barre du haut, modales, menus déroulants)
Recette de base (les valeurs en vigueur sont dans `css/glass.css`, qui fait foi ; ne jamais les recopier dans une page) :

```css
:root {
  --glass-bg: rgba(255, 253, 249, 0.62);          /* clair */
  --glass-border: rgba(255, 255, 255, 0.55);
  --glass-blur: 18px;
  --glass-shine: linear-gradient(135deg, rgba(255,255,255,.45), rgba(255,255,255,0) 45%);
  --glass-shadow: 0 1px 0 rgba(255,255,255,.5) inset, 0 10px 30px rgba(19,51,64,.12);
}
:root[data-theme="dark"] {
  --glass-bg: rgba(28, 56, 68, 0.55);
  --glass-border: rgba(242, 230, 216, 0.10);
  --glass-shine: linear-gradient(135deg, rgba(255,255,255,.08), rgba(255,255,255,0) 45%);
  --glass-shadow: 0 1px 0 rgba(255,255,255,.06) inset, 0 12px 34px rgba(0,0,0,.35);
}
.glass {
  background: var(--glass-shine), var(--glass-bg);
  border: 1px solid var(--glass-border);
  box-shadow: var(--glass-shadow);
  backdrop-filter: blur(var(--glass-blur)) saturate(140%);
  -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(140%);
}
```

Règles :
- **Lisibilité d'abord** : le texte posé sur du verre doit garder un contraste d'au moins 4.5:1 (AA). Si ce n'est pas le cas, on augmente l'opacité de `--glass-bg`, on ne fonce pas le texte au cas par cas.
- Pas de verre sur verre sur verre : au maximum **deux niveaux** (carte en verre → zone intérieure un peu plus opaque).
- Prévoir un repli si `backdrop-filter` n'est pas supporté : fond plus opaque (`@supports not (backdrop-filter: blur(1px))`).
- Les tableaux longs et les formulaires de saisie (Caisse, Paniers) utilisent une surface **plus opaque** que les cartes de synthèse : on y lit des chiffres, pas une ambiance.

### Arrondis
| Élément | Rayon |
|---|---|
| Grandes cartes, modales | 20–24px (`--radius-lg`) |
| Cartes KPI, panneaux internes | 16px (`--radius`, aujourd'hui 14px) |
| Champs, boutons | 12px |
| Pastilles, badges, onglets « pilule », sélecteurs segmentés | 999px (entièrement arrondi) |

### Ombres et profondeur
- Ombres larges et douces, jamais de trait noir dur. Les bordures sont fines et translucides.
- Au survol d'un élément cliquable : léger soulèvement (`translateY(-2px)`) + ombre un peu plus marquée. Pas de changement de couleur brutal.

### Icônes
- Jeu unique : **Lucide** (`js/icons.js`, via `U.icon('nom')`). Plus de nouveaux emojis dans l'interface (les emojis historiques sont convertis par `EMOJI_ICON`).
- Icône dans une pastille ronde translucide (36–40px) quand elle introduit une carte ou une ligne de liste.
- **Info-bulle ⓘ** (`U.info(html)`) : pastille caramel **pleine** de 16px avec un « i » blanc (jamais transparente : elle disparaissait sur le verre). Sa bulle est un verre **quasi opaque** (97 %) + flou, bordure caramel fine : le texte de la page ne doit jamais se lire à travers (Antho 2026-12-09).

---

## 5. Structure et navigation

- **La barre de navigation reste en haut** (choix ferme d'Antho). Pas de barre latérale.
- Barre du haut en verre, collée en haut (`position: sticky`), contenant de gauche à droite :
  1. le logo **Touffu** + « GESTION » (clic = mode visite, à conserver) ;
  2. les onglets sous forme de **pastilles « pilule »** dans un conteneur arrondi ; l'onglet actif est une pilule **pleine bleu nuit (thème clair) / beige (thème sombre)** (`--solid`) ;
  3. à droite, dans des boutons ronds : le bouton **Étiquettes** (icône étiquette caramel, `Equipe.button()` : ouvre directement la demande d'étiquettes, pensé pour les mains occupées), la **cloche des notifications** (`Notif`, `js/ui-glass.js`), l'état de synchro, la bascule clair/sombre.
- La barre flotte (marge autour, entièrement arrondie). Les onglets **se partagent toute la largeur** (pas de vide à droite). « GESTION » à côté du logo reste **toujours visible**, même fenêtre réduite (Antho 2026-12-09).
- **Le texte d'un bouton ne déborde jamais** : dans une rangée (`.frow`, `.toolbar`, filtres…), un bouton est au moins aussi large que son texte et c'est la rangée qui passe à la ligne (règle commune dans `css/glass.css`). Ne pas fixer de largeur minimale en px sur un bouton.
- Petits champs encadrés (Coeff, Décote, Réduction…) : **pilule arrondie** (`.b2b-disc-badge`), jamais un cadre carré. Si les onglets ne tiennent pas, `App.fitNav` passe en icône au-dessus du libellé, puis serré, puis icônes seules (ordinateur).
- Le module Agenda / Caisse / Calculette n'a **pas d'entrée dans la barre du haut** (Antho 2026-12-09) : il s'ouvre depuis le **Tableau de bord**, dont l'onglet reste allumé sur toutes ses pages.
- **Sur téléphone et tablette (≤ 860 px, 2026-12-09)** : la barre reste en haut mais tient sur **une seule ligne** : logo (« GESTION » dessous) · bouton **« page en cours »** (icône + nom + ☰) · cloche. Ce bouton ouvre **toutes les pages en grille** de tuiles juste sous la barre, avec la bascule clair / sombre en bas (`App.toggleNavMenu`, `.nav-menu-btn`, `.topnav.menu-open`). Plus de barre d'onglets à faire glisser de côté (Antho trouvait la version mobile « inutilisable »).
- **Sous-navigation d'un module** (ex. Agenda : Accueil, Agenda, Caisse, Calculette, Historique, Partager) : **un seul composant**, le sélecteur segmenté `.seg` en pilule, placé sous le titre de page. On n'utilise plus d'onglets soulignés (`.ag-subnav`) à côté.
- En-tête de page standard : titre (Quicksand 700) + sous-titre gris à gauche, actions principales à droite (bouton caramel pour l'action n°1, boutons secondaires en verre).
- Grille de contenu : cartes en grille responsive (`.grid.c2/.c3/.c4`), espacement régulier de 16–20px. Largeur max 1760px, centrée.

---

## 6. Animations et graphiques

Objectif : une appli **vivante**, sans être agitée.

### Règles générales
- Durées : 150–250 ms pour les interactions (survol, clic, ouverture), 600–900 ms pour l'apparition des graphiques et des chiffres.
- Courbe : `cubic-bezier(.2, .8, .2, 1)` (sortie douce) par défaut.
- Apparition des cartes à l'arrivée sur une page : montée de 10–14px, **en cascade** (40–60 ms de décalage entre cartes), une seule fois.
- **Jamais d'animation d'opacité sur une surface en verre** (`backdrop-filter`) : pendant le fondu, Chrome perd le flou et la saturation, la carte paraît grise/noire puis « devient bleue » d'un coup (signalé par Antho le 2026-12-09). On anime `transform` seulement.
- **Respecter `prefers-reduced-motion`** : dans ce cas, aucune animation de mouvement (règle déjà présente dans `style.css`, à étendre aux animations Chart.js et aux compteurs).
- Pas d'animation qui retarde une saisie en Caisse ou en Paniers : la vente passe avant l'effet.

### Graphiques (Chart.js 4, `js/vendor/chart-4.6.1.js`)
- **Animés à l'apparition** : courbes qui se tracent de gauche à droite, barres qui montent depuis zéro, anneaux qui se remplissent dans le sens horaire.
- Réglages communs centralisés dans **`Fx.chartDefaults()`** (`js/ui-glass.js`, appelé à chaque rendu, suit le thème) : ne pas les recopier dans un `new Chart(...)`. Une courbe avec `fill: true` reçoit automatiquement un dégradé de sa couleur (greffon `touffuGlow`) :
  - police Quicksand, couleur de texte du thème ;
  - grilles très discrètes (pointillées ou absentes), pas de bordure d'axe ;
  - infobulles en verre (fond translucide, coins arrondis, chiffre en gras) ;
  - barres aux coins arrondis (`borderRadius` 6–8) ;
  - courbes lissées (`tension` ~0.35) avec **remplissage en dégradé** sous la courbe (caramel → transparent) ;
  - un point mis en évidence au survol, avec ligne verticale de repère.
- **Camemberts** : remplacés par des **anneaux** fins avec le total au centre (`U.donutCenter`). Au-delà de 8 parts, les 7 plus grosses + une part **« Autres (n) »** (`U.donutTop`, détail dans l'infobulle). La légende affiche le **%** de chaque part.
- **Style commun automatique** (plugin `touffuStyle` dans `js/ui-glass.js`, appliqué à tous les graphiques, rien à refaire par page) : anneau `cutout` 72 %, parts espacées aux coins arrondis, ombre douce ; barres en **dégradé** de leur couleur, coins arrondis (10), épaisseur max 34 px, sans grille sur l'axe des catégories.
- Chaque graphique est **dans une carte**, avec un titre, un sous-titre (période) et, si utile, un sélecteur de période en pilule (`Semaine / Mois / Année`) en haut à droite.
- **Comparer des entrées et des sorties** (Statistiques → Revenus & dépenses, 2026-12-12, Antho : « pas juste des chiffres face à une colonne de chiffres ») : une barre d'entrées (vert clair) à côté d'une pile de sorties par poste, + une courbe pointillée (solde ou bénéfice). Pour « où part l'argent » : cascade horizontale (barres flottantes, montant et % écrits au bout). Un tableau de chiffres reste disponible, mais replié sous le graphique.
- **Comparer des groupes sur un indicateur** (coeff moyen par viande, bénéfice par événement) : barres horizontales triées, valeur écrite au bout, rouge (`#c0564a`, = `--alerte`) sous le seuil + ligne pointillée du seuil. Pas d'anneau pour un simple comptage déjà montré ailleurs.
- Mini-courbes (sparklines) dans les cartes KPI pour montrer la tendance sans ouvrir Statistiques.
- Détruire le graphique précédent avant d'en recréer un (`this._charts[id]?.destroy()`), comme aujourd'hui.

### Chiffres
- Les grands chiffres des KPI (`.kpi .v`, `.hero-big`, `.hero-mini b`, ou tout élément `[data-count]`) **comptent** de 0 jusqu'à leur valeur à l'arrivée sur la page (`Fx.enter()`, ≈ 800 ms), puis restent fixes (pas de recomptage à chaque rafraîchissement de données).
- Variation affichée dans une petite pastille : `↗ +8 %` en vert (`--ok`) ou `↘ −5 %` en rouge (`--alerte`).

---

## 7. Composants à réutiliser

Avant de créer un composant, **chercher s'il existe déjà** dans `css/style.css` et `js/utils.js` (`U.seg`, `U.icon`, `U.customSelect`, `U.donutCenter`…). On enrichit l'existant plutôt que de dupliquer.

### Carte KPI
```html
<div class="kpi glass good" onclick="…">
  <div class="kpi-head"><span class="kpi-ico">${U.icon('euro')}</span><span class="l">Chiffre d'affaires</span></div>
  <div class="v num">1 284<small>,50 €</small></div>
  <div class="kpi-foot"><span class="delta up">↗ +8 %</span><span class="muted">vs mois dernier</span></div>
  <canvas class="kpi-spark"></canvas>   <!-- optionnel -->
</div>
```
- Variantes d'état existantes à garder : `.good` / `.warn` / `.bad` / `.info2`. L'état se voit par la couleur du chiffre et de la pastille d'icône, **plus par une barre de couleur sur le bord gauche** (style à abandonner progressivement).
- Données sensibles : classe `.sensitive` (floutée en mode visite) — à conserver.

### Carte de contenu
```html
<section class="card glass">
  <header class="card-head">
    <div><h2>Profit & pertes</h2><p class="muted">Les 8 derniers mois</p></div>
    <div class="card-actions">${U.seg(...)}</div>
  </header>
  …
</section>
```

### Tableau
- Dans une carte, en-têtes en petites majuscules grises, lignes aérées (12px vertical), **pas de bordures verticales**, séparateurs de lignes très fins.
- Survol d'une ligne : léger fond caramel translucide. Pas d'alternance de couleurs marquée.
- Colonnes de montants alignées à droite avec `.num`. Statuts en **badges pilule** (`.badge.ok/.warn/.bad/.info`).
- Sur téléphone : le tableau défile dans `.table-wrap` ; au-delà de 5 colonnes, prévoir une vue en cartes empilées.

### Agenda
- Calendrier dans une carte en verre ; jours en cases arrondies (`.cal-day`), aujourd'hui entouré de caramel, jour sélectionné en caramel plein.
- Pastilles de couleur des événements gardées : événement `--caramel`, livraison `--ok`, échéance `--alerte`, bloqué `--gris`, avec la légende sous le calendrier.
- Liste des rendez-vous du jour à côté (ou dessous sur téléphone) en lignes avec icône en pastille ronde, titre en gras, méta en gris.
- La sous-navigation de l'Agenda utilise `.seg` (voir §5).

### Avoirs (`js/avoirs.js`, 2026-12-29)
- Une personne = une ligne `.pt-card.av-row` : nom cliquable (ouvre la fiche), code du site en `.tag` + pastille d'état (`Avoirs.stateBadge`), montant `.pt-due`, puis « Avoir utilisé » (caramel) et « Créer / Modifier le code » (verre). Passe à la ligne sur téléphone.
- Répertoire → Partenaires & avoirs : second `.seg` en trois parties sous la barre d'onglets.

### Compte rendu URSSAF (`js/urssaf.js`, `css/urssaf.css`, 2027-01-01)
- Compta → bouton principal « Compte rendu URSSAF », à côté de la période (demandé par Antho dans Compta, pas dans Achats) : fenêtre large, mois en haut, **note rouge** `.ur-note` (montant facturé, pas le net Stripe ; `.warn` ambre pour un avertissement), deux sections `.ur-sec`, totaux `.ur-total`.
- Une ligne `.ur-row` = une case à cocher sur toute la ligne (≥ 48 px) ; décochée : estompée **et** montant barré. Une ligne douteuse porte un badge écrit, jamais la couleur seule.
- **Nature** sous chaque ligne (`.ur-nat`, caramel) : achat-revente / artisanat ; article non reconnu = petit `.seg` pour trancher. Totaux en grille `.ur-grid` : trois groupes (Achat-revente, Artisanat, Tout cumulé), chacun avec « Total » et « Hors liquide », car l'URSSAF demande un montant par nature ; Site / En direct / Dont liquide / Total en colonnes, jamais un `<table>` (il serait empilé sur téléphone).
- **Sans suite** : bouton en verre « Clôturer sans facturer » sur une ligne décochée (« Rouvrir » depuis le mois d'origine). Une fois clôturée, « Retirer de la liste » la masque ; une ligne discrète `.ur-gone` en bas de section dit combien sont masquées, avec « Afficher ».
- **Lecture du site** : une seule pour toute la fenêtre, changer de mois est immédiat. À la réouverture, la dernière lecture s'affiche tout de suite avec « Vérification des commandes du site… » ; l'image attend la fin de la vérification.
- **Liquide** : colonne caramel « Dont liquide » dans le tableau des totaux, et ligne « Hors liquide » (à comparer avec le compte en banque), à l'écran et sur l'image.
- **Remboursement du site** : la commande affiche son reste (« 15 € remboursés sur 40 € ») ; fait un mois suivant, il est rappelé ce mois-là dans une note ambre.
- **Alerte** : Paramètres → Réglages financiers → Déclaration URSSAF (`Urssaf.settingsHtml()`), ligne « À faire » dans la cloche et question à l'ouverture, une fois par jour, jusqu'à « J'ai fait cette déclaration ».
- Bouton principal « Copier l'image » (`U.copyImage`, à coller dans une conversation), « Enregistrer » en verre à côté ; copie refusée : l'image est enregistrée.
- L'image exportée est dessinée par l'appli (canvas, `U.imgPalette`), comme les devis : pas de html2canvas (ressource externe, et il ne sait pas rendre le verre).

### Suivi de colis
- `WooCmd.trackCard(id)` dans un `[data-bx-card]` : dernière étape en badge, référence et lien du colis, puis frise verticale (`.bx-list`, étape en cours en vert). Version une ligne : `WooCmd.trackChip(id)` dans un `[data-bx-chip]`.

### Saisie groupée (sachets)
- `Sachets.open(list)` : une fenêtre, une ligne par élément (`.sac-row` : libellé, choix prérempli, nombre), un récapitulatif des totaux et **un seul « Valider »**. À préférer à plusieurs fenêtres l'une après l'autre. L'effet sur les prix ne s'affiche que s'il y en a un.

### Raccourcis d'une page à l'autre (2026-12-28)
- **Stock faible → Achats** : bouton icône par ligne, `shopping-cart` = créer la commande « à recevoir », `truck` en `--ok` = déjà commandé (ouvre la commande). Toujours une info-bulle qui dit l'action. Dans « Commande à passer », bouton caramel « Créer dans Achats » par fournisseur.
- **Cadeau** : seulement dans le ticket de vente (pastille `.tk-gift` sous le prix ; une fois offert : pastille verte « Offert » et 0,00 €). Pas dans le panier composé : le cadeau se choisit au moment de la vente (Antho 2026-12-29).
- **Étiquettes d'un lot** : bouton icône `tag` sur la ligne du lot (`Etiq.openLot`), arrive directement sur les quantités.
- **Valeur reprise d'une autre page** (agenda, dernière édition) : champ pré-rempli modifiable + message court « Repris de… » ; ne jamais écraser ce qui a été tapé.

### Caisse / Calculette
- Mêmes cartes, mêmes boutons, mêmes champs que le reste de l'appli : la Caisse ne doit pas avoir son propre style.
- Grands boutons tactiles (≥ 48px de haut), total bien visible en gros chiffres, bouton de validation caramel pleine largeur.

### Boutons
| Type | Usage | Style |
|---|---|---|
| Principal | 1 seule action majeure par zone | Caramel plein, texte blanc, pilule ou 12px |
| Secondaire | Autres actions | Verre (`.btn-ghost`), bord fin |
| Danger | Supprimer, annuler une vente | `--alerte`, toujours avec confirmation |
| Icône | Actions compactes | Bouton rond 36–40px, en verre |

### Formulaires
- Libellé au-dessus du champ (`.fg > label`), champs arrondis 12px, fond légèrement translucide, anneau de focus caramel.
- Les choix courts (2 à 5 options) en sélecteur segmenté `.seg`, pas en liste déroulante.
- Menus déroulants et listes de suggestions : un seul habillage (fin de `css/glass.css`, « Menus déroulants ») : verre quasi opaque, bord caramel, coins arrondis, lignes sans rayures, choix actuel caramel plein. Les `<select>` sont habillés tout seuls (`U.nsel`). Le calendrier des dates (`.dsel-panel`) et tout autre panneau flottant suivent la même règle : **jamais** `var(--card-bg)` seul (trop transparent sur le verre), toujours le verre quasi opaque à 97 % (Antho 2026-12-15, Répertoire).
- **Un menu ouvert passe toujours devant les blocs suivants** (2026-12-12) : chaque carte en verre forme sa propre pile d'affichage, donc le panneau d'un menu maison (`<details class="multiselect">`, `U.customSelect`, `U.multiSelect`, `details.pack-picker`, `.autocomplete .ac-list`) passait sous la carte suivante. Règle en fin de `css/glass.css` : la carte (ou le pli `details.fold`, ou le bloc de page) qui contient un menu ouvert monte à `z-index: 70` (sous la barre du haut et les fenêtres) et un pli cesse de couper ce qui dépasse. Un nouveau type de menu à panneau dans la page doit être ajouté à cette règle, ou posé sur `<body>` en `position: fixed` comme `U.nsel` et `#clCombo`.
- **Jamais de `<datalist>`** : son menu est dessiné par le navigateur (blanc, hors DA). Pour un champ à suggestions : `<input data-clcombo="dl:<id du datalist>" autocomplete="off">` (le `<datalist>` sert juste de réservoir d'options, sans attribut `list=`).

### Modales
- Panneau en verre plus opaque, rayon 20–24px, fond de page flouté derrière, apparition en fondu + léger zoom (≈ 200 ms).
- Actions en bas à droite : secondaire puis principal.
- **La rangée « Fermer / Valider » est toujours visible** (audit 2026-12-19, Antho : « fenêtres pas visibles ») : `.modal > .actions` est collée en bas de la fenêtre (`position: sticky`, fond opaque), sur ordinateur comme sur téléphone ; seul le contenu défile. Sur téléphone la rangée peut passer sur plusieurs lignes (`flex-wrap`) : jamais 3 boutons sur une ligne qui sort de l'écran. Les gros tableaux d'une fenêtre (devis à partager) se resserrent sur téléphone au lieu de déborder.
- **Audit des fenêtres et menus** : parcours Playwright (données fictives, config.js interceptée, ordinateur 1280 / tablette 900 / téléphone 390) qui ouvre chaque bouton et vérifie que la fenêtre, ses boutons et chaque panneau de menu (`.nsel-panel`, `.multiselect-panel`, `.ac-list`, `.dsel-panel`, cloche) restent dans l'écran et ne sont recouverts par rien. À refaire après toute nouvelle fenêtre ; ouvrir les plis (`details.fold`) avant, sinon les menus cachés donnent de faux défauts.

### Cloche des notifications (`Notif`, `js/ui-glass.js`)
- Chaque ligne a deux petites actions au survol (toujours visibles sur téléphone) : ☆ épingler en tête (groupe « Épinglées ») et × masquer ; pied du panneau : « Tout masquer » / « Réafficher les masquées ». Mémorisé sur l'appareil (`touffu_notifPinned`, `touffu_notifHidden`).
- Bouton rond dans la barre du haut ; pastille caramel = nombre d'éléments pas encore vus sur cet appareil (mémorisés dans `localStorage`, clé `touffu_notifSeen`).
- Contenu, dans cet ordre : **commandes du site** (paniers en attente qui portent `woo`, créés par l'import WooCommerce ; annulées sur le site signalées à part), **demandes d'étiquettes à faire** (admin) et **tâches** qui me sont confiées ou modifiées par quelqu'un d'autre (`Equipe.notifItems()`), **tâches d'agenda** à faire ou en retard (`Ag.alertes()`), **stock bas** (`Stock.lowCounts()` : même règle et même total que Stock → Stock faible, accessoires sur une ligne à part), **DLUO proches**, emballages, puis **À faire** (stocks à envoyer au site, articles vendus à traiter, achats à ranger) et **Rappels de lot** arrivés à échéance (`Notif._waiting()`, 2026-12-28).
- Une nouvelle commande du site fait sonner la cloche (petite oscillation, une fois). Clic sur une commande → Paniers, liste « en attente » (`#paniersAttente`).
- Pour ajouter un type de notification : une entrée de plus dans `Notif.items()`, avec une `key` qui change quand l'information change.
- Pied du panneau, à gauche : **« Recevoir sur cet appareil »** (icône téléphone ; devient « Alertes de cet appareil », icône cloche qui sonne en caramel, une fois activé) → ouvre `Push.form()` ; à droite « Tout masquer » / « Réafficher ».

### Notifications sur cet appareil (`Push`, `js/push.js`, `sw.js`, 2026-12-15)
- Modale standard : en-tête rond (icône cloche) + nom de l'appareil + pastille d'état (`badge ok` activées / `info` désactivées / `warn` pas disponible ici).
- Un type d'alerte = une ligne `.push-type` : case à cocher caramel, pastille ronde d'icône (`.push-ico`), titre + phrase d'explication ; bordure caramel quand la case est cochée. Cible ≥ 44 px.
- Si le navigateur ne peut pas (http://, fichier, iPhone non installé, mode local) : un seul encadré `.push-why` qui dit quoi faire, pas de bouton d'action.
- Liste « Appareils abonnés » (`.push-dev`) : icône téléphone / écran, libellé, « dernière alerte il y a … », corbeille pour retirer un autre appareil.
- Icône des notifications et de l'appli installée : `icons/`, **le logo Touffu** (les trois loups + « Touffu », trait beige sur dégradé bleu nuit, demandé par Antho le 2026-12-16 à la place du T). Source `icons/logo-touffu.png`, icônes refaites par `python outils/icones-app.py` ; le badge de la barre d'état Android = tête du loup du milieu seule, blanche. Après un changement d'icône, monter le `?v=` des icônes (sw.js, index.html, manifest) ; `manifest.webmanifest` (couleur de thème `#133340`).
- Pour ajouter un type d'alerte poussée : une entrée dans `Push.TYPES` (client) et `TYPES` de `supabase/functions/woo-commandes/notif.ts`.

### Équipe : pastilles, tâches, demandes d'étiquettes (`js/equipe.js`, `css/equipe.css`, 2026-12-09)
- **Pastille d'un membre** : `Team.dot(id, { size: 'sm' | 'lg' | 'xl' })`. Rond plein à la couleur choisie par le membre (`--pc`, une des 12 teintes de `U.CHART_COLORS` ou une couleur libre), initiale du prénom en blanc ; photo si le membre en a mis une ; `'*'` = toute l'équipe (icône groupe, contour caramel). À utiliser partout où il faut dire « qui » (auteur, destinataire), jamais un nom seul en couleur.
- **Puce de membre** `.team-chip` : pilule de verre avec pastille + prénom, contour caramel quand elle est choisie (`.on`) ou que c'est « moi » (`.me`). Sert aussi de sélecteur « Pour qui ? ».
- **To-do list** : trois colonnes (À faire / En cours / Terminé) en cartes ; une tâche = `.todo-card` (titre, « auteur › destinataire » en pastilles, produit/lot et date butoir en badges, « en retard » en rouge avec le mot). **Niveau d'urgence** (2026-12-28) : pastille-menu `.todo-prio` en tête des badges, à changer d'un toucher — Normal discret, Important ambre plein (drapeau), Urgent `--alerte` plein (gyrophare) : toujours le mot + l'icône, jamais la couleur seule. Tri « Par urgence » (défaut) / « Par date ». **Produits liés** : autant qu'on veut, une ligne `.td-prod` par produit (nom, lot, ×) au-dessus du champ de recherche qui se vide après chaque ajout et ne propose plus les produits déjà choisis ; 6 badges au plus sur la carte puis « + N autres ». Une colonne sur téléphone.
- **Demande d'étiquettes** : fenêtre à gros boutons (≥ 52 px) en trois étapes — recherche du produit, choix du lot (en stock ou achat pas encore rangé), quantités par conditionnement avec − / + ; bouton d'envoi caramel pleine largeur qui affiche le total.
- **Étiquettes, historique** (2027-01-01) : filtre « Historique » = demandes faites, date et heure de validation, pastille verte « Entré en stock » ou orange « Stock non mis à jour », bouton caramel « Ajouter au stock » (verre « Corriger le stock » si déjà entré). Règle d'Antho : la case d'entrée en stock n'est jamais cochée d'avance et rien ne modifie le stock sans un oui explicite.
- Couleurs, rayons et ombres viennent des variables de `css/glass.css` ; `css/equipe.css` ne contient que la mise en page de ces composants.

### Tableau de bord : bloc héros et commandes en ligne
- En haut : `.dash-top` = carte **héros** bleu nuit (`.card.hero` : chiffre d'affaires en grand, marge brute, bénéfice net, nombre de ventes, courbe mois par mois, période en pilule) + carte **Commandes en ligne** (`.woo-card`).
- La carte héros garde le même bleu nuit dans les deux thèmes : c'est le point d'ancrage visuel de l'appli.
- **Période du héros** (2026-12-16, Antho : « c'est quoi la différence entre cette année et 12 derniers mois ? ») : pilule `Ce mois · 3 mois · 6 mois · 12 mois · Cette année` + menu « Autre période… » à côté (années passées, depuis le début, dates au choix → deux champs date sous l'en-tête), caramel plein quand le choix vient du menu. Toujours une ligne `.hero-sub` sous le titre qui dit les dates exactes, la maille et la comparaison (« 3 derniers mois : 1 oct → 16 déc 2026 · semaine par semaine · comparé à les 3 mois précédents »). La courbe passe seule au jour (≤ 45 j), à la semaine (≤ 120 j), au mois ou à l'année (`Stats.dashPeriod`). Sur téléphone : pilule en grille 3 + 2, menu pleine largeur.
- **Profil équipe** (2026-12-10) : pas de héros ni de chiffres d'affaires / valeurs / marges (ni floutés : absents). À la place, carte **Raccourcis** (`.team-home`, `css/equipe.css`) : tuiles en verre `.team-go` (icône caramel, titre + sous-titre, badge du nombre en attente) vers Stock, Inventaire, Tâches, Réception, Emplacements. Les tuiles Produits, Alertes stock et Dates critiques restent visibles en clair.

### Commandes du site : panier à composer, produit à associer, questionnaire (`js/woo-commandes.js`, 2026-12-09)
- **Bandeau de composition** (`.card.woo-compose`) : en tête de Paniers pendant qu'on compose le panier d'une commande du site ; pastille d'icône ronde (`.woo-ico`), titre + client, actions à droite (`.woo-compose-act`, pleine largeur sur téléphone), bordure gauche caramel.
- **Réponses du questionnaire** (`.woo-qcm`) : encart en creux (`--well`), libellés gris / réponses en texte courant sur deux colonnes (une seule sur téléphone).
- **Badge d'action** : un statut qui s'ouvre au clic est un `button.badge.woo-link` (bordure pointillée, petit soulèvement au survol), pas un bouton à côté du badge.
- **Cadeau sur le ticket en cours** (Ventes, 2026-12-21) : même `button.badge.woo-link` sous le champ prix (`.tk-gift`) : « Cadeau » en `info`, « Offert » en `ok` une fois actif, valeur d'origine barrée sous le total.
- **Petite liste de réglages dans un volet** (`.woo-pf-row`) : dans un `details.fold` de la carte Configuration (pas dans Synchro : un réglage vit sur la page qui s'en sert, Antho 2026-12-09) ; une ligne = champs alignés en grille + corbeille, bouton « Ajouter » en dessous.
- **Liste de choix dans une fenêtre** (`.wl-row`) : rangées en verre de 44 px minimum, nom à gauche, SKU / stock à droite (empilés sur téléphone).

### Inventaire en plusieurs fois (`js/inventaire.js`, `css/inventaire.css`, 2026-12-10)
- **Page à part** (2026-12-20) : onglet **« Inventaire »** (icône `clipboard-check`) dans la barre du haut, juste après Stock, route `#/inventaire` (l'équipe ne le voyait pas dans Stock). Le bouton « Inventaire » de Stock reste un raccourci.
- **3 listes** (2026-12-20) dans la barre collée, boutons pilule `.inv-tab` en 3 colonnes (caramel plein = choisie, compteur en pastille) : **À compter** · **Comptés, à valider** · **Validés** (dans cette tournée). Une ligne touchée reste à sa place, puis 2,5 s après la dernière saisie (et quand plus aucun champ n'a le curseur) elle glisse et s'efface (`.is-leaving`) vers sa liste : « À compter » ne montre que ce qui reste. Liste vide + lignes en attente : message « Il ne reste qu'à valider » avec le bouton Valider.
- **Barre collée qui s'efface** (2026-12-20) : elle glisse vers le haut quand on descend (après 260 px) et revient dès qu'on remonte un peu (classe `body.inv-bar-hide`) ; jamais cachée pendant la saisie.
- **Filtre Format** (2026-12-20) : puces « Tous · Sachets · Vrac et pièces » (variante `gram` = sachet, le reste = vrac), affichées seulement si le stock a les deux. Le format choisi sur l'emplacement (Paramètres → Emplacements, menu « Format : auto · Sachets · Vrac et pièces » à côté de Colonne / Boîte) passe avant celui de la variante.
- **Bouton « = »** (2026-12-20) : allumé vert plein (`.inv-same.on`) quand la quantité juste est choisie ; un 2e toucher l'annule. Il ne déplace plus le curseur ni la page (la ligne suivante remontait sous le doigt). `touch-action: manipulation` sur les lignes : pas de délai ni de zoom au double toucher.
- En-tête standard + sélecteur `.seg` **Box / Stock événement** à droite. Sous le titre, **barre collée** (`.card.inv-bar`, juste sous la barre du haut : `--inv-top` calculé au rendu) : retour, **barre de progression** de la tournée (vert `--ok`), « Valider (n) » caramel, « Envoyer au site (n) » en verre.
- Filtres en **puces pilule** `.inv-chip` avec compteur `compté/total` (contour vert quand tout est compté, caramel plein quand choisie) : Emplacement (stock événement), Viande, puis la case « lots à 0 » (la case « reste à compter » est remplacée par les 3 listes, 2026-12-20).
- Une carte par groupe (viande ou emplacement), un produit = un titre, **une ligne par lot** `.inv-row` : variante + lot/DLUO + état (« à compter » orange, « compté le … » vert, « compté, à valider ») | **stock de l'appli** en gros | bouton **« = »** (quantité juste, contour vert) | **champ compté** 48 px (52 px sur téléphone) avec l'écart en pastille. Sur téléphone : le nom sur toute la largeur, puis Appli · = · compté sur une ligne.
- Clavier : Entrée = ligne suivante (champ vide + Entrée = quantité juste), Maj+Entrée = précédente ; pavé numérique sur téléphone (`inputmode="numeric"`, `decimal` pour le vrac).
- **Téléphone** (2026-12-10) : Appli 58 px · « = » 58 px · champ compté sur tout le reste, 56 px de haut, chiffres en 1,6 rem. Texte d'intro masqué, puces de filtre sur une ligne qui défile. Pendant la saisie, la barre collée remplace « Retour au stock » par **« Suivant ↓ »** (le pavé numérique n'a pas de touche Entrée).

### Mouvements de stock (`js/mouvements.js`, `css/mouvements.css`, 2026-12-21)
- Onglet **« Mouvements »** de Stock (`#/stock/mouvements`, icône `clock`) ; le bouton `clock` d'un produit ouvre l'historique de ce seul produit. Caché au profil visite (noms de clients).
- Filtres : mêmes champs que Stock (recherche, viande, variantes) + catégorie, période en `.seg`, **origine en puces `.inv-chip`** avec compteur (une ligne qui défile sur téléphone).
- Une ligne `.mv-row` = un lot qui a bougé : pastille d'icône de l'origine | produit, raison, heure · qui · lot | quantités en pilules `.mv-q` (« Box −3 → 17 », vert = entrée, rouge = sortie). Lignes groupées par jour.
- **Vendu mais pas déduit** : pilule `.mv-q.miss` à contour orange, avec le mot (« 2 non déduits », « 1 à déduire »), jamais la couleur seule.

### Stock sur téléphone : variante repliée (`js/stock.js` `variantRow`, `css/style.css` ≤ 700 px, 2026-12-10)
- Une variante = une ligne courte : ▸ + **nom** (toucher le nom ouvre ses **lots**) + résumé `total · gén · évén` + petite pilule **« Infos ▾ »** (`.vc-det`).
- SKU, stocks, minimums, prix d'achat / de vente, nombre de lots et actions de la variante sont **repliés par défaut** et n'apparaissent qu'avec « Infos » (classe `v-det-open`) ; le choix est mémorisé par variante. Ordinateur : tableau inchangé.
- Arrondis (2026-12-10) : ligne de variante et carte de lot en `--radius-sm`, encart des lots en `--radius` sur `--glass-soft` (un seul cadre, pas de cadre en double), aucun trait sous les cases.

### Artisanat : couleurs de sangle, recette de famille, quincaillerie (`js/accessoires.js`, `css/artisanat.css`, 2026-12-10)
- **Couleur de sangle par segment** (2026-12-12, remplace le sélecteur « 1 · 2 · 3 · 4 couleurs ») : la fiche et la recette ne fixent aucune couleur ; dans « Modifier », l'encadré en creux `.acc-colors-box` (`--well`) le rappelle et porte seulement la case « Pièce multicolore » (`.acc-bic`, filtres Bicolor). Dans « Fabriquer », l'encadré « 🎨 Couleur de chaque segment » liste les segments par section (`.acc-fab-grp`), chacun dans une pastille `.acc-fab-part` (`--glass-soft`) avec son nom, sa longueur et un menu `select.acc-csel` des sangles de sa largeur (nom de la couleur + stock : le texte porte l'information). Un menu « Même couleur partout… » par section. Dessous, la sangle à couper par couleur (`.acc-fab-cut`, choix du rouleau) et le coût de la sangle aux couleurs choisies (`.acc-fab-cost`, `.sensitive`). Téléphone : menus pleine largeur sous le nom.
- **Recette de famille** (laisses, longes, poignées ; pas les colliers, qui gardent leur formule par taille) : ligne `.acc-recipe` « 🧬 Recette de la famille » sous le coefficient commun (résumé : segments + X (= L − écart) · minutes · pièces). Boutons du produit : « 🧬 Recette » (fenêtre de la recette, champ « Écart fixe L − X ») et « Modifier la famille » ; bouton d'une fiche : « Modifier cette longueur » (L, nom, SKU, prix ; recette affichée verrouillée avec « Recette propre à cette longueur »). Sur une fiche qui suit la recette, X s'affiche calculé (« = L − 37,5 cm »), la sangle de la nomenclature n'est plus saisissable.
- **Longueur à recette propre** : badge `.badge.warn` « 🧬 recette propre » sur la ligne (et « 🧬 propre (n) » sur le produit), encadré `.acc-own` à bord `--warn` qui dit la différence + bouton caramel « Suivre la recette de la famille ». Rien n'est bloqué. (Remplace l'ancienne alerte « X semble anormal ».)
- **Quincaillerie de la famille** : dans « Modifier la famille », une rangée `.acc-hw-row` par pièce (menu pièce · quantité · corbeille), bouton « ＋ Ajouter une pièce » dessous.

### Promotions : carte de promo, puces de catégories, aperçu des prix (`js/promos.js`, `css/promos.css`, 2026-12-15)
- **Carte de promo** (`.promo-card`) : pastille de remise caramel à gauche (`.promo-pct`, « −20 % », grise quand la promo est finie ou annulée), nom + badge d'état (En cours = ok, Programmée = warn, Terminée / Annulée = info), dates, catégories, bilan avec pastille `.delta`, actions empilées à droite (en ligne sur téléphone).
- **Puces de catégories** (`.promo-chip`) : pilule de verre, pleine `--solid` quand elle est choisie ; regroupées dans des `details.promo-group` repliables (un groupe par catégorie mère du site).
- **Aperçu des prix** : tableau `keep-table` (reste un tableau sur téléphone), produit en ligne de tête, variantes indentées, prix normal barré + prix promo dans un champ modifiable (`.promo-price`, bord caramel `.own` quand il est tapé à la main). Barre d'enregistrement collante en bas (`.promo-save`, verre `--glass-strong`).

- **Lancer une promo** (2026-12-28) : trois cartes-boutons `.promo-way` (icône caramel, titre, une phrase) pour les trois entrées : par type de viande, un produit entier, un lot à date courte. Préférer ce choix nommé à un bouton « Nouvelle promo » qui cache ce qu'on peut faire.

### Anti-gaspi : vendre quelques sachets d'un lot (`js/gaspi.js`, `css/promos.css`, 2026-12-28)
- **Carte anti-gaspi** : même `.promo-card` que les promos, posée dans une section (`.gs-list`, verre `--glass-soft` sans ombre), avec une barre de vente `.gs-bar` (`--ok` sur `--well`) et le texte « 2 à vendre sur 3 » : la barre ne porte jamais seule l'information.
- **Lots à date courte** : lignes `.gs-row` (produit, lot, DLUO, sachets libres, badge d'échéance, bouton « Promo »). Recherche et type de viande au-dessus (`.gs-filters`). Le même bouton est dans Stock → Péremptions.
- **Fenêtre d'un lot** : sélecteur `U.seg` « Anti-gaspi (ce lot) / Cette variante / Tout le produit », remise et prix liés, résumé en direct `.gs-sum` (total, coût de revient). Un avertissement utile à la décision (autres lots touchés, sous le coût) reste **visible dans le résumé**, jamais replié dans le « i ».

### SKU introuvables sur le site (`js/woo.js`, `js/woo-commandes.js`, 2026-12-16)
- **Encadré d'alerte** `.wooNf-alert` sous « Dernier envoi » (Synchro → Site) : verre `--glass-soft`, bord `--warn`, icône triangle + nombre de SKU, une phrase d'explication, bouton caramel « Voir et corriger » à droite (pleine largeur sur téléphone). Bord neutre et coche verte quand tous sont exclus.
- **Fenêtre « SKU introuvables »** : puces récapitulatives par raison (`.wooNf-sum`, badges warn / info / bad), puis une fiche par SKU (`.wooNf-row`, 3 colonnes : produit + SKU · badge de raison + explication · actions ; empilées sur téléphone). Actions en `btn-ghost btn-sm` : Ouvrir la fiche / le produit (WooCommerce), Créer la fiche, copier le SKU (icône seule), Dans l'appli, Ne plus envoyer. Un SKU exclu reste listé, grisé.

### Sources de revenus (`Stats._sourceHTML`, Statistiques → Revenus & dépenses, 2026-12-20)
- Antho : « voir x % des événements, x % du direct, x % du site » pour savoir de combien il dépend des événements. Carte placée **juste sous les KPI** : anneau du CA (`U.donutCenter`) + une tuile `.src-tile` par source (Événements `tent`, Vente directe `store`, Site internet `globe`) : pastille d'icône à la couleur de la source (`--sc`, `U.CHART_COLORS` 0 / 2 / 1, mêmes teintes dans l'anneau et les barres), **% en grand**, barre de part, CA · nombre de ventes · panier moyen, pastille `.delta` en **points** vs la période d'avant. Pas de badge « à développer » sur la source la plus faible (Antho 2026-12-20 : le % le dit déjà). Période par défaut de la page : cette année.
- Dessous : encart conseil `.src-advice` (`--well`, icône ampoule) avec la phrase de dépendance aux événements, puis la **part de chaque source mois par mois** en barres empilées à 100 %.
- Carte « D'où viennent les clients du site » (2026-12-20, juste sous la précédente, admin) : mêmes briques `.src-*` ; tuiles en `.orig-tiles` (grille auto, une tuile par canal présent : Réseaux sociaux `users`, Moteurs de recherche `search`, Accès direct `compass`, Autres sites `globe`, E-mail `mail`, Publicité `target`, Saisie à la main `pencil`, Inconnue `circle-question-mark` en `--gris`). Anneau en **nombre de commandes**, puis barres horizontales « source par source » (couleur du canal) et barres empilées par mois (en commandes, pas à 100 %). Bouton `btn-ghost btn-sm` « Actualiser » à droite du titre.
- Nature d'une vente = `Ventes._saleKind` ; un ticket SumUp importé dont les lignes ne sont que « commande … » compte en vente directe (`Ventes._isOrderTicket`).

### Messages éphémères (`#toast`)
- Pilule en verre en bas de l'écran, icône d'état à gauche, disparition automatique.

---

## 8. Accessibilité et mobile

- Contraste AA minimum (4.5:1 pour le texte, 3:1 pour les grands chiffres et les icônes).
- Cibles tactiles d'au moins 44×44px (48px en Caisse).
- Focus clavier toujours visible (anneau caramel).
- Ne jamais transmettre une information **uniquement** par la couleur : ajouter une icône, une flèche ou un mot (« en retard », « rupture »).
- Tester chaque page à 360–390 px de large (téléphone) et 1440 px (ordinateur).

### Règles téléphone communes (`css/glass.css`, bloc « TÉLÉPHONE : CONFORT TACTILE », ≤ 860 px)
- **Toucher à côté** (2026-12-10, écrans tactiles seulement, `js/utils.js`) : quitte le champ en cours de saisie (le clavier se ferme) et referme les listes déroulantes. Jamais les fenêtres (modales). Sur ordinateur, un clic à côté ne quitte rien de plus que d'habitude. Une liste de choix se referme dès qu'on a choisi.
Elles s'appliquent à toutes les pages ; une nouvelle page n'a rien à ajouter, mais ne doit pas les contredire :
- **Champs en 16 px minimum** (`input`, `select`, `textarea`) : en dessous, l'iPhone zoome sur le champ touché et la page reste agrandie, ce qui obligeait à glisser de côté. Ne jamais redescendre une taille de champ sous 16 px sur téléphone.
- Boutons d'au moins 40 px de haut, sélecteurs `.seg` 42 px, cases à cocher 22 px, options de menus 42 px.
- Sélecteur d'onglets d'une page (`.tabs-seg .seg.full`, ex. Stock) : grille de 2 colonnes, rien ne défile de côté.
- **Fenêtres (`U.modal`) en feuille plein écran qui monte du bas** ; la rangée « Fermer / Valider » reste collée en bas, sous le pouce, boutons de 48 px.
- Fiches de lot (Stock) : stock général et événement côte à côte, puis deux grands boutons « → Événement » / « ← Général » pour les transferts.
- Bouton flottant : seulement « remonter », en bas à droite.
- Aucun défilement horizontal de la page : seul un tableau de plus de 12 colonnes (`table.stk-wide`, ex. chiffre d'affaires par mois) défile dans sa carte, 1re colonne figée. Les autres tableaux deviennent des fiches empilées (`table.stk`, automatique : bloc « Tableaux sur téléphone » de `js/utils.js`).
- **Ordinateur et tablette aussi (2026-12-12, Antho : « ça m'oblige à scroller de gauche à droite »)** : aucun tableau ne défile de côté dans sa carte. Le même bloc de `js/utils.js` mesure chaque tableau : s'il déborde, classe `fit1` (marges et texte resserrés, titres sur 2 lignes, champs plus étroits) ; s'il déborde encore, `fit2` (fiches empilées en grille, comme sur téléphone). Recalculé au redimensionnement et à l'ouverture d'un pli. Rien à ajouter pour une nouvelle page : mettre le tableau dans `.table-wrap` avec une ligne de titres `<thead>`. **S'adapter par étapes (2026-12-15, Antho : « que ça s'adapte à la largeur de l'écran »)** : avant les fiches, les colonnes secondaires se retirent. Marquer leur `<th>` avec `data-p="3"` (retirée en premier) ou `data-p="2"` (ensuite) ; l'info doit rester accessible ailleurs (« Modifier », détail). Les fiches `fit2` ne viennent qu'en dernier recours. Un tableau imbriqué (ex. lots dans le Stock) se resserre dans sa propre place, sans élargir celui qui le contient.
- **Historique des ventes** (`table.sales-hist`, 2026-12-12) : « Origine » est fondue dans « Canal » (badge seulement pour un import) ; ≤ 1240 px les boutons « Modifier » passent en crayon seul ; ≤ 1020 px « Paiement » et « Art. » se retirent (visibles en dépliant) ; ≤ 860 px une fiche par vente : date + canal + total, client, produits, puis Modifier / Annuler / Supprimer. Les articles d'une vente dépliée passent en mini-fiches. Ne jamais remettre de colonne à largeur fixe qui ferait dépasser la ligne.

---

## 9. À faire pour chaque nouvelle page (ou page modifiée)

Checklist à cocher avant de considérer le travail terminé :

- [ ] J'ai relu ce `DESIGN.md`.
- [ ] La page utilise la barre de navigation du haut existante ; pas de nouveau menu latéral.
- [ ] En-tête standard : titre (Quicksand 700) + sous-titre + actions à droite.
- [ ] Sous-navigation éventuelle avec `.seg` (pilule), pas d'onglets soulignés.
- [ ] Tout le contenu est dans des cartes (`.card` / `.kpi`) avec les surfaces en verre et les arrondis du §4.
- [ ] Aucune couleur, police, rayon ou ombre en dur : uniquement les variables CSS ; aucune nouvelle police.
- [ ] Icônes Lucide via `U.icon()`, pas de nouvel emoji.
- [ ] Chiffres en `.num` (tabular-nums), montants alignés à droite.
- [ ] Graphiques : réglages communs, animation d'apparition, anneau plutôt que camembert, palette `U.CHART_COLORS`.
- [ ] Animations conformes au §6 et désactivées avec `prefers-reduced-motion`.
- [ ] Vérifiée en thème **sombre** (par défaut) **et** clair.
- [ ] Vérifiée sur téléphone (360–390 px) et ordinateur ; cibles tactiles ≥ 44px ; aucun défilement horizontal de la page ; champs en 16 px sur téléphone (§8).
- [ ] Mode visite : les données sensibles sont bien masquées (`.sensitive`).
- [ ] Aucune ressource chargée depuis Internet (polices, scripts, images) : tout reste dans le dépôt.
- [ ] Si un nouveau composant a été créé, il est ajouté au §7 de ce fichier.
- [ ] Chaque menu déroulant ouvert passe devant le bloc suivant (§7, règle « menu ouvert ») et n'est coupé par aucun bloc.
- [ ] `node tests/run.js` passe toujours.

---

## 10. Dette design connue (à résorber au fil de l'eau)

- Réglé le 2026-12-09 par `css/glass.css` : Agenda / Caisse / Calculette (police, boutons soulignés, cases du calendrier), cartes KPI à barre gauche (remplacées par une pastille d'état), graphiques (réglages communs `Fx.chartDefaults`).
- Restent des **bordures gauches de couleur écrites en dur** dans le HTML de certaines cartes (`style="border-left:4px solid …"`, une vingtaine dans `js/`) : à remplacer par une classe d'état quand on touche ces pages.
- Restent des emojis dans des titres de cartes : ils sont convertis en icônes Lucide par `EMOJI_ICON`, mais le nouveau code doit utiliser `U.icon()`.
- Nombreuses retouches empilées en fin de `css/style.css` (correctifs datés) : à regrouper par composant lors de la passe design.

---

*Ce brief évolue : quand Antho valide un choix (typographie définitive, maquette retenue…), on met à jour ce fichier dans la même modification que le code.*

## Impression (feuilles papier)

Les feuilles imprimées (Stock → Péremptions, Faible stock) ont leur propre style `@media print` (`body.print-light`, voir `css/style.css`) : fond blanc, texte noir, titre + date en tête (`.print-head`), tableau à bordures avec en-tête grisé, statuts en couleur (rouge / orange / jaune / vert). Navigation, filtres et boutons sont masqués (`.no-print`). Ne jamais imprimer le rendu écran tel quel.
