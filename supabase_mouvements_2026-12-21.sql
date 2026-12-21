-- 2026-12-21 — Historique des mouvements de stock (Stock → Mouvements). À APPLIQUER UNE FOIS (SQL Editor → coller → Run).
-- Peut être relancé sans risque. Une ligne = un lot (ou un accessoire, une matière, un consommable) dont la quantité a bougé.
-- L'appli ne fait qu'AJOUTER des lignes : personne ne peut les modifier ni les effacer depuis l'appli.
-- Tant que ce script n'est pas passé, chaque appareil garde ses mouvements de son côté et les envoie dès que la table existe.

create table if not exists public.stock_mouvements (
  id        text primary key,
  ts        timestamptz not null,        -- moment du mouvement
  qui       text not null default '',    -- compte connecté
  kind      text not null,               -- M mastication, A accessoire, T matière première, C consommable
  p_id      text not null,
  v_id      text not null default '',
  lot_id    text not null default '',
  nom       text not null default '',    -- nom, variante, viande… tels qu'ils étaient ce jour-là
  variante  text not null default '',
  viande    text not null default '',
  sku       text not null default '',
  lot       text not null default '',
  dluo      text not null default '',
  dg        numeric not null default 0,  -- mouvement du stock général (box)
  de        numeric not null default 0,  -- mouvement du stock événement
  ag        numeric not null default 0,  -- reste dans le lot après, box
  ae        numeric not null default 0,  -- reste dans le lot après, événement
  reste     numeric not null default 0,  -- reste de la variante après, tous lots
  src       text not null default '',    -- site, vente, evenement, transfert, inventaire, reception…
  txt       text not null default '',
  sale_id   text not null default ''
);
create index if not exists stock_mouvements_ts on public.stock_mouvements (ts desc);

alter table public.stock_mouvements enable row level security;
revoke all on public.stock_mouvements from anon, authenticated;
grant select, insert on public.stock_mouvements to authenticated;

-- Admin et équipe : lire et ajouter. Profil visite : rien (noms de clients).
drop policy if exists "mouvements lecture" on public.stock_mouvements;
create policy "mouvements lecture" on public.stock_mouvements for select to authenticated
  using (coalesce(auth.jwt()->'app_metadata'->>'role', 'admin') in ('admin', 'team'));
drop policy if exists "mouvements ajout" on public.stock_mouvements;
create policy "mouvements ajout" on public.stock_mouvements for insert to authenticated
  with check (coalesce(auth.jwt()->'app_metadata'->>'role', 'admin') in ('admin', 'team'));

-- Vérification : doit afficher 0 (ou le nombre de mouvements déjà reçus)
select count(*) as mouvements from public.stock_mouvements;
