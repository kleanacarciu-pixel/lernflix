'use client';
// =============================================================================
// Eine Aufgabe mit allen Pflicht-Regeln:
//  - Der Lösungsweg ist gesperrt, bis eine Antwort abgegeben wurde.
//  - Falsch: Der Lösungsweg öffnet sich, die nächste Aufgabe bleibt gesperrt.
//    Danach kommt dieselbe Aufgabe mit neuen Zahlen.
//  - Wertgleich, aber falsche Form: noch einmal eingeben, ohne Lösungsweg.
// =============================================================================
import { useState, type FormEvent } from "react";
import type { Antwort, Aufgabe, LoesungsZeile } from "@/lib/lernflix/typen";
import { STUFEN } from "@/lib/lernflix/typen";
import { fassung, hatVariante } from "@/lib/lernflix/katalog";
import { antworttyp, pruefe, HINWEIS, MELDUNG } from "@/lib/lernflix/pruefen";
import { Bilder, Formel, Tex, Txt } from "./Bausteine";
import { useLernflix } from "./Speicher";

function Bruchfeld({ p, label }: { p: string; label?: string }) {
  return (
    <span className="fin">
      {label ? <small>{label}</small> : null}
      <span>
        <input inputMode="numeric" name={`${p}n`} aria-label={`${label ? label + " " : ""}Zähler`} autoComplete="off" />
        <i />
        <input inputMode="numeric" name={`${p}d`} aria-label={`${label ? label + " " : ""}Nenner`} autoComplete="off" />
      </span>
    </span>
  );
}
function Felder({ a }: { a: Antwort }) {
  const typ = antworttyp(a);
  if (typ === "bruch") return <Bruchfeld p="a" />;
  if (typ === "mehrteilig") return <>{a.m!.map((x, j) => <Bruchfeld key={j} p={`m${j}`} label={x.l} />)}</>;
  if (typ === "stammbrueche") return (
    <>
      <span className="fin"><span><b>1</b><i /><input inputMode="numeric" name="u0" aria-label="Erster Nenner" autoComplete="off" /></span></span>
      <span className="plus">+</span>
      <span className="fin"><span><b>1</b><i /><input inputMode="numeric" name="u1" aria-label="Zweiter Nenner" autoComplete="off" /></span></span>
    </>
  );
  if (typ === "zahl") return <><input className="num" inputMode="numeric" name="v" aria-label="Deine Antwort" autoComplete="off" /><span className="unit">{a.u || ""}</span></>;
  if (typ === "auswahl") return (
    <>{a.c!.map((o, j) => <label key={j} className="opt"><input type="radio" name="c" value={j} />{a.plain ? <span>{o}</span> : <Tex t={o} />}</label>)}</>
  );
  return <textarea name="t" rows={3} aria-label="Deine Erklärung" placeholder="Schreib deine Erklärung in eigenen Worten." />;
}

export function Loesungsweg({ sol }: { sol: LoesungsZeile[] }) {
  let n = 0;
  return (
    <>
      {sol.map((x, i) =>
        Array.isArray(x) ? <Formel key={i} t={x[0]} />
          : x.startsWith("Antwort:") ? <p key={i} className="ans"><Txt>{x}</Txt></p>
            : <p key={i} className="st"><b>{++n}</b><span><Txt>{x}</Txt></span></p>)}
    </>
  );
}

export default function AufgabenKarte({ a, index, offen, staffel, folge }: { a: Aufgabe; index: number; offen: boolean; staffel: string; folge: number }) {
  const { stand, antworte, nochmal, melde, gemeldet } = useLernflix();
  const [hinweis, setHinweis] = useState("");
  const st = stand[a.id];
  const akt = fassung(a, st?.nr || 0);
  const kopf = a.pts ? `Aufgabe ${index + 1} · ${a.pts} Punkte` : a.lvl;
  const boss = a.lvl === STUFEN.L3 || a.lvl === STUFEN.L5;

  if (!offen) {
    return (
      <div className="task lockd">
        <div className="lvl">{kopf}</div>
        <p className="locked">Gesperrt. Löse zuerst die Aufgabe davor richtig.</p>
      </div>
    );
  }

  const sende = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const fd = new FormData(ev.currentTarget), e: Record<string, string> = {};
    fd.forEach((v, k) => { e[k] = String(v); });
    const b = pruefe(akt.ans, e);
    if (!b) { setHinweis(HINWEIS[antworttyp(akt.ans)]); return; }
    setHinweis("");
    antworte(a.id, b, { staffel, folge });
  };

  const l = st?.letzte;
  const fertig = !!st?.ok;
  return (
    <div className={`task${boss ? " boss" : ""}`}>
      <div className="lvl">{kopf}{st?.nr ? " · neue Zahlen" : ""}</div>
      <p><Txt>{akt.q}</Txt></p>
      {akt.pic ? <Bilder b={akt.pic} /> : null}
      {akt.tex ? <Formel t={akt.tex} /> : null}

      {l ? (
        <>
          <div className={`fb ${l.r}`} role="status">
            <b>{MELDUNG[l.r]}</b>
            {l.show || l.txt ? <span>Deine Antwort: {l.show ? <Tex className="im" t={l.show} /> : l.txt}</span> : null}
          </div>
          {l.r !== "eq" ? (
            <details>
              <summary>Lösungsweg zeigen</summary>
              <Loesungsweg sol={akt.sol} />
            </details>
          ) : null}
          {!fertig && l.r === "eq" ? <button type="button" className="again" onClick={() => nochmal(a.id, false)}>Nochmal eingeben</button> : null}
          {!fertig && l.r === "no" ? (
            <button type="button" className="again" onClick={() => nochmal(a.id, true)}>
              {hatVariante(a) ? "Dieselbe Aufgabe mit neuen Zahlen" : "Nochmal versuchen"}
            </button>
          ) : null}
        </>
      ) : (
        <>
          <form className="af" key={`${a.id}-${st?.nr || 0}-${st?.versuche || 0}`} onSubmit={sende}>
            <div className="row2"><Felder a={akt.ans} /></div>
            <button className="chk">Antwort prüfen</button>
            <p className="hint" role="status">{hinweis}</p>
          </form>
          <p className="locked">Der Lösungsweg öffnet sich erst, wenn du geantwortet hast.</p>
        </>
      )}

      <button type="button" className="meld" disabled={gemeldet.includes(a.id)} onClick={() => { if (window.confirm("Stimmt an dieser Aufgabe etwas nicht? Dann wird sie zur Prüfung gemeldet.")) melde(a.id); }}>
        {gemeldet.includes(a.id) ? "Danke, gemeldet." : "Fehler melden"}
      </button>
    </div>
  );
}
