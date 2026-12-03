// =============================================================================
// Info-Abende – API (alle Aktionen über {action, ...})
//
// Öffentlich: „oeffentlich" (Daten eines Abends) und „anmelden".
// Nur Kleana (Admin): alles andere.
//
// Völlig getrennt vom Terminkalender: eigene Tabellen, keine Zahlung, kein
// Stripe. Plätze vergibt die Datenbank-Funktion veranstaltung_anmelden, die
// den Abend sperrt – so geht der letzte Platz nie doppelt weg.
// =============================================================================
import { NextResponse, after } from "next/server";
import { service, userFromToken, getProfile, profilEntfernt, sendMail, mailZustellenOderMelden, wrapMail, ADMIN_EMAIL } from "@/lib/kalender";
import { pushAnKleana } from "@/lib/push";
import {
  pruefeAnmeldung, pruefeVeranstaltung, saeubern, html, datumLang, uhrzeitText, zeit, istVorbei,
  ANMELDE_STATUS, WHATSAPP_ANNA, type Veranstaltung, type Anmeldung,
} from "@/lib/veranstaltung-kern";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function bad(msg: string, code = 400) { return NextResponse.json({ ok: false, error: msg }, { status: code }); }
function ok(data: Record<string, unknown> = {}) { return NextResponse.json({ ok: true, ...data }); }

const SITE = process.env.SITE_URL || "https://lernflix.lernemitanna.de";
const heuteBerlin = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });

const SPALTEN_V = "id,slug,titel,untertitel,datum,beginn,ende,einlass,ort,max_plaetze,status,created_at";

async function istAdmin(token: string): Promise<boolean> {
  if (!token) return false;
  const user = await userFromToken(token);
  if (!user) return false;
  const prof = await getProfile(user.id);
  return !!prof && !profilEntfernt(prof) && prof.role === "admin";
}

/**
 * Für die öffentliche Anzeige „noch X Plätze frei": Angemeldete UND Wartende
 * zählen – solange jemand wartet, rückt er zuerst nach (gleiche Regel wie in
 * der Datenbank-Funktion veranstaltung_anmelden).
 */
async function belegtVon(id: string): Promise<number> {
  const { count } = await service().from("veranstaltung_anmeldungen")
    .select("id", { count: "exact", head: true })
    .eq("veranstaltung_id", id).in("status", ["angemeldet", "warteliste"]);
  return count || 0;
}

/** Nur das, was die Öffentlichkeit sehen darf. */
function oeffentlicheDaten(v: Veranstaltung, belegt: number) {
  return {
    slug: v.slug, titel: v.titel, untertitel: v.untertitel, datum: v.datum,
    beginn: zeit(v.beginn), ende: zeit(v.ende), einlass: zeit(v.einlass), ort: v.ort,
    status: v.status, frei: Math.max(0, v.max_plaetze - belegt),
    vorbei: istVorbei(v, heuteBerlin()),
  };
}

function bestaetigungsMail(v: Veranstaltung, name: string, status: string, platz: number | null): string {
  const warte = status === "warteliste";
  const text = warte
    ? `<p>vielen Dank für Ihr Interesse. Leider sind schon alle Plätze vergeben. Sie stehen auf Platz ${platz ?? "?"} der Warteliste. Sobald jemand absagt, melde ich mich bei Ihnen.</p>`
    : `<p>vielen Dank für Ihre Anmeldung. Ihr Platz ist reserviert, ich freue mich auf Sie.</p>`;
  return wrapMail(warte ? "Sie stehen auf der Warteliste" : "Ihre Anmeldung",
    `<p>Hallo ${html(name)},</p>${text}
     <p style="background:#f7f5f0;border-radius:6px;padding:14px;margin:14px 0">
       <b>${html(v.titel)}</b><br>
       ${datumLang(v.datum)}, ${uhrzeitText(v)}${v.einlass ? `<br>Einlass ab ${zeit(v.einlass)} Uhr` : ""}<br>
       ${html(v.ort)}<br>
       Der Abend ist kostenlos.
     </p>
     <p>Falls Ihnen etwas dazwischenkommt, sagen Sie bitte kurz per WhatsApp ab: <b>${WHATSAPP_ANNA}</b>. Dann kann jemand von der Warteliste nachrücken.</p>
     <p>Viele Grüße<br>Anna</p>`, null);
}

export async function POST(req: Request): Promise<Response> {
  let body: Record<string, unknown> = {};
  try { const r = await req.json(); if (r && typeof r === "object") body = r as Record<string, unknown>; } catch { /* {} */ }
  const action = String(body.action || "");
  const token = typeof body.token === "string" ? body.token : "";

  try {
    // ======================= ÖFFENTLICH =======================
    if (action === "oeffentlich" || action === "anmelden") {
      const slug = String(body.slug || "").toLowerCase().slice(0, 80);
      const { data, error } = await service().from("veranstaltungen").select(SPALTEN_V).eq("slug", slug).maybeSingle();
      if (error) return bad("Die Veranstaltung konnte gerade nicht geladen werden. Bitte später noch einmal versuchen.", 500);
      const v = data as Veranstaltung | null;
      // Ohne Admin-Login ist NUR ein veröffentlichter Abend sichtbar.
      // Entwürfe sieht nur Kleana (zum Testen); bei beendeten Abenden erfahren
      // Fremde nur, dass der Abend vorbei ist – keine Details, keine Anmeldung.
      const admin = v && v.status !== "veroeffentlicht" ? await istAdmin(token) : false;
      if (!v || (v.status === "entwurf" && !admin)) return bad("Diese Veranstaltung gibt es nicht (oder sie ist noch nicht freigeschaltet).", 404);
      if (v.status === "beendet" && !admin) return bad("Dieser Abend hat schon stattgefunden.", 410);

      if (action === "oeffentlich") {
        return ok({ veranstaltung: oeffentlicheDaten(v, await belegtVon(v.id)), vorschau: v.status === "entwurf" });
      }

      // ----- anmelden -----
      // Unsichtbares Feld: echte Menschen lassen es leer, einfache Bots füllen es aus.
      if (saeubern(body.website, 50)) return ok({ status: "angemeldet", wartelistenPlatz: null, schonAngemeldet: false });
      if (v.status === "beendet" || istVorbei(v, heuteBerlin())) return bad("Diese Veranstaltung ist leider schon vorbei.");
      const p = pruefeAnmeldung(body, true);
      if (!p.ok) return bad(p.fehler);
      const d = p.daten;

      const { data: rows, error: e2 } = await service().rpc("veranstaltung_anmelden", {
        p_veranstaltung: v.id, p_name: d.name, p_klasse: d.klasse, p_schule: d.schule, p_handy: d.handy,
        p_email: d.email, p_quelle: d.quelle, p_einwilligung: d.einwilligung, p_herkunft: "online", p_notiz: "",
      });
      if (e2) {
        console.error("[veranstaltungen] anmelden:", e2.message);
        return bad("Die Anmeldung konnte gerade nicht gespeichert werden. Bitte versuchen Sie es noch einmal oder schreiben Sie per WhatsApp an " + WHATSAPP_ANNA + ".", 500);
      }
      const r = (Array.isArray(rows) ? rows[0] : rows) as { status: string; wartelisten_platz: number | null; schon_angemeldet: boolean };

      if (!r.schon_angemeldet) {
        const warte = r.status === "warteliste";
        const kurz = `${d.name}, Klasse ${d.klasse}, ${d.schule}`;
        after(() => sendMail(ADMIN_EMAIL,
          `${warte ? "Warteliste" : "Neue Anmeldung"}: ${v.titel} (${datumLang(v.datum)})`,
          wrapMail(warte ? "Neue Anmeldung (Warteliste)" : "Neue Anmeldung zum Info-Abend",
            `<p><b>${html(v.titel)}</b><br>${datumLang(v.datum)}, ${uhrzeitText(v)}</p>
             <p>Name: <b>${html(d.name)}</b><br>Klasse: ${d.klasse}<br>Schule: ${html(d.schule)}<br>
             Handy: ${html(d.handy)}<br>${d.email ? `E-Mail: ${html(d.email)}<br>` : ""}
             Woher erfahren: ${html(d.quelle || "keine Angabe")}<br>
             Status: <b>${warte ? `Warteliste (Platz ${r.wartelisten_platz})` : "angemeldet"}</b></p>`,
            { href: `${SITE}/veranstaltungen?id=${v.id}`, text: "Zur Teilnehmerliste" })));
        after(async () => {
          await pushAnKleana(warte ? "Info-Abend: Warteliste" : "Info-Abend: neue Anmeldung", kurz, "veranstaltung");
        });
        if (d.email) {
          after(() => mailZustellenOderMelden("Info-Abend Anmeldung", d.email,
            r.status === "warteliste" ? `Warteliste: ${v.titel}` : `Anmeldung bestätigt: ${v.titel}`,
            bestaetigungsMail(v, d.name, r.status, r.wartelisten_platz)));
        }
      }
      return ok({
        status: r.status, wartelistenPlatz: r.wartelisten_platz, schonAngemeldet: r.schon_angemeldet,
        veranstaltung: oeffentlicheDaten(v, await belegtVon(v.id)), mailGesendet: !!d.email && !r.schon_angemeldet,
      });
    }

    // ======================= NUR KLEANA =======================
    if (!token) return bad("Bitte einloggen.", 401);
    const user = await userFromToken(token);
    if (!user) return bad("Bitte einloggen.", 401);
    const prof = await getProfile(user.id);
    if (!prof || profilEntfernt(prof) || prof.role !== "admin") return bad("Nur Kleana darf das.", 403);
    const sb = service();

    // Nur bestätigen, dass hier Kleana (Admin) eingeloggt ist – z. B. für /admin.
    if (action === "pruefen") return ok({ admin: true });

    if (action === "liste") {
      const { data, error } = await sb.from("veranstaltungen").select(SPALTEN_V).order("datum", { ascending: false });
      if (error) {
        if (/does not exist|schema cache/i.test(error.message)) {
          return bad("Die Datenbank ist noch nicht eingerichtet. Bitte einmal die Datei supabase/infoabende_v1.sql im Supabase SQL-Editor ausführen.", 500);
        }
        return bad("Laden fehlgeschlagen: " + error.message, 500);
      }
      const { data: anm } = await sb.from("veranstaltung_anmeldungen").select("veranstaltung_id,status");
      const zaehl = new Map<string, { angemeldet: number; warteliste: number }>();
      for (const a of (anm || []) as { veranstaltung_id: string; status: string }[]) {
        const z = zaehl.get(a.veranstaltung_id) || { angemeldet: 0, warteliste: 0 };
        if (a.status === "angemeldet") z.angemeldet++;
        if (a.status === "warteliste") z.warteliste++;
        zaehl.set(a.veranstaltung_id, z);
      }
      return ok({
        veranstaltungen: ((data || []) as Veranstaltung[]).map((v) => ({ ...v, ...(zaehl.get(v.id) || { angemeldet: 0, warteliste: 0 }) })),
        site: SITE,
      });
    }

    if (action === "speichern") {
      const p = pruefeVeranstaltung((body.veranstaltung || {}) as Record<string, unknown>);
      if (!p.ok) return bad(p.fehler);
      const id = typeof body.id === "string" && body.id ? body.id : null;
      const q = id
        ? sb.from("veranstaltungen").update(p.daten).eq("id", id).select(SPALTEN_V).single()
        : sb.from("veranstaltungen").insert(p.daten).select(SPALTEN_V).single();
      const { data, error } = await q;
      if (error) {
        if (/duplicate key|unique/i.test(error.message)) return bad("Dieser Link-Name ist schon vergeben. Bitte einen anderen wählen.");
        return bad("Speichern fehlgeschlagen: " + error.message);
      }
      return ok({ veranstaltung: data });
    }

    if (action === "loeschen") {
      const id = String(body.id || "");
      const { count } = await sb.from("veranstaltung_anmeldungen").select("id", { count: "exact", head: true }).eq("veranstaltung_id", id);
      if ((count || 0) > 0 && body.mitAnmeldungen !== true) {
        return bad(`Diese Veranstaltung hat ${count} Anmeldung(en). Bitte zuerst bestätigen, dass sie mitgelöscht werden.`);
      }
      const { error } = await sb.from("veranstaltungen").delete().eq("id", id);
      if (error) return bad("Löschen fehlgeschlagen: " + error.message);
      return ok();
    }

    if (action === "anmeldungen") {
      const id = String(body.id || "");
      const [{ data: v, error: e1 }, { data: liste, error: e2 }] = await Promise.all([
        sb.from("veranstaltungen").select(SPALTEN_V).eq("id", id).maybeSingle(),
        sb.from("veranstaltung_anmeldungen").select("*").eq("veranstaltung_id", id).order("created_at"),
      ]);
      if (e1 || e2) return bad("Laden fehlgeschlagen: " + (e1 || e2)!.message, 500);
      if (!v) return bad("Veranstaltung nicht gefunden.", 404);
      return ok({ veranstaltung: v, anmeldungen: liste || [], site: SITE });
    }

    if (action === "hinzufuegen") {
      const id = String(body.id || "");
      const p = pruefeAnmeldung(body, false);
      if (!p.ok) return bad(p.fehler);
      const d = p.daten;
      const { data: rows, error } = await sb.rpc("veranstaltung_anmelden", {
        p_veranstaltung: id, p_name: d.name, p_klasse: d.klasse || null, p_schule: d.schule || null,
        p_handy: d.handy, p_email: d.email, p_quelle: d.quelle, p_einwilligung: false,
        p_herkunft: "admin", p_notiz: saeubern(body.notiz, 500),
      });
      if (error) return bad("Speichern fehlgeschlagen: " + error.message);
      const r = (Array.isArray(rows) ? rows[0] : rows) as { status: string; wartelisten_platz: number | null; schon_angemeldet: boolean };
      return ok({ status: r.status, wartelistenPlatz: r.wartelisten_platz, schonAngemeldet: r.schon_angemeldet });
    }

    if (action === "aendern") {
      const anmeldungId = String(body.anmeldungId || "");
      const felder = (body.felder || {}) as Record<string, unknown>;
      const upd: Partial<Anmeldung> = {};
      if ("status" in felder) {
        if (!(ANMELDE_STATUS as readonly string[]).includes(String(felder.status))) return bad("Unbekannter Status.");
        upd.status = felder.status as Anmeldung["status"];
      }
      if ("war_da" in felder) upd.war_da = felder.war_da === true;
      if ("probestunde" in felder) upd.probestunde = felder.probestunde === true;
      if ("notiz" in felder) upd.notiz = saeubern(felder.notiz, 500) || null;
      if ("name" in felder) { const n = saeubern(felder.name, 100); if (n.length < 2) return bad("Name zu kurz."); upd.name = n; }
      if ("schule" in felder) upd.schule = saeubern(felder.schule, 120) || null;
      if ("handy" in felder) upd.handy = saeubern(felder.handy, 40);
      if ("klasse" in felder) {
        const k = Number(felder.klasse);
        upd.klasse = Number.isInteger(k) && k >= 1 && k <= 13 ? k : null;
      }
      if (!Object.keys(upd).length) return bad("Nichts zu ändern.");
      const { error } = await sb.from("veranstaltung_anmeldungen").update(upd).eq("id", anmeldungId);
      if (error) return bad("Speichern fehlgeschlagen: " + error.message);
      return ok();
    }

    if (action === "anmeldungLoeschen") {
      const { error } = await sb.from("veranstaltung_anmeldungen").delete().eq("id", String(body.anmeldungId || ""));
      if (error) return bad("Löschen fehlgeschlagen: " + error.message);
      return ok();
    }

    return bad("Unbekannte Aktion.");
  } catch (e) {
    console.error("[veranstaltungen]", e);
    return bad("Da ist etwas schiefgelaufen. Bitte noch einmal versuchen.", 500);
  }
}
