// =============================================================================
// Lernflix – kleine Bausteine: Formeln, Text mit Brüchen, Bilder, Poster-Kunst
// Ohne Hooks, daher auf dem Server und im Browser verwendbar.
// =============================================================================
import katex from "katex";
import type { ReactNode } from "react";
import type { Bild } from "@/lib/lernflix/typen";

const setze = (tex: string) => katex.renderToString(tex, { throwOnError: false, strict: "ignore" });

/** Formel in KaTeX. */
export function Tex({ t, className }: { t: string; className?: string }) {
  return <span className={className} dangerouslySetInnerHTML={{ __html: setze(t) }} />;
}
/** Große, abgesetzte Formel. */
export function Formel({ t }: { t: string }) {
  return <div className="big" dangerouslySetInnerHTML={{ __html: setze(t) }} />;
}

/** Fließtext: {3|4} wird ein echter Bruch, **Text** wird fett. */
export function Txt({ children }: { children: string }) {
  const teile = children.split(/(\{\d+\|\d+\}|\*\*[^*]+\*\*)/g);
  return (
    <>
      {teile.map((s, i): ReactNode => {
        const br = /^\{(\d+)\|(\d+)\}$/.exec(s);
        if (br) return <Tex key={i} className="im" t={`\\frac{${br[1]}}{${br[2]}}`} />;
        if (s.startsWith("**") && s.endsWith("**")) return <b key={i}>{s.slice(2, -2)}</b>;
        return s;
      })}
    </>
  );
}

function Kreis({ n, k, c = "#F2B544" }: { n: number; k: number; c?: string }) {
  const P = (i: number) => { const a = -Math.PI / 2 + (2 * Math.PI * i) / n; return [(90 + 80 * Math.cos(a)).toFixed(1), (90 + 80 * Math.sin(a)).toFixed(1)]; };
  return (
    <svg viewBox="0 0 180 180" width="170" height="170" role="img" aria-label={`Kreis mit ${n} gleichen Teilen, ${k} davon gefärbt`}>
      <circle cx="90" cy="90" r="80" fill="#fff" />
      {Array.from({ length: k }, (_, i) => { const [x0, y0] = P(i), [x1, y1] = P(i + 1); return <path key={i} d={`M90 90L${x0} ${y0}A80 80 0 0 1 ${x1} ${y1}Z`} fill={c} />; })}
      {Array.from({ length: n }, (_, i) => { const [x, y] = P(i); return <path key={i} d={`M90 90L${x} ${y}`} stroke="#16282B" strokeWidth="3" />; })}
      <circle cx="90" cy="90" r="80" fill="none" stroke="#16282B" strokeWidth="3" />
    </svg>
  );
}
function Streifen({ n, k, c = "#0F7684" }: { n: number; k: number; c?: string }) {
  const w = 280 / n;
  return (
    <svg viewBox="0 0 300 90" width="280" height="84" style={{ maxWidth: "100%" }} role="img" aria-label={`Streifen mit ${n} gleichen Teilen, ${k} davon gefärbt`}>
      {Array.from({ length: n }, (_, i) => <rect key={i} x={(10 + i * w).toFixed(1)} y="10" width={w.toFixed(1)} height="70" fill={i < k ? c : "#fff"} stroke="#16282B" strokeWidth="3" />)}
    </svg>
  );
}
export function Bilder({ b }: { b: Bild[] }) {
  return (
    <div className="pics">
      {b.map((x, i) => {
        if (x.t === "kreis") return <Kreis key={i} n={x.n} k={x.k} c={x.c} />;
        if (x.t === "streifen") return <Streifen key={i} n={x.n} k={x.k} c={x.c} />;
        if (x.t === "gleich") return <span key={i} className="eq pf">=</span>;
        return (
          <span key={i} style={{ display: "contents" }}>
            <div className="tag"><small>Hallo, ich bin</small><b className="pf">Maximilian</b></div>
            <svg width="70" height="30" viewBox="0 0 70 30" aria-hidden="true"><path d="M4 15h56m-14-11l14 11-14 11" fill="none" stroke="#0F7684" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <div className="tag zwei"><small>Hallo, ich bin</small><b className="pf">Max</b></div>
          </span>
        );
      })}
    </div>
  );
}

export const Dreieck = ({ g = 16 }: { g?: number }) => (
  <svg width={g} height={g} viewBox="0 0 24 24" aria-hidden="true"><path d="M5 2l17 10L5 22z" fill="#16282B" /></svg>
);
export const Schloss = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="3" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
);

/** Illustrationen für Poster (aus der Vorlage). */
export function PosterBild({ name, breit }: { name: string; breit?: boolean }) {
  const C = "currentColor";
  const art: Record<string, ReactNode> = {
    bruch: <><circle cx="100" cy="120" r="72" fill={C} opacity=".16" /><path d="M100 120V48a72 72 0 0 1 72 72z" fill={C} /><path d="M100 120h72a72 72 0 0 1-72 72z" fill={C} opacity=".7" /><path d="M100 120v72a72 72 0 0 1-72-72z" fill={C} opacity=".42" /></>,
    geo: <><rect x="24" y="44" width="92" height="92" fill={C} opacity=".2" transform="rotate(-12 70 90)" /><circle cx="134" cy="96" r="50" fill={C} opacity=".38" /><path d="M36 196h128L100 76z" fill="none" stroke={C} strokeWidth="7" strokeLinejoin="round" /></>,
    funk: <><path d="M20 190h160M100 30v190" stroke={C} strokeWidth="2" opacity=".5" /><path d="M22 44Q100 330 178 44" fill="none" stroke={C} strokeWidth="8" strokeLinecap="round" /><circle cx="100" cy="187" r="9" fill={C} /></>,
    mech: <><path d="M40 34h120" stroke={C} strokeWidth="8" strokeLinecap="round" /><path d="M100 34l52 132" stroke={C} strokeWidth="4" /><circle cx="154" cy="170" r="30" fill={C} /><path d="M34 168q66 70 132 0" fill="none" stroke={C} strokeWidth="3" strokeDasharray="4 9" opacity=".7" /></>,
    optik: <><path d="M0 176l88-26" stroke={C} strokeWidth="5" /><path d="M58 196h84l-42-88z" fill={C} opacity=".3" stroke={C} strokeWidth="4" strokeLinejoin="round" /><path d="M112 150l88-40" stroke="#F2B544" strokeWidth="6" /><path d="M112 152l88-12" stroke="#0F7684" strokeWidth="6" /><path d="M112 154l88 18" stroke="#2B5F96" strokeWidth="6" /></>,
    elek: <><circle cx="100" cy="130" r="92" fill="none" stroke={C} strokeWidth="3" strokeDasharray="3 12" opacity=".5" /><path d="M118 34L58 146h40L78 240l72-124h-42z" fill={C} /></>,
    probe: <g opacity=".55"><rect x="150" y="26" width="130" height="150" rx="12" fill={C} opacity=".16" transform="rotate(6 215 100)" /><path d="M176 70h78M176 96h78M176 122h46" stroke={C} strokeWidth="7" strokeLinecap="round" opacity=".7" transform="rotate(6 215 100)" /><path d="M224 150l16 16 34-40" fill="none" stroke={C} strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" /></g>,
    bruchBreit: <><circle cx="232" cy="96" r="76" fill={C} opacity=".16" /><path d="M232 96V20a76 76 0 0 1 76 76z" fill={C} /><path d="M232 96h76a76 76 0 0 1-76 76z" fill={C} opacity=".7" /><path d="M232 96v76a76 76 0 0 1-76-76z" fill={C} opacity=".42" /></>,
  };
  return <svg className="bg" viewBox={breit ? "0 0 320 200" : "0 0 200 300"} preserveAspectRatio="xMidYMid slice" aria-hidden="true">{art[name]}</svg>;
}

/** Das große Bild auf Titelbild und Seitenkopf. */
export function BruchKunst() {
  return (
    <svg className="art" viewBox="0 0 660 600" aria-hidden="true">
      <circle cx="330" cy="300" r="285" fill="none" stroke="rgba(255,255,255,.22)" strokeWidth="2" strokeDasharray="3 14" />
      <circle cx="330" cy="300" r="215" fill="rgba(255,255,255,.10)" />
      <g className="float"><path d="M330 300 L330 85 A215 215 0 0 1 545 300 Z" fill="#FFFFFF" /><path d="M330 300 L545 300 A215 215 0 0 1 330 515 Z" fill="rgba(255,255,255,.72)" /><path d="M330 300 L330 515 A215 215 0 0 1 115 300 Z" fill="rgba(255,255,255,.45)" /></g>
      <g className="float b"><circle cx="110" cy="120" r="26" fill="#F2B544" /><circle cx="590" cy="520" r="16" fill="#F2B544" /><circle cx="70" cy="470" r="10" fill="#fff" /></g>
    </svg>
  );
}
