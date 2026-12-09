-- 2026-12-09 — Commandes WooCommerce → « Paniers en attente » de Touffu Gestion. À APPLIQUER UNE FOIS (SQL Editor → coller → Run).
-- Le site envoie chaque commande (webhook) à l'Edge Function « woo-commandes », qui l'écrit ici avec la clé de service.
-- L'appli (compte admin seulement) lit les commandes « non traitées », en fait des paniers en attente, puis les marque traitées.
-- Aucune écriture possible depuis le navigateur à part la case « traite » ; l'équipe et le compte visite ne voient rien (données clients).

create table if not exists public.woo_commandes (
  id          bigint primary key,                 -- id de la commande dans WooCommerce
  status      text,                               -- processing, on-hold, completed, cancelled, refunded…
  data        jsonb not null,                     -- client, adresse, articles (SKU), port, code promo
  traite      boolean not null default false,     -- déjà transformée en panier en attente
  traite_at   timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.woo_commandes enable row level security;

drop policy if exists "woo_commandes lecture admin" on public.woo_commandes;
create policy "woo_commandes lecture admin" on public.woo_commandes
  for select to authenticated
  using (coalesce(auth.jwt()->'app_metadata'->>'role', 'admin') = 'admin');

drop policy if exists "woo_commandes traite admin" on public.woo_commandes;
create policy "woo_commandes traite admin" on public.woo_commandes
  for update to authenticated
  using (coalesce(auth.jwt()->'app_metadata'->>'role', 'admin') = 'admin')
  with check (coalesce(auth.jwt()->'app_metadata'->>'role', 'admin') = 'admin');

-- l'appli ne peut modifier QUE la case « traité » (jamais le contenu d'une commande)
revoke update on public.woo_commandes from authenticated;
grant select on public.woo_commandes to authenticated;
grant update (traite, traite_at) on public.woo_commandes to authenticated;

-- temps réel : une commande qui arrive s'affiche tout de suite si l'appli est ouverte
do $$ begin
  alter publication supabase_realtime add table public.woo_commandes;
exception when duplicate_object then null; end $$;
