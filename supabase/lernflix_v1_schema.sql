-- =============================================================================
-- Lernflix V1 – Profil, Fortschritt und Fehlermeldungen
--
-- Legt NUR neue Tabellen mit dem Präfix lf_ an. Bestehende Tabellen werden
-- nicht verändert. Die Datei kann gefahrlos mehrfach ausgeführt werden.
--
-- Zugriff: Die App spricht ausschließlich über den Server (/api/lernflix,
-- Service-Role-Key) mit diesen Tabellen. Row Level Security ist trotzdem
-- eingeschaltet: Angemeldete sehen höchstens ihre eigenen Zeilen.
-- =============================================================================

-- Wer lernt hier? Einmal Bundesland, Schulart und Klasse wählen.
create table if not exists public.lf_profile (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  name        text,
  bundesland  text,
  schulart    text,
  klasse      text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.lf_profile enable row level security;
drop policy if exists lf_profile_eigene on public.lf_profile;
create policy lf_profile_eigene on public.lf_profile
  for select to authenticated using (user_id = auth.uid());

-- Eine Zeile je richtig gelöster Aufgabe und Konto.
create table if not exists public.lf_fortschritt (
  user_id         uuid not null references auth.users(id) on delete cascade,
  aufgabe_id      text not null,
  staffel         text not null,
  folge           int  not null,
  versuche        int  not null default 1,
  erster_versuch  boolean not null default false,
  geloest_at      timestamptz not null default now(),
  primary key (user_id, aufgabe_id)
);
create index if not exists lf_fortschritt_staffel on public.lf_fortschritt (staffel, folge);
create index if not exists lf_fortschritt_zeit on public.lf_fortschritt (geloest_at);
alter table public.lf_fortschritt enable row level security;
drop policy if exists lf_fortschritt_eigene on public.lf_fortschritt;
create policy lf_fortschritt_eigene on public.lf_fortschritt
  for select to authenticated using (user_id = auth.uid());

-- „Fehler melden": Nach zwei Meldungen verschiedener Personen blendet die App
-- die Aufgabe automatisch aus. Kein direkter Zugriff aus dem Browser.
create table if not exists public.lf_meldungen (
  id          bigint generated always as identity primary key,
  aufgabe_id  text not null,
  melder      text not null,
  created_at  timestamptz not null default now(),
  unique (aufgabe_id, melder)
);
alter table public.lf_meldungen enable row level security;

-- Aktive Nutzer messen: Konten mit mindestens einer gelösten Aufgabe je Tag.
create or replace view public.lf_aktive_nutzer_pro_tag
with (security_invoker = true) as
  select (geloest_at at time zone 'Europe/Berlin')::date as tag,
         count(distinct user_id) as aktive_nutzer,
         count(*) as geloeste_aufgaben
  from public.lf_fortschritt
  group by 1
  order by 1 desc;
