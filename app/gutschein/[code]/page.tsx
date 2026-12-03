'use client';
// =============================================================================
// Gutschein einlösen – /gutschein/<CODE>
//
// Der QR-Code auf jedem 2Count-Gutschein führt hierher (über
// lernemitanna.de/gutschein/<CODE>, das hierher weiterleitet). Die Seite
// fragt den Server nach dem Status des Codes und zeigt einen von vier
// Zuständen: unbekannt, noch nicht aktiviert, Anmeldeformular, schon
// eingelöst. Daten einer bestehenden Anmeldung bekommt sie nie zu sehen.
//
// Fast alle kommen mit dem Handy: große Felder, Auswahllisten statt Tipperei
// und 16px Schrift (sonst zoomt das iPhone).
// =============================================================================
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  GRUPPEN, GRUPPEN_TEXT, KONTAKT_EMAIL, KONTAKT_TELEFON, alterPasst, datumLang, normalisiereCode,
  type Gruppe,
} from '@/lib/gutschein-kern';

const F = {
  ink: '#1f2933', soft: '#4a5260', muted: '#8a919c', line: '#e6e1d8',
  bg: '#fffdf8', weiss: '#fff', warn: '#a12a2a', hinweis: '#fbf3df',
};

type Termin = { id: string; gruppe: Gruppe; titel: string; datum: string; beginn: string; ende: string; frei: number };
type Status = 'unbekannt' | 'frei' | 'verkauft' | 'eingeloest';
type Antwort = { status: number; data: Record<string, unknown> };

async function api(body: Record<string, unknown>): Promise<Antwort> {
  const res = await fetch('/api/gutschein', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store',
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

/** „2027-01-16" → „Sa, 16.01.2027" (kurz genug für die Auswahlliste am Handy) */
const datumKurz = (iso: string) => `${datumLang(iso).slice(0, 2)}, ${datumLang(iso).split(', ')[1]}`;

const telLink =`tel:+49${KONTAKT_TELEFON.replace(/\D/g, '').slice(1)}`;

export default function GutscheinEinloesen() {
  const params = useParams<{ code: string }>();
  const code = normalisiereCode(params?.code || '');

  const [geladen, setStatus] = useState<Status | null>(null);
  // Ohne Code gibt es nichts zu prüfen
  const status: Status | null = code ? geladen : 'unbekannt';
  const [termine, setTermine] = useState<Termin[]>([]);
  const [ladeFehler, setLadeFehler] = useState('');
  const [versuch, setVersuch] = useState(0);

  const [kindVorname, setKindVorname] = useState('');
  const [kindNachname, setKindNachname] = useState('');
  const [kindAlter, setKindAlter] = useState('');
  const [gruppe, setGruppe] = useState<Gruppe | ''>('');
  const [terminId, setTerminId] = useState('');
  const [elternName, setElternName] = useState('');
  const [elternEmail, setElternEmail] = useState('');
  const [elternTelefon, setElternTelefon] = useState('');
  const [einwilligung, setEinwilligung] = useState(false);
  const [website, setWebsite] = useState(''); // unsichtbares Feld gegen Bots

  const [fehler, setFehler] = useState('');
  const [sendet, setSendet] = useState(false);
  const [bestaetigung, setBestaetigung] = useState('');

  useEffect(() => {
    if (!code) return;
    let aktiv = true;
    api({ action: 'pruefen', code })
      .then(({ data }) => {
        if (!aktiv) return;
        if (!data.ok) { setLadeFehler(String(data.error || 'Der Gutschein konnte gerade nicht geprüft werden.')); return; }
        setStatus(data.status as Status);
        setTermine((data.termine as Termin[]) || []);
      })
      .catch(() => aktiv && setLadeFehler('Keine Verbindung. Bitte prüfe dein Internet und versuche es noch einmal.'));
    return () => { aktiv = false; };
  }, [code, versuch]);

  const termineDerGruppe = useMemo(() => termine.filter((t) => t.gruppe === gruppe), [termine, gruppe]);
  const gewaehlt = termine.find((t) => t.id === terminId);

  async function absenden(e: React.FormEvent) {
    e.preventDefault();
    setFehler('');
    if (!gruppe) { setFehler('Bitte wähle eine Gruppe.'); return; }
    if (!terminId) { setFehler('Bitte wähle einen Termin.'); return; }
    if (!einwilligung) { setFehler('Bitte stimme der Datenschutzerklärung zu.'); return; }
    setSendet(true);
    try {
      const { data } = await api({
        action: 'einloesen', code, terminId, kindVorname, kindNachname, kindAlter: Number(kindAlter),
        elternName, elternEmail, elternTelefon, einwilligung, website,
      });
      if (data.ok && data.ergebnis === 'ok') {
        setBestaetigung(String(data.bestaetigung));
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (data.ok && data.status) {
        // Code ist inzwischen eingelöst / nicht aktiv / unbekannt
        setStatus(data.status as Status);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (Array.isArray(data.termine)) {
        // Termin ist während des Ausfüllens voll geworden – Gutschein bleibt gültig
        setTermine(data.termine as Termin[]);
        setTerminId('');
      }
      setFehler(String(data.error || 'Das hat leider nicht geklappt. Bitte versuche es noch einmal.'));
    } catch {
      setFehler('Keine Verbindung. Bitte prüfe dein Internet und versuche es noch einmal. Dein Gutschein ist weiterhin gültig.');
    } finally {
      setSendet(false);
    }
  }

  // ----- Laden / Fehler -----
  if (ladeFehler) {
    return (
      <Rahmen>
        <h1 style={h1}>Das hat gerade nicht geklappt</h1>
        <p style={text}>{ladeFehler}</p>
        <button style={{ ...knopf, width: 'auto' }} onClick={() => { setLadeFehler(''); setVersuch((v) => v + 1); }}>Noch einmal versuchen</button>
        <Kontakt />
      </Rahmen>
    );
  }
  if (!status) {
    return <Rahmen><p style={{ ...text, marginTop: 24 }}>Einen Moment bitte, wir prüfen deinen Gutschein …</p></Rahmen>;
  }

  // ----- Bestätigung -----
  if (bestaetigung) {
    return (
      <Rahmen>
        <h1 style={h1}>Geschafft.</h1>
        <p style={{ ...text, fontSize: 17 }}>{bestaetigung.replace(/^Geschafft\.\s*/, '')}</p>
        <p style={text}>Wir freuen uns auf euch.</p>
        <p style={{ fontFamily: '"Caveat", cursive', fontWeight: 600, fontSize: 30, margin: '20px 0 0', color: F.ink }}>Anna</p>
        <Kontakt frage="Falls etwas dazwischenkommt, sag uns bitte kurz Bescheid:" />
      </Rahmen>
    );
  }

  // ----- Die drei Meldungen -----
  if (status === 'unbekannt') {
    return (
      <Rahmen>
        <h1 style={h1}>Diesen Gutschein kennen wir leider nicht.</h1>
        <p style={text}>Bitte prüfe den Link oder schreib uns.</p>
        <Kontakt />
      </Rahmen>
    );
  }
  if (status === 'frei') {
    return (
      <Rahmen>
        <h1 style={h1}>Dieser Gutschein ist noch nicht aktiviert.</h1>
        <p style={text}>Bitte melde dich bei uns.</p>
        <Kontakt />
      </Rahmen>
    );
  }
  if (status === 'eingeloest') {
    return (
      <Rahmen>
        <h1 style={h1}>Dieser Gutschein wurde bereits eingelöst.</h1>
        <Kontakt />
      </Rahmen>
    );
  }

  // ----- Formular (verkauft) -----
  const alterZahl = Number(kindAlter);
  const alterHinweis = gruppe && kindAlter && !alterPasst(gruppe, alterZahl);

  return (
    <Rahmen>
      <h1 style={h1}>Dein Gutschein für den Workshop</h1>
      <p style={{ ...text, fontSize: 17 }}>
        Schön, dass ihr dabei seid. Wähle einen Termin und melde dein Kind an. Danach ist der Platz reserviert.
      </p>
      <p style={{ ...text, fontSize: 14, color: F.muted }}>Gutschein {code}</p>

      <form onSubmit={absenden} noValidate style={{ marginTop: 20 }}>
        <h2 style={h2}>Dein Kind</h2>
        <div style={zweiSpalten}>
          <Feld label="Vorname">
            <input style={eingabe} value={kindVorname} onChange={(e) => setKindVorname(e.target.value)} autoComplete="off" required maxLength={60} />
          </Feld>
          <Feld label="Nachname">
            <input style={eingabe} value={kindNachname} onChange={(e) => setKindNachname(e.target.value)} autoComplete="family-name" required maxLength={60} />
          </Feld>
        </div>
        <Feld label="Alter">
          <select style={eingabe} value={kindAlter} onChange={(e) => setKindAlter(e.target.value)} required>
            <option value="">Bitte wählen</option>
            {Array.from({ length: 12 }, (_, i) => i + 6).map((a) => <option key={a} value={a}>{a} Jahre</option>)}
          </select>
        </Feld>

        <h2 style={{ ...h2, marginTop: 32 }}>Gruppe und Termin</h2>
        <fieldset style={{ border: 'none', padding: 0, margin: '8px 0 0' }}>
          <legend style={{ ...labelText, marginBottom: 6 }}>Gruppe</legend>
          {GRUPPEN.map((g) => (
            <label key={g} style={{ ...auswahl, borderColor: gruppe === g ? F.ink : '#c9ced6' }}>
              <input type="radio" name="gruppe" value={g} checked={gruppe === g}
                onChange={() => { setGruppe(g); setTerminId(''); }}
                style={{ width: 20, height: 20, accentColor: F.ink, margin: 0 }} />
              <span>{GRUPPEN_TEXT[g]}</span>
            </label>
          ))}
        </fieldset>
        {alterHinweis && (
          <p style={{ ...text, fontSize: 14, background: F.hinweis, padding: '8px 12px', borderRadius: 6, margin: '10px 0 0' }}>
            Hinweis: Die Gruppe {GRUPPEN_TEXT[gruppe]} passt nicht ganz zum Alter. Wenn du unsicher bist, schreib uns gern.
          </p>
        )}

        {gruppe && (
          termineDerGruppe.length ? (
            <Feld label="Termin">
              <select style={eingabe} value={terminId} onChange={(e) => setTerminId(e.target.value)} required>
                <option value="">Bitte wählen</option>
                {termineDerGruppe.map((t) => (
                  <option key={t.id} value={t.id}>
                    {datumKurz(t.datum)} · {t.titel} · {t.frei === 1 ? '1 Platz frei' : `${t.frei} Plätze frei`}
                  </option>
                ))}
              </select>
              {gewaehlt && (
                <span style={{ display: 'block', fontSize: 14, color: F.soft, marginTop: 6 }}>
                  {datumLang(gewaehlt.datum)}, {gewaehlt.beginn} bis {gewaehlt.ende} Uhr
                </span>
              )}
            </Feld>
          ) : (
            <p style={{ ...text, marginTop: 16 }}>
              Für diese Gruppe sind gerade alle Termine voll. Dein Gutschein bleibt gültig. Schreib uns bitte, dann finden wir eine Lösung.
            </p>
          )
        )}

        <h2 style={{ ...h2, marginTop: 32 }}>Deine Kontaktdaten</h2>
        <Feld label="Dein Name">
          <input style={eingabe} value={elternName} onChange={(e) => setElternName(e.target.value)} autoComplete="name" required maxLength={100} />
        </Feld>
        <Feld label="E-Mail">
          <input style={eingabe} value={elternEmail} onChange={(e) => setElternEmail(e.target.value)} type="email" inputMode="email" autoComplete="email" required maxLength={160} />
        </Feld>
        <Feld label="Telefon">
          <input style={eingabe} value={elternTelefon} onChange={(e) => setElternTelefon(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" required maxLength={40} />
        </Feld>

        {/* Für Menschen unsichtbar, nur Bots füllen das aus */}
        <div aria-hidden="true" style={{ position: 'absolute', left: -9999, width: 1, height: 1, overflow: 'hidden' }}>
          <label>Website <input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
        </div>

        <label style={{ display: 'flex', gap: 12, alignItems: 'flex-start', margin: '24px 0 0', cursor: 'pointer' }}>
          <input type="checkbox" checked={einwilligung} onChange={(e) => setEinwilligung(e.target.checked)} required
            style={{ width: 22, height: 22, flex: '0 0 auto', marginTop: 2, accentColor: F.ink }} />
          <span style={{ ...text, fontSize: 15, margin: 0 }}>
            Ich bin einverstanden, dass die Angaben zu meinem Kind und mir für die Organisation des Workshops gespeichert werden.
            Näheres steht in der <a href="/datenschutz" target="_blank" rel="noopener" style={link}>Datenschutzerklärung</a>.
          </span>
        </label>

        {fehler && <p role="alert" style={{ ...text, color: F.warn, margin: '16px 0 0' }}>{fehler}</p>}

        <button type="submit" disabled={sendet} style={{ ...knopf, opacity: sendet ? 0.6 : 1 }}>
          {sendet ? 'Wird gesendet …' : 'Platz verbindlich reservieren'}
        </button>
      </form>

      <Kontakt frage="Fragen? Schreib uns oder ruf an:" />
    </Rahmen>
  );
}

function Rahmen({ children }: { children: React.ReactNode }) {
  return (
    <main style={huelle}>
      <div style={rahmen}>
        <p style={marke}>Lerne mit Anna · 2Count Workshop</p>
        {children}
        <p style={{ color: F.muted, fontSize: 13, marginTop: 48 }}>
          <a href="/impressum" style={{ color: F.muted }}>Impressum</a>
          <span style={{ margin: '0 8px' }}>·</span>
          <a href="/datenschutz" style={{ color: F.muted }}>Datenschutz</a>
        </p>
      </div>
    </main>
  );
}

function Kontakt({ frage }: { frage?: string }) {
  return (
    <div style={{ marginTop: 32, paddingTop: 18, borderTop: `1px solid ${F.line}` }}>
      {frage && <p style={{ ...text, margin: '0 0 6px' }}>{frage}</p>}
      <p style={{ ...text, margin: 0 }}>
        <a href={`mailto:${KONTAKT_EMAIL}`} style={link}>{KONTAKT_EMAIL}</a><br />
        <a href={telLink} style={link}>{KONTAKT_TELEFON}</a>
      </p>
    </div>
  );
}

function Feld({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'block', marginTop: 18 }}>
      <span style={{ ...labelText, marginBottom: 6 }}>{label}</span>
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
  fontFamily: '"Playfair Display", Georgia, serif', fontSize: 28, fontWeight: 700,
  lineHeight: 1.25, margin: '0 0 12px', letterSpacing: '-0.01em',
};
const h2: React.CSSProperties = { fontFamily: '"Playfair Display", Georgia, serif', fontSize: 21, fontWeight: 700, margin: '0 0 4px' };
const text: React.CSSProperties = { color: F.soft, fontSize: 16, lineHeight: 1.6, margin: '0 0 14px' };
const labelText: React.CSSProperties = { display: 'block', fontSize: 15, fontWeight: 600, color: F.ink, padding: 0 };
const eingabe: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', fontSize: 16, padding: '12px 12px', minHeight: 48,
  border: '1px solid #c9ced6', borderRadius: 6, background: F.weiss, color: F.ink, fontFamily: 'inherit',
};
const zweiSpalten: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', columnGap: 12 };
const auswahl: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', minHeight: 48, boxSizing: 'border-box',
  border: '1px solid #c9ced6', borderRadius: 6, background: F.weiss, marginBottom: 8, cursor: 'pointer', fontSize: 16,
};
const knopf: React.CSSProperties = {
  width: '100%', marginTop: 24, padding: '14px 20px', fontSize: 16, fontWeight: 600, color: '#fff',
  background: F.ink, border: 'none', borderRadius: 6, cursor: 'pointer', fontFamily: 'inherit', boxSizing: 'border-box',
};
const link: React.CSSProperties = { color: F.ink, textDecorationThickness: 1, textUnderlineOffset: 3 };
