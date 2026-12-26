// =============================================================================
// Lernflix – Schnittstelle für Konten, Profil, Fortschritt und Fehlermeldungen
//
// Ein Endpunkt, Auswahl über `action` (wie bei /api/kalender). Alle Zugriffe
// auf die Datenbank laufen hier über den Server; der Browser bekommt nie
// einen Datenbank-Schlüssel. Tabellen: supabase/lernflix_v1_schema.sql
// =============================================================================
import { NextResponse } from "next/server";
import { service, signIn, refresh, userFromToken } from "@/lib/kalender";

const ok = (data: Record<string, unknown>) => NextResponse.json(data);
const fehler = (status: number, error: string) => NextResponse.json({ error }, { status });
const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const ID = /^[a-z0-9]+-\d+-[a-z0-9]+$/;
/** Ab so vielen Meldungen verschiedener Personen wird eine Aufgabe ausgeblendet. */
const MELDUNGEN_BIS_AUSGEBLENDET = 2;

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; } catch { return fehler(400, "Ungültige Anfrage."); }
  const action = String(body.action || "");

  try {
    // --- ohne Anmeldung -----------------------------------------------------
    if (action === "versteckt") {
      const { data, error } = await service().from("lf_meldungen").select("aufgabe_id, melder");
      if (error) return ok({ ids: [] }); // Tabelle fehlt noch: nichts ausblenden
      const zaehler = new Map<string, Set<string>>();
      for (const m of data as { aufgabe_id: string; melder: string }[]) {
        if (!zaehler.has(m.aufgabe_id)) zaehler.set(m.aufgabe_id, new Set());
        zaehler.get(m.aufgabe_id)!.add(m.melder);
      }
      return ok({ ids: [...zaehler].filter(([, s]) => s.size >= MELDUNGEN_BIS_AUSGEBLENDET).map(([id]) => id) });
    }

    if (action === "melden") {
      const aufgabe_id = text(body.aufgabe_id, 60);
      if (!ID.test(aufgabe_id)) return fehler(400, "Unbekannte Aufgabe.");
      const user = body.token ? await userFromToken(String(body.token)) : null;
      const melder = user ? `konto:${user.id}` : `geraet:${text(body.melder, 60)}`;
      if (melder.length < 12) return fehler(400, "Meldung unvollständig.");
      const { error } = await service().from("lf_meldungen").upsert({ aufgabe_id, melder }, { onConflict: "aufgabe_id,melder", ignoreDuplicates: true });
      if (error) return fehler(503, "Die Meldung konnte nicht gespeichert werden.");
      return ok({ gemeldet: true });
    }

    if (action === "login" || action === "registrieren") {
      const email = text(body.email, 200).toLowerCase(), passwort = String(body.passwort || "");
      if (!/^\S+@\S+\.\S+$/.test(email) || passwort.length < 8) return fehler(400, "Bitte gib E-Mail und Passwort (mindestens 8 Zeichen) ein.");
      if (action === "registrieren") {
        const name = text(body.name, 40);
        const { data, error } = await service().auth.admin.createUser({ email, password: passwort, email_confirm: true, user_metadata: { lernflix: true, name } });
        if (error || !data.user) {
          const schon = /already|registered|exists/i.test(error?.message || "");
          return fehler(schon ? 409 : 503, schon ? "Für diese E-Mail gibt es schon ein Konto. Bitte melde dich an." : "Das Konto konnte nicht angelegt werden. Bitte versuch es später noch einmal.");
        }
        if (name) await service().from("lf_profile").upsert({ user_id: data.user.id, name }, { onConflict: "user_id" });
      }
      const s = await signIn(email, passwort);
      if (!s) return fehler(403, "E-Mail oder Passwort stimmen nicht.");
      return ok({ token: s.access_token, refresh: s.refresh_token });
    }

    if (action === "refresh") {
      const s = await refresh(String(body.refresh || ""));
      if (!s) return fehler(401, "Bitte melde dich neu an.");
      return ok({ token: s.access_token, refresh: s.refresh_token });
    }

    // --- mit Anmeldung ------------------------------------------------------
    const user = await userFromToken(String(body.token || ""));
    if (!user) return fehler(401, "Bitte melde dich neu an.");

    if (action === "laden") {
      const [p, f] = await Promise.all([
        service().from("lf_profile").select("name, bundesland, schulart, klasse").eq("user_id", user.id).maybeSingle(),
        service().from("lf_fortschritt").select("aufgabe_id, staffel, folge, versuche, erster_versuch").eq("user_id", user.id),
      ]);
      if (p.error || f.error) return fehler(503, "Der Fortschritt konnte nicht geladen werden.");
      return ok({ profil: p.data, fortschritt: f.data });
    }

    if (action === "profil") {
      const p = (body.profil || {}) as Record<string, unknown>;
      const zeile = { user_id: user.id, name: text(p.name, 40) || null, bundesland: text(p.bundesland, 40) || null, schulart: text(p.schulart, 40) || null, klasse: text(p.klasse, 4) || null, updated_at: new Date().toISOString() };
      const { error } = await service().from("lf_profile").upsert(zeile, { onConflict: "user_id" });
      if (error) return fehler(503, "Das Profil konnte nicht gespeichert werden.");
      return ok({ gespeichert: true });
    }

    if (action === "geloest") {
      const roh = Array.isArray(body.eintraege) ? (body.eintraege as Record<string, unknown>[]).slice(0, 200) : [];
      const zeilen = roh.filter((e) => ID.test(String(e.aufgabe_id))).map((e) => ({
        user_id: user.id, aufgabe_id: String(e.aufgabe_id), staffel: text(e.staffel, 40), folge: Math.max(1, Math.min(99, Number(e.folge) || 1)),
        versuche: Math.max(1, Math.min(9999, Number(e.versuche) || 1)), erster_versuch: e.erster_versuch === true,
      }));
      if (!zeilen.length) return ok({ gespeichert: 0 });
      // Schon gelöste Aufgaben bleiben, wie sie sind (erster Versuch zählt).
      const { error } = await service().from("lf_fortschritt").upsert(zeilen, { onConflict: "user_id,aufgabe_id", ignoreDuplicates: true });
      if (error) return fehler(503, "Der Fortschritt konnte nicht gespeichert werden.");
      return ok({ gespeichert: zeilen.length });
    }

    return fehler(400, "Unbekannte Aktion.");
  } catch {
    if (action === "versteckt") return ok({ ids: [] });
    return fehler(503, "Der Speicher ist gerade nicht erreichbar.");
  }
}
