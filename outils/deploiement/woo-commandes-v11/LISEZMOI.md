Version du relais woo-commandes déployée le 2026-12-16 (v11) : celle de la PR #42 (promotions) + la PR #49 (« Terminée » en différé),
SANS les notifications push de la PR #46 (tables push_* pas encore créées). Le déploiement Supabase importe ce dossier par son commit.
Quand les notifications seront mises en place, redéployer `supabase/functions/woo-commandes/` de main et supprimer ce dossier.
