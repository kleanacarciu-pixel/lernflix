// =============================================================================
// Lernflix – automatische Prüfung der Aufgaben (Staffel „Brüche")
//
// Niemand kontrolliert die Aufgaben von Hand. Deshalb prüft dieser Test jede
// Aufgabe und viele Varianten mit neuen Zahlen:
//   1. Jede Formel lässt sich mit KaTeX setzen.
//   2. Brüche stehen nie als „1/2" im Text.
//   3. Jeder Lösungsweg endet mit „Antwort: …".
//   4. Das Ergebnis wird ein zweites Mal unabhängig nachgerechnet – aus der
//      letzten Formel des Lösungswegs bzw. aus der Antwortzeile.
// =============================================================================
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import katex from "katex";
import { BRUECHE, fassung, hatVariante, note, punkteGesamt } from "../lib/lernflix/katalog.ts";
import { pruefe, bestanden, antworttyp } from "../lib/lernflix/pruefen.ts";
import { VARIANTEN, ZWEI_FEHLER, ggt, stammZerlegungen } from "../lib/lernflix/brueche-varianten.ts";
import type { Aufgabe } from "../lib/lernflix/typen.ts";

const RUNDEN = 60;
const tex = (t: string, wo: string) => assert.doesNotThrow(() => katex.renderToString(t, { throwOnError: true }), `KaTeX-Fehler in ${wo}: ${t}`);

/** Alle Brüche \dfrac{a}{b} mit reinen Zahlen aus einem KaTeX-Text. */
const brueche = (t: string) => [...t.matchAll(/\\dfrac\{(\d+)\}\{(\d+)\}/g)].map((m) => [Number(m[1]), Number(m[2])]);
const texte = (a: Aufgabe) => [a.q, ...a.sol.filter((x): x is string => typeof x === "string")];

function pruefeAufgabe(a: Aufgabe, wo: string, streng = true) {
  if (a.tex) tex(a.tex, wo);
  for (const z of a.sol) if (Array.isArray(z)) tex(z[0], wo);
  for (const c of a.ans.c || []) if (!a.ans.plain) tex(c, wo);
  for (const t of texte(a)) {
    assert.doesNotMatch(t.replace(/\{\d+\|\d+\}/g, ""), /\d\s*\/\s*\d/, `${wo}: Bruch mit Schrägstrich im Text: ${t}`);
    for (const m of t.matchAll(/\{(\d+)\|(\d+)\}/g)) assert.notEqual(Number(m[2]), 0, `${wo}: Nenner 0`);
    assert.doesNotMatch(t, /NaN|undefined|Infinity/, `${wo}: kaputter Text: ${t}`);
  }
  assert.ok(a.sol.length >= 3, `${wo}: Lösungsweg zu kurz`);
  const letzte = a.sol[a.sol.length - 1];
  assert.ok(typeof letzte === "string" && letzte.startsWith("Antwort:"), `${wo}: letzte Zeile ist nicht „Antwort: …"`);

  // Zweiter, unabhängiger Durchlauf: Antwort mit dem Lösungsweg abgleichen.
  const typ = antworttyp(a.ans), ende = letzte as string;
  if (typ === "bruch") {
    const [n, d] = a.ans.f!;
    assert.ok(d > 0 && n > 0, `${wo}: Bruch nicht positiv`);
    if (streng) assert.ok(ende.includes(`{${n}|${d}}`), `${wo}: Antwortzeile nennt den Bruch ${n} durch ${d} nicht: ${ende}`);
    // Das Ergebnis muss als Endpunkt einer Rechnung im Lösungsweg vorkommen.
    const enden = a.sol.filter((x): x is [string] => Array.isArray(x)).map((x) => brueche(x[0])).filter((x) => x.length).map((x) => x[x.length - 1]);
    assert.ok(enden.some(([ln, ld]) => ln === n && ld === d), `${wo}: keine Rechnung im Lösungsweg endet bei ${n} durch ${d}`);
    assert.equal(pruefe(a.ans, { an: String(n), ad: String(d) })?.r, "ok");
    assert.equal(pruefe(a.ans, { an: String(n * 2), ad: String(d * 2) })?.r, "eq");
    assert.equal(pruefe(a.ans, { an: String(n + 1), ad: String(d) })?.r, "no");
  } else if (typ === "zahl") {
    assert.ok(Number.isInteger(a.ans.v) && a.ans.v! > 0, `${wo}: Zahl ungültig`);
    if (streng) assert.match(ende, new RegExp(`(^|\\D)${a.ans.v}(\\D|$)`), `${wo}: Antwortzeile nennt ${a.ans.v} nicht`);
    assert.equal(pruefe(a.ans, { v: String(a.ans.v) })?.r, "ok");
    assert.equal(pruefe(a.ans, { v: String(a.ans.v! + 1) })?.r, "no");
  } else if (typ === "auswahl") {
    const c = a.ans.c!;
    assert.equal(new Set(c).size, c.length, `${wo}: doppelte Auswahl`);
    assert.ok(a.ans.ok! >= 0 && a.ans.ok! < c.length, `${wo}: richtige Auswahl fehlt`);
    // Ordnungsaufgaben und Vergleiche: die richtige Auswahl muss rechnerisch stimmen.
    const r = brueche(c[a.ans.ok!]);
    if (c[a.ans.ok!].includes("<")) for (let i = 1; i < r.length; i++) assert.ok(r[i - 1][0] * r[i][1] < r[i][0] * r[i - 1][1], `${wo}: Reihenfolge falsch`);
    if (c.length === 3 && c.join("") === "<>=") {
      const [l, rr] = brueche(a.tex!);
      const soll = l[0] * rr[1] < rr[0] * l[1] ? 0 : l[0] * rr[1] > rr[0] * l[1] ? 1 : 2;
      assert.equal(a.ans.ok, soll, `${wo}: Vergleichszeichen falsch`);
    }
    assert.equal(pruefe(a.ans, { c: String(a.ans.ok) })?.r, "ok");
  } else if (typ === "mehrteilig") {
    for (const m of a.ans.m!) { assert.equal(ggt(m.f[0], m.f[1]), 1, `${wo}: Teil ${m.l} nicht gekürzt`); assert.ok(ende.includes(`{${m.f[0]}|${m.f[1]}}`), `${wo}: Antwortzeile nennt Teil ${m.l} nicht`); }
  } else if (typ === "stammbrueche") {
    const m = /\{(\d+)\|(\d+)\}/.exec(a.q)!;
    assert.deepEqual([...a.ans.u2!].sort(), stammZerlegungen(Number(m[1]), Number(m[2])).map((x) => x.join(",")).sort());
    assert.equal(a.ans.u2!.length, 2, `${wo}: nicht genau zwei Lösungen`);
  }
}

describe("Staffel Brüche: Aufbau", () => {
  test("sechs Folgen, je 12 Aufgaben, Generalprobe mit 6 Aufgaben und 20 Punkten", () => {
    assert.equal(BRUECHE.folgen.length, 6);
    for (const f of BRUECHE.folgen.slice(0, 5)) assert.equal(f.tasks.length, 12, `Folge ${f.n}`);
    assert.equal(BRUECHE.folgen[5].tasks.length, 6);
    assert.equal(punkteGesamt(BRUECHE.folgen[5]), 20);
  });
  test("Notenschlüssel", () => {
    const g = BRUECHE.folgen[5];
    assert.equal(note(g, 20), "1"); assert.equal(note(g, 17), "2"); assert.equal(note(g, 12), "3");
    assert.equal(note(g, 9), "4"); assert.equal(note(g, 5), "5"); assert.equal(note(g, 0), "6");
  });
  test("Kennungen sind eindeutig", () => {
    const ids = BRUECHE.folgen.flatMap((f) => f.tasks.map((t) => t.id));
    assert.equal(new Set(ids).size, ids.length);
  });
  test("jede Folge hat Idee, Regel, Weg, Videoskript", () => {
    for (const f of BRUECHE.folgen) {
      assert.ok(f.script.length >= 2, `Folge ${f.n}: Videoskript`);
      if (f.test) continue;
      assert.ok(f.idea && f.rule && f.steps && f.steps.length >= 3, `Folge ${f.n}`);
      if (f.rule.tex) tex(f.rule.tex, `Folge ${f.n} Regel`);
      for (const s of f.steps) if (s[1]) tex(s[1], `Folge ${f.n} Weg`);
      for (const x of f.ex || []) for (const t of x.tex) tex(t, `Folge ${f.n} Beispiel`);
    }
  });
  test("Stufen von leicht bis Bombe in jeder Folge", () => {
    for (const f of BRUECHE.folgen.slice(0, 5)) {
      const s = new Set(f.tasks.map((t) => t.lvl));
      assert.equal(s.size, 5, `Folge ${f.n}: ${[...s].join(", ")}`);
    }
  });
  test("nur der Freitext hat keine Variante", () => {
    const ohne = BRUECHE.folgen.flatMap((f) => f.tasks).filter((t) => !hatVariante(t)).map((t) => t.id);
    assert.deepEqual(ohne, ["brueche-3-4"]);
    assert.equal(Object.keys(VARIANTEN).length, 65);
  });
  test("Vorlagen für die Zwei-Fehler-Aufgabe gehen auf", () => {
    for (const [a, n, d, t, u] of ZWEI_FEHLER) {
      const L = (n * d) / ggt(n, d), X = (a * L) / n - 1;
      assert.equal(X % t, 0); assert.equal(L % u, 0); assert.equal(ggt((a * L) / n - L / d, L), 1);
    }
  });
});

describe("Staffel Brüche: jede Aufgabe und ihre Varianten", () => {
  for (const f of BRUECHE.folgen) for (const a of f.tasks) {
    test(`${a.id}: Original`, () => pruefeAufgabe(a, a.id, false));
    if (!hatVariante(a)) continue;
    test(`${a.id}: ${RUNDEN} Varianten`, () => {
      const fragen = new Set<string>();
      for (let nr = 1; nr <= RUNDEN; nr++) {
        const v = fassung(a, nr);
        pruefeAufgabe(v, `${a.id}#${nr}`);
        assert.equal(antworttyp(v.ans), antworttyp(a.ans), `${a.id}#${nr}: anderer Antworttyp`);
        fragen.add(v.q + (v.tex || "") + JSON.stringify(v.pic || ""));
      }
      assert.ok(fragen.size >= 3, `${a.id}: nur ${fragen.size} verschiedene Varianten`);
    });
    test(`${a.id}: gleiche Nummer, gleiche Zahlen`, () => assert.deepEqual(fassung(a, 3), fassung(a, 3)));
  }
});

describe("Antworten prüfen", () => {
  test("unvollständige Eingabe wird nicht gewertet", () => {
    assert.equal(pruefe({ f: [1, 2] }, { an: "1" }), null);
    assert.equal(pruefe({ v: 3 }, { v: "drei" }), null);
    assert.equal(pruefe({}, { t: "zu kurz" }), null);
  });
  test("Freitext gilt als abgegeben", () => assert.ok(bestanden(pruefe({}, { t: "Streichen ist kein Teilen, die 6 ist kein Faktor." })?.r)));
  test("Stammbrüche in beliebiger Reihenfolge", () => {
    assert.equal(pruefe({ u2: ["3,4", "2,12"] }, { u0: "4", u1: "3" })?.r, "ok");
    assert.equal(pruefe({ u2: ["3,4", "2,12"] }, { u0: "6", u1: "6" })?.r, "no");
  });
  test("Nenner 0 ist falsch, kein Absturz", () => assert.equal(pruefe({ f: [1, 2] }, { an: "0", ad: "0" })?.r, "no"));
});
