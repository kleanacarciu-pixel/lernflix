// =============================================================================
// Zähler-Listen als Verlauf: Jedes Datum bleibt stehen und sagt, ob es noch
// offen oder schon erledigt ist. Anlass (Dez. 2026): Bei Paula standen unter
// „Gutschrift" 3 Daten, der Zähler sagte 1 – welche ist offen?
// =============================================================================
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { groupBalanceDates } from "../lib/kalender.ts";

const r = (slot_date: string, hour: number, teil: Record<string, unknown>) => ({
  slot_date, hour, kind: "absage", credited: false, counted: null as string | null,
  note: null as string | null, status: "abgesagt", abrechnung_id: null as string | null, ...teil,
});

// Paulas Konto (Stand 20.12.2026): 1 Gutschrift, 1 Minus, 0 Plus
const paula = [
  r("2026-09-14", 11, { kind: "einzel", status: "bestaetigt", counted: "makeup" }),
  r("2026-09-23", 15, { note: "anna_cancel" }),
  r("2026-09-28", 18, { kind: "einzel", status: "bestaetigt", counted: "makeup" }),
  r("2026-11-11", 15, { note: "anna_cancel" }),
  r("2026-11-17", 17, { kind: "einzel", status: "bestaetigt", counted: "makeup" }),
  r("2026-11-25", 15, { credited: true }),
  r("2026-12-09", 15, { note: "anna_cancel" }),
];

describe("Offen oder erledigt – der Zähler entscheidet", () => {
  const d = groupBalanceDates(paula, { minus: 1, plus: 0, nach: 1 });
  test("Gutschrift: die neueste ist offen, die älteren sind nachgeholt", () => {
    assert.equal(d.nach.length, 3);
    assert.match(d.nach[0], /09\.12\..*– offen$/);
    assert.match(d.nach[1], /11\.11\..*✓ nachgeholt$/);
    assert.match(d.nach[2], /23\.09\..*✓ nachgeholt$/);
  });
  test("Minus: die eine Absage ist offen", () => {
    assert.deepEqual(d.minus.length, 1);
    assert.match(d.minus[0], /25\.11\..*– offen$/);
  });
  test("keine Plusstunden", () => assert.equal(d.plus.length, 0));
});

describe("Sonderfälle", () => {
  test("Zähler höher als Daten (Handkorrektur) wird ehrlich genannt", () => {
    const d = groupBalanceDates([r("2026-10-01", 15, { credited: true })], { minus: 2, plus: 0, nach: 0 });
    assert.match(d.minus[0], /offen$/);
    assert.match(d.minus[1], /1 offen ohne Datum/);
  });
  test("abgerechnete Zusatzstunden bleiben stehen, als abgerechnet", () => {
    const d = groupBalanceDates([
      r("2026-12-01", 16, { kind: "einzel", status: "bestaetigt", counted: "plus" }),
      r("2026-11-01", 16, { kind: "einzel", status: "bestaetigt", counted: "plus", abrechnung_id: "abr" }),
    ], { minus: 0, plus: 1, nach: 0 });
    assert.match(d.plus[0], /01\.12\..*– offen$/);
    assert.match(d.plus[1], /01\.11\..*✓ abgerechnet$/);
  });
  test("als Ersatz verrechnete Zusatzstunde verschwindet nicht", () => {
    const d = groupBalanceDates([r("2026-11-05", 16, { kind: "einzel", status: "bestaetigt", counted: "minus", note: "warplus" })], { minus: 0, plus: 0, nach: 0 });
    assert.match(d.plus[0], /05\.11\..*✓ als Ersatz verrechnet$/);
  });
  test("ohne Zähler: nur die reinen Daten wie bisher", () => {
    const d = groupBalanceDates(paula);
    assert.equal(d.nach.length, 3);
    assert.doesNotMatch(d.nach.join(" "), /offen|nachgeholt/);
  });
});
