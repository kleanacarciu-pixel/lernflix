'use client';
// Übersicht einer Staffel: alle Folgen als Poster.
import Link from "next/link";
import { BRUECHE } from "@/lib/lernflix/katalog";
import { aktuelleFolge, folgenGeschafft } from "@/lib/lernflix/fortschritt";
import { BruchKunst, Dreieck } from "./Bausteine";
import { useLernflix } from "./Speicher";
import { FolgenPoster } from "./Startseite";

export default function StaffelSeite() {
  const { stand, versteckt } = useLernflix();
  const jetzt = aktuelleFolge(BRUECHE, stand, versteckt), geschafft = folgenGeschafft(BRUECHE, stand, versteckt);
  return (
    <>
      <section className="kopf">
        <BruchKunst />
        <div style={{ position: "relative" }}>
          <div className="kick">{BRUECHE.fach} · {BRUECHE.klasse} · Staffel 1</div>
          <h1 className="pf">Brü<em>che</em></h1>
          <p>Sechs kurze Folgen bis zur Schulaufgabe. Die letzte Folge ist die Generalprobe mit Punkten und Note.</p>
          <div className="cta" style={{ marginTop: 22 }}>
            <Link className="play" href={`/staffel/${BRUECHE.slug}/${jetzt.n}`}><Dreieck />Folge {jetzt.n} ansehen</Link>
          </div>
        </div>
      </section>
      <section className="row">
        <div className="hd"><h2 className="pf">Alle Folgen</h2><span className="hand">{geschafft} von {BRUECHE.folgen.length} geschafft</span></div>
        <div className="gitter">{BRUECHE.folgen.map((f) => <FolgenPoster key={f.n} n={f.n} />)}</div>
      </section>
    </>
  );
}
