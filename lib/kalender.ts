// =============================================================================
// Terminkalender – gemeinsame Server-Logik (Supabase, Auth, E-Mail, Regeln)
// Wird von app/api/kalender/route.ts genutzt. NUR serverseitig!
// =============================================================================
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { relevanteFreieTage, type FreierZeitraum } from "./schuljahr-kern.ts";

// --- Konstanten -------------------------------------------------------------
export const ADMIN_EMAIL = (process.env.KALENDER_ADMIN_EMAIL || "lernemitanna@outlook.com").toLowerCase();
// Halbstunden-Raster: 8, 8.5 (=8:30), 9, … 19.5 (=19:30). Kommazahl = :30.
export const HOURS: number[] = [];
for (let h = 8; h <= 19.5; h += 0.5) HOURS.push(h);
// Schnellwahl-Vorschläge für die Stundenlänge; frei eintippbar ist alles
// von 15 bis 240 Minuten in 5-Minuten-Schritten (wie in Outlook)
export const DAUERN = [30, 45, 60, 90];
export function dauerOk(min: number): boolean {
  return Number.isInteger(min) && min >= 5 && min <= 300;
}
// Liegt eine (Komma-)Stunde auf einer vollen Minute? (16.55 = 16:33)
export function feinRasterOk(hour: number): boolean {
  return Number.isFinite(hour) && Math.abs(hour * 60 - Math.round(hour * 60)) < 0.01;
}
// Meinen zwei (Komma-)Stunden dieselbe Uhrzeit? Verglichen wird mit einer
// halben Minute Toleranz: Kommazahl-Stunden wie 09:05 (= 9.0833…) können auf
// dem Weg Datenbank → Anzeige → Klick winzig abweichen, und ein exakter
// Vergleich ließe dann z. B. das Freigeben einer Blockierung ins Leere laufen.
export function gleicheStunde(a: number, b: number): boolean {
  return Math.abs(a - b) < 1 / 120;
}
// Uhrzeit als Minuten-Schlüssel (ganze Minute) – für Vergleichs-Maps, damit
// Werte aus verschiedenen Tabellen nie an der Gleitkomma-Darstellung scheitern
export function minutenSchluessel(hour: number | string): number {
  return Math.round(Number(hour) * 60);
}
// Welche Block-Zeilen meint der Klick auf "Freigeben"? Getroffen ist ein
// Block, dessen Start der geklickten Zeit entspricht (halbe Minute Toleranz)
// – oder in dessen Zeitraum die geklickte Zeit fällt (falls statt des Starts
// eine überdeckte Rasterzelle ankommt).
export function blockTreffer<T extends { hour: number | string; dauer_min?: number | null }>(
  rows: T[], hour: number,
): T[] {
  return rows.filter((r) => {
    const start = Number(r.hour);
    const ende = start + (Number(r.dauer_min) || 60) / 60;
    return gleicheStunde(start, hour) || (hour > start && hour < ende);
  });
}
export const DAY_NAMES = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const MAIL_FROM = process.env.KALENDER_FROM || "Lerne mit Anna <kalender@lernemitanna.de>";
const APP_URL = process.env.KALENDER_URL || "https://lernflix.lernemitanna.de/kalender";

// --- Supabase-Clients -------------------------------------------------------
let _service: SupabaseClient | null = null;
export function service(): SupabaseClient {
  if (_service) return _service;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY fehlen");
  _service = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return _service;
}
let _auth: SupabaseClient | null = null;
function authClient(): SupabaseClient {
  if (_auth) return _auth;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL / SUPABASE_ANON_KEY fehlen");
  _auth = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return _auth;
}

// --- Auth -------------------------------------------------------------------
export type Profile = {
  user_id: string; name: string; email: string | null; role: "student" | "admin";
  minus_hours: number; plus_hours: number; makeup_credits: number;
};

export async function signIn(email: string, password: string) {
  const { data, error } = await authClient().auth.signInWithPassword({ email, password });
  if (error || !data.session) return null;
  return data.session; // access_token, refresh_token, expires_at
}
// Familien-Login: Geschwister teilen sich die Eltern-E-Mail, jedes Kind hat
// sein eigenes Passwort. Das zweite Konto läuft intern über eine
// Ersatz-Adresse – hier probieren wir alle Konten zu dieser E-Mail durch,
// das Passwort entscheidet, welches Kind sich einloggt.
// Login mit Name ODER E-Mail: Kinder loggen sich einfach mit ihrem Namen
// ein (Vorname reicht, Groß/Klein egal); die E-Mail bleibt für Einladung
// und Benachrichtigungen. Bei gleichen Namen entscheidet das Passwort.
/**
 * Entfernte (soft-deleted) Konten dürfen sich NIE einloggen – auch dann
 * nicht, wenn das Passwort-Verwürfeln beim Entfernen fehlgeschlagen sein
 * sollte. Fehlt die Sicherheit-V1-Migration (kein deleted_at), läuft der
 * Login normal weiter.
 */
async function kontoEntfernt(userId: string): Promise<boolean> {
  const { data, error } = await service().from("profiles")
    .select("deleted_at").eq("user_id", userId).maybeSingle();
  if (error) return false;
  return !!(data as { deleted_at?: string | null } | null)?.deleted_at;
}

export async function signInFlexibel(eingabe: string, password: string) {
  if (eingabe.includes("@")) return signInFamilie(eingabe, password);
  const gesucht = eingabe.trim().toLowerCase();
  if (!gesucht) return null;
  // Entfernte (soft-deleted) Konten dürfen sich nicht mehr per Name einloggen.
  // deleted_at kommt erst mit der Sicherheit-V1-Migration – ohne sie einfach
  // ohne Filter weiterlaufen (kein Login-Ausfall wegen fehlender Migration).
  let r = await service().from("profiles").select("user_id,name").is("deleted_at", null);
  if (r.error) r = await service().from("profiles").select("user_id,name");
  const { data } = r;
  for (const p of (data || []) as { user_id: string; name: string }[]) {
    const voll = (p.name || "").trim().toLowerCase();
    if (voll !== gesucht && voll.split(/\s+/)[0] !== gesucht) continue;
    const { data: u } = await service().auth.admin.getUserById(p.user_id);
    if (!u?.user?.email) continue;
    const s = await signIn(u.user.email, password);
    if (s) return s;
  }
  return null;
}
export async function signInFamilie(email: string, password: string) {
  const direkt = await signIn(email, password);
  // Auch der E-Mail-Weg prüft deleted_at – vorher tat das nur der Name-Weg,
  // und ein entferntes Konto mit bekanntem Passwort kam noch hinein.
  if (direkt) return (await kontoEntfernt(direkt.user.id)) ? null : direkt;
  const { data } = await service().from("profiles").select("user_id").eq("email", email);
  for (const p of (data || []) as { user_id: string }[]) {
    if (await kontoEntfernt(p.user_id)) continue;
    const { data: u } = await service().auth.admin.getUserById(p.user_id);
    const authMail = u?.user?.email;
    if (!authMail || authMail === email) continue; // schon probiert
    const s = await signIn(authMail, password);
    if (s) return s;
  }
  return null;
}
export async function refresh(refresh_token: string) {
  const { data, error } = await authClient().auth.refreshSession({ refresh_token });
  if (error || !data.session) return null;
  return data.session;
}
export async function userFromToken(token: string): Promise<User | null> {
  const { data, error } = await service().auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
}
export async function getProfile(userId: string): Promise<Profile | null> {
  const { data } = await service().from("profiles").select("*").eq("user_id", userId).maybeSingle();
  return (data as Profile) || null;
}
// Entfernte Konten: Kleana sperrt beim „Entfernen" nur das Passwort – ein noch
// eingeloggtes Gerät behält aber seinen Token samt Refresh-Token. Deshalb muss
// JEDER Sitzungs-Pfad zusätzlich prüfen, ob das Konto entfernt wurde. (Nur für
// die Sitzung des Aufrufers gedacht; Admin-Aktionen auf entfernte Schüler,
// z. B. Wiederherstellen, laufen bewusst weiter über getProfile direkt.
// Das private kontoEntfernt(userId) oben ist der Login-Zwilling dazu.)
export function profilEntfernt(p: Profile | null): boolean {
  return !!p && !!(p as Profile & { deleted_at?: string | null }).deleted_at;
}

// --- Datum / Zeit (Europe/Berlin-bewusst, ohne externe Lib) -----------------
const pad = (n: number) => String(n).padStart(2, "0");
export function addDaysStr(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d) + n * 86400000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
// Wochentag 0=Mo .. 6=So
export function weekdayOf(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}
// Öffnungszeiten: Mo–Fr bis 20:00, Sa/So bis 19:00. Ein Termin passt, wenn
// Start UND Ende innerhalb liegen (dauerMin=30 prüft die einzelne Rasterzelle).
export function isOpen(weekday: number, hour: number, dauerMin = 30): boolean {
  const schluss = weekday < 5 ? 20 : 19;
  return hour >= 8 && hour * 2 === Math.floor(hour * 2) && hour + dauerMin / 60 <= schluss;
}
// "14:00" / "14:30" / "16:15" – minutengenau aus der Kommazahl-Stunde
export function fmtZeit(hour: number): string {
  const m = Math.round(hour * 60);
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}
// UTC-Instant der Berliner Wandzeit dateStr+hour (hour darf 14.5 = 14:30 sein)
export function berlinInstant(dateStr: string, hour: number): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, 0, 0) + hour * 3600000;
  const g = new Date(guess);
  const asUTC = new Date(g.toLocaleString("en-US", { timeZone: "UTC" })).getTime();
  const asBerlin = new Date(g.toLocaleString("en-US", { timeZone: "Europe/Berlin" })).getTime();
  return guess - (asBerlin - asUTC);
}
export function hoursUntil(dateStr: string, hour: number): number {
  return (berlinInstant(dateStr, hour) - Date.now()) / 3600000;
}
export function prettyDate(dateStr: string, hour: number): string {
  const [, m, d] = dateStr.split("-").map(Number);
  return `${DAY_NAMES[weekdayOf(dateStr)]} ${pad(d)}.${pad(m)}. um ${fmtZeit(hour)}`;
}

// --- E-Mail (Resend, best-effort) ------------------------------------------
/** Anhang für sendMail: Dateiname und Inhalt als Bytes. */
export type MailAnhang = { filename: string; content: Buffer };

export async function sendMail(
  to: string, subject: string, html: string, replyTo?: string,
  opt?: { anhaenge?: MailAnhang[]; kopieAn?: string },
): Promise<{ ok: boolean; error?: string }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, error: "RESEND_API_KEY fehlt in den Vercel-Umgebungsvariablen" };
  if (!to) return { ok: false, error: "keine Empfänger-Adresse" };
  try {
    // Die Adresse ist einstellbar, damit ein Testlauf die E-Mails abfangen
    // kann, ohne sie wirklich zu verschicken. Ohne die Variable bleibt es
    // beim echten Dienst – im Betrieb ändert sich dadurch nichts.
    const r = await fetch(process.env.RESEND_URL || "https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: MAIL_FROM, to, subject, html,
        ...(replyTo ? { reply_to: replyTo } : {}),
        ...(opt?.kopieAn ? { bcc: opt.kopieAn } : {}),
        // Resend erwartet den Inhalt als Base64-Zeichenkette.
        ...(opt?.anhaenge?.length
          ? { attachments: opt.anhaenge.map((a) => ({ filename: a.filename, content: a.content.toString("base64") })) }
          : {}),
      }),
    });
    if (r.ok) return { ok: true };
    const txt = await r.text().catch(() => "");
    return { ok: false, error: `Resend ${r.status}: ${txt.slice(0, 220)}` };
  } catch (e) {
    return { ok: false, error: String(e).slice(0, 200) };
  }
}
/**
 * Familien-Mail verschicken und einen Fehlschlag NIE lautlos verschlucken:
 * Klappt der Versand nicht, wird das geloggt und Kleana bekommt eine
 * Warnmail, damit sie selbst nachfassen kann. Für Mails an Kleana selbst
 * unnötig – dort bleibt es beim einfachen sendMail.
 */
export async function mailZustellenOderMelden(
  kontext: string, to: string, subject: string, html: string,
  opt?: { anhaenge?: MailAnhang[]; kopieAn?: string },
): Promise<{ ok: boolean; error?: string }> {
  const r = await sendMail(to, subject, html, undefined, opt);
  if (!r.ok && to.toLowerCase() !== ADMIN_EMAIL) {
    console.error(`[mail] ${kontext} an ${to} fehlgeschlagen:`, r.error);
    await sendMail(ADMIN_EMAIL, "Mail nicht angekommen: " + kontext,
      `<p>Die Mail „${kontext}“ an <b>${to}</b> konnte nicht gesendet werden:</p>
       <p style="color:#a12a2a">${r.error}</p>
       <p>Bitte am besten selbst kurz nachfassen.</p>`);
  }
  return r;
}

// knopf: ohne Angabe wie bisher „Zum Kalender"; null = gar kein Knopf
// (z. B. Info-Abend-Mails an Eltern, die keinen Kalender-Zugang haben).
export function wrapMail(title: string, body: string, knopf?: { href: string; text: string } | null): string {
  const k = knopf === undefined ? { href: APP_URL, text: "Zum Kalender" } : knopf;
  return `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;color:#1a1a1a">
    <div style="background:linear-gradient(135deg,#2BB3C0,#3E7BB6);color:#fff;padding:22px 24px;border-radius:14px 14px 0 0">
      <div style="font-size:18px;font-weight:700">Lerne mit Anna</div></div>
    <div style="border:1px solid #eee;border-top:0;border-radius:0 0 14px 14px;padding:22px 24px">
      <h2 style="margin:0 0 12px;font-size:19px">${title}</h2>${body}
      ${k ? `<p style="margin:20px 0 0"><a href="${k.href}" style="display:inline-block;background:#2BB3C0;color:#fff;text-decoration:none;padding:11px 18px;border-radius:9px;font-weight:600">${k.text}</a></p>` : ""}
    </div></div>`;
}
const ADDRESS_HTML = `<div style="background:#f4f6f7;border-radius:10px;padding:14px;margin:14px 0"><b>📍 Adresse (vor Ort):</b><br>Stefan-George-Ring 24<br>81929 München<br>bei <b>Lerne mit Anna</b> bitte klingeln.</div>`;
const ONLINE_HTML = `<div style="background:#f4f6f7;border-radius:10px;padding:14px;margin:14px 0">💻 Der Termin findet <b>online</b> statt – du erhältst den Zugangslink rechtzeitig in einer separaten E-Mail.</div>`;
function contactBlock(mode?: string | null): string { return mode === "vor_ort" ? ADDRESS_HTML : mode === "online" ? ONLINE_HTML : ""; }

// Teams-Absatz für Bestätigungs-Mails (nur bei Online-Terminen mit Link)
const teamsBlock = (mode?: string | null, teams?: string | null) =>
  teams && mode !== "vor_ort"
    ? `<p style="margin:14px 0"><a href="${teams}" style="background:#4a5fbd;color:#fff;text-decoration:none;padding:11px 18px;border-radius:10px;font-weight:600;display:inline-block">📹 Hier klicken: In Microsoft Teams beitreten</a><br><span style="font-size:12px;color:#888">${teams}</span></p>`
    : "";

export const mailTemplates = {
  confirmed: (when: string, mode?: string | null, teams?: string | null, hinweis?: string) => wrapMail("Termin bestätigt ✓",
    `<p>Dein Termin am <b>${when}</b> ist bestätigt. Wir sehen uns!</p>`
    // z. B. „Am 21.09. ist die Zeit ausnahmsweise belegt" – die Familie soll
    // von einer Überschneidung nicht erst vor verschlossener Tür erfahren.
    + (hinweis ? `<p style="background:#fff3d6;border-radius:10px;padding:12px">⚠️ ${hinweis}</p>` : "")
    + teamsBlock(mode, teams) + contactBlock(mode)),
  probeConfirmed: (name: string, when: string, mode?: string | null, teams?: string | null) => wrapMail(`Danke, ${name}! 🎉`, `<p>Schön, dass du <b>Lerne mit Anna</b> kennenlernen möchtest! Deine <b>kostenlose Probestunde</b> am <b>${when}</b> ist bestätigt. Ich freue mich auf dich!</p>` + teamsBlock(mode, teams) + contactBlock(mode)),
  rejected: (when: string) => wrapMail("Termin abgesagt", `<p>Leider konnte dein angefragter Termin am <b>${when}</b> nicht bestätigt werden. Der Slot ist wieder frei – du kannst gern einen anderen wählen.</p>`),
  annaCancel: (when: string) => wrapMail("Termin verschoben", `<p>Dein Termin am <b>${when}</b> muss leider ausfallen. Du bekommst dafür eine <b>Nachhol-Stunde gutgeschrieben</b> (kein Minus) – buche einfach einen freien Slot.</p>`),
  moved: (von: string, nach: string, mode?: string | null, teams?: string | null) => wrapMail("Termin verschoben 🔀", `<p>Dein Termin am <b>${von}</b> wurde verschoben – er findet jetzt am <b>${nach}</b> statt. Alles andere bleibt gleich.</p>` + teamsBlock(mode, teams) + contactBlock(mode)),
  probeReceived: (name: string, when: string) => wrapMail(`Danke, ${name}!`, `<p>Deine <b>Probestunde</b> am <b>${when}</b> ist angefragt. Kleana bestätigt sie in Kürze – du bekommst dann eine Bestätigung per E-Mail.</p>`),
  invite: (name: string, email: string, password: string) => wrapMail(`Willkommen, ${name}!`,
    `<p>Kleana hat dir einen Zugang zum Terminkalender angelegt. Damit siehst du deine Stunden und kannst Termine buchen oder absagen.</p>
     <p style="background:#f4f6f7;border-radius:10px;padding:14px"><b>Anmeldename:</b> ${name}<br><b>Passwort:</b> ${password}</p>
     <p style="font-size:13px;color:#666">Einloggen geht mit dem Namen (oder der E-Mail ${email}) und dem Passwort. Bitte ändere dein Passwort nach dem ersten Login.</p>
     <p style="font-size:12px;color:#999">Wie wir mit euren Daten umgehen, steht in unserer <a href="https://lernflix.lernemitanna.de/datenschutz" style="color:#999">Datenschutzerklärung</a>.</p>`),
};

// --- Wochen-Daten berechnen -------------------------------------------------
export type ApptRow = {
  id: string; student_id: string | null; slot_date: string; hour: number;
  kind: "einzel" | "probe" | "absage" | "block"; status: "angefragt" | "bestaetigt" | "abgesagt";
  mode?: string | null; note?: string | null; dauer_min?: number;
};
export const NOTE_ANNA_CANCEL = "anna_cancel"; // absage-Zeile, die Nachhol-Guthaben erzeugt hat
// Annas Absage, die statt eines Guthabens direkt mit einer offenen Plusstunde
// verrechnet wurde – braucht eine EIGENE Notiz, sonst zeigt der Stundenverlauf
// fälschlich „+1 Gutschrift" und die Datums-Liste am Gutschrift-Zähler lügt.
export const NOTE_ANNA_CANCEL_PLUS = "anna_cancel_plus";
export type SlotState = "free" | "busy" | "req" | "block" | "closed" | "past";
// dauer = Terminlänge in Minuten (nur am Anker gesetzt); cont = Fortsetzungs-
// Zelle eines längeren Termins, anchor = Startzeit des zugehörigen Ankers
export type SlotOut = {
  hour: number; state: SlotState; name?: string; mine?: boolean; fixed?: boolean;
  mode?: string | null; weekly?: boolean; dauer?: number; cont?: boolean; anchor?: number;
};
// absagen (nur Admin-Sicht): abgesagte Stunden des Tages als rote Info-Blöcke –
// der Zeitraum bleibt trotzdem frei buchbar
export type AbsageOut = { start: number; dauer: number; name: string };
// schulfrei: feste Termine, die an diesem Tag wegen Ferien/Feiertag/
// schulfreiem Tag ausfallen – grau sichtbar statt spurlos verschwunden
// (Kleana, Buß- und Bettag 18.11.2026: „die Mittwochs sind verschwunden").
export type SchulfreiOut = { start: number; dauer: number; name: string; grund: string };
export type DayOut = { date: string; weekday: number; slots: SlotOut[]; absagen?: AbsageOut[]; schulfrei?: SchulfreiOut[] };

// Belegungs-Intervall eines Tages (Outlook-Stil: Termine sind Zeitblöcke)
type Intervall = {
  start: number; ende: number; t: "busy" | "req" | "block";
  sid: string; name: string; fixed: boolean; mode: string | null; dauer: number; weekly?: boolean;
};

// Alle Belegungen eines Tages als Intervalle (mit Namen für die Admin-Sicht).
// absagen = Anker (student|hour), die an diesem Datum abgesagt wurden.
/** Kalendertag (Europe/Berlin) eines Zeitstempels, z. B. für created_at. */
export function berlinDatum(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/Berlin" });
}

// --- Schulfrei: Ferien und Feiertage je Schüler ------------------------------
// Die Verträge rechnen unterrichtsfreie Tage längst heraus – der Kalender
// malte die festen Wochentermine aber trotzdem hin, und eine Absage dort
// erzeugte fälschlich eine Minusstunde (Nov. 2026). Dieser Kontext sagt,
// wer an welchem Tag schulfrei hat: aktives Schuljahr + unterrichtsfreie
// Tage (je Schule) + die Schule aus dem laufenden Vertrag des Schülers.
export type FreiKontext = { frei: FreierZeitraum[]; schuleVon: Map<string, string | null> };

export async function ladeFreiKontext(): Promise<FreiKontext> {
  const leer: FreiKontext = { frei: [], schuleVon: new Map() };
  try {
    const sb = service();
    const sj = await sb.from("schuljahre").select("id").eq("aktiv", true).maybeSingle();
    const sjId = (sj.data as { id: string } | null)?.id;
    if (!sjId) return leer;
    const [ftRes, vRes] = await Promise.all([
      sb.from("unterrichtsfreie_tage").select("datum_von,datum_bis,ist_feiertag,schule_id,bezeichnung").eq("schuljahr_id", sjId),
      sb.from("vertraege").select("schueler_id,schule_id,status").eq("schuljahr_id", sjId).in("status", ["aktiv", "angeboten"]),
    ]);
    // Scheitert eine Abfrage, lieber OHNE Schulfrei-Wissen weitermachen
    // (Kalender zeigt dann wie früher alles) als falsch auszublenden.
    if (ftRes.error || vRes.error) return leer;
    const schuleVon = new Map<string, string | null>();
    // „angeboten" zuerst setzen, „aktiv" überschreibt – der aktive Vertrag
    // bestimmt die Schule, wenn es beide gibt (Schuljahreswechsel).
    const vertraege = (vRes.data || []) as { schueler_id: string; schule_id: string | null; status: string }[];
    vertraege.filter((v) => v.status !== "aktiv").forEach((v) => schuleVon.set(v.schueler_id, v.schule_id));
    vertraege.filter((v) => v.status === "aktiv").forEach((v) => schuleVon.set(v.schueler_id, v.schule_id));
    return { frei: (ftRes.data || []) as FreierZeitraum[], schuleVon };
  } catch { return leer; }
}

/** Hat dieser Schüler an dem Tag schulfrei? Liefert die Bezeichnung (z. B. „Herbstferien") oder null. */
export function schulfreiGrund(ctx: FreiKontext, studentId: string, datum: string): string | null {
  if (!ctx.frei.length) return null;
  const rel = relevanteFreieTage(ctx.frei, ctx.schuleVon.get(studentId) ?? null);
  const t = rel.find((f) => datum >= f.datum_von && datum <= f.datum_bis);
  return t ? (t.bezeichnung || "schulfrei") : null;
}

/** Welche Schüler mit festem Termin haben an diesem Datum schulfrei? */
export function schulfreiAm(ctx: FreiKontext, fixe: { student_id: string }[], datum: string): Set<string> {
  const s = new Set<string>();
  fixe.forEach((f) => { if (schulfreiGrund(ctx, f.student_id, datum)) s.add(f.student_id); });
  return s;
}

export function tagIntervalle(
  date: string, wd: number,
  fixe: { student_id: string; weekday: number; hour: number; status: string; mode: string | null; dauer_min: number; created_at?: string | null; ab_datum?: string | null }[],
  dayAppts: ApptRow[],
  wblocks: { weekday: number; hour: number; dauer_min?: number }[],
  nameOf: (id: string) => string,
  schulfreiSids?: Set<string>,
): Intervall[] {
  const ivs: Intervall[] = [];
  const absage = (sid: string, hour: number) =>
    dayAppts.some((a) => a.kind === "absage" && gleicheStunde(Number(a.hour), hour) && a.student_id === sid);
  // Blöcke: einzelnes Datum mit eigener Dauer; Dauer-Blöcke eine volle Stunde
  dayAppts.filter((a) => a.kind === "block" && a.status !== "abgesagt")
    .forEach((a) => {
      const dauer = Number(a.dauer_min) || 60;
      // Privater Titel (z. B. „Arzt") in der Notiz: landet unten NUR in der
      // Admin-Sicht – Schüler und Öffentlichkeit sehen weiterhin „belegt".
      // Hinter dem | steht ggf. der Erinnerungs-Vorlauf („Arzt|vl:60") – der
      // gehört nicht in die Anzeige.
      ivs.push({ start: Number(a.hour), ende: Number(a.hour) + dauer / 60, t: "block", sid: "", name: (a.note || "").split("|")[0], fixed: false, mode: null, dauer });
    });
  wblocks.filter((w) => w.weekday === wd)
    .forEach((w) => {
      const dauer = Number(w.dauer_min) || 60; // ohne V6-Migration: 60 Min.
      ivs.push({ start: Number(w.hour), ende: Number(w.hour) + dauer / 60, t: "block", sid: "", name: "", fixed: false, mode: null, dauer, weekly: true });
    });
  // Einzel-Buchungen und Probestunden
  dayAppts.filter((a) => (a.kind === "einzel" || a.kind === "probe") && a.status !== "abgesagt")
    .forEach((a) => {
      const name = a.student_id ? nameOf(a.student_id)
        : (a.kind === "probe" && a.note ? a.note.split("|")[0] + " (Probe)" : "Neu");
      const dauer = Number(a.dauer_min) || 60;
      ivs.push({ start: Number(a.hour), ende: Number(a.hour) + dauer / 60, t: a.status === "angefragt" ? "req" : "busy", sid: a.student_id || "", name, fixed: false, mode: a.mode ?? null, dauer });
    });
  // Feste Wochentermine (aktiv gewinnt über angefragt am selben Start;
  // eine Buchung am selben Start gewinnt, z. B. nach einer Absage)
  const sortiert = [...fixe.filter((f) => f.weekday === wd)].sort((a) => (a.status === "aktiv" ? -1 : 1));
  sortiert.forEach((f) => {
    const start = Number(f.hour);
    // Vor dem Tag der Buchung gab es diesen Termin nicht. Ohne diese Grenze
    // malte die Wochenansicht den festen Termin auch in längst vergangene
    // Wochen (Juli/August), sobald jemand zurückblätterte – als hätte dort
    // Unterricht stattgefunden.
    if (f.created_at && date < berlinDatum(f.created_at)) return;
    // Und noch strenger: Der Tag, den die Eltern beim Buchen angeklickt haben
    // (ab_datum), ist der erste Geltungstag. Bucht Lilly am 24.08. ihren
    // Donnerstag "ab 03.09.", darf der 27.08. sie nicht zeigen.
    if (f.ab_datum && date < f.ab_datum) return;
    // Schulfrei (Ferien/Feiertag der Schule des Kindes): kein Unterricht,
    // der feste Termin erscheint gar nicht erst – wie in der Terminliste.
    if (schulfreiSids?.has(f.student_id)) return;
    if (absage(f.student_id, start)) return;
    if (ivs.some((iv) => (iv.t === "busy" || iv.t === "req") && gleicheStunde(iv.start, start))) return;
    const dauer = Number(f.dauer_min) || 60;
    ivs.push({ start, ende: start + dauer / 60, t: f.status === "angefragt" ? "req" : "busy", sid: f.student_id, name: nameOf(f.student_id), fixed: true, mode: f.mode ?? null, dauer });
  });
  return ivs;
}

export async function buildWeek(monday: string, role: "public" | "student" | "admin", viewerId: string | null): Promise<DayOut[]> {
  const sb = service();
  const days: string[] = Array.from({ length: 7 }, (_, i) => addDaysStr(monday, i));
  const from = days[0], to = days[6];

  // feste Slots + Profile + Ereignisse + Dauer-Blocks parallel laden (schneller)
  const [fxRes, profRes, apptRes, wbRes, ovRes, freiCtx] = await Promise.all([
    sb.from("fixed_slots").select("*").in("status", ["aktiv", "angefragt"]),
    sb.from("profiles").select("user_id,name"),
    sb.from("appointments").select("id,student_id,slot_date,hour,kind,status,mode,note,dauer_min").gte("slot_date", from).lte("slot_date", to),
    // "*" statt fester Spalten: dauer_min kommt erst mit der V6-Migration,
    // vorher darf die Abfrage deswegen nicht fehlschlagen
    sb.from("weekly_blocks").select("*"),
    // Pro-Datum-Umstellungen (online/vor Ort) – Tabelle kommt mit der
    // V4-Migration; ohne sie liefert die Abfrage einfach einen Fehler und
    // wir zeigen den Grund-Modus des festen Termins
    sb.from("slot_mode_overrides").select("student_id,slot_date,hour,mode").gte("slot_date", from).lte("slot_date", to),
    // Wer hat in dieser Woche schulfrei? (Ferien/Feiertage je Schule)
    ladeFreiKontext(),
  ]);
  const overrides = new Map<string, string>();
  ((ovRes.data || []) as { student_id: string; slot_date: string; hour: number; mode: string }[])
    .forEach((o) => overrides.set(`${o.student_id}|${o.slot_date}-${minutenSchluessel(o.hour)}`, o.mode));
  const namen = new Map<string, string>();
  ((profRes.data || []) as { user_id: string; name: string }[]).forEach((p) => namen.set(p.user_id, p.name));
  const nameOf = (id: string) => namen.get(id) || "Schüler";
  const fixe = (fxRes.data || []) as { student_id: string; weekday: number; hour: number; status: string; mode: string | null; dauer_min: number; created_at?: string | null; ab_datum?: string | null }[];
  const wblocks = (wbRes.data || []) as { weekday: number; hour: number; dauer_min?: number }[];
  const appts = (apptRes.data || []) as ApptRow[];

  return days.map((date) => {
    const wd = weekdayOf(date);
    const dayAppts = appts.filter((a) => a.slot_date === date);
    // Schüler mit schulfreiem Tag: ihr fester Termin wird heute nicht gemalt
    const schulfreiSids = new Set<string>();
    fixe.forEach((f) => {
      if (f.weekday === wd && schulfreiGrund(freiCtx, f.student_id, date)) schulfreiSids.add(f.student_id);
    });
    const ivs = tagIntervalle(date, wd, fixe, dayAppts, wblocks, nameOf, schulfreiSids);
    const slots: SlotOut[] = HOURS.map((hour) => {
      if (!isOpen(wd, hour)) return { hour, state: "closed" };
      const past = hoursUntil(date, hour) <= 0;
      const anker = ivs.find((iv) => gleicheStunde(iv.start, hour));
      const deckt = anker
        || ivs.find((iv) => iv.start < hour && iv.ende > hour)
        // Kurze Zeiträume mit krummem Beginn (z. B. Block 16:15–16:20)
        // berühren keinen Rasterpunkt – sie gehören in die Zelle, in der sie
        // beginnen. Ohne diesen Griff wären sie unsichtbar und (bei
        // Blockierungen) nie wieder freizugeben.
        || ivs.find((iv) => iv.start > hour && iv.start < hour + 0.5);
      if (!deckt) return { hour, state: past ? "past" : "free" };
      const iv = deckt;
      const basis: SlotOut = { hour, state: "busy", dauer: iv.dauer };
      if (!anker) { basis.cont = true; basis.anchor = iv.start; }
      // Rollen-Sicht
      if (iv.t === "block") {
        if (role === "admin") return { ...basis, state: "block", weekly: iv.weekly, ...(iv.name ? { name: iv.name } : {}) };
        return basis; // Schüler/öffentlich sehen "belegt" – NIE den privaten Titel
      }
      // Pro-Datum-Umstellung gewinnt über den Grund-Modus des festen Termins
      const effMode = overrides.get(`${iv.sid}|${date}-${minutenSchluessel(iv.start)}`) ?? iv.mode;
      const mine = role === "student" && iv.sid === viewerId;
      if (role === "admin") return { ...basis, state: iv.t, name: iv.name, fixed: iv.fixed, mode: effMode };
      if (mine) return { ...basis, state: iv.t, mine: true, fixed: iv.fixed, mode: effMode };
      // Andere Schüler / Öffentlichkeit: KEIN Name, KEIN Modus – aber ob es
      // ein fester Wochentermin oder eine einmalige Stunde ist, dürfen alle
      // sehen (Kleanas Wunsch: blau = fest, lila = einmalig). Das verrät
      // nichts Persönliches und macht den Kalender lesbar.
      return { ...basis, fixed: iv.fixed };
    });
    // Absagen als rote Info-Blöcke – nur für Kleana; Dauer aus dem festen
    // Termin bzw. der abgesagten Buchung (sonst 60 Min.)
    let absagen: AbsageOut[] | undefined;
    if (role === "admin") {
      absagen = dayAppts
        .filter((a) => a.kind === "absage" || ((a.kind === "einzel" || a.kind === "probe") && a.status === "abgesagt"))
        .map((a) => {
          const start = Number(a.hour);
          const fx = a.kind === "absage"
            ? fixe.find((f) => f.weekday === wd && gleicheStunde(Number(f.hour), start) && f.student_id === a.student_id)
            : undefined;
          const dauer = (a.kind !== "absage" && Number(a.dauer_min)) || (fx && Number(fx.dauer_min)) || 60;
          const name = a.student_id ? nameOf(a.student_id) : (a.note ? a.note.split("|")[0] : "Gast");
          return { start, dauer, name };
        });
      if (!absagen.length) absagen = undefined;
    }
    // Ausgefallene feste Termine wegen Schulfrei: Kleana sieht alle, ein
    // Schüler nur seinen eigenen. Dieselbe Geltungs-Logik wie oben (ab_datum,
    // Absagen, gebuchte Stunde am selben Start) – nur ohne Schulfrei-Filter.
    let schulfrei: SchulfreiOut[] | undefined;
    if (schulfreiSids.size && (role === "admin" || role === "student")) {
      const sichtbar = fixe.filter((f) => f.status === "aktiv" && schulfreiSids.has(f.student_id)
        && (role === "admin" || f.student_id === viewerId));
      schulfrei = tagIntervalle(date, wd, sichtbar, dayAppts, [], nameOf)
        .filter((iv) => iv.fixed)
        .map((iv) => ({ start: iv.start, dauer: iv.dauer, name: iv.name, grund: schulfreiGrund(freiCtx, iv.sid, date) || "schulfrei" }));
      if (!schulfrei.length) schulfrei = undefined;
    }
    return { date, weekday: wd, slots, ...(absagen ? { absagen } : {}), ...(schulfrei ? { schulfrei } : {}) };
  });
}

// Kollisions-Prüfung fürs Buchen: überschneidet [hour, hour+dauer) irgendeine
// bestehende Belegung des Tages? (Absagen geben den festen Termin frei.)
// Feste Termine, die an diesem Tag schulfrei ausfallen, belegen NICHTS –
// genau wie in der Wochenansicht. Vorher zeigte der Kalender am Buß- und
// Bettag (18.11.2026) alles frei, die Buchung wurde aber abgelehnt.
export async function slotKonflikt(date: string, hour: number, dauerMin: number): Promise<boolean> {
  const sb = service();
  const wd = weekdayOf(date);
  const [fxRes, apRes, wbRes, freiCtx] = await Promise.all([
    sb.from("fixed_slots").select("*").eq("weekday", wd).in("status", ["aktiv", "angefragt"]),
    sb.from("appointments").select("id,student_id,slot_date,hour,kind,status,mode,note,dauer_min").eq("slot_date", date),
    sb.from("weekly_blocks").select("*").eq("weekday", wd),
    ladeFreiKontext(),
  ]);
  const fixe = (fxRes.data || []) as { student_id: string; weekday: number; hour: number; status: string; mode: string | null; dauer_min: number; created_at?: string | null; ab_datum?: string | null }[];
  const ivs = tagIntervalle(
    date, wd, fixe,
    (apRes.data || []) as ApptRow[],
    (wbRes.data || []) as { weekday: number; hour: number; dauer_min?: number }[],
    () => "Schüler",
    schulfreiAm(freiCtx, fixe, date),
  );
  const ende = hour + dauerMin / 60;
  return ivs.some((iv) => iv.start < ende && iv.ende > hour);
}

// Datums-Listen für die Tooltips (Minus/Plus/Nachhol) eines Schülers
export async function balanceDates(studentId: string, offen?: OffeneZaehler) {
  const sb = service();
  const { data } = await sb.from("appointments").select("slot_date,hour,kind,credited,counted,note,status,abrechnung_id")
    .eq("student_id", studentId).order("slot_date", { ascending: false }).limit(120);
  return groupBalanceDates((data || []) as BalRow[], offen);
}
type BalRow = { slot_date: string; hour: number; kind: string; credited: boolean; counted: string | null; note: string | null; status: string; abrechnung_id?: string | null };
/** Die offenen Stände laut Konto (profiles) – die Zähler neben den Listen. */
export type OffeneZaehler = { minus: number; plus: number; nach: number };

/**
 * Datums-Listen (neueste zuerst) als VERLAUF: Jedes Datum bleibt stehen und
 * sagt, ob es noch offen oder schon erledigt ist (Kleana, Dez. 2026: „bei
 * Gutschrift stehen 3 Daten, der Zähler sagt 1 – welche ist offen?").
 * Offen sind die neuesten so vielen Einträge, wie der Zähler angibt – der
 * Zähler ist maßgeblich, auch nach Handkorrekturen mit „+"/„−". Sagt er mehr,
 * als Daten da sind, steht der Rest als „ohne Datum (von Hand)" darunter.
 * Ohne `offen` gibt es nur die reinen Daten (wie früher).
 */
export function groupBalanceDates(rows: BalRow[], offen?: OffeneZaehler) {
  const sortiert = [...rows].sort((a, b) => b.slot_date.localeCompare(a.slot_date) || Number(b.hour) - Number(a.hour));
  const label = (a: BalRow) => prettyDate(a.slot_date, a.hour).replace(" um ", ", ");
  const markiere = (liste: BalRow[], anzahlOffen: number | undefined, erledigt: string) => {
    if (anzahlOffen === undefined) return liste.map(label);
    const aus = liste.map((a, i) => `${label(a)} – ${i < anzahlOffen ? "offen" : `✓ ${erledigt}`}`);
    const ohneDatum = anzahlOffen - liste.length;
    if (ohneDatum > 0) aus.push(`+ ${ohneDatum} offen ohne Datum (von Hand eingetragen)`);
    return aus;
  };
  const minusRows = sortiert.filter((a) => a.kind === "absage" && a.credited);
  const nachRows = sortiert.filter((a) => a.kind === "absage" && !a.credited && a.note === NOTE_ANNA_CANCEL);
  // Plus nur für nicht-abgesagte Extra-Stunden (abgesagte wurden zurückgerechnet).
  // Abgerechnete sind erledigt und zählen nicht mehr zum offenen Zähler.
  const plusRows = sortiert.filter((a) => a.counted === "plus" && a.status !== "abgesagt");
  const plusOffenRows = plusRows.filter((a) => !a.abrechnung_id);
  let plus: string[];
  if (!offen) plus = plusRows.map(label);
  else {
    const offenMarkiert = markiere(plusOffenRows, offen.plus, "verrechnet");
    const offenMap = new Map(plusOffenRows.map((a, i) => [a, offenMarkiert[i]]));
    plus = plusRows.map((a) => offenMap.get(a) ?? `${label(a)} – ✓ abgerechnet`);
    // Später als Ersatz einer Absage verwendete Zusatzstunden (warplus) –
    // sonst verschwänden sie spurlos aus der Liste.
    sortiert.filter((a) => a.kind === "einzel" && a.status === "bestaetigt" && a.note === "warplus")
      .forEach((a) => plus.push(`${label(a)} – ✓ als Ersatz verrechnet`));
    plus.push(...offenMarkiert.slice(plusOffenRows.length));
  }
  return {
    minus: markiere(minusRows, offen?.minus, "nachgeholt"),
    plus,
    nach: markiere(nachRows, offen?.nach, "nachgeholt"),
  };
}
