-- Orbit Ludo schema / upgrade migration.
-- Safe to run against an existing project: adds missing columns without dropping data.

create extension if not exists pgcrypto;

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  status text not null default 'waiting',
  game_state jsonb,
  host_player_id uuid,
  created_at timestamptz not null default now()
);

alter table public.rooms
  add column if not exists game_state jsonb,
  add column if not exists host_player_id uuid;

create table if not exists public.room_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  display_name text not null,
  color text not null,
  is_spectator boolean not null default false,
  joined_at timestamptz not null default now(),
  is_connected boolean not null default true,
  last_seen_at timestamptz,
  reconnect_token text
);

alter table public.room_players
  add column if not exists is_connected boolean not null default true,
  add column if not exists last_seen_at timestamptz,
  add column if not exists reconnect_token text;

create table if not exists public.room_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  player_id uuid references public.room_players(id) on delete set null,
  display_name text not null,
  body text not null check (char_length(body) <= 300),
  created_at timestamptz not null default now()
);

alter table public.room_messages
  add column if not exists player_id uuid references public.room_players(id) on delete set null;

create index if not exists room_players_room_joined_idx
  on public.room_players(room_id, joined_at);
create index if not exists room_messages_room_created_idx
  on public.room_messages(room_id, created_at);

-- Realtime subscriptions require these tables to be in the publication.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms'
    ) then alter publication supabase_realtime add table public.rooms; end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'room_players'
    ) then alter publication supabase_realtime add table public.room_players; end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'room_messages'
    ) then alter publication supabase_realtime add table public.room_messages; end if;
  end if;
end $$;

-- IMPORTANT: Keep your existing RLS policies and grants. This migration deliberately
-- does not create permissive public write policies. Configure access for your app's
-- intended authentication model in Supabase before relying on public multiplayer.
