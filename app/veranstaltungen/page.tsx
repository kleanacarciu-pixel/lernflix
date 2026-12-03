'use client';
// =============================================================================
// Info-Abende – Kleanas Verwaltung (/veranstaltungen)
//
// Übersicht aller Abende → anlegen, bearbeiten, kopieren, veröffentlichen.
// Pro Abend: Auswertung, Nachrücken von der Warteliste, Teilnehmerliste mit
// Häkchen und Notiz, Eintragen von Hand und CSV-Export.
// Dieselbe Anmeldung wie der Kalender.
// =============================================================================
import { useCallback, useEffect, useState } from 'react';
import Anmeldehinweis from '@/components/Anmeldehinweis';
import { ladeSitzung, rufeApi } from '@/components/sitzung';
import {
  QUELLEN, STATUS_TEXT, ANMELDE_STATUS, ANMELDE_STATUS_TEXT, auswerten, warteliste, whatsappLink, csvExport,
  datumLang, uhrzeitText, zeit, slugAus, type Veranstaltung, type Anmeldung, type VeranstaltungStatus,
} from '@/lib/veranstaltung-kern';

const F = {
  ink: '#0F172A', soft: '#475569', muted: '#94A3B8', line: '#E2E8F0',
  blue: '#1769FF', teal: '#2BB3C0', bg: '#fffdf8', weiss: '#fff',
  warn: '#a12a2a', gut: '#127a5c', gelb: '#fff3d6',
};

type ListenEintrag = Veranstaltung & { angemeldet: number; warteliste: number };
type Entwurf = {
  slug: string; titel: string; untertitel: string; datum: string; beginn: string; ende: string;
  einlass: string; ort: string; max_plaetze: string; status: VeranstaltungStatus;
};

const API = '/api/veranstaltungen';
const LEER: Entwurf = {
  slug: '', titel: '', untertitel: '', datum: '', beginn: '19:00', ende: '20:15', einlass: '18:45',
  ort: 'Stefan-George-Ring 24, 81929 München, Konferenzraum', max_plaetze: '12', status: 'entwurf',
};

function alsEntwurf(v: Veranstaltung): Entwurf {
  return {
    slug: v.slug, titel: v.titel, untertitel: v.untertitel || '', datum: v.datum,
    beginn: zeit(v.beginn), ende: zeit(v.ende), einlass: zeit(v.einlass), ort: v.ort,
    max_plaetze: String(v.max_plaetze), status: v.status,
  };
}

export default function Veranstaltungen() {
  // Zugang: Erst wenn der SERVER die Admin-Anmeldung bestätigt hat, wird die
  // Verwaltung angezeigt. Vorher (und ohne Login) erscheint nichts davon –
  // auch nicht kurz beim Laden der Seite.
  const [zugang, setZugang] = useState<'pruefen' | 'ja' | 'nein'>('pruefen');
  const [abgemeldet, setAbgemeldet] = useState(false);

  const [liste, setListe] = useState<ListenEintrag[]>([]);
  const [site, setSite] = useState('');
  const [fehler, setFehler] = useState('');
  const [meldung, setMeldung] = useState('');

  const [bearbeiteId, setBearbeiteId] = useState<string | null>(null); // '' = neu
  const [entwurf, setEntwurf] = useState<Entwurf>(LEER);
  const [speichert, setSpeichert] = useState(false);

  const [offenId, setOffenId] = useState<string | null>(null);

  const abmelden = useCallback(() => { setAbgemeldet(true); setZugang('nein'); }, []);

  const laden = useCallback(async () => {
    try {
      const d = await rufeApi(API, 'liste', {}, abmelden);
      setListe(d.veranstaltungen as ListenEintrag[]);
      setSite(String(d.site || window.location.origin));
      setFehler('');
      setZugang('ja');
    } catch (e) {
      const meldung = (e as Error).message;
      // Kein Admin oder nicht eingeloggt: Verwaltung bleibt verborgen.
      if (/einloggen|Nur Kleana|Kein Zugang/.test(meldung)) { setZugang('nein'); return; }
      setFehler(meldung);
    }
  }, [abmelden]);

  useEffect(() => {
    const s = ladeSitzung();
    if (!s?.token) { setZugang('nein'); return; }
    laden();
    const id = new URLSearchParams(window.location.search).get('id');
    if (id) setOffenId(id);
  }, [laden]);

  function oeffne(id: string | null) {
    setOffenId(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('id', id); else url.searchParams.delete('id');
    window.history.replaceState(null, '', url.toString());
    window.scrollTo({ top: 0 });
    if (!id) laden();
  }

  function neu() { setEntwurf(LEER); setBearbeiteId(''); setMeldung(''); }
  function bearbeite(v: Veranstaltung) { setEntwurf(alsEntwurf(v)); setBearbeiteId(v.id); setMeldung(''); }
  function kopiere(v: Veranstaltung) {
    setEntwurf({ ...alsEntwurf(v), datum: '', slug: '', status: 'entwurf' });
    setBearbeiteId('');
    setMeldung('Kopie angelegt: Bitte das neue Datum eintragen und speichern.');
  }

  async function speichern(e: React.FormEvent) {
    e.preventDefault();
    setSpeichert(true); setFehler('');
    try {
      const slug = entwurf.slug || slugAus(`${entwurf.titel.split(':')[0]} ${entwurf.datum}`);
      await rufeApi(API, 'speichern', {
        id: bearbeiteId || undefined,
        veranstaltung: { ...entwurf, slug, max_plaetze: Number(entwurf.max_plaetze) },
      }, abmelden);
      setBearbeiteId(null);
      setMeldung('Gespeichert.');
      await laden();
    } catch (err) { setFehler((err as Error).message); }
    finally { setSpeichert(false); }
  }

  async function statusSetzen(v: Veranstaltung, status: VeranstaltungStatus) {
    try {
      await rufeApi(API, 'speichern', { id: v.id, veranstaltung: { ...alsEntwurf(v), status, max_plaetze: v.max_plaetze } }, abmelden);
      setMeldung(status === 'veroeffentlicht' ? 'Veröffentlicht – der Link funktioniert jetzt für alle.' : `Status: ${STATUS_TEXT[status]}.`);
      await laden();
    } catch (err) { setFehler((err as Error).message); }
  }

  async function loeschen(v: ListenEintrag) {
    // Den ganzen Abend zu löschen ist endgültig – deshalb muss das Wort
    // „löschen" eingetippt werden (ein Klick allein reicht nicht).
    const anzahl = v.angemeldet + v.warteliste;
    const eingabe = window.prompt(
      `Achtung: Damit wird der GANZE Abend „${v.titel}" gelöscht`
      + (anzahl ? `, mit allen ${anzahl} Anmeldungen` : '')
      + `. Das lässt sich nicht rückgängig machen.\n\n`
      + `(Eine einzelne Anmeldung löschst du unter „Teilnehmer" mit dem ✕.)\n\n`
      + `Zum Bestätigen bitte das Wort löschen eintippen:`,
    );
    if ((eingabe || '').trim().toLowerCase() !== 'löschen') return;
    try {
      await rufeApi(API, 'loeschen', { id: v.id, mitAnmeldungen: true }, abmelden);
      setMeldung('Gelöscht.');
      await laden();
    } catch (err) { setFehler((err as Error).message); }
  }

  async function linkKopieren(slug: string) {
    const url = `${site}/abend/${slug}`;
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
        <div style={karte}><h1 style={h1}>Info-Abende</h1><Anmeldehinweis abgelaufen={abgemeldet} /></div>
      </div></main>
    );
  }

  if (offenId) {
    return (
      <main style={huelle}><div style={rahmen}>
        <Detail id={offenId} site={site} zurueck={() => oeffne(null)} abmelden={abmelden} />
      </div></main>
    );
  }

  return (
    <main style={huelle}>
      <div style={rahmen}>
        <p style={{ margin: 0 }}><a href="/admin" style={{ color: F.soft }}>← Übersicht</a></p>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h1 style={h1}>Info-Abende</h1>
          {bearbeiteId === null && <button style={knopf} onClick={neu}>+ Neue Veranstaltung</button>}
        </div>

        {fehler && <div style={{ ...box, background: '#fde8e8', color: F.warn }}>{fehler}</div>}
        {meldung && <div style={{ ...box, background: '#e6f6f1', color: F.gut }}>{meldung}</div>}

        {bearbeiteId !== null && (
          <form onSubmit={speichern} style={karte}>
            <h2 style={h2}>{bearbeiteId ? 'Veranstaltung bearbeiten' : 'Neue Veranstaltung'}</h2>
            <div style={raster}>
              <Feld label="Titel *" breit><input style={ein} value={entwurf.titel} onChange={(e) => setEntwurf({ ...entwurf, titel: e.target.value })} required /></Feld>
              <Feld label="Untertitel / Zielgruppe" breit><input style={ein} value={entwurf.untertitel} onChange={(e) => setEntwurf({ ...entwurf, untertitel: e.target.value })} /></Feld>
              <Feld label="Datum *"><input style={ein} type="date" value={entwurf.datum} onChange={(e) => setEntwurf({ ...entwurf, datum: e.target.value })} required /></Feld>
              <Feld label="Einlass ab"><input style={ein} type="time" value={entwurf.einlass} onChange={(e) => setEntwurf({ ...entwurf, einlass: e.target.value })} /></Feld>
              <Feld label="Beginn *"><input style={ein} type="time" value={entwurf.beginn} onChange={(e) => setEntwurf({ ...entwurf, beginn: e.target.value })} required /></Feld>
              <Feld label="Ende"><input style={ein} type="time" value={entwurf.ende} onChange={(e) => setEntwurf({ ...entwurf, ende: e.target.value })} /></Feld>
              <Feld label="Ort *" breit><input style={ein} value={entwurf.ort} onChange={(e) => setEntwurf({ ...entwurf, ort: e.target.value })} required /></Feld>
              <Feld label="Maximale Plätze *"><input style={ein} type="number" min={0} max={500} value={entwurf.max_plaetze} onChange={(e) => setEntwurf({ ...entwurf, max_plaetze: e.target.value })} required /></Feld>
              <Feld label="Status">
                <select style={ein} value={entwurf.status} onChange={(e) => setEntwurf({ ...entwurf, status: e.target.value as VeranstaltungStatus })}>
                  <option value="entwurf">Entwurf (nur für dich sichtbar)</option>
                  <option value="veroeffentlicht">veröffentlicht (Anmeldung offen)</option>
                  <option value="beendet">beendet</option>
                </select>
              </Feld>
              <Feld label="Link-Name (leer lassen = automatisch)" breit>
                <input style={ein} value={entwurf.slug} placeholder="z. B. uebertritt-mathe-2027-03"
                  onChange={(e) => setEntwurf({ ...entwurf, slug: slugAus(e.target.value) })} />
                <span style={{ color: F.muted, fontSize: 13 }}>
                  Link: {site}/abend/{entwurf.slug || slugAus(`${entwurf.titel.split(':')[0]} ${entwurf.datum}`) || '…'}
                  {bearbeiteId && entwurf.status !== 'entwurf' ? ' – Achtung: Wenn du den Link-Namen änderst, funktioniert ein schon geteilter Link nicht mehr.' : ''}
                </span>
              </Feld>
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
              <button type="submit" style={knopf} disabled={speichert}>{speichert ? 'Speichert …' : 'Speichern'}</button>
              <button type="button" style={knopfHell} onClick={() => { setBearbeiteId(null); setFehler(''); }}>Abbrechen</button>
            </div>
          </form>
        )}

        {liste.length === 0 && !fehler && <div style={karte}><p style={{ margin: 0, color: F.soft }}>Noch keine Veranstaltung angelegt.</p></div>}

        {liste.map((v) => (
          <div key={v.id} style={karte}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <div>
                <span style={{ ...plakette, ...(v.status === 'veroeffentlicht' ? { background: '#e6f6f1', color: F.gut } : v.status === 'entwurf' ? { background: F.gelb, color: '#8a5a00' } : {}) }}>
                  {STATUS_TEXT[v.status]}
                </span>
                <h2 style={{ ...h2, margin: '8px 0 4px' }}>{v.titel}</h2>
                <div style={{ color: F.soft, fontSize: 14 }}>{datumLang(v.datum)} · {uhrzeitText(v)} · {v.ort}</div>
                <div style={{ marginTop: 6, fontSize: 14 }}>
                  <b>{v.angemeldet}</b> von {v.max_plaetze} Plätzen belegt{v.warteliste ? ` · ${v.warteliste} auf der Warteliste` : ''}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button style={knopf} onClick={() => oeffne(v.id)}>Teilnehmer</button>
              {v.status === 'entwurf' && <button style={{ ...knopf, background: F.gut }} onClick={() => statusSetzen(v, 'veroeffentlicht')}>Veröffentlichen</button>}
              {v.status === 'veroeffentlicht' && <button style={knopfHell} onClick={() => statusSetzen(v, 'beendet')}>Als beendet markieren</button>}
              <button style={knopfHell} onClick={() => linkKopieren(v.slug)}>Link kopieren</button>
              <a style={{ ...knopfHell, textDecoration: 'none' }} href={`/abend/${v.slug}`} target="_blank" rel="noopener">Seite ansehen</a>
              <button style={knopfHell} onClick={() => bearbeite(v)}>Bearbeiten</button>
              <button style={knopfHell} onClick={() => kopiere(v)}>Kopieren für nächsten Abend</button>
              <button style={{ ...knopfHell, color: F.warn }} onClick={() => loeschen(v)}>Ganzen Abend löschen</button>
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}

// =============================================================================
// Teilnehmer eines Abends
// =============================================================================
function Detail({ id, site, zurueck, abmelden }: { id: string; site: string; zurueck: () => void; abmelden: () => void }) {
  const [v, setV] = useState<Veranstaltung | null>(null);
  const [liste, setListe] = useState<Anmeldung[]>([]);
  const [fehler, setFehler] = useState('');
  const [meldung, setMeldung] = useState('');
  const [neuOffen, setNeuOffen] = useState(false);
  const [neu, setNeu] = useState({ name: '', klasse: '', schule: '', handy: '', quelle: 'WhatsApp', notiz: '' });

  const laden = useCallback(async () => {
    try {
      const d = await rufeApi(API, 'anmeldungen', { id }, abmelden);
      setV(d.veranstaltung as Veranstaltung);
      setListe(d.anmeldungen as Anmeldung[]);
      setFehler('');
    } catch (e) { setFehler((e as Error).message); }
  }, [id, abmelden]);

  useEffect(() => { laden(); }, [laden]);

  async function aendern(a: Anmeldung, felder: Partial<Anmeldung>) {
    // sofort anzeigen, dann speichern
    setListe((l) => l.map((x) => (x.id === a.id ? { ...x, ...felder } : x)));
    try { await rufeApi(API, 'aendern', { anmeldungId: a.id, felder }, abmelden); }
    catch (e) { setFehler((e as Error).message); laden(); }
  }

  async function nachruecken(a: Anmeldung) {
    const frei = v ? v.max_plaetze - liste.filter((x) => x.status === 'angemeldet').length : 0;
    if (frei <= 0 && !window.confirm('Eigentlich ist kein Platz frei. Trotzdem nachrücken lassen (dann ist der Abend überbucht)?')) return;
    await aendern(a, { status: 'angemeldet' });
    setMeldung(`${a.name} ist nachgerückt. Denk daran, kurz per WhatsApp Bescheid zu geben.`);
  }

  async function loeschen(a: Anmeldung) {
    if (!window.confirm(`Anmeldung von ${a.name} endgültig löschen? (Für echte Absagen lieber den Status „abgesagt" wählen.)`)) return;
    try { await rufeApi(API, 'anmeldungLoeschen', { anmeldungId: a.id }, abmelden); await laden(); }
    catch (e) { setFehler((e as Error).message); }
  }

  async function hinzufuegen(e: React.FormEvent) {
    e.preventDefault();
    try {
      const d = await rufeApi(API, 'hinzufuegen', { id, ...neu, klasse: neu.klasse ? Number(neu.klasse) : '' }, abmelden);
      setMeldung(d.schonAngemeldet
        ? 'Diese Handynummer ist schon angemeldet – es wurde nichts doppelt eingetragen.'
        : d.status === 'warteliste' ? `${neu.name} steht auf der Warteliste (Platz ${d.wartelistenPlatz}), weil alle Plätze belegt sind.` : `${neu.name} ist angemeldet.`);
      setNeu({ name: '', klasse: '', schule: '', handy: '', quelle: 'WhatsApp', notiz: '' });
      setNeuOffen(false);
      await laden();
    } catch (err) { setFehler((err as Error).message); }
  }

  function csv() {
    if (!v) return;
    const blob = new Blob([csvExport(liste)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${v.slug}-teilnehmer.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  if (!v) {
    return (
      <>
        <p><button style={zurueckKnopf} onClick={zurueck}>← Alle Info-Abende</button></p>
        {fehler ? <div style={{ ...box, background: '#fde8e8', color: F.warn }}>{fehler}</div> : <p style={{ color: F.soft }}>Lädt …</p>}
      </>
    );
  }

  const aw = auswerten(liste, v.max_plaetze);
  const naechste = warteliste(liste);
  const maxQuelle = Math.max(1, ...aw.quellen.map((q) => q.anzahl));

  return (
    <>
      <p style={{ margin: 0 }}><button style={zurueckKnopf} onClick={zurueck}>← Alle Info-Abende</button></p>
      <h1 style={{ ...h1, fontSize: 24 }}>{v.titel}</h1>
      <div style={{ color: F.soft }}>{datumLang(v.datum)} · {uhrzeitText(v)} · {STATUS_TEXT[v.status]}</div>
      <div style={{ color: F.soft, fontSize: 14, marginTop: 4 }}>
        Link: <a href={`/abend/${v.slug}`} target="_blank" rel="noopener" style={{ color: F.blue }}>{site}/abend/{v.slug}</a>
      </div>

      {fehler && <div style={{ ...box, background: '#fde8e8', color: F.warn }}>{fehler}</div>}
      {meldung && <div style={{ ...box, background: '#e6f6f1', color: F.gut }}>{meldung}</div>}

      {/* Auswertung */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 10, margin: '16px 0' }}>
        <Kennzahl wert={`${aw.angemeldet} / ${v.max_plaetze}`} text="Anmeldungen" />
        <Kennzahl wert={String(aw.warteliste)} text="Warteliste" />
        <Kennzahl wert={String(aw.erschienen)} text="erschienen" />
        <Kennzahl wert={String(aw.probestunden)} text="Probestunden gebucht" />
        <Kennzahl wert={String(aw.abgesagt)} text="abgesagt" />
      </div>
      {aw.quellen.length > 0 && (
        <div style={karte}>
          <h2 style={{ ...h2, fontSize: 16 }}>Woher erfahren?</h2>
          {aw.quellen.map((q) => (
            <div key={q.quelle} style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '6px 0', fontSize: 14 }}>
              <span style={{ width: 150, flex: '0 0 auto' }}>{q.quelle}</span>
              <span style={{ height: 14, borderRadius: 4, background: F.teal, width: `${(q.anzahl / maxQuelle) * 60}%`, minWidth: 4 }} />
              <b>{q.anzahl}</b>
            </div>
          ))}
        </div>
      )}

      {/* Nachrücken */}
      {naechste.length > 0 && (
        <div style={{ ...karte, background: aw.frei > 0 ? '#f2fbf8' : F.weiss, borderColor: aw.frei > 0 ? '#9ad9c6' : F.line }}>
          <h2 style={{ ...h2, fontSize: 16 }}>
            {aw.frei > 0 ? `${aw.frei} ${aw.frei === 1 ? 'Platz' : 'Plätze'} frei – als Nächstes rückt nach:` : 'Warteliste (Reihenfolge zum Nachrücken)'}
          </h2>
          {naechste.map((a, i) => (
            <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '6px 0', borderTop: i ? `1px solid ${F.line}` : 'none' }}>
              <b style={{ width: 24 }}>{i + 1}.</b>
              <span style={{ flex: 1, minWidth: 140 }}>{a.name}{a.klasse ? ` · Kl. ${a.klasse}` : ''}</span>
              <a href={whatsappLink(a.handy)} target="_blank" rel="noopener" style={waLink}>WhatsApp</a>
              <button style={{ ...knopf, padding: '7px 12px', fontSize: 14, ...(i === 0 && aw.frei > 0 ? {} : { background: F.soft }) }} onClick={() => nachruecken(a)}>Nachrücken</button>
            </div>
          ))}
        </div>
      )}

      {/* Werkzeuge */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '14px 0' }}>
        <button style={knopf} onClick={() => setNeuOffen(!neuOffen)}>+ Anmeldung von Hand</button>
        <button style={knopfHell} onClick={csv} disabled={!liste.length}>Als CSV exportieren</button>
        <button style={knopfHell} onClick={laden}>Aktualisieren</button>
      </div>

      {neuOffen && (
        <form onSubmit={hinzufuegen} style={karte}>
          <h2 style={{ ...h2, fontSize: 16 }}>Anmeldung von Hand eintragen</h2>
          <p style={{ color: F.soft, fontSize: 14, marginTop: 0 }}>Für Eltern, die per WhatsApp zusagen. Sind alle Plätze belegt, kommt die Person automatisch auf die Warteliste.</p>
          <div style={raster}>
            <Feld label="Name *"><input style={ein} value={neu.name} onChange={(e) => setNeu({ ...neu, name: e.target.value })} required /></Feld>
            <Feld label="Handy *"><input style={ein} type="tel" value={neu.handy} onChange={(e) => setNeu({ ...neu, handy: e.target.value })} required /></Feld>
            <Feld label="Klasse">
              <select style={ein} value={neu.klasse} onChange={(e) => setNeu({ ...neu, klasse: e.target.value })}>
                <option value="">–</option>
                {Array.from({ length: 13 }, (_, i) => i + 1).map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            </Feld>
            <Feld label="Schule"><input style={ein} value={neu.schule} onChange={(e) => setNeu({ ...neu, schule: e.target.value })} /></Feld>
            <Feld label="Woher erfahren">
              <select style={ein} value={neu.quelle} onChange={(e) => setNeu({ ...neu, quelle: e.target.value })}>
                <option value="">keine Angabe</option>
                {QUELLEN.map((q) => <option key={q} value={q}>{q}</option>)}
              </select>
            </Feld>
            <Feld label="Notiz"><input style={ein} value={neu.notiz} onChange={(e) => setNeu({ ...neu, notiz: e.target.value })} /></Feld>
          </div>
          <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
            <button type="submit" style={knopf}>Eintragen</button>
            <button type="button" style={knopfHell} onClick={() => setNeuOffen(false)}>Abbrechen</button>
          </div>
        </form>
      )}

      {/* Tabelle */}
      <div style={{ ...karte, padding: 0, overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 980, fontSize: 14 }}>
          <thead>
            <tr style={{ background: '#f8fafc', textAlign: 'left' }}>
              {['Nr.', 'Name', 'Klasse', 'Schule', 'Handy', 'Woher erfahren', 'Status', 'War da', 'Probestunde gebucht', 'Notiz', ''].map((t) => (
                <th key={t} style={th}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {liste.length === 0 && (
              <tr><td colSpan={11} style={{ ...td, color: F.soft, padding: 18 }}>Noch keine Anmeldungen.</td></tr>
            )}
            {liste.map((a, i) => (
              <tr key={a.id} style={{ borderTop: `1px solid ${F.line}`, opacity: a.status === 'abgesagt' ? 0.55 : 1 }}>
                <td style={td}>{i + 1}</td>
                <td style={td}>
                  <b>{a.name}</b>
                  {a.herkunft === 'admin' && <div style={{ color: F.muted, fontSize: 12 }}>von Hand</div>}
                  {a.email && <div style={{ color: F.muted, fontSize: 12 }}>{a.email}</div>}
                </td>
                <td style={td}>{a.klasse ?? '–'}</td>
                <td style={td}>{a.schule || '–'}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>
                  {a.handy}<br />
                  <a href={whatsappLink(a.handy)} target="_blank" rel="noopener" style={waLink}>WhatsApp öffnen</a>
                </td>
                <td style={td}>{a.quelle || '–'}</td>
                <td style={td}>
                  <select value={a.status} onChange={(e) => aendern(a, { status: e.target.value as Anmeldung['status'] })}
                    style={{ ...ein, padding: '6px 8px', minHeight: 0, fontSize: 14, width: 'auto' }}>
                    {ANMELDE_STATUS.map((s) => <option key={s} value={s}>{ANMELDE_STATUS_TEXT[s]}</option>)}
                  </select>
                </td>
                <td style={{ ...td, textAlign: 'center' }}>
                  <input type="checkbox" checked={a.war_da} onChange={(e) => aendern(a, { war_da: e.target.checked })} style={haken} aria-label="War da" />
                </td>
                <td style={{ ...td, textAlign: 'center' }}>
                  <input type="checkbox" checked={a.probestunde} onChange={(e) => aendern(a, { probestunde: e.target.checked })} style={haken} aria-label="Probestunde gebucht" />
                </td>
                <td style={td}>
                  <Notiz key={`${a.id}:${a.notiz || ''}`} wert={a.notiz || ''} speichern={(n) => aendern(a, { notiz: n })} />
                </td>
                <td style={td}>
                  <button onClick={() => loeschen(a)} title="Löschen" style={{ background: 'none', border: 'none', cursor: 'pointer', color: F.warn, fontSize: 16 }}>✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Notiz({ wert, speichern }: { wert: string; speichern: (n: string) => void }) {
  const [text, setText] = useState(wert);
  return (
    <input value={text} onChange={(e) => setText(e.target.value)} placeholder="…"
      onBlur={() => { if (text !== wert) speichern(text); }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      style={{ ...ein, padding: '6px 8px', minHeight: 0, fontSize: 14, minWidth: 140 }} />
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

function Feld({ label, children, breit }: { label: string; children: React.ReactNode; breit?: boolean }) {
  return (
    <label style={{ display: 'block', gridColumn: breit ? '1 / -1' : undefined }}>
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
const zurueckKnopf: React.CSSProperties = { background: 'none', border: 'none', color: F.soft, cursor: 'pointer', padding: 0, fontSize: 15, fontFamily: 'inherit' };
const plakette: React.CSSProperties = { display: 'inline-block', fontSize: 12, fontWeight: 700, padding: '3px 9px', borderRadius: 999, background: '#eef2f7', color: F.soft };
const th: React.CSSProperties = { padding: '10px 10px', fontWeight: 700, fontSize: 13, color: F.soft, whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '8px 10px', verticalAlign: 'top' };
const haken: React.CSSProperties = { width: 22, height: 22, accentColor: F.teal, cursor: 'pointer' };
const waLink: React.CSSProperties = { color: '#128C7E', fontWeight: 600, fontSize: 13 };
