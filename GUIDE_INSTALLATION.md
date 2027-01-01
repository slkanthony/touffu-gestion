# Touffu Gestion — Stock & Prix

Application unifiée pour Touffu Shop : **tarification** (mastication + accessoires), **gestion de stock** (deux emplacements, lots, DLUO), **ventes marché**, **achats fournisseurs**, **revente pro** et **synthèses**. Tout en HTML/CSS/JS, aux couleurs de la marque.

---

## 1. Démarrer tout de suite (mode local, sans rien installer)

1. Dézippe le dossier.
2. Ouvre `index.html` dans ton navigateur (double-clic).
3. C'est prêt. Les données sont enregistrées **dans ce navigateur** (aucun compte requis).
4. Va dans **Paramètres → Import** et dépose n'importe quel fichier de données, puis clique **Importer le fichier (détection automatique)**. L'app reconnaît toute seule le format :
   - ton ancien **calculateur de prix** (`Prix_final.json`) → produits, sachets, coefficients ;
   - ton ancienne **appli de stock**, quelle que soit sa version (récente avec variantes/lots, ou plus ancienne à plat) → produits, lots, DLUO, quantités général/événement, SKU et prix de vente ;
   - une **sauvegarde** de cette application → restauration complète.

> Les imports sont complémentaires : le calculateur apporte tes coûts d'achat et coefficients, le stock apporte tes quantités réelles et tes SKU. Un produit du stock peut ensuite être **lié** à un produit du calculateur (Stock → Modifier → « Lier au catalogue ») pour récupérer coût de revient et marges — pas obligatoire pour démarrer. Importe **une seule fois** chaque fichier (une sécurité te prévient en cas de risque de doublon).

> En mode local, les données restent sur **cet appareil / ce navigateur**. Pour retrouver les mêmes données sur ton téléphone, ta tablette et ton PC en même temps, passe au mode nuage ci-dessous.

---

## 2. Mode nuage (synchro PC + téléphone + tablette) — recommandé pour les marchés

Gratuit avec Supabase (offre gratuite très largement suffisante ici — on ne stocke que du texte, **pas de photos**).

**Étape 1 — Créer le projet**
- Va sur https://supabase.com → *Start your project* → crée un compte → *New project*.
- Note le mot de passe de la base (tu peux le ranger de côté, on n'en a pas besoin dans l'app).

**Étape 2 — Créer les tables**
- Menu de gauche → **SQL Editor** → *New query*.
- Copie tout le contenu de `supabase_schema.sql`, colle-le, clique **Run**.

**Étape 3 — Récupérer tes clés**
- Menu → **Project Settings** (roue crantée) → **API**.
- Copie **Project URL** et la clé **anon public**.

**Étape 4 — Créer ton identifiant**
- Menu → **Authentication** → **Users** → *Add user* → *Create new user*.
- Mets ton email + un mot de passe. (Désactive la confirmation email dans Authentication → Providers → Email si besoin, pour te connecter tout de suite.)

**Étape 5 — Brancher l'application**
- Ouvre le fichier `js/config.js` avec un éditeur de texte.
- Colle tes deux valeurs entre les guillemets :

```js
window.TOUFFU_CONFIG = {
  SUPABASE_URL: "https://tonprojet.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGci...ta_cle_anon..."
};
```

- Enregistre, rouvre `index.html` : un écran de connexion apparaît. Connecte-toi avec l'identifiant de l'étape 4.

À partir de là, tous tes appareils qui ouvrent l'app avec le même `config.js` et le même identifiant partagent **les mêmes données en temps réel**.

---

## 3. Mettre l'app en ligne (pour l'ouvrir depuis n'importe où)

Le plus simple : **Netlify**.
1. Va sur https://app.netlify.com → *Add new site* → *Deploy manually*.
2. Glisse le dossier entier `touffu-gestion` dans la zone de dépôt.
3. Tu obtiens une adresse `https://ton-nom.netlify.app` à ouvrir sur mobile/tablette.

> Pense à ajouter cette page à l'écran d'accueil de ton téléphone (menu du navigateur → « Ajouter à l'écran d'accueil ») : elle s'ouvre alors comme une vraie application.

---

## 4. Comment l'app est organisée

- **Tableau de bord** — valeur du stock, alertes DLUO, stock bas, CA et frais CB sur 30 jours.
- **Ventes marché** — grille tactile → panier → **CB (SumUp)** ou **Espèces**. Le stock **événement** (ou général) se décrémente, en sortant d'abord les lots à la DLUO la plus proche. Chaque vente est annulable.
- **Cadeau** — dans le ticket en cours, le bouton **Cadeau** sous le prix d'une ligne offre le produit : prix à 0 €, stock déduit, coût de revient compté dans la marge. Re-cliquer remet le prix.
- **Stock** — Mastication (vrac → conditionnements, lots, DLUO, transferts général ⇄ événement, **conditionnement**) et Consommables (cartons, encre, étiquettes…).
- **Achats** — commandes fournisseurs : une saisie alimente le **coût de revient réel** (frais de port répartis), l'**historique de prix** et l'entrée en stock via *Réceptionner*. Bouton *Recommander* pour dupliquer une commande.
- **Prix mastication** — ton calculateur : variantes (poids / lots / tailles), coefficient, marge et **profit net**.
- **Accessoires** — matières (rouleaux de sangle au mètre, bouclerie à la pièce), fiches de fabrication (nomenclature + **temps de main d'œuvre**), coût de revient, **Fabriquer** (déduit les matières, ajoute au stock).
- **Revente pro (B2B)** — remise professionnelle en %, avec option **retrait de TVA** (affichage HT), marge pro affichée et **export CSV** du tarif.
- **Site (WooCommerce)** — relie l'app à ton site par le **SKU** et exporte un CSV prix + stock (voir section 7).
- **Synthèses** — par type de viande, par catégorie d'accessoire, et CA par mois avec frais CB déduits.
- **Paramètres** — TVA, cotisations, commission CB, main d'œuvre ; fournisseurs / viandes / catégories / sachets ; import/export ; **instantanés restaurables** et **journal des mouvements** (avec annulation).

---

## 5. Points importants sur tes réglages

- **TVA anticipée** : tant que la case *« Je suis assujetti à la TVA »* (Paramètres) est **décochée**, la TVA incluse dans tes prix est comptée comme **bénéfice**. Le jour de l'assujettissement, coche-la : **tes prix TTC ne changent pas**, mais la TVA cesse d'être comptée dans ton profit.
- **Commission CB** : déduite uniquement sur les ventes réellement encaissées en **CB**, dans les synthèses (taux réglable, 1,75 % par défaut).
- **Sauvegardes** : un **instantané** est pris automatiquement chaque jour ; tu peux revenir à l'état d'un jour précédent (Paramètres → Instantanés). Pense aussi à *Exporter la sauvegarde* de temps en temps.

---

## 7. Lien avec ton site WooCommerce

Le **SKU** (référence unique d'un produit sur ton site) est la clé commune entre l'app et WooCommerce. L'app calcule le **prix de vente** et suit le **stock** ; tu les envoies vers le site. Ton **coût d'achat et tes marges restent dans l'app** — WooCommerce n'en a pas besoin.

**Étape 1 — Renseigner les SKU**
- Sur ton site, chaque produit (et chaque variation : taille, poids…) a un SKU visible dans Produits → modifier → onglet Inventaire, ou colonne UGS/SKU.
- Dans l'app, reporte le même SKU : *Prix mastication → Modifier → colonne SKU* de chaque variante, et *Accessoires → Modifier → champ SKU*.
- L'onglet **Site (Woo)** liste les produits encore **sans SKU** : complète-les jusqu'à ce que la liste soit vide.

**Étape 2 — Exporter**
- Onglet **Site (Woo)** → choisis le stock à envoyer (général seul, ou général + événement) et ce que tu envoies (prix, stock).
- Clique **Exporter le CSV pour WooCommerce**.

**Étape 3 — Importer sur le site**
- WooCommerce → **Produits → Importer** → choisis le fichier CSV.
- Coche impérativement **« Mettre à jour les produits existants »** (sinon des doublons sont créés).
- Vérifie l'écran de correspondance des colonnes (SKU, Regular price, Stock), puis lance l'import. WooCommerce retrouve chaque produit par son SKU et ne modifie que les colonnes envoyées.

> Fais un premier essai sur 2-3 produits avant de tout envoyer. Garde à l'esprit : ici l'app est la **source** des prix et du stock qu'elle envoie vers le site. Pour les **ventes en ligne** (qui décrémentent le stock côté site), tu ajustes pour l'instant dans l'app, ou tu attends la synchro automatique ci-dessous.

**Commandes du site → « Paniers en attente » (automatique, 2026-12-09)**
Chaque commande payée sur le site arrive toute seule dans **Paniers → Paniers en attente** : client (fiche créée ou complétée : adresse, téléphone, email), articles retrouvés par **SKU**, frais de port, code promo. Tu vérifies, puis **🛒 Envoyer en vente** comme d'habitude (le port de la commande est repris tel quel). Une commande annulée ou remboursée sur le site marque son panier « annulée ». Un article dont le SKU n'est pas connu de l'appli est signalé dans la note du panier.

Le site ne parle pas directement à l'appli (les clés du site seraient visibles dans le navigateur) : il prévient un petit relais dans ton projet Supabase, l'Edge Function `woo-commandes`. À faire **une seule fois** :

1. **Table** — Supabase → SQL Editor → colle le contenu de `supabase_woo_commandes_2026-12-09.sql` → **Run**.
2. **Edge Function** — Supabase → Edge Functions → *Deploy a new function* → *Via Editor* → nom **`woo-commandes`** → colle le contenu de `supabase/functions/woo-commandes/index.ts` → *Deploy*. Puis dans les réglages de la fonction, **désactive « Verify JWT »** (WooCommerce n'a pas de compte Supabase : c'est la signature du webhook qui protège la fonction).
3. **Secrets** — Supabase → Edge Functions → *Secrets* :
   - `WOO_WEBHOOK_SECRET` : une longue phrase secrète de ton choix (la même qu'à l'étape 4) ;
   - pour « Rattraper » et l'**envoi du stock** : `WOO_URL` = `https://touffu-shop.com`, `WOO_CK` et `WOO_CS` = clé client et secret d'une clé **en lecture/écriture** (WooCommerce → Réglages → Avancé → API REST → Ajouter une clé → Droits : *Lecture/Écriture*).
4. **Webhooks** — WooCommerce → Réglages → Avancé → Webhooks → *Ajouter un webhook*, deux fois :
   - Nom `Touffu Gestion — commande créée`, État *Actif*, Sujet **Commande créée** ;
   - Nom `Touffu Gestion — commande mise à jour`, État *Actif*, Sujet **Commande mise à jour** ;
   - pour les deux : URL de livraison `https://<ton-projet>.supabase.co/functions/v1/woo-commandes`, Secret = `WOO_WEBHOOK_SECRET`, Version de l'API *WP REST API Integration v3*.
5. **Vérifier** — passe une commande test : elle apparaît dans Paniers → Commandes du site en quelques secondes. Onglet **Synchro** → encart « Commandes du site » : état de la liaison, **Vérifier maintenant**, **Rattraper les 30 derniers jours** (au cas où une notification se serait perdue : WooCommerce désactive un webhook après 5 échecs d'affilée).

Seul le compte **administrateur** importe les commandes (l'équipe et le compte visite ne voient pas ces données clients). Rien n'est déduit du stock avant ton « Envoyer en vente ».

**Paniers personnalisés vendus sur le site, produits sans SKU, questionnaire (2026-12-09)**
- **Paniers personnalisés** : Paniers → Configuration → volet dépliant **« Paniers personnalisés site internet »** → *Ajouter un panier* : nom et montant (vide = prix payé). Le **SKU** se crée tout seul depuis le nom (« Panier M » → `PANIER-M`, suffixe -2 s'il est déjà pris) : reporte-le sur le produit WooCommerce, ou remplace-le par celui du site (vider le champ revient au SKU automatique). Une commande qui en contient un affiche **🧺 Composer le panier** : le générateur s'ouvre en « Commande site » avec ce budget et la fiche du client. **Valider pour la commande** ajoute le panier aux articles de la commande (prix ramenés au prorata pour totaliser exactement le prix payé) ; « Envoyer en vente » sort ensuite tout du stock. Tant qu'un panier n'est pas composé, l'envoi en vente le demande d'abord.
- **Préparer une commande** : la fiche de la commande (et le ticket après *Envoyer en vente*) range les produits **par type de viande** (bandeau Boeuf, Poisson, Poulet…), pour vider un bac en une seule fois. La viande est celle de la fiche du produit dans le stock.
- **Produit sans SKU / SKU inconnu** : dans le **Détail** de la commande, clique sur le badge « sans SKU · Associer » (ou sur le nom du produit) et choisis l'article du stock (recherche par nom ou SKU). L'association est retenue (par SKU du site et par nom) : les prochaines commandes sont rangées toutes seules. Liste et suppression : Paniers → Commandes du site → lien *Produits associés au stock*.
- **Réponses du questionnaire** (allergies, préférences… champs personnalisés de la commande et options des articles) : affichées dans le Détail et en tête du générateur pendant la composition. Elles demandent la **version du 2026-12-09 de l'Edge Function** : Supabase → Edge Functions → `woo-commandes` → *Code* → colle le contenu à jour de `supabase/functions/woo-commandes/index.ts` → *Deploy* (« Verify JWT » reste désactivé). Les commandes déjà reçues récupèrent leurs réponses après un **Rattraper les 30 derniers jours**.

**Stock de l'appli → site, sans fichier (2026-12-09)**
Avec la clé *Lecture/Écriture* de l'étape 3, l'appli envoie le **stock** au site par la même Edge Function : le site retrouve chaque produit ou variation par son **SKU** et active sa gestion de stock.
- **Après chaque vente directe ou retour d'événement**, l'appli demande « 🌐 Déduire aussi sur le site ? » avec le nouveau stock de chaque produit (choix d'Antho). Réglable dans **Paramètres → Site internet → « Stock de l'appli → site »** : *Me demander* (par défaut), *Envoyer tout seul*, *Ne rien envoyer*. « Pas maintenant » laisse les produits dans la liste « à mettre à jour ». Les ventes en ligne n'envoient rien : le site a déjà retiré son stock.
- **Tout autre changement de stock (2026-12-28)** : lot ajouté, corrigé ou supprimé, vrac conditionné, achat à la pièce rangé, vente annulée ou modifiée, accessoire fabriqué… Le produit rejoint la même liste, sans fenêtre à chaque fois : la **cloche** affiche « N stocks à envoyer au site », et un clic montre la liste avant l'envoi. En mode *Envoyer tout seul*, ça part sans rien demander.
- **À la main** : bouton **🌐 Envoyer le stock au site** (la sélection, sinon toute la catégorie affichée) et **🌐 Envoyer au site** dans le bandeau « produits à mettre à jour ».
- Le stock envoyé = général + événement, **moins les articles des commandes du site pas encore validées** (le site les a déjà retirés : on ne les lui rend pas). Les produits **exclus du site (🚫)** ne partent jamais. Un SKU introuvable sur le site est signalé et reste dans la liste.
- Les **prix** ne passent pas par là : ils restent dans l'export CSV, pour que tu les vérifies avant import.
- **Tout renvoyer d'un coup (2026-12-16)** : Synchro → Site → **« Forcer la mise à jour du stock »** envoie le stock de l'appli pour *tous* les produits et variantes qui ont un SKU, comme un export CSV suivi d'un import sur WooCommerce. À faire après un événement ou un inventaire. Stock compté : box + événement, moins les commandes du site pas encore validées ; produits exclus du site ignorés ; prix jamais touchés. Un produit du site sans SKU dans l'appli garde son stock.

### Suivi Boxtal des commandes du site (2026-12-22)
- Le suivi affiché dans WooCommerce (« Boxtal - Suivi d'expédition ») apparaît aussi dans l'appli : **fiche vente** livrée et reliée à une commande du site (dernière étape affichée toute seule, bouton **Suivi** pour tout voir) et **détail d'une commande du site** (page Paniers). Expédition, lien du colis et étapes datées. Relu au bout de 10 minutes, ou tout de suite avec **Actualiser**.
- **Aucune clé API Boxtal à créer.** L'extension Boxtal n'enregistre pas le suivi dans la commande : elle le demande à Boxtal à chaque affichage. Un petit fichier posé sur le site fait la même demande et la transmet à l'appli.
- Prérequis, une seule fois : 1) copier `site/touffu-suivi-boxtal.php` dans `wp-content/mu-plugins/` du site (Hostinger → Gestionnaire de fichiers) ; 2) **redéployer `woo-commandes`** dans Supabase.
- « Suivi indisponible » : passe la souris dessus (ou ouvre **Suivi**) pour lire la raison. Une mise à jour de l'extension Boxtal peut la provoquer ; le reste de l'appli n'est pas touché.
- **Envoyer une vente directe vers Boxtal (2026-12-27)** : après une vente directe en livraison, l'appli propose **Envoyer vers Boxtal** (aussi dans la fiche vente, champ **Suivi du colis**). Vérifie l'adresse, valide : l'envoi arrive dans les **brouillons d'envois** de Boxtal (sinon, clique sur **Synchroniser mes boutiques**). Un clic sur un **envoi type** y remplit les dimensions. Il reste à saisir le carton, le poids et le transporteur (l'extension Boxtal ne transmet pas de dimensions ; l'appli rappelle celles du carton du ticket). Le suivi s'affiche ensuite tout seul dans la vente.
  - Techniquement, une commande au statut **« Envoi direct »** est créée sur le site : elle ne touche pas au stock, n'envoie aucun email au client et ne compte pas dans les rapports de WooCommerce. Ne la supprime pas tant que le colis n'est pas livré, sinon le suivi disparaît.
  - Prérequis, une seule fois : copier `site/touffu-envoi-boxtal.php` dans `wp-content/mu-plugins/` du site, puis **redéployer `woo-commandes`**.
- **Envoi fait directement sur boxtal.com** (vente livrée sans commande du site, 2026-12-27) : dans Boxtal → **Envois expédiés**, copie la **réf. transporteur** (8 chiffres) et colle-la dans **Suivi du colis** de la fiche vente. Le bouton **Suivi** ouvre la page Mondial Relay du colis. Les étapes ne s'affichent pas dans l'appli : Boxtal refuse de les donner pour ces envois avec la clé du site (vérifié, erreur 403).

### N° de commande saisi dans une vente → synchro de la commande (2026-12-12)
- Pour une vente saisie à la main (souvent avant l'intégration), tape le n° dans **Commande du site** puis Entrée (ou clique ailleurs) : l'appli relit la commande sur le site et complète la vente : **client** (s'il est vide) et sa fiche (adresse, téléphone, email vides), **port payé par le client** (vente en livraison), **référence Boxtal** et **code promo** s'ils sont vides. Articles et total ne bougent pas. Bouton **🔄** à côté du lien pour relire plus tard.
- Numéro introuvable : il reste enregistré et un message te le signale. Si la commande est déjà liée à une autre vente ou a un panier en attente, l'appli te prévient (doublon possible).
- Prérequis : la **version du 2026-12-12 de l'Edge Function** (action `commande`) : redéployer `woo-commandes`. Sans elle, seules les commandes déjà reçues ou rattrapées (table `woo_commandes`) sont trouvées.

### Stock commun (unité + lots sans stock propre, 2026-12-15)
WooCommerce ne sait pas partager un stock entre variantes : une commande d'un lot de 5 ne retire que le lot de 5. Pour les produits dont les lots n'ont **pas de stock propre** dans l'appli (case « Pas de stock propre », ex. sabot de bœuf), le relais Supabase corrige **dès que la commande est payée** l'unité et les autres lots sur le site, même si l'appli est fermée (et les remet à l'annulation). Les produits en lot avec leur propre stock ne sont pas touchés.
- Prérequis : la **version du 2026-12-15 de l'Edge Function**. Supabase → Edge Functions → `woo-commandes` → *Code* : colle le contenu à jour de `index.ts`, puis ajoute un fichier **`partage.ts`** (bouton « + » à côté des fichiers) avec le contenu de `supabase/functions/woo-commandes/partage.ts` → *Deploy* (« Verify JWT » reste désactivé).
- Le relais lit les familles dans le stock de l'appli : un lot créé ou modifié compte dès que l'appli l'a enregistré.
- Dans le Stock, le bouton globe d'un produit renvoie à tout moment le stock de l'appli pour toutes ses variantes.

---

## 7 bis. Équipe : to-do list et demandes d'étiquettes (2026-12-09)

**À faire une fois** : coller `supabase_equipe_2026-12-09.sql` dans Supabase → SQL Editor → Run. Sans ça, le profil équipe ne peut pas enregistrer ses tâches ni ses demandes d'étiquettes (l'admin, lui, peut déjà).

**À faire une fois aussi (2026-12-10)** : coller `supabase_equipe_inventaire_2026-12-10.sql` de la même façon. Il autorise le profil équipe à enregistrer l'inventaire et les emplacements (Paramètres → Emplacements inventaire). Sans ça, l'équipe voit l'inventaire mais le serveur refuse de l'enregistrer.

- **Pastilles** : chaque compte apparaît tout seul dans la page **Équipe** à sa première connexion (prénom deviné depuis l'adresse). Clique sur ta pastille pour changer ton prénom, ta couleur ou mettre une photo. L'admin peut ajouter un membre sans compte, ou plusieurs membres sur un même compte partagé (chacun choisit alors « c'est moi » sur son appareil).
- **Tâches** : libres ou liées à un ou plusieurs produits (chacun avec son lot), pour une personne, pour toute l'équipe ou pour soi. Chaque tâche a un niveau d'urgence (Normal / Important / Urgent), à choisir à la création ou à changer directement sur la carte ; les colonnes se trient par urgence ou par date butoir. Passer en urgent la tâche de quelqu'un d'autre envoie une alerte sur ses appareils abonnés. La cloche prévient quand quelqu'un d'autre te confie ou modifie une tâche.
- **Étiquettes** : bouton étiquette en haut à droite → on tape le produit → on touche le lot → on met les quantités par conditionnement → « Envoyer ». L'admin reçoit la demande dans la cloche (et en alerte de l'ordinateur si elle est activée dans Équipe → Étiquettes). « Copier » donne le texte à coller dans le skill d'impression. « Étiquettes faites » peut entrer les quantités en stock sur le lot (créé s'il n'existe pas, inscrit dans le tri de l'achat s'il vient d'un achat pas encore rangé) : la case est **toujours décochée** ; sans la cocher, le stock ne bouge pas. Oubli ou erreur : **Historique** liste les demandes faites (date, stock entré ou non) avec « Ajouter au stock ». Si une demande déjà entrée en stock est modifiée, l'appli demande avant de corriger la différence. Annulable avec « Annuler ».

## 7 ter. Inventaire en plusieurs fois et envoi au site (2026-12-10)

- **Stock → Mouvements (2026-12-21)** : l'historique de tout ce qui a fait bouger une quantité (commandes du site, ventes, événements, transferts, inventaires, réceptions, conditionnement, corrections, annulations), avec le lot, la quantité, ce qui restait après et qui l'a fait. Recherche, viande, grammage, catégorie, période et origine. En haut : les commandes du site **pas encore déduites**. Le bouton horloge d'un produit ouvre son historique. À faire une fois : coller `supabase_mouvements_2026-12-21.sql` dans Supabase → SQL Editor → Run (d'ici là, chaque appareil garde ses mouvements et les enverra ensuite).
- **Onglet Inventaire** (barre du haut, depuis le 2026-12-20 ; aussi le bouton Inventaire de Stock) : choisis **Box** (stock général) ou **Stock événement** en haut. Filtre par **viande** (et par **emplacement** pour le stock événement, rangé dans Paramètres → Emplacements). Chaque puce montre où tu en es (ex. « Bœuf 8/14 »).
- Pour chaque lot : le **stock de l'appli** est affiché à côté du champ. Tape ce que tu comptes, ou touche **« = »** si c'est juste (touche-le une 2e fois pour annuler). **Entrée** passe à la ligne suivante (Entrée sur un champ vide = « c'est juste »).
- **3 listes** en haut : **À compter**, **Comptés, à valider**, **Validés**. Quelques secondes après ta saisie, la ligne comptée quitte « À compter » : quand cette liste est vide, tout est compté et il ne reste qu'à **Valider**. Tu peux revenir sur une ligne dans « Comptés, à valider » avant de valider.
- Filtre **Format** : **Sachets** ou **Vrac et pièces**. Pour ne pas se tromper, choisis le format de chaque colonne ou boîte dans **Paramètres → Emplacements inventaire** (menu à côté de « Colonne » : Sachets, Vrac et pièces, ou auto ; déjà pré-rempli : colonnes de 6 étages = Sachets, tout le reste = Vrac et pièces, et une nouvelle colonne suit son nombre d'étages tant que tu n'as pas choisi à la main). Tout ce qui est rangé dans une colonne « Sachets » est alors compté en sachets, quelle que soit la variante. En « auto », c'est la variante qui décide (grammage = sachet). Un produit rangé à la fois dans une colonne sachets et une colonne vrac : ses variantes au grammage vont dans la première, les autres dans la seconde. La barre du haut de l'inventaire s'efface quand tu descends et revient dès que tu remontes un peu.
- **Valider** n'enregistre **que les lignes saisies** ; le reste ne bouge pas. L'inventaire reste ouvert : tu continues plus tard, la progression est gardée (tournée partagée entre tes appareils). « Nouvelle tournée » remet tout à « à compter ».
- **Nouveau lot dans l'inventaire (2026-12-28)** : « ＋ Autre lot » → « Nouveau n° de lot » propose les **réceptions d'achat à ranger** (n° de lot et DLUO pré-remplis). Après « Valider », une **seule fenêtre** liste tous les nouveaux lots avec leur **sachet ou blister** habituel et le nombre déjà remplis : corrige si besoin et valide une fois. L'emballage est déduit du stock de consommables et compté dans Statistiques → Emballages. La quantité que tu as comptée ne change jamais. Le **profil équipe** peut le faire aussi : il ne voit ni coûts ni marges, et la fiche prix n'est pas modifiée s'il choisit un autre emballage. « Fermer » = plus tard : les lots restent dans la liste « À renseigner ».
- **Stock → Consommables → Sachets et blisters (2026-12-28)** : **À renseigner** (lots entrés en stock sans emballage noté ; « Déjà compté » = ne rien déduire), **À racheter bientôt** (moins d'un mois devant toi d'après les 3 derniers mois de conditionnement, ou sous le seuil ; quantité conseillée pour 3 mois) et **Autres lots sans sachet noté** (lots plus anciens). La cloche prévient aussi. La question est posée après un lot ajouté, un inventaire, « Conditionner » du vrac, un achat à la pièce rangé directement et « Étiquettes faites ».
- Le stock n'est pas bloqué : si tu vends pendant que tu comptes, la vente est retirée du compté au moment de valider.
- Les saisies **pas encore validées** restent sur l'appareil où tu les as tapées (« ← Stock » ou changer de page les garde ; le bouton Inventaire de Stock affiche « n en cours »).
- Après validation, l'appli propose **« Envoyer ces produits au site »** : seuls les SKU comptés partent sur WooCommerce (prix, textes et autres produits ne bougent pas). « Plus tard » : le bouton **« Envoyer au site (n) »** reste en haut de l'inventaire.

## 7 quinquies. Promotions planifiées sur le site (2026-12-15)

Page **Promotions** (barre du haut, admin seulement). Tu prépares à l'avance tes semaines promo (« −20 % sur le Bœuf », « Spécial seniors », « gros masticateurs ») et l'appli pose sur chaque article du site un **prix promo avec sa date de début et de fin**. Le site affiche l'ancien prix barré pendant la période et revient tout seul au prix normal à la fin.

- **Trois façons de lancer une promo** : **Par type de viande** (ou âge, résistance, gabarit), **Un produit entier** (toutes ses variantes d'un coup) ou **Un lot à date courte** (voir Anti-gaspi plus bas).
- **Choisir les articles** : par catégories du site (type de viande, accessoires, âge, résistance, gabarit, profil…). Dans un même groupe, c'est l'une *ou* l'autre (Bœuf ou Agneau) ; entre deux groupes, il faut les deux (Bœuf *et* Très Forte). Tu peux ajouter un produit entier ou **une seule variante** (nom, grammage ou SKU), taper un autre prix sur une ligne et décocher des variantes dans l'aperçu. « Le panier sur mesure » n'est pris que si tu le choisis exprès.
- **Prix arrondi au centime** : la remise est exactement celle annoncée (9,90 € − 20 % = 7,92 €). Les commandes arrivent avec le prix payé : ventes, compta et stats restent justes.
- **Une promo à la fois par article** (limite de WooCommerce) : deux promos qui se chevauchent sur le même article sont refusées dans l'aperçu ; deux promos qui se **suivent** sont acceptées, la deuxième part sur le site quand la première est finie (réveil automatique chaque nuit, et à l'ouverture de la page Promotions).
- **Refaire** : recopie une promo une semaine plus tard (pratique pour une promo qui revient). **Annuler** : les articles reviennent tout de suite au prix normal. Un prix promo mis à la main dans WordPress n'est jamais effacé par l'appli.
- **Bilan** : sur chaque promo en cours ou passée, les ventes du site sur ses articles pendant la période, comparées à la même durée juste avant.

Prérequis (une fois) :
1. **Edge Function** : Supabase → Edge Functions → `woo-commandes` → *Code* : colle le contenu à jour de `index.ts`, ajoute un fichier **`promo.ts`** (bouton « + ») avec le contenu de `supabase/functions/woo-commandes/promo.ts` (garde `partage.ts`) → *Deploy* (« Verify JWT » reste désactivé). La clé API WooCommerce (`WOO_CK` / `WOO_CS`) doit être en **lecture/écriture**, comme pour l'envoi du stock.
2. **Réveil de la nuit** : Supabase → SQL Editor → colle `supabase_promos_2026-12-15.sql` → *Run*. La dernière ligne doit afficher `touffu-promos`.

### Anti-gaspi : quelques sachets d'un lot à date courte (2026-12-28)

Page **Promotions → Lots à date courte**, ou **Stock → Péremptions**, bouton **Promo** sur un lot :
- **Anti-gaspi (ce lot)** : choisis la quantité et le prix. Une fiche « Sprats 100g (anti-gaspi) » est créée sur le site, dans la catégorie « Anti-gaspi », avec seulement cette quantité et la DLUO écrite. La fiche normale (250 g, 500 g…) garde ses prix, et son stock baisse d'autant pour ne pas vendre deux fois le même sachet.
- **Tout le produit** : la même remise sur toutes ses variantes, entre deux dates.
- **Cette variante** : le prix baisse sur la fiche normale entre deux dates. Le site ne connaît pas les lots : tous les lots de cette variante sont concernés.

Quand un client commande, le bon lot est déjà choisi dans son panier ; il baisse quand tu valides la vente. Quand tout est vendu, ou après la date de retrait, la fiche quitte le site toute seule (corbeille de WordPress, récupérable 30 jours). **Retirer** l'enlève tout de suite et remet les sachets restants dans le stock normal.

Prérequis (une fois) : Edge Function `woo-commandes` → colle `index.ts` et `promo.ts` à jour, ajoute **`gaspi.ts`** → *Deploy* (« Verify JWT » reste désactivé). Aucun SQL à lancer.

## 7 octies. Avoirs et code personnel sur le site (2026-12-29)

**Répertoire → Partenaires & avoirs**, trois parties : *Partenaires affiliés* (ceux qui gagnent un pourcentage), *Codes de réduction* (rien à reverser) et *Avoirs*.

- **Avoir automatique** : relie le partenaire à sa fiche client, puis coche « Passer ses gains en avoir automatiquement ». Chaque vente validée avec son code augmente son avoir ; une vente annulée le reprend.
- **Code sur le site** : *Avoirs → Créer un code*. Le code vaut toujours l'avoir de la fiche. Il est réservé à l'email de la personne, ne sert qu'une fois à la fois, puis revient tout seul avec le reste. Il ne couvre pas les frais de port. Si tu tapes le nom d'un code qui existe déjà, l'appli propose de le reprendre.
- **Code préparé à l'avance** : *Avoirs → Préparer un code à l'avance*, même pour quelqu'un à 0 €. Le code s'active tout seul sur le site au premier avoir.
- **Sur un événement** : une vente saisie dans Ventes avec le nom du client déduit déjà l'avoir. Pour une vente SumUp, clique « Avoir utilisé ».
- **Commande du site payée avec l'avoir** : la fiche baisse toute seule. L'avoir compte comme un paiement, pas comme une réduction. Si la commande est annulée ou remboursée sur le site, il est rendu.

Prérequis (une fois) : Edge Function `woo-commandes` avec `index.ts` à jour et **`avoir.ts`** (« Verify JWT » reste désactivé). Aucun SQL à lancer.

## 7 sexies. Notifications sur ton téléphone Android et ton PC (2026-12-15)

Une alerte comme un SMS, **même appli fermée et téléphone en veille** :
- **nouvelle commande du site** payée (ou en attente de virement) : nom du client, ville, montant, nombre d'articles — toucher l'alerte ouvre les paniers en attente ;
- **commande annulée** sur le site ;
- **demande d'étiquettes** reçue (admin) et **étiquettes faites** (pour la personne qui les a demandées) ;
- **tâche** qui t'est confiée, et tâche que tu as créée quand quelqu'un la termine.

Les commandes (données clients) ne partent que vers les appareils des comptes administrateur. Chaque appareil choisit ses alertes.

**Activer sur un appareil** (à faire sur chaque téléphone / PC) : cloche 🔔 en haut → **« Recevoir sur cet appareil »** → coche ce que tu veux → **Activer les notifications** → accepte la demande du navigateur. Un test arrive tout de suite. Depuis la même fenêtre : « M'envoyer un test », désactiver, voir et retirer les appareils abonnés.
- **Android** : avec Chrome. Conseillé : menu ⋮ → **« Ajouter à l'écran d'accueil »** (ou « Installer l'appli ») pour avoir l'icône Touffu ; vérifie que les notifications de Chrome ne sont pas coupées dans les réglages Android, et que l'économiseur de batterie ne bloque pas Chrome.
- **PC** : Chrome, Edge ou Firefox. Le navigateur doit tourner (même réduit, sans onglet Touffu ouvert) ; sur Windows, vérifie *Paramètres → Système → Notifications* pour ton navigateur.
- **iPhone / iPad** (iOS 16.4 et plus) : Safari → Partager → « Sur l'écran d'accueil », puis activer depuis l'icône ajoutée.

**Obligatoire : l'appli doit être ouverte en `https://`.** Les navigateurs refusent les notifications à un site en `http://` (adresse IP locale du Proxmox par exemple) ou ouvert en double-clic depuis un fichier. Si ton serveur n'a pas encore de certificat, la fenêtre de la cloche l'indique. Solutions : un nom de domaine (ex. `gestion.touffu-shop.com`) pointé sur ton serveur avec un certificat Let's Encrypt (Nginx Proxy Manager ou Caddy le font en quelques clics), ou un tunnel Cloudflare / Tailscale qui donne une adresse `https://`.

Prérequis (une fois) :
1. Supabase → SQL Editor → colle `supabase_notifications_2026-12-15.sql` → *Run* (tables `push_abonnements` et `push_cles`, lisibles seulement par la fonction).
2. **Edge Function** `woo-commandes` → *Code* : colle le contenu à jour de `index.ts`, ajoute deux fichiers **`notif.ts`** et **`push.ts`** (bouton « + ») avec le contenu de `supabase/functions/woo-commandes/` (garde `partage.ts` et `promo.ts`) → *Deploy* (« Verify JWT » reste désactivé). Rien d'autre à régler : les clés de chiffrement (VAPID) se créent toutes seules au premier appareil abonné.

## 7 septies. Commandes « Terminée » en différé, hors des heures d'ouverture (2026-12-16)

Quand tu valides la vente d'une commande du site et que tu réponds « Oui » à **« Commande terminée sur le site ? »**, WooCommerce envoie au client l'email « commande terminée ». Hors des heures d'ouverture (par défaut **du lundi au samedi, 8 h - 17 h**, heure de Paris), l'appli ne le fait plus tout de suite : la commande est **programmée** et passe « Terminée » au début de la plage suivante. Validée mercredi à 23 h → jeudi à 8 h ; validée un dimanche → lundi à 8 h. La fenêtre l'annonce (« elle passera en Terminée demain à 8 h »).

- **Régler** : Paramètres → Site internet → bloc **« Commandes terminées hors des heures d'ouverture »** : heures de début et de fin, jours ouverts (décoche « sam. » pour fermer tout le week-end), ou « Toujours tout de suite » pour couper le différé.
- **Commandes programmées** : listées dans le même bloc, avec **« Envoyer maintenant »** (le client reçoit l'email tout de suite) ou **« Annuler »** (la commande reste « En cours » sur le site).
- Le passage est fait par Supabase, **même appli et PC éteints** (réveil toutes les 10 minutes, donc entre 8 h et 8 h 10).

Prérequis (une fois) :
1. Supabase → SQL Editor → colle `supabase_terminer_differe_2026-12-16.sql` → *Run* (table `woo_a_terminer` et réveil `touffu-terminer` ; il réutilise le jeton du réveil des promos, `supabase_promos_2026-12-15.sql` doit donc avoir été lancé avant).
2. **Edge Function** `woo-commandes` → *Code* : colle le contenu à jour de `index.ts`, ajoute un fichier **`differe.ts`** (bouton « + ») avec le contenu de `supabase/functions/woo-commandes/differe.ts` (garde les autres) → *Deploy* (« Verify JWT » reste désactivé).

## 7 quater. Utiliser l'appli sans ton serveur

- Le dossier du dépôt GitHub **est** l'appli complète : rien n'est chargé depuis Internet sauf ta base Supabase. Double-clic sur `index.html` depuis une copie (PC, clé USB, autre ordinateur) : elle se connecte à ta base Supabase grâce à `js/config.js` et tu retrouves tes données, même si le serveur Proxmox est arrêté.
- Les corrections sont publiées sur GitHub, pas dans le dossier de ton PC : pour mettre la copie de secours à jour, `git pull` dans ce dossier (ou « Code → Download ZIP » sur GitHub).
- Une copie ouverte en double-clic ne reçoit pas les notifications du téléphone / PC (§ 7 sexies) : elles demandent l'adresse `https://` du serveur.
- **Sans aucun réseau**, Supabase est injoignable : l'appli connectée ne peut pas charger tes données. Le mode local (sans `config.js`) marche hors ligne mais avec des données à part, propres au navigateur.

## 8. Prévu pour plus tard (déjà anticipé dans la structure)

- **Codes-barres / scan** : chaque accessoire et variante peut recevoir une référence (`SKU`) ; la génération d'étiquettes A4 avec codes-barres et le scan en vente pourront être ajoutés sans refonte.
- **Import des ventes SumUp** : le module Ventes est prêt à recevoir un import de relevé (rapprochement des ventes CB) quand tu voudras t'y attaquer.

Bon courage Antho — et fais un câlin à Sayana. 🐺
