-- Promotions planifiées sur le site (2026-12-15) — réveil quotidien du relais « woo-commandes ».
-- WooCommerce n'accepte qu'UN prix promo à la fois par article : quand deux promos se suivent sur les mêmes articles,
-- la deuxième doit partir sur le site une fois la première terminée. Ce réveil appelle le relais chaque nuit
-- (00 h 05 heure d'hiver / 01 h 05 heure d'été, et un second passage à 6 h 05 / 7 h 05) pour remettre les prix promo d'aplomb,
-- même si l'appli est fermée.
-- À coller UNE fois dans Supabase → SQL Editor → Run. Peut être relancé sans risque.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Jeton secret partagé entre le réveil et le relais (lu par le relais avec sa clé de service ; personne d'autre ne peut le lire).
create table if not exists public.promo_reveil (
  id int primary key default 1 check (id = 1),
  token text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
alter table public.promo_reveil enable row level security;   -- aucune règle : invisible depuis l'appli
insert into public.promo_reveil (id) values (1) on conflict (id) do nothing;

-- (Re)programme le réveil
select cron.unschedule(jobid) from cron.job where jobname = 'touffu-promos';
select cron.schedule('touffu-promos', '5 5,23 * * *', $$
  select net.http_post(
    url := 'https://hwnpzqcbmjracuzsylkk.supabase.co/functions/v1/woo-commandes',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-promo-reveil', (select token from public.promo_reveil where id = 1)),
    body := '{"action":"promos-envoyer"}'::jsonb,
    timeout_milliseconds := 60000
  );
$$);

-- Vérification : une ligne « touffu-promos » doit apparaître
select jobname, schedule, active from cron.job where jobname = 'touffu-promos';
