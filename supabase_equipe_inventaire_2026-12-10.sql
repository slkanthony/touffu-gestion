-- 2026-12-10 — L'équipe peut faire l'inventaire et ranger les emplacements
-- À coller dans : Supabase → SQL Editor → New query → Run   (une seule fois)
--
-- Nouvelle clé dans app_state :
--   inventory = emplacements du stock événement (Paramètres → Emplacements), tournées d'inventaire,
--               SKU comptés à renvoyer au site, historique des inventaires, SKU vendus à resynchroniser.
-- Avant, tout ça était rangé dans « settings » (réglages), que l'équipe n'a pas le droit d'enregistrer :
-- l'inventaire et les emplacements étaient refusés pour le profil équipe.
-- Ce script reprend la règle d'écriture de supabase_equipe_2026-12-09.sql et ajoute seulement 'inventory'.
-- Rien d'autre ne change : l'admin écrit tout, le profil visite ne voit toujours rien de tout ça.

drop policy if exists "app_state ecriture" on public.app_state;
drop policy if exists "app_state maj" on public.app_state;

create policy "app_state ecriture" on public.app_state for insert to authenticated
  with check ((auth.jwt()->'app_metadata'->>'role') = 'admin'
    or ((auth.jwt()->'app_metadata'->>'role') = 'team' and key in ('stockM','materials','consumables','journal','meta','catalogM','clients','baskets','receptions','team','todos','labels','inventory')));

create policy "app_state maj" on public.app_state for update to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') = 'admin'
    or ((auth.jwt()->'app_metadata'->>'role') = 'team' and key in ('stockM','materials','consumables','journal','meta','catalogM','clients','baskets','receptions','team','todos','labels','inventory')))
  with check ((auth.jwt()->'app_metadata'->>'role') = 'admin'
    or ((auth.jwt()->'app_metadata'->>'role') = 'team' and key in ('stockM','materials','consumables','journal','meta','catalogM','clients','baskets','receptions','team','todos','labels','inventory')));
