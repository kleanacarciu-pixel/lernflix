// =============================================================================
// Info-Abende – reine Regeln ohne Datenbank (dadurch testbar)
//
// Formular prüfen, Handynummer in einen WhatsApp-Link verwandeln, Auswertung,
// Nachrück-Reihenfolge und CSV-Export. Wird von der API und den Seiten genutzt.
// =============================================================================

export const QUELLEN = [
  "WhatsApp", "Schule/Elternbeirat", "Flyer", "Google", "nebenan.de", "Empfehlung", "Sonstiges",
] as const;
export type Quelle = (typeof QUELLEN)[number];

export const VERANSTALTUNG_STATUS = ["entwurf", "veroeffentlicht", "beendet"] as const;
export type VeranstaltungStatus = (typeof VERANSTALTUNG_STATUS)[number];
export const STATUS_TEXT: Record<VeranstaltungStatus, string> = {
  entwurf: "Entwurf", veroeffentlicht: "veröffentlicht", beendet: "beendet",
};

export const ANMELDE_STATUS = ["angemeldet", "warteliste", "abgesagt"] as const;
export type AnmeldeStatus = (typeof ANMELDE_STATUS)[number];
export const ANMELDE_STATUS_TEXT: Record<AnmeldeStatus, string> = {
  angemeldet: "angemeldet", warteliste: "Warteliste", abgesagt: "abgesagt",
};

/** Kleanas WhatsApp-Nummer zum Absagen. */
export const WHATSAPP_ANNA = "0176 24700519";

export type Veranstaltung = {
  id: string; slug: string; titel: string; untertitel: string | null;
  datum: string; beginn: string; ende: string | null; einlass: string | null;
  ort: string; max_plaetze: number; status: VeranstaltungStatus; created_at?: string;
};

export type Anmeldung = {
  id: string; veranstaltung_id: string; name: string; klasse: number | null;
  schule: string | null; handy: string; email: string | null; quelle: string | null;
  einwilligung_am: string | null; status: AnmeldeStatus; war_da: boolean;
  probestunde: boolean; notiz: string | null; herkunft: "online" | "admin"; created_at: string;
};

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

// --- Handy -------------------------------------------------------------------
/** Plausible Handynummer? Erlaubt Ziffern, +, Leerzeichen, /, -, Klammern; 6–15 Ziffern. */
export function handyOk(handy: string): boolean {
  if (!/^[+0-9 ()/.-]+$/.test(handy)) return false;
  const ziffern = handy.replace(/\D/g, "");
  return ziffern.length >= 6 && ziffern.length <= 15;
}

/**
 * Handynummer → Nummer im internationalen Format ohne +, wie WhatsApp sie braucht.
 * „0176 24700519" → „4917624700519"; „+43 660 …" bleibt Österreich; „0049…" → „49…".
 */
export function handyInternational(handy: string): string {
  const roh = handy.trim();
  let z = roh.replace(/\D/g, "");
  if (roh.startsWith("+")) return z;
  if (z.startsWith("00")) return z.slice(2);
  if (z.startsWith("0")) return "49" + z.slice(1);
  if (z.startsWith("49") && z.length >= 11) return z;
  z = "49" + z;
  return z;
}

/** Link, der WhatsApp mit dieser Nummer öffnet. */
export function whatsappLink(handy: string): string {
  return `https://wa.me/${handyInternational(handy)}`;
}

// --- Formular prüfen ---------------------------------------------------------
export type AnmeldeEingabe = {
  name: string; klasse: number; schule: string; handy: string;
  email: string; quelle: Quelle | ""; einwilligung: boolean;
};

/**
 * Prüft das öffentliche Formular. Pflicht: Name, Klasse 1–13, Schule, Handy,
 * Datenschutz-Häkchen. Freiwillig: E-Mail, „Woher erfahren?".
 * Für Kleanas Eintragung von Hand (streng = false) reichen Name und Handy.
 */
export function pruefeAnmeldung(
  roh: Record<string, unknown>, streng = true,
): { ok: true; daten: AnmeldeEingabe } | { ok: false; fehler: string } {
  const name = saeubern(roh.name, 100);
  const schule = saeubern(roh.schule, 120);
  const handy = saeubern(roh.handy, 40);
  const email = saeubern(roh.email, 160).toLowerCase();
  const quelleRoh = saeubern(roh.quelle, 40);
  const klasseRoh = roh.klasse === "" || roh.klasse == null ? NaN : Number(roh.klasse);
  const einwilligung = roh.einwilligung === true;

  if (name.length < 2) return { ok: false, fehler: "Bitte geben Sie Ihren Namen an." };
  if (streng || !Number.isNaN(klasseRoh)) {
    if (!Number.isInteger(klasseRoh) || klasseRoh < 1 || klasseRoh > 13) {
      return { ok: false, fehler: "Bitte wählen Sie die Klasse Ihres Kindes (1 bis 13)." };
    }
  }
  if (streng && schule.length < 2) return { ok: false, fehler: "Bitte geben Sie die Schule Ihres Kindes an." };
  if (!handyOk(handy)) return { ok: false, fehler: "Bitte geben Sie eine gültige Handynummer an." };
  if (email && !/^[^\s@|]+@[^\s@|]+\.[^\s@|]+$/.test(email)) {
    return { ok: false, fehler: "Die E-Mail-Adresse sieht nicht richtig aus. Sie können das Feld auch leer lassen." };
  }
  const quelle = (QUELLEN as readonly string[]).includes(quelleRoh) ? (quelleRoh as Quelle) : "";
  if (streng && !einwilligung) {
    return { ok: false, fehler: "Bitte stimmen Sie der Datenschutzerklärung zu." };
  }
  return {
    ok: true,
    daten: { name, klasse: Number.isNaN(klasseRoh) ? 0 : klasseRoh, schule, handy, email, quelle, einwilligung },
  };
}

// --- Veranstaltung prüfen ------------------------------------------------------
/** Aus einem Titel einen Link-Namen machen: „Übertritt 4. Klasse" → „uebertritt-4-klasse". */
export function slugAus(text: string): string {
  return text.toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 60).replace(/-+$/g, "");
}

const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;

export function pruefeVeranstaltung(
  roh: Record<string, unknown>,
): { ok: true; daten: Omit<Veranstaltung, "id" | "created_at"> } | { ok: false; fehler: string } {
  const titel = saeubern(roh.titel, 160);
  const untertitel = saeubern(roh.untertitel, 200);
  const datum = String(roh.datum ?? "");
  const beginn = String(roh.beginn ?? "").slice(0, 5);
  const ende = String(roh.ende ?? "").slice(0, 5);
  const einlass = String(roh.einlass ?? "").slice(0, 5);
  const ort = saeubern(roh.ort, 200);
  const max = Number(roh.max_plaetze);
  const status = String(roh.status ?? "entwurf");
  const slug = slugAus(String(roh.slug ?? "") || `${titel} ${datum}`);

  if (titel.length < 3) return { ok: false, fehler: "Bitte einen Titel eingeben." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) return { ok: false, fehler: "Bitte ein Datum wählen." };
  if (!ZEIT.test(beginn)) return { ok: false, fehler: "Bitte die Uhrzeit für den Beginn eingeben." };
  if (ende && !ZEIT.test(ende)) return { ok: false, fehler: "Die Uhrzeit für das Ende stimmt nicht." };
  if (ende && ende <= beginn) return { ok: false, fehler: "Das Ende muss nach dem Beginn liegen." };
  if (einlass && !ZEIT.test(einlass)) return { ok: false, fehler: "Die Uhrzeit für den Einlass stimmt nicht." };
  if (einlass && einlass > beginn) return { ok: false, fehler: "Der Einlass muss vor dem Beginn liegen." };
  if (ort.length < 3) return { ok: false, fehler: "Bitte den Ort eingeben." };
  if (!Number.isInteger(max) || max < 0 || max > 500) return { ok: false, fehler: "Bitte die Platzzahl eingeben (0 bis 500)." };
  if (!(VERANSTALTUNG_STATUS as readonly string[]).includes(status)) return { ok: false, fehler: "Unbekannter Status." };
  if (slug.length < 2) return { ok: false, fehler: "Der Link-Name ist zu kurz." };

  return {
    ok: true,
    daten: {
      slug, titel, untertitel: untertitel || null, datum, beginn,
      ende: ende || null, einlass: einlass || null, ort, max_plaetze: max,
      status: status as VeranstaltungStatus,
    },
  };
}

// --- Anzeige -----------------------------------------------------------------
const WOCHENTAG = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

/** „2027-01-21" → „Donnerstag, 21.01.2027" */
export function datumLang(iso: string): string {
  const [j, m, t] = iso.split("-").map(Number);
  const wt = WOCHENTAG[new Date(Date.UTC(j, m - 1, t)).getUTCDay()];
  return `${wt}, ${String(t).padStart(2, "0")}.${String(m).padStart(2, "0")}.${j}`;
}

/** „19:00:00" → „19:00" */
export function zeit(t: string | null | undefined): string {
  return t ? t.slice(0, 5) : "";
}

/** „19:00 bis 20:15 Uhr" bzw. „19:00 Uhr" */
export function uhrzeitText(v: Pick<Veranstaltung, "beginn" | "ende">): string {
  return v.ende ? `${zeit(v.beginn)} bis ${zeit(v.ende)} Uhr` : `${zeit(v.beginn)} Uhr`;
}

/** „noch 5 Plätze frei" / „noch 1 Platz frei" / „ausgebucht – Warteliste" */
export function freiText(frei: number): string {
  if (frei <= 0) return "ausgebucht – Anmeldung auf die Warteliste";
  return frei === 1 ? "noch 1 Platz frei" : `noch ${frei} Plätze frei`;
}

/** Liegt der Abend (Datum) schon in der Vergangenheit? heute als „JJJJ-MM-TT" (Berlin). */
export function istVorbei(v: Pick<Veranstaltung, "datum">, heute: string): boolean {
  return v.datum < heute;
}

// --- Auswertung --------------------------------------------------------------
export type Auswertung = {
  angemeldet: number; warteliste: number; abgesagt: number;
  erschienen: number; probestunden: number; frei: number;
  quellen: { quelle: string; anzahl: number }[];
};

export function auswerten(liste: Pick<Anmeldung, "status" | "war_da" | "probestunde" | "quelle">[], maxPlaetze: number): Auswertung {
  const angemeldet = liste.filter((a) => a.status === "angemeldet").length;
  const zaehler = new Map<string, number>();
  for (const a of liste) {
    if (a.status === "abgesagt") continue;
    const q = a.quelle || "keine Angabe";
    zaehler.set(q, (zaehler.get(q) || 0) + 1);
  }
  const reihenfolge = [...QUELLEN, "keine Angabe"] as string[];
  return {
    angemeldet,
    warteliste: liste.filter((a) => a.status === "warteliste").length,
    abgesagt: liste.filter((a) => a.status === "abgesagt").length,
    erschienen: liste.filter((a) => a.war_da).length,
    probestunden: liste.filter((a) => a.probestunde).length,
    frei: Math.max(0, maxPlaetze - angemeldet),
    quellen: [...zaehler.entries()]
      .map(([quelle, anzahl]) => ({ quelle, anzahl }))
      .sort((a, b) => b.anzahl - a.anzahl || reihenfolge.indexOf(a.quelle) - reihenfolge.indexOf(b.quelle)),
  };
}

/** Warteliste in Nachrück-Reihenfolge (wer sich zuerst angemeldet hat, rückt zuerst nach). */
export function warteliste<T extends Pick<Anmeldung, "status" | "created_at">>(liste: T[]): T[] {
  return liste.filter((a) => a.status === "warteliste")
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

// --- CSV ---------------------------------------------------------------------
function csvFeld(wert: string | number | null | undefined): string {
  let s = wert == null ? "" : String(wert);
  // Formel-Einschleusung in Excel verhindern (=, +, -, @ am Anfang)
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * CSV für Excel (deutsch): Semikolon als Trenner, BOM am Anfang, damit
 * Umlaute richtig angezeigt werden.
 */
export function csvExport(liste: Anmeldung[]): string {
  const kopf = ["Nr.", "Name", "Klasse", "Schule", "Handy", "E-Mail", "Woher erfahren", "Status",
    "War da", "Probestunde gebucht", "Notiz", "Eingetragen", "Angemeldet am"];
  const zeilen = liste.map((a, i) => [
    i + 1, a.name, a.klasse ?? "", a.schule ?? "", a.handy, a.email ?? "", a.quelle ?? "",
    ANMELDE_STATUS_TEXT[a.status], a.war_da ? "ja" : "nein", a.probestunde ? "ja" : "nein",
    a.notiz ?? "", a.herkunft === "admin" ? "von Hand" : "online",
    new Date(a.created_at).toLocaleString("de-DE", { timeZone: "Europe/Berlin" }),
  ].map(csvFeld).join(";"));
  return "﻿" + [kopf.join(";"), ...zeilen].join("\r\n") + "\r\n";
}
