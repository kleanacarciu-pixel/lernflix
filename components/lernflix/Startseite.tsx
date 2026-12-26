'use client';
// Startseite: großes Titelbild mit „Weiter ansehen", darunter waagrechte Reihen.
import Link from "next/link";
import { useRef, type ReactNode } from "react";
import { BALD, BRUECHE } from "@/lib/lernflix/katalog";
import { aktuelleFolge, folgeGeschafft, folgeOffen, folgenGeschafft, geloest, sichtbar } from "@/lib/lernflix/fortschritt";
import { BruchKunst, Dreieck, PosterBild, Schloss } from "./Bausteine";
import { useLernflix } from "./Speicher";

const T = "linear-gradient(160deg,#0F7684,#2B5F96)";

export function Reihe({ titel, notiz, children }: { titel: string; notiz?: string; children: ReactNode }) {
  const rail = useRef<HTMLDivElement>(null);
  const roll = (d: number) => {
    const el = rail.current; if (!el) return;
    el.scrollBy({ left: d * el.clientWidth * 0.8, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  return (
    <section className="row">
      <div className="hd">
        <h2 className="pf">{titel}</h2>
        {notiz ? <span className="hand">{notiz}</span> : null}
        <div className="nav"><button aria-label="Zurück" onClick={() => roll(-1)}>‹</button><button aria-label="Weiter" onClick={() => roll(1)}>›</button></div>
      </div>
      <div className="rail" ref={rail} tabIndex={0} onKeyDown={(e) => { if (e.key === "ArrowRight") rail.current?.scrollBy({ left: 260 }); if (e.key === "ArrowLeft") rail.current?.scrollBy({ left: -260 }); }}>
        {children}
      </div>
    </section>
  );
}

/** Poster einer Folge: gesehen, jetzt dran oder noch gesperrt. */
export function FolgenPoster({ n }: { n: number }) {
  const { stand, versteckt } = useLernflix();
  const f = BRUECHE.folgen[n - 1];
  const fertig = folgeGeschafft(f, stand, versteckt), offen = folgeOffen(BRUECHE, n, stand, versteckt), jetzt = offen && !fertig;
  const stil = jetzt ? { background: T, color: "#fff" } : fertig ? { background: "#DDF1F4", color: "#16282B" } : { background: f.test ? "#F6DFA4" : "#fff", color: "#16282B" };
  const innen = (
    <>
      <div className="n pf" aria-hidden="true">{n}</div>
      {jetzt ? <div className="go"><Dreieck /></div> : null}
      {!offen ? <div className="go" style={{ background: "rgba(22,40,43,.08)" }}><Schloss /></div> : null}
      <div className="t kl pf">{f.t}</div>
      <div className="m">Folge {n} · {fertig ? "geschafft" : jetzt ? "jetzt dran" : "gesperrt"}</div>
    </>
  );
  return offen
    ? <Link className="p" href={`/staffel/${BRUECHE.slug}/${n}`} style={stil}>{innen}</Link>
    : <div className="p zu" style={stil} aria-label={`Folge ${n}: ${f.t}, noch gesperrt`}>{innen}</div>;
}

export default function Startseite() {
  const { stand, versteckt, profil, bereit } = useLernflix();
  const jetzt = aktuelleFolge(BRUECHE, stand, versteckt);
  const geschafft = folgenGeschafft(BRUECHE, stand, versteckt), alle = BRUECHE.folgen.length;
  const begonnen = Object.keys(stand).length > 0;
  const fertig = geschafft === alle;
  const anteil = Math.round((geloest(jetzt, stand, versteckt) / Math.max(1, sichtbar(jetzt, versteckt).length)) * 100);
  const ziel = `/staffel/${BRUECHE.slug}/${jetzt.n}`;
  return (
    <>
      <section className="bill" aria-label="Heute dran">
        <BruchKunst />
        <div className="note hand">
          {fertig ? <>Staffel<br />geschafft!</> : begonnen ? <>{geschafft} von {alle}<br />geschafft</> : <>Los<br />geht&apos;s!</>}
          <svg viewBox="0 0 200 120" preserveAspectRatio="none" aria-hidden="true"><path d="M16 60 C 18 14, 170 4, 188 46 C 204 92, 120 116, 60 110 C 14 104, 0 76, 22 44" fill="none" stroke="#F2B544" strokeWidth="3.5" strokeLinecap="round" /></svg>
        </div>
        <div className="txt">
          <div className="kick">Staffel 1 · Folge {jetzt.n} von {alle}</div>
          <h1 className="pf">Brü<em>che</em></h1>
          <div className="sub">{jetzt.test ? "Heute: die Generalprobe. Dreißig Minuten wie in der Schule." : `Heute: ${jetzt.t}${/[?!.]$/.test(jetzt.t) ? "" : "."} Zwölf Minuten bis zum Aha.`}</div>
          <div className="cta">
            <Link className="play" href={ziel}><Dreieck />{begonnen ? "Weiter ansehen" : "Jetzt starten"}</Link>
            <Link className="ghost" href={`/staffel/${BRUECHE.slug}`}>Alle Folgen</Link>
          </div>
        </div>
      </section>

      {bereit && !profil.bundesland ? (
        <div className="wahl"><span><b>Welche Klasse, welches Bundesland?</b> Dann zeigt Lernflix dir genau deine Themen.</span><Link href="/profil">Einmal auswählen</Link></div>
      ) : null}

      <Reihe titel="Deine Staffel: Brüche" notiz={`${geschafft} von ${alle} geschafft`}>
        {BRUECHE.folgen.map((f) => <FolgenPoster key={f.n} n={f.n} />)}
      </Reihe>

      <Reihe titel="Weiterlernen">
        <Link className="p w" href={ziel} style={{ background: T, color: "#fff" }}>
          <PosterBild name="bruchBreit" breit />
          <div className="t pf">{jetzt.t}</div>
          <div className="m">Folge {jetzt.n} · {anteil} % geschafft</div>
          <div className="bar2"><i style={{ width: `${anteil}%` }} /></div>
        </Link>
        <Link className="p w" href={`/staffel/${BRUECHE.slug}`} style={{ background: "#EFE7DD", color: "#16282B" }}>
          <PosterBild name="probe" breit />
          <div className="t pf">Bis zur Schulaufgabe</div>
          <div className="m">{alle - geschafft} Folgen bis zur Generalprobe</div>
        </Link>
      </Reihe>

      <Reihe titel="Alle Staffeln">
        <Link className="p" href={`/staffel/${BRUECHE.slug}`} style={{ background: T, color: "#fff" }}>
          <PosterBild name="bruch" /><div className="t pf">Brüche</div><div className="m">Mathe · 6 Folgen</div>
        </Link>
        {BALD.map((s) => (
          <div key={s.titel} className="p bald" style={{ background: s.bg, color: s.fg || "#fff" }}>
            <PosterBild name={s.bild} /><div className="eck">Bald</div><div className="t pf">{s.titel}</div><div className="m">{s.fach}</div>
          </div>
        ))}
      </Reihe>

      <Reihe titel="Neu">
        <Link className="p w" href={`/staffel/${BRUECHE.slug}`} style={{ background: "#2B5F96", color: "#fff" }}>
          <PosterBild name="bruchBreit" breit /><div className="eck">Neu</div><div className="t pf">Brüche</div><div className="m">Staffel 1 · 66 Aufgaben</div>
        </Link>
        <div className="p w bald" style={{ background: "#F6DFA4", color: "#16282B" }}>
          <PosterBild name="probe" breit /><div className="eck">Folge 6</div><div className="t pf">Generalprobe</div><div className="m">Probeschulaufgabe mit Note</div>
        </div>
      </Reihe>
    </>
  );
}
