// =============================================================================
// Staffel „Brüche" – Aufgaben-Vorlagen mit Generatoren
//
// Nach einer falschen Antwort kommt dieselbe Aufgabe mit neuen Zahlen. Die
// Zahlen, das Ergebnis und der komplette Lösungsweg werden hier vom Code
// berechnet – nicht von einer KI. Jeder Generator bekommt einen
// Zufallsgenerator (0 ≤ z() < 1) und liefert Frage, Antwort und Lösungsweg.
//
// Schlüssel = Aufgaben-Kennung ohne „brueche-" (z. B. "3-x2").
// Aufgabe 3-4 ist ein Freitext und hat deshalb keine Variante.
// =============================================================================
import type { Antwort, Bild, Generator, LoesungsZeile, Variante } from "./typen.ts";
import { F, LT } from "./brueche-vorlage.ts";

type Z = () => number;
type Br = [number, number];

// --- Rechen-Helfer -----------------------------------------------------------
export const ggt = (a: number, b: number): number => (b ? ggt(b, a % b) : Math.abs(a));
export const kgv = (a: number, b: number) => (a / ggt(a, b)) * b;
const ri = (z: Z, a: number, b: number) => a + Math.floor(z() * (b - a + 1));
const pick = <T,>(z: Z, arr: readonly T[]): T => arr[Math.floor(z() * arr.length)];
function mische<T>(z: Z, arr: readonly T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(z() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/** Wiederholt, bis der Versuch gültige Zahlen liefert. */
function bis<T>(versuch: () => T | null): T {
  for (let i = 0; i < 500; i++) { const r = versuch(); if (r !== null) return r; }
  throw new Error("Generator findet keine gültigen Zahlen");
}
const kleinsterTeiler = (a: number, b: number) => { const g = ggt(a, b); for (let p = 2; p <= g; p++) if (g % p === 0) return p; return 1; };
/** Teilerfremder Bruch p/q mit 1 ≤ p < q, q aus dem Bereich. */
const echterBruch = (z: Z, qMin: number, qMax: number, pMin = 1): Br => bis(() => {
  const q = ri(z, qMin, qMax), p = ri(z, pMin, q - 1);
  return p >= pMin && p < q && ggt(p, q) === 1 ? [p, q] as Br : null;
});
/** Bruch im Fließtext */
const b = (n: number, d: number) => `{${n}|${d}}`;
const halb = (n: number) => (n % 2 ? `${(n - 1) / 2},5` : `${n / 2}`);
const liste = (x: (number | string)[]) => (x.length < 2 ? x.join("") : `${x.slice(0, -1).join(", ")} und ${x[x.length - 1]}`);
const NAMEN = ["Emma", "Noah", "Lina", "Ben", "Sara", "Elif", "Jonas", "Mila", "Leon", "Nora"] as const;

// --- Bausteine für Lösungswege ---------------------------------------------
/** Kürzt Schritt für Schritt mit dem jeweils kleinsten gemeinsamen Teiler. */
function kuerzSchritte(a: number, d0: number): { z: LoesungsZeile[]; n: number; d: number } {
  const z: LoesungsZeile[] = [];
  let n = a, d = d0, erster = true;
  while (ggt(n, d) > 1) {
    const p = kleinsterTeiler(n, d);
    if (p > 7) z.push(`Jetzt wird es schwer: ${n} ist ${n / p} mal ${p}, und ${d} ist ${d / p} mal ${p}. In beiden steckt die ${p}. Teile beide durch ${p}.`);
    else if (erster) z.push(`Suche eine Zahl, durch die sich ${n} und ${d} beide teilen lassen: Die ${p} passt. Teile Zähler und Nenner durch ${p}. Du musst beide teilen, damit der Wert des Bruchs gleich bleibt.`);
    else z.push(`Auch ${n} und ${d} lassen sich beide durch ${p} teilen. Teile wieder Zähler und Nenner durch ${p}.`);
    z.push([`${F(n, d)} = ${F(`${n} : ${p}`, `${d} : ${p}`)} = ${F(n / p, d / p)}`]);
    n /= p; d /= p; erster = false;
  }
  z.push(`${n} und ${d} haben keinen gemeinsamen Teiler mehr. Der Bruch ist vollständig gekürzt.`);
  return { z, n, d };
}

type Term = { s: 1 | -1; n: number; d: number };
const texSumme = (t: Term[], L?: number) => t.map((x, i) => (i ? (x.s > 0 ? " + " : " - ") : "") + (L ? F((x.n * L) / x.d, L) : F(x.n, x.d))).join("");
/** Addiert und subtrahiert Brüche mit vollständigem Lösungsweg. */
function rechne(t: Term[]): { z: LoesungsZeile[]; n: number; d: number; roh: Br; L: number } {
  const L = t.map((x) => x.d).reduce(kgv);
  const z: LoesungsZeile[] = [];
  if (t.every((x) => x.d === L)) {
    z.push(`Schau zuerst auf die Nenner: Alle sind ${L}. Die Stücke sind gleich groß, du kannst sofort rechnen.`);
  } else {
    const nenner = [...new Set(t.map((x) => x.d))];
    z.push(`Die Nenner sind verschieden. Du brauchst einen gemeinsamen Nenner. Die kleinste Zahl, die sich durch ${liste(nenner)} teilen lässt, ist ${L}.`);
    for (const x of t) {
      if (x.d === L) { z.push(`${b(x.n, x.d)} hat schon den Nenner ${L} und kann so bleiben.`); continue; }
      const k = L / x.d;
      z.push(`Erweitere ${b(x.n, x.d)} mit ${k}, denn ${x.d} mal ${k} ist ${L}.`);
      z.push([`${F(x.n, x.d)} = ${F(`${x.n} \\cdot ${k}`, `${x.d} \\cdot ${k}`)} = ${F(x.n * k, L)}`]);
    }
  }
  const zs = t.map((x) => (x.n * L) / x.d);
  const sum = zs.reduce((acc, v, i) => acc + t[i].s * v, 0);
  const ausdruck = zs.map((v, i) => (i ? (t[i].s > 0 ? " + " : " - ") : "") + v).join("");
  z.push(`Rechne jetzt nur mit den Zählern. Der Nenner bleibt ${L}, denn die Stücke bleiben gleich groß.`);
  z.push([`${texSumme(t, L)} = ${F(ausdruck, L)} = ${F(sum, L)}`]);
  const g = ggt(sum, L);
  if (g > 1) {
    z.push(`${sum} und ${L} lassen sich beide durch ${g} teilen. Kürze mit ${g}.`);
    z.push([`${F(sum, L)} = ${F(`${sum} : ${g}`, `${L} : ${g}`)} = ${F(sum / g, L / g)}`]);
  } else {
    z.push(`${sum} und ${L} haben keinen gemeinsamen Teiler. Kürzen geht nicht.`);
  }
  return { z, n: sum / g, d: L / g, roh: [sum, L], L };
}
/** k/n von M: erst teilen, dann malnehmen. */
function teilVon(k: number, n: number, M: number, was: string): { z: LoesungsZeile[]; wert: number } {
  const e = M / n;
  const z: LoesungsZeile[] = [`Der Nenner ${n} sagt: Teile ${M} ${was} in ${n} gleiche Teile. So groß ist ${b(1, n)}.`, [`${M} : ${n} = ${e}`]];
  if (k === 1) z.push("Der Zähler ist 1. Du brauchst genau einen dieser Teile, also musst du nicht mehr malnehmen.");
  else z.push(`Der Zähler ${k} sagt: Du brauchst ${k} dieser Teile. Deshalb nimmst du das Ergebnis mal ${k}.`, [`${e} \\cdot ${k} = ${e * k}`]);
  return { z, wert: e * k };
}
/** Auswahl bauen: richtige Möglichkeit zuerst übergeben, gemischt zurück. */
function auswahl(z: Z, richtig: string, falsch: string[], plain = false): Antwort {
  const alle = mische(z, [richtig, ...falsch.filter((f, i, a) => f !== richtig && a.indexOf(f) === i)]);
  return { c: alle, ok: alle.indexOf(richtig), ...(plain ? { plain: true } : {}) };
}
const C3 = ["<", ">", "="];
const ZEICHEN = ["„kleiner als“", "„größer als“", "„gleich“"];

// --- Folge 1: Was ist ein Bruch? --------------------------------------------
const bildBruch = (form: "kreis" | "streifen"): Generator => (z) => {
  const n = pick(z, form === "kreis" ? [3, 4, 5, 6, 8, 10] : [3, 4, 5, 6, 7, 8]);
  const k = bis(() => { const x = ri(z, 1, n - 1); return ggt(x, n) === 1 ? x : null; });
  const wovon = form === "kreis" ? "des Kreises" : "des Streifens";
  return {
    q: "Welcher Bruchteil ist gefärbt?", pic: [{ t: form, n, k } as Bild], ans: { f: [k, n] },
    sol: [`Zähle zuerst alle Teile ${wovon}: Es sind ${n} gleich große Teile. Diese Zahl ist der Nenner, denn er sagt, in wie viele Teile das Ganze geteilt ist.`,
      `Zähle dann die gefärbten Teile: ${k === 1 ? "Es ist 1 Teil" : `Es sind ${k} Teile`}. Diese Zahl ist der Zähler, denn er zählt, wie viele Teile gemeint sind.`,
      [F(k, n)], `Antwort: ${b(k, n)} ${wovon} ${k === 1 ? "ist" : "sind"} gefärbt.`],
  };
};
const mengeBruch = (eins: boolean, dinge: readonly (readonly [string, string])[]): Generator => (z) => {
  const [k, n] = eins ? [1, ri(z, 3, 8)] : echterBruch(z, 3, 9, 2);
  const M = n * ri(z, 3, 9), [dativ, nominativ] = pick(z, dinge);
  const t = teilVon(k, n, M, dativ);
  return { q: `Berechne ${b(k, n)} von ${M} ${dativ}.`, ans: { v: t.wert, u: nominativ }, sol: [...t.z, `Antwort: ${b(k, n)} von ${M} ${dativ} sind ${t.wert} ${nominativ}.`] };
};
const SACHEN = [["Äpfeln", "Äpfel"], ["Karten", "Karten"], ["Stiften", "Stifte"], ["Keksen", "Kekse"]] as const;
const EINHEITEN = [["km", "km"], ["m", "m"], ["kg", "kg"], ["Euro", "Euro"], ["Litern", "Liter"]] as const;

const buch: Generator = (z) => {
  const [k, n] = echterBruch(z, 4, 8, 2), e = ri(z, 8, 15), M = n * e, name = pick(z, NAMEN);
  return {
    q: `Ein Buch hat ${M} Seiten. ${name} hat ${b(k, n)} davon gelesen. Wie viele Seiten fehlen noch?`, ans: { v: M - e * k, u: "Seiten" },
    sol: [`Berechne zuerst, wie viele Seiten ${name} gelesen hat. Teile das Buch in ${n} gleiche Teile, so groß ist ${b(1, n)}.`, [`${M} : ${n} = ${e}`],
      `${b(k, n)} sind ${k}-mal so viel.`, [`${e} \\cdot ${k} = ${e * k}`],
      "Gefragt ist aber, was noch fehlt. Ziehe die gelesenen Seiten von allen Seiten ab.", [`${M} - ${e * k} = ${M - e * k}`],
      `Antwort: Es fehlen noch ${M - e * k} Seiten.`],
  };
};
const geld: Generator = (z) => bis(() => {
  const n1 = pick(z, [3, 4, 5, 6]), [k2, n2] = echterBruch(z, 4, 6, 2);
  if (n1 === n2) return null;
  const M = kgv(n1, n2) * ri(z, 2, 5), a1 = M / n1, a2 = (M / n2) * k2, rest = M - a1 - a2, name = pick(z, NAMEN);
  if (rest <= 0) return null;
  return {
    q: `${name} hat ${M} Euro. Davon gehen ${b(1, n1)} für ein Buch weg und ${b(k2, n2)} für Schuhe. Wie viel Geld bleibt übrig?`, ans: { v: rest, u: "Euro" },
    sol: [`Buch: Der Nenner ${n1} sagt, dass du ${M} Euro in ${n1} gleiche Teile teilst. Ein Teil ist ${b(1, n1)}.`, [`${M} : ${n1} = ${a1}`],
      `Schuhe: Teile ${M} Euro in ${n2} gleiche Teile, das ist ${b(1, n2)}. Der Zähler ${k2} sagt, dass du ${k2} davon brauchst.`, [`${M} : ${n2} = ${M / n2} \\qquad ${M / n2} \\cdot ${k2} = ${a2}`],
      "Beide Ausgaben ziehst du vom Anfangsbetrag ab, denn dieses Geld ist weg.", [`${M} - ${a1} - ${a2} = ${rest}`],
      `Antwort: Es bleiben ${rest} Euro übrig.`],
  } as Variante;
});
const tag: Generator = (z) => {
  const [k1, n1] = pick(z, [[3, 8], [1, 3], [5, 12]] as Br[]), n2 = pick(z, [4, 6, 8, 3].filter((x) => x !== n1));
  const s1 = (24 / n1) * k1, s2 = 24 / n2, name = pick(z, NAMEN);
  return {
    q: `Ein Tag hat 24 Stunden. ${name} schläft ${b(k1, n1)} des Tages und ist ${b(1, n2)} des Tages in der Schule. Wie viele Stunden bleiben übrig?`, ans: { v: 24 - s1 - s2, u: "Stunden" },
    sol: [`Schlaf: Teile die 24 Stunden in ${n1} gleiche Teile. ${b(1, n1)} des Tages sind ${24 / n1} Stunden.${k1 > 1 ? ` ${name} schläft ${b(k1, n1)}, also ${k1}-mal so lang.` : ""}`,
      [k1 > 1 ? `24 : ${n1} = ${24 / n1} \\qquad ${24 / n1} \\cdot ${k1} = ${s1}` : `24 : ${n1} = ${s1}`],
      `Schule: ${b(1, n2)} des Tages bekommst du, wenn du 24 Stunden durch ${n2} teilst.`, [`24 : ${n2} = ${s2}`],
      "Übrig bleibt, was weder Schlaf noch Schule ist. Deshalb ziehst du beides von 24 ab.", [`24 - ${s1} - ${s2} = ${24 - s1 - s2}`],
      `Antwort: Es bleiben ${24 - s1 - s2} Stunden übrig.`],
  };
};
const klasse: Generator = (z) => bis(() => {
  const [k, n] = echterBruch(z, 5, 9, 2), e = ri(z, 2, 5);
  if (n * e > 36 || n * e < 15) return null;
  return {
    q: `${b(k, n)} einer Klasse sind ${k * e} Kinder. Wie viele Kinder sind in der ganzen Klasse?`, ans: { v: n * e, u: "Kinder" },
    sol: [`Hier kennst du nicht das Ganze, sondern nur einen Teil: ${b(k, n)} sind ${k * e} Kinder. Du rechnest also rückwärts.`,
      `Wenn ${k} Teile zusammen ${k * e} Kinder sind, dann findest du einen Teil, indem du durch ${k} teilst. So groß ist ${b(1, n)} der Klasse.`, [`${k * e} : ${k} = ${e}`],
      `Die ganze Klasse besteht aus ${n} solchen Teilen. Deshalb nimmst du einen Teil mal ${n}.`, [`${e} \\cdot ${n} = ${n * e}`],
      `Probe: ${b(1, n)} von ${n * e} ist ${e}, und ${b(k, n)} sind ${k * e}. Das passt.`, `Antwort: In der Klasse sind ${n * e} Kinder.`],
  } as Variante;
});
const zahlRueckwaerts: Generator = (z) => bis(() => {
  const [a, n1] = echterBruch(z, 3, 5, 2), [c, n2] = echterBruch(z, 4, 9, 2);
  if (n1 === n2) return null;
  const W = kgv(n1, n2) * ri(z, 1, 3), X = (W / n1) * a;
  if (W > 90) return null;
  return {
    q: `${b(a, n1)} von einer Zahl sind ${X}. Wie groß sind ${b(c, n2)} dieser Zahl?`, ans: { v: (W / n2) * c },
    sol: [`Du kennst nur einen Teil der Zahl: ${b(a, n1)} sind ${X}. Finde zuerst die ganze Zahl.`,
      `Wenn ${a} Teile zusammen ${X} sind, findest du einen Teil, indem du durch ${a} teilst. Das ist ${b(1, n1)} der Zahl.`, [`${X} : ${a} = ${X / a}`],
      `Die ganze Zahl hat ${n1} solche Teile. Deshalb mal ${n1}.`, [`${X / a} \\cdot ${n1} = ${W}`],
      `Jetzt die eigentliche Frage: ${b(c, n2)} von ${W}. Teile durch den Nenner ${n2}, das ist ${b(1, n2)}.`, [`${W} : ${n2} = ${W / n2}`],
      `Der Zähler ${c} sagt: Nimm ${c} dieser Teile.`, [`${W / n2} \\cdot ${c} = ${(W / n2) * c}`],
      `Antwort: ${b(c, n2)} der Zahl sind ${(W / n2) * c}.`],
  } as Variante;
});
const murmeln: Generator = (z) => {
  const [p1, q1, p2, q2] = pick(z, [[1, 2, 1, 4], [1, 3, 1, 4], [1, 2, 1, 5], [2, 5, 1, 2], [1, 4, 3, 8], [1, 3, 1, 2], [1, 4, 1, 6]]);
  const L = kgv(q1, q2), a = (L / q1) * p1, bb = (L / q2) * p2, r = L - a - bb, m = ri(z, 2, 6), G = r * m, T = L * m;
  return {
    q: `In einer Tüte sind rote, blaue und grüne Murmeln. ${b(p1, q1)} der Murmeln sind rot, ${b(p2, q2)} sind blau, die restlichen ${G} sind grün. Wie viele Murmeln sind in der Tüte?`, ans: { v: T, u: "Murmeln" },
    sol: [`Die beiden Brüche haben verschiedene Nenner. Damit du sie zusammen sehen kannst, teilst du die Tüte in ${L} gleiche Teile, denn ${L} lässt sich durch ${q1} und durch ${q2} teilen.`,
      `${b(p1, q1)} sind ${a} von ${L} Teilen. ${b(p2, q2)} sind ${bb} von ${L} Teilen. Zusammen sind das ${a + bb} von ${L} Teilen.`,
      ...(r === 1 ? [`Übrig bleibt 1 von ${L} Teilen. Das sind genau die ${G} grünen Murmeln. Ein Teil sind also ${G} Murmeln.`] as LoesungsZeile[]
        : [`Übrig bleiben ${r} von ${L} Teilen. Das sind genau die ${G} grünen Murmeln. Einen Teil findest du, indem du durch ${r} teilst.`, [`${G} : ${r} = ${m}`]] as LoesungsZeile[]),
      `Die ganze Tüte hat ${L} Teile. Deshalb mal ${L}.`, [`${m} \\cdot ${L} = ${T}`],
      `Probe: ${a * m} rote, ${bb * m} blaue und ${G} grüne Murmeln sind zusammen ${T}.`, `Antwort: In der Tüte sind ${T} Murmeln.`],
  };
};
const angebot: Generator = (z) => {
  const [k, n] = pick(z, [[2, 3], [4, 5], [5, 6], [3, 5], [3, 4]] as Br[]), e = pick(z, [20, 30, 40, 50, 70, 80]);
  const ding = pick(z, ["Ein Fahrrad", "Ein Tablet", "Ein Skateboard", "Ein Zelt"]);
  return {
    q: `${ding} kostet im Angebot nur noch ${b(k, n)} vom alten Preis. Jetzt kostet es ${k * e} Euro. Wie teuer war es vorher?`, ans: { v: n * e, u: "Euro" },
    sol: [`Die ${k * e} Euro sind nicht das Ganze, sondern ${b(k, n)} vom alten Preis. Du rechnest also rückwärts.`,
      `Wenn ${k} Teile zusammen ${k * e} Euro sind, findest du einen Teil, indem du durch ${k} teilst. So groß ist ${b(1, n)} vom alten Preis.`, [`${k * e} : ${k} = ${e}`],
      `Der alte Preis besteht aus ${n} solchen Teilen. Deshalb mal ${n}.`, [`${e} \\cdot ${n} = ${n * e}`],
      `Probe: ${b(1, n)} von ${n * e} ist ${e}, und ${b(k, n)} sind ${k * e}. Das passt.`, `Antwort: Der alte Preis war ${n * e} Euro.`],
  };
};

// --- Folge 2: Brüche vergleichen ---------------------------------------------
const gleicherNenner: Generator = (z) => {
  const n = ri(z, 5, 12), a = ri(z, 1, n - 1), c = bis(() => { const x = ri(z, 1, n - 1); return x !== a ? x : null; }), i = a < c ? 0 : 1;
  return {
    q: "Welches Zeichen gehört in das Kästchen?", tex: `${F(a, n)} \\;\\square\\; ${F(c, n)}`, ans: { c: C3, ok: i },
    sol: [`Schau zuerst auf die Nenner: Beide Brüche haben den Nenner ${n}. Die Stücke sind also gleich groß.`,
      `Bei gleich großen Stücken entscheidet nur die Anzahl. ${a} ${a === 1 ? "Stück ist" : "Stücke sind"} ${i ? "mehr" : "weniger"} als ${c} ${c === 1 ? "Stück" : "Stücke"}.`,
      [`${F(a, n)} ${C3[i]} ${F(c, n)}`], `Antwort: In das Kästchen gehört das Zeichen für ${ZEICHEN[i]}.`],
  };
};
const stammVergleich: Generator = (z) => {
  const a = ri(z, 2, 12), c = bis(() => { const x = ri(z, 2, 12); return x !== a ? x : null; }), i = a > c ? 0 : 1;
  return {
    q: "Welches Zeichen gehört in das Kästchen?", tex: `${F(1, a)} \\;\\square\\; ${F(1, c)}`, ans: { c: C3, ok: i },
    sol: ["Beide Brüche haben den Zähler 1. Jeder hat also genau ein Stück. Es kommt nur darauf an, wie groß das Stück ist.",
      `Je größer der Nenner, desto mehr Teile hat das Ganze und desto kleiner ist jedes Stück. ${Math.max(a, c)} ist der größere Nenner, also ist ${b(1, Math.max(a, c))} das kleinere Stück.`,
      [`${F(1, a)} ${C3[i]} ${F(1, c)}`], `Antwort: In das Kästchen gehört das Zeichen für ${ZEICHEN[i]}.`],
  };
};
/** Ordnen: `auf` ist die richtige Reihenfolge (klein nach groß). */
function ordnen(z: Z, auf: Br[], sol: LoesungsZeile[], frage = "Ordne der Größe nach. Beginne mit dem kleinsten Bruch."): Variante {
  const richtig = LT(...auf), n = auf.length;
  const falsch = [LT(...[...auf].reverse()), LT(auf[1], auf[0], ...auf.slice(2)), LT(...auf.slice(0, n - 2), auf[n - 1], auf[n - 2])];
  const zeige = bis(() => { const m = mische(z, auf); return LT(...m) !== richtig ? m : null; });
  return {
    q: frage, tex: zeige.map((x) => F(x[0], x[1])).join(" \\qquad "), ans: auswahl(z, richtig, falsch.slice(0, 2)),
    sol: [...sol, [richtig], `Antwort: Die Reihenfolge ist ${liste(auf.map((x) => b(x[0], x[1]))).replace(" und ", ", ")}.`],
  };
}
const ordneGleicheZaehler: Generator = (z) => {
  const k = ri(z, 2, 7), nenner = mische(z, Array.from({ length: 10 }, (_, i) => k + 1 + i)).slice(0, 3).sort((x, y) => y - x);
  return ordnen(z, nenner.map((n) => [k, n] as Br), [
    `Alle drei Brüche haben den Zähler ${k}. Jeder hat also ${k} Stücke. Es kommt nur darauf an, wie groß die Stücke sind.`,
    `Je größer der Nenner, desto mehr Teile hat das Ganze und desto kleiner ist jedes Stück. Mit dem Nenner ${nenner[0]} sind die Stücke am kleinsten, mit dem Nenner ${nenner[2]} am größten.`]);
};
const ueberHalb: Generator = (z) => {
  const qs = mische(z, [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]).slice(0, 3);
  const br: Br[] = [[Math.floor((qs[0] - 1) / 2), qs[0]], [Math.floor((qs[1] - 1) / 2), qs[1]], [Math.floor(qs[2] / 2) + 1, qs[2]]];
  const zeige = mische(z, br), gut = br[2];
  return {
    q: "Welcher dieser Brüche ist größer als ein Halb?", tex: zeige.map((x) => F(x[0], x[1])).join(" \\qquad "),
    ans: { c: zeige.map((x) => F(x[0], x[1])), ok: zeige.indexOf(gut) },
    sol: ["Vergleiche bei jedem Bruch den Zähler mit der Hälfte des Nenners.",
      ...zeige.map((x) => `${b(x[0], x[1])}: Die Hälfte von ${x[1]} ist ${halb(x[1])}. Der Zähler ${x[0]} ist ${x === gut ? "größer" : "kleiner"}. Der Bruch ist ${x === gut ? "größer" : "kleiner"} als ein Halb.`),
      [`${F(gut[0], gut[1])} > ${F(1, 2)}`], `Antwort: Nur ${b(gut[0], gut[1])} ist größer als ein Halb.`],
  };
};
const ordneGemischt: Generator = (z) => {
  const k = ri(z, 2, 4), q1 = ri(z, 2 * k + 1, 2 * k + 3), q2 = ri(z, q1 + 2, q1 + 5), gross = ri(z, Math.floor(q2 / 2) + 1, q2 - 1);
  return ordnen(z, [[k, q2], [k, q1], [gross, q2]], [
    `${b(k, q2)} und ${b(k, q1)} haben denselben Zähler. Mit dem größeren Nenner ${q2} sind die Stücke kleiner, also ist ${b(k, q2)} kleiner als ${b(k, q1)}.`,
    `${b(k, q1)} ist kleiner als ein Halb, denn ${k} ist weniger als die Hälfte von ${q1}.`,
    `${b(gross, q2)} ist größer als ein Halb, denn ${gross} ist mehr als die Hälfte von ${q2}. Also ist ${b(k, q1)} kleiner als ${b(gross, q2)}.`]);
};
const ordneMitHalb: Generator = (z) => {
  const k = ri(z, 3, 6), q1 = 2 * k - 1, q2 = 2 * k + 1, y = ri(z, k + 1, q1 - 1);
  return ordnen(z, [[k, q2], [1, 2], [k, q1], [y, q1]], [
    "Die Brüche haben weder alle denselben Nenner noch alle denselben Zähler. Nimm deshalb ein Halb als Messlatte.",
    `${b(k, q2)}: Die Hälfte von ${q2} ist ${halb(q2)}. Der Zähler ${k} ist kleiner. Also ist ${b(k, q2)} kleiner als ein Halb.`,
    `${b(k, q1)}: Die Hälfte von ${q1} ist ${halb(q1)}. Der Zähler ${k} ist größer. Also ist ${b(k, q1)} größer als ein Halb.`,
    `${b(y, q1)} und ${b(k, q1)} haben denselben Nenner. ${y} Stücke sind mehr als ${k} Stücke, also ist ${b(y, q1)} der größte Bruch.`]);
};
const nennerGesucht: Generator = (z) => {
  const k = ri(z, 3, 7), q = k + 4, passt = [k + 1, k + 2, k + 3];
  return {
    q: `Der Bruch soll größer als ${b(k, q)} sein, aber kleiner als 1. Welche Nenner passen in das Kästchen?`, tex: `\\dfrac{${k}}{\\square}`,
    ans: auswahl(z, liste(passt), [liste([k, ...passt]), `nur ${k + 1} und ${k + 2}`, `alle Nenner über ${q}`], true),
    sol: [`Der gesuchte Bruch und ${b(k, q)} haben denselben Zähler ${k}. Bei gleichem Zähler ist der Bruch mit dem kleineren Nenner größer, weil seine Stücke größer sind.`,
      `Größer als ${b(k, q)} heißt also: Der Nenner muss kleiner als ${q} sein.`,
      `Kleiner als 1 heißt: Der Zähler muss kleiner sein als der Nenner. Der Nenner muss also größer als ${k} sein.`,
      `Zwischen ${k} und ${q} liegen die Zahlen ${liste(passt)}.`, [passt.map((n) => F(k, n)).join(" \\qquad ")],
      `Antwort: Es passen die Nenner ${liste(passt)}.`],
  };
};
const fastGanzZwei: Generator = (z) => {
  const n = pick(z, [3, 4, 6, 7, 8, 9]), klein: Br = [n, n + 1], gross: Br = [n + 1, n + 2], zeige = mische(z, [klein, gross]);
  return {
    q: "Welcher Bruch ist größer? Entscheide ohne Rechnen.", tex: zeige.map((x) => F(x[0], x[1])).join(" \\qquad "),
    ans: { c: zeige.map((x) => F(x[0], x[1])), ok: zeige.indexOf(gross) },
    sol: ["Die Brüche haben verschiedene Zähler und verschiedene Nenner. Beide sind aber fast ein Ganzes. Schau deshalb, wie viel bis zum Ganzen fehlt.",
      `Bei ${b(n, n + 1)} fehlt ${b(1, n + 1)}. Bei ${b(n + 1, n + 2)} fehlt ${b(1, n + 2)}.`,
      `${b(1, n + 2)} ist kleiner als ${b(1, n + 1)}, weil das Ganze in mehr Teile geteilt wurde.`,
      `Bei ${b(n + 1, n + 2)} fehlt also weniger bis zum Ganzen. Deshalb ist dieser Bruch größer.`,
      [`${F(n + 1, n + 2)} > ${F(n, n + 1)}`], `Antwort: ${b(n + 1, n + 2)} ist größer als ${b(n, n + 1)}.`],
  };
};
const halbAlsMesslatte: Generator = (z) => {
  const a = ri(z, 3, 9), q1 = 2 * a + 1, h = ri(z, 4, 10), q2 = 2 * h, klein: Br = [a, q1], gross: Br = [h + 1, q2], zeige = mische(z, [klein, gross]);
  return {
    q: "Welcher Bruch ist größer? Entscheide ohne Rechnen.", tex: zeige.map((x) => F(x[0], x[1])).join(" \\qquad "),
    ans: { c: zeige.map((x) => F(x[0], x[1])), ok: zeige.indexOf(gross) },
    sol: ["Zähler und Nenner sind verschieden. Nimm ein Halb als Messlatte.",
      `${b(a, q1)}: Die Hälfte von ${q1} ist ${halb(q1)}. Der Zähler ${a} ist kleiner. Also ist der Bruch kleiner als ein Halb.`,
      `${b(h + 1, q2)}: Die Hälfte von ${q2} ist ${h}. Der Zähler ${h + 1} ist größer. Also ist der Bruch größer als ein Halb.`,
      "Ein Bruch liegt unter der Messlatte, der andere darüber. Damit ist klar, wer größer ist.",
      [`${F(a, q1)} < ${F(1, 2)} < ${F(h + 1, q2)}`], `Antwort: ${b(h + 1, q2)} ist größer.`],
  };
};
const dreiFastGanz = (z: Z) => mische(z, [4, 5, 6, 7, 8, 9, 10, 12, 15, 16, 20, 25]).slice(0, 3).sort((x, y) => x - y);
const ordneFastGanz: Generator = (z) => {
  const n = dreiFastGanz(z);
  return ordnen(z, n.map((x) => [x - 1, x] as Br), [
    "Alle drei Brüche sind fast ein Ganzes. Vergleiche deshalb, wie viel jeweils fehlt.",
    `Bei ${b(n[0] - 1, n[0])} fehlt ${b(1, n[0])}. Bei ${b(n[1] - 1, n[1])} fehlt ${b(1, n[1])}. Bei ${b(n[2] - 1, n[2])} fehlt ${b(1, n[2])}.`,
    `Je größer der Nenner, desto kleiner das fehlende Stück. Am meisten fehlt bei ${b(n[0] - 1, n[0])}, am wenigsten bei ${b(n[2] - 1, n[2])}.`,
    "Der Bruch, dem am meisten fehlt, ist der kleinste."], "Ordne der Größe nach, ohne zu rechnen. Beginne mit dem kleinsten Bruch.");
};
const amNaechstenAnEins: Generator = (z) => {
  const n = dreiFastGanz(z), br = n.map((x) => [x - 1, x] as Br), zeige = mische(z, br);
  return {
    q: "Welcher Bruch liegt am nächsten an 1?", tex: zeige.map((x) => F(x[0], x[1])).join(" \\qquad "),
    ans: { c: zeige.map((x) => F(x[0], x[1])), ok: zeige.indexOf(br[2]) },
    sol: ["Am nächsten an 1 liegt der Bruch, dem am wenigsten bis zum Ganzen fehlt.",
      `Bei ${b(n[0] - 1, n[0])} fehlt ${b(1, n[0])}. Bei ${b(n[1] - 1, n[1])} fehlt ${b(1, n[1])}. Bei ${b(n[2] - 1, n[2])} fehlt ${b(1, n[2])}.`,
      `Je größer der Nenner, desto kleiner das fehlende Stück. ${b(1, n[2])} ist das kleinste.`,
      [LT(...br)], `Antwort: ${b(n[2] - 1, n[2])} liegt am nächsten an 1.`],
  };
};

// --- Folge 3: Kürzen und Erweitern ------------------------------------------
const kuerzen = (faktoren: readonly (readonly number[])[], qMax = 7): Generator => (z) => {
  const [p, q] = echterBruch(z, 3, qMax), f = pick(z, faktoren).reduce((x, y) => x * y, 1), k = kuerzSchritte(p * f, q * f);
  return { q: "Kürze vollständig.", tex: F(p * f, q * f), ans: { f: [p, q] }, sol: [...k.z, `Antwort: ${b(p * f, q * f)} ist gekürzt ${b(p, q)}.`] };
};
const erweitern: Generator = (z) => {
  const [p, q] = echterBruch(z, 3, 9), k = ri(z, 2, 6);
  return {
    q: `Erweitere mit ${k}.`, tex: F(p, q), ans: { f: [p * k, q * k] },
    sol: [`Erweitern mit ${k} heißt: Zähler mal ${k} und Nenner mal ${k}.`, "Du musst beide malnehmen, damit der Wert des Bruchs gleich bleibt.",
      [`${F(p, q)} = ${F(`${p} \\cdot ${k}`, `${q} \\cdot ${k}`)} = ${F(p * k, q * k)}`], `Antwort: ${b(p, q)} erweitert mit ${k} ist ${b(p * k, q * k)}.`],
  };
};
const erweitereAuf = (was: "Zähler" | "Nenner"): Generator => (z) => {
  const [p, q] = echterBruch(z, 4, 12, 2), k = ri(z, 3, 8), alt = was === "Zähler" ? p : q, anderes = was === "Zähler" ? "Nenner" : "Zähler";
  return {
    q: `Erweitere so, dass der ${was} ${alt * k} ist.`, tex: F(p, q), ans: { f: [p * k, q * k] },
    sol: [`Überlege, mit welcher Zahl du den ${was} ${alt} malnehmen musst, damit ${alt * k} herauskommt: ${alt} mal ${k} ist ${alt * k}.`,
      `Beim Erweitern nimmst du Zähler und Nenner mit derselben Zahl mal, sonst ändert sich der Wert. Also auch den ${anderes} mal ${k}.`,
      [`${F(p, q)} = ${F(`${p} \\cdot ${k}`, `${q} \\cdot ${k}`)} = ${F(p * k, q * k)}`], `Antwort: ${b(p, q)} ist dasselbe wie ${b(p * k, q * k)}.`],
  };
};
const nennerKaestchen: Generator = (z) => {
  const [p, q] = echterBruch(z, 3, 9, 2), k = ri(z, 2, 6);
  return {
    q: "Welche Zahl gehört in das Kästchen?", tex: `\\dfrac{${p * k}}{\\square} \\;=\\; ${F(p, q)}`, ans: { v: q * k },
    sol: [`Vergleiche die Zähler: Aus ${p * k} ist ${p} geworden. Das passiert, wenn man durch ${k} teilt. Der Bruch wurde also mit ${k} gekürzt.`,
      `Beim Kürzen wird auch der Nenner durch ${k} geteilt. Der neue Nenner ist ${q}. Der alte Nenner war also ${k}-mal so groß.`, [`${q} \\cdot ${k} = ${q * k}`],
      `Probe: Kürze den Bruch mit ${k}.`, [`${F(p * k, q * k)} = ${F(`${p * k} : ${k}`, `${q * k} : ${k}`)} = ${F(p, q)}`],
      `Antwort: In das Kästchen gehört die ${q * k}.`],
  };
};
const summeBekannt: Generator = (z) => {
  const [p, q] = echterBruch(z, 3, 7), k = ri(z, 3, 9), S = (p + q) * k;
  return {
    q: `Ein Bruch hat den Wert ${b(p, q)}. Zähler und Nenner ergeben zusammen ${S}. Wie heißt der Bruch?`, ans: { f: [p * k, q * k] },
    sol: [`Der gesuchte Bruch hat den Wert ${b(p, q)}. Er ist also ${b(p, q)}, erweitert mit irgendeiner Zahl.`,
      `Beim Erweitern wird der Zähler ${p} mal diese Zahl und der Nenner ${q} mal diese Zahl. Zusammen sind das ${p + q} mal diese Zahl.`,
      `Zähler und Nenner sollen zusammen ${S} ergeben. Also ist ${p + q} mal die gesuchte Zahl gleich ${S}.`, [`${S} : ${p + q} = ${k}`],
      `Es wurde also mit ${k} erweitert.`, [`${F(p, q)} = ${F(`${p} \\cdot ${k}`, `${q} \\cdot ${k}`)} = ${F(p * k, q * k)}`],
      `Probe: ${p * k} plus ${q * k} ist ${S}, und ${b(p * k, q * k)} gekürzt mit ${k} ist ${b(p, q)}.`, `Antwort: Der Bruch heißt ${b(p * k, q * k)}.`],
  };
};
const zaehlerKaestchen: Generator = (z) => {
  const [p, q] = echterBruch(z, 3, 9, 2), k1 = pick(z, [6, 8, 9]), k2 = pick(z, [5, 7]);
  return {
    q: "Welche Zahl gehört in das Kästchen?", tex: `\\dfrac{\\square}{${q * k2}} \\;=\\; ${F(p * k1, q * k1)}`, ans: { v: p * k2 },
    sol: [`Der direkte Weg von ${q * k1} zu ${q * k2} ist schwer zu sehen. Kürze deshalb zuerst den Bruch auf der rechten Seite.`,
      `${p * k1} und ${q * k1} lassen sich beide durch ${k1} teilen.`, [`${F(p * k1, q * k1)} = ${F(`${p * k1} : ${k1}`, `${q * k1} : ${k1}`)} = ${F(p, q)}`],
      `Jetzt erweitere ${b(p, q)} auf den Nenner ${q * k2}. ${q} mal ${k2} ist ${q * k2}, also auch den Zähler mal ${k2}.`,
      [`${F(p, q)} = ${F(`${p} \\cdot ${k2}`, `${q} \\cdot ${k2}`)} = ${F(p * k2, q * k2)}`], `Antwort: In das Kästchen gehört die ${p * k2}.`],
  };
};

// --- Folge 4: Addieren und Subtrahieren -------------------------------------
type Wahl = (z: Z) => Term[] | null;
/** Rechenaufgabe aus Termen; verlangt Kürzen nur, wenn es etwas zu kürzen gibt. */
const rechenAufgabe = (wahl: Wahl, max = 1): Generator => (z) => bis(() => {
  const t = wahl(z); if (!t) return null;
  const r = rechne(t);
  if (r.n <= 0 || r.d === 1 || r.n / r.d > max) return null;
  const gekuerzt = r.roh[0] !== r.n;
  return { q: gekuerzt ? "Berechne und kürze vollständig." : "Berechne.", tex: texSumme(t), ans: { f: [r.n, r.d] }, sol: [...r.z, `Antwort: Das Ergebnis ist ${b(r.n, r.d)}.`] } as Variante;
});
const zwei = (nenner: readonly Br[], s: 1 | -1): Wahl => (z) => {
  const [d1, d2] = mische(z, pick(z, nenner)), a = echterBruch(z, d1, d1), c = echterBruch(z, d2, d2);
  return [{ s: 1, n: a[0], d: d1 }, { s, n: c[0], d: d2 }];
};
const gleichnamig = (s: 1 | -1, kuerzbar: boolean): Wahl => (z) => {
  const n = pick(z, kuerzbar ? [6, 8, 9, 10, 12] : [5, 7, 9, 11, 13]), a = ri(z, 1, n - 1), c = ri(z, 1, n - 1), e = a + s * c;
  if (e <= 0 || e >= n || a === c || (ggt(e, n) > 1) !== kuerzbar) return null;
  return [{ s: 1, n: a, d: n }, { s, n: c, d: n }];
};
const VIELFACH: Br[] = [[2, 4], [2, 6], [3, 6], [3, 9], [4, 8], [5, 10], [2, 8], [4, 12]];
const TEILERFREMD: Br[] = [[3, 4], [4, 5], [2, 5], [3, 5], [2, 7], [3, 7], [2, 3], [4, 7]];
const VERWANDT: Br[] = [[6, 8], [4, 6], [6, 9], [8, 12], [9, 12], [10, 15], [4, 10], [6, 10]];
const GROSS: Br[] = [[12, 18], [8, 12], [10, 15], [9, 12], [12, 16], [9, 15], [10, 12]];
const dreiTerme: Wahl = (z) => {
  const d = mische(z, pick(z, [[3, 4, 6], [2, 3, 4], [2, 4, 8], [3, 6, 9], [2, 5, 10], [4, 6, 12], [2, 3, 6]]));
  const t = d.map((x, i) => ({ s: (i === 2 ? -1 : 1) as 1 | -1, n: echterBruch(z, x, x)[0], d: x }));
  return t[0].n / t[0].d + t[1].n / t[1].d > t[2].n / t[2].d ? t : null;
};
const kaestchenMinus: Generator = (z) => bis(() => {
  const t = zwei([...TEILERFREMD, ...VERWANDT], -1)(z)!;
  const r = rechne(t);
  if (r.n <= 0) return null;
  const [A, C] = t, L = r.L, cz = (C.n * L) / C.d, az = (A.n * L) / A.d;
  return {
    q: `Welcher Bruch gehört in das Kästchen?${r.roh[0] !== r.n ? " Kürze vollständig." : ""}`, tex: `${F(A.n, A.d)} - \\square \\;=\\; ${F(C.n, C.d)}`, ans: { f: [r.n, r.d] },
    sol: [`Von ${b(A.n, A.d)} wird etwas abgezogen, und ${b(C.n, C.d)} bleibt übrig. Das Abgezogene ist genau der Unterschied zwischen ${b(A.n, A.d)} und ${b(C.n, C.d)}. Rechne also ${b(A.n, A.d)} minus ${b(C.n, C.d)}.`,
      ...r.z, "Probe: Setze das Ergebnis in das Kästchen ein und rechne nach.",
      [`${F(az, L)} - ${F(r.roh[0], L)} = ${F(cz, L)}${cz !== C.n ? ` = ${F(C.n, C.d)}` : ""}`], `Antwort: In das Kästchen gehört ${b(r.n, r.d)}.`],
  } as Variante;
});
const tank: Generator = (z) => bis(() => {
  const A = pick(z, [[5, 6], [3, 4], [7, 8], [2, 3], [4, 5], [5, 8]] as Br[]), d2 = pick(z, [2, 3, 4, 6]), d3 = pick(z, [3, 4, 6, 8]);
  if (d2 === d3 || A[0] / A[1] <= 1 / d2) return null;
  const t: Term[] = [{ s: 1, n: A[0], d: A[1] }, { s: -1, n: 1, d: d2 }, { s: 1, n: 1, d: d3 }], r = rechne(t);
  if (r.n >= r.d || t.every((x) => x.d === r.L)) return null;
  return {
    q: `Ein Tank ist zu ${b(A[0], A[1])} gefüllt. Erst wird ${b(1, d2)} des Tanks verbraucht, dann wird ${b(1, d3)} des Tanks nachgefüllt. Wie voll ist der Tank jetzt?${r.roh[0] !== r.n ? " Kürze vollständig." : ""}`, ans: { f: [r.n, r.d] },
    sol: [`Übersetze den Text in eine Rechnung: Am Anfang ${b(A[0], A[1])}. Verbraucht heißt minus ${b(1, d2)}. Nachgefüllt heißt plus ${b(1, d3)}.`, [texSumme(t)],
      ...r.z, `Antwort: Der Tank ist zu ${b(r.n, r.d)} gefüllt.`],
  } as Variante;
});
/** Alle Zerlegungen von n/d in zwei verschiedene Stammbrüche (kleinerer Nenner zuerst). */
export function stammZerlegungen(n: number, d: number): Br[] {
  const r: Br[] = [];
  for (let a = 2; a * n < 2 * d; a++) { const zn = n * a - d, nn = d * a; if (zn > 0 && nn % zn === 0 && nn / zn > a) r.push([a, nn / zn]); }
  return r;
}
const stammSumme: Generator = (z) => {
  const [n, d] = pick(z, [[5, 12], [3, 10], [5, 18]] as Br[]), lsg = stammZerlegungen(n, d);
  const zeilen: LoesungsZeile[] = [];
  lsg.forEach(([a, c], i) => {
    const L = kgv(d, a);
    zeilen.push(`${i ? "Zweite" : "Erste"} Lösung: Probiere ${b(1, a)} als ersten Bruch und rechne aus, was bis ${b(n, d)} noch fehlt. Der gemeinsame Nenner von ${d} und ${a} ist ${L}.`,
      [`${F(n, d)} - ${F(1, a)} = ${F((n * L) / d, L)} - ${F(L / a, L)} = ${F((n * L) / d - L / a, L)}${L !== c ? ` = ${F(1, c)}` : ""}`],
      `Der Rest hat den Zähler 1. Also passt ${b(1, a)} plus ${b(1, c)}.`);
  });
  return {
    q: `Finde zwei verschiedene Brüche mit dem Zähler 1, deren Summe ${b(n, d)} ist. Es gibt zwei Lösungen, eine genügt.`, ans: { u2: lsg.map((x) => x.join(",")) },
    sol: [`Gesucht sind zwei Brüche mit dem Zähler 1. Probiere der Reihe nach ${b(1, 2)}, ${b(1, 3)}, ${b(1, 4)} und so weiter als ersten Bruch und prüfe, ob der Rest auch den Zähler 1 hat.`,
      ...zeilen, `Antwort: Die beiden Lösungen sind ${lsg.map(([a, c]) => `${b(1, a)} plus ${b(1, c)}`).join(" und ")}.`],
  };
};
const pizzaRest: Generator = (z) => bis(() => {
  const [d1, d2] = mische(z, pick(z, [[3, 5], [4, 5], [3, 4], [2, 5], [3, 8], [4, 6], [5, 6]])), k1 = ri(z, 1, 2), k2 = ri(z, 1, 2);
  if (ggt(k1, d1) > 1 || ggt(k2, d2) > 1) return null;
  const r = rechne([{ s: 1, n: k1, d: d1 }, { s: 1, n: k2, d: d2 }]), [su, L] = r.roh, rest = L - su;
  if (rest <= 0) return null;
  const g = ggt(rest, L), [n1, n2] = mische(z, NAMEN);
  const zeilen = r.z.slice(0, r.roh[0] !== r.n ? -2 : -1); // die Summe selbst muss nicht gekürzt werden
  return {
    q: `${n1} isst ${b(k1, d1)} einer Pizza. ${n2} isst ${b(k2, d2)} derselben Pizza. Welcher Bruchteil der Pizza bleibt übrig?${g > 1 ? " Kürze vollständig." : ""}`, ans: { f: [rest / g, L / g] },
    sol: ["Rechne zuerst aus, wie viel beide zusammen essen.", ...zeilen,
      `Die ganze Pizza sind ${b(L, L)}. Ziehe davon ab, was gegessen wurde.`, [`${F(L, L)} - ${F(su, L)} = ${F(rest, L)}`],
      ...(g > 1 ? [`${rest} und ${L} lassen sich beide durch ${g} teilen. Kürze mit ${g}.`, [`${F(rest, L)} = ${F(rest / g, L / g)}`]] as LoesungsZeile[] : []),
      `Antwort: Es bleiben ${b(rest / g, L / g)} der Pizza übrig.`],
  } as Variante;
});

// --- Folge 5: Fehler finden --------------------------------------------------
const nennerAddiert = (stamm: boolean): Generator => (z) => bis(() => {
  const n = pick(z, stamm ? [3, 5, 7, 9] : [7, 9, 11, 13]), a = stamm ? 1 : ri(z, 1, n - 2), c = stamm ? 1 : ri(z, 1, n - 2);
  if (a + c >= n || ggt(a + c, n) > 1 || (!stamm && a === c)) return null;
  return {
    q: "Finde den Fehler und gib das richtige Ergebnis ein.", tex: `${F(a, n)} + ${F(c, n)} = ${F(a + c, 2 * n)}`, ans: { f: [a + c, n] },
    sol: [`Schau, was gerechnet wurde: Oben ${a} plus ${c} gleich ${a + c}, das stimmt. Unten ${n} plus ${n} gleich ${2 * n}, das ist der Fehler.`,
      "Warum ist das falsch? Der Nenner sagt nur, wie groß die Stücke sind. Wenn du gleich große Stücke zusammenlegst, bleiben sie gleich groß.",
      `Richtig: Nur die Zähler addieren, der Nenner bleibt ${n}.`, [`${F(a, n)} + ${F(c, n)} = ${F(a + c, n)}`], `Antwort: Richtig ist ${b(a + c, n)}.`],
  } as Variante;
});
/** Nur der Zähler wurde geteilt: g = gemeinsamer Teiler, t = womit oben geteilt wurde. */
const nurObenGekuerzt = (paare: readonly Br[]): Generator => (z) => {
  const [p, q] = echterBruch(z, 3, 7), [g, t] = pick(z, paare), A = p * g, B = q * g;
  return {
    q: "Hier wurde gekürzt. Finde den Fehler und gib das richtige Ergebnis ein. Kürze vollständig.", tex: `${F(A, B)} = ${F(A / t, B)}`, ans: { f: [p, q] },
    sol: [`Schau, was sich geändert hat: Der Zähler wurde von ${A} auf ${A / t} verkleinert, also durch ${t} geteilt. Der Nenner ist ${B} geblieben.`,
      "Warum ist das falsch? Wer nur oben teilt, hat weniger Stücke, aber die Stücke sind nicht größer geworden. Der Bruch ist dann kleiner und nicht mehr derselbe.",
      `Richtig: Zähler und Nenner durch dieselbe Zahl teilen. In ${A} und in ${B} steckt die ${g}.`, [`${F(A, B)} = ${F(`${A} : ${g}`, `${B} : ${g}`)} = ${F(p, q)}`],
      `Antwort: Richtig gekürzt ist ${b(A, B)} gleich ${b(p, q)}.`],
  };
};
const minusFalsch = (nenner: readonly Br[], name: boolean): Generator => (z) => bis(() => {
  const [d, bb] = pick(z, nenner), a = echterBruch(z, bb, bb)[0], c = echterBruch(z, d, d)[0];
  if (a <= c || a / bb <= c / d || bb <= d) return null;
  const r = rechne([{ s: 1, n: a, d: bb }, { s: -1, n: c, d }]), fz = a - c, fn = bb - d, wer = pick(z, NAMEN);
  if (fz === r.n && fn === r.d) return null;
  return {
    q: `${name ? `${wer} hat zwei Fehler in einer Zeile gemacht. Finde beide und gib das richtige Ergebnis ein.` : "Finde den Fehler und gib das richtige Ergebnis ein."}${r.roh[0] !== r.n ? " Kürze vollständig." : ""}`,
    tex: `${F(a, bb)} - ${F(c, d)} = ${F(fz, fn)}${fz % fn === 0 ? ` = ${fz / fn}` : ""}`, ans: { f: [r.n, r.d] },
    sol: [`Schätze zuerst: Das falsche Ergebnis ${b(fz, fn)} ist größer als ${b(a, bb)}, obwohl etwas abgezogen wurde. Das kann nicht stimmen.`,
      `Fehler 1: Oben wurde ${a} minus ${c} gerechnet, obwohl die Stücke noch nicht gleich groß sind. Zähler darf man erst verrechnen, wenn die Nenner gleich sind.`,
      `Fehler 2: Unten wurde ${bb} minus ${d} gerechnet. Nenner werden nie verrechnet.`,
      "Jetzt richtig:", ...r.z, `Antwort: Richtig ist ${b(r.n, r.d)}.`],
  } as Variante;
});
const nurObenErweitert: Generator = (z) => {
  const [p, q] = echterBruch(z, 3, 9), k = ri(z, 2, 5);
  return {
    q: `Hier wurde mit ${k} erweitert. Finde den Fehler und gib das richtige Ergebnis ein.`, tex: `${F(p, q)} = ${F(`${p} \\cdot ${k}`, q)} = ${F(p * k, q)}`, ans: { f: [p * k, q * k] },
    sol: [`Nur der Zähler wurde mal ${k} genommen. Der Nenner ist ${q} geblieben.`,
      `Warum ist das falsch? Jetzt gibt es ${k}-mal so viele Stücke, aber die Stücke sind gleich groß geblieben. ${b(p * k, q)} ist also ${k}-mal so viel wie ${b(p, q)}. Der Wert hat sich geändert.`,
      `Richtig: Zähler und Nenner mal ${k}.`, [`${F(p, q)} = ${F(`${p} \\cdot ${k}`, `${q} \\cdot ${k}`)} = ${F(p * k, q * k)}`], `Antwort: Richtig ist ${b(p * k, q * k)}.`],
  };
};
const plusFalsch: Generator = (z) => bis(() => {
  const t = zwei(TEILERFREMD, 1)(z)!, r = rechne(t), [A, C] = t;
  if (r.d === 1) return null;
  return {
    q: `Finde den Fehler und gib das richtige Ergebnis ein.${r.roh[0] !== r.n ? " Kürze vollständig." : ""}`, tex: `${texSumme(t)} = ${F(A.n + C.n, A.d + C.d)}`, ans: { f: [r.n, r.d] },
    sol: [`Schätze zuerst: Das falsche Ergebnis ${b(A.n + C.n, A.d + C.d)} ist kleiner als der größere der beiden Brüche. Wenn du etwas dazuzählst, muss aber mehr herauskommen. Hier stimmt etwas nicht.`,
      `Der Fehler: Es wurde oben ${A.n} plus ${C.n} und unten ${A.d} plus ${C.d} gerechnet. Nenner darf man nie addieren.`,
      "Jetzt richtig:", ...r.z, `Antwort: Richtig ist ${b(r.n, r.d)}.`],
  } as Variante;
});
const ziffernGestrichen: Generator = (z) => {
  const [A, B] = pick(z, [[12, 32], [14, 24], [15, 45], [16, 26], [25, 45], [12, 42], [14, 34], [15, 25]] as Br[]);
  const zi = A % 10, a = (A - zi) / 10, c = (B - zi) / 10, k = kuerzSchritte(A, B), wer = pick(z, NAMEN);
  return {
    q: `${wer} streicht oben und unten die ${zi}. Was ist falsch? Gib das richtig gekürzte Ergebnis ein.`, tex: `\\dfrac{${a}\\cancel{${zi}}}{${c}\\cancel{${zi}}} \\;=\\; ${F(a, c)}`, ans: { f: [k.n, k.d] },
    sol: [`${wer} hat die Ziffer ${zi} oben und unten gestrichen. Das sieht aus wie Kürzen, ist aber keins.`,
      `Warum ist das falsch? ${A} ist ${a * 10} plus ${zi}, und ${B} ist ${c * 10} plus ${zi}. Die ${zi} ist hier kein Faktor. Kürzen darf man nur durch Teilen.`,
      "Jetzt richtig:", ...k.z, `Antwort: Richtig ist ${b(k.n, k.d)}, nicht ${b(a, c)}.`],
  };
};
const plusErweitert: Generator = (z) => {
  const [p, q] = echterBruch(z, 3, 8), k = ri(z, 2, 4), wer = pick(z, NAMEN);
  return {
    q: `${wer} erweitert so. Das ist falsch. Erweitere richtig mit ${k}.`, tex: `${F(p, q)} = ${F(`${p} + ${k}`, `${q} + ${k}`)} = ${F(p + k, q + k)}`, ans: { f: [p * k, q * k] },
    sol: [`${wer} hat oben und unten ${k} addiert. Erweitern bedeutet aber, oben und unten mit derselben Zahl malzunehmen.`,
      `Warum ist Addieren falsch? Probe mit dem Abstand zum Ganzen: Bei ${b(p, q)} fehlt ${b(q - p, q)}. Bei ${b(p + k, q + k)} fehlt ${b(q - p, q + k)}. Gleicher Zähler, aber größerer Nenner: Es fehlt weniger. Die Brüche sind also nicht gleich groß.`,
      `Richtig erweitert mit ${k}: Zähler mal ${k} und Nenner mal ${k}.`, [`${F(p, q)} = ${F(`${p} \\cdot ${k}`, `${q} \\cdot ${k}`)} = ${F(p * k, q * k)}`],
      `Antwort: ${b(p, q)} erweitert mit ${k} ist ${b(p * k, q * k)}.`],
  };
};
/** [Zähler, Nenner, Nenner des Stammbruchs, falscher Teiler oben, falscher Teiler unten] */
export const ZWEI_FEHLER = [[7, 8, 6, 4, 2], [3, 4, 6, 4, 2], [5, 8, 6, 2, 3], [8, 9, 6, 3, 2]] as const;
const zweiFehler: Generator = (z) => {
  const [a, n, d, t, u] = pick(z, ZWEI_FEHLER), L = kgv(n, d), A = (a * L) / n, X = A - 1, Y = A - L / d;
  return {
    q: "In dieser Rechnung stecken zwei Fehler. Finde beide und gib das richtige Ergebnis ein.",
    tex: `${F(a, n)} - ${F(1, d)} = ${F(A, L)} - ${F(1, L)} = ${F(X, L)} = ${F(X / t, L / u)}`, ans: { f: [Y, L] },
    sol: [`Gehe die Rechnung Schritt für Schritt durch. Erster Schritt: ${b(a, n)} wurde zu ${b(A, L)}. Das stimmt, denn oben und unten wurde mal ${L / n} gerechnet.`,
      `Fehler 1: ${b(1, d)} wurde zu ${b(1, L)}. Der Nenner wurde mal ${L / d} genommen, der Zähler aber nicht. Richtig ist ${b(L / d, L)}.`,
      `Fehler 2: Am Ende wurde ${b(X, L)} zu ${b(X / t, L / u)}. Oben wurde durch ${t} geteilt, unten aber durch ${u}. Beim Kürzen muss es dieselbe Zahl sein.`,
      `Jetzt richtig: Beide Brüche auf den Nenner ${L} bringen und die Zähler subtrahieren.`, [`${F(a, n)} - ${F(1, d)} = ${F(A, L)} - ${F(L / d, L)} = ${F(Y, L)}`],
      `${Y} und ${L} haben keinen gemeinsamen Teiler. Kürzen geht nicht.`, `Antwort: Richtig ist ${b(Y, L)}.`],
  };
};
const dreiStamm: Generator = (z) => {
  const d = pick(z, [[2, 3, 12], [3, 6, 12], [2, 4, 16], [2, 5, 10], [4, 8, 16], [3, 4, 12]]), S = d[0] + d[1] + d[2];
  const t = d.map((x) => ({ s: 1 as const, n: 1, d: x })), r = rechne(t);
  return {
    q: `Finde den Fehler und gib das richtige Ergebnis ein.${r.roh[0] !== r.n ? " Kürze vollständig." : ""}`, tex: `${texSumme(t)} = ${F(3, S)}`, ans: { f: [r.n, r.d] },
    sol: [`Schätze zuerst: ${b(1, d[0])} allein ist schon mehr als ${b(3, S)}. Das Ergebnis kann nicht stimmen.`,
      "Der Fehler: Alle Zähler und alle Nenner wurden einzeln addiert.", "Jetzt richtig:", ...r.z, `Antwort: Richtig ist ${b(r.n, r.d)}.`],
  };
};

// --- Folge 6: Generalprobe ---------------------------------------------------
const probeBilder: Generator = (z) => {
  const n1 = pick(z, [5, 7, 8, 9]), k1 = bis(() => { const x = ri(z, 2, n1 - 1); return ggt(x, n1) === 1 ? x : null; });
  const n2 = pick(z, [6, 8, 9, 10]), k2 = bis(() => { const x = ri(z, 2, n2 - 1); return ggt(x, n2) > 1 ? x : null; }), g = ggt(k2, n2);
  return {
    q: "Welcher Bruchteil ist gefärbt? Kürze, wenn möglich.", pic: [{ t: "kreis", n: n1, k: k1 }, { t: "streifen", n: n2, k: k2 }],
    ans: { m: [{ l: "Kreis", f: [k1, n1] }, { l: "Streifen", f: [k2 / g, n2 / g] }] },
    sol: [`Kreis: Zähle alle Teile. Es sind ${n1} gleich große Teile, das ist der Nenner. ${k1} davon sind gefärbt, das ist der Zähler.`, [F(k1, n1)],
      `${k1} und ${n1} haben keinen gemeinsamen Teiler. Kürzen geht nicht.`,
      `Streifen: ${n2} gleich große Teile, ${k2} davon sind gefärbt.`, [F(k2, n2)],
      `${k2} und ${n2} lassen sich beide durch ${g} teilen. Kürze mit ${g}, also beide durch ${g} teilen.`, [`${F(k2, n2)} = ${F(`${k2} : ${g}`, `${n2} : ${g}`)} = ${F(k2 / g, n2 / g)}`],
      `Antwort: Im Kreis sind ${b(k1, n1)} gefärbt, im Streifen ${b(k2 / g, n2 / g)}.`],
  };
};
const probeKuerzen: Generator = (z) => {
  const [p1, q1] = echterBruch(z, 3, 5), [p2, q2] = echterBruch(z, 3, 7), f1 = pick(z, [4, 6, 9]), f2 = pick(z, [10, 14, 15]);
  const k1 = kuerzSchritte(p1 * f1, q1 * f1), k2 = kuerzSchritte(p2 * f2, q2 * f2);
  return {
    q: "Kürze vollständig.", tex: `\\text{a)}\\; ${F(p1 * f1, q1 * f1)} \\qquad \\text{b)}\\; ${F(p2 * f2, q2 * f2)}`,
    ans: { m: [{ l: "a)", f: [p1, q1] }, { l: "b)", f: [p2, q2] }] },
    sol: ["Zuerst a).", ...k1.z, "Jetzt b).", ...k2.z, `Antwort: a) ${b(p1, q1)} und b) ${b(p2, q2)}.`],
  };
};
const probeRechnen: Generator = (z) => bis(() => {
  const t1 = zwei(VIELFACH, 1)(z)!, t2 = zwei(VERWANDT, -1)(z)!, r1 = rechne(t1), r2 = rechne(t2);
  if (r1.n >= r1.d || r2.n <= 0 || r1.d === 1) return null;
  return {
    q: "Berechne. Kürze, wenn möglich.", tex: `\\text{a)}\\; ${texSumme(t1)} \\qquad \\text{b)}\\; ${texSumme(t2)}`,
    ans: { m: [{ l: "a)", f: [r1.n, r1.d] }, { l: "b)", f: [r2.n, r2.d] }] },
    sol: ["Zuerst a).", ...r1.z, "Jetzt b).", ...r2.z, `Antwort: a) ${b(r1.n, r1.d)} und b) ${b(r2.n, r2.d)}.`],
  } as Variante;
});
const probeFehler: Generator = (z) => {
  const n = pick(z, [6, 8, 10, 12]), wer = pick(z, NAMEN);
  return {
    q: `${wer} rechnet so. Finde den Fehler und gib das richtige Ergebnis ein. Kürze vollständig.`, tex: `${F(1, n)} + ${F(1, n)} = ${F(2, 2 * n)}`, ans: { f: [1, n / 2] },
    sol: [`${wer} hat oben 1 plus 1 und unten ${n} plus ${n} gerechnet. Der Fehler steckt im Nenner.`,
      `Warum ist das falsch? Die Stücke bleiben gleich groß, wenn du sie zusammenlegst. Außerdem ist ${b(2, 2 * n)} gekürzt wieder ${b(1, n)}. Dann wäre gar nichts dazugekommen.`,
      "Richtig: Zähler addieren, Nenner bleibt. Danach mit 2 kürzen.", [`${F(1, n)} + ${F(1, n)} = ${F(2, n)} = ${F(1, n / 2)}`],
      `Antwort: Richtig ist ${b(2, n)}, gekürzt ${b(1, n / 2)}.`],
  };
};

export const VARIANTEN: Record<string, Generator> = {
  "1-0": bildBruch("kreis"), "1-x0": bildBruch("streifen"), "1-x1": mengeBruch(true, SACHEN), "1-1": mengeBruch(false, EINHEITEN),
  "1-x2": mengeBruch(false, EINHEITEN), "1-x3": buch, "1-2": geld, "1-3": tag, "1-4": klasse, "1-5": zahlRueckwaerts, "1-6": murmeln, "1-x4": angebot,
  "2-0": gleicherNenner, "2-x0": stammVergleich, "2-x1": gleicherNenner, "2-1": ordneGleicheZaehler, "2-x2": ueberHalb, "2-x3": ordneGemischt,
  "2-2": ordneMitHalb, "2-3": nennerGesucht, "2-4": fastGanzZwei, "2-5": halbAlsMesslatte, "2-6": ordneFastGanz, "2-x4": amNaechstenAnEins,
  "3-0": kuerzen([[2], [3], [5], [7]]), "3-x0": kuerzen([[2], [3], [5]]), "3-x1": erweitern, "3-1": kuerzen([[2, 3, 7], [2, 3, 5], [2, 5, 7], [3, 3, 5], [2, 2, 7]], 5),
  "3-x2": kuerzen([[2, 2, 3], [2, 3, 3], [2, 2, 5], [3, 5], [2, 7]]), "3-x3": erweitereAuf("Zähler"), "3-2": erweitereAuf("Nenner"), "3-3": nennerKaestchen,
  "3-5": kuerzen([[2, 2, 13], [2, 3, 11], [3, 3, 13], [2, 2, 17], [2, 7, 11]], 5), "3-6": summeBekannt, "3-x4": zaehlerKaestchen,
  "4-0": rechenAufgabe(gleichnamig(1, false)), "4-x0": rechenAufgabe(gleichnamig(-1, true)), "4-x1": rechenAufgabe(zwei(VIELFACH, 1)),
  "4-1": rechenAufgabe(zwei(VERWANDT, -1)), "4-x2": rechenAufgabe(zwei(TEILERFREMD, 1)), "4-x3": rechenAufgabe(zwei([...VERWANDT, ...TEILERFREMD], -1)),
  "4-2": rechenAufgabe(zwei(GROSS, 1)), "4-3": rechenAufgabe(dreiTerme, 1.5), "4-4": kaestchenMinus, "4-5": tank, "4-6": stammSumme, "4-x4": pizzaRest,
  "5-0": nennerAddiert(false), "5-x0": nennerAddiert(true), "5-x1": nurObenGekuerzt([[2, 2], [3, 3], [5, 5]]), "5-1": nurObenGekuerzt([[4, 2], [6, 2], [6, 3]]),
  "5-x2": minusFalsch([[2, 4], [2, 6], [3, 6], [2, 8], [4, 8], [3, 9]], false), "5-x3": nurObenErweitert, "5-2": plusFalsch, "5-3": ziffernGestrichen,
  "5-4": minusFalsch([[3, 4], [2, 3], [3, 5], [4, 5], [2, 5], [5, 6]], true), "5-5": plusErweitert, "5-6": zweiFehler, "5-x4": dreiStamm,
  "6-0": probeBilder, "6-1": mengeBruch(false, EINHEITEN), "6-2": probeKuerzen, "6-3": ordneGleicheZaehler, "6-4": probeRechnen, "6-5": probeFehler,
};
