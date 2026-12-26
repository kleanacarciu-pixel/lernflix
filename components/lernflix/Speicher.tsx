'use client';
// =============================================================================
// Lernflix – Speicher für Fortschritt, Profil und Anmeldung
//
// Alles liegt zuerst im Gerät (localStorage), damit man sofort loslegen kann.
// Mit Konto wird der Fortschritt zusätzlich in Supabase gespeichert und auf
// jedem Gerät wieder geladen. Schlägt der Server fehl, geht lokal nichts
// verloren.
// =============================================================================
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Bewertung } from "@/lib/lernflix/typen";
import type { AufgabenStand, Stand } from "@/lib/lernflix/fortschritt";
import { bestanden } from "@/lib/lernflix/pruefen";

const LS = "lf_daten_v1";
export type Profil = { name?: string; bundesland?: string; schulart?: string; klasse?: string };
type Sitzung = { token: string; refresh: string; email: string };
type Daten = { aufgaben: Stand; profil: Profil; sitzung: Sitzung | null; geraet: string; gemeldet: string[] };
const LEER: Daten = { aufgaben: {}, profil: {}, sitzung: null, geraet: "", gemeldet: [] };
type Ort = { staffel: string; folge: number };

type Kontext = {
  bereit: boolean;
  stand: Stand;
  profil: Profil;
  email: string | null;
  versteckt: ReadonlySet<string>;
  gemeldet: readonly string[];
  antworte: (id: string, b: Bewertung, ort: Ort) => void;
  /** Feedback schließen; bei `neu` kommt die Aufgabe mit neuen Zahlen. */
  nochmal: (id: string, neu: boolean) => void;
  setzeProfil: (p: Profil) => Promise<void>;
  anmelden: (email: string, passwort: string, neuesKonto: boolean, name?: string) => Promise<string | null>;
  abmelden: () => void;
  melde: (id: string) => void;
};
const K = createContext<Kontext | null>(null);
export function useLernflix(): Kontext {
  const k = useContext(K);
  if (!k) throw new Error("useLernflix außerhalb von <Speicher>");
  return k;
}

type Antwort = { status: number; data: Record<string, unknown> };
async function ruf(action: string, body: Record<string, unknown>): Promise<Antwort> {
  try {
    const r = await fetch("/api/lernflix", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body }) });
    return { status: r.status, data: (await r.json().catch(() => ({}))) as Record<string, unknown> };
  } catch { return { status: 0, data: {} }; }
}

type Eintrag = { aufgabe_id: string; staffel: string; folge: number; versuche: number; erster_versuch: boolean };

export default function Speicher({ children }: { children: ReactNode }) {
  const [daten, setDaten] = useState<Daten>(LEER);
  const [bereit, setBereit] = useState(false);
  const [versteckt, setVersteckt] = useState<ReadonlySet<string>>(new Set());
  const ref = useRef<Daten>(LEER);

  const schreibe = useCallback((neu: Daten) => {
    ref.current = neu;
    setDaten(neu);
    try { localStorage.setItem(LS, JSON.stringify(neu)); } catch { /* Speicher voll oder gesperrt */ }
  }, []);

  /** Server-Aufruf mit Anmeldung; verlängert die Sitzung bei Bedarf einmal. */
  const mitKonto = useCallback(async (action: string, body: Record<string, unknown> = {}): Promise<Antwort | null> => {
    const s = ref.current.sitzung;
    if (!s) return null;
    let a = await ruf(action, { ...body, token: s.token });
    if (a.status !== 401) return a;
    const neu = await ruf("refresh", { refresh: s.refresh });
    if (neu.status === 401) { schreibe({ ...ref.current, sitzung: null }); return null; }
    if (neu.status !== 200) return null;
    const sitzung = { ...s, token: String(neu.data.token), refresh: String(neu.data.refresh) };
    schreibe({ ...ref.current, sitzung });
    a = await ruf(action, { ...body, token: sitzung.token });
    return a;
  }, [schreibe]);

  /** Fortschritt vom Konto holen, mit dem Gerät zusammenführen, Fehlendes hochladen. */
  const gleicheAb = useCallback(async () => {
    const a = await mitKonto("laden");
    if (!a || a.status !== 200) return;
    const fern = (a.data.fortschritt as Eintrag[]) || [];
    const aufgaben: Stand = { ...ref.current.aufgaben };
    const bekannt = new Set<string>();
    for (const e of fern) {
      bekannt.add(e.aufgabe_id);
      const lokal = aufgaben[e.aufgabe_id];
      if (!lokal?.ok) aufgaben[e.aufgabe_id] = { ok: true, erst: e.erster_versuch, versuche: e.versuche, nr: lokal?.nr || 0, letzte: { r: "ok" } };
    }
    const fp = (a.data.profil as Profil | null) || null;
    const profil = fp && (fp.bundesland || fp.klasse) ? { ...ref.current.profil, ...fp } : ref.current.profil;
    schreibe({ ...ref.current, aufgaben, profil });
    const hoch: Eintrag[] = [];
    for (const [id, st] of Object.entries(aufgaben)) {
      if (!st.ok || bekannt.has(id)) continue;
      const m = /^([a-z0-9]+)-(\d+)-/.exec(id);
      if (m) hoch.push({ aufgabe_id: id, staffel: m[1], folge: Number(m[2]), versuche: st.versuche, erster_versuch: !!st.erst });
    }
    if (hoch.length) await mitKonto("geloest", { eintraege: hoch });
    if ((!fp || !(fp.bundesland || fp.klasse)) && (profil.bundesland || profil.klasse)) await mitKonto("profil", { profil });
  }, [mitKonto, schreibe]);

  useEffect(() => {
    let d = LEER;
    try { const roh = localStorage.getItem(LS); if (roh) d = { ...LEER, ...(JSON.parse(roh) as Daten) }; } catch { /* leer starten */ }
    if (!d.geraet) d = { ...d, geraet: crypto.randomUUID() };
    // Der Gerätespeicher ist erst im Browser lesbar, deshalb hier und nicht beim ersten Rendern.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    schreibe(d);
    setBereit(true);
    ruf("versteckt", {}).then((a) => { if (a.status === 200 && Array.isArray(a.data.ids)) setVersteckt(new Set(a.data.ids as string[])); });
    if (d.sitzung) gleicheAb();
    // nur einmal beim Start
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const antworte = useCallback((id: string, b: Bewertung, ort: Ort) => {
    const alt: AufgabenStand = ref.current.aufgaben[id] || { versuche: 0, nr: 0 };
    const neu: AufgabenStand = { ...alt, versuche: alt.versuche + 1, letzte: b };
    if (bestanden(b.r) && !alt.ok) { neu.ok = true; neu.erst = alt.versuche === 0; }
    schreibe({ ...ref.current, aufgaben: { ...ref.current.aufgaben, [id]: neu } });
    if (neu.ok && !alt.ok) mitKonto("geloest", { eintraege: [{ aufgabe_id: id, staffel: ort.staffel, folge: ort.folge, versuche: neu.versuche, erster_versuch: !!neu.erst }] });
  }, [mitKonto, schreibe]);

  const nochmal = useCallback((id: string, neu: boolean) => {
    const alt = ref.current.aufgaben[id];
    if (!alt || alt.ok) return;
    schreibe({ ...ref.current, aufgaben: { ...ref.current.aufgaben, [id]: { ...alt, letzte: undefined, nr: alt.nr + (neu ? 1 : 0) } } });
  }, [schreibe]);

  const setzeProfil = useCallback(async (p: Profil) => {
    schreibe({ ...ref.current, profil: p });
    await mitKonto("profil", { profil: p });
  }, [mitKonto, schreibe]);

  const anmelden = useCallback(async (email: string, passwort: string, neuesKonto: boolean, name?: string) => {
    const a = await ruf(neuesKonto ? "registrieren" : "login", { email, passwort, name });
    if (a.status !== 200) return String(a.data.error || "Das hat gerade nicht geklappt. Bitte versuch es gleich noch einmal.");
    const profil = neuesKonto && name ? { ...ref.current.profil, name } : ref.current.profil;
    schreibe({ ...ref.current, profil, sitzung: { token: String(a.data.token), refresh: String(a.data.refresh), email: email.trim().toLowerCase() } });
    await gleicheAb();
    return null;
  }, [gleicheAb, schreibe]);

  const abmelden = useCallback(() => schreibe({ ...ref.current, sitzung: null }), [schreibe]);

  const melde = useCallback((id: string) => {
    if (ref.current.gemeldet.includes(id)) return;
    schreibe({ ...ref.current, gemeldet: [...ref.current.gemeldet, id] });
    ruf("melden", { aufgabe_id: id, melder: ref.current.geraet, token: ref.current.sitzung?.token });
  }, [schreibe]);

  const wert = useMemo<Kontext>(() => ({
    bereit, stand: daten.aufgaben, profil: daten.profil, email: daten.sitzung?.email || null, versteckt, gemeldet: daten.gemeldet,
    antworte, nochmal, setzeProfil, anmelden, abmelden, melde,
  }), [bereit, daten, versteckt, antworte, nochmal, setzeProfil, anmelden, abmelden, melde]);

  return <K.Provider value={wert}>{children}</K.Provider>;
}
