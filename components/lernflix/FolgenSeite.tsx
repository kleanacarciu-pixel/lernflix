'use client';
// =============================================================================
// Eine Folge: Videoplatz, Idee, Regel, Weg, Beispiele, „Jetzt du", Videoskript.
// Die nächste Folge öffnet sich erst, wenn alle Aufgaben richtig gelöst sind.
// =============================================================================
import Link from "next/link";
import { BRUECHE, note, punkteGesamt } from "@/lib/lernflix/katalog";
import { aufgabeOffen, folgeGeschafft, folgeOffen, punkte, sichtbar } from "@/lib/lernflix/fortschritt";
import AufgabenKarte from "./AufgabenKarte";
import { Bilder, Dreieck, Formel, Tex, Txt } from "./Bausteine";
import { useLernflix } from "./Speicher";

export default function FolgenSeite({ n }: { n: number }) {
  const { stand, versteckt, bereit } = useLernflix();
  const st = BRUECHE, f = st.folgen[n - 1], zurueck = `/staffel/${st.slug}`;
  const kopf = (
    <>
      <Link className="back" href={zurueck}>← Zur Staffel</Link>
      <div className="vid"><i><Dreieck g={30} /></i><span>Video folgt</span></div>
      <div className="kick2">{st.titel} · Folge {f.n} von {st.folgen.length}</div>
      <h1 className="pf">{f.t}</h1>
      <div className="ki">Mit KI erstellt · automatisch geprüft</div>
    </>
  );

  if (bereit && !folgeOffen(st, n, stand, versteckt)) {
    return (
      <article className="ep">
        {kopf}
        <h2 className="pf">Noch gesperrt</h2>
        <p>Diese Folge öffnet sich, wenn du in Folge {n - 1} alle Aufgaben richtig gelöst hast.</p>
        <Link className="next" href={`${zurueck}/${n - 1}`}>Zu Folge {n - 1} →</Link>
      </article>
    );
  }

  const aufgaben = sichtbar(f, versteckt);
  const liste = aufgaben.map((a, i) => (
    <AufgabenKarte key={a.id} a={a} index={i} offen={aufgabeOffen(f, f.tasks.indexOf(a), stand, versteckt)} staffel={st.slug} folge={f.n} />
  ));
  const fertig = folgeGeschafft(f, stand, versteckt);
  const gesamt = punkteGesamt(f), meine = punkte(f, stand);

  return (
    <article className="ep">
      {kopf}
      {f.test ? (
        <>
          <p style={{ marginTop: 26 }}>{f.intro}</p>
          <h2 className="pf">Probeschulaufgabe · {gesamt} Punkte</h2>
          {liste}
          {fertig ? (
            <div className="erg">
              <div><div className="z pf">{meine} / {gesamt}</div><div className="kick" style={{ marginTop: 8 }}>ungefähr Note {note(f, meine)}</div></div>
              <p>Punkte gibt es für jede Aufgabe, die beim ersten Versuch richtig war. Schau dir bei den anderen den Lösungsweg noch einmal an.</p>
            </div>
          ) : null}
          <h2 className="pf">Ungefährer Notenschlüssel</h2>
          <p>An jeder Schule ist er etwas anders.</p>
          <div className="keywrap">
            <table className="key">
              <tbody>
                <tr><th>Punkte</th>{f.key!.map((k) => <td key={k[1]}>{k[0]}</td>)}</tr>
                <tr><th>Note</th>{f.key!.map((k) => <td key={k[1]}>{k[1]}</td>)}</tr>
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <>
          <h2 className="pf">Die Idee</h2>
          <p><Txt>{f.idea!}</Txt></p>
          {(f.pic || []).map((b, i) => (b.k === "bilder" ? <Bilder key={i} b={b.b} /> : <Formel key={i} t={b.t} />))}
          {f.cap ? <p className="cap">{f.cap}</p> : null}

          <h2 className="pf">Die Regel</h2>
          <div className="rule">
            <Txt>{f.rule!.a}</Txt>
            {f.rule!.tex ? <Formel t={f.rule!.tex} /> : <><br /><br /></>}
            <Txt>{f.rule!.b}</Txt>
          </div>

          <h2 className="pf">Der Weg, Schritt für Schritt</h2>
          <ol>{f.steps!.map((s, i) => <li key={i}><span><Txt>{s[0]}</Txt></span>{s[1] ? <Tex className="m" t={s[1]} /> : null}</li>)}</ol>

          {(f.ex || []).map((x) => (
            <div key={x.h}>
              <h2 className="pf">{x.h}</h2>
              <p><Txt>{x.p}</Txt></p>
              {x.tex.map((t) => <Formel key={t} t={t} />)}
              {x.after ? <p><Txt>{x.after}</Txt></p> : null}
            </div>
          ))}

          <h2 className="pf">Jetzt du</h2>
          {liste}
        </>
      )}

      <details className="script">
        <summary>Videoskript für die Produktion</summary>
        {f.script.map((s) => <p key={s}>{s}</p>)}
      </details>

      {fertig
        ? n < st.folgen.length
          ? <Link className="next" href={`${zurueck}/${n + 1}`}>Weiter zu Folge {n + 1} →</Link>
          : <Link className="next" href={zurueck}>Staffel geschafft. Zurück zur Übersicht →</Link>
        : <p className="locked nxl">{n < st.folgen.length ? "Die nächste Folge öffnet sich, wenn du alle Aufgaben richtig gelöst hast." : "Die Staffel ist geschafft, wenn du alle Aufgaben richtig gelöst hast."}</p>}
    </article>
  );
}
