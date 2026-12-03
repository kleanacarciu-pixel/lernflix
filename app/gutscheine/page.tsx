'use client';
// =============================================================================
// 2Count-Gutscheine – Kleanas Verwaltung (/gutscheine)
//
// Termine mit freien Plätzen (und „ohne Gutschein vergeben"), alle Gutscheine
// mit Status, Käufer, Kind und Termin. Aktionen: als verkauft markieren,
// Verkauf zurücknehmen, Einlösung zurücksetzen (Umbuchung), neue Codes
// erzeugen. Dieselbe Anmeldung wie der Kalender.
// =============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react';
import Anmeldehinweis from '@/components/Anmeldehinweis';
import { ladeSitzung, rufeApi } from '@/components/sitzung';
import {
  GRUPPEN_TEXT, GUTSCHEIN_LINK_BASIS, GUTSCHEIN_STATUS_TEXT, datumLang, zeit,
  type Gutschein, type GutscheinStatus, type WorkshopTermin,
} from '@/lib/gutschein-kern';

const F = {
  ink: '#0F172A', soft: '#475569', muted: '#94A3B8', line: '#E2E8F0',
  blue: '#1769FF', bg: '#fffdf8', weiss: '#fff', warn: '#a12a2a', gut: '#127a5c', gelb: '#fff3d6',
};
const API = '/api/gutschein';

type Termin = WorkshopTermin & { eingeloest: number; frei: number };
type Filter = 'alle' | GutscheinStatus;

const datumKurz = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '–');

export default function Gutscheine() {
  const [zugang, setZugang] = useState<'pruefen' | 'ja' | 'nein'>('pruefen');
  const [abgemeldet, setAbgemeldet] = useState(false);

  const [gutscheine, setGutscheine] = useState<Gutschein[]>([]);
  const [termine, setTermine] = useState<Termin[]>([]);
  const [heute, setHeute] = useState('');
  const [fehler, setFehler] = useState('');
  const [meldung, setMeldung] = useState('');

  const [filter, setFilter] = useState<Filter>('alle');
  const [suche, setSuche] = useState('');
  const [verkaufCode, setVerkaufCode] = useState<string | null>(null);
  const [kaeufer, setKaeufer] = useState('');
  const [bezahltAm, setBezahltAm] = useState('');
  const [anzahl, setAnzahl] = useState('10');
  const [neueCodes, setNeueCodes] = useState<string[]>([]);

  const abmelden = useCallback(() => { setAbgemeldet(true); setZugang('nein'); }, []);

  const laden = useCallback(async () => {
    // Nie eingeloggt: gleich den Anmeldehinweis zeigen (nicht „abgelaufen")
    if (!ladeSitzung()?.token) { setZugang('nein'); return; }
    try {
      const d = await rufeApi(API, 'liste', {}, abmelden);
      setGutscheine(d.gutscheine as Gutschein[]);
      setTermine(d.termine as Termin[]);
      setHeute(String(d.heute || ''));
      setFehler('');
      setZugang('ja');
    } catch (e) {
      const m = (e as Error).message;
      if (/einloggen|Nur Kleana|Kein Zugang/.test(m)) { setZugang('nein'); return; }
      setFehler(m);
    }
  }, [abmelden]);

  useEffect(() => { laden(); }, [laden]);

  const terminVon = useMemo(() => new Map(termine.map((t) => [t.id, t])), [termine]);
  const anzahlen = useMemo(() => {
    const z = { frei: 0, verkauft: 0, eingeloest: 0 };
    for (const g of gutscheine) z[g.status]++;
    return z;
  }, [gutscheine]);

  const sichtbar = useMemo(() => {
    const s = suche.trim().toLowerCase();
    return gutscheine.filter((g) => {
      if (filter !== 'alle' && g.status !== filter) return false;
      if (!s) return true;
      return [g.code, g.kaeufer_name, g.kind_vorname, g.kind_nachname, g.eltern_name, g.eltern_email]
        .some((x) => (x || '').toLowerCase().includes(s));
    });
  }, [gutscheine, filter, suche]);

  async function aktion(name: string, params: Record<string, unknown>, erfolg: string) {
    setFehler(''); setMeldung('');
    try {
      await rufeApi(API, name, params, abmelden);
      setMeldung(erfolg);
      await laden();
      return true;
    } catch (e) { setFehler((e as Error).message); return false; }
  }

  function verkaufOeffnen(code: string) {
    setVerkaufCode(code); setKaeufer(''); setBezahltAm(heute);
  }

  async function verkaufen(e: React.FormEvent) {
    e.preventDefault();
    if (!verkaufCode) return;
    if (await aktion('verkaufen', { code: verkaufCode, kaeuferName: kaeufer, bezahltAm }, `${verkaufCode} ist als verkauft markiert und jetzt einlösbar.`)) {
      setVerkaufCode(null);
    }
  }

  async function verkaufZuruecknehmen(g: Gutschein) {
    if (!window.confirm(`Verkauf von ${g.code} zurücknehmen? Der Gutschein ist danach wieder „frei" und nicht mehr einlösbar.`)) return;
    await aktion('verkaufZuruecknehmen', { code: g.code }, `${g.code} ist wieder frei.`);
  }

  async function zuruecksetzen(g: Gutschein) {
    const t = g.termin_id ? terminVon.get(g.termin_id) : undefined;
    if (!window.confirm(
      `Einlösung von ${g.code} zurücksetzen?\n\n`
      + `${g.kind_vorname} ${g.kind_nachname}${t ? `, ${t.titel} am ${datumLang(t.datum)}` : ''}\n\n`
      + `Der Platz wird frei, die Angaben zu Kind und Eltern werden gelöscht und der Gutschein ist wieder einlösbar `
      + `(die Familie meldet sich über denselben Link neu an).`,
    )) return;
    await aktion('zuruecksetzen', { code: g.code }, `Einlösung von ${g.code} zurückgesetzt. Der Gutschein ist wieder einlösbar.`);
  }

  async function terminSpeichern(t: Termin, maxPlaetze: number, belegtManuell: number) {
    await aktion('terminSpeichern', { id: t.id, maxPlaetze, belegtManuell }, `${t.titel} (${datumKurz(t.datum)}) gespeichert.`);
  }

  async function codesErzeugen() {
    const n = Number(anzahl);
    if (!window.confirm(`${n} neue Gutschein-Codes erzeugen? Sie werden mit Status „frei" angelegt.`)) return;
    setFehler(''); setMeldung('');
    try {
      const d = await rufeApi(API, 'codesErzeugen', { anzahl: n }, abmelden);
      const codes = d.codes as string[];
      setNeueCodes(codes);
      setMeldung(`${codes.length} neue Codes angelegt.`);
      await laden();
    } catch (e) { setFehler((e as Error).message); }
  }

  async function linkKopieren(code: string) {
    const url = GUTSCHEIN_LINK_BASIS + code;
    try { await navigator.clipboard.writeText(url); setMeldung(`Link kopiert: ${url}`); }
    catch { window.prompt('Link zum Kopieren:', url); }
  }

  if (zugang === 'pruefen') {
    return (
      <main style={huelle}><div style={rahmen}>
        <p style={{ color: F.soft }}>{fehler ? '' : 'Anmeldung wird geprüft …'}</p>
        {fehler && <div style={{ ...box, background: '#fde8e8', color: F.warn }}>{fehler}</div>}
        {fehler && <button style={knopf} onClick={() => { setFehler(''); laden(); }}>Noch einmal versuchen</button>}
      </div></main>
    );
  }
  if (zugang === 'nein') {
    return (
      <main style={huelle}><div style={rahmen}>
        <div style={karte}><h1 style={h1}>Gutscheine</h1><Anmeldehinweis abgelaufen={abgemeldet} /></div>
      </div></main>
    );
  }

  return (
    <main style={huelle}>
      <div style={rahmen}>
        <p style={{ margin: 0 }}><a href="/admin" style={{ color: F.soft }}>← Übersicht</a></p>
        <h1 style={h1}>Gutscheine (2Count)</h1>
        <p style={{ color: F.soft, marginTop: 0 }}>
          Nur Gutscheine mit Status „verkauft“ lassen sich einlösen. Link auf dem Gutschein: {GUTSCHEIN_LINK_BASIS}CODE
        </p>

        {fehler && <div style={{ ...box, background: '#fde8e8', color: F.warn }}>{fehler}</div>}
        {meldung && <div style={{ ...box, background: '#e6f6f1', color: F.gut }}>{meldung}</div>}

        {/* ---------------- Termine ---------------- */}
        <div style={{ ...karte, padding: 0, overflowX: 'auto' }}>
          <h2 style={{ ...h2, padding: '16px 18px 0' }}>Workshop-Termine</h2>
          <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 760, fontSize: 14 }}>
            <thead>
              <tr style={{ background: '#f8fafc', textAlign: 'left' }}>
                {['Datum', 'Gruppe', 'Titel', 'Plätze', 'Ohne Gutschein vergeben', 'Gutscheine', 'Frei', ''].map((t) => <th key={t} style={th}>{t}</th>)}
              </tr>
            </thead>
            <tbody>
              {termine.length === 0 && <tr><td colSpan={8} style={{ ...td, color: F.soft, padding: 18 }}>Noch keine Termine angelegt.</td></tr>}
              {termine.map((t) => (
                <TerminZeile key={`${t.id}:${t.max_plaetze}:${t.belegt_manuell}`} t={t} vorbei={!!heute && t.datum < heute} speichern={terminSpeichern} />
              ))}
            </tbody>
          </table>
        </div>

        {/* ---------------- Gutscheine ---------------- */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 10, margin: '16px 0' }}>
          <Kennzahl wert={String(gutscheine.length)} text="Gutscheine gesamt" />
          <Kennzahl wert={String(anzahlen.frei)} text="frei (nicht verkauft)" />
          <Kennzahl wert={String(anzahlen.verkauft)} text="verkauft, noch offen" />
          <Kennzahl wert={String(anzahlen.eingeloest)} text="eingelöst" />
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '14px 0' }}>
          <select style={{ ...ein, width: 'auto' }} value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
            <option value="alle">Alle Status</option>
            <option value="frei">frei</option>
            <option value="verkauft">verkauft</option>
            <option value="eingeloest">eingelöst</option>
          </select>
          <input style={{ ...ein, width: 260 }} placeholder="Suchen: Code, Name, E-Mail …" value={suche} onChange={(e) => setSuche(e.target.value)} />
          <button style={knopfHell} onClick={laden}>Aktualisieren</button>
        </div>

        {verkaufCode && (
          <form onSubmit={verkaufen} style={{ ...karte, borderColor: '#9ad9c6', background: '#f2fbf8' }}>
            <h2 style={{ ...h2, fontSize: 16 }}>{verkaufCode} als verkauft markieren</h2>
            <div style={raster}>
              <Feld label="Käufer *"><input style={ein} value={kaeufer} onChange={(e) => setKaeufer(e.target.value)} required autoFocus /></Feld>
              <Feld label="Bezahlt am *"><input style={ein} type="date" value={bezahltAm} onChange={(e) => setBezahltAm(e.target.value)} required /></Feld>
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
              <button type="submit" style={{ ...knopf, background: F.gut }}>Als verkauft markieren</button>
              <button type="button" style={knopfHell} onClick={() => setVerkaufCode(null)}>Abbrechen</button>
            </div>
          </form>
        )}

        <div style={{ ...karte, padding: 0, overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 1000, fontSize: 14 }}>
            <thead>
              <tr style={{ background: '#f8fafc', textAlign: 'left' }}>
                {['Code', 'Status', 'Käufer', 'Bezahlt am', 'Kind', 'Termin', 'Eltern', ''].map((t) => <th key={t} style={th}>{t}</th>)}
              </tr>
            </thead>
            <tbody>
              {sichtbar.length === 0 && <tr><td colSpan={8} style={{ ...td, color: F.soft, padding: 18 }}>Keine Gutscheine gefunden.</td></tr>}
              {sichtbar.map((g) => {
                const t = g.termin_id ? terminVon.get(g.termin_id) : undefined;
                return (
                  <tr key={g.code} style={{ borderTop: `1px solid ${F.line}` }}>
                    <td style={{ ...td, fontFamily: 'ui-monospace, Menlo, monospace', whiteSpace: 'nowrap' }}>{g.code}</td>
                    <td style={td}>
                      <span style={{ ...plakette, ...(g.status === 'eingeloest' ? { background: '#e6f6f1', color: F.gut } : g.status === 'verkauft' ? { background: F.gelb, color: '#8a5a00' } : {}) }}>
                        {GUTSCHEIN_STATUS_TEXT[g.status]}
                      </span>
                      {g.eingeloest_am && <div style={{ color: F.muted, fontSize: 12, marginTop: 4 }}>am {datumKurz(g.eingeloest_am)}</div>}
                    </td>
                    <td style={td}>{g.kaeufer_name || '–'}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{datumKurz(g.bezahlt_am)}</td>
                    <td style={td}>{g.kind_vorname ? <><b>{g.kind_vorname} {g.kind_nachname}</b><div style={{ color: F.muted, fontSize: 12 }}>{g.kind_alter} Jahre</div></> : '–'}</td>
                    <td style={td}>{t ? <>{t.titel}<div style={{ color: F.muted, fontSize: 12 }}>{datumKurz(t.datum)} · {t.gruppe === 'kids' ? 'Kids' : 'Teens'}</div></> : '–'}</td>
                    <td style={td}>
                      {g.eltern_name ? (
                        <>
                          {g.eltern_name}
                          <div style={{ fontSize: 12 }}><a href={`mailto:${g.eltern_email}`} style={{ color: F.blue }}>{g.eltern_email}</a></div>
                          <div style={{ fontSize: 12 }}><a href={`tel:${g.eltern_telefon}`} style={{ color: F.blue }}>{g.eltern_telefon}</a></div>
                        </>
                      ) : '–'}
                    </td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                      {g.status === 'frei' && <button style={{ ...knopfKlein, background: F.gut, color: '#fff', border: 'none' }} onClick={() => verkaufOeffnen(g.code)}>Als verkauft markieren</button>}
                      {g.status === 'verkauft' && <button style={knopfKlein} onClick={() => verkaufZuruecknehmen(g)}>Verkauf zurücknehmen</button>}
                      {g.status === 'eingeloest' && <button style={{ ...knopfKlein, color: F.warn }} onClick={() => zuruecksetzen(g)}>Einlösung zurücksetzen</button>}
                      <button style={{ ...knopfKlein, marginLeft: 6 }} onClick={() => linkKopieren(g.code)}>Link</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* ---------------- Neue Codes ---------------- */}
        <div style={karte}>
          <h2 style={h2}>Neue Gutschein-Codes erzeugen</h2>
          <p style={{ color: F.soft, fontSize: 14, marginTop: 0 }}>
            Format 2C-XXXX-XXX, nur gut unterscheidbare Zeichen. Neue Codes starten mit Status „frei“.
          </p>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <input style={{ ...ein, width: 100 }} type="number" min={1} max={200} value={anzahl} onChange={(e) => setAnzahl(e.target.value)} />
            <button style={knopf} onClick={codesErzeugen}>Codes erzeugen</button>
          </div>
          {neueCodes.length > 0 && (
            <>
              <p style={{ fontSize: 14, color: F.soft, margin: '14px 0 6px' }}>Neue Links für die QR-Codes (zum Kopieren):</p>
              <textarea readOnly value={neueCodes.map((c) => GUTSCHEIN_LINK_BASIS + c).join('\n')}
                style={{ ...ein, fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 13, minHeight: 160 }}
                onFocus={(e) => e.currentTarget.select()} />
            </>
          )}
        </div>
      </div>
    </main>
  );
}

function TerminZeile({ t, vorbei, speichern }: {
  t: Termin; vorbei: boolean; speichern: (t: Termin, max: number, manuell: number) => void;
}) {
  const [max, setMax] = useState(String(t.max_plaetze));
  const [manuell, setManuell] = useState(String(t.belegt_manuell));
  const geaendert = max !== String(t.max_plaetze) || manuell !== String(t.belegt_manuell);
  return (
    <tr style={{ borderTop: `1px solid ${F.line}`, opacity: vorbei ? 0.55 : 1 }}>
      <td style={{ ...td, whiteSpace: 'nowrap' }}>{datumLang(t.datum)}<div style={{ color: F.muted, fontSize: 12 }}>{zeit(t.beginn)} bis {zeit(t.ende)} Uhr{vorbei ? ' · vorbei' : ''}</div></td>
      <td style={td}>{GRUPPEN_TEXT[t.gruppe]}</td>
      <td style={td}>{t.titel}</td>
      <td style={td}><input style={{ ...ein, width: 70, minHeight: 0, padding: '6px 8px' }} type="number" min={0} max={100} value={max} onChange={(e) => setMax(e.target.value)} /></td>
      <td style={td}><input style={{ ...ein, width: 70, minHeight: 0, padding: '6px 8px' }} type="number" min={0} max={100} value={manuell} onChange={(e) => setManuell(e.target.value)} /></td>
      <td style={td}>{t.eingeloest}</td>
      <td style={td}><b style={{ color: t.frei > 0 ? F.gut : F.warn }}>{t.frei}</b></td>
      <td style={td}>{geaendert && <button style={{ ...knopfKlein, background: F.blue, color: '#fff', border: 'none' }} onClick={() => speichern(t, Number(max), Number(manuell))}>Speichern</button>}</td>
    </tr>
  );
}

function Kennzahl({ wert, text }: { wert: string; text: string }) {
  return (
    <div style={{ background: F.weiss, border: `1px solid ${F.line}`, borderRadius: 14, padding: '12px 14px' }}>
      <div style={{ fontSize: 22, fontWeight: 800 }}>{wert}</div>
      <div style={{ color: F.soft, fontSize: 13 }}>{text}</div>
    </div>
  );
}

function Feld({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'block' }}>
      <span style={{ display: 'block', fontWeight: 600, fontSize: 14, marginBottom: 4 }}>{label}</span>
      {children}
    </label>
  );
}

const huelle: React.CSSProperties = {
  minHeight: '100vh', background: F.bg, color: F.ink,
  fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, sans-serif', padding: '24px 0 60px',
};
const rahmen: React.CSSProperties = { maxWidth: 1100, margin: '0 auto', padding: '0 16px' };
const karte: React.CSSProperties = { background: F.weiss, border: `1px solid ${F.line}`, borderRadius: 16, padding: '16px 18px', margin: '14px 0' };
const box: React.CSSProperties = { borderRadius: 10, padding: '10px 14px', margin: '12px 0', fontSize: 15 };
const h1: React.CSSProperties = { fontSize: 28, fontWeight: 800, margin: '8px 0 4px' };
const h2: React.CSSProperties = { fontSize: 19, fontWeight: 700, margin: '0 0 10px' };
const raster: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 };
const ein: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', fontSize: 16, padding: '10px 10px', minHeight: 44,
  border: '1px solid #cbd5e1', borderRadius: 9, background: F.weiss, color: F.ink, fontFamily: 'inherit',
};
const knopf: React.CSSProperties = {
  background: F.blue, color: '#fff', border: 'none', borderRadius: 9, padding: '10px 16px',
  fontWeight: 600, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit',
};
const knopfHell: React.CSSProperties = {
  background: F.weiss, color: F.ink, border: `1px solid ${F.line}`, borderRadius: 9, padding: '10px 14px',
  fontWeight: 600, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-block',
};
const knopfKlein: React.CSSProperties = {
  background: F.weiss, color: F.ink, border: `1px solid ${F.line}`, borderRadius: 8, padding: '6px 10px',
  fontWeight: 600, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
};
const plakette: React.CSSProperties = { display: 'inline-block', fontSize: 12, fontWeight: 700, padding: '3px 9px', borderRadius: 999, background: '#eef2f7', color: F.soft };
const th: React.CSSProperties = { padding: '10px 10px', fontWeight: 700, fontSize: 13, color: F.soft, whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '8px 10px', verticalAlign: 'top' };
