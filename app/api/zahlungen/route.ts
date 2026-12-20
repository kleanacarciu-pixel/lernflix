// =============================================================================
// Schuljahresmodell – Zahlungsübersicht, Mahnwesen, Plusstunden (Abschnitt 6)
//
// Admin-Aktionen (Anmeldung als Kleana):
//   uebersicht           – Matrix Schüler × Monate mit Ampelstatus
//   offen / bezahlt      – Rate als fehlend markieren bzw. Markierung entfernen
//   automatik            – Mahn-Automatik je Vertrag aussetzen (mit Notiz)
//   vorlagen             – E-Mail-Vorlagen laden
//   vorlageSpeichern     – Vorlage ändern
//   plusstunden          – offene Zusatzstunden je Schüler
//   plusstundenAbrechnen – Abrechnung anlegen und als PDF verschicken
//
// Schüler-/Elternsicht:
//   meineZahlungen       – eigener Zahlungsstand fürs Portal
//
// Zahlungen laufen per Überweisung; hier wird nichts eingezogen.
// =============================================================================
import { NextResponse } from "next/server";
import { service, userFromToken, getProfile, profilEntfernt, mailZustellenOderMelden, ADMIN_EMAIL } from "@/lib/kalender";
import { laufenderVertrag, type Vertrag } from "@/lib/vertrag";
import { euroZuCent, centFormat } from "@/lib/vertrag-kern";
import { plusstundenPdf, bankverbindung } from "@/lib/vertrag-dokumente";
import {
  ladeZahlungen, markiereOffen, markiereBezahlt, ladeVorlagen, offenePlusstunden, abgerechnetePlusstunden,
  plusstundenAbrechnen, zahlungsSperreFuer, monatName, heuteIso, status,
  vorvertraglicheStunden,
  type Zahlung,
} from "@/lib/zahlung";
import { STATUS_TEXT, termineEntfallenAb } from "@/lib/zahlung-kern";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function bad(msg: string, code = 400) { return NextResponse.json({ ok: false, error: msg }, { status: code }); }
function ok(data: Record<string, unknown> = {}) { return NextResponse.json({ ok: true, ...data }); }

const text = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);

export async function POST(req: Request): Promise<Response> {
  let body: Record<string, unknown> = {};
  try { const r = await req.json(); if (r && typeof r === "object") body = r as Record<string, unknown>; } catch { /* {} */ }
  const action = text(body.action, 40);
  const sb = service();

  const token = text(body.token, 4000);
  if (!token) return bad("Bitte einloggen.", 401);
  const user = await userFromToken(token);
  if (!user) return bad("Bitte einloggen.", 401);
  const prof = await getProfile(user.id);
  if (!prof || profilEntfernt(prof)) return bad("Kein Zugang.", 403);

  // ------------------------------------------------ eigene Sicht (Portal)
  if (action === "meineZahlungen") {
    const eigener = await laufenderVertrag(user.id);
    if (!eigener) return ok({ zahlungen: [], sperre: null });
    const zahlungen = await ladeZahlungen(eigener.id);
    const sperre = await zahlungsSperreFuer(user.id);
    const heute = heuteIso();
    return ok({
      zahlungen: zahlungen.map((z) => ({
        monat: z.monat, monatName: monatName(z.monat),
        betragCent: euroZuCent(Number(z.soll_betrag)),
        status: status(z, heute),
      })),
      sperre: sperre.gesperrt
        ? {
            grund: sperre.grund,
            regelterminAusgesetzt: sperre.regelterminAusgesetzt,
            termineEntfallenAb: sperre.pausiertAm ? termineEntfallenAb(sperre.pausiertAm) : null,
          }
        : null,
      bank: bankverbindung(),
    });
  }

  // ------------------------------------------------------------------ Admin
  if (prof.role !== "admin") return bad("Nur Kleana darf das.", 403);
  const heute = heuteIso();

  switch (action) {
    // Matrix: alle laufenden Verträge mit ihren Monatsraten
    case "uebersicht": {
      const vRes = await sb.from("vertraege").select("*").in("status", ["angeboten", "aktiv"]);
      const vertraege = (vRes.data || []) as Vertrag[];
      if (!vertraege.length) return ok({ monate: [], zeilen: [] });

      const [zRes, pRes] = await Promise.all([
        sb.from("zahlungen").select("*").in("vertrag_id", vertraege.map((v) => v.id)).order("monat"),
        sb.from("profiles").select("user_id,name,email").in("user_id", vertraege.map((v) => v.schueler_id)),
      ]);
      const zahlungen = (zRes.data || []) as Zahlung[];
      const profile = (pRes.data || []) as { user_id: string; name: string; email: string | null }[];

      const monate = [...new Set(zahlungen.map((z) => z.monat))].sort();
      const zeilen = vertraege.map((v) => {
        const p = profile.find((x) => x.user_id === v.schueler_id);
        const eigene = zahlungen.filter((z) => z.vertrag_id === v.id);
        return {
          vertragId: v.id,
          schuelerId: v.schueler_id,
          name: p?.name || "Schüler/in",
          email: p?.email ?? null,
          zahlweise: v.zahlweise,
          automatikPausiert: v.mahn_automatik_pausiert === true,
          notiz: v.mahn_notiz ?? "",
          zellen: eigene.map((z) => ({
            id: z.id, monat: z.monat,
            betragCent: euroZuCent(Number(z.soll_betrag)),
            status: status(z, heute),
            statusText: STATUS_TEXT[status(z, heute)],
            erinnerungAm: z.erinnerung_am, pausiertAm: z.pausiert_am,
          })),
        };
      }).sort((a, b) => a.name.localeCompare(b.name, "de"));

      return ok({ monate, monatNamen: monate.map(monatName), zeilen });
    }

    case "offen": {
      const id = text(body.zahlung_id, 40);
      if (!id) return bad("Keine Rate gewählt.");
      const r = await markiereOffen(id, heute);
      return r.ok ? ok({ erinnerung: r.erinnerung }) : bad("Das ließ sich nicht speichern.", 500);
    }

    case "bezahlt": {
      const id = text(body.zahlung_id, 40);
      if (!id) return bad("Keine Rate gewählt.");
      const r = await markiereBezahlt(id, heute);
      return r.ok ? ok() : bad("Das ließ sich nicht speichern.", 500);
    }

    // Mahn-Automatik für einen Vertrag aussetzen bzw. wieder einschalten
    case "automatik": {
      const id = text(body.vertrag_id, 40);
      if (!id) return bad("Kein Vertrag gewählt.");
      const r = await sb.from("vertraege").update({
        mahn_automatik_pausiert: body.pausiert === true,
        mahn_notiz: text(body.notiz, 500) || null,
      }).eq("id", id);
      return r.error ? bad(r.error.message, 500) : ok();
    }

    case "vorlagen":
      return ok({ vorlagen: await ladeVorlagen() });

    case "vorlageSpeichern": {
      const schluessel = text(body.schluessel, 40);
      const betreff = text(body.betreff, 200);
      const inhalt = String(body.text ?? "").slice(0, 5000);
      if (!schluessel || !betreff || !inhalt) return bad("Betreff und Text dürfen nicht leer sein.");
      // Ohne {link} wäre die Einladung nutzlos: Die Eltern bekämen eine
      // freundliche Nachricht, aber keinen Weg zum Unterschreiben – und es
      // würde niemandem auffallen. Deshalb hier abfangen.
      if (["vertragEinladung", "vertragErinnerung"].includes(schluessel) && !inhalt.includes("{link}")) {
        return bad("In diesem Text muss {link} vorkommen – sonst kommen die Eltern nicht zum Vertrag.");
      }
      // Anlegen statt nur ändern: Steht der Text bisher nur im Programm
      // (Standardvorlage), gäbe es sonst nichts zu ändern und das Speichern
      // liefe ins Leere.
      const r = await sb.from("mahn_vorlagen").upsert(
        { schluessel, betreff, text: inhalt, geaendert_am: new Date().toISOString() },
        { onConflict: "schluessel" },
      );
      return r.error ? bad(r.error.message, 500) : ok();
    }

    case "plusstunden": {
      // Beide Listen hängen nicht voneinander ab – parallel laden.
      const [schueler, vorvertrag, abgerechnet] = await Promise.all([
        offenePlusstunden(),
        // Gehaltene feste Termine vor dem ersten Vertragstermin – Kleana
        // übernimmt sie per Klick als Plusstunde (siehe lib/zahlung.ts).
        vorvertraglicheStunden(),
        // Verlauf: bereits abgerechnete Stunden bleiben mit Datum sichtbar.
        // Ein Ladefehler hier darf die offenen Stunden nicht verdecken.
        abgerechnetePlusstunden().catch(() => []),
      ]);
      return ok({ schueler, vorvertrag, abgerechnet });
    }

    case "vorvertragAlsPlus": {
      const sid = text(body.schueler_id, 40);
      const datum = text(body.datum, 10);
      const minuten = Number(body.minuten);
      if (!sid || !/^\d{4}-\d{2}-\d{2}$/.test(datum) || !Number.isInteger(minuten)) return bad("Ungültige Stunde.");
      // Nur übernehmen, was der Sammler wirklich als offen kennt – so lässt
      // sich hier nichts Beliebiges als Plusstunde eintragen.
      const offene = await vorvertraglicheStunden();
      const t = offene.find((x) => x.schuelerId === sid && x.datum === datum && x.minuten === minuten);
      if (!t) return bad("Diese Stunde ist nicht (mehr) offen.");
      const ins = await sb.from("appointments").insert({
        student_id: sid, slot_date: datum, hour: minuten / 60, kind: "einzel",
        // Die Dauer stammt aus dem Klassenzimmer (Ende minus Anfang) – blieb
        // eine Stunde dort versehentlich offen, stünden hier viele Stunden.
        // Mehr als 5 Zeitstunden hält niemand am Stück: darüber kappen.
        status: "bestaetigt", mode: t.mode || "online", dauer_min: Math.min(t.dauerMin, 300), counted: "plus",
      });
      if (ins.error) {
        // Häufigster Fall: An genau diesem Datum+Uhrzeit steht im Kalender
        // schon etwas anderes (meist ein blockierter Termin oder die Stunde
        // eines ANDEREN Schülers – pro Zeitfenster ist nur eine aktive
        // Buchung erlaubt). Statt des kryptischen Datenbank-Textes nachsehen,
        // WAS dort liegt, und es Kleana in Klartext sagen.
        const kollision = ins.error.code === "23505"
          || /appointments_unique_active|duplicate key/i.test(ins.error.message);
        if (kollision) {
          const { data: belegt } = await sb.from("appointments")
            .select("kind,note,student_id")
            .eq("slot_date", datum).eq("hour", minuten / 60)
            .neq("status", "abgesagt").neq("kind", "absage").limit(1);
          const b = (belegt || [])[0] as { kind: string; note: string | null; student_id: string | null } | undefined;
          let was = "schon ein anderer Termin";
          if (b) {
            if (b.kind === "block") {
              const titel = (b.note || "").split("|")[0].trim();
              was = titel ? `ein blockierter Termin („${titel}“)` : "ein blockierter Termin";
            } else if (b.student_id) {
              const n = await sb.from("profiles").select("name").eq("user_id", b.student_id).single();
              const nm = (n.data as { name: string } | null)?.name;
              was = nm ? `eine Stunde von ${nm}` : "die Stunde eines anderen Schülers";
            }
          }
          const dDe = `${datum.slice(8, 10)}.${datum.slice(5, 7)}.${datum.slice(0, 4)}`;
          const uhr = `${String(Math.floor(minuten / 60)).padStart(2, "0")}:${String(minuten % 60).padStart(2, "0")}`;
          return bad(`Geht nicht: Am ${dDe} um ${uhr} Uhr steht im Kalender ${was}. Pro Zeitfenster ist nur ein Termin möglich. Prüfe diesen Termin im Kalender – gehört die Stunde wirklich dahin, verschieb oder lösch ihn dort zuerst, dann klappt das Übernehmen.`, 409);
        }
        return bad("Übernehmen fehlgeschlagen: " + ins.error.message, 500);
      }
      // Plus-Zähler im Kalender nachziehen, damit Anzeige und Abrechnung
      // dasselbe sagen. Klappt DAS nicht, muss Kleana es erfahren – die
      // Stunde steht dann zwar in der Abrechnung, aber der Zähler im
      // Kalender hinkt hinterher.
      const pRes2 = await sb.from("profiles").select("plus_hours").eq("user_id", sid).single();
      let zaehlerOk = false;
      if (!pRes2.error && pRes2.data) {
        const up = await sb.from("profiles")
          .update({ plus_hours: Number((pRes2.data as { plus_hours: number }).plus_hours) + 1 })
          .eq("user_id", sid);
        zaehlerOk = !up.error;
      }
      return ok({ message: zaehlerOk
        ? "Als Plusstunde übernommen."
        : "Als Plusstunde übernommen – aber der Plus-Zähler im Kalender ließ sich nicht erhöhen. Bitte dort einmal mit „+“ nachziehen." });
    }

    case "plusstundenAbrechnen": {
      const schuelerId = text(body.schueler_id, 40);
      if (!schuelerId) return bad("Kein Schüler gewählt.");
      const r = await plusstundenAbrechnen(schuelerId, heute);
      if (!r.ok) return bad(r.error || "Die Abrechnung ließ sich nicht anlegen.", 400);

      // Abrechnung als PDF verschicken
      const pRes = await sb.from("profiles").select("name,email").eq("user_id", schuelerId).single();
      const p = pRes.data as { name: string; email: string | null } | null;
      const faellig = new Date(Date.UTC(
        Number(heute.slice(0, 4)), Number(heute.slice(5, 7)) - 1, Number(heute.slice(8, 10)) + 14,
      )).toISOString().slice(0, 10);

      let verschickt = false;
      if (p?.email) {
        const pdf = await plusstundenPdf({
          schuelerName: p.name,
          termine: r.termine || [],
          // Minutengenaue Posten: die PDF zeigt je Termin Dauer und Betrag,
          // und der Stundensatz ist der ECHTE aus dem Vertrag (vorher stand
          // hier ein Durchschnitt, der bei 90-Minuten-Stunden krumm würde).
          posten: r.posten,
          stundensatzCent: r.stundensatzCent || 0,
          summeCent: r.summeCent || 0,
          faelligAm: faellig,
          erstelltAm: heute,
        });
        const res = await mailZustellenOderMelden(
          "Abrechnung der Zusatzstunden",
          p.email,
          "Abrechnung der Zusatzstunden",
          `<p>Hallo,</p>
           <p>hier ist die Abrechnung für <b>${r.anzahl}</b> Zusatzstunden von <b>${p.name}</b>.
              Das sind Stunden über dem festen Wochentermin – Nachhol- und Minusstunden sind
              bereits verrechnet.</p>
           <p><b>Summe:</b> ${centFormat(r.summeCent || 0)}<br>
              <b>Fällig bis:</b> ${faellig.slice(8, 10)}.${faellig.slice(5, 7)}.${faellig.slice(0, 4)}</p>
           <p>Die Aufstellung mit allen Terminen und den Überweisungsdaten findest du im Anhang.</p>
           <p>Liebe Grüße<br>Anna</p>`,
          { anhaenge: [{ filename: "Zusatzstunden.pdf", content: pdf }], kopieAn: ADMIN_EMAIL },
        );
        verschickt = res.ok;
      }
      // Ehrliche Rückmeldung statt pauschalem Erfolgstext: ohne E-Mail (oder
      // bei Versandfehler) muss Kleana wissen, dass sie selbst schicken muss –
      // und ein hängen gebliebener Plus-Zähler soll nicht still bleiben.
      return ok({
        anzahl: r.anzahl, summeCent: r.summeCent, verschickt,
        message: `Abrechnung über ${centFormat(r.summeCent || 0)} angelegt`
          + (verschickt ? " und per Mail verschickt." : " – ABER die Mail ging nicht raus"
            + (p?.email ? " (Versandfehler)" : " (keine E-Mail hinterlegt)") + ". Bitte selbst schicken.")
          + (r.zaehlerOk ? "" : " ACHTUNG: Der Plus-Zähler im Kalender ließ sich nicht senken – bitte dort mit „−“ nachziehen."),
      });
    }

    // Eigene Sicherheitskopie für Kleana: alle Verträge samt Ratenplan als
    // lesbare JSON-Datei zum Herunterladen und selbst Aufbewahren.
    case "exportAlleDaten": {
      const [vRes, zRes, pAbRes] = await Promise.all([
        sb.from("vertraege").select("*").order("erstellt_am", { ascending: false }),
        sb.from("zahlungen").select("*").order("monat"),
        sb.from("plusstunden_abrechnungen").select("*").order("erstellt_am", { ascending: false }),
      ]);
      const vertraege = (vRes.data || []) as Vertrag[];
      const zahlungen = (zRes.data || []) as Zahlung[];
      const pRes = await sb.from("profiles").select("user_id,name,email")
        .in("user_id", vertraege.map((v) => v.schueler_id).concat(
          ((pAbRes.data || []) as { schueler_id: string }[]).map((a) => a.schueler_id),
        ));
      const profile = (pRes.data || []) as { user_id: string; name: string; email: string | null }[];
      const nameOf = (id: string) => profile.find((p) => p.user_id === id)?.name || "unbekannt";
      const emailOf = (id: string) => profile.find((p) => p.user_id === id)?.email || null;

      const vertraegeExport = vertraege.map((v) => ({
        ...v,
        schuelerName: nameOf(v.schueler_id),
        schuelerEmail: emailOf(v.schueler_id),
        zahlungen: zahlungen.filter((z) => z.vertrag_id === v.id).map((z) => ({
          monat: z.monat, sollBetrag: z.soll_betrag, bezahltAm: z.bezahlt_am,
          offenSeit: z.offen_seit, offenBis: z.offen_bis, erinnerungAm: z.erinnerung_am,
          pausiertAm: z.pausiert_am, status: status(z, heute),
        })),
      }));
      const abrechnungenExport = ((pAbRes.data || []) as { schueler_id: string; anzahl: number; summe: number; faellig_am: string; bezahlt_am: string | null; erstellt_am: string }[])
        .map((a) => ({ ...a, schuelerName: nameOf(a.schueler_id) }));

      return ok({
        erstellt_am: new Date().toISOString(),
        dateiname: `vertraege-zahlungen-${heute}.json`,
        verträge: vertraegeExport,
        plusstunden_abrechnungen: abrechnungenExport,
      });
    }

    default:
      return bad("Unbekannte Aktion.");
  }
}
