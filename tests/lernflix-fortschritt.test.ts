// Sperr-Regeln: nächste Aufgabe und nächste Folge öffnen sich erst nach richtigen Antworten.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { BRUECHE } from "../lib/lernflix/katalog.ts";
import { aufgabeOffen, folgeOffen, folgeGeschafft, aktuelleFolge, punkte, type Stand } from "../lib/lernflix/fortschritt.ts";

const f1 = BRUECHE.folgen[0], probe = BRUECHE.folgen[5];
const alle = (n: number): Stand => Object.fromEntries(BRUECHE.folgen.slice(0, n).flatMap((f) => f.tasks.map((t) => [t.id, { ok: true, erst: true, versuche: 1, nr: 0 }])));

describe("Sperren", () => {
  test("am Anfang ist nur Aufgabe 1 von Folge 1 offen", () => {
    assert.ok(aufgabeOffen(f1, 0, {}));
    assert.equal(aufgabeOffen(f1, 1, {}), false);
    assert.ok(folgeOffen(BRUECHE, 1, {}));
    assert.equal(folgeOffen(BRUECHE, 2, {}), false);
  });
  test("eine falsche Antwort öffnet die nächste Aufgabe nicht", () => {
    const s: Stand = { [f1.tasks[0].id]: { versuche: 1, nr: 0, letzte: { r: "no" } } };
    assert.equal(aufgabeOffen(f1, 1, s), false);
  });
  test("eine richtige Antwort öffnet genau die nächste Aufgabe", () => {
    const s: Stand = { [f1.tasks[0].id]: { ok: true, versuche: 1, nr: 0 } };
    assert.ok(aufgabeOffen(f1, 1, s));
    assert.equal(aufgabeOffen(f1, 2, s), false);
  });
  test("die nächste Folge öffnet sich erst, wenn alle Aufgaben gelöst sind", () => {
    const s = alle(1);
    assert.ok(folgeOffen(BRUECHE, 2, s));
    delete s[f1.tasks[11].id];
    assert.equal(folgeOffen(BRUECHE, 2, s), false);
    assert.equal(aktuelleFolge(BRUECHE, s).n, 1);
  });
  test("ausgeblendete Aufgaben blockieren nicht", () => {
    const s = alle(1);
    delete s[f1.tasks[3].id];
    assert.ok(folgeGeschafft(f1, s, new Set([f1.tasks[3].id])));
    assert.ok(aufgabeOffen(f1, 4, s, new Set([f1.tasks[3].id])));
  });
  test("Generalprobe: Punkte nur für den ersten Versuch", () => {
    const s = alle(6);
    assert.equal(punkte(probe, s), 20);
    s[probe.tasks[4].id].erst = false;
    assert.equal(punkte(probe, s), 15);
  });
});
