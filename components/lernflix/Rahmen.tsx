'use client';
// Kopfleiste, Fußzeile und die untere Tab-Leiste am Handy.
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useLernflix } from "./Speicher";

const ZIELE = [
  { href: "/start", name: "Start", passt: (p: string) => p === "/start" },
  { href: "/staffel/brueche", name: "Staffel", passt: (p: string) => p.startsWith("/staffel") },
  { href: "/profil", name: "Profil", passt: (p: string) => p.startsWith("/profil") },
];

export default function Rahmen({ children }: { children: ReactNode }) {
  const pfad = usePathname() || "";
  const { profil, email } = useLernflix();
  const initiale = (profil.name || email || "").trim().charAt(0).toUpperCase();
  return (
    <div className="lf">
      <header className="bar">
        <Link href="/start" className="logo pf">Lern<em>flix</em></Link>
        <nav className="pills" aria-label="Hauptnavigation">
          {ZIELE.map((z) => <Link key={z.href} href={z.href} className={z.passt(pfad) ? "on" : undefined} aria-current={z.passt(pfad) ? "page" : undefined}>{z.name}</Link>)}
        </nav>
        <Link href="/profil" className="ico me" aria-label="Profil">
          {initiale || <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>}
        </Link>
      </header>
      {children}
      <footer className="foot">
        <span>© Lerne mit Anna 2026</span>
        <Link href="/impressum">Impressum</Link><Link href="/datenschutz">Datenschutz</Link><Link href="/agb">AGB</Link>
      </footer>
      <nav className="tabs" aria-label="App-Navigation">
        {ZIELE.map((z) => <Link key={z.href} href={z.href} className={z.passt(pfad) ? "on" : undefined} aria-current={z.passt(pfad) ? "page" : undefined}>{z.name}</Link>)}
      </nav>
    </div>
  );
}
