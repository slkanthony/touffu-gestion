# Instructions pour Claude — Touffu Gestion

Application web (HTML/CSS/JS sans framework) de gestion de Touffu Shop : stock, prix, ventes, paniers, achats, compta, agenda, caisse. Guide utilisateur : `GUIDE_INSTALLATION.md`.

## Design : lire `DESIGN.md` avant toute modification visuelle

**Avant d'ajouter une page, un composant ou de modifier l'apparence d'un écran, lis [`DESIGN.md`](DESIGN.md) et applique-le.** C'est le brief design permanent validé par Antho : couleurs de la marque, glassmorphism / effet glossy, bords arrondis, barre de navigation en haut, typographie, animations des graphiques, composants à réutiliser.

- Termine chaque travail d'interface par la checklist « À faire pour chaque nouvelle page » de `DESIGN.md` (§9).
- Quand tu touches une page qui ne respecte pas encore le brief, rapproche-la du brief plutôt que de copier son ancien style.
- Si un choix de design est validé ou change, mets `DESIGN.md` à jour dans la même modification.

## Autres règles du dépôt

- Tout est hébergé dans le dépôt (`js/vendor/`, `fonts/`) : ne charge rien depuis Internet.
- Toute modification d'un calcul commence par son test dans `tests/run.js` ; lancer `node tests/run.js` avant de livrer.
- Après une modification de CSS ou JS, incrémenter le paramètre de version (`?v=...`) des fichiers concernés dans `index.html`.
