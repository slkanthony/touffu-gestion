-- 2026-12-09 — To-do list de l'équipe + demandes d'étiquettes (js/equipe.js)
-- À coller dans : Supabase → SQL Editor → New query → Run   (une seule fois)
--
-- Trois nouvelles clés dans app_state :
--   team   = membres de l'équipe (prénom, couleur de pastille, photo)
--   todos  = to-do list de l'équipe
--   labels = demandes d'étiquettes
-- L'admin peut déjà les écrire. Ce script autorise AUSSI le profil équipe ('team') à les écrire,
-- sinon Clémence ne peut ni créer de tâche ni demander d'étiquettes (le serveur refuse l'enregistrement).
-- Rien d'autre ne change : mêmes règles qu'avant pour toutes les autres clés ; le profil visite ne voit toujours rien de tout ça.

drop policy if exists "app_state ecriture" on public.app_state;
drop policy if exists "app_state maj" on public.app_state;

create policy "app_state ecriture" on public.app_state for insert to authenticated
  with check ((auth.jwt()->'app_metadata'->>'role') = 'admin'
    or ((auth.jwt()->'app_metadata'->>'role') = 'team' and key in ('stockM','materials','consumables','journal','meta','catalogM','clients','baskets','receptions','team','todos','labels')));

create policy "app_state maj" on public.app_state for update to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') = 'admin'
    or ((auth.jwt()->'app_metadata'->>'role') = 'team' and key in ('stockM','materials','consumables','journal','meta','catalogM','clients','baskets','receptions','team','todos','labels')))
  with check ((auth.jwt()->'app_metadata'->>'role') = 'admin'
    or ((auth.jwt()->'app_metadata'->>'role') = 'team' and key in ('stockM','materials','consumables','journal','meta','catalogM','clients','baskets','receptions','team','todos','labels')));
