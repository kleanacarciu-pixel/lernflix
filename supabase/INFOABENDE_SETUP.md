# Info-Abende – Einrichtung

1. **Datenbank:** Supabase → **SQL Editor** → Inhalt von `supabase/infoabende_v1.sql` einfügen → **Run**.
   Legt zwei neue Tabellen an und den ersten Abend (21.01.2027) als **Entwurf**.
   Bestehende Tabellen (Kalender, Verträge, Zahlungen) werden nicht verändert. Mehrfach ausführbar.
2. **Verwalten:** `https://lernflix.lernemitanna.de/veranstaltungen` (oder Kachel „Info-Abende“ unter `/admin`).
   Gleiche Anmeldung wie im Kalender.
3. **Link zum Teilen:** `https://lernflix.lernemitanna.de/abend/<link-name>`,
   z. B. `/abend/uebertritt-mathe-2027-01`. Entwürfe sieht nur Kleana (eingeloggt).

Keine neuen Umgebungsvariablen nötig: E-Mails laufen über das vorhandene Resend (`RESEND_API_KEY`),
Push-Nachrichten über die vorhandenen Erinnerungen.
