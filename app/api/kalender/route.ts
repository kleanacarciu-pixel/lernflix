// =============================================================================
// Terminkalender – API (alle Aktionen über {action, ...})
// Läuft serverseitig mit Service-Role-Key; Geschäftslogik nicht manipulierbar.
// =============================================================================
import { NextResponse, after } from "next/server";
import {
  service, signInFlexibel, refresh, userFromToken, getProfile, profilEntfernt, buildWeek, balanceDates, groupBalanceDates,
  weekdayOf, hoursUntil, prettyDate, fmtZeit, slotKonflikt, dauerOk, feinRasterOk, gleicheStunde, blockTreffer, DAY_NAMES, addDaysStr,
  tagIntervalle, type ApptRow,
  sendMail, mailZustellenOderMelden, mailTemplates, wrapMail, ADMIN_EMAIL, NOTE_ANNA_CANCEL, NOTE_ANNA_CANCEL_PLUS, type Profile,
  ladeFreiKontext, schulfreiGrund, schulfreiAm,
} from "@/lib/kalender";
import { nextLessonFor, syncLessons, gastLink, teamsLinkFuer } from "@/lib/stunden";
import { ladeEinstellung, speichereEinstellung, SCHLUESSEL_ABSAGEN_GESEHEN } from "@/lib/einstellungen";
import { gesehenListe, mitGesehen } from "@/lib/gesehen-kern";
import { zahlungsSperreFuer, vorlageSenden } from "@/lib/zahlung";
import { buchungErlaubt as vertragUnterschrieben, laufenderVertrag } from "@/lib/vertrag";
import { aboSpeichern, aboEntfernen, pushAnKleana, type PushAbo } from "@/lib/push";
import {
  verrechne, macheRueckgaengig, bewerteAbsage, bewerteAnnaAbsage, verrechnungsVorschau,
  absageVorschau, warntVorLimit, freieGutschriften, MAX_MINUS, WARNUNG_AB_MINUS, kontoVerlauf,
} from "@/lib/stundenkonto-kern";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Die Rundmail an viele Familien wird gedrosselt verschickt (der
// Mail-Dienst erlaubt nur ~2 Mails pro Sekunde) – das braucht Zeit.
export const maxDuration = 60;

function bad(msg: string, code = 400) { return NextResponse.json({ ok: false, error: msg }, { status: code }); }
function ok(data: Record<string, unknown> = {}) { return NextResponse.json({ ok: true, ...data }); }

// Slot-Zustand für eine konkrete Aktion prüfen.
// Die Uhrzeit wird absichtlich NICHT mit .eq("hour", …) in der Datenbank
// gefiltert: Kommazahl-Stunden (09:05 = 9.0833…) dürfen nie an der exakten
// Gleitkomma-Darstellung scheitern – gefiltert wird hier mit einer halben
// Minute Toleranz (gleicheStunde).
async function inspectSlot(date: string, hour: number) {
  const sb = service();
  const wd = weekdayOf(date);
  const [fxRes, apRes, wbRes] = await Promise.all([
    // "*" statt fester Spalten: ab_datum kommt erst mit der V8-Migration –
    // die Abfrage darf ohne sie nicht fehlschlagen (Muster wie in buildWeek).
    sb.from("fixed_slots").select("*").eq("weekday", wd).in("status", ["aktiv", "angefragt"]),
    sb.from("appointments").select("id,student_id,kind,status,counted,note,mode,hour").eq("slot_date", date),
    sb.from("weekly_blocks").select("id,hour").eq("weekday", wd),
  ]);
  const appts = ((apRes.data || []) as { id: string; student_id: string | null; kind: string; status: string; counted: string | null; note: string | null; mode: string | null; hour: number }[])
    .filter((a) => gleicheStunde(Number(a.hour), hour));
  const fxa = ((fxRes.data || []) as { id: string; student_id: string; status: string; mode: string | null; hour: number; ab_datum?: string | null }[])
    .filter((f) => gleicheStunde(Number(f.hour), hour));
  return {
    wd,
    block: appts.find((a) => a.kind === "block" && a.status !== "abgesagt") || null,
    booking: appts.find((a) => (a.kind === "einzel" || a.kind === "probe") && a.status !== "abgesagt") || null,
    // Absagen gehören zu EINEM Schüler: eine alte Absage des Vorbesitzers
    // dieses Slots darf den heutigen Inhaber nicht blockieren. Deshalb wird
    // hier gezielt gefragt, nicht pauschal die erste Absage genommen.
    absageVon: (sid: string) => appts.some((a) => a.kind === "absage" && a.student_id === sid),
    fixedActive: fxa.find((f) => f.status === "aktiv") || null,
    fixedPending: fxa.find((f) => f.status === "angefragt") || null,
    weeklyBlock: ((wbRes.data || []) as { id: string; hour: number }[])
      .some((w) => gleicheStunde(Number(w.hour), hour)),
  };
}

/**
 * Monatsraten-Hinweis für die Familie im Kalender (Idee einer Mutter,
 * Okt. 2026): Vom 1.–10. steht dort „fällig bis zum 10." samt Betrag und
 * Bankverbindung, danach „erledigt – danke" (Umkehrlogik: nicht markiert
 * gilt als bezahlt). Hat Kleana die Rate als FEHLEND markiert, wird der
 * Hinweis rot. Bewusst NUR Anzeige – keine zusätzlichen Mails.
 */
async function monatsRateFuer(userId: string, name: string): Promise<Record<string, unknown> | null> {
  try {
    const v = await laufenderVertrag(userId);
    if (!v || v.status !== "aktiv" || v.zahlweise !== "raten") return null;
    const heute = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Berlin" });
    const monat = `${heute.slice(0, 7)}-01`;
    const [zRes, sjRes] = await Promise.all([
      service().from("zahlungen").select("bezahlt_am,offen_seit").eq("vertrag_id", v.id).eq("monat", monat).maybeSingle(),
      service().from("schuljahre").select("name").eq("id", v.schuljahr_id).maybeSingle(),
    ]);
    const z = zRes.data as { bezahlt_am: string | null; offen_seit: string | null } | null;
    // Kein Ratenmonat (z. B. August, Raten erst ab später) = kein Hinweis.
    if (!z) return null;
    const tag = Number(heute.slice(8, 10));
    const status = z.bezahlt_am ? "erledigt" : z.offen_seit ? "fehlt" : tag <= 10 ? "faellig" : "erledigt";
    // Dieselben Umgebungsvariablen wie in der Vertrags-PDF – aber bewusst
    // NICHT aus dem PDF-Modul importiert: das zöge pdfkit in diese Route
    // (siehe tests/pdf-bundling.test.ts). Der Betrag bleibt bewusst
    // draußen (Kleanas Wunsch): Die Familie kennt ihre Rate.
    return {
      monat, status,
      inhaber: process.env.BANK_INHABER || "Kleana Carciu",
      iban: process.env.BANK_IBAN || "",
      zweck: `Nachhilfe ${name} ${(sjRes.data as { name: string } | null)?.name || ""}`.trim(),
    };
  } catch { return null; }
}

/**
 * Stundenkonto schreiben.
 *
 * Der Fehler wurde hier frueher verschluckt: Als die Obergrenze im Code auf
 * vier stieg, die Datenbank aber noch drei erlaubte, waere die vierte
 * Gutschrift still verloren gegangen – die Schuelerin haette trotzdem
 * "gutgeschrieben" gelesen. Deshalb wird jetzt gemeldet, ob es geklappt hat.
 */
async function setBalance(
  id: string,
  patch: Partial<Pick<Profile, "minus_hours" | "plus_hours" | "makeup_credits">>,
): Promise<boolean> {
  const { error } = await service().from("profiles").update(patch).eq("user_id", id);
  if (error) console.error("Stundenkonto konnte nicht geschrieben werden:", error.message, patch);
  return !error;
}
// Einzel-Buchung verrechnen (bei Bestätigung): makeup -> minus -> sonst plus
// Die Regel selbst steht in lib/stundenkonto-kern.ts und ist dort getestet;
// hier bleibt nur das Schreiben in die Datenbank.
async function applyEinzelCounting(p: Profile): Promise<"makeup" | "minus" | "plus"> {
  const { counted, aenderung } = verrechne(p);
  await setBalance(p.user_id, aenderung);
  return counted;
}
// Verrechnung rückgängig machen (bei Absage einer Einzel-Buchung)
async function revertCounting(p: Profile, counted: string | null) {
  const aenderung = macheRueckgaengig(p, counted);
  if (aenderung) await setBalance(p.user_id, aenderung);
}
// Kleanas Regel: Wird eine Absage mit einer offenen Plusstunde verrechnet,
// muss auch die KONKRETE Stunde aus der Abrechnung verschwinden – die älteste
// offene wird zur Ersatzstunde umgewidmet (counted „minus" bei Familien-
// Absagen, „makeup" bei Kleanas eigenen). Wichtig: VOR der Verrechnung wird
// geprüft, ob es so eine Zeile überhaupt gibt – der Plus-ZÄHLER kann nach
// Handkorrekturen (+/−) mehr behaupten, als an echten offenen Stunden da ist.
// Ohne Zeile gilt die normale Gutschrift-Regel, der Zähler bleibt unberührt.
async function aeltesteOffenePlusstunde(studentId: string): Promise<{ id: string } | null> {
  const { data } = await service().from("appointments")
    .select("id").eq("student_id", studentId).eq("counted", "plus")
    .eq("status", "bestaetigt").is("abrechnung_id", null)
    .order("slot_date", { ascending: true }).limit(1);
  return ((data || [])[0] as { id: string } | undefined) ?? null;
}
// Pro Datum+Uhrzeit ist nur EINE aktive Buchung erlaubt (Index
// appointments_unique_active). Scheitert ein Eintrag daran, sagt diese
// Funktion in Klartext, WAS dort schon steht – statt „duplicate key …".
async function belegtMeldung(date: string, hour: number): Promise<string> {
  const { data } = await service().from("appointments").select("kind,note,student_id")
    .eq("slot_date", date).eq("hour", hour).neq("status", "abgesagt").neq("kind", "absage").limit(1);
  const b = (data || [])[0] as { kind: string; note: string | null; student_id: string | null } | undefined;
  let was = "schon ein anderer Termin";
  if (b) {
    const titel = (b.note || "").split("|")[0].trim();
    const nm = b.student_id ? (await getProfile(b.student_id))?.name : null;
    if (b.kind === "block") was = titel ? `ein blockierter Termin („${titel}“)` : "ein blockierter Termin";
    else if (b.kind === "probe") was = `die Probestunde von ${nm || titel || "einem Gast"}`;
    else was = nm ? `eine Stunde von ${nm}` : "die Stunde eines anderen Schülers";
  }
  return `Geht nicht: Am ${prettyDate(date, hour)} steht im Kalender schon ${was}. Pro Zeitfenster ist nur ein Termin möglich – bitte diesen Termin im Kalender prüfen (verschieben/löschen), wenn die Stunde wirklich dorthin gehört.`;
}
async function plusZeileVerrechnen(zeileId: string, als: "minus" | "makeup"): Promise<void> {
  // note "warplus": Die Stunde WAR eine Plusstunde – nur so kann der
  // Stundenverlauf sie weiterhin als Zusatzstunde zeigen, statt sie wie eine
  // gewöhnliche Nachholstunde aussehen zu lassen (Kleanas Plus-Bug, Okt. 2026).
  const { error } = await service().from("appointments").update({ counted: als, note: "warplus" }).eq("id", zeileId);
  if (error) console.error("Plusstunde ließ sich nicht als verrechnet markieren:", error.message);
}

/**
 * Kollidiert ein FESTER Wochentermin mit schon gebuchten Einzel-/Probestunden
 * in den kommenden Wochen? slotKonflikt sieht nur den EINEN angeklickten Tag –
 * Selmas Probestunde am 21.09. blieb deshalb unbemerkt, als Leonies fester
 * Montagstermin bestätigt wurde, und beide Familien erwarteten dieselbe Zeit.
 * Geprüft werden die nächsten 10 Wochen; zurück kommen Datum + Name.
 */
async function festeTerminKollisionen(weekday: number, hour: number, dauerMin: number, abDatum: string): Promise<{ datumDe: string; wer: string }[]> {
  const heute = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Berlin" });
  const von = abDatum > heute ? abDatum : heute;
  const { data } = await service().from("appointments")
    .select("slot_date,hour,kind,status,dauer_min,student_id,note")
    .in("kind", ["einzel", "probe"]).neq("status", "abgesagt")
    .gte("slot_date", von).lte("slot_date", addDaysStr(von, 70));
  const ende = hour + dauerMin / 60;
  const treffer = ((data || []) as { slot_date: string; hour: number; dauer_min?: number; student_id: string | null; note: string | null }[])
    .filter((a) => weekdayOf(a.slot_date) === weekday)
    .filter((a) => { const s = Number(a.hour), e = s + (Number(a.dauer_min) || 60) / 60; return s < ende && e > hour; })
    .sort((a, b) => a.slot_date.localeCompare(b.slot_date));
  const aus: { datumDe: string; wer: string }[] = [];
  for (const t of treffer) {
    const wer = t.student_id ? (await getProfile(t.student_id))?.name || "Schüler" : ((t.note || "").split("|")[0] || "Gast") + " (Probe)";
    aus.push({ datumDe: `${t.slot_date.slice(8, 10)}.${t.slot_date.slice(5, 7)}.`, wer });
  }
  return aus;
}

/** Warntext für Kleana (mit Namen) – leer, wenn nichts kollidiert. */
function kollisionsText(kollisionen: { datumDe: string; wer: string }[]): string {
  return kollisionen.length
    ? ` ⚠️ ACHTUNG: An diesen Tagen ist die Zeit schon einzeln belegt: ${kollisionen.map((k) => `${k.datumDe} (${k.wer})`).join(", ")}. Beide Familien erwarten dieselbe Stunde – bitte eine davon verschieben oder absagen.`
    : "";
}

/** Warntext für die Familie – nur Daten, KEINE fremden Namen (Datenschutz). */
function kollisionsTextFamilie(kollisionen: { datumDe: string; wer: string }[]): string {
  if (!kollisionen.length) return "";
  const tage = kollisionen.map((k) => k.datumDe).join(", ");
  return kollisionen.length > 1
    ? `Wichtig: Am ${tage} ist die Zeit ausnahmsweise schon anderweitig belegt – an diesen Tagen entfällt deine Stunde. Anna meldet sich dazu.`
    : `Wichtig: Am ${tage} ist die Zeit ausnahmsweise schon anderweitig belegt – an diesem Tag entfällt deine Stunde. Anna meldet sich dazu.`;
}

export async function POST(req: Request): Promise<Response> {
  let body: Record<string, unknown> = {};
  try { const r = await req.json(); if (r && typeof r === "object") body = r as Record<string, unknown>; } catch { /* {} */ }
  const action = String(body.action || "");
  const token = typeof body.token === "string" ? body.token : "";
  const date = typeof body.date === "string" ? body.date : "";
  const hour = Number(body.hour); // Kommazahl möglich: 14.5 = 14:30
  const mode = body.mode === "online" || body.mode === "vor_ort" ? body.mode : null;
  const dauerMin = dauerOk(Number(body.dauerMin)) ? Number(body.dauerMin) : 60;

  try {
    // ----- ohne Login -----
    if (action === "login") {
      const eingabe = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!eingabe || !password) return bad("Name (oder E-Mail) und Passwort erforderlich.");
      const session = await signInFlexibel(eingabe, password);
      if (!session) return bad("Name/E-Mail oder Passwort falsch.", 401);
      const prof = await getProfile(session.user.id);
      if (!prof || profilEntfernt(prof)) return bad("Kein Zugang – bitte Kleana kontaktieren.", 403);
      return ok({ token: session.access_token, refresh: session.refresh_token, role: prof.role, name: prof.name });
    }
    if (action === "refresh") {
      const session = await refresh(String(body.refresh || ""));
      if (!session) return bad("Sitzung abgelaufen.", 401);
      // Entfernte Konten behalten ihren Refresh-Token (gesperrt wird nur das
      // Passwort) – über diesen Weg dürfen sie sich nicht verlängern.
      if (profilEntfernt(await getProfile(session.user.id))) return bad("Kein Zugang.", 403);
      return ok({ token: session.access_token, refresh: session.refresh_token });
    }
    if (action === "week") {
      const monday = String(body.monday || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(monday)) return bad("Ungültiges Datum.");
      let role: "public" | "student" | "admin" = "public";
      let viewerId: string | null = null;
      let prof: Profile | null = null;
      if (token) {
        const user = await userFromToken(token);
        // Abgelaufener Token darf NICHT still zur öffentlichen Sicht führen –
        // 401 lässt den Client die Sitzung automatisch verlängern und erneut laden
        if (!user) return bad("Bitte einloggen.", 401);
        prof = await getProfile(user.id);
        if (profilEntfernt(prof)) return bad("Kein Zugang.", 403);
        if (prof) { role = prof.role === "admin" ? "admin" : "student"; viewerId = user.id; }
      }
      // TEMPO: alles parallel laden; die Stunden-Synchronisation läuft NACH
      // der Antwort (after) und gedrosselt – sie darf das Laden nie bremsen
      const istSchueler = role === "student" && !!prof;
      const [days, nextLesson, dates, myfixRes, meinTeams, rate, hinweisRoh] = await Promise.all([
        buildWeek(monday, role, viewerId),
        viewerId ? nextLessonFor(viewerId) : Promise.resolve(null),
        istSchueler ? balanceDates(prof!.user_id, { minus: prof!.minus_hours, plus: prof!.plus_hours, nach: prof!.makeup_credits }) : Promise.resolve(null),
        istSchueler
          ? service().from("fixed_slots").select("weekday,hour,mode,dauer_min").eq("student_id", prof!.user_id).eq("status", "aktiv").order("weekday").order("hour")
          : Promise.resolve({ data: null }),
        // Schüler bekommen ihren Teams-Link als festen Knopf in der Kopfzeile
        istSchueler ? teamsLinkFuer(prof!.user_id) : Promise.resolve(null),
        // Monatsraten-Hinweis (fällig/erledigt/offen) für die Familie
        istSchueler ? monatsRateFuer(prof!.user_id, prof!.name) : Promise.resolve(null),
        // Kalender-Hinweis (z. B. Abwesenheits-Woche) – für alle sichtbar
        ladeEinstellung("kalender_hinweis"),
      ]);
      if (viewerId) after(() => syncLessons());
      const out: Record<string, unknown> = { days, viewer: { role, name: prof?.name || null } };
      // Versions-Kennung der laufenden Server-Version: der Client erkennt
      // daran ein Update und laedt sich einmal selbst neu (wichtig fuer die
      // installierte App, die sonst lange auf altem Stand bleiben kann)
      out.version = process.env.VERCEL_GIT_COMMIT_SHA || "dev";
      if (nextLesson) out.nextLesson = nextLesson;
      if (meinTeams) out.teamsLink = meinTeams;
      // Der Hinweis verschwindet nach seinem „bis"-Tag von selbst (Berliner Datum).
      try {
        if (hinweisRoh) {
          const h = JSON.parse(hinweisRoh) as { text?: string; bis?: string };
          const heuteBerlin = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
          if (h.text && h.bis && heuteBerlin <= h.bis) out.hinweis = h.text;
        }
      } catch { /* kaputter Eintrag -> kein Hinweis */ }
      if (istSchueler && dates) {
        const fix = ((myfixRes.data || []) as { weekday: number; hour: number; mode: string | null; dauer_min: number }[])
          .map((f) => ({ weekday: f.weekday, hour: Number(f.hour), mode: f.mode, dauer: Number(f.dauer_min) || 60 }));
        out.balance = { minus: prof!.minus_hours, plus: prof!.plus_hours, nach: prof!.makeup_credits, dates, fix, rate };
      }
      return ok(out);
    }
    if (action === "requestProbe") {
      // Öffentliches Formular ohne Login – Eingaben gehören gezähmt:
      // '|' trennt in der Notiz Name und E-Mail (ein '|' im Namen würde die
      // Empfänger-Adresse verschieben), und der Name landet in E-Mails,
      // darf also kein HTML einschleusen.
      const name = String(body.name || "").trim().replace(/[|<>]/g, "/").slice(0, 80);
      const email = String(body.email || "").trim().toLowerCase().slice(0, 160);
      const pSchluss = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? (weekdayOf(date) < 5 ? 20 : 19) : 0;
      if (!pSchluss || !feinRasterOk(hour) || hour < 8 || hour + dauerMin / 60 > pSchluss) return bad("Ungültiger Slot.");
      if (!name || !email) return bad("Bitte Name und E-Mail angeben.");
      if (!/^[^\s|@]+@[^\s|@]+\.[^\s|@]+$/.test(email)) return bad("Bitte eine gültige E-Mail-Adresse angeben.");
      if (!mode) return bad("Bitte online oder vor Ort wählen.");
      if (hoursUntil(date, hour) <= 0) return bad("Dieser Termin liegt in der Vergangenheit.");
      if (await slotKonflikt(date, hour, dauerMin)) return bad("Dieser Zeitraum ist leider schon belegt.");
      // Kleanas Regel: Die kostenlose Probestunde ist NUR zum ersten
      // Kennenlernen. Wer schon einen Schüler-Zugang hat (von Kleana
      // eingeladen), bucht angemeldet – und bekommt hier keine Probestunde.
      // Vergleich in JS statt per Datenbank-Filter: ilike würde %-Zeichen in
      // der Eingabe als Platzhalter deuten, und die Schüler-Liste ist klein.
      {
        let zeilen: { email?: string | null; deleted_at?: string | null }[] = [];
        const r = await service().from("profiles").select("email,deleted_at");
        if (!r.error) zeilen = (r.data || []) as typeof zeilen;
        else {
          // Ohne Sicherheit-V1-Migration gibt es kein deleted_at – dann ohne.
          const r2 = await service().from("profiles").select("email");
          zeilen = (r2.data || []) as typeof zeilen;
        }
        const hatZugang = zeilen.some((p) => !p.deleted_at && (p.email || "").trim().toLowerCase() === email);
        if (hatZugang) return bad("Diese E-Mail-Adresse gehört schon zu einem Schüler-Zugang bei Anna. Die kostenlose Probestunde ist nur zum ersten Kennenlernen – bitte melde dich im Kalender an, dann kannst du deine Termine direkt buchen.");
      }
      // Bremse gegen Missbrauch: pro E-Mail-Adresse höchstens drei offene
      // Anfragen – mehr braucht kein echter Interessent, und niemand kann
      // fremde Postfächer mit Bestätigungs-Mails fluten.
      { const { data: offene } = await service().from("appointments")
          .select("id").eq("kind", "probe").eq("status", "angefragt").like("note", `%|${email}`);
        if ((offene || []).length >= 3) return bad("Für diese E-Mail-Adresse liegen schon mehrere offene Anfragen vor. Kleana meldet sich bei dir."); }
      { const { error } = await service().from("appointments").insert({ student_id: null, slot_date: date, hour, kind: "probe", status: "angefragt", mode, dauer_min: dauerMin, note: `${name}|${email}` }); if (error) return bad("Speichern fehlgeschlagen: " + error.message); }
      after(() => sendMail(ADMIN_EMAIL, "Neue Probestunden-Anfrage", `${name} (${email}) möchte eine Probestunde am ${prettyDate(date, hour)} (${dauerMin} Min., ${mode === "online" ? "online" : "vor Ort"}). Bitte im Kalender bestätigen.`));
      after(() => mailZustellenOderMelden("Probestunde angefragt", email, "Probestunde angefragt", mailTemplates.probeReceived(name, prettyDate(date, hour))));
      return ok({ message: "Probestunde angefragt! Kleana meldet sich per E-Mail bei dir." });
    }

    // ----- ab hier Login nötig -----
    const user = token ? await userFromToken(token) : null;
    if (!user) return bad("Bitte einloggen.", 401);
    const prof = await getProfile(user.id);
    if (!prof || profilEntfernt(prof)) return bad("Kein Zugang.", 403);
    const isAdmin = prof.role === "admin";
    // 5-Minuten-Raster für ALLE (auch Schüler): Start ab 8:00 bis vor
    // Ladenschluss; ob das ENDE noch passt, prüfen die Buchungs-Aktionen
    const datumOk = !!date && /^\d{4}-\d{2}-\d{2}$/.test(date);
    const schluss = datumOk ? (weekdayOf(date) < 5 ? 20 : 19) : 0;
    const validSlot = datumOk && feinRasterOk(hour) && hour >= 8 && hour < schluss;

    // === SCHÜLER-AKTIONEN ===
    if (action === "requestFixed") {
      // Anfragen sind auch OHNE unterschriebenen Vertrag erlaubt (Kleana
      // sieht beim Bestaetigen einen Hinweis). Nur die Zahlungssperre
      // (offene Rate, ab Tag 11) blockiert weiterhin.
      { const z = await zahlungsSperreFuer(user.id); if (z.gesperrt) return bad(z.grund || "Buchung derzeit nicht moeglich.", 403); }
      if (!validSlot || hour + dauerMin / 60 > schluss) return bad("Ungültiger Slot.");
      if (!mode) return bad("Bitte online oder vor Ort wählen.");
      const s = await inspectSlot(date, hour);
      // slotKonflikt sieht nur den angeklickten Tag – ein fester Termin, dessen
      // HEUTIGE Stunde gerade abgesagt ist, taucht dort nicht auf. Ohne diese
      // Prüfung entstünden zwei feste Termine auf demselben Wochenslot, die ab
      // nächster Woche kollidieren (gleiche Falle wie bei adminBook).
      if (s.fixedActive) return bad("Dieser Wochenslot ist schon fest vergeben.");
      if (await slotKonflikt(date, hour, dauerMin)) return bad("Dieser Zeitraum ist belegt.");
      const { data: mine } = await service().from("fixed_slots").select("id,hour").eq("student_id", user.id).eq("weekday", s.wd).in("status", ["aktiv", "angefragt"]);
      if (((mine || []) as { id: string; hour: number }[]).some((m) => gleicheStunde(Number(m.hour), hour))) return bad("Du hast diesen Slot schon angefragt.");
      {
        // ab_datum = der Tag, den die Eltern beim Buchen angeklickt haben.
        // Ab genau dann existiert der Termin; fruehere Wochen zeigen ihn nie.
        // Fehlt die V8-Migration noch, wird ohne das Feld gespeichert (alter
        // Stand), statt die Buchung platzen zu lassen.
        let r = await service().from("fixed_slots").insert({ student_id: user.id, weekday: s.wd, hour, status: "angefragt", mode, dauer_min: dauerMin, ab_datum: date });
        if (r.error) r = await service().from("fixed_slots").insert({ student_id: user.id, weekday: s.wd, hour, status: "angefragt", mode, dauer_min: dauerMin });
        if (r.error) return bad("Speichern fehlgeschlagen: " + r.error.message);
      }
      // Kollidiert der Wunsch-Wochenslot mit künftigen Einzel-/Probestunden?
      // Kleana soll es schon in der Anfrage-Mail sehen, nicht erst hinterher.
      const koll = await festeTerminKollisionen(s.wd, hour, dauerMin, date);
      after(() => sendMail(ADMIN_EMAIL, "Neue Anfrage: fester Termin", `${prof.name} möchte einen festen wöchentlichen Termin: ${prettyDate(date, hour)} (${dauerMin} Min., ${mode === "online" ? "online" : "vor Ort"}). Bitte im Kalender bestätigen.${kollisionsText(koll)}`));
      // Auch die Familie soll es sofort sehen – ohne fremde Namen.
      return ok({ message: `Fester Termin angefragt. Kleana bestätigt ihn.${koll.length ? " " + kollisionsTextFamilie(koll) : ""}` });
    }
    if (action === "bookExtra") {
      // Auch hier: fehlende Unterschrift blockiert nicht mehr, nur die
      // Zahlungssperre (offene Rate).
      { const z = await zahlungsSperreFuer(user.id); if (z.gesperrt) return bad(z.grund || "Buchung derzeit nicht moeglich.", 403); }
      if (!validSlot || hour + dauerMin / 60 > schluss) return bad("Ungültiger Slot.");
      if (!mode) return bad("Bitte online oder vor Ort wählen.");
      if (hoursUntil(date, hour) <= 0) return bad("Dieser Termin liegt in der Vergangenheit.");
      if (await slotKonflikt(date, hour, dauerMin)) return bad("Dieser Zeitraum ist belegt.");
      { const { error } = await service().from("appointments").insert({ student_id: user.id, slot_date: date, hour, kind: "einzel", status: "angefragt", mode, dauer_min: dauerMin }); if (error) return bad("Speichern fehlgeschlagen: " + error.message); }
      after(() => sendMail(ADMIN_EMAIL, "Neue Terminanfrage", `${prof.name} möchte am ${prettyDate(date, hour)} eine Stunde (${dauerMin} Min., ${mode === "online" ? "online" : "vor Ort"}). Bitte im Kalender bestätigen.`));
      const preview = verrechnungsVorschau(prof);
      return ok({ message: "Stunde angefragt. Kleana bestätigt sie. " + preview });
    }
    if (action === "cancelMine") {
      if (!validSlot) return bad("Ungültiger Slot.");
      const s = await inspectSlot(date, hour);
      if (s.booking && s.booking.student_id === user.id) {
        // Nach Stundenbeginn ist nichts mehr abzusagen – sonst käme die
        // Verrechnung (Gutschrift/Plus) einer bereits gehaltenen Stunde
        // zurück und die Stunde wäre praktisch gratis.
        if (hoursUntil(date, hour) <= 0) {
          return bad("Diese Stunde hat schon begonnen oder ist vorbei – absagen geht jetzt nicht mehr. Bei Fragen melde dich bei Anna.");
        }
        { const { error } = await service().from("appointments").update({
            status: "abgesagt", counted: null,
            // WANN storniert wurde, stand bisher nirgendwo – Kleana konnte
            // eine Absage später nicht mehr nachvollziehen. Der Zeitpunkt
            // wandert in die Notiz; belegte Notizen (Probestunden tragen dort
            // Name|E-Mail) bleiben unangetastet.
            ...(s.booking.note ? {} : { note: `storno:${new Date().toISOString()}` }),
          }).eq("id", s.booking.id);
          if (error) return bad("Absagen fehlgeschlagen: " + error.message); }
        await revertCounting(prof, s.booking.counted);
        // Kleana erfuhr von solchen Absagen bisher NICHTS: Anders als beim
        // festen Wochentermin ging keine Mail raus, und in der Absagen-Liste
        // tauchte die Stunde auch nicht auf (die kennt nur „absage"-Zeilen).
        after(() => sendMail(ADMIN_EMAIL, "Schüler-Absage", `${prof.name} hat die gebuchte Stunde am ${prettyDate(date, hour)} abgesagt (Einzeltermin – eine Verrechnung wurde zurückgenommen, falls es eine gab).`));
        return ok({ message: "Deine gebuchte Stunde wurde abgesagt." });
      }
      if (s.fixedActive && s.fixedActive.student_id === user.id && !s.absageVon(user.id)) {
        // Vor dem ersten Geltungstag existiert die Stunde noch gar nicht –
        // eine „Absage" dort würde trotzdem eine Gutschrift erzeugen.
        if (s.fixedActive.ab_datum && date < s.fixedActive.ab_datum) {
          return bad("An diesem Tag hat dein fester Termin noch nicht begonnen – hier gibt es nichts abzusagen.");
        }
        // Schulfrei (Ferien/Feiertag): An dem Tag findet sowieso kein
        // Unterricht statt, die Stunde ist auch nicht im Vertrag mitgezählt.
        // Eine „Absage" erzeugte hier fälschlich eine Minusstunde (Nov. 2026).
        {
          const grund = schulfreiGrund(await ladeFreiKontext(), user.id, date);
          if (grund) {
            return bad(`An diesem Tag ist schulfrei (${grund}) – der Unterricht fällt sowieso aus und die Stunde zählt nicht. Du brauchst nichts abzusagen.`);
          }
        }
        const hu = hoursUntil(date, hour);
        // Nach Stundenbeginn gilt dasselbe wie bei Einzel-Buchungen: nichts
        // mehr abzusagen, sonst wäre die gehaltene Stunde praktisch gratis.
        if (hu <= 0) {
          return bad("Diese Stunde hat schon begonnen oder ist vorbei – absagen geht jetzt nicht mehr. Bei Fragen melde dich bei Anna.");
        }

        // Die Plus-Verrechnung braucht eine ECHTE offene Plus-Terminzeile –
        // nur der Zähler reicht nicht (er kann nach Handkorrekturen oder
        // einer Abrechnung mehr behaupten, als offen ist). Ohne Zeile wird
        // mit Plus 0 gerechnet, also die normale Gutschrift-Regel.
        const offenePlusZeile = prof.plus_hours > 0 ? await aeltesteOffenePlusstunde(user.id) : null;
        const kontoFuerAbsage = offenePlusZeile ? prof : { ...prof, plus_hours: 0 };

        // Bei vollem Stundenkonto verfaellt die Stunde ersatzlos. Das darf
        // niemanden ueberraschen: ohne ausdrueckliche Bestaetigung wird die
        // Absage abgelehnt und der Grund zurueckgemeldet.
        const vorschau = absageVorschau(kontoFuerAbsage, hu);
        if (vorschau.grund === "kontoVoll" && body.verfallBestaetigt !== true) {
          return NextResponse.json(
            { ok: false, error: vorschau.text, bestaetigungNoetig: true, grund: vorschau.grund },
            { status: 409 },
          );
        }

        const { gutschrift: credit, plusVerrechnet, note: cnote, aenderung, text: absageText } = bewerteAbsage(kontoFuerAbsage, hu);
        // Erst die Absage-Zeile, DANN das Konto: scheitert das Speichern der
        // Absage, darf keine Gutschrift entstehen (der Termin stünde sonst
        // weiter im Kalender, das Konto wäre aber schon verändert).
        { const { error } = await service().from("appointments").insert({ student_id: user.id, slot_date: date, hour, kind: "absage", status: "abgesagt", credited: credit, note: cnote });
          if (error) return bad("Absagen fehlgeschlagen: " + error.message); }
        const kontoOk = aenderung ? await setBalance(user.id, aenderung) : true;
        if (plusVerrechnet && offenePlusZeile) await plusZeileVerrechnen(offenePlusZeile.id, "minus");

        // Frühwarnung: mit dieser Gutschrift ist nur noch eine frei.
        const danach = { ...prof, ...(aenderung ?? {}) };
        if (credit && warntVorLimit(danach) && prof.email) {
          const frei = freieGutschriften(danach);
          after(() => vorlageSenden("minusWarnung", prof.email as string, {
            name: prof.name,
            offen: String(danach.minus_hours),
            frei: String(frei),
            grenze: String(MAX_MINUS),
          }));
        }

        after(() => sendMail(ADMIN_EMAIL, "Schüler-Absage", `${prof.name} hat den Termin ${prettyDate(date, hour)} abgesagt${
          plusVerrechnet ? " (direkt mit einer offenen Plusstunde verrechnet – kein Minus, eine Zusatzstunde weniger in der Abrechnung)"
          : credit ? " (>4 Std. → Minus-Stunde gutgeschrieben)" : " (<4 Std. → keine Gutschrift)"}.`));
        return ok({
          message: kontoOk ? absageText
            : absageText + " ACHTUNG: Die Gutschrift konnte nicht gespeichert werden – bitte melde dich kurz bei Anna.",
        });
      }
      return bad("Hier ist kein eigener Termin.");
    }

    if (action === "setMode") {
      // Eine KONKRETE Stunde auf online/vor Ort umstellen (jederzeit bis
      // Stundenbeginn). Der feste Wochentermin bleibt unverändert – nur
      // dieses eine Datum bekommt eine Umstellung. Kleana wird per E-Mail
      // und mit einem Hinweis im Klassenzimmer-Chat informiert.
      if (!validSlot) return bad("Ungültiger Slot.");
      if (!mode) return bad("Bitte online oder vor Ort wählen.");
      if (hoursUntil(date, hour) <= 0) return bad("Diese Stunde liegt in der Vergangenheit.");
      let sid = user.id;
      if (isAdmin && typeof body.studentId === "string" && body.studentId) sid = body.studentId;
      const s = await inspectSlot(date, hour);
      const eigene = (s.booking && s.booking.status !== "abgesagt" && s.booking.student_id === sid)
        || (s.fixedActive && s.fixedActive.student_id === sid && !s.absageVon(sid));
      if (!eigene) return bad("Hier ist keine eigene Stunde.");
      { const { error } = await service().from("slot_mode_overrides")
          .upsert({ student_id: sid, slot_date: date, hour, mode }, { onConflict: "student_id,slot_date,hour" });
        if (error) return bad("Umstellen fehlgeschlagen: " + error.message); }
      if (s.booking && s.booking.student_id === sid) {
        await service().from("appointments").update({ mode }).eq("id", s.booking.id);
      }
      await syncLessons(true); // Stunde im Klassenzimmer sofort anlegen/nachziehen
      const wann = prettyDate(date, hour);
      const txt = mode === "online" ? "online" : "vor Ort";
      if (!isAdmin) {
        after(() => sendMail(ADMIN_EMAIL, `Stunde umgestellt: ${txt}`,
          `${prof.name} hat die Stunde am ${wann} auf <b>${txt}</b> umgestellt.`));
        after(async () => {
          try {
            await service().from("class_messages").insert({
              student_id: sid, sender_id: sid,
              body: mode === "online"
                ? `📢 Ich habe unsere Stunde am ${wann} auf ONLINE umgestellt – wir sehen uns im Klassenzimmer! 💻`
                : `📢 Ich habe unsere Stunde am ${wann} wieder auf VOR ORT umgestellt. 🏫`,
            });
          } catch { /* Klassenzimmer-Migration fehlt evtl. noch */ }
        });
      }
      return ok({ message: mode === "online"
        ? `Deine Stunde am ${wann} ist jetzt ONLINE 💻 – Kleana bekommt Bescheid. Du trittst über das Klassenzimmer bei.`
        : `Deine Stunde am ${wann} ist jetzt wieder VOR ORT 🏫 – Kleana bekommt Bescheid.` });
    }

    if (action === "changePassword") {
      const pw = String(body.password || "");
      if (pw.length < 6) return bad("Passwort muss mindestens 6 Zeichen haben.");
      const { error } = await service().auth.admin.updateUserById(user.id, { password: pw });
      if (error) return bad("Konnte Passwort nicht ändern: " + error.message);
      return ok({ message: "Passwort geändert." });
    }
    if (action === "endFixed") {
      if (!validSlot) return bad("Ungültiger Slot.");
      const s = await inspectSlot(date, hour);
      if (!s.fixedActive) return bad("Hier ist kein fester Termin.");
      if (!isAdmin && s.fixedActive.student_id !== user.id) return bad("Nur dein eigener fester Termin.");
      await service().from("fixed_slots").update({ status: "beendet" }).eq("id", s.fixedActive.id);
      // Künftige Klassenzimmer-Stunden dieses Termins sofort abräumen –
      // sonst erinnert die Push-Automatik an Stunden, die es nicht mehr gibt.
      await syncLessons(true);
      return ok({ message: "Fester Termin beendet. Du kannst jetzt einen neuen freien Slot anfragen." });
    }

    // === ADMIN-AKTIONEN (nur Kleana) ===
    // Kompletter Stundenverlauf: Die Zähler zeigen nur OFFENE Stunden – hier
    // sieht die Familie jede Bewegung mit Datum, auch längst ausgeglichene
    // (Kleanas Wunsch, Okt. 2026: „die Anzahl soll stimmen, aber der ganze
    // Verlauf muss sichtbar bleiben"). Schüler sehen ihr eigenes Konto,
    // Kleana per studentId jedes.
    if (action === "stundenVerlauf") {
      const sid = isAdmin && typeof body.studentId === "string" && body.studentId
        ? String(body.studentId) : user.id;
      const { data, error } = await service()
        .from("appointments").select("slot_date,hour,kind,credited,counted,note,status,abrechnung_id")
        .eq("student_id", sid).order("slot_date", { ascending: false }).limit(300);
      if (error) return bad("Verlauf ließ sich nicht laden: " + error.message);
      const eintraege = kontoVerlauf((data || []) as Parameters<typeof kontoVerlauf>[0])
        .map((e) => ({ wann: prettyDate(e.datum, e.hour).replace(" um ", ", "), art: e.art, text: e.text }));
      return ok({ eintraege });
    }

    if (!isAdmin) return bad("Nur Kleana darf das.", 403);

    if (action === "setTeamsLink") {
      // Teams statt eingebautem Video: Link pro Schüler – oder ohne
      // studentId als Kleanas Standard-Link für alle
      const link = String(body.link || "").trim();
      if (link && !/^https:\/\//i.test(link)) return bad("Bitte den vollständigen Teams-Link einfügen (beginnt mit https://).");
      const sid = String(body.studentId || "");
      const ziel = /^[0-9a-f-]{36}$/i.test(sid) ? sid : user.id;
      const { error } = await service().from("profiles").update({ teams_link: link || null }).eq("user_id", ziel);
      if (error) return bad(/teams_link/.test(error.message)
        ? "Bitte zuerst das SQL „kalender_v7“ in Supabase ausführen (steht im Chat)."
        : "Speichern fehlgeschlagen: " + error.message);
      return ok({ message: link ? "Teams-Link gespeichert ✓" : "Teams-Link entfernt." });
    }

    if (action === "deleteStudent") {
      // Bewusst KEIN endgültiges Löschen: Verträge, Zahlungen, Termine und
      // der Klassenzimmer-Verlauf hängen an diesem Konto (teils mit
      // "on delete cascade") und wären sonst unwiderruflich weg. Stattdessen
      // wird das Konto gesperrt (neues Zufalls-Passwort, kein Login mehr
      // möglich) und aus den Übersichten ausgeblendet – "restoreStudent"
      // macht das jederzeit rückgängig, alle Daten bleiben unangetastet.
      const sid = String(body.studentId || "");
      if (!sid) return bad("Kein Schüler angegeben.");
      const p = await getProfile(sid);
      if (!p || p.role === "admin") return bad("Nicht erlaubt.");
      await service().auth.admin.updateUserById(sid, { password: crypto.randomUUID() }).catch(() => null);
      const { error } = await service().from("profiles").update({ deleted_at: new Date().toISOString() }).eq("user_id", sid);
      if (error) return bad("Konnte nicht entfernt werden: " + error.message, 500);
      // Der Kalender muss sofort frei werden: feste Wochentermine beenden und
      // künftige Buchungen absagen. Beendet/abgesagt heißt nur ausgeblendet –
      // die Zeilen selbst bleiben erhalten (nichts wird gelöscht).
      const heute = new Date().toISOString().slice(0, 10);
      await service().from("fixed_slots").update({ status: "beendet" })
        .eq("student_id", sid).in("status", ["aktiv", "angefragt"]);
      await service().from("appointments").update({ status: "abgesagt" })
        .eq("student_id", sid).gte("slot_date", heute).in("status", ["angefragt", "bestaetigt"]);
      await syncLessons(true);
      return ok({ message: `Schüler „${p.name}" entfernt. Der feste Termin und offene Buchungen sind aus dem Kalender genommen; Verträge, Zahlungen und der Verlauf bleiben erhalten – bei Bedarf kann das Konto wiederhergestellt werden.` });
    }

    if (action === "restoreStudent") {
      const sid = String(body.studentId || "");
      if (!sid) return bad("Kein Schüler angegeben.");
      const { data: p } = await service().from("profiles").select("name").eq("user_id", sid).maybeSingle();
      if (!p) return bad("Nicht gefunden.");
      const neuesPw = crypto.randomUUID().slice(0, 12);
      await service().auth.admin.updateUserById(sid, { password: neuesPw }).catch(() => null);
      const { error } = await service().from("profiles").update({ deleted_at: null }).eq("user_id", sid);
      if (error) return bad("Konnte nicht wiederhergestellt werden: " + error.message, 500);
      return ok({ message: `Schüler „${p.name}" wiederhergestellt. Neues Passwort: ${neuesPw}\n\nHinweis: Der feste Wochentermin wurde beim Entfernen beendet – bei Bedarf bitte neu eintragen.`, password: neuesPw });
    }

    if (action === "resetPassword") {
      // Familie hat das Passwort verloren oder kommt nicht mehr hinein:
      // Kleana erzeugt ein frisches und gibt es selbst weiter (z. B. per
      // WhatsApp). Einen „Passwort vergessen"-Mailweg gibt es bewusst nicht –
      // die Familien laufen ohnehin über Kleana.
      const sid = String(body.studentId || "");
      if (!sid) return bad("Kein Schüler angegeben.");
      const p = await getProfile(sid);
      if (!p || p.role === "admin") return bad("Nicht erlaubt.");
      // Entfernte Konten sollen gesperrt bleiben – erst wiederherstellen,
      // dabei entsteht ohnehin ein frisches Passwort.
      if ((p as { deleted_at?: string | null }).deleted_at) {
        return bad("Dieses Konto ist entfernt – bitte zuerst unter „Entfernte Schüler“ wiederherstellen.");
      }
      const neuesPw = "LMA-" + crypto.randomUUID().slice(0, 8) + "!7";
      const { error } = await service().auth.admin.updateUserById(sid, { password: neuesPw });
      if (error) return bad("Konnte das Passwort nicht setzen: " + error.message, 500);
      return ok({ password: neuesPw, message: `Neues Passwort für ${p.name}: ${neuesPw}` });
    }
    if (action === "renameStudent") {
      // Zwei Schüler mit demselben Namen (Kleanas zwei Sophies) sind in allen
      // Listen nicht auseinanderzuhalten – der Name lässt sich jetzt ändern.
      // Der Name ist zugleich der Anmeldename; der Login per E-Mail-Adresse
      // funktioniert unabhängig davon weiter.
      const sid = String(body.studentId || "");
      const neu = String(body.name || "").trim().replace(/[|<>]/g, "/").slice(0, 80);
      if (!sid) return bad("Kein Schüler angegeben.");
      if (!neu) return bad("Bitte einen Namen angeben.");
      const p = await getProfile(sid);
      if (!p || p.role === "admin") return bad("Nicht erlaubt.");
      if (neu === p.name) return ok({ message: "Der Name ist unverändert." });
      const { error } = await service().from("profiles").update({ name: neu }).eq("user_id", sid);
      if (error) return bad("Umbenennen fehlgeschlagen: " + error.message, 500);
      return ok({ message: `Umbenannt: „${p.name}“ heißt jetzt „${neu}“. Das ist auch der neue Anmeldename – bitte der Familie Bescheid geben (Login per E-Mail geht weiterhin).` });
    }

    if (action === "changeEmail") {
      // Familie hat eine neue E-Mail-Adresse: Kleana trägt sie hier um. Ab
      // dann gehen alle Benachrichtigungen an die neue Adresse; Name und
      // Passwort bleiben, der Login per E-Mail läuft über die neue Adresse.
      const sid = String(body.studentId || "");
      const neu = String(body.email || "").trim().toLowerCase().slice(0, 160);
      if (!sid) return bad("Kein Schüler angegeben.");
      if (!/^[^\s|@]+@[^\s|@]+\.[^\s|@]+$/.test(neu)) return bad("Bitte eine gültige E-Mail-Adresse angeben.");
      const p = await getProfile(sid);
      if (!p || p.role === "admin") return bad("Nicht erlaubt.");
      const alt = (p.email || "").trim().toLowerCase();
      if (neu === alt) return ok({ message: "Die E-Mail-Adresse ist unverändert." });
      // Login-Adresse nur mitziehen, wenn sie die echte (alte) Adresse ist.
      // Geschwister-Konten laufen über eine Ersatz-Adresse – die bleibt.
      const { data: u } = await service().auth.admin.getUserById(sid);
      const authMail = (u?.user?.email || "").toLowerCase();
      if (authMail && authMail === alt) {
        const r1 = await service().auth.admin.updateUserById(sid, { email: neu, email_confirm: true });
        if (r1.error) {
          if (!/already|registered|exists|taken/i.test(r1.error.message)) return bad("E-Mail konnte nicht geändert werden: " + r1.error.message, 500);
          // Neue Adresse gehört schon zu einem anderen Konto (Geschwister):
          // wie beim Anlegen auf eine Ersatz-Adresse ausweichen.
          const ersatz = `kind-${crypto.randomUUID().slice(0, 12)}@login.lernemitanna.de`;
          const r2 = await service().auth.admin.updateUserById(sid, { email: ersatz, email_confirm: true, user_metadata: { ...(u?.user?.user_metadata || {}), familien_email: neu } });
          if (r2.error) return bad("E-Mail konnte nicht geändert werden: " + r2.error.message, 500);
        }
      }
      const { error } = await service().from("profiles").update({ email: neu }).eq("user_id", sid);
      if (error) return bad("E-Mail konnte nicht gespeichert werden: " + error.message, 500);
      return ok({ message: `E-Mail von ${p.name} geändert: ${neu}${alt ? ` (vorher ${alt})` : ""}. Alle Benachrichtigungen gehen ab sofort dorthin. Name und Passwort bleiben gleich.` });
    }

    if (action === "adminBook") {
      // Kleana trägt selbst einen Termin für einen Schüler ein – Start im
      // 5-Minuten-Raster (z. B. 8:05), sofort bestätigt (keine Anfrage).
      if (!validSlot || hour + dauerMin / 60 > schluss) return bad("Ungültiger Slot.");
      if (!mode) return bad("Bitte online oder vor Ort wählen.");
      const sid = String(body.studentId || "");
      const sp = await getProfile(sid);
      if (!sp || sp.role === "admin") return bad("Bitte einen Schüler wählen.");
      const nachtrag = body.nachtrag === true;
      // „Ohne Mail": Kleana trägt ein, die Familie bekommt bewusst KEINE
      // Benachrichtigung (z. B. weil alles schon per WhatsApp besprochen ist).
      const ohneMail = body.ohneMail === true;
      if (nachtrag && body.fest === true) return bad("Nachtragen geht nur für einzelne Stunden, nicht für feste Termine.");
      // Beim NACHTRAGEN gilt die Belegt-Prüfung nicht: Die Stunde hat in
      // Wirklichkeit stattgefunden – was der Kalender für diesen vergangenen
      // Zeitpunkt geplant hatte (fremder fester Termin, Blockierung), weiß
      // Kleana besser als das System. Genau diese Lücken sind der Grund fürs
      // Nachtragen. Ein Doppel-Schutz je Schüler folgt weiter unten.
      if (!nachtrag && await slotKonflikt(date, hour, dauerMin)) return bad("Dieser Zeitraum ist belegt.");
      if (body.fest === true) {
        // slotKonflikt sieht diesen Tag – aber ein fester Termin, dessen
        // HEUTIGE Stunde abgesagt ist, taucht dort nicht auf. Deshalb hier
        // zusätzlich direkt prüfen, sonst entstünden zwei feste Termine auf
        // demselben Wochenslot, die ab nächster Woche kollidieren.
        const belegt = await inspectSlot(date, hour);
        if (belegt.fixedActive) {
          return bad(`Auf diesem Wochenslot liegt schon ein fester Termin (${(await getProfile(belegt.fixedActive.student_id))?.name || "anderer Schüler"}).`);
        }
        // Fehlende Vertragsunterschrift blockiert Kleana nicht mehr –
        // sie bekommt nur einen Hinweis in der Erfolgsmeldung.
        const u = await vertragUnterschrieben(sid);
        const hinweis = u.erlaubt ? "" : " Hinweis: Der Vertrag ist noch nicht unterschrieben.";
        // Der angeklickte Tag ist der erste Geltungstag des festen Termins.
        let r = await service().from("fixed_slots").insert({
          student_id: sid, weekday: weekdayOf(date), hour, status: "aktiv", mode, dauer_min: dauerMin, ab_datum: date,
        });
        if (r.error) r = await service().from("fixed_slots").insert({
          student_id: sid, weekday: weekdayOf(date), hour, status: "aktiv", mode, dauer_min: dauerMin,
        });
        if (r.error) return bad("Eintragen fehlgeschlagen: " + r.error.message);
        // Auch hier: künftige Einzel-/Probestunden auf demselben Wochenslot
        // laut melden – slotKonflikt sah nur den angeklickten Tag. Die Familie
        // bekommt die betroffenen Tage (ohne Namen) direkt in die Mail.
        const koll = await festeTerminKollisionen(weekdayOf(date), hour, dauerMin, date);
        if (sp.email && !ohneMail) { const em = sp.email, tl = await teamsLinkFuer(sid); after(() => mailZustellenOderMelden("Fester Termin eingetragen", em, "Fester Termin eingetragen", mailTemplates.confirmed(`${DAY_NAMES[weekdayOf(date)]} ${fmtZeit(hour)} (wöchentlich)`, mode, tl, kollisionsTextFamilie(koll) || undefined))); }
        await syncLessons(true);
        const mailText = ohneMail ? " Wie gewünscht KEINE Mail gesendet." : sp.email ? " Mail gesendet." : " Achtung: keine E-Mail hinterlegt – bitte selbst Bescheid geben.";
        return ok({ message: `Fester Termin für ${sp.name} eingetragen – ab jetzt jede Woche.${mailText}${hinweis}${kollisionsText(koll)}` });
      }
      // Nachtragen: Eine GEHALTENE Stunde aus der Vergangenheit erfassen
      // (z. B. Lillys Stunden vor Vertragsbeginn, die nie im Kalender
      // standen). Nur für Kleana, nur rückwirkend, ohne Bestätigungs-Mail –
      // eine „Termin eingetragen"-Mail zu einer längst gehaltenen Stunde
      // würde die Eltern nur verwirren. Verrechnet wird wie üblich
      // (Nachhol-Guthaben → Minus → sonst Plus).
      if (nachtrag) {
        const her = hoursUntil(date, hour);
        if (her > 0) return bad("Zum Nachtragen bitte ein vergangenes Datum wählen – künftige Stunden trägst du ganz normal im Kalender ein.");
        // Tippfehler-Bremse (falsches Jahr): höchstens ein halbes Jahr zurück.
        if (her < -185 * 24) return bad("Das Datum liegt mehr als ein halbes Jahr zurück – bitte prüfen.");
        // Doppel-Schutz: dieselbe Stunde desselben Schülers nicht zweimal
        // erfassen (auch nicht überlappend, z. B. 17:00–18:00 und 17:30).
        // Die Meldung sagt dabei GENAU, was gefunden wurde – „schon erfasst"
        // allein half Kleana nicht weiter, wenn der alte Eintrag nirgendwo
        // sichtbar war (z. B. eine nie beantwortete Anfrage von früher).
        const { data: schon, error: se } = await service().from("appointments")
          .select("hour,dauer_min,status,kind,counted").eq("student_id", sid).eq("slot_date", date);
        if (se) return bad("Konnte den Tag nicht prüfen: " + se.message);
        const doppelt = ((schon || []) as { hour: number; dauer_min: number | null; status: string; kind: string; counted: string | null }[])
          .find((a) => (a.kind === "einzel" || a.kind === "probe") && a.status !== "abgesagt"
            && Number(a.hour) < hour + dauerMin / 60
            && Number(a.hour) + (Number(a.dauer_min) || 60) / 60 > hour);
        if (doppelt) {
          const um = fmtZeit(Number(doppelt.hour));
          if (doppelt.status === "angefragt") {
            return bad(`Für ${sp.name} liegt an dem Tag um ${um} Uhr noch eine UNBEANTWORTETE Anfrage – die zählt bisher nicht. Bitte im Kalender in dieser Woche bestätigen (dann wird sie verrechnet) oder ablehnen und die Stunde danach hier nachtragen.`);
          }
          const zaehlt = doppelt.counted === "plus" ? "sie zählt bereits als Plusstunde"
            : doppelt.counted === "makeup" ? "sie wurde bereits mit einem Nachhol-Guthaben verrechnet"
            : doppelt.counted === "minus" ? "sie hat bereits eine offene Minus-Stunde ausgeglichen"
            : "sie ist bestätigt, wurde aber nie verrechnet";
          // Zählt der Treffer NICHT als Plus, bietet die Seite Kleana das
          // Umstellen an (Lillys 1.9.: ein handgesetztes Minus schluckte die
          // Stunde, die eigentlich vor Vertragsbeginn lag und Plus sein muss).
          return NextResponse.json({
            ok: false,
            error: `Um ${um} Uhr ist an dem Tag für ${sp.name} schon eine Stunde erfasst – ${zaehlt}. Nichts doppelt eintragen.`,
            alsPlusMoeglich: doppelt.counted !== "plus",
          }, { status: 409 });
        }
      } else if (hoursUntil(date, hour) <= 0) {
        return bad("Dieser Termin liegt in der Vergangenheit. Zum Erfassen einer bereits gehaltenen Stunde nutze „Stunde nachtragen“ auf der Zahlungen-Seite.");
      }
      const counted = await applyEinzelCounting(sp);
      { const { error } = await service().from("appointments").insert({
          student_id: sid, slot_date: date, hour, kind: "einzel", status: "bestaetigt", mode, dauer_min: dauerMin, counted,
        });
        if (error) {
          await revertCounting(sp, counted);
          if (error.code === "23505" || /appointments_unique_active/.test(error.message)) return bad(await belegtMeldung(date, hour), 409);
          return bad("Eintragen fehlgeschlagen: " + error.message);
        } }
      if (nachtrag) {
        const wie = counted === "plus" ? "als Plusstunde gezählt – sie steht jetzt unter „Zusatzstunden“ zum Abrechnen"
          : counted === "makeup" ? "mit einem offenen Nachhol-Guthaben verrechnet"
          : "mit einer offenen Minus-Stunde verrechnet";
        await syncLessons(true);
        return ok({ message: `Stunde für ${sp.name} am ${prettyDate(date, hour)} nachgetragen und ${wie}. (Keine Mail an die Familie.)` });
      }
      if (sp.email && !ohneMail) { const em = sp.email, tl = await teamsLinkFuer(sid); after(() => mailZustellenOderMelden("Termin eingetragen", em, "Termin eingetragen", mailTemplates.confirmed(prettyDate(date, hour), mode, tl))); }
      await syncLessons(true);
      return ok({ message: `Stunde für ${sp.name} eingetragen und bestätigt.${ohneMail ? " Wie gewünscht KEINE Mail gesendet." : sp.email ? " Mail gesendet." : " Achtung: keine E-Mail hinterlegt – bitte selbst Bescheid geben."}` });
    }

    if (action === "stundeAlsPlus") {
      // Verrechnung einer bereits erfassten, GEHALTENEN Stunde nachträglich
      // auf Plus umstellen. Anlass: Lillys Stunde vor Vertragsbeginn wurde
      // beim Bestätigen von einem handgesetzten Minus „geschluckt" – vor dem
      // Vertragsbeginn kann es aber gar keine echte Minus-Gutschrift geben,
      // solche Stunden gehören als Plus abgerechnet. Nur rückwirkend; das
      // früher eingelöste Guthaben wird bewusst NICHT zurückgegeben (war es
      // doch echt, zieht Kleana es in der Übersicht mit „+" selbst nach).
      if (!validSlot) return bad("Ungültiger Slot.");
      const sid = String(body.studentId || "");
      const sp = await getProfile(sid);
      if (!sp || sp.role === "admin") return bad("Bitte einen Schüler wählen.");
      if (hoursUntil(date, hour) > 0) return bad("Das geht nur für bereits gehaltene (vergangene) Stunden.");
      const { data, error } = await service().from("appointments")
        .select("id,hour,dauer_min,counted").eq("student_id", sid).eq("slot_date", date)
        .eq("kind", "einzel").eq("status", "bestaetigt");
      if (error) return bad("Konnte die Stunde nicht laden: " + error.message);
      const treffer = ((data || []) as { id: string; hour: number; dauer_min: number | null; counted: string | null }[])
        .find((a) => Number(a.hour) < hour + dauerMin / 60 && Number(a.hour) + (Number(a.dauer_min) || 60) / 60 > hour);
      if (!treffer) return bad("Diese Stunde ist nicht (mehr) als bestätigt erfasst – bitte die Seite neu laden.");
      if (treffer.counted === "plus") return ok({ message: "Diese Stunde zählt bereits als Plusstunde – nichts zu tun." });
      const alt = treffer.counted;
      { const { error: ue } = await service().from("appointments").update({ counted: "plus" }).eq("id", treffer.id);
        if (ue) return bad("Umstellen fehlgeschlagen: " + ue.message); }
      const kontoOk = await setBalance(sid, { plus_hours: sp.plus_hours + 1 });
      const hinweisAlt = alt === "minus"
        ? " Die damals verrechnete Minus-Gutschrift kommt dabei nicht zurück – war sie doch echt, erhöhe Minus in der Übersicht mit „+“."
        : alt === "makeup"
          ? " Das damals eingelöste Nachhol-Guthaben kommt dabei nicht zurück – war es doch echt, erhöhe Nachholen in der Übersicht mit „+“."
          : "";
      return ok({ message: `Die Stunde am ${prettyDate(date, hour)} zählt jetzt als Plusstunde und steht unter „Zusatzstunden“ zum Abrechnen.${kontoOk ? "" : " ACHTUNG: Der Plus-Zähler ließ sich nicht erhöhen – bitte in der Übersicht mit „+“ nachziehen."}${hinweisAlt}` });
    }

    if (action === "createCall") {
      // Video-Call für Probestunde/Masterclass anlegen: Stunde (kind webinar)
      // ohne festen Schüler. Bewusst OHNE Zeitfenster: der Gast-Link
      // funktioniert sofort und dauerhaft (bis der Call gelöscht wird) –
      // egal ob die Stunde 10 Minuten länger dauert. Die Zeiten unten sind
      // nur nominell (Pflichtfelder der Tabelle).
      const titel = String(body.title || "").trim().slice(0, 80) || "Video-Call";
      const jetzt = Date.now();
      const { data: neu, error } = await service().from("lessons").insert({
        teacher_id: user.id, student_id: null, kind: "webinar", mode: "online",
        title: titel, starts_at: new Date(jetzt).toISOString(),
        ends_at: new Date(jetzt + 2 * 3600000).toISOString(),
      }).select("id").single();
      if (error || !neu) return bad("Konnte den Call nicht anlegen: " + (error?.message || "unbekannt"));
      const base = new URL(process.env.KALENDER_URL || "https://lernflix.lernemitanna.de/kalender").origin;
      return ok({
        message: "Video-Call angelegt. Verschicke jetzt den Gast-Link.",
        link: gastLink(neu.id, base), id: neu.id,
      });
    }
    if (action === "callList") {
      // Alle Calls samt Gast-Links (bleiben gelistet, bis sie gelöscht werden)
      const { data } = await service().from("lessons")
        .select("id,title,created_at")
        .eq("kind", "webinar")
        .order("created_at", { ascending: false }).limit(20);
      const base = new URL(process.env.KALENDER_URL || "https://lernflix.lernemitanna.de/kalender").origin;
      return ok({
        calls: ((data || []) as { id: string; title: string; created_at: string }[])
          .map((c) => ({ ...c, link: gastLink(c.id, base) })),
      });
    }
    if (action === "deleteCall") {
      const cid = String(body.callId || "");
      if (!/^[0-9a-f-]{36}$/i.test(cid)) return bad("Call nicht gefunden.");
      await service().from("lessons").delete().eq("id", cid).eq("kind", "webinar");
      return ok({ message: "Video-Call gelöscht – der Link funktioniert nicht mehr." });
    }

    if (action === "adminConfirm") {
      if (!validSlot) return bad("Ungültiger Slot.");
      // Kleanas Regel: keine Mail ohne ihr Okay – „Bestätigen OHNE Mail"
      // bestätigt genauso, nur die Benachrichtigung unterbleibt bewusst.
      const ohneMail = body.ohneMail === true;
      const s = await inspectSlot(date, hour);
      if (s.booking && s.booking.status === "angefragt") {
        if (s.booking.kind === "probe") {
          // Scheitert das Update, darf KEINE Bestätigungs-Mail rausgehen –
          // der Gast käme sonst zu einer Stunde, die nie bestätigt wurde.
          { const { error } = await service().from("appointments").update({ status: "bestaetigt" }).eq("id", s.booking.id);
            if (error) return bad("Bestätigen fehlgeschlagen: " + error.message); }
          const gname = (s.booking.note || "").split("|")[0] || "";
          const email = (s.booking.note || "").split("|")[1];
          if (email && !ohneMail) { const tl = await teamsLinkFuer(null); after(() => mailZustellenOderMelden("Probestunde bestätigt", email, "Deine Probestunde ist bestätigt ✓", mailTemplates.probeConfirmed(gname, prettyDate(date, hour), s.booking!.mode, tl))); }
          return ok({ message: `Probestunde bestätigt.${ohneMail ? " Wie gewünscht KEINE Mail gesendet." : email ? " Bestätigungs-Mail gesendet." : " Achtung: keine Gast-E-Mail hinterlegt – bitte selbst Bescheid geben."}` });
        }
        const sp = await getProfile(s.booking.student_id || "");
        let counted: string | null = null;
        if (sp) counted = await applyEinzelCounting(sp);
        { const { error } = await service().from("appointments").update({ status: "bestaetigt", counted }).eq("id", s.booking.id);
          if (error) {
            // Verrechnung zurücknehmen, sonst hätte der Schüler ein Minus für
            // eine Stunde, die nie bestätigt wurde.
            if (sp) await revertCounting(sp, counted);
            return bad("Bestätigen fehlgeschlagen: " + error.message);
          } }
        if (sp?.email && !ohneMail) { const em = sp.email, md = s.booking.mode, tl = await teamsLinkFuer(sp.user_id); after(() => mailZustellenOderMelden("Termin bestätigt", em, "Termin bestätigt", mailTemplates.confirmed(prettyDate(date, hour), md, tl))); }
        return ok({ message: `Bestätigt.${ohneMail ? " Wie gewünscht KEINE Mail gesendet." : sp?.email ? " Bestätigungs-Mail gesendet." : " Achtung: keine E-Mail hinterlegt – bitte selbst Bescheid geben."}` });
      }
      if (s.fixedPending) {
        if (s.fixedActive) return bad("Slot ist schon fest vergeben.");
        // Fehlende Vertragsunterschrift blockiert das Bestaetigen nicht mehr –
        // Kleana bekommt nur einen Hinweis in der Erfolgsmeldung.
        const u = await vertragUnterschrieben(s.fixedPending.student_id);
        const hinweis = u.erlaubt ? "" : " Hinweis: Der Vertrag ist noch nicht unterschrieben.";
        { const { error } = await service().from("fixed_slots").update({ status: "aktiv" }).eq("id", s.fixedPending.id);
          if (error) return bad("Bestätigen fehlgeschlagen: " + error.message); }
        // Beginnt der Termin erst später (die Familie hat z. B. „ab 07.10."
        // angefragt), gehört das in Mail und Meldung – sonst wirken beide,
        // als ginge es schon diese Woche los.
        const heute = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Berlin" });
        const abDatum = s.fixedPending.ab_datum && s.fixedPending.ab_datum > heute ? s.fixedPending.ab_datum : null;
        const abText = abDatum ? `, ab ${abDatum.slice(8, 10)}.${abDatum.slice(5, 7)}.` : "";
        // Kollidiert der neue Wochentermin mit schon gebuchten Einzel-/
        // Probestunden in den nächsten Wochen? Laut sagen statt schweigen –
        // Kleana mit Namen, die Familie (in der Mail) nur mit den Tagen.
        const koll = await festeTerminKollisionen(s.wd, hour, Number((s.fixedPending as { dauer_min?: number }).dauer_min) || 60, s.fixedPending.ab_datum || date);
        const sp = await getProfile(s.fixedPending.student_id);
        if (sp?.email && !ohneMail) { const em = sp.email, md = s.fixedPending.mode, tl = await teamsLinkFuer(sp.user_id); after(() => mailZustellenOderMelden("Fester Termin bestätigt", em, "Fester Termin bestätigt", mailTemplates.confirmed(`${DAY_NAMES[s.wd]} ${fmtZeit(hour)} (wöchentlich${abText})`, md, tl, kollisionsTextFamilie(koll) || undefined))); }
        return ok({ message: `Fester Termin bestätigt – jede Woche${abDatum ? ` ab dem ${abDatum.slice(8, 10)}.${abDatum.slice(5, 7)}.` : " ab jetzt"}.${ohneMail ? " Wie gewünscht KEINE Mail gesendet." : sp?.email ? " Mail gesendet." : " Achtung: keine E-Mail hinterlegt – bitte selbst Bescheid geben."}${hinweis}${kollisionsText(koll)}` });
      }
      return bad("Keine Anfrage in diesem Slot.");
    }
    if (action === "mailProtokoll") {
      // Welche Mails hat das System verschickt? Kleana wusste das Resend-Konto
      // nicht mehr – der Server kennt den Schlüssel ohnehin und holt die
      // Liste der zuletzt gesendeten Mails direkt bei Resend ab.
      const key = process.env.RESEND_API_KEY;
      if (!key) return bad("RESEND_API_KEY fehlt in den Vercel-Umgebungsvariablen.");
      const r = await fetch("https://api.resend.com/emails?limit=100", { headers: { Authorization: `Bearer ${key}` } });
      if (!r.ok) return bad(`Resend liefert die Liste nicht (Status ${r.status}). Das Protokoll gibt es sonst im Resend-Konto unter „Emails".`);
      const j = await r.json().catch(() => null) as { data?: { to?: string[] | string; subject?: string; created_at?: string; last_event?: string }[] } | null;
      const mails = (j?.data || []).map((m) => ({
        an: Array.isArray(m.to) ? m.to.join(", ") : String(m.to || "—"),
        betreff: String(m.subject || "—"),
        wann: String(m.created_at || ""),
        status: String(m.last_event || ""),
      }));
      return ok({ mails });
    }
    if (action === "probeListe") {
      // Übersicht aller Probestunden (Kleanas Wunsch, Okt. 2026): kommende
      // und die der letzten 60 Tage – mit Name, E-Mail, Status. Gäste stehen
      // mit Name|E-Mail in der Notiz, eingeladene Schüler über ihr Profil.
      const sb = service();
      const heute = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Berlin" });
      const [pRes, profRes] = await Promise.all([
        sb.from("appointments").select("student_id,slot_date,hour,dauer_min,mode,status,note")
          .eq("kind", "probe").gte("slot_date", addDaysStr(heute, -60))
          .order("slot_date").order("hour"),
        sb.from("profiles").select("user_id,name,email"),
      ]);
      if (pRes.error) return bad("Konnte die Probestunden nicht laden: " + pRes.error.message);
      const profs = (profRes.data || []) as { user_id: string; name: string; email: string | null }[];
      const proben = ((pRes.data || []) as { student_id: string | null; slot_date: string; hour: number; dauer_min: number | null; mode: string | null; status: string; note: string | null }[])
        .map((a) => {
          const p = a.student_id ? profs.find((x) => x.user_id === a.student_id) : null;
          return {
            date: a.slot_date, hour: a.hour, dauerMin: Number(a.dauer_min) || 60,
            name: p?.name || (a.note || "").split("|")[0] || "Gast",
            email: p?.email || (a.note || "").split("|")[1] || null,
            mode: a.mode, status: a.status,
          };
        });
      return ok({ proben, heute });
    }
    if (action === "adminProbe") {
      // Kleana trägt selbst eine Probestunde für einen Interessenten ein
      // (z. B. am Telefon vereinbart). Anders als beim öffentlichen Formular:
      // sofort BESTÄTIGT, E-Mail optional (manche laufen über WhatsApp), und
      // ohne die "schon ein Schüler-Zugang"-Sperre – Kleana weiß, was sie tut.
      const name = String(body.name || "").trim().replace(/[|<>]/g, "/").slice(0, 80);
      const email = String(body.email || "").trim().toLowerCase().slice(0, 160);
      if (!validSlot || hour + dauerMin / 60 > schluss) return bad("Ungültiger Slot.");
      if (!name) return bad("Bitte den Namen des Interessenten angeben.");
      if (email && !/^[^\s|@]+@[^\s|@]+\.[^\s|@]+$/.test(email)) return bad("Bitte eine gültige E-Mail-Adresse angeben (oder das Feld leer lassen).");
      if (!mode) return bad("Bitte online oder vor Ort wählen.");
      if (hoursUntil(date, hour) <= 0) return bad("Dieser Termin liegt in der Vergangenheit.");
      if (await slotKonflikt(date, hour, dauerMin)) return bad("Dieser Zeitraum ist schon belegt.");
      { const { error } = await service().from("appointments").insert({ student_id: null, slot_date: date, hour, kind: "probe", status: "bestaetigt", mode, dauer_min: dauerMin, note: `${name}|${email}` });
        if (error) return bad("Eintragen fehlgeschlagen: " + error.message); }
      if (email) { const tl = await teamsLinkFuer(null); after(() => mailZustellenOderMelden("Probestunde eingetragen (Gast)", email, "Deine Probestunde ist bestätigt ✓", mailTemplates.probeConfirmed(name, prettyDate(date, hour), mode, tl))); }
      return ok({ message: email
        ? `Probestunde für ${name} eingetragen und bestätigt. Bestätigungs-Mail an ${email} gesendet.`
        : `Probestunde für ${name} eingetragen und bestätigt. Ohne E-Mail – bitte selbst Bescheid geben.` });
    }
    if (action === "adminReject") {
      if (!validSlot) return bad("Ungültiger Slot.");
      // Auch beim Ablehnen entscheidet Kleana, ob eine Mail rausgeht.
      const ohneMail = body.ohneMail === true;
      const s = await inspectSlot(date, hour);
      if (s.booking && s.booking.status === "angefragt") {
        { const { error } = await service().from("appointments").update({ status: "abgesagt" }).eq("id", s.booking.id);
          if (error) return bad("Ablehnen fehlgeschlagen: " + error.message); }
        const email = s.booking.student_id ? (await getProfile(s.booking.student_id))?.email : (s.booking.note || "").split("|")[1];
        if (email && !ohneMail) { const em = email; after(() => mailZustellenOderMelden("Termin abgesagt", em, "Termin abgesagt", mailTemplates.rejected(prettyDate(date, hour)))); }
        // Ehrlich bleiben: „Mail gesendet" nur behaupten, wenn es eine
        // Adresse gibt – sonst glaubt Kleana, die Familie sei informiert.
        return ok({ message: ohneMail
          ? "Anfrage abgesagt. Wie gewünscht KEINE Mail gesendet."
          : email
          ? "Anfrage abgesagt. Absage-Mail gesendet."
          : "Anfrage abgesagt. Achtung: keine E-Mail hinterlegt – bitte selbst Bescheid geben." });
      }
      if (s.fixedPending) {
        { const { error } = await service().from("fixed_slots").update({ status: "beendet" }).eq("id", s.fixedPending.id);
          if (error) return bad("Ablehnen fehlgeschlagen: " + error.message); }
        const sp = await getProfile(s.fixedPending.student_id);
        if (sp?.email && !ohneMail) { const em = sp.email; after(() => mailZustellenOderMelden("Anfrage abgesagt", em, "Anfrage abgesagt", mailTemplates.rejected(`${DAY_NAMES[s.wd]} ${fmtZeit(hour)}`))); }
        return ok({ message: ohneMail
          ? "Anfrage abgesagt. Wie gewünscht KEINE Mail gesendet."
          : sp?.email
          ? "Anfrage abgesagt. Absage-Mail gesendet."
          : "Anfrage abgesagt. Achtung: keine E-Mail hinterlegt – bitte selbst Bescheid geben." });
      }
      return bad("Keine Anfrage in diesem Slot.");
    }
    // Eine Nachricht an ALLE Familien auf einmal – im gewohnten Mail-Design
    // der App. Kleana kennt die Adressen nicht auswendig; das System schon.
    // Geschwister teilen sich oft eine Eltern-Adresse, darum wird jede
    // Adresse nur EINMAL angeschrieben.
    if (action === "rundmail") {
      const betreff = String(body.betreff || "").trim().slice(0, 150);
      const textRoh = String(body.text || "").trim().slice(0, 6000);
      if (betreff.length < 3) return bad("Bitte einen Betreff eingeben.");
      if (textRoh.length < 20) return bad("Bitte den Text der Mail eingeben (ein paar Sätze).");

      let zeilen: { name: string; email: string | null }[] = [];
      {
        let r = await service().from("profiles").select("name,email").eq("role", "student").is("deleted_at", null);
        // Ohne Sicherheit-V1-Migration gibt es kein deleted_at – dann ohne Filter.
        if (r.error) r = await service().from("profiles").select("name,email").eq("role", "student");
        if (r.error) return bad(r.error.message, 500);
        zeilen = (r.data || []) as { name: string; email: string | null }[];
      }
      const ohneMail: string[] = [];
      let adressen = new Set<string>();
      for (const z of zeilen) {
        const em = (z.email || "").trim().toLowerCase();
        if (!em) { ohneMail.push(z.name); continue; }
        adressen.add(em);
      }
      if (!adressen.size) return bad("Keine Familie hat eine E-Mail-Adresse hinterlegt.");

      // Nachzügler-Versand: nur an die angegebenen Adressen (z. B. wenn beim
      // ersten Lauf einzelne nicht ankamen). Nur bekannte Familien-Adressen
      // sind erlaubt – Tippfehler landen im Hinweis statt im Nirgendwo.
      const nurAn = String(body.nurAn || "").toLowerCase().split(/[\s,;]+/)
        .map((s) => s.trim()).filter((s) => s.includes("@"));
      let unbekannt: string[] = [];
      if (nurAn.length) {
        const bekannte = adressen;
        unbekannt = nurAn.filter((a) => !bekannte.has(a));
        adressen = new Set(nurAn.filter((a) => bekannte.has(a)));
        if (!adressen.size) return bad("Keine der angegebenen Adressen gehört zu einer Familie – bitte Schreibweise prüfen.");
      }

      const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const html = esc(textRoh).split(/\n{2,}/)
        .map((abs) => `<p style="margin:0 0 12px">${abs.replace(/\n/g, "<br>")}</p>`).join("");
      const mailHtml = wrapMail(betreff, html);

      // Der Mail-Dienst (Resend) erlaubt nur ~2 Mails pro Sekunde. Beim
      // ersten Lissabon-Versand (Okt. 2026) gingen deshalb 8 von 18 Mails
      // verloren. Darum: gedrosselt senden und bei einem Fehler nach kurzer
      // Pause bis zu zweimal erneut versuchen.
      const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const fehlgeschlagen: string[] = [];
      let erste = true;
      for (const em of adressen) {
        if (!erste) await pause(600);
        erste = false;
        let r = await sendMail(em, betreff, mailHtml);
        for (let versuch = 1; !r.ok && versuch <= 2; versuch++) {
          await pause(1200 * versuch);
          r = await sendMail(em, betreff, mailHtml);
        }
        if (!r.ok) fehlgeschlagen.push(em);
      }
      // Nachzügler merken: Beim nächsten Öffnen des Rundmail-Fensters bietet
      // die App von selbst an, die fehlenden nachzusenden (ein Tipp, kein
      // Adressen-Abtippen). Kommt alles an, wird der Merker geleert.
      await speichereEinstellung("rundmail_nachzuegler", fehlgeschlagen.length
        ? JSON.stringify({ betreff, text: textRoh, adressen: fehlgeschlagen, wann: new Date().toISOString() })
        : null);
      return ok({
        message: `Rundmail an ${adressen.size - fehlgeschlagen.length} Familie(n) gesendet.`
          + (fehlgeschlagen.length ? ` ⚠️ ${fehlgeschlagen.length} Mail(s) kamen nicht an – beim nächsten Öffnen des Rundmail-Fensters kannst du sie mit einem Tipp automatisch nachsenden.` : "")
          + (unbekannt.length ? ` ⚠️ Keine Familien-Adresse (übersprungen): ${unbekannt.join(", ")}.` : "")
          + (nurAn.length === 0 && ohneMail.length ? ` Ohne hinterlegte E-Mail (bitte selbst informieren): ${ohneMail.join(", ")}.` : ""),
      });
    }

    // Gibt es vom letzten Rundmail-Versand noch Nachzügler? (Fürs
    // automatische Nachsenden im Rundmail-Fenster.)
    if (action === "rundmailStatus") {
      try {
        const roh = await ladeEinstellung("rundmail_nachzuegler");
        if (!roh) return ok({ nachzuegler: null });
        const nz = JSON.parse(roh) as { betreff?: string; text?: string; adressen?: string[] };
        if (!nz.betreff || !nz.text || !Array.isArray(nz.adressen) || !nz.adressen.length) return ok({ nachzuegler: null });
        return ok({ nachzuegler: { betreff: nz.betreff, text: nz.text, adressen: nz.adressen } });
      } catch { return ok({ nachzuegler: null }); }
    }

    // Hinweis-Banner oben im Kalender – sehen alle Familien beim Öffnen
    // (z. B. „Keine Nachhilfe vom 9.–12. November"). Verschwindet nach dem
    // „bis"-Tag von selbst; vorher kann Kleana ihn hier auch entfernen.
    if (action === "kalenderHinweis") {
      if (body.loeschen === true) {
        await speichereEinstellung("kalender_hinweis", null);
        return ok({ message: "Kalender-Hinweis entfernt." });
      }
      const textH = String(body.text || "").trim().slice(0, 200);
      const bis = String(body.bis || "").trim();
      if (textH.length < 3) return bad("Bitte einen kurzen Hinweis-Text eingeben.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(bis)) return bad("Bitte angeben, bis zu welchem Tag der Hinweis gezeigt werden soll.");
      // Ein „bis" in der Vergangenheit machte den Hinweis sofort unsichtbar –
      // genau das ist beim Lissabon-Versand passiert (13.10. statt 12.11.).
      const heuteBerlin = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
      if (bis < heuteBerlin) {
        return bad(`Das Datum ${bis.slice(8, 10)}.${bis.slice(5, 7)}.${bis.slice(0, 4)} liegt in der Vergangenheit – der Hinweis wäre sofort unsichtbar. Bitte den letzten Tag wählen, an dem er noch zu sehen sein soll.`);
      }
      if (!(await speichereEinstellung("kalender_hinweis", JSON.stringify({ text: textH, bis })))) {
        return bad("Der Hinweis ließ sich nicht speichern.", 500);
      }
      return ok({ message: `Hinweis steht jetzt oben im Kalender – bis ${bis.slice(8, 10)}.${bis.slice(5, 7)}.${bis.slice(0, 4)}.` });
    }

    if (action === "adminCancel") {
      if (!validSlot) return bad("Ungültiger Slot.");
      // „Ohne Mail": für versehentlich eingetragene Termine – der Termin wird
      // ganz normal abgesagt (inkl. Guthaben-Rückbuchung), nur die
      // Benachrichtigung an die Familie unterbleibt bewusst.
      const ohneMail = body.ohneMail === true;
      const s = await inspectSlot(date, hour);
      if (s.booking) {
        { const { error } = await service().from("appointments").update({ status: "abgesagt", counted: null }).eq("id", s.booking.id);
          if (error) return bad("Absagen fehlgeschlagen: " + error.message); }
        // Probestunde eines Gasts (ohne Konto): Die E-Mail steckt in der
        // Notiz. Vorher ging hier KEINE Mail raus, obwohl die Meldung es
        // versprach – der Gast stand dann vor abgesagter Stunde da.
        if (s.booking.kind === "probe" && !s.booking.student_id) {
          const gmail = (s.booking.note || "").split("|")[1] || "";
          if (gmail && !ohneMail) { after(() => mailZustellenOderMelden("Probestunde abgesagt (Gast)", gmail, "Termin verschoben", mailTemplates.annaCancel(prettyDate(date, hour)))); }
          return ok({ message: ohneMail
            ? "Probestunde abgesagt. Wie gewünscht KEINE Mail an den Gast gesendet."
            : gmail
            ? "Probestunde abgesagt. Der Gast bekommt eine Mail."
            : "Probestunde abgesagt. Achtung: keine Gast-E-Mail hinterlegt – bitte selbst Bescheid geben." });
        }
        const sp = await getProfile(s.booking.student_id || "");
        // NUR die Verrechnung zurücknehmen – mehr nicht. Die Familie steht
        // damit exakt wie vor der Buchung (eingelöstes Guthaben kommt zurück,
        // eine geplante Plus-Stunde wird schlicht nicht berechnet). Vorher gab
        // es hier zusätzlich Nachhol-Guthaben: Damit bekam die Familie ihr
        // Guthaben DOPPELT zurück – bzw. mit der Plus-Verrechnungsregel wäre
        // sogar eine bereits GEHALTENE Zusatzstunde verschenkt worden, als
        // Ersatz für eine, die nie stattfand. Das Nachhol-Guthaben (oder die
        // Plus-Verrechnung) gibt es weiterhin, wenn Kleana eine Stunde des
        // FESTEN Termins absagt – dort ist die Stunde über den Vertrag bezahlt.
        if (sp) await revertCounting(sp, s.booking.counted);
        if (sp?.email && !ohneMail) { const em = sp.email; after(() => mailZustellenOderMelden("Termin verschoben (Einzel)", em, "Termin verschoben", mailTemplates.annaCancel(prettyDate(date, hour)))); }
        const rueck = s.booking.counted === "makeup" ? "Das eingelöste Nachhol-Guthaben ist wieder gutgeschrieben – die Familie kann neu buchen."
          : s.booking.counted === "minus" ? "Die verrechnete Minus-Stunde ist wieder offen – die Familie kann neu buchen."
          : s.booking.counted === "plus" ? "Die Extra-Stunde wird nicht berechnet."
          : "";
        return ok({ message: `Abgesagt.${rueck ? " " + rueck : ""}${ohneMail
          ? " Wie gewünscht KEINE Mail gesendet."
          : sp?.email
          ? " Mail gesendet."
          : " Achtung: keine E-Mail hinterlegt – bitte selbst Bescheid geben."}` });
      }
      if (s.fixedActive && !s.absageVon(s.fixedActive.student_id)) {
        // Schulfrei (Ferien/Feiertag der Schule des Kindes): kein Unterricht,
        // keine Absage, keine Gutschrift – die Stunde zählt gar nicht.
        {
          const grund = schulfreiGrund(await ladeFreiKontext(), s.fixedActive.student_id, date);
          if (grund) {
            return bad(`An diesem Tag ist für dieses Kind schulfrei (${grund}) – der Termin findet sowieso nicht statt und zählt nicht. Nichts abzusagen.`);
          }
        }
        const sp = await getProfile(s.fixedActive.student_id);
        // Kleanas Regel: offene Plusstunde geht vor Nachhol-Guthaben – aber
        // nur, wenn es eine ECHTE offene Plus-Terminzeile gibt (der Zähler
        // allein kann nach Handkorrekturen oder einer Abrechnung irren).
        // Bewertet wird VOR dem Einfügen, damit die Absage-Zeile gleich die
        // passende Notiz trägt – der Stundenverlauf und die Datums-Listen
        // unterscheiden „Gutschrift" und „mit Plusstunde verrechnet".
        const offeneZeile = sp && sp.plus_hours > 0 ? await aeltesteOffenePlusstunde(sp.user_id) : null;
        const anna = sp ? bewerteAnnaAbsage(offeneZeile ? sp : { ...sp, plus_hours: 0 }) : null;
        const mitPlusVerrechnet = anna?.plusVerrechnet === true;
        // Erst die Absage-Zeile, DANN das Guthaben – scheitert das Speichern,
        // bliebe der Termin sonst im Kalender stehen, das Guthaben wäre aber
        // schon verbucht.
        { const { error } = await service().from("appointments").insert({ student_id: s.fixedActive.student_id, slot_date: date, hour, kind: "absage", status: "abgesagt", credited: false, note: mitPlusVerrechnet ? NOTE_ANNA_CANCEL_PLUS : NOTE_ANNA_CANCEL });
          if (error) return bad("Absagen fehlgeschlagen: " + error.message); }
        if (sp && anna) {
          await setBalance(sp.user_id, anna.aenderung);
          if (anna.plusVerrechnet && offeneZeile) await plusZeileVerrechnen(offeneZeile.id, "makeup");
        }
        if (sp?.email && !ohneMail) { const em = sp.email; after(() => mailZustellenOderMelden("Termin verschoben (fest)", em, "Termin verschoben", mailTemplates.annaCancel(prettyDate(date, hour)))); }
        return ok({ message: `${mitPlusVerrechnet
          ? "Abgesagt. Die ausgefallene Stunde wurde direkt mit einer offenen Zusatzstunde verrechnet (kein Nachhol-Guthaben nötig)."
          : "Abgesagt. Schüler bekommt Nachhol-Guthaben (kein Minus)."}${ohneMail
          ? " Wie gewünscht KEINE Mail gesendet."
          : sp?.email
          ? " Mail gesendet."
          : " Achtung: keine E-Mail hinterlegt – bitte selbst Bescheid geben."}` });
      }
      return bad("Hier ist kein Termin zum Absagen.");
    }
    if (action === "adminMove") {
      // Stunde VERSCHIEBEN statt absagen + neu eintragen: kein Guthaben-
      // Hin-und-Her, keine Verrechnungs-Änderung – der Termin wandert nur.
      if (!validSlot) return bad("Ungültiger Slot.");
      const ohneMail = body.ohneMail === true;
      const zielDatum = String(body.zielDatum || "");
      const zielHour = Number(body.zielHour);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(zielDatum) || !feinRasterOk(zielHour)) return bad("Bitte Ziel-Datum und Uhrzeit wählen.");
      if (!dauerOk(dauerMin)) return bad("Ungültige Dauer.");
      const zielSchluss = weekdayOf(zielDatum) < 5 ? 20 : 19;
      if (zielHour < 8 || zielHour + dauerMin / 60 > zielSchluss) return bad("Die Ziel-Zeit liegt außerhalb der Öffnungszeiten.");
      if (hoursUntil(zielDatum, zielHour) <= 0) return bad("Das Ziel liegt in der Vergangenheit – bitte einen künftigen Zeitpunkt wählen.");
      const s = await inspectSlot(date, hour);
      const nachher = prettyDate(zielDatum, zielHour);
      // Belegt-Prüfung am Ziel, aber ohne den Termin, der gerade verschoben
      // wird – sonst blockierte er sich beim Schieben am selben Tag selbst.
      const zielBelegt = async (ausserApptId: string | null, ohneFixSid: string | null) => {
        const sb = service();
        const wd2 = weekdayOf(zielDatum);
        const [fxRes, apRes, wbRes, freiCtx] = await Promise.all([
          sb.from("fixed_slots").select("*").eq("weekday", wd2).in("status", ["aktiv", "angefragt"]),
          sb.from("appointments").select("id,student_id,slot_date,hour,kind,status,mode,note,dauer_min").eq("slot_date", zielDatum),
          sb.from("weekly_blocks").select("*").eq("weekday", wd2),
          ladeFreiKontext(),
        ]);
        const appts = ((apRes.data || []) as (ApptRow & { id: string })[]).filter((a) => a.id !== ausserApptId);
        const fixe = ((fxRes.data || []) as { student_id: string; weekday: number; hour: number; status: string; mode: string | null; dauer_min: number; created_at?: string | null; ab_datum?: string | null }[])
          // Beim Verschieben einer FEST-Stunde am selben Wochentag zählt der
          // eigene feste Termin nicht als Konflikt – genau er wird ja verlegt.
          // (Nur bei gleichem Wochentag: Ein anderer Fest-Slot desselben
          // Schülers zur selben Uhrzeit an einem anderen Tag bleibt Konflikt.)
          .filter((f) => !(ohneFixSid && f.student_id === ohneFixSid
            && gleicheStunde(Number(f.hour), hour) && wd2 === weekdayOf(date)));
        const ivs = tagIntervalle(zielDatum, wd2, fixe, appts, (wbRes.data || []) as { weekday: number; hour: number; dauer_min?: number }[], () => "Schüler", schulfreiAm(freiCtx, fixe, zielDatum));
        const ende = zielHour + dauerMin / 60;
        return ivs.some((iv) => iv.start < ende && iv.ende > zielHour);
      };
      // Gebuchte Einzel-/Probestunde: einfach umhängen, Verrechnung bleibt.
      if (s.booking) {
        if (await zielBelegt(s.booking.id, null)) return bad("Der Ziel-Zeitraum ist schon belegt.");
        { const { error } = await service().from("appointments")
            .update({ slot_date: zielDatum, hour: zielHour, dauer_min: dauerMin }).eq("id", s.booking.id);
          if (error) return bad("Verschieben fehlgeschlagen: " + error.message); }
        const email = s.booking.student_id ? (await getProfile(s.booking.student_id))?.email : (s.booking.note || "").split("|")[1];
        if (email && !ohneMail) { const em = email, md = s.booking.mode, tl = await teamsLinkFuer(s.booking.student_id); after(() => mailZustellenOderMelden("Termin verschoben (Einzel)", em, "Dein Termin wurde verschoben", mailTemplates.moved(prettyDate(date, hour), nachher, md, tl))); }
        await syncLessons(true);
        return ok({ message: `Verschoben auf ${nachher}.${ohneMail ? " Wie gewünscht KEINE Mail gesendet." : email ? " Mail gesendet." : " Achtung: keine E-Mail hinterlegt – bitte selbst Bescheid geben."}` });
      }
      // FESTER Termin, dauerhaft: der Wochentermin selbst wandert – alter
      // Slot wird beendet, ab dem Zieltag gilt der neue Wochentag/die neue
      // Zeit jede Woche (Muster wie endFixed + adminBook-fest, in einem
      // Schritt und ohne doppelte Mails).
      if (s.fixedActive && body.dauerhaft === true) {
        const fa = s.fixedActive as { id: string; student_id: string; mode: string | null };
        const wdNeu = weekdayOf(zielDatum);
        // Erst der Wochen-Blick: Liegt auf dem Ziel-WOCHENslot schon ein
        // fester Termin oder eine offene Anfrage? zielBelegt sieht nur den
        // einen Zieltag – ein fester Termin, der erst später beginnt
        // (ab_datum), würde dort durchrutschen und ab dann jede Woche kollidieren.
        { const { data } = await service().from("fixed_slots").select("id,hour,dauer_min").eq("weekday", wdNeu).in("status", ["aktiv", "angefragt"]);
          const rows = (data || []) as { id: string; hour: number; dauer_min: number | null }[];
          if (rows.some((f) => f.id !== fa.id && Number(f.hour) < zielHour + dauerMin / 60 && Number(f.hour) + (Number(f.dauer_min) || 60) / 60 > zielHour)) {
            return bad("Auf dem Ziel-Wochenslot liegt schon ein fester Termin oder eine offene Anfrage.");
          } }
        if (await zielBelegt(null, fa.student_id)) return bad("Der Ziel-Zeitraum ist schon belegt.");
        { const { error } = await service().from("fixed_slots").update({ status: "beendet" }).eq("id", fa.id);
          if (error) return bad("Verschieben fehlgeschlagen: " + error.message); }
        // ab_datum = Zieltag: frühere Wochen zeigen den neuen Slot nie.
        // Ohne V8-Migration wird ohne das Feld gespeichert (Muster requestFixed).
        let r = await service().from("fixed_slots").insert({ student_id: fa.student_id, weekday: wdNeu, hour: zielHour, status: "aktiv", mode: fa.mode, dauer_min: dauerMin, ab_datum: zielDatum });
        if (r.error) r = await service().from("fixed_slots").insert({ student_id: fa.student_id, weekday: wdNeu, hour: zielHour, status: "aktiv", mode: fa.mode, dauer_min: dauerMin });
        if (r.error) {
          // Halb verschoben wäre schlimmer als gar nicht – alten Slot zurückholen.
          await service().from("fixed_slots").update({ status: "aktiv" }).eq("id", fa.id);
          return bad("Verschieben fehlgeschlagen: " + r.error.message);
        }
        // Künftige Einzel-/Probestunden auf dem neuen Wochenslot laut melden
        // (blockieren nicht – Kleana entscheidet, wie sie sie auflöst).
        const koll = await festeTerminKollisionen(wdNeu, zielHour, dauerMin, zielDatum);
        const sp = await getProfile(fa.student_id);
        const abDe = `${zielDatum.slice(8, 10)}.${zielDatum.slice(5, 7)}.`;
        if (sp?.email && !ohneMail) { const em = sp.email, tl = await teamsLinkFuer(fa.student_id); after(() => mailZustellenOderMelden("Termin verschoben (fest, dauerhaft)", em, "Dein fester Termin wurde verschoben", mailTemplates.moved(`${DAY_NAMES[s.wd]} um ${fmtZeit(hour)} Uhr (wöchentlich)`, `${DAY_NAMES[wdNeu]} um ${fmtZeit(zielHour)} Uhr – jede Woche, ab ${abDe}`, fa.mode, tl))); }
        await syncLessons(true);
        // Ehrlich bleiben: Ein Schuljahresvertrag rechnet Terminliste und
        // Raten über die Verträge-Seite – die kennt den neuen Tag noch nicht.
        const vertrag = await laufenderVertrag(fa.student_id);
        const vHinweis = vertrag ? " Achtung: Der Vertrag (Terminliste & Raten) kennt den neuen Wochentag noch nicht – bitte auf der Verträge-Seite bei diesem Schüler „Termin wechseln“ ausführen." : "";
        return ok({ message: `Fester Termin dauerhaft verschoben: jetzt jeden ${DAY_NAMES[wdNeu]} um ${fmtZeit(zielHour)}, ab ${abDe}${ohneMail ? " Wie gewünscht KEINE Mail gesendet." : sp?.email ? " Mail gesendet." : " Achtung: keine E-Mail hinterlegt – bitte selbst Bescheid geben."}${vHinweis}${kollisionsText(koll)}` });
      }
      // Stunde eines FESTEN Termins: das Original-Datum wird als „verschoben"
      // freigegeben (KEIN Nachhol-Guthaben, KEINE Gutschrift), am Ziel
      // entsteht die ersetzende Einzelstunde – bewusst OHNE Verrechnung
      // (counted null): Es ist dieselbe, über den Vertrag bezahlte Stunde.
      if (s.fixedActive && !s.absageVon(s.fixedActive.student_id)) {
        const fa = s.fixedActive as { student_id: string; mode: string | null; dauer_min?: number };
        if (await zielBelegt(null, fa.student_id)) return bad("Der Ziel-Zeitraum ist schon belegt.");
        const { data: absRow, error: absErr } = await service().from("appointments").insert({
          student_id: fa.student_id, slot_date: date, hour, kind: "absage", status: "abgesagt",
          credited: false, note: `verschoben:${zielDatum}`,
        }).select("id").single();
        if (absErr || !absRow) return bad("Verschieben fehlgeschlagen: " + (absErr?.message || "unbekannt"));
        const { error: neuErr } = await service().from("appointments").insert({
          student_id: fa.student_id, slot_date: zielDatum, hour: zielHour, kind: "einzel",
          status: "bestaetigt", mode: fa.mode, dauer_min: dauerMin, counted: null,
        });
        if (neuErr) {
          // Halb verschoben wäre schlimmer als gar nicht – Freigabe zurücknehmen.
          await service().from("appointments").delete().eq("id", (absRow as { id: string }).id);
          return bad("Verschieben fehlgeschlagen: " + neuErr.message);
        }
        const sp = await getProfile(fa.student_id);
        if (sp?.email && !ohneMail) { const em = sp.email, tl = await teamsLinkFuer(fa.student_id); after(() => mailZustellenOderMelden("Termin verschoben (fest)", em, "Dein Termin wurde verschoben", mailTemplates.moved(prettyDate(date, hour), nachher, fa.mode, tl))); }
        await syncLessons(true);
        return ok({ message: `Verschoben auf ${nachher} – der feste Wochentermin bleibt, nur diese eine Stunde ist verlegt.${ohneMail ? " Wie gewünscht KEINE Mail gesendet." : sp?.email ? " Mail gesendet." : " Achtung: keine E-Mail hinterlegt – bitte selbst Bescheid geben."}` });
      }
      return bad("Hier ist kein Termin zum Verschieben.");
    }
    if (action === "block") {
      // Blockieren minutengenau: Start im 5-Minuten-Raster, Dauer ab 5 Min.
      // Optional mit privatem Titel (z. B. „Arzt"): Den sieht NUR Kleana –
      // Schüler und Öffentlichkeit sehen weiterhin bloß „belegt". So braucht
      // sie keinen zweiten Kalender für eigene Termine, und die
      // Termin-Erinnerungen wissen auch von diesen Terminen.
      if (!validSlot || hour + dauerMin / 60 > schluss) return bad("Ungültiger Slot.");
      const titel = String(body.titel || "").trim().replace(/[<>|]/g, "/").slice(0, 60) || null;
      // Erinnerungs-Vorlauf in Minuten, frei wählbar je Termin (nur mit Titel
      // sinnvoll; 0 = keine Erinnerung, nichts gewählt = Standard 15 Min.).
      // Gespeichert HINTER dem Titel in der Notiz als „|vl:<Minuten>" – das
      // Trennzeichen | kann im Titel nicht vorkommen (wird oben ersetzt).
      // NICHT ins counted-Feld: dort erlaubt die Datenbank per Check nur die
      // Verrechnungswerte (Kleanas erster Versuch scheiterte genau daran).
      const vlRoh = Number(body.vorlaufMin);
      const vorlauf = titel && Number.isFinite(vlRoh) && [0, 5, 15, 30, 60, 120, 1440].includes(vlRoh) ? vlRoh : null;
      const s = await inspectSlot(date, hour);
      if (s.block || s.weeklyBlock) return ok({ message: "Bereits geblockt." });
      if (await slotKonflikt(date, hour, dauerMin)) return bad("Zeitraum ist belegt – kann nicht geblockt werden.");
      { const { error } = await service().from("appointments").insert({
          student_id: null, slot_date: date, hour, kind: "block", status: "bestaetigt", dauer_min: dauerMin,
          note: titel ? (vorlauf === null ? titel : `${titel}|vl:${vorlauf}`) : null,
        });
        if (error) return bad("Blockieren fehlgeschlagen: " + error.message); }
      const endeMin = Math.round(hour * 60 + dauerMin);
      const ende = `${String(Math.floor(endeMin / 60)).padStart(2, "0")}:${String(endeMin % 60).padStart(2, "0")}`;
      const vlText = vorlauf === 0 ? "Ohne Erinnerung."
        : vorlauf === 1440 ? "Erinnerung 1 Tag vorher."
        : vorlauf === 120 ? "Erinnerung 2 Stunden vorher."
        : vorlauf === 60 ? "Erinnerung 1 Stunde vorher."
        : vorlauf ? `Erinnerung ${vorlauf} Minuten vorher.`
        : "Erinnerung ca. 15 Minuten vorher.";
      return ok({ message: titel
        ? `Eingetragen: „${titel}“ ${fmtZeit(hour)}–${ende}. Nur du siehst den Titel – alle anderen sehen „belegt“. ${vlText}`
        : `Geblockt: ${fmtZeit(hour)}–${ende} (nur dieses Datum).` });
    }
    // Mehrere ganze Tage auf einmal blockieren (z. B. Abwesenheits-Woche):
    // Jeder Tag bekommt EINEN Block über die kompletten Öffnungszeiten –
    // niemand kann dann Nachhol-, Zusatz- oder Probestunden buchen. Tage,
    // an denen noch etwas im Kalender steht (Termin oder eigener Block),
    // werden übersprungen und gemeldet. Freigeben geht wie bei jedem
    // Block: im Kalender antippen → freigeben.
    if (action === "tageBlockieren") {
      const von = String(body.von || "").trim();
      const bis = String(body.bis || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(von) || !/^\d{4}-\d{2}-\d{2}$/.test(bis)) return bad("Bitte Von- und Bis-Datum wählen.");
      if (bis < von) return bad("Das Bis-Datum liegt vor dem Von-Datum.");
      const tage: string[] = [];
      for (let d = von; d <= bis; d = addDaysStr(d, 1)) {
        tage.push(d);
        if (tage.length > 31) return bad("Bitte höchstens 31 Tage am Stück blockieren.");
      }
      const geblockt: string[] = [], uebersprungen: string[] = [];
      for (const d of tage) {
        const tagSchluss = weekdayOf(d) < 5 ? 20 : 19;
        // Die Datenbank erlaubt höchstens 300 Minuten je Block
        // (appointments_dauer_min_check) – der Tag wird deshalb in mehrere
        // nahtlose Blöcke zerlegt (Mo–Fr: 8–13, 13–18, 18–20 Uhr).
        const stuecke: { hour: number; dauer: number }[] = [];
        for (let h = 8; h < tagSchluss;) {
          const dauer = Math.min(300, (tagSchluss - h) * 60);
          stuecke.push({ hour: h, dauer });
          h += dauer / 60;
        }
        let konflikt = false;
        for (const s of stuecke) {
          if (await slotKonflikt(d, s.hour, s.dauer)) { konflikt = true; break; }
        }
        if (konflikt) { uebersprungen.push(d); continue; }
        for (const s of stuecke) {
          const { error } = await service().from("appointments").insert({
            student_id: null, slot_date: d, hour: s.hour, kind: "block", status: "bestaetigt", dauer_min: s.dauer,
          });
          if (error) return bad("Blockieren fehlgeschlagen: " + error.message);
        }
        geblockt.push(d);
      }
      const de = (x: string) => `${x.slice(8, 10)}.${x.slice(5, 7)}.`;
      return ok({ message: `${geblockt.length} Tag(e) komplett geblockt${geblockt.length ? `: ${geblockt.map(de).join(", ")}` : ""}.`
        + (uebersprungen.length ? ` ⚠️ Übersprungen, weil dort noch etwas im Kalender steht (Termin oder Block): ${uebersprungen.map(de).join(", ")} – erst absagen/freigeben, dann noch einmal blockieren.` : "") });
    }

    if (action === "unblock") {
      if (!validSlot) return bad("Ungültiger Slot.");
      // Nicht per exakter Uhrzeit löschen: erst die Block-Zeilen des Tages
      // holen, den gemeinten Block mit Toleranz finden, dann gezielt über die
      // id löschen – und ehrlich melden, wenn nichts (mehr) zu löschen ist.
      const { data, error } = await service().from("appointments").select("id,hour,dauer_min,status").eq("slot_date", date).eq("kind", "block");
      if (error) return bad("Konnte die Blockierung nicht laden: " + error.message);
      const rows = ((data || []) as { id: string; hour: number; dauer_min: number | null; status: string }[])
        .filter((r) => r.status !== "abgesagt");
      const treffer = blockTreffer(rows, hour);
      if (!treffer.length) return bad("Hier ist keine Blockierung (mehr) – bitte die Seite neu laden.");
      const { error: de } = await service().from("appointments").delete().in("id", treffer.map((t) => t.id));
      if (de) return bad("Freigeben fehlgeschlagen: " + de.message);
      return ok({ message: "Slot wieder frei." });
    }
    if (action === "blockWeekly") {
      // Dauerhaft blockieren – minutengenau wie der Einmal-Block (z. B. 15 Min.)
      if (!validSlot || hour + dauerMin / 60 > schluss) return bad("Ungültiger Slot.");
      if (await slotKonflikt(date, hour, dauerMin)) return bad("Zeitraum ist belegt – kann nicht dauerhaft geblockt werden.");
      const wtag = weekdayOf(date);
      let { error } = await service().from("weekly_blocks").insert({ weekday: wtag, hour, dauer_min: dauerMin });
      if (error && /dauer_min|hour_check/i.test(error.message)) {
        // Die V6-Migration fehlt noch: ohne sie kennt die Tabelle keine Dauer
        // und nur volle/halbe Start-Stunden
        if (dauerMin === 60 && Number.isInteger(hour * 2)) {
          ({ error } = await service().from("weekly_blocks").insert({ weekday: wtag, hour }));
        } else {
          return bad("Dafür bitte zuerst das neue SQL „kalender_v6“ in Supabase ausführen (steht im Chat) – danach klappen freie Minuten auch bei Dauer-Blockierungen.");
        }
      }
      if (error && !/duplicate|unique/i.test(error.message)) return bad("Fehler: " + error.message);
      const endeMin = Math.round(hour * 60 + dauerMin);
      const ende = `${String(Math.floor(endeMin / 60)).padStart(2, "0")}:${String(endeMin % 60).padStart(2, "0")}`;
      return ok({ message: `Dauerhaft geblockt – jeden ${DAY_NAMES[wtag]} ${fmtZeit(hour)}–${ende}.` });
    }
    if (action === "unblockWeekly") {
      if (!validSlot) return bad("Ungültiger Slot.");
      // Wie beim Einmal-Block: mit Toleranz finden, über die id löschen,
      // Fehlschläge nicht verschlucken. select("*"): dauer_min gibt es erst
      // ab der V6-Migration.
      const { data, error } = await service().from("weekly_blocks").select("*").eq("weekday", weekdayOf(date));
      if (error) return bad("Konnte die Dauer-Blockierung nicht laden: " + error.message);
      const treffer = blockTreffer((data || []) as { id: string; hour: number; dauer_min?: number | null }[], hour);
      if (!treffer.length) return bad("Hier ist keine Dauer-Blockierung (mehr) – bitte die Seite neu laden.");
      const { error: de } = await service().from("weekly_blocks").delete().in("id", treffer.map((t) => t.id));
      if (de) return bad("Aufheben fehlgeschlagen: " + de.message);
      return ok({ message: "Dauer-Blockierung aufgehoben." });
    }
    if (action === "createStudent") {
      const name = String(body.name || "").trim();
      const email = String(body.email || "").trim().toLowerCase();
      if (!name || !email) return bad("Name und E-Mail erforderlich.");
      const password = "LMA-" + crypto.randomUUID().slice(0, 8) + "!7";
      const { data: created, error } = await service().auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } });
      let userId = created?.user?.id || "";
      if (error && /already|registered|exists|taken/i.test(error.message)) {
        // Geschwister-Kind: gleiche Eltern-E-Mail wie ein bestehendes Konto.
        // Der Login läuft intern über eine Ersatz-Adresse; eingeloggt wird
        // weiter mit der echten E-Mail – das Passwort entscheidet, welches
        // Kind gemeint ist. Alle Mails gehen an die echte Adresse.
        const ersatz = `kind-${crypto.randomUUID().slice(0, 12)}@login.lernemitanna.de`;
        const r2 = await service().auth.admin.createUser({ email: ersatz, password, email_confirm: true, user_metadata: { name, familien_email: email } });
        if (r2.error || !r2.data.user) return bad("Konnte Zugang nicht anlegen: " + (r2.error?.message || "unbekannt"));
        userId = r2.data.user.id;
      } else if (error || !userId) return bad("Konnte Zugang nicht anlegen: " + (error?.message || "unbekannt"));
      { const { error: pe } = await service().from("profiles").insert({ user_id: userId, name, email, role: "student" }); if (pe) return bad("Profil konnte nicht angelegt werden: " + pe.message); }
      const mail = await sendMail(email, "Dein Zugang zum Terminkalender", mailTemplates.invite(name, email, password));
      const info = mail.ok
        ? "Die Einladung mit dem Passwort wurde auch per Mail an den Schüler gesendet (ggf. Spam-Ordner prüfen)."
        : `Mail nicht gesendet – Grund: ${mail.error}. Bitte gib dem Schüler das Passwort oben selbst weiter.`;
      return ok({ message: `Schüler ${name} angelegt.\n\nAnmeldename: ${name}\nStart-Passwort: ${password}\nE-Mail (für Benachrichtigungen): ${email}\n\n${info}\nEingeloggt wird mit dem Namen und dem Passwort. Der Schüler kann das Passwort nach dem ersten Login selbst ändern.`, password });
    }
    if (action === "overview") {
      const sb = service();
      // "*" statt fester Spalten: teams_link kommt erst mit der V7-Migration.
      // deleted_at (Sicherheit V1) erst versucht zu filtern, sonst ohne Filter
      // weiter – so bricht nichts, solange die Migration noch nicht lief.
      let studsRes = await sb.from("profiles").select("*").eq("role", "student").is("deleted_at", null).order("name");
      if (studsRes.error) studsRes = await sb.from("profiles").select("*").eq("role", "student").order("name");
      const studs = studsRes.data;
      const { data: fx } = await sb.from("fixed_slots").select("student_id,weekday,hour,mode,dauer_min").eq("status", "aktiv");
      const { data: allAppts } = await sb.from("appointments").select("student_id,slot_date,hour,kind,credited,counted,note,status,abrechnung_id").order("slot_date", { ascending: false }).limit(2000);
      const apptsByStudent = new Map<string, { slot_date: string; hour: number; kind: string; credited: boolean; counted: string | null; note: string | null; status: string }[]>();
      (allAppts || []).forEach((a: { student_id: string | null; slot_date: string; hour: number; kind: string; credited: boolean; counted: string | null; note: string | null; status: string }) => {
        if (!a.student_id) return;
        const arr = apptsByStudent.get(a.student_id) || []; arr.push(a); apptsByStudent.set(a.student_id, arr);
      });
      const fixByStudent = new Map<string, string[]>();
      // In Wochentag-Reihenfolge anzeigen (Di vor Do), nicht in der
      // zufaelligen Reihenfolge, in der die Termine gebucht wurden.
      const fxSortiert = ([...(fx || [])] as { student_id: string; weekday: number; hour: number; mode: string | null; dauer_min: number }[])
        .sort((a, b) => a.weekday - b.weekday || Number(a.hour) - Number(b.hour));
      fxSortiert.forEach((f: { student_id: string; weekday: number; hour: number; mode: string | null; dauer_min: number }) => {
        const arr = fixByStudent.get(f.student_id) || [];
        const m = f.mode === "online" ? " · online" : f.mode === "vor_ort" ? " · vor Ort" : "";
        const d = Number(f.dauer_min) || 60;
        arr.push(`${DAY_NAMES[f.weekday]} ${fmtZeit(Number(f.hour))}${d !== 60 ? ` (${d} Min.)` : ""}${m}`);
        fixByStudent.set(f.student_id, arr);
      });
      const rows = (studs || []).map((p: { user_id: string; name: string; email?: string | null; minus_hours: number; plus_hours: number; makeup_credits: number; teams_link?: string | null }) => {
        const d = groupBalanceDates(apptsByStudent.get(p.user_id) || [], { minus: p.minus_hours, plus: p.plus_hours, nach: p.makeup_credits });
        return {
          id: p.user_id, name: p.name, fix: (fixByStudent.get(p.user_id) || []).join(", ") || "—",
          minus: p.minus_hours, plus: p.plus_hours, nach: p.makeup_credits,
          minusD: d.minus, plusD: d.plus, nachD: d.nach,
          teams: p.teams_link || null,
          // E-Mail mit anzeigen: Bei gleichen Vornamen (zwei Sophies) ist sie
          // das einzige Merkmal, an dem Kleana die Konten unterscheiden kann.
          email: p.email || null,
        };
      });
      // Kleanas eigener Link = Standard für alle ohne eigenen Link
      const teamsDefault = (prof as Profile & { teams_link?: string | null }).teams_link || null;
      return ok({ students: rows, teamsDefault });
    }

    if (action === "exportKalenderCsv") {
      // Eigene Sicherheitskopie für Kleana: pro Vertrag/Schüler offene
      // Minus-Stunden, fester Wochentermin und alle Absagen/Nachholtermine –
      // dieselben Zahlen wie in der Übersicht oben, nur als CSV zum Behalten.
      const sb = service();
      let studsRes = await sb.from("profiles").select("*").eq("role", "student").is("deleted_at", null).order("name");
      if (studsRes.error) studsRes = await sb.from("profiles").select("*").eq("role", "student").order("name");
      const studs = studsRes.data || [];
      const [fxRes, allApptsRes] = await Promise.all([
        sb.from("fixed_slots").select("student_id,weekday,hour,mode,dauer_min").eq("status", "aktiv"),
        sb.from("appointments").select("student_id,slot_date,hour,kind,credited,counted,note,status,abrechnung_id").order("slot_date", { ascending: false }).limit(5000),
      ]);
      const apptsByStudent = new Map<string, { slot_date: string; hour: number; kind: string; credited: boolean; counted: string | null; note: string | null; status: string }[]>();
      (allApptsRes.data || []).forEach((a: { student_id: string | null; slot_date: string; hour: number; kind: string; credited: boolean; counted: string | null; note: string | null; status: string }) => {
        if (!a.student_id) return;
        const arr = apptsByStudent.get(a.student_id) || []; arr.push(a); apptsByStudent.set(a.student_id, arr);
      });
      const fixByStudent = new Map<string, string>();
      (fxRes.data || []).forEach((f: { student_id: string; weekday: number; hour: number; mode: string | null; dauer_min: number }) => {
        const m = f.mode === "online" ? " (online)" : f.mode === "vor_ort" ? " (vor Ort)" : "";
        const d = Number(f.dauer_min) || 60;
        fixByStudent.set(f.student_id, `${DAY_NAMES[f.weekday]} ${fmtZeit(Number(f.hour))}${d !== 60 ? ` ${d} Min.` : ""}${m}`);
      });
      const zelle = (v: string) => `"${v.replace(/"/g, '""')}"`;
      const zeilen = [["Schüler", "Fester Wochentermin", "Minus-Stunden offen", "Plus-Stunden", "Nachhol-Guthaben offen", "Minus-Termine (Absagen)", "Plus-Termine", "Nachhol-Termine (Kleana-Absagen)"].map(zelle).join(",")];
      (studs as { user_id: string; name: string; minus_hours: number; plus_hours: number; makeup_credits: number }[]).forEach((p) => {
        const d = groupBalanceDates(apptsByStudent.get(p.user_id) || [], { minus: p.minus_hours, plus: p.plus_hours, nach: p.makeup_credits });
        zeilen.push([
          p.name, fixByStudent.get(p.user_id) || "kein fester Termin",
          String(p.minus_hours), String(p.plus_hours), String(p.makeup_credits),
          d.minus.join(" | "), d.plus.join(" | "), d.nach.join(" | "),
        ].map(zelle).join(","));
      });
      return ok({ csv: "﻿" + zeilen.join("\r\n"), dateiname: `kalenderstand-${new Date().toISOString().slice(0, 10)}.csv` });
    }

    if (action === "deletedStudents") {
      // Entfernte Schüler wieder anzeigbar machen – nichts ist endgültig weg.
      const r = await service().from("profiles").select("user_id,name,deleted_at")
        .eq("role", "student").not("deleted_at", "is", null).order("deleted_at", { ascending: false });
      if (r.error) return ok({ students: [] }); // Migration fehlt noch – einfach leer
      return ok({ students: (r.data || []).map((p: { user_id: string; name: string; deleted_at: string }) => ({ id: p.user_id, name: p.name, deletedAt: p.deleted_at })) });
    }

    if (action === "adjustBalance") {
      const sid = String(body.studentId || "");
      const field = String(body.field || "");
      const delta = Number(body.delta);
      if (!["makeup", "plus", "minus"].includes(field) || (delta !== 1 && delta !== -1)) return bad("Ungültig.");
      const p = await getProfile(sid);
      if (!p || p.role === "admin") return bad("Nicht gefunden.");
      const col = field === "makeup" ? "makeup_credits" : field === "plus" ? "plus_hours" : "minus_hours";
      const cur = field === "makeup" ? p.makeup_credits : field === "plus" ? p.plus_hours : p.minus_hours;
      let nv = cur + delta;
      if (nv < 0) nv = 0;
      if (field === "minus" && nv > MAX_MINUS) nv = MAX_MINUS;
      await service().from("profiles").update({ [col]: nv }).eq("user_id", sid);
      return ok({ message: "Aktualisiert." });
    }
    // Die frühere Gruppen-Ansicht „studentHistory" ist durch „stundenVerlauf"
    // ersetzt: Sie zeigte verrechnete Plusstunden nicht mehr (counted wird
    // umgewidmet) – zwei Logiken für dieselbe Frage hätten weiter auseinander
    // gedriftet. Kleana sieht jetzt denselben kompletten Verlauf wie die Familie.
    if (action === "adminInbox") {
      const sb = service();
      // Absagen: mehr laden als gezeigt wird, denn mit ✕ ausgeblendete
      // ("gesehene") fallen gleich noch raus
      const [pendRes, pfixRes, cancRes, stornoRes, profRes, gesehenWert] = await Promise.all([
        sb.from("appointments").select("student_id,slot_date,hour,kind,mode,note").eq("status", "angefragt").order("slot_date"),
        // "*" statt fester Spalten: ab_datum (Wunsch-Starttag der Familie)
        // kommt erst mit der V8-Migration – ohne sie darf nichts fehlschlagen.
        sb.from("fixed_slots").select("*").eq("status", "angefragt"),
        sb.from("appointments").select("id,student_id,slot_date,hour,credited,note").eq("kind", "absage").order("slot_date", { ascending: false }).limit(60),
        // Stornierte EINZEL-Buchungen: Die kennen keine „absage"-Zeile und
        // fehlten deshalb komplett in dieser Liste – Kleana erfuhr von der
        // Absage einer gebuchten Stunde schlicht nichts. Der Zeitpunkt steckt
        // seit dem Storno-Vermerk in der Notiz.
        sb.from("appointments").select("id,student_id,slot_date,hour,note").eq("kind", "einzel").eq("status", "abgesagt").like("note", "storno:%").order("slot_date", { ascending: false }).limit(30),
        sb.from("profiles").select("user_id,name,email"),
        ladeEinstellung(SCHLUESSEL_ABSAGEN_GESEHEN),
      ]);
      const profs = (profRes.data || []) as { user_id: string; name: string; email?: string | null }[];
      const nameOf = (id: string | null) => (id ? profs.find((p) => p.user_id === id)?.name : null) || "—";
      // E-Mail zur Anfrage: unterscheidet Schüler mit gleichem Vornamen.
      const mailOf = (id: string | null) => (id ? profs.find((p) => p.user_id === id)?.email : null) || null;
      const pend = (pendRes.data || []) as { student_id: string | null; slot_date: string; hour: number; kind: string; mode: string | null; note: string | null }[];
      const pfix = (pfixRes.data || []) as { student_id: string; weekday: number; hour: number; mode: string | null; ab_datum?: string | null }[];
      const canc = (cancRes.data || []) as { id: string; student_id: string | null; slot_date: string; hour: number; credited: boolean; note: string | null }[];
      const storni = (stornoRes.data || []) as { id: string; student_id: string | null; slot_date: string; hour: number; note: string | null }[];
      const requests = [
        ...pend.map((p) => ({ date: p.slot_date, hour: p.hour, who: p.student_id ? nameOf(p.student_id) : ((p.note || "").split("|")[0] + " (Probe)"), kind: p.kind, mode: p.mode, mail: p.student_id ? mailOf(p.student_id) : (p.note || "").split("|")[1] || null })),
        // ab = Wunsch-Starttag der Familie (z. B. „ab 07.10."). Ohne ihn zeigte
        // die Liste nur „jeden Mi" und das Bestätigungs-Fenster sprang zum
        // NÄCHSTEN Mittwoch – Kleana sah ein anderes Datum als in der Mail.
        ...pfix.map((f) => ({ weekday: f.weekday, hour: f.hour, who: nameOf(f.student_id), kind: "fix", mode: f.mode, ab: f.ab_datum || null, mail: mailOf(f.student_id) })),
      ];
      const gesehen = new Set(gesehenListe(gesehenWert));
      const cancellations = [
        ...canc.map((c) => ({ id: c.id, date: c.slot_date, hour: c.hour, who: nameOf(c.student_id), credited: c.credited, byAnna: c.note === NOTE_ANNA_CANCEL || c.note === NOTE_ANNA_CANCEL_PLUS, plusVerr: c.note === "plusverrechnet" || c.note === NOTE_ANNA_CANCEL_PLUS, einzel: false, wann: null as string | null,
          // Verschobene Fest-Stunde: kein „abgesagt", sondern „verlegt auf …".
          verschobenAuf: (c.note || "").startsWith("verschoben:") ? (c.note || "").slice("verschoben:".length) : null })),
        ...storni.map((c) => ({ id: c.id, date: c.slot_date, hour: c.hour, who: nameOf(c.student_id), credited: false, byAnna: false, plusVerr: false, einzel: true, wann: (c.note || "").slice("storno:".length) || null, verschobenAuf: null as string | null })),
      ]
        .sort((a, b) => b.date.localeCompare(a.date))
        .filter((c) => !gesehen.has(c.id))
        .slice(0, 15);
      return ok({ inbox: { requests, cancellations } });
    }
    if (action === "absageGesehen") {
      // ✕ in der Absagen-Liste: Eintrag nur AUSBLENDEN – an der Absage selbst
      // (Minus, Verlauf, Kalender) ändert sich nichts
      const id = String(body.id || "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) return bad("Nicht gefunden.");
      const bisher = gesehenListe(await ladeEinstellung(SCHLUESSEL_ABSAGEN_GESEHEN));
      const gespeichert = await speichereEinstellung(SCHLUESSEL_ABSAGEN_GESEHEN, JSON.stringify(mitGesehen(bisher, id)));
      if (!gespeichert) return bad("Konnte das nicht speichern – bitte nochmal versuchen.");
      return ok({});
    }

    // ---- Termin-Erinnerungen (Web Push, nur für Kleana) --------------------
    if (action === "pushAn") {
      const abo = body.abo as PushAbo | undefined;
      if (!abo || typeof abo.endpoint !== "string" || typeof abo.keys?.p256dh !== "string" || typeof abo.keys?.auth !== "string") {
        return bad("Die Geräte-Anmeldung kam unvollständig an – bitte noch einmal versuchen.");
      }
      if (!(await aboSpeichern({ endpoint: abo.endpoint, keys: { p256dh: abo.keys.p256dh, auth: abo.keys.auth } }))) {
        return bad("Konnte das Gerät nicht speichern – bitte noch einmal versuchen.", 500);
      }
      // Direkt eine Probe-Nachricht: So sieht Kleana sofort, ob alles klappt
      // (und ob VAPID_PRIVATE_KEY in Vercel gesetzt ist).
      const probe = await pushAnKleana("🔔 Erinnerungen sind an!", "Du bekommst jetzt ca. 15 Minuten vor jedem Termin eine Nachricht auf dieses Gerät.");
      return ok({ message: probe.gesendet
        ? "Erinnerungen aktiviert – die Probe-Nachricht müsste gerade angekommen sein."
        : `Gerät gespeichert, aber die Probe-Nachricht kam nicht durch: ${probe.fehler || "unbekannter Grund"}` });
    }
    if (action === "pushAus") {
      const endpoint = String(body.endpoint || "");
      if (!endpoint) return bad("Kein Gerät angegeben.");
      await aboEntfernen(endpoint);
      return ok({ message: "Erinnerungen für dieses Gerät ausgeschaltet." });
    }
    if (action === "pushTest") {
      const r = await pushAnKleana("🔔 Probe-Erinnerung", "So sehen deine Termin-Erinnerungen aus.");
      return r.gesendet ? ok({ message: `Probe-Nachricht an ${r.gesendet} Gerät(e) gesendet.` }) : bad(r.fehler || "Versand fehlgeschlagen.");
    }

    return bad("Unbekannte Aktion.");
  } catch (e) {
    console.error("[kalender] error:", e instanceof Error ? e.stack : String(e));
    return bad("Server-Fehler. Bitte erneut versuchen.", 500);
  }
}
