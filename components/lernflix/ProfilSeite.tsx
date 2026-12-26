'use client';
// Profil: einmal Bundesland, Schulart und Klasse wählen; Konto für den gespeicherten Fortschritt.
import { useState, type FormEvent } from "react";
import { BRUECHE } from "@/lib/lernflix/katalog";
import { folgenGeschafft } from "@/lib/lernflix/fortschritt";
import { useLernflix, type Profil } from "./Speicher";

const LAENDER = ["Baden-Württemberg", "Bayern", "Berlin", "Brandenburg", "Bremen", "Hamburg", "Hessen", "Mecklenburg-Vorpommern", "Niedersachsen", "Nordrhein-Westfalen", "Rheinland-Pfalz", "Saarland", "Sachsen", "Sachsen-Anhalt", "Schleswig-Holstein", "Thüringen"];
const SCHULARTEN = ["Gymnasium", "Realschule", "Mittelschule / Hauptschule", "Gesamtschule", "Wirtschaftsschule", "FOS / BOS", "Andere"];
const KLASSEN = ["5", "6", "7", "8", "9", "10", "11", "12", "13"];

export default function ProfilSeite() {
  const { profil, setzeProfil, email, anmelden, abmelden, stand, versteckt } = useLernflix();
  // Entwurf nur, solange etwas geändert wurde; sonst gilt das gespeicherte Profil.
  const [entwurf, setP] = useState<Profil | null>(null);
  const p = entwurf ?? profil;
  const [gespeichert, setGespeichert] = useState(false);
  const [neu, setNeu] = useState(true);
  const [fehler, setFehler] = useState("");
  const [laeuft, setLaeuft] = useState(false);

  const speichere = async (e: FormEvent) => { e.preventDefault(); await setzeProfil(p); setGespeichert(true); };
  const konto = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget), mail = String(fd.get("email") || "").trim(), pw = String(fd.get("passwort") || "");
    if (!/^\S+@\S+\.\S+$/.test(mail)) { setFehler("Bitte gib eine gültige E-Mail-Adresse ein."); return; }
    if (pw.length < 8) { setFehler("Das Passwort braucht mindestens 8 Zeichen."); return; }
    setLaeuft(true); setFehler("");
    const f = await anmelden(mail, pw, neu, String(fd.get("name") || "").trim() || undefined);
    setLaeuft(false);
    if (f) setFehler(f);
  };
  const feld = (k: keyof Profil, wert: string) => { setP({ ...p, [k]: wert }); setGespeichert(false); };

  return (
    <div className="schmal">
      <div className="kick2" style={{ marginTop: 30, fontSize: 13, fontWeight: 600, letterSpacing: 3, textTransform: "uppercase", color: "var(--teal)" }}>Dein Profil</div>
      <h1 className="pf" style={{ fontSize: "clamp(38px,6vw,64px)", lineHeight: 1.02, margin: "8px 0 6px", fontWeight: 800, letterSpacing: -1.5 }}>
        {profil.name ? `Hallo, ${profil.name}` : "Hallo!"}
      </h1>
      <p style={{ fontSize: 18, color: "var(--leise)", margin: 0 }}>{folgenGeschafft(BRUECHE, stand, versteckt)} von {BRUECHE.folgen.length} Folgen der Staffel „Brüche“ geschafft.</p>

      <form className="karte" onSubmit={speichere}>
        <h2 className="pf">Deine Schule</h2>
        <p>Einmal auswählen, dann zeigt Lernflix dir nur deine Themen. Den Anfang macht Mathematik in Bayern, die anderen Fächer und Länder folgen.</p>
        <div className="drei">
          <label className="feld">Bundesland
            <select value={p.bundesland || ""} onChange={(e) => feld("bundesland", e.target.value)}><option value="">Bitte wählen</option>{LAENDER.map((l) => <option key={l}>{l}</option>)}</select>
          </label>
          <label className="feld">Schulart
            <select value={p.schulart || ""} onChange={(e) => feld("schulart", e.target.value)}><option value="">Bitte wählen</option>{SCHULARTEN.map((l) => <option key={l}>{l}</option>)}</select>
          </label>
          <label className="feld">Klasse
            <select value={p.klasse || ""} onChange={(e) => feld("klasse", e.target.value)}><option value="">Bitte wählen</option>{KLASSEN.map((l) => <option key={l} value={l}>{l}. Klasse</option>)}</select>
          </label>
        </div>
        <div className="knoepfe"><button className="knopf">Speichern</button>{gespeichert ? <span className="gut" role="status">Gespeichert.</span> : null}</div>
      </form>

      {email ? (
        <div className="karte">
          <h2 className="pf">Dein Konto</h2>
          <p>Angemeldet als {email}. Dein Fortschritt wird gespeichert und ist auf jedem Gerät da.</p>
          <button className="knopf zwei" onClick={abmelden}>Abmelden</button>
        </div>
      ) : (
        <form className="karte" onSubmit={konto}>
          <h2 className="pf">{neu ? "Konto anlegen" : "Anmelden"}</h2>
          <p>Mit Konto bleibt dein Fortschritt gespeichert, auch am Handy und am Computer. Kostenlos. Wenn du unter 16 bist, lege das Konto bitte zusammen mit deinen Eltern an.</p>
          {neu ? <label className="feld">Vorname<input name="name" autoComplete="given-name" maxLength={40} /></label> : null}
          <label className="feld">E-Mail<input name="email" type="email" autoComplete="email" required /></label>
          <label className="feld">Passwort<input name="passwort" type="password" autoComplete={neu ? "new-password" : "current-password"} minLength={8} required /></label>
          <div className="knoepfe">
            <button className="knopf" disabled={laeuft}>{laeuft ? "Einen Moment …" : neu ? "Konto anlegen" : "Anmelden"}</button>
            <button type="button" className="knopf zwei" onClick={() => { setNeu(!neu); setFehler(""); }}>{neu ? "Ich habe schon ein Konto" : "Neues Konto anlegen"}</button>
          </div>
          {fehler ? <p className="fehler" role="alert">{fehler}</p> : null}
        </form>
      )}
    </div>
  );
}
