// =============================================================================
// Info-Abende: Formular, WhatsApp-Link, Auswertung, Warteliste, CSV, SQL-Schutz
// =============================================================================
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  pruefeAnmeldung, pruefeVeranstaltung, handyInternational, whatsappLink, handyOk,
  auswerten, warteliste, csvExport, datumLang, uhrzeitText, freiText, slugAus, istVorbei,
  type Anmeldung,
} from "../lib/veranstaltung-kern.ts";

const gut = {
  name: "Maria Muster", klasse: 4, schule: "GS am Ring", handy: "0176 1234567",
  email: "", quelle: "WhatsApp", einwilligung: true,
};

describe("Formular der Eltern", () => {
  test("vollständige Anmeldung ist gültig", () => {
    const r = pruefeAnmeldung(gut);
    assert.ok(r.ok);
  });
  test("„Woher erfahren?“ und E-Mail sind freiwillig", () => {
    const r = pruefeAnmeldung({ ...gut, quelle: "", email: "" });
    assert.ok(r.ok);
  });
  for (const [feld, wert] of [["name", ""], ["schule", ""], ["handy", "abc"], ["klasse", 0], ["klasse", 14], ["klasse", ""]] as const) {
    test(`Pflichtfeld ${feld}=${JSON.stringify(wert)} wird abgelehnt`, () => {
      assert.equal(pruefeAnmeldung({ ...gut, [feld]: wert }).ok, false);
    });
  }
  test("ohne Datenschutz-Häkchen keine Anmeldung", () => {
    assert.equal(pruefeAnmeldung({ ...gut, einwilligung: false }).ok, false);
    // Nur echtes true zählt, kein "true"-Text
    assert.equal(pruefeAnmeldung({ ...gut, einwilligung: "true" }).ok, false);
  });
  test("falsche E-Mail wird abgelehnt, unbekannte Quelle ignoriert", () => {
    assert.equal(pruefeAnmeldung({ ...gut, email: "kein-at" }).ok, false);
    const r = pruefeAnmeldung({ ...gut, quelle: "Fernsehen" });
    assert.ok(r.ok && r.daten.quelle === "");
  });
  test("HTML im Namen wird entschärft", () => {
    const r = pruefeAnmeldung({ ...gut, name: "<b>Eva</b>" });
    assert.ok(r.ok && !r.daten.name.includes("<"));
  });
  test("Eintrag von Hand braucht nur Name und Handy", () => {
    const r = pruefeAnmeldung({ name: "Tom", handy: "0151 222333" }, false);
    assert.ok(r.ok && r.daten.klasse === 0);
  });
});

describe("WhatsApp-Link", () => {
  test("deutsche Handynummer", () => {
    assert.equal(handyInternational("0176 24700519"), "4917624700519");
    assert.equal(whatsappLink("0176/247 005-19"), "https://wa.me/4917624700519");
  });
  test("mit Ländervorwahl", () => {
    assert.equal(handyInternational("+49 176 24700519"), "4917624700519");
    assert.equal(handyInternational("0049 176 24700519"), "4917624700519");
    assert.equal(handyInternational("+43 660 1234567"), "436601234567");
  });
  test("Plausibilität", () => {
    assert.ok(handyOk("0176 24700519"));
    assert.ok(!handyOk("12"));
    assert.ok(!handyOk("0176 abc"));
  });
});

function a(teil: Partial<Anmeldung>): Anmeldung {
  return {
    id: Math.random().toString(36), veranstaltung_id: "v", name: "X", klasse: 4, schule: null,
    handy: "0176 1", email: null, quelle: null, einwilligung_am: null, status: "angemeldet",
    war_da: false, probestunde: false, notiz: null, herkunft: "online", created_at: "2027-01-01T10:00:00Z",
    ...teil,
  };
}

describe("Auswertung und Warteliste", () => {
  const liste = [
    a({ quelle: "WhatsApp", war_da: true, probestunde: true }),
    a({ quelle: "WhatsApp", war_da: true }),
    a({ quelle: "Flyer" }),
    a({ status: "abgesagt", quelle: "Google" }),
    a({ status: "warteliste", name: "Zweite", created_at: "2027-01-02T10:00:00Z" }),
    a({ status: "warteliste", name: "Erste", created_at: "2027-01-01T12:00:00Z" }),
  ];
  test("Zahlen stimmen", () => {
    const aw = auswerten(liste, 12);
    assert.equal(aw.angemeldet, 3);
    assert.equal(aw.warteliste, 2);
    assert.equal(aw.abgesagt, 1);
    assert.equal(aw.erschienen, 2);
    assert.equal(aw.probestunden, 1);
    assert.equal(aw.frei, 9);
    assert.deepEqual(aw.quellen[0], { quelle: "WhatsApp", anzahl: 2 });
    assert.ok(!aw.quellen.some((q) => q.quelle === "Google"), "Absagen zählen nicht in „Woher“");
  });
  test("wer sich zuerst angemeldet hat, rückt zuerst nach", () => {
    assert.deepEqual(warteliste(liste).map((x) => x.name), ["Erste", "Zweite"]);
  });
});

describe("CSV", () => {
  test("Excel-tauglich mit Semikolon, BOM und ohne Formel-Einschleusung", () => {
    const csv = csvExport([a({ name: "=HYPERLINK(1)", notiz: 'sagt "ja"; kommt' })]);
    assert.ok(csv.startsWith("﻿Nr.;Name;Klasse"));
    assert.ok(csv.includes("'=HYPERLINK(1)"));
    assert.ok(csv.includes('"sagt ""ja""; kommt"'));
  });
});

describe("Veranstaltung", () => {
  const roh = {
    titel: "Übertritt 4. Klasse: Was zählt wirklich im Mathe-Teil?", untertitel: "Eltern 3./4. Klasse",
    datum: "2027-01-21", beginn: "19:00", ende: "20:15", einlass: "18:45",
    ort: "Stefan-George-Ring 24, 81929 München, Konferenzraum", max_plaetze: 12, status: "entwurf",
  };
  test("gültige Veranstaltung, Link-Name automatisch", () => {
    const r = pruefeVeranstaltung(roh);
    assert.ok(r.ok);
    assert.match(r.daten.slug, /^uebertritt-4-klasse/);
  });
  test("Ende vor Beginn / Einlass nach Beginn wird abgelehnt", () => {
    assert.equal(pruefeVeranstaltung({ ...roh, ende: "18:00" }).ok, false);
    assert.equal(pruefeVeranstaltung({ ...roh, einlass: "19:30" }).ok, false);
    assert.equal(pruefeVeranstaltung({ ...roh, max_plaetze: -1 }).ok, false);
    assert.equal(pruefeVeranstaltung({ ...roh, status: "geheim" }).ok, false);
  });
  test("Anzeige-Texte", () => {
    assert.equal(datumLang("2027-01-21"), "Donnerstag, 21.01.2027");
    assert.equal(uhrzeitText({ beginn: "19:00:00", ende: "20:15:00" }), "19:00 bis 20:15 Uhr");
    assert.equal(freiText(5), "noch 5 Plätze frei");
    assert.equal(freiText(1), "noch 1 Platz frei");
    assert.match(freiText(0), /Warteliste/);
    assert.doesNotMatch(freiText(0), /–/);
    assert.equal(slugAus("Größe & Maß"), "groesse-mass");
    assert.ok(istVorbei({ datum: "2027-01-21" }, "2027-01-22"));
    assert.ok(!istVorbei({ datum: "2027-01-21" }, "2027-01-21"));
  });
});

describe("Datenbank-Datei infoabende_v1.sql", () => {
  const sql = readFileSync("supabase/infoabende_v1.sql", "utf8");
  for (const t of ["veranstaltungen", "veranstaltung_anmeldungen"]) {
    test(`${t}: Zugriffsschutz an und Richtlinie vorhanden`, () => {
      assert.match(sql, new RegExp(`alter table public\\.${t}\\s+enable row level security`));
      assert.match(sql, new RegExp(`create policy \\w+ on public\\.${t}`));
    });
  }
  test("Platzvergabe sperrt die Veranstaltung (kein doppelter letzter Platz)", () => {
    assert.match(sql, /where v\.id = p_veranstaltung for update/);
  });
  test("neue Anmeldungen ziehen nicht an der Warteliste vorbei", () => {
    assert.match(sql, /a\.status in \('angemeldet','warteliste'\)/);
  });
  test("Anmelde-Funktion ist nicht direkt aus dem Browser aufrufbar", () => {
    assert.match(sql, /revoke all on function public\.veranstaltung_anmelden[^;]+from anon, authenticated/);
  });
  test("bestehende Tabellen werden nicht verändert", () => {
    assert.doesNotMatch(sql, /alter table public\.(appointments|profiles|fixed_slots|vertraege|zahlungen)/);
    assert.doesNotMatch(sql, /drop table/i);
  });
  test("erster Abend wird als Entwurf angelegt", () => {
    assert.match(sql, /'2027-01-21', '19:00', '20:15', '18:45'/);
    assert.match(sql, /12, 'entwurf'\)\s*on conflict \(slug\) do nothing/);
  });
});

describe("Zugriffsschutz der Schnittstelle /api/veranstaltungen", () => {
  const route = readFileSync("app/api/veranstaltungen/route.ts", "utf8");
  const sperre = route.indexOf('if (!prof || profilEntfernt(prof) || prof.role !== "admin") return bad("Nur Kleana darf das.", 403);');
  const aktionen = [...route.matchAll(/action === "(\w+)"/g)].map((m) => ({ name: m[1], stelle: m.index ?? 0 }));

  test("die Admin-Prüfung ist vorhanden", () => {
    assert.ok(sperre > 0);
    assert.ok(route.indexOf('if (!token) return bad("Bitte einloggen.", 401);') < sperre);
  });
  test("ohne Login gibt es nur „oeffentlich“ und „anmelden“", () => {
    const offen = [...new Set(aktionen.filter((a) => a.stelle < sperre).map((a) => a.name))].sort();
    assert.deepEqual(offen, ["anmelden", "oeffentlich"]);
  });
  test("Entwürfe und beendete Abende sind ohne Login nicht sichtbar", () => {
    assert.match(route, /v\.status === "entwurf" && !admin\)\) return bad\(/);
    assert.match(route, /v\.status === "beendet" && !admin\) return bad\(/);
  });
});

describe("Datenbank-Datei infoabende_v2_sicherheit.sql", () => {
  const sql = readFileSync("supabase/infoabende_v2_sicherheit.sql", "utf8");
  for (const t of ["veranstaltungen", "veranstaltung_anmeldungen"]) {
    test(`${t}: kein Direktzugriff für anon/authenticated`, () => {
      assert.match(sql, new RegExp(`revoke all on table public\\.${t}\\s+from anon, authenticated`));
    });
  }
  test("legt den ersten Abend an, ohne etwas zu überschreiben", () => {
    assert.match(sql, /on conflict \(slug\) do nothing/);
    assert.doesNotMatch(sql, /drop |delete |truncate /i);
  });
});
