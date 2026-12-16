-- Commandes du site « Terminée » en différé (2026-12-16).
-- Une commande validée dans l'appli hors des heures d'ouverture (par défaut : du lundi au samedi, 8 h - 17 h, heure de Paris)
-- attend dans la table woo_a_terminer ; ce réveil appelle le relais « woo-commandes » toutes les 10 minutes et passe en « Terminée »
-- celles dont l'heure est venue (le client reçoit alors l'email de WooCommerce, à 8 h et pas à 23 h).
-- Réutilise le jeton du réveil des promos (table promo_reveil, supabase_promos_2026-12-15.sql, à lancer avant).
-- À coller UNE fois dans Supabase → SQL Editor → Run. Peut être relancé sans risque.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.woo_a_terminer (
  id bigint primary key,                  -- identifiant de la commande sur WooCommerce
  numero text not null default '',        -- n° affiché
  a timestamptz not null,                 -- quand la passer « Terminée »
  cree timestamptz not null default now(),
  erreur text,                            -- dernier échec (le réveil réessaie, 20 fois au plus)
  essais int not null default 0
);
alter table public.woo_a_terminer enable row level security;   -- aucune règle : seul le relais (clé de service) y touche

select cron.unschedule(jobid) from cron.job where jobname = 'touffu-terminer';
select cron.schedule('touffu-terminer', '*/10 * * * *', $$
  select net.http_post(
    url := 'https://hwnpzqcbmjracuzsylkk.supabase.co/functions/v1/woo-commandes',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-promo-reveil', (select token from public.promo_reveil where id = 1)),
    body := '{"action":"terminer-differes"}'::jsonb,
    timeout_milliseconds := 60000
  )
  where exists (select 1 from public.woo_a_terminer where a <= now());   -- rien à faire : aucun appel
$$);

-- Vérification : une ligne « touffu-terminer » doit apparaître
select jobname, schedule, active from cron.job where jobname = 'touffu-terminer';
