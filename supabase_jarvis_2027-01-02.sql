-- 2027-01-02 — Accès limité pour JARVIS (assistant local d'Antho). Peut être relancé sans risque.
-- Un compte dont app_metadata.role = 'jarvis' peut :
--   · LIRE deux clés de app_state : stockM (stock mastication) et labels (demandes d'étiquettes) ;
--   · ÉCRIRE une seule clé : labels. Le stock ne bouge que quand Antho touche « Étiquettes faites » (js/equipe.js).
-- Rien d'autre : ni ventes, clients, achats, banque, sauvegardes, agenda, documents. Aucun droit des autres profils n'est modifié.

drop policy if exists "app_state jarvis lecture" on public.app_state;
create policy "app_state jarvis lecture" on public.app_state for select to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') = 'jarvis' and key in ('stockM', 'labels'));
drop policy if exists "app_state jarvis ajout" on public.app_state;
create policy "app_state jarvis ajout" on public.app_state for insert to authenticated   -- demandé par « insert … on conflict » de app_state_put_many
  with check ((auth.jwt()->'app_metadata'->>'role') = 'jarvis' and key = 'labels');
drop policy if exists "app_state jarvis maj" on public.app_state;
create policy "app_state jarvis maj" on public.app_state for update to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') = 'jarvis' and key = 'labels')
  with check ((auth.jwt()->'app_metadata'->>'role') = 'jarvis' and key = 'labels');

-- Agenda, réglages et documents acceptent tout compte connecté : règles RESTRICTIVES pour en exclure le seul profil jarvis.
drop policy if exists "evenements sauf jarvis" on public.evenements;
create policy "evenements sauf jarvis" on public.evenements as restrictive for all to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') is distinct from 'jarvis');
drop policy if exists "reglages sauf jarvis" on public.reglages;
create policy "reglages sauf jarvis" on public.reglages as restrictive for all to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') is distinct from 'jarvis');
drop policy if exists "partages sauf jarvis" on public.partages;
create policy "partages sauf jarvis" on public.partages as restrictive for all to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') is distinct from 'jarvis');
drop policy if exists "documents sauf jarvis" on storage.objects;
create policy "documents sauf jarvis" on storage.objects as restrictive for all to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') is distinct from 'jarvis');

-- Compte : Supabase → Authentication → Users → Add user (jarvis@…), puis, une fois :
--   update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data,'{}'::jsonb) || '{"role":"jarvis"}'::jsonb where lower(email) = 'adresse du compte JARVIS';
