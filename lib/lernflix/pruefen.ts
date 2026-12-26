// =============================================================================
// Lernflix – Antworten prüfen (reine Funktionen, ohne Browser testbar)
// =============================================================================
import type { Antwort, Bewertung, Urteil } from "./typen.ts";

export type Eingabe = Record<string, string>;

const zahl = (e: Eingabe, k: string): number => {
  const s = String(e[k] ?? "").trim();
  return /^\d+$/.test(s) ? Number(s) : NaN;
};
/** Bruch vergleichen: genau richtig, nur wertgleich oder falsch. */
const bruch = (n: number, d: number, N: number, D: number): Urteil =>
  n === N && d === D ? "ok" : d !== 0 && n * D === N * d ? "eq" : "no";

export type Antworttyp = "bruch" | "mehrteilig" | "stammbrueche" | "zahl" | "auswahl" | "freitext";
export function antworttyp(a: Antwort): Antworttyp {
  if (a.f) return "bruch";
  if (a.m) return "mehrteilig";
  if (a.u2) return "stammbrueche";
  if (a.v !== undefined) return "zahl";
  if (a.c) return "auswahl";
  return "freitext";
}

/** Liefert null, wenn die Eingabe unvollständig ist (dann wird nichts gewertet). */
export function pruefe(a: Antwort, e: Eingabe): Bewertung | null {
  if (a.f) {
    const n = zahl(e, "an"), d = zahl(e, "ad");
    if (isNaN(n) || isNaN(d)) return null;
    return { r: bruch(n, d, a.f[0], a.f[1]), show: `\\dfrac{${n}}{${d}}` };
  }
  if (a.m) {
    const rs: Urteil[] = [], sh: string[] = [];
    for (let j = 0; j < a.m.length; j++) {
      const n = zahl(e, `m${j}n`), d = zahl(e, `m${j}d`);
      if (isNaN(n) || isNaN(d)) return null;
      rs.push(bruch(n, d, a.m[j].f[0], a.m[j].f[1]));
      sh.push(`\\text{${a.m[j].l} }\\dfrac{${n}}{${d}}`);
    }
    return { r: rs.every((x) => x === "ok") ? "ok" : rs.every((x) => x !== "no") ? "eq" : "no", show: sh.join(" \\qquad ") };
  }
  if (a.u2) {
    const x = zahl(e, "u0"), y = zahl(e, "u1");
    if (isNaN(x) || isNaN(y)) return null;
    return { r: a.u2.includes([x, y].sort((p, q) => p - q).join(",")) ? "ok" : "no", show: `\\dfrac{1}{${x}} + \\dfrac{1}{${y}}` };
  }
  if (a.v !== undefined) {
    const v = zahl(e, "v");
    if (isNaN(v)) return null;
    return { r: v === a.v ? "ok" : "no", txt: `${v} ${a.u || ""}`.trim() };
  }
  if (a.c) {
    const c = e.c;
    if (c === undefined || c === "" || !a.c[Number(c)]) return null;
    const r: Urteil = Number(c) === a.ok ? "ok" : "no";
    return a.plain ? { r, txt: a.c[Number(c)] } : { r, show: a.c[Number(c)] };
  }
  const t = String(e.t ?? "").trim();
  if (t.length < 15) return null;
  return { r: "txt", txt: t };
}

export const bestanden = (r: Urteil | undefined) => r === "ok" || r === "txt";

export const HINWEIS: Record<Antworttyp, string> = {
  bruch: "Trag in jedes Feld eine Zahl ein.",
  mehrteilig: "Trag in jedes Feld eine Zahl ein.",
  stammbrueche: "Trag in jedes Feld eine Zahl ein.",
  zahl: "Trag deine Antwort als Zahl ein.",
  auswahl: "Wähle erst eine Antwort aus.",
  freitext: "Schreib mindestens einen ganzen Satz.",
};

export const MELDUNG: Record<Urteil, string> = {
  ok: "Richtig!",
  eq: "Der Wert stimmt, aber das ist noch nicht die gesuchte Form. Lies die Aufgabe noch einmal genau und versuch es erneut.",
  no: "Noch nicht richtig. Schau dir den Lösungsweg an. Danach bekommst du dieselbe Aufgabe mit neuen Zahlen.",
  txt: "Vergleiche deine Erklärung jetzt mit dem Lösungsweg.",
};
