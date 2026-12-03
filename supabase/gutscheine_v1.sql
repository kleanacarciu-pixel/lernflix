-- =============================================================================
-- Lerne mit Anna – 2Count-Gutscheine: Workshop-Termine und Einlösung
--
-- So gehst du vor:
--   1. supabase.com öffnen und einloggen
--   2. Links im Menü auf "SQL Editor" klicken
--   3. Diese ganze Datei hineinkopieren (Strg+A, Strg+C, Strg+V)
--   4. Unten rechts auf "Run" klicken. Unten erscheint eine kleine Tabelle
--      mit den Workshop-Terminen und der Zahl der Gutscheine.
--
-- Die Datei darf mehrmals laufen, ohne dass etwas kaputtgeht. Bestehende
-- Tabellen (Kalender, Verträge, Info-Abende …) werden NICHT angefasst, und
-- schon vorhandene Gutscheine und Termine bleiben, wie sie sind.
--
-- Inhalt:
--   1) workshop_termine          – die Samstags-Workshops (Kids / Teens)
--   2) gutscheine                – ein Code pro gedrucktem Gutschein
--   3) gutschein_versuche        – Bremse gegen das Durchprobieren von Codes
--   4) gutschein_einloesen(...)  – Einlösung in EINER Transaktion
--   5) gutschein_versuch_erlaubt – das Rate-Limit
--   6) Zugriffsschutz (RLS, keine Rechte für anon/authenticated)
--   7) Startdaten: 5 Termine, 20 gedruckte Codes (Status „frei")
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1) WORKSHOP-TERMINE
--    Freie Plätze = max_plaetze − belegt_manuell − eingelöste Gutscheine
--    belegt_manuell: Plätze, die Kleana ohne Gutschein vergeben hat.
-- ---------------------------------------------------------------------------
create table if not exists public.workshop_termine (
  id              uuid primary key default gen_random_uuid(),
  gruppe          text not null check (gruppe in ('kids','teens')),
  titel           text not null,
  datum           date not null,
  beginn          time not null default '10:00',
  ende            time not null default '12:30',
  max_plaetze     int  not null default 6 check (max_plaetze between 0 and 100),
  belegt_manuell  int  not null default 0 check (belegt_manuell >= 0),
  created_at      timestamptz not null default now(),
  unique (gruppe, datum, beginn)
);

-- ---------------------------------------------------------------------------
-- 2) GUTSCHEINE
--    Nur „verkauft" ist einlösbar. Daten zu Kind und Eltern gibt es nur bei
--    „eingeloest" – wird eine Einlösung zurückgesetzt, verschwinden sie.
-- ---------------------------------------------------------------------------
create table if not exists public.gutscheine (
  code            text primary key check (code ~ '^2C-[ABCDEFGHJKLMNPQRTUVWXY346789]{4}-[ABCDEFGHJKLMNPQRTUVWXY346789]{3}$'),
  status          text not null default 'frei' check (status in ('frei','verkauft','eingeloest')),
  kaeufer_name    text,
  bezahlt_am      date,
  eingeloest_am   timestamptz,
  termin_id       uuid references public.workshop_termine(id) on delete restrict,
  kind_vorname    text,
  kind_nachname   text,
  kind_alter      int check (kind_alter between 5 and 18),
  eltern_name     text,
  eltern_email    text,
  eltern_telefon  text,
  created_at      timestamptz not null default now(),
  -- eingelöst ⇒ Termin, Zeitpunkt und Anmeldedaten sind da
  constraint gutscheine_eingeloest_vollstaendig check (
    status <> 'eingeloest' or (
      termin_id is not null and eingeloest_am is not null and kind_vorname is not null
      and kind_nachname is not null and kind_alter is not null and eltern_name is not null
      and eltern_email is not null and eltern_telefon is not null)),
  -- nicht eingelöst ⇒ keine Daten von Kind oder Eltern gespeichert
  constraint gutscheine_sonst_keine_kinderdaten check (
    status = 'eingeloest' or (
      termin_id is null and eingeloest_am is null and kind_vorname is null
      and kind_nachname is null and kind_alter is null and eltern_name is null
      and eltern_email is null and eltern_telefon is null))
);
create index if not exists gutscheine_by_termin on public.gutscheine (termin_id) where status = 'eingeloest';

-- ---------------------------------------------------------------------------
-- 3) VERSUCHE (Rate-Limit)
--    schluessel = Prüfsumme der IP-Adresse (nicht die IP selbst). Einträge
--    werden nach einem Tag automatisch gelöscht.
-- ---------------------------------------------------------------------------
create table if not exists public.gutschein_versuche (
  id          bigint generated always as identity primary key,
  schluessel  text not null,
  aktion      text not null,
  zeit        timestamptz not null default now()
);
create index if not exists gutschein_versuche_suche on public.gutschein_versuche (schluessel, aktion, zeit);

-- ---------------------------------------------------------------------------
-- 4) EINLÖSEN – atomar
--    a) Termin sperren (FOR UPDATE): Zwei Einlösungen für denselben Termin
--       laufen nacheinander, die zweite zählt die Plätze neu.
--    b) UPDATE … WHERE code = … AND status = 'verkauft': Nur EINE von zwei
--       gleichzeitigen Einlösungen desselben Codes ändert eine Zeile.
--    c) Erfolg nur, wenn genau eine Zeile geändert wurde.
--    Ist der Termin voll, bleibt der Gutschein unverändert gültig.
--
--    Antworten: ok, unbekannt, nicht_aktiviert, schon_eingeloest,
--               termin_unbekannt, termin_vorbei, termin_voll
-- ---------------------------------------------------------------------------
create or replace function public.gutschein_einloesen(
  p_code text, p_termin uuid,
  p_kind_vorname text, p_kind_nachname text, p_kind_alter int,
  p_eltern_name text, p_eltern_email text, p_eltern_telefon text
) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_status     text;
  v_termin     public.workshop_termine%rowtype;
  v_eingeloest int;
  v_geaendert  int;
begin
  -- Vorab: klare Antwort für unbekannte, nicht aktivierte, schon eingelöste Codes
  select g.status into v_status from public.gutscheine g where g.code = p_code;
  if not found then return 'unbekannt'; end if;
  if v_status = 'frei' then return 'nicht_aktiviert'; end if;
  if v_status = 'eingeloest' then return 'schon_eingeloest'; end if;

  -- a) Termin sperren und freie Plätze zählen
  select * into v_termin from public.workshop_termine t where t.id = p_termin for update;
  if not found then return 'termin_unbekannt'; end if;
  if v_termin.datum < (now() at time zone 'Europe/Berlin')::date then return 'termin_vorbei'; end if;

  select count(*) into v_eingeloest from public.gutscheine g
   where g.termin_id = p_termin and g.status = 'eingeloest';
  if v_termin.max_plaetze - v_termin.belegt_manuell - v_eingeloest <= 0 then
    return 'termin_voll';
  end if;

  -- b) Gutschein nur einlösen, wenn er (noch) verkauft ist
  update public.gutscheine g
     set status = 'eingeloest', eingeloest_am = now(), termin_id = p_termin,
         kind_vorname = p_kind_vorname, kind_nachname = p_kind_nachname, kind_alter = p_kind_alter,
         eltern_name = p_eltern_name, eltern_email = p_eltern_email, eltern_telefon = p_eltern_telefon
   where g.code = p_code and g.status = 'verkauft';
  get diagnostics v_geaendert = row_count;

  -- c) genau eine Zeile = Erfolg
  if v_geaendert = 1 then return 'ok'; end if;

  -- Jemand war schneller (oder Kleana hat den Status gerade geändert)
  select g.status into v_status from public.gutscheine g where g.code = p_code;
  return case v_status
    when 'eingeloest' then 'schon_eingeloest'
    when 'frei' then 'nicht_aktiviert'
    else 'unbekannt' end;
end $$;

-- ---------------------------------------------------------------------------
-- 5) RATE-LIMIT
--    Gibt true zurück und zählt den Versuch, solange in den letzten
--    p_sekunden weniger als p_max Versuche dieser Art kamen.
-- ---------------------------------------------------------------------------
create or replace function public.gutschein_versuch_erlaubt(
  p_schluessel text, p_aktion text, p_max int, p_sekunden int
) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_anzahl int;
begin
  delete from public.gutschein_versuche v where v.zeit < now() - interval '1 day';
  select count(*) into v_anzahl from public.gutschein_versuche v
   where v.schluessel = p_schluessel and v.aktion = p_aktion
     and v.zeit > now() - make_interval(secs => p_sekunden);
  if v_anzahl >= p_max then return false; end if;
  insert into public.gutschein_versuche (schluessel, aktion) values (p_schluessel, p_aktion);
  return true;
end $$;

-- ---------------------------------------------------------------------------
-- 6) ZUGRIFFSSCHUTZ
--    Lesen und Schreiben NUR über den Server (/api/gutschein, Service-Role).
--    Die öffentlichen Rollen bekommen gar keine Rechte; RLS lässt zusätzlich
--    höchstens Kleana (Admin) herein.
-- ---------------------------------------------------------------------------
alter table public.workshop_termine   enable row level security;
alter table public.gutscheine         enable row level security;
alter table public.gutschein_versuche enable row level security;

revoke all on table public.workshop_termine   from anon, authenticated;
revoke all on table public.gutscheine         from anon, authenticated;
revoke all on table public.gutschein_versuche from anon, authenticated;

drop policy if exists workshop_termine_admin on public.workshop_termine;
create policy workshop_termine_admin on public.workshop_termine
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists gutscheine_admin on public.gutscheine;
create policy gutscheine_admin on public.gutscheine
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists gutschein_versuche_admin on public.gutschein_versuche;
create policy gutschein_versuche_admin on public.gutschein_versuche
  for all using (public.is_admin()) with check (public.is_admin());

revoke all on function public.gutschein_einloesen(text,uuid,text,text,int,text,text,text) from public;
revoke all on function public.gutschein_einloesen(text,uuid,text,text,int,text,text,text) from anon, authenticated;
grant execute on function public.gutschein_einloesen(text,uuid,text,text,int,text,text,text) to service_role;

revoke all on function public.gutschein_versuch_erlaubt(text,text,int,int) from public;
revoke all on function public.gutschein_versuch_erlaubt(text,text,int,int) from anon, authenticated;
grant execute on function public.gutschein_versuch_erlaubt(text,text,int,int) to service_role;

-- ---------------------------------------------------------------------------
-- 7) STARTDATEN
--    Termine: jeweils Samstag 10:00 bis 12:30 Uhr, 6 Plätze.
--    Codes: die 20 GEDRUCKTEN Codes – nicht verändern. Alle zunächst „frei";
--    Kleana markiert sie in der Verwaltung als verkauft.
-- ---------------------------------------------------------------------------
insert into public.workshop_termine (gruppe, titel, datum, beginn, ende, max_plaetze) values
  ('kids',  'Stufe 1 Entdecker',      '2027-01-16', '10:00', '12:30', 6),
  ('kids',  'Stufe 2 Sammler',        '2027-01-30', '10:00', '12:30', 6),
  ('kids',  'Stufe 3 Schnellrechner', '2027-02-27', '10:00', '12:30', 6),
  ('teens', 'Teil 1',                 '2027-01-23', '10:00', '12:30', 6),
  ('teens', 'Teil 2',                 '2027-02-20', '10:00', '12:30', 6)
on conflict (gruppe, datum, beginn) do nothing;

insert into public.gutscheine (code, status) values
  ('2C-EBFK-JKC', 'frei'), ('2C-UME9-CXU', 'frei'), ('2C-PQ34-YE4', 'frei'), ('2C-PKFU-JUQ', 'frei'),
  ('2C-TEXN-BN6', 'frei'), ('2C-TQBQ-AVQ', 'frei'), ('2C-FKK7-VJJ', 'frei'), ('2C-9LJP-CD9', 'frei'),
  ('2C-PFD4-K6C', 'frei'), ('2C-WLFK-4K6', 'frei'), ('2C-WQWB-CV8', 'frei'), ('2C-ARPD-CXA', 'frei'),
  ('2C-HVNR-7EH', 'frei'), ('2C-PNWW-FR3', 'frei'), ('2C-4KTG-CFB', 'frei'), ('2C-UEFY-L4G', 'frei'),
  ('2C-K83G-G64', 'frei'), ('2C-VDFA-VEL', 'frei'), ('2C-8GLJ-WU9', 'frei'), ('2C-N39T-PRL', 'frei')
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- Zur Kontrolle: Termine mit freien Plätzen und Zahl der Gutscheine
-- ---------------------------------------------------------------------------
select t.gruppe, t.titel, t.datum, t.max_plaetze, t.belegt_manuell,
       t.max_plaetze - t.belegt_manuell
         - (select count(*) from public.gutscheine g where g.termin_id = t.id and g.status = 'eingeloest') as frei,
       (select count(*) from public.gutscheine) as gutscheine_gesamt
  from public.workshop_termine t
 order by t.datum;
