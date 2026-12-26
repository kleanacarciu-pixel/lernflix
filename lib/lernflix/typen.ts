// =============================================================================
// Lernflix – Datentypen für Staffeln, Folgen und Aufgaben
//
// Texte dürfen zwei kleine Auszeichnungen enthalten:
//   {3|4}     ein echter Bruch im Fließtext (wird mit KaTeX gesetzt)
//   **fett**  Hervorhebung
// Formeln stehen immer als KaTeX-Quelltext in eigenen Feldern (`tex`).
// =============================================================================

/** Ein Bild in einer Folge oder Aufgabe. */
export type Bild =
  | { t: "kreis"; n: number; k: number; c?: string }
  | { t: "streifen"; n: number; k: number; c?: string }
  | { t: "gleich" }
  | { t: "schilder" };

/** Eine Zeile im Lösungsweg: Text oder (als Ein-Element-Liste) eine Formel. */
export type LoesungsZeile = string | [string];

/** Die erwartete Antwort. Genau eine der Formen ist gesetzt; leer = Freitext. */
export type Antwort = {
  /** Bruch: [Zähler, Nenner] */
  f?: [number, number];
  /** Mehrteilig: mehrere Brüche mit Beschriftung */
  m?: { l: string; f: [number, number] }[];
  /** Zwei Stammbrüche; jede Lösung als "kleinerNenner,größererNenner" */
  u2?: string[];
  /** Zahl, optional mit Einheit */
  v?: number;
  u?: string;
  /** Auswahl: Möglichkeiten (KaTeX, außer bei plain) und Index der richtigen */
  c?: string[];
  ok?: number;
  plain?: boolean;
};

export type Aufgabe = {
  /** Stabile Kennung, z. B. "brueche-3-x2". Unter ihr wird der Fortschritt gespeichert. */
  id: string;
  /** Stufe (bei der Generalprobe leer, dort zählen Punkte) */
  lvl: string;
  pts?: number;
  q: string;
  tex?: string;
  pic?: Bild[];
  ans: Antwort;
  sol: LoesungsZeile[];
};

/** Was ein Generator liefert: dieselbe Aufgabe mit neuen Zahlen. */
export type Variante = Pick<Aufgabe, "q" | "tex" | "pic" | "ans" | "sol">;
export type Generator = (zufall: () => number) => Variante;

export type Block = { k: "bilder"; b: Bild[] } | { k: "tex"; t: string };

export type Folge = {
  n: number;
  t: string;
  /** Kurzer Satz für Poster und Titelbild */
  kurz: string;
  test?: boolean;
  intro?: string;
  idea?: string;
  pic?: Block[];
  cap?: string;
  rule?: { a: string; tex?: string; b: string };
  steps?: [string, string?][];
  ex?: { h: string; p: string; tex: string[]; after?: string }[];
  tasks: Aufgabe[];
  /** Ungefährer Notenschlüssel der Generalprobe: [Punktebereich, Note, Mindestpunkte] */
  key?: [string, string, number][];
  script: string[];
};

export type Staffel = {
  slug: string;
  titel: string;
  fach: string;
  klasse: string;
  folgen: Folge[];
};

export const STUFEN = {
  L1: "Stufe 1 · Aufwärmen",
  L2: "Stufe 2 · Schwer",
  L4: "Stufe 3 · Sehr schwer",
  L3: "Endgegner",
  L5: "Bombe",
} as const;

/** Ergebnis einer Prüfung: richtig, wertgleich (falsche Form), falsch, Freitext. */
export type Urteil = "ok" | "eq" | "no" | "txt";
export type Bewertung = { r: Urteil; show?: string; txt?: string };
