// =============================================================================
// 2Count-Gutscheine – reine Regeln ohne Datenbank (dadurch testbar)
//
// Code normalisieren und prüfen, neue Codes erzeugen, Formular prüfen,
// freie Plätze rechnen. Wird von der API (/api/gutschein) und den Seiten
// (/gutschein/<CODE> und /gutscheine) genutzt.
// =============================================================================

/** Zeichen für Codes: ohne leicht verwechselbare (0/O, 1/I/L, 2/Z, 5/S …). */
export const CODE_ZEICHEN = "ABCDEFGHJKLMNPQRTUVWXY346789";
const CODE_MUSTER = new RegExp(`^2C-[${CODE_ZEICHEN}]{4}-[${CODE_ZEICHEN}]{3}$`);

/** Öffentlicher Link, der auf jedem Gutschein als QR-Code steht. */
export const GUTSCHEIN_LINK_BASIS = "https://lernemitanna.de/gutschein/";

export const KONTAKT_EMAIL = "lernemitanna@outlook.com";
export const KONTAKT_TELEFON = "0176 24700519";
export const WORKSHOP_ORT = "Stefan-George-Ring 24, 81929 München, Klingel ‚Lerne mit Anna‘";

export const GUTSCHEIN_STATUS = ["frei", "verkauft", "eingeloest"] as const;
export type GutscheinStatus = (typeof GUTSCHEIN_STATUS)[number];
export const GUTSCHEIN_STATUS_TEXT: Record<GutscheinStatus, string> = {
  frei: "frei (nicht verkauft)", verkauft: "verkauft", eingeloest: "eingelöst",
};

export const GRUPPEN = ["kids", "teens"] as const;
export type Gruppe = (typeof GRUPPEN)[number];
export const GRUPPEN_TEXT: Record<Gruppe, string> = {
  kids: "Kids (8 bis 11 Jahre)", teens: "Teens (12 bis 15 Jahre)",
};

export type WorkshopTermin = {
  id: string; gruppe: Gruppe; titel: string; datum: string; beginn: string; ende: string;
  max_plaetze: number; belegt_manuell: number;
};

export type Gutschein = {
  code: string; status: GutscheinStatus; kaeufer_name: string | null; bezahlt_am: string | null;
  eingeloest_am: string | null; termin_id: string | null;
  kind_vorname: string | null; kind_nachname: string | null; kind_alter: number | null;
  eltern_name: string | null; eltern_email: string | null; eltern_telefon: string | null;
  created_at?: string;
};

// --- Code --------------------------------------------------------------------
/**
 * Macht aus dem, was im Link steht oder getippt wurde, einen vergleichbaren
 * Code: Leerzeichen raus, Großbuchstaben, typografische Striche zu „-".
 * Fehlen die Bindestriche oder stehen sie falsch („2CEBFKJKC", „2C EBFK JKC"),
 * werden sie neu gesetzt.
 */
export function normalisiereCode(roh: unknown): string {
  let c = "";
  try { c = decodeURIComponent(String(roh ?? "")); } catch { c = String(roh ?? ""); }
  c = c.replace(/\s+/g, "").replace(/[‐-―−]/g, "-").toUpperCase().slice(0, 40);
  const kern = c.replace(/-/g, "");
  if (/^2C[A-Z0-9]{7}$/.test(kern)) return `2C-${kern.slice(2, 6)}-${kern.slice(6)}`;
  return c;
}

/** Hat der Code das Format 2C-XXXX-XXX mit erlaubten Zeichen? */
export function codeFormatOk(code: string): boolean {
  return CODE_MUSTER.test(code);
}

/**
 * Neuer zufälliger Code. `zufall` liefert Zahlen 0 ≤ x < 1 (für Tests
 * austauschbar); im Betrieb kryptografisch sicherer Zufall.
 */
export function neuerCode(zufall: () => number = sichererZufall): string {
  const z = (n: number) => Array.from({ length: n }, () => CODE_ZEICHEN[Math.floor(zufall() * CODE_ZEICHEN.length)]).join("");
  return `2C-${z(4)}-${z(3)}`;
}

function sichererZufall(): number {
  const a = new Uint32Array(1);
  globalThis.crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
}

/** `anzahl` neue Codes, die weder untereinander noch mit `vorhanden` kollidieren. */
export function neueCodes(anzahl: number, vorhanden: Iterable<string>, zufall?: () => number): string[] {
  const belegt = new Set(vorhanden);
  const neu: string[] = [];
  let versuche = 0;
  while (neu.length < anzahl && versuche < anzahl * 50) {
    versuche++;
    const c = neuerCode(zufall);
    if (belegt.has(c)) continue;
    belegt.add(c);
    neu.push(c);
  }
  return neu;
}

// --- Plätze ------------------------------------------------------------------
/** Freie Plätze = max_plaetze − belegt_manuell − eingelöste Gutscheine (nie negativ). */
export function freiePlaetze(t: Pick<WorkshopTermin, "max_plaetze" | "belegt_manuell">, eingeloest: number): number {
  return Math.max(0, t.max_plaetze - t.belegt_manuell - eingeloest);
}

// --- Text säubern ------------------------------------------------------------
/** Kürzt, entfernt Steuerzeichen und spitze Klammern (Text landet in E-Mails). */
export function saeubern(wert: unknown, max: number): string {
  return String(wert ?? "")
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Für HTML-E-Mails: Sonderzeichen unschädlich machen. */
export function html(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// --- Formular prüfen ---------------------------------------------------------
export type EinloeseEingabe = {
  terminId: string;
  kindVorname: string; kindNachname: string; kindAlter: number;
  elternName: string; elternEmail: string; elternTelefon: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Prüft das Anmeldeformular. Alle Felder sind Pflicht, dazu das Datenschutz-Häkchen. */
export function pruefeEinloesung(
  roh: Record<string, unknown>,
): { ok: true; daten: EinloeseEingabe } | { ok: false; fehler: string } {
  const kindVorname = saeubern(roh.kindVorname, 60);
  const kindNachname = saeubern(roh.kindNachname, 60);
  const alterRoh = roh.kindAlter === "" || roh.kindAlter == null ? NaN : Number(roh.kindAlter);
  const elternName = saeubern(roh.elternName, 100);
  const elternEmail = saeubern(roh.elternEmail, 160).toLowerCase();
  const elternTelefon = saeubern(roh.elternTelefon, 40);
  const terminId = saeubern(roh.terminId, 40);

  if (!UUID.test(terminId)) return { ok: false, fehler: "Bitte wähle einen Termin." };
  if (kindVorname.length < 2) return { ok: false, fehler: "Bitte gib den Vornamen deines Kindes an." };
  if (kindNachname.length < 2) return { ok: false, fehler: "Bitte gib den Nachnamen deines Kindes an." };
  if (!Number.isInteger(alterRoh) || alterRoh < 5 || alterRoh > 18) {
    return { ok: false, fehler: "Bitte gib das Alter deines Kindes an." };
  }
  if (elternName.length < 2) return { ok: false, fehler: "Bitte gib deinen Namen an." };
  if (!/^[^\s@|]+@[^\s@|]+\.[^\s@|]+$/.test(elternEmail)) {
    return { ok: false, fehler: "Die E-Mail-Adresse sieht nicht richtig aus." };
  }
  if (!telefonOk(elternTelefon)) return { ok: false, fehler: "Bitte gib eine gültige Telefonnummer an." };
  if (roh.einwilligung !== true) return { ok: false, fehler: "Bitte stimme der Datenschutzerklärung zu." };

  return { ok: true, daten: { terminId, kindVorname, kindNachname, kindAlter: alterRoh, elternName, elternEmail, elternTelefon } };
}

/** Plausible Telefonnummer: Ziffern, +, Leerzeichen, /, -, Klammern; 6 bis 15 Ziffern. */
export function telefonOk(t: string): boolean {
  if (!/^[+0-9 ()/.-]+$/.test(t)) return false;
  const ziffern = t.replace(/\D/g, "").length;
  return ziffern >= 6 && ziffern <= 15;
}

// --- Anzeige -----------------------------------------------------------------
const WOCHENTAG = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

/** „2027-01-16" → „Samstag, 16.01.2027" */
export function datumLang(iso: string): string {
  const [j, m, t] = iso.split("-").map(Number);
  const wt = WOCHENTAG[new Date(Date.UTC(j, m - 1, t)).getUTCDay()];
  return `${wt}, ${String(t).padStart(2, "0")}.${String(m).padStart(2, "0")}.${j}`;
}

/** „10:00:00" → „10:00" */
export function zeit(t: string | null | undefined): string {
  return t ? t.slice(0, 5) : "";
}

/** Der Bestätigungstext aus dem Briefing, mit Vorname, Datum und Uhrzeit. */
export function bestaetigungsText(vorname: string, t: Pick<WorkshopTermin, "datum" | "beginn" | "ende">): string {
  return `Geschafft. Der Platz für ${vorname} am ${datumLang(t.datum)}, ${zeit(t.beginn)} bis ${zeit(t.ende)} Uhr, ist reserviert. `
    + `${WORKSHOP_ORT}. Der Taschenrechner bleibt zu Hause.`;
}

/** Passt das Alter zur gewählten Gruppe? (nur ein freundlicher Hinweis, keine Sperre) */
export function alterPasst(gruppe: Gruppe, alter: number): boolean {
  return gruppe === "kids" ? alter >= 8 && alter <= 11 : alter >= 12 && alter <= 15;
}
