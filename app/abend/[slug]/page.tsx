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
import { QUELLEN, WHATSAPP_ANNA, datumLang, handyInternational } from '@/lib/veranstaltung-kern';

const F = {
  ink: '#1f2933', soft: '#4a5260', muted: '#8a919c', line: '#e6e1d8',
  bg: '#fffdf8', weiss: '#fff', warn: '#a12a2a',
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
    return <main style={huelle}><div style={rahmen}><p style={{ color: F.soft }}>Einen Moment bitte …</p></div></main>;
  }
  if (ladeFehler || !abend) {
    return (
      <main style={huelle}><div style={rahmen}>
        <p style={marke}>Lerne mit Anna</p>
        <h1 style={h1}>{/stattgefunden/.test(ladeFehler) ? 'Dieser Abend ist vorbei' : 'Diese Seite gibt es leider nicht'}</h1>
        <p style={text}>{ladeFehler || 'Vielleicht ist der Link nicht vollständig.'}</p>
        <p style={text}>Bei Fragen erreichen Sie mich per WhatsApp unter <a href={WA_LINK} style={link}>{WHATSAPP_ANNA}</a>.</p>
      </div></main>
    );
  }

  const geschlossen = abend.status === 'beendet' || abend.vorbei;
  const zeitText = `${abend.beginn}${abend.ende ? ` bis ${abend.ende}` : ''} Uhr`;

  return (
    <main style={huelle}>
      <div style={rahmen}>
        {vorschau && (
          <p style={{ ...text, fontSize: 14, background: '#fbf3df', padding: '10px 12px', borderRadius: 6, margin: '0 0 24px' }}>
            Vorschau: Nur du siehst diese Seite, weil du eingeloggt bist. Eltern sehen sie erst, wenn du sie veröffentlichst.
          </p>
        )}

        <p style={marke}>Lerne mit Anna · Info-Abend für Eltern</p>
        <h1 style={h1}>{abend.titel}</h1>
        {abend.untertitel && <p style={{ ...text, fontSize: 17, margin: '0 0 28px' }}>{abend.untertitel}</p>}

        <dl style={{ margin: '0 0 8px', borderTop: `1px solid ${F.line}` }}>
          <Angabe was="Wann" wert={<>{datumLang(abend.datum)}<br />{zeitText}</>} />
          {abend.einlass && <Angabe was="Einlass" wert={`ab ${abend.einlass} Uhr`} />}
          <Angabe was="Wo" wert={abend.ort} />
          <Angabe was="Kosten" wert="Der Abend ist kostenlos." />
        </dl>

        {ergebnis ? (
          <Bestaetigung abend={abend} ergebnis={ergebnis} />
        ) : geschlossen ? (
          <p style={{ ...text, marginTop: 28 }}>
            Dieser Abend hat schon stattgefunden. Bei Fragen erreichen Sie mich per WhatsApp unter <a href={WA_LINK} style={link}>{WHATSAPP_ANNA}</a>.
          </p>
        ) : (
          <form onSubmit={absenden} noValidate style={{ marginTop: 36 }}>
            <h2 style={h2}>{abend.frei > 0 ? 'Anmeldung' : 'Anmeldung zur Warteliste'}</h2>
            <p style={{ ...text, margin: '0 0 8px' }}>
              {abend.frei > 0
                ? <>Die Plätze sind begrenzt. Im Moment {abend.frei === 1 ? 'ist noch ein Platz' : `sind noch ${abend.frei} Plätze`} frei.</>
                : <>Alle Plätze sind vergeben. Wenn Sie sich trotzdem anmelden, setze ich Sie auf die Warteliste und melde mich, sobald etwas frei wird.</>}
            </p>

            <Feld label="Ihr Name">
              <input style={eingabe} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required maxLength={100} />
            </Feld>
            <Feld label="In welche Klasse geht Ihr Kind?">
              <select style={eingabe} value={klasse} onChange={(e) => setKlasse(e.target.value)} required>
                <option value="">Bitte wählen</option>
                {Array.from({ length: 13 }, (_, i) => i + 1).map((k) => <option key={k} value={k}>{k}. Klasse</option>)}
              </select>
            </Feld>
            <Feld label="Welche Schule?">
              <input style={eingabe} value={schule} onChange={(e) => setSchule(e.target.value)} required maxLength={120} />
            </Feld>
            <Feld label="Ihre Handynummer">
              <input style={eingabe} value={handy} onChange={(e) => setHandy(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" required maxLength={40} />
            </Feld>
            <Feld label="E-Mail" hinweis="freiwillig, falls Sie eine Bestätigung per E-Mail möchten">
              <input style={eingabe} value={email} onChange={(e) => setEmail(e.target.value)} type="email" inputMode="email" autoComplete="email" maxLength={160} />
            </Feld>
            <Feld label="Wie haben Sie von dem Abend erfahren?" hinweis="freiwillig">
              <select style={eingabe} value={quelle} onChange={(e) => setQuelle(e.target.value)}>
                <option value="">Bitte wählen</option>
                {QUELLEN.map((q) => <option key={q} value={q}>{q}</option>)}
              </select>
            </Feld>

            {/* Für Menschen unsichtbar, nur Bots füllen das aus */}
            <div aria-hidden="true" style={{ position: 'absolute', left: -9999, width: 1, height: 1, overflow: 'hidden' }}>
              <label>Website <input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
            </div>

            <label style={{ display: 'flex', gap: 12, alignItems: 'flex-start', margin: '24px 0 0', cursor: 'pointer' }}>
              <input type="checkbox" checked={einwilligung} onChange={(e) => setEinwilligung(e.target.checked)}
                style={{ width: 22, height: 22, flex: '0 0 auto', marginTop: 2, accentColor: F.ink }} />
              <span style={{ ...text, fontSize: 15 }}>
                Ich bin einverstanden, dass meine Angaben für die Organisation des Info-Abends gespeichert werden.
                Näheres steht in der <a href="/datenschutz" target="_blank" rel="noopener" style={link}>Datenschutzerklärung</a>.
              </span>
            </label>

            {fehler && <p role="alert" style={{ ...text, color: F.warn, margin: '16px 0 0' }}>{fehler}</p>}

            <button type="submit" disabled={sendet} style={{ ...knopf, opacity: sendet ? 0.6 : 1 }}>
              {sendet ? 'Wird gesendet …' : abend.frei > 0 ? 'Anmelden' : 'Auf die Warteliste'}
            </button>
          </form>
        )}

        <p style={{ color: F.muted, fontSize: 13, marginTop: 48 }}>
          <a href="/impressum" style={{ color: F.muted }}>Impressum</a>
          <span style={{ margin: '0 8px' }}>·</span>
          <a href="/datenschutz" style={{ color: F.muted }}>Datenschutz</a>
        </p>
      </div>
    </main>
  );
}

function Bestaetigung({ abend, ergebnis }: { abend: Abend; ergebnis: Ergebnis }) {
  const warte = ergebnis.status === 'warteliste';
  return (
    <section style={{ marginTop: 36 }}>
      <h2 style={h2}>
        {ergebnis.schonAngemeldet ? 'Sie sind schon angemeldet' : warte ? 'Sie stehen auf der Warteliste' : 'Danke, Sie sind angemeldet'}
      </h2>
      {warte ? (
        <p style={text}>
          Leider sind alle Plätze vergeben. Sie stehen auf Platz {ergebnis.wartelistenPlatz ?? '?'} der Warteliste.
          Sobald jemand absagt, melde ich mich bei Ihnen.
        </p>
      ) : ergebnis.schonAngemeldet ? (
        <p style={text}>Mit dieser Handynummer haben Sie sich bereits angemeldet. Ihr Platz bleibt reserviert.</p>
      ) : (
        <p style={text}>
          Ihr Platz ist reserviert. Ich freue mich, Sie am {datumLang(abend.datum).split(', ')[0]} um {abend.beginn} Uhr
          kennenzulernen{abend.einlass ? `. Ab ${abend.einlass} Uhr können Sie gern schon da sein` : ''}.
        </p>
      )}
      <p style={text}>
        Falls Ihnen etwas dazwischenkommt, sagen Sie bitte kurz per WhatsApp ab. Dann kann jemand von der Warteliste nachrücken.
      </p>
      <a href={WA_LINK} style={{ ...knopf, display: 'inline-block', width: 'auto', textDecoration: 'none', background: F.weiss, color: F.ink, border: `1px solid ${F.ink}` }}>
        WhatsApp an {WHATSAPP_ANNA}
      </a>
      {ergebnis.mailGesendet && (
        <p style={{ ...text, fontSize: 14, color: F.muted, marginTop: 16 }}>Eine Bestätigung habe ich Ihnen auch per E-Mail geschickt.</p>
      )}
      <p style={{ fontFamily: '"Caveat", cursive', fontWeight: 600, fontSize: 30, margin: '28px 0 0', color: F.ink }}>Anna</p>
    </section>
  );
}

function Angabe({ was, wert }: { was: string; wert: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', gap: 16, padding: '12px 0', borderBottom: `1px solid ${F.line}` }}>
      <dt style={{ width: 72, flex: '0 0 auto', color: F.muted, fontSize: 15 }}>{was}</dt>
      <dd style={{ margin: 0, fontSize: 16, lineHeight: 1.5 }}>{wert}</dd>
    </div>
  );
}

function Feld({ label, hinweis, children }: { label: string; hinweis?: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'block', marginTop: 20 }}>
      <span style={{ display: 'block', fontSize: 15, fontWeight: 600, marginBottom: 6 }}>
        {label}{hinweis && <span style={{ fontWeight: 400, color: F.muted }}> ({hinweis})</span>}
      </span>
      {children}
    </label>
  );
}

const huelle: React.CSSProperties = {
  minHeight: '100vh', background: F.bg, color: F.ink,
  fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, sans-serif', padding: '36px 0 48px',
};
const rahmen: React.CSSProperties = { maxWidth: 540, margin: '0 auto', padding: '0 22px' };
const marke: React.CSSProperties = { color: F.soft, fontSize: 14, margin: '0 0 14px' };
const h1: React.CSSProperties = {
  fontFamily: '"Playfair Display", Georgia, serif', fontSize: 30, fontWeight: 700,
  lineHeight: 1.2, margin: '0 0 12px', letterSpacing: '-0.01em',
};
const h2: React.CSSProperties = { fontFamily: '"Playfair Display", Georgia, serif', fontSize: 22, fontWeight: 700, margin: '0 0 12px' };
const text: React.CSSProperties = { color: F.soft, fontSize: 16, lineHeight: 1.6, margin: '0 0 14px' };
const eingabe: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', fontSize: 16, padding: '12px 12px', minHeight: 48,
  border: '1px solid #c9ced6', borderRadius: 6, background: F.weiss, color: F.ink, fontFamily: 'inherit',
};
const knopf: React.CSSProperties = {
  width: '100%', marginTop: 24, padding: '14px 20px', fontSize: 16, fontWeight: 600, color: '#fff',
  background: F.ink, border: 'none', borderRadius: 6, cursor: 'pointer', fontFamily: 'inherit', boxSizing: 'border-box',
};
const link: React.CSSProperties = { color: F.ink, textDecorationThickness: 1, textUnderlineOffset: 3 };
