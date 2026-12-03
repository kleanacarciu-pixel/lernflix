-- =============================================================================
-- Lerne mit Anna – Info-Abende, Teil 2: Zugriff zusätzlich absichern
--                  + ersten Abend (wieder) anlegen
--
-- So gehst du vor:
--   1. supabase.com öffnen → links "SQL Editor"
--   2. Diese ganze Datei hineinkopieren und unten rechts auf "Run" klicken
--   3. Unten erscheint eine kleine Tabelle mit deinen Info-Abenden
--
-- Darf mehrmals laufen. Bestehende Anmeldungen bleiben erhalten.
-- Voraussetzung: infoabende_v1.sql wurde schon einmal ausgeführt.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1) Direktzugriff von außen sperren
--    Die Seiten lesen und schreiben NUR über den Server (/api/veranstaltungen),
--    der vorher prüft, ob Kleana als Admin eingeloggt ist. Die öffentlichen
--    Supabase-Rollen (anon = nicht eingeloggt, authenticated = irgendein
--    eingeloggter Schüler) bekommen deshalb gar keine Rechte auf die Tabellen –
--    zusätzlich zu den RLS-Regeln aus Teil 1, die schon nur Admins erlauben.
-- ---------------------------------------------------------------------------
revoke all on table public.veranstaltungen           from anon, authenticated;
revoke all on table public.veranstaltung_anmeldungen from anon, authenticated;

alter table public.veranstaltungen           enable row level security;
alter table public.veranstaltung_anmeldungen enable row level security;

-- Hilfsfunktion für Handynummern ebenfalls nur für den Server
revoke all on function public.veranstaltung_handy_norm(text) from public;
revoke all on function public.veranstaltung_handy_norm(text) from anon, authenticated;
grant execute on function public.veranstaltung_handy_norm(text) to service_role;

-- Anmelde-Funktion: nur der Server (wie in Teil 1, hier zur Sicherheit erneut)
revoke all on function public.veranstaltung_anmelden(uuid,text,int,text,text,text,text,boolean,text,text) from public;
revoke all on function public.veranstaltung_anmelden(uuid,text,int,text,text,text,text,boolean,text,text) from anon, authenticated;
grant execute on function public.veranstaltung_anmelden(uuid,text,int,text,text,text,text,boolean,text,text) to service_role;

-- ---------------------------------------------------------------------------
-- 2) Ersten Abend als ENTWURF anlegen (falls er fehlt)
--    Gibt es ihn schon, wird nichts verändert.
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

-- ---------------------------------------------------------------------------
-- 3) Zur Kontrolle: alle Info-Abende anzeigen
-- ---------------------------------------------------------------------------
select titel, datum, beginn, max_plaetze, status,
       'https://lernflix.lernemitanna.de/abend/' || slug as link
  from public.veranstaltungen
 order by datum;
