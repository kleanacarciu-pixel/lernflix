// =============================================================================
// Lernflix – Katalog: welche Staffeln es gibt und wie man an Aufgaben kommt
//
// Phase 1: Die Staffel „Brüche" liegt im Code. Ab Phase 2 kommen Staffeln
// geprüft aus Supabase; diese Datei bleibt die einzige Stelle, die das weiß.
// =============================================================================
import type { Aufgabe, Folge, Staffel } from "./typen.ts";
import { baueFolgen } from "./brueche-vorlage.ts";
import { VARIANTEN } from "./brueche-varianten.ts";

export const BRUECHE: Staffel = { slug: "brueche", titel: "Brüche", fach: "Mathematik", klasse: "Klasse 6", folgen: baueFolgen() };

export const STAFFELN: Staffel[] = [BRUECHE];
export const staffel = (slug: string): Staffel | undefined => STAFFELN.find((s) => s.slug === slug);

/** Poster für Staffeln, die noch in Arbeit sind. */
export const BALD: { titel: string; fach: string; bild: string; bg: string; fg?: string }[] = [
  { titel: "Geometrie", fach: "Mathe", bild: "geo", bg: "#2B5F96" },
  { titel: "Funktionen", fach: "Mathe", bild: "funk", bg: "#DDF1F4", fg: "#0F5A66" },
  { titel: "Mechanik", fach: "Physik", bild: "mech", bg: "#0F5A66" },
  { titel: "Optik", fach: "Physik", bild: "optik", bg: "#EFE7DD", fg: "#16282B" },
  { titel: "Elektrizität", fach: "Physik", bild: "elek", bg: "#F6DFA4", fg: "#16282B" },
];

/** Deterministischer Zufall: dieselbe Aufgabe + derselbe Versuch = dieselben Zahlen. */
export function zufall(saat: string): () => number {
  let h = 1779033703 ^ saat.length;
  for (let i = 0; i < saat.length; i++) { h = Math.imul(h ^ saat.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const hatVariante = (a: Aufgabe) => !!VARIANTEN[a.id.replace(/^brueche-/, "")];

/** Die Aufgabe in ihrer nr-ten Fassung: 0 = Original, ab 1 neue Zahlen. */
export function fassung(a: Aufgabe, nr: number): Aufgabe {
  const gen = VARIANTEN[a.id.replace(/^brueche-/, "")];
  if (!nr || !gen) return a;
  const v = gen(zufall(`${a.id}#${nr}`));
  return { ...a, q: v.q, tex: v.tex, pic: v.pic, ans: v.ans, sol: v.sol };
}

export const punkteGesamt = (f: Folge) => f.tasks.reduce((s, t) => s + (t.pts || 0), 0);
export function note(f: Folge, punkte: number): string {
  return (f.key || []).find((k) => punkte >= k[2])?.[1] ?? "";
}
