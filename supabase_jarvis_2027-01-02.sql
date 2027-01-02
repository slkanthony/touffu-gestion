-- 2027-01-02 — Accès de JARVIS (assistant local d'Antho). APPLIQUÉ le 2027-01-02 via le connecteur Supabase, avec l'accord d'Antho. Gardé pour mémoire, relançable.
-- Un compte dont app_metadata.role = 'jarvis' LIT toute l'appli comme l'admin (sauf journalAdmin et les copies v_…), les commandes du site, les mouvements et l'agenda.
-- Il n'ÉCRIT qu'une clé : labels (demandes d'étiquettes). Le stock ne bouge que quand Antho touche « Étiquettes faites » (js/equipe.js).
-- Aucun accès : sauvegardes complètes, documents, réglages et partages de l'agenda. Aucun droit des autres profils n'est modifié.
do $$ declare r record; begin
  for r in select policyname, schemaname, tablename from pg_policies where policyname like '%jarvis%' loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop; end $$;
create policy "app_state jarvis lecture" on public.app_state for select to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') = 'jarvis' and key <> 'journalAdmin' and left(key, 2) <> 'v_');
create policy "app_state jarvis ajout" on public.app_state for insert to authenticated   -- demandé par « insert … on conflict » de app_state_put_many
  with check ((auth.jwt()->'app_metadata'->>'role') = 'jarvis' and key = 'labels');
create policy "app_state jarvis maj" on public.app_state for update to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') = 'jarvis' and key = 'labels')
  with check ((auth.jwt()->'app_metadata'->>'role') = 'jarvis' and key = 'labels');
create policy "woo_commandes jarvis lecture" on public.woo_commandes for select to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') = 'jarvis');
create policy "mouvements jarvis lecture" on public.stock_mouvements for select to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') = 'jarvis');
-- Ces tables acceptent tout compte connecté : règles RESTRICTIVES pour le seul profil jarvis (agenda en lecture seule, le reste fermé).
create policy "evenements jarvis ajout non" on public.evenements as restrictive for insert to authenticated
  with check ((auth.jwt()->'app_metadata'->>'role') is distinct from 'jarvis');
create policy "evenements jarvis maj non" on public.evenements as restrictive for update to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') is distinct from 'jarvis');
create policy "evenements jarvis suppr non" on public.evenements as restrictive for delete to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') is distinct from 'jarvis');
create policy "reglages sauf jarvis" on public.reglages as restrictive for all to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') is distinct from 'jarvis');
create policy "partages sauf jarvis" on public.partages as restrictive for all to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') is distinct from 'jarvis');
create policy "documents sauf jarvis" on storage.objects as restrictive for all to authenticated
  using ((auth.jwt()->'app_metadata'->>'role') is distinct from 'jarvis');

-- Compte : Supabase → Authentication → Users → Add user, puis, une fois :
--   update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data,'{}'::jsonb) || '{"role":"jarvis"}'::jsonb where lower(email) = 'adresse du compte JARVIS';
