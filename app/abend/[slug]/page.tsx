'use client';
// =============================================================================
// Öffentliche Anmeldeseite für einen Info-Abend – /abend/<link-name>
//
// Die meisten Eltern kommen über WhatsApp aufs Handy: deshalb große Felder,
// Auswahllisten statt Tipperei und 16px Schrift (sonst zoomt das iPhone).
// Kostenlos – kein Bezahlschritt. Nach dem Absenden erscheint direkt die
// Bestätigung (oder der Hinweis „Warteliste").
// =============================================================================
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { ladeSitzung } from '@/components/sitzung';
import { QUELLEN, WHATSAPP_ANNA, datumLang, freiText, handyInternational } from '@/lib/veranstaltung-kern';

const F = {
  ink: '#0F172A', soft: '#475569', muted: '#94A3B8', line: '#E2E8F0',
  teal: '#2BB3C0', tealDunkel: '#1E8E99', bg: '#fffdf8', weiss: '#fff',
  warn: '#a12a2a', gut: '#127a5c', gelb: '#fff3d6',
};

type Abend = {
  slug: string; titel: string; untertitel: string | null; datum: string;
  beginn: string; ende: string; einlass: string; ort: string;
  status: 'entwurf' | 'veroeffentlicht' | 'beendet'; frei: number; vorbei: boolean;
};
type Ergebnis = { status: 'angemeldet' | 'warteliste'; wartelistenPlatz: number | null; schonAngemeldet: boolean; mailGesendet: boolean };

const WA_LINK = `https://wa.me/${handyInternational(WHATSAPP_ANNA)}`;

async function api(body: Record<string, unknown>) {
  const res = await fetch('/api/veranstaltungen', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || 'Das hat leider nicht geklappt. Bitte noch einmal versuchen.');
  return data;
}

export default function AbendAnmeldung() {
  const params = useParams<{ slug: string }>();
  const slug = String(params?.slug || '');

  const [abend, setAbend] = useState<Abend | null>(null);
  const [vorschau, setVorschau] = useState(false);
  const [ladeFehler, setLadeFehler] = useState('');
  const [laden, setLaden] = useState(true);

  const [name, setName] = useState('');
  const [klasse, setKlasse] = useState('');
  const [schule, setSchule] = useState('');
  const [handy, setHandy] = useState('');
  const [email, setEmail] = useState('');
  const [quelle, setQuelle] = useState('');
  const [einwilligung, setEinwilligung] = useState(false);
  const [website, setWebsite] = useState(''); // unsichtbares Feld gegen Bots

  const [fehler, setFehler] = useState('');
  const [sendet, setSendet] = useState(false);
  const [ergebnis, setErgebnis] = useState<Ergebnis | null>(null);

  // Kleana ist ggf. eingeloggt – dann darf sie auch Entwürfe sehen und testen.
  const token = () => ladeSitzung()?.token || '';

  useEffect(() => {
    if (!slug) return;
    api({ action: 'oeffentlich', slug, token: token() })
      .then((d) => { setAbend(d.veranstaltung); setVorschau(!!d.vorschau); })
      .catch((e) => setLadeFehler(e.message))
      .finally(() => setLaden(false));
  }, [slug]);

  async function absenden(e: React.FormEvent) {
    e.preventDefault();
    setFehler('');
    if (!einwilligung) { setFehler('Bitte stimmen Sie der Datenschutzerklärung zu.'); return; }
    setSendet(true);
    try {
      const d = await api({
        action: 'anmelden', slug, token: token(), name, klasse: Number(klasse), schule, handy,
        email, quelle, einwilligung, website,
      });
      setErgebnis(d as Ergebnis);
      if (d.veranstaltung) setAbend(d.veranstaltung);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setFehler((err as Error).message);
    } finally {
      setSendet(false);
    }
  }

  if (laden) {
    return <main style={huelle}><div style={rahmen}><p style={{ color: F.soft }}>Einen Moment …</p></div></main>;
  }
  if (ladeFehler || !abend) {
    return (
      <main style={huelle}><div style={rahmen}>
        <div style={karte}>
          <h1 style={{ ...h1, fontSize: 22 }}>Veranstaltung nicht gefunden</h1>
          <p style={{ color: F.soft }}>{ladeFehler || 'Diese Seite gibt es nicht.'}</p>
          <p style={{ color: F.soft }}>Fragen? Schreiben Sie mir per WhatsApp: <a href={WA_LINK} style={link}>{WHATSAPP_ANNA}</a></p>
        </div>
      </div></main>
    );
  }

  const geschlossen = abend.status === 'beendet' || abend.vorbei;

  return (
    <main style={huelle}>
      <div style={rahmen}>
        {vorschau && (
          <div style={{ ...hinweis, background: F.gelb }}>
            <b>Vorschau (Entwurf):</b> Nur du siehst diese Seite, weil du eingeloggt bist. Eltern sehen sie erst nach dem Veröffentlichen.
          </div>
        )}

        <div style={{ color: F.tealDunkel, fontWeight: 700, fontSize: 14, letterSpacing: '.04em', textTransform: 'uppercase' }}>
          Lerne mit Anna · Info-Abend
        </div>
        <h1 style={h1}>{abend.titel}</h1>
        {abend.untertitel && <p style={{ color: F.soft, fontSize: 17, margin: '0 0 16px' }}>{abend.untertitel}</p>}

        <div style={karte}>
          <Zeile icon="📅" text={datumLang(abend.datum)} />
          <Zeile icon="🕖" text={`${abend.beginn}${abend.ende ? ` bis ${abend.ende}` : ''} Uhr${abend.einlass ? ` · Einlass ab ${abend.einlass} Uhr` : ''}`} />
          <Zeile icon="📍" text={abend.ort} />
          <Zeile icon="💶" text="kostenlos" fett />
          {!geschlossen && !ergebnis && (
            <div style={{
              marginTop: 12, padding: '10px 12px', borderRadius: 10, fontWeight: 700,
              background: abend.frei > 0 ? '#e6f6f1' : F.gelb, color: abend.frei > 0 ? F.gut : '#8a5a00',
            }}>
              {freiText(abend.frei)}
            </div>
          )}
        </div>

        {ergebnis ? (
          <Bestaetigung abend={abend} ergebnis={ergebnis} />
        ) : geschlossen ? (
          <div style={karte}>
            <p style={{ margin: 0 }}>Dieser Abend ist leider schon vorbei. Fragen? Schreiben Sie mir per WhatsApp: <a href={WA_LINK} style={link}>{WHATSAPP_ANNA}</a></p>
          </div>
        ) : (
          <form onSubmit={absenden} style={karte} noValidate>
            <h2 style={{ fontSize: 20, margin: '0 0 4px' }}>{abend.frei > 0 ? 'Jetzt Platz sichern' : 'Auf die Warteliste'}</h2>
            {abend.frei <= 0 && (
              <p style={{ color: F.soft, margin: '0 0 8px' }}>
                Alle Plätze sind vergeben. Wenn Sie sich jetzt anmelden, kommen Sie auf die Warteliste. Ich melde mich, sobald ein Platz frei wird.
              </p>
            )}

            <Feld label="Ihr Name *">
              <input style={eingabe} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required maxLength={100} />
            </Feld>
            <Feld label="Klasse Ihres Kindes *">
              <select style={eingabe} value={klasse} onChange={(e) => setKlasse(e.target.value)} required>
                <option value="">Bitte wählen</option>
                {Array.from({ length: 13 }, (_, i) => i + 1).map((k) => <option key={k} value={k}>{k}. Klasse</option>)}
              </select>
            </Feld>
            <Feld label="Schule Ihres Kindes *">
              <input style={eingabe} value={schule} onChange={(e) => setSchule(e.target.value)} required maxLength={120} placeholder="z. B. Grundschule an der …" />
            </Feld>
            <Feld label="Handynummer *">
              <input style={eingabe} value={handy} onChange={(e) => setHandy(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" required maxLength={40} placeholder="z. B. 0176 12345678" />
            </Feld>
            <Feld label="E-Mail (freiwillig – für eine Bestätigung per E-Mail)">
              <input style={eingabe} value={email} onChange={(e) => setEmail(e.target.value)} type="email" inputMode="email" autoComplete="email" maxLength={160} />
            </Feld>
            <Feld label="Woher haben Sie vom Abend erfahren? (freiwillig)">
              <select style={eingabe} value={quelle} onChange={(e) => setQuelle(e.target.value)}>
                <option value="">Bitte wählen</option>
                {QUELLEN.map((q) => <option key={q} value={q}>{q}</option>)}
              </select>
            </Feld>

            {/* Für Menschen unsichtbar – nur Bots füllen das aus */}
            <div aria-hidden="true" style={{ position: 'absolute', left: -9999, width: 1, height: 1, overflow: 'hidden' }}>
              <label>Website <input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
            </div>

            <label style={{ display: 'flex', gap: 12, alignItems: 'flex-start', margin: '18px 0 4px', cursor: 'pointer', lineHeight: 1.5 }}>
              <input type="checkbox" checked={einwilligung} onChange={(e) => setEinwilligung(e.target.checked)}
                style={{ width: 24, height: 24, flex: '0 0 auto', marginTop: 1, accentColor: F.teal }} />
              <span style={{ fontSize: 15 }}>
                Ich bin einverstanden, dass meine Angaben zur Organisation des Info-Abends gespeichert und verwendet werden.
                Mehr dazu in der <a href="/datenschutz" target="_blank" rel="noopener" style={link}>Datenschutzerklärung</a>. *
              </span>
            </label>

            {fehler && <div role="alert" style={{ ...hinweis, background: '#fde8e8', color: F.warn, marginTop: 14 }}>{fehler}</div>}

            <button type="submit" disabled={sendet} style={{ ...knopf, opacity: sendet ? 0.6 : 1 }}>
              {sendet ? 'Wird gesendet …' : abend.frei > 0 ? 'Kostenlos anmelden' : 'Auf die Warteliste setzen'}
            </button>
            <p style={{ color: F.muted, fontSize: 13, margin: '10px 0 0' }}>* Pflichtfeld</p>
          </form>
        )}

        <p style={{ color: F.muted, fontSize: 13, textAlign: 'center', marginTop: 24 }}>
          <a href="/impressum" style={{ color: F.muted }}>Impressum</a> · <a href="/datenschutz" style={{ color: F.muted }}>Datenschutz</a>
        </p>
      </div>
    </main>
  );
}

function Bestaetigung({ abend, ergebnis }: { abend: Abend; ergebnis: Ergebnis }) {
  const warte = ergebnis.status === 'warteliste';
  return (
    <div style={{ ...karte, borderColor: warte ? '#f0d58a' : '#9ad9c6', background: warte ? '#fffaf0' : '#f2fbf8' }}>
      <div style={{ fontSize: 40, lineHeight: 1 }}>{warte ? '⏳' : '✅'}</div>
      <h2 style={{ fontSize: 22, margin: '10px 0 8px' }}>
        {ergebnis.schonAngemeldet
          ? 'Sie sind bereits angemeldet'
          : warte ? 'Sie stehen auf der Warteliste' : 'Vielen Dank – Ihr Platz ist reserviert!'}
      </h2>
      {warte ? (
        <p style={{ margin: '0 0 12px', lineHeight: 1.6 }}>
          Leider sind alle Plätze vergeben. Sie stehen auf der <b>Warteliste{ergebnis.wartelistenPlatz ? ` (Platz ${ergebnis.wartelistenPlatz})` : ''}</b>.
          Sobald ein Platz frei wird, melde ich mich bei Ihnen.
        </p>
      ) : (
        <p style={{ margin: '0 0 12px', lineHeight: 1.6 }}>
          {ergebnis.schonAngemeldet ? 'Mit dieser Handynummer haben Sie sich schon angemeldet – Ihr Platz bleibt reserviert.' : 'Ich freue mich auf Sie!'}
        </p>
      )}
      <div style={{ background: F.weiss, borderRadius: 12, padding: '12px 14px', border: `1px solid ${F.line}` }}>
        <Zeile icon="📅" text={datumLang(abend.datum)} />
        <Zeile icon="🕖" text={`${abend.beginn}${abend.ende ? ` bis ${abend.ende}` : ''} Uhr${abend.einlass ? ` · Einlass ab ${abend.einlass} Uhr` : ''}`} />
        <Zeile icon="📍" text={abend.ort} />
      </div>
      <p style={{ margin: '14px 0 0', lineHeight: 1.6 }}>
        Sie können doch nicht kommen? Bitte sagen Sie kurz per WhatsApp ab, damit jemand nachrücken kann:
      </p>
      <a href={WA_LINK} style={{ ...knopf, display: 'block', textAlign: 'center', textDecoration: 'none', background: '#25D366' }}>
        WhatsApp an Anna: {WHATSAPP_ANNA}
      </a>
      {ergebnis.mailGesendet && (
        <p style={{ color: F.soft, fontSize: 14, margin: '12px 0 0' }}>Eine Bestätigung ist auch per E-Mail unterwegs.</p>
      )}
    </div>
  );
}

function Zeile({ icon, text, fett }: { icon: string; text: string; fett?: boolean }) {
  return (
    <div style={{ display: 'flex', gap: 10, padding: '5px 0', fontSize: 16, lineHeight: 1.45, fontWeight: fett ? 700 : 400 }}>
      <span aria-hidden="true">{icon}</span><span>{text}</span>
    </div>
  );
}

function Feld({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'block', marginTop: 14 }}>
      <span style={{ display: 'block', fontWeight: 600, fontSize: 15, marginBottom: 6 }}>{label}</span>
      {children}
    </label>
  );
}

const huelle: React.CSSProperties = {
  minHeight: '100vh', background: F.bg, color: F.ink,
  fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, sans-serif', padding: '20px 0 40px',
};
const rahmen: React.CSSProperties = { maxWidth: 560, margin: '0 auto', padding: '0 16px' };
const h1: React.CSSProperties = { fontSize: 26, fontWeight: 800, lineHeight: 1.25, margin: '6px 0 8px' };
const karte: React.CSSProperties = {
  background: F.weiss, border: `1px solid ${F.line}`, borderRadius: 16, padding: '16px 18px', margin: '14px 0',
};
const hinweis: React.CSSProperties = { borderRadius: 10, padding: '10px 12px', fontSize: 15, lineHeight: 1.5, margin: '0 0 12px' };
const eingabe: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', fontSize: 16, padding: '13px 12px', minHeight: 50,
  border: `1px solid #cbd5e1`, borderRadius: 10, background: F.weiss, color: F.ink, fontFamily: 'inherit',
};
const knopf: React.CSSProperties = {
  width: '100%', marginTop: 18, padding: '16px 18px', fontSize: 17, fontWeight: 700, color: '#fff',
  background: F.teal, border: 'none', borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit',
};
const link: React.CSSProperties = { color: F.tealDunkel, fontWeight: 600 };
