// =============================================================================
// 2Count-Gutscheine – API (alle Aktionen über {action, ...})
//
// Öffentlich: „pruefen" (Status eines Codes, bei verkauften Codes dazu die
// buchbaren Termine) und „einloesen". Beide mit Rate-Limit, damit niemand
// Codes durchprobieren kann. Die Antworten verraten nie Daten einer
// bestehenden Anmeldung.
//
// Nur Kleana (Admin): Liste, als verkauft markieren, Einlösung zurücksetzen,
// Termine pflegen, neue Codes erzeugen.
//
// Die Einlösung selbst macht die Datenbank-Funktion gutschein_einloesen in
// einer Transaktion (Termin sperren, Plätze zählen, UPDATE … WHERE status =
// 'verkauft'). So gelingt von zwei gleichzeitigen Einlösungen nur eine, und
// ein Termin wird nie überbucht.
// =============================================================================
import { NextResponse, after } from "next/server";
import { createHash } from "node:crypto";
import { service, userFromToken, getProfile, profilEntfernt, sendMail, wrapMail, ADMIN_EMAIL } from "@/lib/kalender";
import { pushAnKleana } from "@/lib/push";
import {
  normalisiereCode, codeFormatOk, neueCodes, freiePlaetze, pruefeEinloesung, saeubern, html,
  datumLang, zeit, bestaetigungsText, GRUPPEN_TEXT,
  type Gutschein, type GutscheinStatus, type WorkshopTermin, type EinloeseEingabe,
} from "@/lib/gutschein-kern";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SITE = process.env.SITE_URL || "https://lernflix.lernemitanna.de";
const heuteBerlin = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });

// Rate-Limit pro IP-Adresse (als Prüfsumme gespeichert, nach einem Tag gelöscht)
const LIMIT = {
  pruefen: { max: 30, sekunden: 600 },
  einloesen: { max: 10, sekunden: 600 },
} as const;

const KEIN_CACHE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
function bad(msg: string, code = 400, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: false, error: msg, ...extra }, { status: code, headers: KEIN_CACHE });
}
function ok(data: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: true, ...data }, { headers: KEIN_CACHE });
}

const SPALTEN_T = "id,gruppe,titel,datum,beginn,ende,max_plaetze,belegt_manuell";
const SPALTEN_G = "code,status,kaeufer_name,bezahlt_am,eingeloest_am,termin_id,kind_vorname,kind_nachname,kind_alter,eltern_name,eltern_email,eltern_telefon,created_at";

const DB_FEHLT = "Die Datenbank ist noch nicht eingerichtet. Bitte einmal die Datei supabase/gutscheine_v1.sql im Supabase SQL-Editor ausführen.";

function ipSchluessel(req: Request): string {
  const ip = req.headers.get("x-real-ip")
    || (req.headers.get("x-forwarded-for") || "").split(",")[0].trim()
    || "unbekannt";
  const salz = process.env.GUTSCHEIN_SALZ || process.env.SUPABASE_SERVICE_ROLE_KEY || "lma";
  return createHash("sha256").update(`${salz}|${ip}`).digest("hex").slice(0, 32);
}

async function erlaubt(req: Request, aktion: keyof typeof LIMIT): Promise<boolean> {
  const { data, error } = await service().rpc("gutschein_versuch_erlaubt", {
    p_schluessel: ipSchluessel(req), p_aktion: aktion, p_max: LIMIT[aktion].max, p_sekunden: LIMIT[aktion].sekunden,
  });
  if (error) throw new Error(/does not exist|schema cache/i.test(error.message) ? DB_FEHLT : error.message);
  return data === true;
}

type TerminMitPlaetzen = WorkshopTermin & { eingeloest: number; frei: number };

/** Alle Termine mit eingelösten und freien Plätzen. */
async function termineMitPlaetzen(nurZukunft: boolean): Promise<TerminMitPlaetzen[]> {
  let q = service().from("workshop_termine").select(SPALTEN_T).order("datum").order("beginn");
  if (nurZukunft) q = q.gte("datum", heuteBerlin());
  const [{ data: termine, error: e1 }, { data: eingeloest, error: e2 }] = await Promise.all([
    q,
    service().from("gutscheine").select("termin_id").eq("status", "eingeloest"),
  ]);
  if (e1 || e2) throw new Error((e1 || e2)!.message);
  const zaehl = new Map<string, number>();
  for (const g of (eingeloest || []) as { termin_id: string }[]) zaehl.set(g.termin_id, (zaehl.get(g.termin_id) || 0) + 1);
  return ((termine || []) as WorkshopTermin[]).map((t) => {
    const n = zaehl.get(t.id) || 0;
    return { ...t, eingeloest: n, frei: freiePlaetze(t, n) };
  });
}

/** Für die Familie: nur buchbare Termine, nur das Nötigste. */
async function buchbareTermine() {
  return (await termineMitPlaetzen(true))
    .filter((t) => t.frei > 0)
    .map((t) => ({ id: t.id, gruppe: t.gruppe, titel: t.titel, datum: t.datum, beginn: zeit(t.beginn), ende: zeit(t.ende), frei: t.frei }));
}

function benachrichtigung(code: string, k: EinloeseEingabe, t: TerminMitPlaetzen | undefined, kaeufer: string | null) {
  const terminText = t ? `${t.titel}, ${GRUPPEN_TEXT[t.gruppe]}<br>${datumLang(t.datum)}, ${zeit(t.beginn)} bis ${zeit(t.ende)} Uhr` : "(Termin nicht gefunden)";
  return wrapMail("Gutschein eingelöst",
    `<p><b>${html(k.kindVorname)} ${html(k.kindNachname)}</b>, ${k.kindAlter} Jahre</p>
     <p style="background:#f7f5f0;border-radius:6px;padding:14px;margin:14px 0">${terminText}${t ? `<br>Danach noch frei: ${t.frei} von ${t.max_plaetze}` : ""}</p>
     <p>Eltern: <b>${html(k.elternName)}</b><br>
        E-Mail: ${html(k.elternEmail)}<br>
        Telefon: ${html(k.elternTelefon)}</p>
     <p style="color:#666;font-size:13px">Gutschein ${html(code)}${kaeufer ? `, gekauft von ${html(kaeufer)}` : ""}</p>`,
    { href: `${SITE}/gutscheine`, text: "Zur Gutschein-Übersicht" });
}

export async function POST(req: Request): Promise<Response> {
  let body: Record<string, unknown> = {};
  try { const r = await req.json(); if (r && typeof r === "object") body = r as Record<string, unknown>; } catch { /* {} */ }
  const action = String(body.action || "");
  const token = typeof body.token === "string" ? body.token : "";

  try {
    // ======================= ÖFFENTLICH =======================
    if (action === "pruefen") {
      if (!(await erlaubt(req, "pruefen"))) {
        return bad("Zu viele Versuche. Bitte warte ein paar Minuten und versuche es dann noch einmal.", 429);
      }
      const code = normalisiereCode(body.code);
      if (!codeFormatOk(code)) return ok({ status: "unbekannt" });
      const { data, error } = await service().from("gutscheine").select("status").eq("code", code).maybeSingle();
      if (error) {
        if (/does not exist|schema cache/i.test(error.message)) return bad(DB_FEHLT, 500);
        return bad("Der Gutschein konnte gerade nicht geprüft werden. Bitte versuche es gleich noch einmal.", 500);
      }
      if (!data) return ok({ status: "unbekannt" });
      const status = (data as { status: GutscheinStatus }).status;
      // Nur der Status – niemals Daten einer bestehenden Anmeldung
      if (status !== "verkauft") return ok({ status, code });
      return ok({ status, code, termine: await buchbareTermine() });
    }

    if (action === "einloesen") {
      if (!(await erlaubt(req, "einloesen"))) {
        return bad("Zu viele Versuche. Bitte warte ein paar Minuten und versuche es dann noch einmal.", 429);
      }
      const code = normalisiereCode(body.code);
      // Unsichtbares Feld: echte Menschen lassen es leer, einfache Bots füllen es aus.
      if (saeubern(body.website, 50)) return bad("Das hat leider nicht geklappt.", 400);
      if (!codeFormatOk(code)) return ok({ ergebnis: "unbekannt", status: "unbekannt" });
      const p = pruefeEinloesung(body);
      if (!p.ok) return bad(p.fehler);
      const d = p.daten;

      const { data: ergebnis, error } = await service().rpc("gutschein_einloesen", {
        p_code: code, p_termin: d.terminId,
        p_kind_vorname: d.kindVorname, p_kind_nachname: d.kindNachname, p_kind_alter: d.kindAlter,
        p_eltern_name: d.elternName, p_eltern_email: d.elternEmail, p_eltern_telefon: d.elternTelefon,
      });
      if (error) {
        console.error("[gutschein] einloesen:", error.message);
        return bad("Die Anmeldung konnte gerade nicht gespeichert werden. Dein Gutschein ist weiterhin gültig. Bitte versuche es noch einmal.", 500);
      }

      switch (String(ergebnis)) {
        case "ok": {
          const termine = await termineMitPlaetzen(false);
          const t = termine.find((x) => x.id === d.terminId);
          const { data: g } = await service().from("gutscheine").select("kaeufer_name").eq("code", code).maybeSingle();
          const kaeufer = (g as { kaeufer_name: string | null } | null)?.kaeufer_name ?? null;
          after(async () => {
            const r = await sendMail(ADMIN_EMAIL,
              `Gutschein eingelöst: ${d.kindVorname} ${d.kindNachname}${t ? `, ${t.titel} am ${datumLang(t.datum)}` : ""}`,
              benachrichtigung(code, d, t, kaeufer), d.elternEmail);
            if (!r.ok) console.error("[gutschein] Mail an Kleana fehlgeschlagen:", r.error);
          });
          after(async () => {
            await pushAnKleana("Gutschein eingelöst", `${d.kindVorname} ${d.kindNachname}${t ? `, ${t.titel} (${datumLang(t.datum)})` : ""}`, `gutschein-${code}`);
          });
          return ok({
            ergebnis: "ok",
            vorname: d.kindVorname,
            termin: t ? { titel: t.titel, gruppe: t.gruppe, datum: t.datum, beginn: zeit(t.beginn), ende: zeit(t.ende) } : null,
            bestaetigung: t ? bestaetigungsText(d.kindVorname, t) : `Geschafft. Der Platz für ${d.kindVorname} ist reserviert.`,
          });
        }
        case "termin_voll":
        case "termin_vorbei":
        case "termin_unbekannt":
          // Gutschein bleibt gültig – Familie wählt einen anderen Termin.
          return bad(
            ergebnis === "termin_voll"
              ? "Dieser Termin ist leider gerade voll geworden. Dein Gutschein ist weiterhin gültig. Bitte wähle einen anderen Termin."
              : "Diesen Termin kann man leider nicht mehr buchen. Dein Gutschein ist weiterhin gültig. Bitte wähle einen anderen Termin.",
            409, { ergebnis, termine: await buchbareTermine() });
        case "schon_eingeloest":
          return ok({ ergebnis: "schon_eingeloest", status: "eingeloest" });
        case "nicht_aktiviert":
          return ok({ ergebnis: "nicht_aktiviert", status: "frei" });
        default:
          return ok({ ergebnis: "unbekannt", status: "unbekannt" });
      }
    }

    // ======================= NUR KLEANA =======================
    if (!token) return bad("Bitte einloggen.", 401);
    const user = await userFromToken(token);
    if (!user) return bad("Bitte einloggen.", 401);
    const prof = await getProfile(user.id);
    if (!prof || profilEntfernt(prof) || prof.role !== "admin") return bad("Nur Kleana darf das.", 403);
    const sb = service();

    if (action === "liste") {
      const { data, error } = await sb.from("gutscheine").select(SPALTEN_G).order("created_at").order("code");
      if (error) {
        if (/does not exist|schema cache/i.test(error.message)) return bad(DB_FEHLT, 500);
        return bad("Laden fehlgeschlagen: " + error.message, 500);
      }
      return ok({ gutscheine: (data || []) as Gutschein[], termine: await termineMitPlaetzen(false), heute: heuteBerlin() });
    }

    if (action === "verkaufen") {
      const code = normalisiereCode(body.code);
      const kaeufer = saeubern(body.kaeuferName, 100);
      const bezahltAm = saeubern(body.bezahltAm, 10);
      if (kaeufer.length < 2) return bad("Bitte den Namen des Käufers eintragen.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(bezahltAm)) return bad("Bitte das Bezahldatum eintragen.");
      const { data, error } = await sb.from("gutscheine")
        .update({ status: "verkauft", kaeufer_name: kaeufer, bezahlt_am: bezahltAm })
        .eq("code", code).eq("status", "frei").select("code");
      if (error) return bad("Speichern fehlgeschlagen: " + error.message);
      if (!data?.length) return bad("Dieser Gutschein ist nicht (mehr) frei. Bitte die Liste neu laden.");
      return ok();
    }

    if (action === "verkaufZuruecknehmen") {
      const code = normalisiereCode(body.code);
      const { data, error } = await sb.from("gutscheine")
        .update({ status: "frei", kaeufer_name: null, bezahlt_am: null })
        .eq("code", code).eq("status", "verkauft").select("code");
      if (error) return bad("Speichern fehlgeschlagen: " + error.message);
      if (!data?.length) return bad("Nur verkaufte, noch nicht eingelöste Gutscheine lassen sich zurücknehmen.");
      return ok();
    }

    if (action === "zuruecksetzen") {
      // Für Umbuchungen: Gutschein wieder einlösbar, Platz frei, Daten von
      // Kind und Eltern gelöscht (die Familie meldet sich neu an).
      const code = normalisiereCode(body.code);
      const { data, error } = await sb.from("gutscheine")
        .update({
          status: "verkauft", eingeloest_am: null, termin_id: null,
          kind_vorname: null, kind_nachname: null, kind_alter: null,
          eltern_name: null, eltern_email: null, eltern_telefon: null,
        })
        .eq("code", code).eq("status", "eingeloest").select("code");
      if (error) return bad("Speichern fehlgeschlagen: " + error.message);
      if (!data?.length) return bad("Dieser Gutschein ist nicht eingelöst. Bitte die Liste neu laden.");
      return ok();
    }

    if (action === "terminSpeichern") {
      const id = saeubern(body.id, 40);
      const max = Number(body.maxPlaetze);
      const manuell = Number(body.belegtManuell);
      if (!Number.isInteger(max) || max < 0 || max > 100) return bad("Maximale Plätze: bitte eine Zahl von 0 bis 100.");
      if (!Number.isInteger(manuell) || manuell < 0 || manuell > max) return bad("Ohne Gutschein vergeben: bitte eine Zahl von 0 bis zur Platzzahl.");
      const { data, error } = await sb.from("workshop_termine")
        .update({ max_plaetze: max, belegt_manuell: manuell }).eq("id", id).select("id");
      if (error) return bad("Speichern fehlgeschlagen: " + error.message);
      if (!data?.length) return bad("Termin nicht gefunden.", 404);
      return ok();
    }

    if (action === "codesErzeugen") {
      const anzahl = Number(body.anzahl);
      if (!Number.isInteger(anzahl) || anzahl < 1 || anzahl > 200) return bad("Bitte eine Anzahl von 1 bis 200 angeben.");
      const { data: alt, error: e1 } = await sb.from("gutscheine").select("code");
      if (e1) return bad("Laden fehlgeschlagen: " + e1.message, 500);
      const codes = neueCodes(anzahl, ((alt || []) as { code: string }[]).map((g) => g.code));
      // ignoreDuplicates: falls zwischen Laden und Speichern doch ein gleicher
      // Code entstanden wäre, bleibt der alte unverändert.
      const { data, error } = await sb.from("gutscheine")
        .upsert(codes.map((code) => ({ code, status: "frei" })), { onConflict: "code", ignoreDuplicates: true })
        .select("code");
      if (error) return bad("Speichern fehlgeschlagen: " + error.message);
      return ok({ codes: ((data || []) as { code: string }[]).map((g) => g.code) });
    }

    return bad("Unbekannte Aktion.");
  } catch (e) {
    console.error("[gutschein]", e);
    const msg = (e as Error).message === DB_FEHLT ? DB_FEHLT : "Da ist etwas schiefgelaufen. Bitte versuche es noch einmal.";
    return bad(msg, 500);
  }
}
