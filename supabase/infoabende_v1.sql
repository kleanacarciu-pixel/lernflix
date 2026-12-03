-- =============================================================================
-- Lerne mit Anna – Info-Abende für Eltern (kostenlos, begrenzte Plätze)
--
-- So gehst du vor:
--   1. supabase.com öffnen und einloggen
--   2. Links im Menü auf "SQL Editor" klicken
--   3. Diese ganze Datei hineinkopieren (Strg+A, Strg+C, Strg+V)
--   4. Unten rechts auf "Run" klicken – am Ende muss "Success" stehen
--
-- Die Datei darf mehrmals laufen, ohne dass etwas kaputtgeht. Bestehende
-- Tabellen (Kalender, Verträge, Zahlungen …) werden NICHT angefasst.
--
-- Inhalt:
--   1) veranstaltungen              – die Abende (wiederverwendbar)
--   2) veranstaltung_anmeldungen    – wer sich angemeldet hat
--   3) veranstaltung_anmelden(...)  – vergibt Plätze ohne Doppelvergabe
--   4) Zugriffsschutz (RLS)
--   5) der erste Abend am 21.01.2027 als Entwurf
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1) VERANSTALTUNGEN
--    slug = der Teil hinter /abend/ im Link zum Teilen
-- ---------------------------------------------------------------------------
create table if not exists public.veranstaltungen (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,79}$'),
  titel        text not null,
  untertitel   text,
  datum        date not null,
  beginn       time not null,
  ende         time,
  einlass      time,
  ort          text not null,
  max_plaetze  int  not null default 12 check (max_plaetze >= 0 and max_plaetze <= 500),
  status       text not null default 'entwurf'
               check (status in ('entwurf','veroeffentlicht','beendet')),
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2) ANMELDUNGEN
--    status: angemeldet / warteliste / abgesagt
--    herkunft: 'online' (Formular) oder 'admin' (von Kleana eingetragen)
-- ---------------------------------------------------------------------------
create table if not exists public.veranstaltung_anmeldungen (
  id                uuid primary key default gen_random_uuid(),
  veranstaltung_id  uuid not null references public.veranstaltungen(id) on delete cascade,
  name              text not null,
  klasse            int  check (klasse between 1 and 13),
  schule            text,
  handy             text not null,
  email             text,
  quelle            text check (quelle in
                      ('WhatsApp','Schule/Elternbeirat','Flyer','Google','nebenan.de','Empfehlung','Sonstiges')),
  einwilligung_am   timestamptz,
  status            text not null default 'angemeldet'
                    check (status in ('angemeldet','warteliste','abgesagt')),
  war_da            boolean not null default false,
  probestunde       boolean not null default false,
  notiz             text,
  herkunft          text not null default 'online' check (herkunft in ('online','admin')),
  created_at        timestamptz not null default now()
);
create index if not exists veranstaltung_anmeldungen_by_event
  on public.veranstaltung_anmeldungen (veranstaltung_id, created_at);

-- ---------------------------------------------------------------------------
-- 3) ANMELDEN – Platzvergabe ohne Doppelvergabe
--    Die Zeile der Veranstaltung wird gesperrt (FOR UPDATE). Kommen zwei
--    Anmeldungen gleichzeitig, wartet die zweite, bis die erste fertig ist,
--    und zählt dann neu. So kann der letzte Platz nie doppelt vergeben werden.
--    Ist dieselbe Handynummer schon (nicht abgesagt) angemeldet, wird keine
--    zweite Zeile angelegt, sondern die bestehende zurückgegeben.
-- ---------------------------------------------------------------------------
-- Handynummer vergleichbar machen: „0176 …", „+49 176 …" und „0049 176 …"
-- ergeben dieselbe Ziffernfolge (wie handyInternational in lib/veranstaltung-kern.ts).
create or replace function public.veranstaltung_handy_norm(p text) returns text
language sql immutable set search_path = public as $$
  select case
    when btrim(coalesce(p, '')) like '+%' then d
    when d like '00%' then substr(d, 3)
    when d like '0%'  then '49' || substr(d, 2)
    else d
  end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x
$$;

create or replace function public.veranstaltung_anmelden(
  p_veranstaltung uuid,
  p_name text, p_klasse int, p_schule text, p_handy text, p_email text,
  p_quelle text, p_einwilligung boolean, p_herkunft text, p_notiz text
) returns table (anmeldung_id uuid, status text, wartelisten_platz int, schon_angemeldet boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_max int;
  v_belegt int;
  v_status text;
  v_id uuid;
  v_ziffern text := public.veranstaltung_handy_norm(p_handy);
  v_alt record;
begin
  select v.max_plaetze into v_max from public.veranstaltungen v
   where v.id = p_veranstaltung for update;
  if not found then raise exception 'Veranstaltung nicht gefunden'; end if;

  select a.id, a.status, a.created_at into v_alt
    from public.veranstaltung_anmeldungen a
   where a.veranstaltung_id = p_veranstaltung and a.status <> 'abgesagt'
     and length(v_ziffern) >= 6
     and public.veranstaltung_handy_norm(a.handy) = v_ziffern
   order by a.created_at limit 1;
  if found then
    return query select v_alt.id, v_alt.status,
      case when v_alt.status = 'warteliste' then (
        select count(*)::int from public.veranstaltung_anmeldungen w
         where w.veranstaltung_id = p_veranstaltung and w.status = 'warteliste'
           and w.created_at <= v_alt.created_at) else null end,
      true;
    return;
  end if;

  -- Wer schon auf der Warteliste steht, hat Vorrang: Wird durch eine Absage
  -- ein Platz frei, lässt Kleana per Klick nachrücken – eine neue Anmeldung
  -- darf nicht an der Warteliste vorbeiziehen. Deshalb zählt die Warteliste
  -- hier mit.
  select count(*) into v_belegt from public.veranstaltung_anmeldungen a
   where a.veranstaltung_id = p_veranstaltung and a.status in ('angemeldet','warteliste');
  v_status := case when v_belegt < v_max then 'angemeldet' else 'warteliste' end;

  insert into public.veranstaltung_anmeldungen
    (veranstaltung_id, name, klasse, schule, handy, email, quelle,
     einwilligung_am, status, herkunft, notiz)
  values
    (p_veranstaltung, p_name, p_klasse, p_schule, p_handy, nullif(p_email, ''), nullif(p_quelle, ''),
     case when p_einwilligung then now() else null end, v_status,
     coalesce(p_herkunft, 'online'), nullif(p_notiz, ''))
  returning id into v_id;

  return query select v_id, v_status,
    case when v_status = 'warteliste' then (
      select count(*)::int from public.veranstaltung_anmeldungen w
       where w.veranstaltung_id = p_veranstaltung and w.status = 'warteliste') else null end,
    false;
end $$;

-- Nur der Server (Service-Role) darf die Funktion aufrufen – niemand direkt
-- aus dem Browser.
revoke all on function public.veranstaltung_anmelden(uuid,text,int,text,text,text,text,boolean,text,text) from public;
revoke all on function public.veranstaltung_anmelden(uuid,text,int,text,text,text,text,boolean,text,text) from anon, authenticated;
grant execute on function public.veranstaltung_anmelden(uuid,text,int,text,text,text,text,boolean,text,text) to service_role;

-- ---------------------------------------------------------------------------
-- 4) ZUGRIFFSSCHUTZ
--    Die Seiten greifen nur über die Server-Schnittstelle (/api/veranstaltungen)
--    zu. Direkt lesen darf nur Kleana (Admin).
-- ---------------------------------------------------------------------------
alter table public.veranstaltungen           enable row level security;
alter table public.veranstaltung_anmeldungen enable row level security;

drop policy if exists veranstaltungen_admin on public.veranstaltungen;
create policy veranstaltungen_admin on public.veranstaltungen
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists veranstaltung_anmeldungen_admin on public.veranstaltung_anmeldungen;
create policy veranstaltung_anmeldungen_admin on public.veranstaltung_anmeldungen
  for all using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- 5) ERSTER ABEND – als ENTWURF (Kleana veröffentlicht selbst)
-- ---------------------------------------------------------------------------
insert into public.veranstaltungen
  (slug, titel, untertitel, datum, beginn, ende, einlass, ort, max_plaetze, status)
values
  ('uebertritt-mathe-2027-01',
   'Übertritt 4. Klasse: Was zählt wirklich im Mathe-Teil?',
   'Für Eltern von Kindern in der 3. und 4. Klasse',
   '2027-01-21', '19:00', '20:15', '18:45',
   'Stefan-George-Ring 24, 81929 München, Konferenzraum',
   12, 'entwurf')
on conflict (slug) do nothing;
