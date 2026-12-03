// =============================================================================
// 2Count-Gutscheine: Code, Formular, Plätze, SQL-Schutz, Weiterleitung
//
// Das Verhalten der Datenbank-Funktion (inkl. gleichzeitiger Einlösungen)
// prüft werkzeuge/gutschein-db-test.sh gegen ein echtes Postgres.
// =============================================================================
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  normalisiereCode, codeFormatOk, neuerCode, neueCodes, freiePlaetze, pruefeEinloesung,
  bestaetigungsText, alterPasst, datumLang, CODE_ZEICHEN,
} from "../lib/gutschein-kern.ts";

const GEDRUCKT = [
  "2C-EBFK-JKC", "2C-UME9-CXU", "2C-PQ34-YE4", "2C-PKFU-JUQ", "2C-TEXN-BN6",
  "2C-TQBQ-AVQ", "2C-FKK7-VJJ", "2C-9LJP-CD9", "2C-PFD4-K6C", "2C-WLFK-4K6",
  "2C-WQWB-CV8", "2C-ARPD-CXA", "2C-HVNR-7EH", "2C-PNWW-FR3", "2C-4KTG-CFB",
  "2C-UEFY-L4G", "2C-K83G-G64", "2C-VDFA-VEL", "2C-8GLJ-WU9", "2C-N39T-PRL",
];

describe("Code normalisieren", () => {
  test("Leerzeichen raus, Großbuchstaben", () => {
    assert.equal(normalisiereCode(" 2c-ebfk-jkc "), "2C-EBFK-JKC");
    assert.equal(normalisiereCode("2C - EBFK - JKC"), "2C-EBFK-JKC");
  });
  test("URL-kodiert und mit typografischem Strich", () => {
    assert.equal(normalisiereCode("2C-EBFK%E2%80%93JKC"), "2C-EBFK-JKC");
    assert.equal(normalisiereCode("2C-EBFK%20-JKC"), "2C-EBFK-JKC");
    assert.equal(normalisiereCode("2C–EBFK–JKC"), "2C-EBFK-JKC");
  });
  test("fehlende Bindestriche werden ergänzt", () => {
    assert.equal(normalisiereCode("2cebfkjkc"), "2C-EBFK-JKC");
    assert.equal(normalisiereCode("2c-ebfk jkc"), "2C-EBFK-JKC");
    assert.equal(normalisiereCode("2C--EBFK--JKC"), "2C-EBFK-JKC");
  });
  test("kaputte Kodierung wirft nicht", () => {
    assert.equal(typeof normalisiereCode("%E0%A4%A"), "string");
  });
  test("Unsinn bleibt ungültig", () => {
    for (const x of ["", "abc", "2C-EBFK-JK", "2C-EBFK-JKCX", "2C-EBF0-JKC", "2C-EBFK-JK1", "1C-EBFK-JKC", "<script>"]) {
      assert.equal(codeFormatOk(normalisiereCode(x)), false, x);
    }
  });
});

describe("Gedruckte Codes", () => {
  test("alle 20 haben das richtige Format und sind verschieden", () => {
    assert.equal(new Set(GEDRUCKT).size, 20);
    for (const c of GEDRUCKT) assert.ok(codeFormatOk(c), c);
  });
  test("alle 20 stehen unverändert in der SQL-Datei, mit Status frei", () => {
    const sql = readFileSync("supabase/gutscheine_v1.sql", "utf8");
    for (const c of GEDRUCKT) assert.match(sql, new RegExp(`\\('${c}', 'frei'\\)`), c);
  });
});

describe("Neue Codes", () => {
  test("Format 2C-XXXX-XXX, nur erlaubte Zeichen", () => {
    for (let i = 0; i < 500; i++) assert.ok(codeFormatOk(neuerCode()));
  });
  test("keine verwechselbaren Zeichen im Alphabet", () => {
    for (const z of "015OIZS2") assert.equal(CODE_ZEICHEN.includes(z), false, z);
  });
  test("keine Dubletten und keine Kollision mit vorhandenen Codes", () => {
    // Zufall, der sich ständig wiederholt: erzwingt Kollisionen
    let i = 0;
    const folge = [0, 0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    const zufall = () => folge[i++ % folge.length];
    const vorhanden = ["2C-AAAA-AAA"];
    const neu = neueCodes(1, vorhanden, zufall);
    assert.equal(neu.length, 1);
    assert.notEqual(neu[0], "2C-AAAA-AAA");
  });
  test("100 Codes auf einmal, alle verschieden", () => {
    const neu = neueCodes(100, GEDRUCKT);
    assert.equal(new Set(neu).size, 100);
    for (const c of neu) assert.ok(!GEDRUCKT.includes(c));
  });
});

describe("Freie Plätze", () => {
  test("max − manuell − eingelöst", () => {
    assert.equal(freiePlaetze({ max_plaetze: 6, belegt_manuell: 0 }, 0), 6);
    assert.equal(freiePlaetze({ max_plaetze: 6, belegt_manuell: 2 }, 3), 1);
    assert.equal(freiePlaetze({ max_plaetze: 6, belegt_manuell: 2 }, 4), 0);
  });
  test("nie negativ", () => {
    assert.equal(freiePlaetze({ max_plaetze: 6, belegt_manuell: 5 }, 3), 0);
  });
});

const gut = {
  terminId: "3fd45cf5-e490-4d73-83c0-029e993949a0",
  kindVorname: "Mia", kindNachname: "Muster", kindAlter: 9,
  elternName: "Eva Muster", elternEmail: "eva@example.org", elternTelefon: "0176 1234567",
  einwilligung: true,
};

describe("Anmeldeformular", () => {
  test("vollständig ist gültig", () => {
    const r = pruefeEinloesung(gut);
    assert.ok(r.ok);
    if (r.ok) assert.equal(r.daten.kindAlter, 9);
  });
  for (const [feld, wert] of [
    ["terminId", ""], ["terminId", "x"], ["kindVorname", ""], ["kindNachname", " "], ["kindAlter", ""],
    ["kindAlter", 3], ["kindAlter", 30], ["kindAlter", 9.5], ["elternName", ""], ["elternEmail", "keine-mail"],
    ["elternTelefon", "abc"], ["elternTelefon", "123"], ["einwilligung", false], ["einwilligung", "true"],
  ] as const) {
    test(`${feld}=${JSON.stringify(wert)} wird abgelehnt`, () => {
      assert.equal(pruefeEinloesung({ ...gut, [feld]: wert }).ok, false);
    });
  }
  test("spitze Klammern und Steuerzeichen werden entfernt", () => {
    const r = pruefeEinloesung({ ...gut, kindVorname: "<b>Mia</b>\n" });
    assert.ok(r.ok);
    if (r.ok) assert.equal(/[<>\n]/.test(r.daten.kindVorname), false);
  });
  test("Fehlermeldungen in Du-Form", () => {
    const r = pruefeEinloesung({ ...gut, kindVorname: "" });
    assert.ok(!r.ok && /deines Kindes/.test(r.fehler));
  });
});

describe("Anzeige", () => {
  test("Startdaten sind Samstage", () => {
    for (const d of ["2027-01-16", "2027-01-30", "2027-02-27", "2027-01-23", "2027-02-20"]) {
      assert.match(datumLang(d), /^Samstag, /, d);
    }
  });
  test("Bestätigungstext wie im Briefing", () => {
    assert.equal(
      bestaetigungsText("Mia", { datum: "2027-01-16", beginn: "10:00:00", ende: "12:30:00" }),
      "Geschafft. Der Platz für Mia am Samstag, 16.01.2027, 10:00 bis 12:30 Uhr, ist reserviert. "
      + "Stefan-George-Ring 24, 81929 München, Klingel ‚Lerne mit Anna‘. Der Taschenrechner bleibt zu Hause.",
    );
  });
  test("Alter passt zur Gruppe", () => {
    assert.ok(alterPasst("kids", 8) && alterPasst("kids", 11) && !alterPasst("kids", 12));
    assert.ok(alterPasst("teens", 12) && alterPasst("teens", 15) && !alterPasst("teens", 11));
  });
});

describe("SQL: Schutz und atomare Einlösung", () => {
  const sql = readFileSync("supabase/gutscheine_v1.sql", "utf8");
  const tabellen = ["workshop_termine", "gutscheine", "gutschein_versuche"];

  for (const t of tabellen) {
    test(`${t}: RLS an, nur Admin-Richtlinie, anon/authenticated ohne Rechte`, () => {
      assert.match(sql, new RegExp(`alter table public\\.${t}\\s+enable row level security`));
      assert.match(sql, new RegExp(`create policy \\w+ on public\\.${t}\\s+for all using \\(public\\.is_admin\\(\\)\\)`));
      assert.match(sql, new RegExp(`revoke all on table public\\.${t}\\s+from anon, authenticated`));
    });
  }
  test("keine offene Richtlinie", () => {
    assert.equal(/using\s*\(\s*true\s*\)/.test(sql), false);
    assert.equal(/disable row level security/i.test(sql), false);
    assert.equal(/drop table/i.test(sql), false);
  });
  for (const f of ["gutschein_einloesen", "gutschein_versuch_erlaubt"]) {
    test(`${f}: nur für den Server ausführbar, fester search_path`, () => {
      assert.match(sql, new RegExp(`revoke all on function public\\.${f}\\([^)]*\\) from anon, authenticated`));
      assert.match(sql, new RegExp(`grant execute on function public\\.${f}\\([^)]*\\) to service_role`));
      const koerper = sql.split(`create or replace function public.${f}`)[1] ?? "";
      assert.match(koerper.split("$$")[0], /security definer set search_path = public/);
    });
  }
  test("Einlösung: Termin sperren, nur verkaufte Codes, genau eine Zeile", () => {
    const koerper = (sql.split("create or replace function public.gutschein_einloesen")[1] ?? "").split("end $$")[0];
    const sperre = koerper.indexOf("for update");
    const update = koerper.indexOf("update public.gutscheine");
    assert.ok(sperre > 0 && update > sperre, "Der Termin muss VOR dem UPDATE gesperrt werden");
    assert.match(koerper, /where g\.code = p_code and g\.status = 'verkauft'/);
    assert.match(koerper, /get diagnostics v_geaendert = row_count/);
    assert.match(koerper, /if v_geaendert = 1 then return 'ok'/);
    assert.match(koerper, /return 'termin_voll'/);
  });
  test("Startdaten: 5 Termine mit 6 Plätzen", () => {
    const termine = [...sql.matchAll(/\('(kids|teens)',\s+'[^']+',\s+'(\d{4}-\d{2}-\d{2})', '10:00', '12:30', 6\)/g)];
    assert.equal(termine.length, 5);
  });
});

describe("Öffentliche API gibt keine Anmeldedaten heraus", () => {
  const route = readFileSync("app/api/gutschein/route.ts", "utf8");
  const oeffentlich = route.split("// ======================= NUR KLEANA")[0].split("export async function POST")[1] ?? "";
  test("der öffentliche Teil existiert", () => {
    assert.match(oeffentlich, /action === "pruefen"/);
    assert.match(oeffentlich, /action === "einloesen"/);
  });
  test("„pruefen“ liest nur den Status", () => {
    assert.match(oeffentlich, /from\("gutscheine"\)\.select\("status"\)/);
    assert.equal(/SPALTEN_G|select\("\*"\)/.test(oeffentlich), false);
  });
  test("beide öffentlichen Aktionen haben ein Rate-Limit", () => {
    assert.match(oeffentlich, /erlaubt\(req, "pruefen"\)/);
    assert.match(oeffentlich, /erlaubt\(req, "einloesen"\)/);
  });
  test("Kleanas Aktionen brauchen die Admin-Rolle", () => {
    const admin = route.split("// ======================= NUR KLEANA")[1] ?? "";
    const pruefung = admin.indexOf('prof.role !== "admin"');
    const ersteAktion = admin.indexOf('action === "liste"');
    assert.ok(pruefung > 0 && pruefung < ersteAktion);
  });
});

describe("Link auf dem Gutschein", () => {
  test("lernemitanna.de/gutschein/<CODE> leitet zur App weiter", () => {
    const v = JSON.parse(readFileSync("lernemitanna-theme/preview/vercel.json", "utf8"));
    const r = (v.redirects as { source: string; destination: string; permanent?: boolean }[])
      .find((x) => x.source === "/gutschein/:code");
    assert.ok(r, "Weiterleitung fehlt");
    assert.equal(r.destination, "https://lernflix.lernemitanna.de/gutschein/:code");
    assert.equal(r.permanent, false);
  });
});
