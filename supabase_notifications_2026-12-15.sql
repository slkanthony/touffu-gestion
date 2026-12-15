-- 2026-12-15 — Notifications sur le téléphone (Android) et l'ordinateur (Web Push). À APPLIQUER UNE FOIS (SQL Editor → coller → Run).
-- Chaque appareil qui active les notifications dans l'appli (cloche → « Notifications sur cet appareil ») est rangé ici
-- par l'Edge Function « woo-commandes ». Le navigateur n'y a aucun accès : tout passe par la fonction (clé de service).

create table if not exists public.push_abonnements (
  endpoint    text primary key,                    -- adresse fournie par le navigateur (Google, Mozilla, Microsoft…)
  p256dh      text not null,                       -- clé de chiffrement de l'appareil
  auth        text not null,
  user_id     uuid,                                -- compte de l'appli connecté quand l'appareil s'est abonné
  email       text,
  role        text,                                -- admin / team (posé par la fonction, jamais par le navigateur)
  membre      text,                                -- personne de l'équipe choisie sur l'appareil (« c'est moi »)
  appareil    text,                                -- libellé : « Téléphone Android », « PC Windows »…
  prefs       jsonb not null default '{}'::jsonb,  -- { commandes, annulations, etiquettes, taches } : false = ne pas prévenir
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  last_ok     timestamptz                          -- dernier envoi réussi
);

-- Clés VAPID de l'appli : créées toutes seules par la fonction au premier usage.
create table if not exists public.push_cles (
  id          smallint primary key check (id = 1),
  public_jwk  jsonb not null,
  private_jwk jsonb not null,
  cle         text not null,                       -- clé publique donnée aux navigateurs
  created_at  timestamptz not null default now()
);

-- Aucune politique : seul le relais (clé de service) lit et écrit ces tables.
alter table public.push_abonnements enable row level security;
alter table public.push_cles enable row level security;
revoke all on public.push_abonnements from anon, authenticated;
revoke all on public.push_cles from anon, authenticated;
