# 2Count-Gutscheine – Einrichtung

1. **Datenbank:** Supabase → **SQL Editor** → Inhalt von `supabase/gutscheine_v1.sql` einfügen → **Run**.
   Legt drei neue Tabellen an, die 5 Workshop-Termine (Jan./Feb. 2027) und die 20 gedruckten Codes
   (alle mit Status **frei**). Bestehende Tabellen werden nicht verändert. Mehrfach ausführbar.
2. **Verwalten:** `https://lernflix.lernemitanna.de/gutscheine` (oder Kachel „Gutscheine“ unter `/admin`).
   Gleiche Anmeldung wie im Kalender. Dort jeden verkauften Gutschein **als verkauft markieren**
   (Käufer und Bezahldatum). Erst dann lässt er sich einlösen.
3. **Link auf dem Gutschein:** `https://lernemitanna.de/gutschein/<CODE>`.
   Die Website (`lernemitanna-theme/preview/vercel.json`) leitet diesen Pfad an
   `https://lernflix.lernemitanna.de/gutschein/<CODE>` weiter. Das gilt mit und ohne `www`,
   weil `lernemitanna.de` ohnehin auf `www.lernemitanna.de` umleitet.

Keine neuen Umgebungsvariablen nötig: Die Benachrichtigung an Kleana läuft über das vorhandene
Resend (`RESEND_API_KEY`), Push-Nachrichten über die vorhandenen Erinnerungen.
Optional: `GUTSCHEIN_SALZ` (beliebiger geheimer Text) für die Prüfsumme der IP-Adresse beim Rate-Limit;
ohne die Variable wird der Service-Role-Key dafür benutzt.

## Prüfen

- `npm test` – Regeln, SQL-Schutz, Weiterleitung
- `bash werkzeuge/gutschein-db-test.sh` – die SQL-Datei gegen ein echtes Postgres, inklusive
  gleichzeitiger Einlösungen (braucht `postgresql-16` lokal)
