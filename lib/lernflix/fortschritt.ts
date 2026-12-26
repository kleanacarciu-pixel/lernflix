// =============================================================================
// Lernflix – Regeln für Sperren und Fortschritt (reine Funktionen)
//
//  - Eine Aufgabe ist offen, wenn alle Aufgaben davor richtig gelöst sind.
//  - Eine Folge ist offen, wenn die Folge davor komplett gelöst ist.
//  - Ausgeblendete Aufgaben (zwei Fehlermeldungen) zählen als erledigt.
// =============================================================================
import type { Bewertung, Folge, Staffel } from "./typen.ts";

export type AufgabenStand = {
  /** richtig gelöst */
  ok?: boolean;
  /** beim allerersten Versuch richtig (zählt für die Punkte der Generalprobe) */
  erst?: boolean;
  versuche: number;
  /** Nummer der Fassung: 0 = Original, ab 1 neue Zahlen */
  nr: number;
  /** letzte Bewertung, solange sie angezeigt wird */
  letzte?: Bewertung;
};
export type Stand = Record<string, AufgabenStand>;
type Versteckt = ReadonlySet<string>;
const KEINE: Versteckt = new Set();

export const erledigt = (id: string, s: Stand, v: Versteckt = KEINE) => v.has(id) || !!s[id]?.ok;
export const sichtbar = (f: Folge, v: Versteckt = KEINE) => f.tasks.filter((t) => !v.has(t.id));
export const geloest = (f: Folge, s: Stand, v: Versteckt = KEINE) => sichtbar(f, v).filter((t) => s[t.id]?.ok).length;
export const folgeGeschafft = (f: Folge, s: Stand, v: Versteckt = KEINE) => f.tasks.every((t) => erledigt(t.id, s, v));
export const aufgabeOffen = (f: Folge, i: number, s: Stand, v: Versteckt = KEINE) => f.tasks.slice(0, i).every((t) => erledigt(t.id, s, v));
export function folgeOffen(st: Staffel, n: number, s: Stand, v: Versteckt = KEINE): boolean {
  const i = st.folgen.findIndex((f) => f.n === n);
  return i === 0 || (i > 0 && folgeGeschafft(st.folgen[i - 1], s, v));
}
/** Die Folge, die als Nächstes dran ist (nach der letzten: die letzte). */
export function aktuelleFolge(st: Staffel, s: Stand, v: Versteckt = KEINE): Folge {
  return st.folgen.find((f) => !folgeGeschafft(f, s, v)) || st.folgen[st.folgen.length - 1];
}
export const folgenGeschafft = (st: Staffel, s: Stand, v: Versteckt = KEINE) => st.folgen.filter((f) => folgeGeschafft(f, s, v)).length;
/** Punkte der Generalprobe: nur Aufgaben, die beim ersten Versuch richtig waren. */
export const punkte = (f: Folge, s: Stand) => f.tasks.reduce((sum, t) => sum + (s[t.id]?.ok && s[t.id]?.erst ? t.pts || 0 : 0), 0);
