"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

// ------- Typen -------
type Slot = { hour: number; state: string; name?: string; mine?: boolean; fixed?: boolean; mode?: string | null; weekly?: boolean; dauer?: number; cont?: boolean; anchor?: number };
type Absage = { start: number; dauer: number; name: string };
type Schulfrei = { start: number; dauer: number; name: string; grund: string };
type Day = { date: string; weekday: number; slots: Slot[]; absagen?: Absage[]; schulfrei?: Schulfrei[] };
import {
  MAX_MINUS, WARNUNG_AB_MINUS, absageVorschau, freieGutschriften,
} from "@/lib/stundenkonto-kern";
import { VAPID_PUBLIC_KEY, vapidAlsBytes } from "@/lib/push-kern";

type Balance = { minus: number; plus: number; nach: number; dates: { minus: string[]; plus: string[]; nach: string[] }; fix?: { weekday: number; hour: number; mode: string | null; dauer?: number }[]; rate?: { monat: string; status: string; inhaber: string; iban: string; zweck: string } | null };
type Session = { token: string; refresh: string; role: "student" | "admin"; name: string };
type OverviewRow = { id: string; name: string; fix: string; minus: number; plus: number; nach: number; minusD?: string[]; plusD?: string[]; nachD?: string[]; teams?: string | null; email?: string | null };
type ReqRow = { date?: string; weekday?: number; hour: number; who: string; kind: string; mode?: string | null; ab?: string | null; mail?: string | null };
type CancRow = { id?: string; date: string; hour: number; who: string; credited: boolean; byAnna: boolean; plusVerr?: boolean; einzel?: boolean; wann?: string | null; verschobenAuf?: string | null };
type Inbox = { requests: ReqRow[]; cancellations: CancRow[] };
type NextLesson = { id: string; title: string; starts_at: string; ends_at: string; kind: string; mode?: string | null; teamsLink?: string | null };

const DAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
// Halbstunden-Raster wie auf dem Server: 8, 8.5 (=8:30), … 19.5 (=19:30)
const HOURS: number[] = [];
for (let h = 8; h <= 19.5; h += 0.5) HOURS.push(h);
// minutengenau: 14:00 / 14:30 / 16:15 …
const fmtZeit = (hour: number) => { const m = Math.round(hour * 60); return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
// Höhe einer Stunde in der Outlook-Wochenansicht (Pixel)
const STUNDE_PX = 56;
const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const pad = (n: number) => String(n).padStart(2, "0");
const SWATCH_CLS: Record<string, string> = { "sw-free": "free", "sw-mine": "mine", "sw-req": "req", "sw-busy": "busy", "sw-einz": "einz", "sw-block": "blk", "sw-closed": "closed", "sw-abges": "abges", "sw-schulfrei": "schulfrei" };
function mondayOf(d: Date) { const x = new Date(d); const k = (x.getDay() + 6) % 7; x.setDate(x.getDate() - k); x.setHours(0, 0, 0, 0); return x; }
function addDays(d: Date, n: number) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function dm(d: Date) { return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`; }
function iso(d: Date) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function parseIso(s: string) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
// In Minuten rechnen: setHours(14.5) würde die halbe Stunde ABSCHNEIDEN und
// die 4-Stunden-Vorschau bei :30/:15-Terminen um bis zu 45 Minuten verfälschen.
// Und in BERLIN-Zeit rechnen, nicht in der Gerätezeit: Der Server bewertet
// Absagen nach der Uhr in München – ein Handy im Urlaub (andere Zeitzone)
// zeigte sonst „noch absagbar", der Server lehnte dann ab. Die Rechnung ist
// dieselbe wie serverseitig in lib/kalender.ts (berlinInstant): erst den
// UTC-Moment der Berliner Wandzeit bestimmen, dann mit Date.now() vergleichen.
// (Kopiert statt importiert – lib/kalender.ts ist Server-Code mit Datenbank.)
function hoursUntil(dateStr: string, hour: number) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, 0, 0) + hour * 3600000;
  const g = new Date(guess);
  const asUTC = new Date(g.toLocaleString("en-US", { timeZone: "UTC" })).getTime();
  const asBerlin = new Date(g.toLocaleString("en-US", { timeZone: "Europe/Berlin" })).getTime();
  return (guess - (asBerlin - asUTC) - Date.now()) / 3600000;
}

const CSS = `
.kal *{box-sizing:border-box}
.kal{--ink:#1A1A1A;--muted:#5f574f;--teal:#2BB3C0;--blue:#3E7BB6;--grad:linear-gradient(135deg,#2BB3C0,#3E7BB6);--line:rgba(26,26,26,.12);font-family:'Inter',-apple-system,BlinkMacSystemFont,sans-serif;color:var(--ink);background:#f4f6f7;min-height:100vh;line-height:1.5}
.kal h1,.kal h2,.kal h3{font-family:'Playfair Display',Georgia,serif;margin:0}
.wrap{max-width:1120px;margin:0 auto;padding:24px;display:flex;flex-direction:column}
.nurmobil{display:none}
.legtoggle{display:none}
.ovcards{display:none}
.rechtsfuss{text-align:center;padding:20px 0 calc(6px + env(safe-area-inset-bottom));color:var(--muted);font-size:.78rem}
.rechtsfuss a{color:var(--muted);text-decoration:underline}
.hdr{display:flex;align-items:center;gap:14px;margin-bottom:14px;flex-wrap:wrap}
.hdr h1{font-size:1.55rem}
.hdr .sp{margin-left:auto;display:flex;gap:10px;align-items:center}
.hdr a.back{color:var(--muted);text-decoration:none;font-weight:600;font-size:.9rem}
.hdr .who{color:var(--muted);font-size:.9rem}
.btn{border:0;border-radius:10px;padding:11px 14px;font:inherit;font-weight:600;cursor:pointer}
.btn.p{background:var(--grad);color:#fff}.btn.g{background:#eee;color:#333}.btn.r{background:#f7dcd4;color:#b4491f}
.btn.sm{padding:8px 13px;font-size:.88rem;border-radius:999px}
.hint{background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 16px;color:var(--muted);font-size:.9rem;margin-bottom:16px}
.balance{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:14px}
.balance .lbl{color:var(--muted);font-weight:500}
.pill{position:relative;background:#fff;border:1px solid var(--line);border-radius:999px;padding:8px 14px;font-weight:600;font-size:.9rem;cursor:default}
.pill .m{color:#c0562b}.pill .p{color:#127a5c}.pill .n{color:#3E7BB6}
.pill .tip{display:none;position:absolute;top:120%;left:0;z-index:5;background:#1f2937;color:#fff;padding:9px 12px;border-radius:10px;font-weight:500;font-size:.82rem;white-space:nowrap;box-shadow:0 10px 24px rgba(0,0,0,.25)}
.pill .tip b{color:#8fe3d8;font-weight:600}
.pill:hover .tip{display:block}
.fixpill{background:rgba(43,179,192,.14);border:1px solid rgba(43,179,192,.45);color:#0f6f79;cursor:pointer;font-weight:700}
.fixpill:hover{background:rgba(43,179,192,.22)}
.overview{background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px 18px;margin-bottom:16px}
.ovh{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;flex-wrap:wrap}
.overview h3{font-size:1.1rem}
.minibtn{border:0;background:var(--grad);color:#fff;border-radius:999px;padding:8px 14px;font:inherit;font-weight:600;cursor:pointer;font-size:.85rem}
.otbl{width:100%;border-collapse:collapse;font-size:.9rem}
.otbl th,.otbl td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line)}
.otbl th{color:var(--muted);font-weight:600}
.tag{display:inline-block;min-width:24px;text-align:center;border-radius:8px;padding:2px 8px;font-weight:700;font-size:.82rem}
.tag.m{background:#fbe3d8;color:#b4491f}.tag.p{background:#dcf3ec;color:#127a5c}.tag.z{background:#eee;color:#999}
.rmv{border:0;background:#f4f4f4;color:#b4491f;width:26px;height:26px;border-radius:8px;cursor:pointer;font-size:.8rem;font-weight:700}
.rmv:hover{background:#f7dcd4}
.namebtn{border:0;background:none;font:inherit;font-weight:700;color:var(--ink);cursor:pointer;text-decoration:underline;text-decoration-color:var(--line);text-underline-offset:3px;padding:0}
.namebtn:hover{color:var(--teal)}
.stp{display:inline-flex;align-items:center;gap:5px}
.stpb{border:1px solid var(--line);background:#fff;width:22px;height:22px;border-radius:6px;cursor:pointer;font-size:.95rem;line-height:1;color:var(--muted);padding:0}
.stpb:hover{background:#f4f6f7;color:var(--ink)}
.histmodal{max-width:520px;max-height:82vh;overflow-y:auto}
.histsec{margin:12px 0;font-size:.9rem}
.histsec>b{display:block;margin-bottom:3px}
.histsec>div{color:var(--muted);line-height:1.6}
.histsec>b.p{color:#127a5c}.histsec>b.m{color:#c0562b}.histsec>b.n{color:#3E7BB6}.histsec>b.w{color:#a1701a}
.histsec.sub{font-size:.78rem;color:#b3b3b3;border-top:1px solid var(--line);padding-top:8px}
.layout{display:flex;gap:18px;align-items:flex-start}
@media(max-width:760px){.layout{flex-direction:column}.side{width:100%;flex-basis:auto}}
.side{flex:0 0 230px;background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px;height:max-content}
.mnav{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}
.mnav b{font-family:'Playfair Display',Georgia,serif;font-size:1.05rem}
.mnav button{border:1px solid var(--line);background:#fff;width:30px;height:30px;border-radius:8px;cursor:pointer;font-size:1rem}
.wk{display:block;width:100%;text-align:left;border:1px solid var(--line);background:#fff;border-radius:10px;padding:9px 12px;margin-bottom:7px;cursor:pointer;font:inherit;font-size:.86rem}
.wk small{color:var(--muted)}
.wk.on{background:rgba(43,179,192,.12);border-color:var(--teal);color:#127a5c;font-weight:600}
.calwrap{flex:1 1 auto;min-width:0;width:100%;background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden}
.deskgrid{overflow-x:auto;overscroll-behavior-x:contain}
.otblwrap{overflow-x:auto;overscroll-behavior-x:contain}
.kloading{display:flex;align-items:center;justify-content:center;gap:12px;padding:70px 20px;color:var(--muted);font-weight:600}
.kspin{width:22px;height:22px;border:3px solid rgba(43,179,192,.25);border-top-color:var(--teal);border-radius:50%;display:inline-block;animation:kspin .8s linear infinite}
@keyframes kspin{to{transform:rotate(360deg)}}
@media(min-width:761px){.otblwrap{overflow:visible}}
.htip{position:relative;cursor:default}
.htip .tt{display:none;position:absolute;bottom:135%;left:50%;transform:translateX(-50%);z-index:10;background:#1f2937;color:#fff;padding:9px 12px;border-radius:10px;font-weight:500;font-size:.82rem;white-space:nowrap;box-shadow:0 10px 24px rgba(0,0,0,.25);text-align:left}
.htip .tt b{color:#8fe3d8;font-weight:600}
.htip:hover .tt{display:block}
.dayview{display:none;padding:12px 14px 16px}
.daychips{display:flex;gap:6px;overflow-x:auto;padding-bottom:8px;overscroll-behavior-x:contain}
.daychip{flex:0 0 auto;border:1px solid var(--line);background:#fff;border-radius:10px;padding:8px 10px;text-align:center;cursor:pointer;font:inherit;font-size:.8rem;font-weight:700;min-width:54px;color:var(--ink)}
.daychip small{display:block;color:var(--muted);font-weight:500;font-size:.72rem;margin-top:2px}
.daychip.on{background:rgba(43,179,192,.14);border-color:var(--teal);color:#127a5c}
.daychip.td small{color:var(--teal)}
.daylist{display:flex;flex-direction:column;gap:7px;margin-top:12px}
.dayrow{display:flex;align-items:center;gap:12px;border:1px solid var(--line);border-radius:11px;padding:14px 14px;cursor:pointer;font:inherit;text-align:left;background:#fff;font-size:.95rem}
.dayrow .dh{font-weight:700;width:58px;flex:none}.dayrow .dl{flex:1}
.dayrow.free{background:#eafaf7;color:#127a5c}.dayrow.busy{background:#eef1f3;color:#3a4145}
.dayrow.mine{background:var(--grad);color:#fff}.dayrow.req{background:#fff3d6;color:#8a6d1a}
.dayrow.blk{background:repeating-linear-gradient(45deg,#e7ebee,#e7ebee 6px,#dee3e7 6px,#dee3e7 12px);color:#5f6b73}
.dayrow.past{opacity:.5}
.inbxlist{display:flex;flex-direction:column;gap:7px;margin-top:8px}
.inbxrow{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;border:1px solid var(--line);border-radius:10px;padding:11px 13px;background:#fff;font:inherit;text-align:left;cursor:pointer;width:100%}
.inbxrow.ca{cursor:default;background:#fbf7f4}
.inbxrow .ibw{font-weight:700}.inbxrow .ibd{color:var(--muted);font-size:.86rem;flex:1}
.inbxrow .ibgo{color:var(--teal);font-weight:600;font-size:.85rem}
.inbxrow.cr{padding:0;cursor:default}
.inbxrow.cr .ibmain{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;flex:1;min-width:0;padding:11px 13px;background:none;border:0;font:inherit;text-align:left;cursor:pointer}
.inbxrow.cr .ibweg{align-self:stretch;border:0;border-left:1px solid var(--line);background:none;color:#9aa4ab;font-size:.95rem;padding:0 14px;cursor:pointer;line-height:1}
.inbxrow.cr .ibweg:hover{color:#c0392b;background:#fdf3f1}
@media(max-width:700px){
  .deskgrid{display:none}.dayview{display:block}
  .wrap{padding:8px}.hdr h1{font-size:1.25rem}
  .hdr .sp{gap:6px}.hdr .sp .btn{padding:7px 10px;font-size:.8rem}
  .modal{padding:18px;border-radius:14px}
  .legend{padding:8px 10px;font-size:.76rem;gap:4px 6px}
  .daychip{padding:7px 10px;font-size:.84rem}
  .oblock .obtitel{font-size:.82rem}
  .oblock .obzeit{font-size:.72rem}
  .otagwrap{margin-top:6px}
}
.wkhead{display:flex;align-items:center;justify-content:space-between;padding:12px 16px;border-bottom:1px solid var(--line)}
.wkhead b{font-family:'Playfair Display',Georgia,serif;font-size:1.05rem}
.wkhead button{border:1px solid var(--line);background:#fff;padding:6px 12px;border-radius:8px;cursor:pointer;font:inherit}
.legend{display:flex;flex-wrap:wrap;gap:6px 8px;padding:10px 14px;border-bottom:1px solid var(--line);font-size:.82rem;color:var(--muted);align-items:center}
.legitem{display:inline-flex;align-items:center;gap:6px;border:1px solid transparent;background:none;cursor:pointer;font:inherit;font-size:.82rem;color:var(--muted);padding:4px 8px;border-radius:8px}
.legitem:hover{background:#f4f6f7}
.legitem.on{border-color:var(--teal);background:rgba(43,179,192,.12);color:#127a5c;font-weight:700}
.legclear{border:0;background:#f7dcd4;color:#b4491f;cursor:pointer;font:inherit;font-size:.8rem;font-weight:600;padding:4px 10px;border-radius:8px}
.legend i{width:16px;height:16px;border-radius:5px;border:1px solid var(--line);flex:none}
.cell.dim{opacity:.13}.dayrow.dim{opacity:.32}
.sw-free{background:#eafaf7}.sw-busy{background:#d9eafb;border-color:#5b9bd5}.sw-einz{background:#eadefb;border-color:#a07fd8}.sw-mine{background:var(--grad);border-color:transparent}
.sw-req{background:#fff3d6;border-color:#e3b84d}.sw-closed{background:#f4f4f4}
.sw-block{background:#e7ebee;border-color:#aeb8c0}
.sw-abges{background:#fde6e4;border-color:#d9655a}
.sw-schulfrei{background:repeating-linear-gradient(135deg,#f4f6f8 0 3px,#dfe4e9 3px 6px);border-color:#aab4bf;border-style:dashed}
table.kgrid{border-collapse:collapse;width:100%;min-width:760px;table-layout:fixed}
.kgrid th,.kgrid td{border:1px solid var(--line);text-align:center;padding:0}
.kgrid thead th:first-child,.kgrid tbody th{width:64px}
.kgrid thead th{background:#fafafa;padding:9px 4px;font-size:.86rem;line-height:1.25;font-weight:700}
.kgrid thead th small{display:block;color:var(--muted);font-weight:500;font-size:.76rem;margin-top:2px}
.kgrid thead th.today{color:var(--teal);background:rgba(43,179,192,.10)}
.kgrid thead th .now{display:block;font-size:.62rem;font-weight:700;color:#fff;background:var(--teal);border-radius:6px;margin:3px auto 0;padding:1px 0;max-width:46px}
.kgrid tbody th{background:#fafafa;font-size:.82rem;color:var(--muted);font-weight:600}
.cell{height:34px;font-size:.78rem;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0 4px;text-align:center;overflow:hidden;line-height:1.15}
.cell.free{background:#eafaf7;color:#127a5c}.cell.busy{background:#cfd6da;color:#3a4145}
.cell.mine{background:var(--grad);color:#fff;font-weight:600}.cell.req{background:#fff3d6;color:#8a6d1a}
.cell.blk{background:repeating-linear-gradient(45deg,#e7ebee,#e7ebee 6px,#dee3e7 6px,#dee3e7 12px);color:#5f6b73;font-weight:600}
.cell.closed{background:#f4f4f4;cursor:default;color:#ccc}.cell.past{opacity:.45;cursor:default}
.cell.free:hover,.cell.mine:hover,.cell.req:hover,.cell.busy:hover,.cell.blk:hover{outline:2px solid var(--teal);outline-offset:-2px}
.ov{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:20px;z-index:20}
.modal{background:#fff;border-radius:16px;max-width:430px;width:100%;padding:26px;box-shadow:0 24px 60px rgba(0,0,0,.25);max-height:88dvh;overflow-y:auto;overscroll-behavior:contain}
.modal h2{font-size:1.25rem;margin-bottom:8px}.modal p{color:var(--muted);margin:0 0 8px}
.modal label{display:block;font-weight:600;font-size:.85rem;margin:12px 0 4px;color:var(--ink)}
.modal input,.modal textarea{width:100%;border:1px solid var(--line);border-radius:10px;padding:11px 12px;font:inherit}
.modal textarea{resize:vertical}
.pwrow{display:flex;gap:8px;align-items:center}.pwrow input{flex:1}
.eye{border:1px solid var(--line);background:#fff;border-radius:10px;padding:9px 12px;cursor:pointer;font-size:1rem}
.warn{background:#ffeaea;border:1px solid #f5b5b5;color:#a12a2a;padding:12px 14px;border-radius:10px;font-weight:500}
.okbox{background:rgba(43,179,192,.12);border:1px solid rgba(43,179,192,.4);color:#127a5c;padding:12px 14px;border-radius:10px;font-weight:500}
.acts{display:flex;gap:10px;margin-top:18px}
.col{display:flex;flex-direction:column;gap:10px;margin-top:16px}
.acts .btn,.col .btn{flex:1}
.err{color:#b4491f;font-weight:600;font-size:.9rem;margin-top:8px}
.saving{position:fixed;top:calc(14px + env(safe-area-inset-top));left:50%;transform:translateX(-50%);background:#1f2937;color:#fff;padding:7px 15px;border-radius:999px;font-size:.82rem;font-weight:600;z-index:40;box-shadow:0 8px 22px rgba(0,0,0,.22)}
.toast{position:fixed;left:50%;bottom:calc(24px + env(safe-area-inset-bottom));transform:translateX(-50%);background:#127a5c;color:#fff;padding:12px 18px;border-radius:12px;font-weight:600;font-size:.9rem;box-shadow:0 12px 32px rgba(0,0,0,.28);z-index:40;max-width:90vw;text-align:center}
@keyframes kalpop{from{opacity:0;transform:translate(-50%,8px)}to{opacity:1;transform:translate(-50%,0)}}
.toast{animation:kalpop .18s ease-out}
.lessonbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.lessonbar .btn{margin-left:auto;text-decoration:none;display:inline-block}
.lessonbar .btn[disabled]{cursor:default;opacity:.75}
.lessonbar .lbweg{background:none;border:0;color:#8b959d;font:inherit;font-size:.95rem;cursor:pointer;padding:3px 6px;border-radius:7px;flex:0 0 auto}
.lessonbar .lbweg:hover{background:rgba(0,0,0,.06);color:#4a545c}
/* Läuft die Seite schon als installierte App, braucht niemand die Anleitung */
@media (display-mode: standalone){.kal .applink{display:none}}
.kal .kzlink{text-decoration:none;font-size:.95rem;margin-left:2px}
/* ---- Outlook-Wochenansicht: Zeitraster + schwebende Termin-Blöcke ---- */
.owoche{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#fff}
.okopf{display:grid;grid-template-columns:56px repeat(7,1fr);background:#fafafa;border-bottom:1px solid var(--line)}
.otagkopf{padding:9px 4px;text-align:center;font-size:.86rem;font-weight:700;line-height:1.25;border-left:1px solid var(--line)}
.otagkopf small{display:block;color:var(--muted);font-weight:500;font-size:.76rem;margin-top:2px}
.otagkopf.today{color:var(--teal);background:rgba(43,179,192,.10)}
.otagkopf .now{display:block;font-size:.62rem;font-weight:700;color:#fff;background:var(--teal);border-radius:6px;margin:3px auto 0;padding:1px 0;max-width:46px}
.okoerper{display:grid;grid-template-columns:56px repeat(7,1fr)}
.ostunde{height:56px;font-size:.76rem;color:var(--muted);font-weight:600;text-align:right;padding:2px 6px 0 0;border-top:1px solid var(--line);background:#fafafa}
.otag{position:relative;border-left:1px solid var(--line)}
.ozelle{height:28px;border-top:1px solid #f3f5f7}
.ozelle:nth-child(odd){border-top:1px solid #e6eaee}
.ozelle.frei{cursor:pointer}
.ozelle.frei:hover{background:#f0fbf8}
.ozelle.freiAn{background:#c9efe1;border-top-color:#a5dfcb;position:relative}
.ozelle.freiAn:hover{background:#aee5d2}
.ozelle.freiWort::after{content:"frei";position:absolute;left:8px;top:3px;font-size:.68rem;font-weight:700;color:#0e7a5a;letter-spacing:.02em;pointer-events:none}
.ozelle.zu{background:#f6f7f8}
.ozelle.vorbei{background:#fbfbfc}
/* Termin-Blöcke im Outlook-Stil: zarte Fläche + kräftige Kante links */
.oblock{position:absolute;left:3px;right:4px;border-radius:6px;border:0;border-left:4px solid transparent;font:inherit;cursor:pointer;text-align:left;
  padding:2px 7px;overflow:hidden;box-shadow:0 1px 2px rgba(16,35,60,.14);display:flex;flex-direction:column;z-index:2}
.oblock .obtitel{font-size:.78rem;font-weight:700;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.oblock .obzeit{font-size:.68rem;opacity:.8;line-height:1.15}
.oblock.busy{background:#d9eafb;color:#174e85;border-left-color:#5b9bd5}       /* fester Termin: blau */
.oblock.einz{background:#eadefb;color:#5b3ea8;border-left-color:#a07fd8}       /* einmalige Stunde: lila */
.oblock.mine{background:var(--grad);color:#fff;border-left-color:rgba(255,255,255,.65)} /* deine eigene Stunde (Schüler) */
.oblock.req{background:#fff3d6;color:#8a6d1a;border-left-color:#e3b84d}        /* Anfrage: gelb */
.oblock.blk{background:#e7ebee;color:#5f6b73;border-left-color:#aeb8c0}        /* geblockt: grau */
.oblock.abges{background:#fde6e4;color:#a33228;border-left-color:#d9655a;z-index:1} /* abgesagt: rot (nur Kleana) */
.oblock.schulfrei{background:repeating-linear-gradient(135deg,#f4f6f8 0 6px,#e8ecf0 6px 12px);color:#5f6b76;border-left-color:#aab4bf;border-left-style:dashed;z-index:0} /* schulfrei: Termin fällt aus */
.oblock.dim{opacity:.13}
.oblock:hover{outline:2px solid var(--teal);outline-offset:-1px}
/* Handy: Outlook-Tagesansicht (Zeitleiste + eine Tagesspalte) */
.otagwrap{display:grid;grid-template-columns:46px 1fr;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#fff;margin-top:8px}
.otagwrap .ostunde{height:56px}
.otagwrap .otag{border-left:1px solid var(--line)}
/* Mini-Monatskalender (Outlook-Stil) */
.minikal{margin-top:4px}
.mk-wd{display:grid;grid-template-columns:repeat(7,1fr);font-size:.68rem;color:var(--muted);text-align:center;margin:8px 0 3px;font-weight:700}
.mk-woche{display:grid;grid-template-columns:repeat(7,1fr);border-radius:9px;cursor:pointer}
.mk-woche.on{background:rgba(43,179,192,.16);outline:1.5px solid rgba(43,179,192,.55)}
.mk-tag{background:none;border:0;font:inherit;font-size:.8rem;padding:6px 0;cursor:pointer;border-radius:8px;color:#333}
.mk-tag:hover{background:#e8f2f4}
.mk-tag.aus{color:#bdc4ca}
.mk-tag.heute{color:#fff;background:var(--teal);font-weight:700}
/* Kopfleiste wie Outlook: Heute + Pfeile + Zeitraum (Titel = Aufklapper) */
.wkhead{display:flex;align-items:center;gap:8px;justify-content:flex-start}
.wkhead .titelbtn{background:none;border:0;font:inherit;cursor:pointer;display:flex;align-items:center;gap:5px;padding:3px 7px;border-radius:8px}
.wkhead .titelbtn:hover{background:#eef2f4}
.wkhead .titelbtn .caret{font-size:.72rem;color:var(--muted)}
.mkdrop{background:#fff;border:1px solid var(--line);border-radius:12px;padding:8px 12px 10px;margin:8px 0;max-width:340px;box-shadow:0 10px 30px rgba(0,0,0,.10)}
.wkhead .heutebtn{background:#fff;border:1px solid var(--line);border-radius:9px;padding:7px 13px;font:inherit;font-weight:700;font-size:.85rem;cursor:pointer}
.wkhead .heutebtn:hover{background:#f2f6f7}
.wkhead .pfeil{background:none;border:0;font:inherit;font-size:1.15rem;font-weight:700;cursor:pointer;color:#444;padding:4px 9px;border-radius:8px}
.wkhead .pfeil:hover{background:#eef2f4}
.wkhead b{font-size:1.02rem;margin-left:4px}
@media(max-width:700px){
  /* Handy: aufgeräumt wie eine App – NICHTS scrollt seitlich.
     Selten Gebrauchtes wandert ins Menü, die Farb-Legende ist einklappbar,
     der Kalender steht (für Kleana) VOR der langen Schüler-Übersicht. */
  .side{display:none}
  .wkhead{flex-wrap:wrap;gap:4px}
  .wkhead b{font-size:.92rem}
  .wkhead .heutebtn{padding:8px 12px;font-size:.85rem}
  .mkdrop{max-width:none}
  .hdr{gap:8px;align-items:center}
  .hdr h1{flex:1;font-size:1.2rem}
  .hdr .sp{margin-left:0;width:auto;flex-wrap:wrap;gap:6px}
  .nurdesk{display:none !important}
  .nurmobil{display:inline-block}
  .who{display:none}
  .hint{font-size:.84rem;padding:10px 12px}
  .balance{flex-wrap:wrap;overflow:visible}
  .balance .lbl{width:100%;margin-bottom:-2px}
  /* Farb-Legende: eingeklappt, per Knopf aufklappbar */
  .legend{display:none}
  .legend.offen{display:flex;flex-wrap:wrap;overflow:visible}
  .legtoggle{display:block;width:100%;text-align:left;border:0;border-bottom:1px solid var(--line);background:#fff;padding:10px 16px;font:inherit;font-size:.84rem;font-weight:600;color:var(--muted);cursor:pointer}
  /* Reihenfolge: Anfragen und Kalender zuerst, lange Übersicht danach */
  .overview{order:3}
  .overview.inbx{order:1}
  .layout{order:2}
  /* Schüler-Übersicht als Karten statt Quer-Wisch-Tabelle */
  .otblwrap{display:none}
  .ovcards{display:flex;flex-direction:column;gap:8px}
  .ovcard{border:1px solid var(--line);border-radius:12px;padding:11px 12px;background:#fff}
  .ovtop{display:flex;align-items:center;gap:8px}
  .ovtop .namebtn{flex:1;text-align:left;font-size:1rem}
  .ovfix{color:var(--muted);font-size:.82rem;margin-top:4px}
  .ovzahlen{display:flex;gap:6px;margin-top:9px;flex-wrap:wrap}
  .ovz{display:inline-flex;align-items:center;gap:5px;border:1px solid var(--line);border-radius:9px;padding:5px 8px}
  .ovz .ovl{font-size:.74rem;color:var(--muted);font-weight:600}
  .ovz .stpb{width:26px;height:26px}
  .daychips{gap:4px}
  .daychip{flex:1 1 0;min-width:0;padding:8px 2px;font-size:.84rem;text-align:center}
  .rechtsfuss{padding:16px 0 4px}
  .daychip small{font-size:.66rem}
  .otagwrap{grid-template-columns:40px 1fr;border-radius:10px}
  .ostunde{font-size:.7rem;padding-right:4px}
  .oblock{left:2px;right:2px;padding:2px 5px}
}
`;

const LS_KEY = "lma_kal_session";

export default function KalenderPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [weekStart, setWeekStart] = useState<Date>(() => mondayOf(new Date()));
  const [viewMonth, setViewMonth] = useState<Date>(() => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), 1); });
  // Monatskalender als Aufklapper (v. a. am Handy: auf den Titel oben tippen)
  const [mkOffen, setMkOffen] = useState(false);
  // Weggeklickte "Nächste Stunde"-Leiste (✕): gemerkte Stunden-ID; taucht
  // erst wieder auf, wenn eine ANDERE Stunde die nächste ist
  const [stundeWeg, setStundeWeg] = useState<string>(() => {
    try { return typeof window !== "undefined" ? localStorage.getItem("lma_stunde_weg") || "" : ""; } catch { return ""; }
  });
  const [days, setDays] = useState<Day[]>([]);
  const [balance, setBalance] = useState<Balance | null>(null);
  const [nextLesson, setNextLesson] = useState<NextLesson | null>(null);
  const [overview, setOverview] = useState<OverviewRow[] | null>(null);
  const [teamsDefault, setTeamsDefault] = useState<string | null>(null);
  const [meinTeams, setMeinTeams] = useState<string | null>(null); // Schüler: eigener Teams-Knopf
  const [hinweis, setHinweis] = useState<string | null>(null); // Kalender-Hinweis von Kleana (für alle)
  const [inbox, setInbox] = useState<Inbox | null>(null);
  // Scheitert die Wochen-Abfrage (Handy-Netz!), darf NICHT ewig „wird geladen…"
  // stehen bleiben – stattdessen eine klare Meldung mit „Neu laden"-Knopf.
  const [ladeFehler, setLadeFehler] = useState(false);
  const [selDay, setSelDay] = useState<string>("");
  const [filterCls, setFilterCls] = useState<string | null>(null);
  const [legendOffen, setLegendOffen] = useState(false); // Handy: Farben & Filter eingeklappt
  const [geloeschte, setGeloeschte] = useState<{ id: string; name: string; deletedAt: string }[] | null>(null);
  const [geloeschteOffen, setGeloeschteOffen] = useState(false);
  const [exportLaeuft, setExportLaeuft] = useState(false);
  const [modal, setModal] = useState<ReactNode | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const today = iso(new Date());

  const saveSession = useCallback((s: Session | null) => {
    setSession(s);
    try { if (s) localStorage.setItem(LS_KEY, JSON.stringify(s)); else localStorage.removeItem(LS_KEY); } catch { }
  }, []);

  // Session aus localStorage laden (einmalig beim Mounten) und danach mit
  // anderen Tabs/Fenstern synchron halten: Verlängert ein anderer Tab die
  // Sitzung, übernehmen wir hier die neuen Token statt mit veralteten zu
  // arbeiten (sonst loggt Supabase beide Seiten aus).
  useEffect(() => {
    let s: Session | null = null;
    try { const raw = localStorage.getItem(LS_KEY); if (raw) s = JSON.parse(raw); } catch { }
    /* eslint-disable react-hooks/set-state-in-effect */
    if (s) setSession(s);
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    const sync = (e: StorageEvent) => {
      if (e.key !== LS_KEY) return;
      try { setSession(e.newValue ? (JSON.parse(e.newValue) as Session) : null); } catch { }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  // API-Aufruf (mit einmaligem Refresh bei 401)
  const api = useCallback(async (action: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    // Ein Netzwerk-Wackler (Handy!) darf NIE eine unbehandelte Ausnahme
    // werden – sonst friert z. B. das Login-Fenster still ein. Stattdessen
    // kommt eine klare Meldung zurück, die die Oberfläche anzeigen kann.
    const call = async (tok?: string) => {
      try {
        const res = await fetch("/api/kalender", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, token: tok, ...params }),
        });
        return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
      } catch {
        return { status: 0, data: { ok: false, error: "Keine Verbindung – bitte Internet prüfen und noch einmal versuchen." } as Record<string, unknown> };
      }
    };
    let r = await call(session?.token);
    if (r.status === 401 && session?.refresh && action !== "refresh" && action !== "login") {
      // Immer den frischesten Stand aus dem Speicher nehmen: Ein anderer
      // Tab (oder die installierte App) kann die Sitzung schon verlängert
      // haben – Verlängern mit dem alten Token würde BEIDE ausloggen.
      let aktuell = session;
      try { const raw = localStorage.getItem(LS_KEY); if (raw) aktuell = JSON.parse(raw) as Session; } catch { }
      if (aktuell.token !== session.token) {
        r = await call(aktuell.token);
        if (r.status !== 401) { setSession(aktuell); return r.data; }
      }
      let rstatus = 0;
      let rd: Record<string, unknown> = {};
      try {
        const rf = await fetch("/api/kalender", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "refresh", refresh: aktuell.refresh }) });
        rstatus = rf.status;
        rd = (await rf.json().catch(() => ({}))) as Record<string, unknown>;
      } catch { /* Netzwerkfehler – Sitzung NICHT verwerfen */ }
      if (rd.ok && rd.token) { saveSession({ ...aktuell, token: String(rd.token), refresh: String(rd.refresh) }); r = await call(String(rd.token)); }
      else if (rstatus === 401) { saveSession(null); } // nur echtes Ablaufen -> ausloggen
      // sonst: Sitzung behalten (nur vorübergehendes Problem)
    }
    return r.data;
  }, [session, saveSession]);

  // Erkennt Server-Updates: ändert sich die Version, lädt die App sich einmal
  // selbst neu – so hängt die installierte App nie mehr auf altem Stand
  const versionRef = useRef<string>("");

  // Schutz vor überholten Antworten: Läuft eine ältere Hintergrund-
  // Auffrischung noch, während z. B. gerade ein Block freigegeben wurde,
  // darf ihre (veraltete) Antwort die frischen Daten nicht überschreiben.
  const ladeNr = useRef(0);

  // Schüler-Übersicht und Anfragen-Liste hängen nicht von der angezeigten
  // Woche ab – sie bei jedem ‹/›-Klick mitzuladen machte den Wochenwechsel
  // spürbar zäh (die Übersicht wälzt serverseitig alle Schüler und Termine).
  // Deshalb werden sie nur geholt, wenn sie veraltet sein können: beim
  // Start, nach eigenen Aktionen und beim Auto-Refresh.
  const extrasDirty = useRef(true);

  const loadWeek = useCallback(async () => {
    const nr = ++ladeNr.current;
    const isAdmin = session?.role === "admin";
    const mitExtras = isAdmin && extrasDirty.current;
    const [d, o, ib] = await Promise.all([
      api("week", { monday: iso(weekStart) }),
      mitExtras ? api("overview") : Promise.resolve(null),
      mitExtras ? api("adminInbox") : Promise.resolve(null),
    ]);
    if (nr !== ladeNr.current) return; // inzwischen gibt es eine neuere Anfrage
    if (d.ok && typeof d.version === "string") {
      if (versionRef.current && versionRef.current !== d.version) { window.location.reload(); return; }
      versionRef.current = d.version;
    }
    if (d.ok) { setDays((d.days as Day[]) || []); setBalance((d.balance as Balance) || null); setNextLesson((d.nextLesson as NextLesson) || null); setMeinTeams((d.teamsLink as string) || null); setHinweis((d.hinweis as string) || null); setLadeFehler(false); }
    // Antwort kam, war aber nicht ok (z. B. Verbindung weg): Fehler zeigen,
    // damit statt ewigem Lade-Kringel ein „Neu laden"-Knopf erscheint.
    else setLadeFehler(true);
    if (isAdmin && o && o.ok) { setOverview((o.students as OverviewRow[]) || []); setTeamsDefault((o.teamsDefault as string) || null); }
    if (isAdmin && ib && ib.ok) setInbox(ib.inbox as Inbox);
    if (mitExtras && o && o.ok && ib && ib.ok) extrasDirty.current = false;
    if (!isAdmin) { setOverview(null); setInbox(null); }
  }, [api, weekStart, session]);

  useEffect(() => {
    // loadWeek ist async – setState passiert erst nach dem await (kein synchroner Kaskaden-Render)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (ready) loadWeek();
  }, [ready, loadWeek]);

  // Offenes Fenster: Die Seite dahinter darf auf dem Handy nicht mitscrollen.
  // Ohne die Sperre wischte man im Fenster und der Kalender dahinter
  // wanderte mit – nach dem Schließen stand man irgendwo anders.
  useEffect(() => {
    if (!modal) return;
    const alt = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = alt; };
  }, [modal]);

  // Immer aktuell, ohne manuelles Neuladen – auch als installierte App:
  // Das System friert die App im Hintergrund ein, und beim Aufwachen kommt
  // teils KEIN visibility-Ereignis ("steht wie ein Foto"). Deshalb ein
  // kurzer Takt mit Wachhund: erkennt er einen Zeitsprung (App war
  // eingefroren), lädt er sofort neu – zusätzlich zu visibility/focus/
  // pageshow/online.
  useEffect(() => {
    if (!ready) return;
    let letzterLauf = Date.now();
    let letzterTick = Date.now();
    const lauf = () => { letzterLauf = Date.now(); extrasDirty.current = true; void loadWeek().catch(() => { }); };
    const t = window.setInterval(() => {
      const nun = Date.now();
      const warEingefroren = nun - letzterTick > 20000; // Takt stand still
      letzterTick = nun;
      if (document.visibilityState !== "visible") return;
      if (warEingefroren || nun - letzterLauf >= 30000) lauf();
    }, 5000);
    const sicht = () => { if (document.visibilityState === "visible") lauf(); };
    document.addEventListener("visibilitychange", sicht);
    window.addEventListener("focus", sicht);
    window.addEventListener("pageshow", sicht);
    window.addEventListener("online", sicht);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", sicht);
      window.removeEventListener("focus", sicht);
      window.removeEventListener("pageshow", sicht);
      window.removeEventListener("online", sicht);
    };
  }, [ready, loadWeek]);

  // ---- Aktionen ----
  async function act(action: string, params: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setModal(null); // Fenster sofort schließen -> fühlt sich direkt an
    const d = await api(action, params);
    setBusy(false);
    if (d.ok) { showToast(String(d.message || "Erledigt ✓")); extrasDirty.current = true; void loadWeek(); }
    else info("Hinweis", "", String(d.error || "Fehler."));
  }
  // ✕ in „Letzte Absagen“: Zeile sofort ausblenden und „gesehen“ merken.
  // Bewusst ohne act() – nichts soll neu laden oder blockieren. Schlägt das
  // Speichern fehl, taucht die Zeile beim nächsten Laden einfach wieder auf.
  async function absageGesehen(id: string) {
    setInbox((prev) => (prev ? { ...prev, cancellations: prev.cancellations.filter((c) => c.id !== id) } : prev));
    await api("absageGesehen", { id });
  }
  function showToast(msg: string) { setToast(msg); window.setTimeout(() => setToast(null), 2800); }

  // ---- Termin-Erinnerungen (Web Push, nur Kleana) ----
  // "an"/"aus" = Zustand dieses Geräts; null = kein Admin oder der Browser
  // kann kein Web Push (dann erscheint der Knopf gar nicht erst).
  const [pushStatus, setPushStatus] = useState<"an" | "aus" | null>(null);
  useEffect(() => {
    let aktiv = true;
    (async () => {
      let neu: "an" | "aus" | null = null;
      if (session?.role === "admin" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window) {
        try {
          const reg = await navigator.serviceWorker.register("/sw.js");
          const abo = await reg.pushManager.getSubscription();
          neu = abo ? "an" : "aus";
        } catch { neu = null; }
      }
      if (aktiv) setPushStatus(neu);
    })();
    return () => { aktiv = false; };
  }, [session]);
  async function erinnerungenAn() {
    try {
      const reg = await navigator.serviceWorker.register("/sw.js");
      const erlaubnis = await Notification.requestPermission();
      if (erlaubnis !== "granted") {
        info("Erinnerungen", "", "Benachrichtigungen wurden nicht erlaubt. Bitte in den Einstellungen des Browsers bzw. der installierten App zulassen und noch einmal auf 🔔 tippen.");
        return;
      }
      const abo = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidAlsBytes(VAPID_PUBLIC_KEY) });
      const d = await api("pushAn", { abo: abo.toJSON() });
      if (d.ok) { setPushStatus("an"); showToast(String(d.message || "Erinnerungen aktiviert.")); }
      else info("Erinnerungen", "", String(d.error || "Das hat nicht geklappt."));
    } catch (e) {
      info("Erinnerungen", "", e instanceof Error ? e.message : "Das hat nicht geklappt – bitte noch einmal versuchen.");
    }
  }
  async function erinnerungenAus() {
    try {
      const reg = await navigator.serviceWorker.register("/sw.js");
      const abo = await reg.pushManager.getSubscription();
      if (abo) { await api("pushAus", { endpoint: abo.endpoint }); await abo.unsubscribe(); }
      setPushStatus("aus");
      showToast("Erinnerungen für dieses Gerät ausgeschaltet.");
    } catch { setPushStatus("aus"); }
  }
  function info(title: string, msg: string, err = "") {
    setModal(<Info title={title} msg={msg} err={err} onClose={() => setModal(null)} />);
  }

  // ---- Login ----
  function openLogin() {
    setModal(<Login onClose={() => setModal(null)} onLogin={async (email, password) => {
      const d = await api("login", { email, password });
      if (d.ok) { saveSession({ token: String(d.token), refresh: String(d.refresh), role: d.role as "student" | "admin", name: String(d.name) }); setModal(null); return ""; }
      return String(d.error || "Login fehlgeschlagen.");
    }} />);
  }

  // ---- Slot-Klick ----
  function onSlot(date: string, s: Slot) {
    if (busy) return;
    // Fortsetzungs-Zelle eines längeren Termins? Zum Start-Slot umleiten,
    // damit alle Aktionen (Absagen, Bestätigen, …) am Anker landen.
    if (s.cont && s.anchor != null) {
      const tag = days.find((d) => d.date === date);
      const anker = tag?.slots.find((x) => x.hour === s.anchor);
      if (anker) { onSlot(date, anker); return; }
      // Feiner Anker (z. B. 16:15) ohne eigene Rasterzelle: Anker-Zeit übernehmen
      s = { ...s, hour: s.anchor, cont: false };
    }
    const role = session?.role || "public";
    const zeit = s.dauer ? `${fmtZeit(s.hour)}–${fmtZeit(s.hour + s.dauer / 60)}` : `${fmtZeit(s.hour)}`;
    const when = `${DAYS[(parseIso(date).getDay() + 6) % 7]} ${dm(parseIso(date))} um ${zeit}`;
    if (s.state === "closed" || s.state === "past") return;

    if (role === "public") {
      if (s.state === "free") openProbe(date, s.hour, when);
      return;
    }
    if (role === "student") {
      if (s.state === "free") {
        setModal(<div className="modal"><h2>Termin: {when}</h2><p>Wie möchtest du diesen Slot nutzen?</p>
          <div className="col">
            <button className="btn p" onClick={() => chooseMode("requestFixed", date, s.hour, "Fester wöchentlicher Termin")}>Fester wöchentlicher Termin</button>
            <button className="btn p" onClick={() => chooseMode("bookExtra", date, s.hour, "Einmalige Extra-/Nachholstunde")}>Einmalige Extra-/Nachholstunde</button>
            <button className="btn g" onClick={() => setModal(null)}>Abbrechen</button>
          </div></div>);
        return;
      }
      if (s.mine && s.state === "req") return info("Angefragt", `${when} wartet auf Kleanas Bestätigung.`);
      if (s.mine && s.state === "busy") {
        const hu = hoursUntil(date, s.hour);
        const istOnline = s.mode === "online";
        setModal(<div className="modal"><h2>Dein Termin</h2><p>{when}{s.mode ? " · " + modeText(s.mode) : ""}</p>
          {(() => {
            const v = absageVorschau({ minus_hours: balance?.minus ?? 0, plus_hours: balance?.plus ?? 0, makeup_credits: 0 }, hu);
            return v.gutschrift
              ? <div className="okbox">{v.text}</div>
              : <div className="warn"><b>{v.text}</b></div>;
          })()}
          <div className="col">
            <button className="btn p" onClick={() => act("setMode", { date, hour: s.hour, mode: istOnline ? "vor_ort" : "online" })}>
              {istOnline ? "🏫 Diese Stunde vor Ort machen" : "💻 Diese Stunde online machen"}
            </button>
            {(() => {
              const v = absageVorschau({ minus_hours: balance?.minus ?? 0, plus_hours: balance?.plus ?? 0, makeup_credits: 0 }, hu);
              // Verfaellt die Stunde, muss der Verfall ausdruecklich bestaetigt
              // werden – der Server laesst die Absage sonst nicht durch.
              const beschriftung = v.gutschrift ? "Diesen Termin absagen"
                : v.grund === "kontoVoll" ? "Ja, Stunde verfallen lassen"
                : "Trotzdem absagen";
              return (
                <button className={v.gutschrift ? "btn p" : "btn r"}
                  onClick={() => act("cancelMine", { date, hour: s.hour, verfallBestaetigt: !v.gutschrift })}>
                  {beschriftung}
                </button>
              );
            })()}
            {s.fixed ? <button className="btn r" onClick={() => act("endFixed", { date, hour: s.hour })}>Festen Termin dauerhaft beenden</button> : null}
            <button className="btn g" onClick={() => setModal(null)}>Zurück</button>
          </div></div>);
        return;
      }
      return;
    }
    // admin
    if (s.state === "free") {
      const wd = (parseIso(date).getDay() + 6) % 7;
      const schlussMin = (wd < 5 ? 20 : 19) * 60;
      setModal(<div className="modal"><h2>Freier Slot: {when}</h2>
        <div className="col">
          <button className="btn p" onClick={() => { const startZelle = s.hour; setModal(<AdminBuchen students={(overview || []).map((r) => ({ id: r.id, name: r.name }))}
            startHour={startZelle} schlussMin={schlussMin} api={api} onClose={() => setModal(null)}
            onSubmit={(sid, m, vonMin, d, fest, ohneMail) => act("adminBook", { date, hour: vonMin / 60, studentId: sid, mode: m, dauerMin: d, fest, ohneMail })} />); }}>
            ✏️ Termin für Schüler eintragen
          </button>
          <button className="btn p" onClick={() => { const startZelle = s.hour; setModal(<ProbeForm when={when} startHour={startZelle} schlussMin={schlussMin}
            titel="🎓 Probestunde eintragen" hinweisText="Für einen Interessenten ohne Zugang. E-Mail ist freiwillig – mit E-Mail geht sofort eine Bestätigung raus, ohne sagst du selbst Bescheid." knopf="Eintragen & bestätigen" emailOptional
            onClose={() => setModal(null)}
            onSubmit={async (name, email, m, vonMin, dauerMin) => {
              const d = await api("adminProbe", { date, hour: vonMin / 60, name, email, mode: m, dauerMin });
              if (d.ok) { setModal(null); showToast(String(d.message || "Probestunde eingetragen ✓")); extrasDirty.current = true; void loadWeek(); return ""; }
              return String(d.error || "Fehler.");
            }} />); }}>
            🎓 Probestunde für Interessent eintragen
          </button>
          <button className="btn p" onClick={() => { const startZelle = s.hour; setModal(<BlockWahl when={when} startHour={startZelle} schlussMin={schlussMin}
            onClose={() => setModal(null)} onSubmit={(vonMin, d, titel, vorlaufMin) => act("block", { date, hour: vonMin / 60, dauerMin: d, titel, vorlaufMin })} />); }}>
            ⛔ Blockieren / eigener Termin (nur dieses Datum)
          </button>
          <button className="btn p" onClick={() => { const startZelle = s.hour; setModal(<BlockWahl when={when} startHour={startZelle} schlussMin={schlussMin} wochentag={DAYS[wd]}
            onClose={() => setModal(null)} onSubmit={(vonMin, d) => act("blockWeekly", { date, hour: vonMin / 60, dauerMin: d })} />); }}>
            ⛔ Jeden {DAYS[wd]} dauerhaft blockieren
          </button>
          <button className="btn g" onClick={() => setModal(null)}>Abbrechen</button>
        </div></div>);
      return;
    }
    if (s.state === "block") {
      const wd = (parseIso(date).getDay() + 6) % 7;
      setModal(<div className="modal"><h2>{s.name ? `🔒 ${s.name}` : "Geblockter Slot"}</h2><p>{when}</p>
        <p>{s.weekly ? `Dauerhaft geblockt – jeden ${DAYS[wd]}.` : s.name
          ? "Dein privater Termin – die Familien sehen hier nur „belegt“."
          : "Nur an diesem Datum geblockt."}</p>
        <div className="acts"><button className="btn g" onClick={() => setModal(null)}>Abbrechen</button>
          <button className="btn p" onClick={() => act(s.weekly ? "unblockWeekly" : "unblock", { date, hour: s.hour })}>{s.weekly ? "Dauerhaft freigeben" : "Freigeben"}</button></div></div>);
      return;
    }
    if (s.state === "req") {
      setModal(<div className="modal"><h2>Anfrage bestätigen</h2><p><b>{s.name}</b> · {when}{s.mode ? " · " + modeText(s.mode) : ""}</p>
        {s.fixed ? <div className="okbox">Wird ab jetzt <b>jede Woche</b> als fester Termin eingetragen.</div> : null}
        <div className="col">
          <button className="btn p" onClick={() => act("adminConfirm", { date, hour: s.hour })}>Bestätigen &amp; Mail</button>
          <button className="btn g" onClick={() => act("adminConfirm", { date, hour: s.hour, ohneMail: true })}>Bestätigen OHNE Mail</button>
          <button className="btn r" onClick={() => act("adminReject", { date, hour: s.hour })}>Absagen &amp; Mail</button>
          <button className="btn g" onClick={() => act("adminReject", { date, hour: s.hour, ohneMail: true })}>Absagen OHNE Mail</button>
          <button className="btn g" onClick={() => setModal(null)}>Abbrechen (Fenster schließen)</button>
        </div></div>);
      return;
    }
    if (s.state === "busy") {
      setModal(<div className="modal"><h2>Termin von {s.name}</h2><p><b>{s.name}</b> · {when}{s.mode ? " · " + modeText(s.mode) : ""}</p>
        <div className="okbox">„Absagen“ verrechnet fair (Guthaben/Plus) + Mail an die Familie. „Ohne Mail“ macht dasselbe, aber still – für versehentlich eingetragene Termine.</div>
        <div className="col">
          <button className="btn p" onClick={() => openVerschieben(date, s, when)}>🔀 Verschieben (anderer Tag / andere Zeit)</button>
          <button className="btn p" onClick={() => act("adminCancel", { date, hour: s.hour })}>Diese Stunde absagen (mit Mail)</button>
          <button className="btn g" onClick={() => act("adminCancel", { date, hour: s.hour, ohneMail: true })}>Absagen OHNE Mail (aus Versehen eingetragen)</button>
          {s.fixed ? <button className="btn r" onClick={() => act("endFixed", { date, hour: s.hour })}>Festen Termin dauerhaft beenden</button> : null}
          <button className="btn g" onClick={() => setModal(null)}>Zurück</button>
        </div></div>);
    }
  }

  // Termin verschieben statt absagen: gleiche Stunde, neuer Tag/Zeit –
  // ohne Guthaben-Hin-und-Her. Fehler (z. B. Ziel belegt) bleiben im
  // Formular stehen, damit Kleana einfach eine andere Zeit wählt.
  function openVerschieben(date: string, s: Slot, when: string) {
    setModal(<VerschiebenForm when={when} name={s.name || "Schüler"} fixed={!!s.fixed}
      date={date} startHour={s.hour} dauerMin={s.dauer || 60}
      onClose={() => setModal(null)}
      onSubmit={async (zielDatum, vonMin, dauerMin, ohneMail, dauerhaft) => {
        const d = await api("adminMove", { date, hour: s.hour, zielDatum, zielHour: vonMin / 60, dauerMin, ohneMail, dauerhaft });
        if (d.ok) { setModal(null); showToast(String(d.message || "Verschoben ✓")); extrasDirty.current = true; void loadWeek(); return ""; }
        return String(d.error || "Fehler.");
      }} />);
  }
  function openProbe(date: string, hour: number, when: string) {
    const wd = (parseIso(date).getDay() + 6) % 7;
    const schlussMin = (wd < 5 ? 20 : 19) * 60;
    setModal(<ProbeForm when={when} startHour={hour} schlussMin={schlussMin} onClose={() => setModal(null)} onSubmit={async (name, email, m, vonMin, dauerMin) => {
      const d = await api("requestProbe", { date, hour: vonMin / 60, mode: m, name, email, dauerMin });
      if (d.ok) { setModal(null); showToast(String(d.message || "Probestunde angefragt ✓")); return ""; }
      return String(d.error || "Fehler.");
    }} />);
  }
  // Handy: aufgeräumtes Menü hinter dem ☰-Knopf statt vieler kleiner Knöpfe
  function openMobilMenu() {
    setModal(<div className="modal"><h2>Menü</h2>
      <div className="col">
        <a className="btn g" style={{ textDecoration: "none", textAlign: "center" }} href="/app-installieren">📱 Als App installieren</a>
        {session && <button className="btn g" onClick={() => { setModal(null); openPassword(); }}>Passwort ändern</button>}
        {session && <button className="btn g" onClick={() => { setModal(null); saveSession(null); setBalance(null); setOverview(null); }}>Abmelden ({session.name})</button>}
        <a className="btn g" style={{ textDecoration: "none", textAlign: "center" }} href="https://lernemitanna.de">← Zur Website</a>
        <button className="btn p" onClick={() => setModal(null)}>Schließen</button>
      </div></div>);
  }
  function openPassword() {
    setModal(<ChangePassword onClose={() => setModal(null)} onSave={async (pw) => {
      const d = await api("changePassword", { password: pw });
      if (d.ok) { setModal(null); showToast("Passwort geändert ✓"); return ""; }
      return String(d.error || "Fehler.");
    }} />);
  }
  // Teams-Link setzen: pro Schüler oder (ohne studentId) als Standard für alle
  function teamsBearbeiten(studentId: string | null, name: string, aktuell?: string | null) {
    const eingabe = window.prompt(
      studentId
        ? `Teams-Link für ${name}\n(leer lassen = Standard-Link verwenden):`
        : "Dein Standard-Teams-Link (gilt für alle Schüler ohne eigenen Link).\nIn Teams: Besprechung erstellen → Link kopieren → hier einfügen.\nLeer lassen = entfernen:",
      aktuell || "");
    if (eingabe === null) return;
    void act("setTeamsLink", { studentId, link: eingabe.trim() });
  }
  // Kompletter Stundenverlauf: Die Zähler zeigen nur OFFENE Stunden – hier
  // sieht die Familie jede Bewegung mit Datum, auch schon ausgeglichene
  // (abgesagt, nachgeholt, verrechnet, verfallen). Kleana öffnet über den
  // Schülernamen in der Übersicht GENAU dieselbe Ansicht (mit studentId).
  async function verlaufZeigen(studentId?: string, name?: string) {
    const titel = `📒 Stundenverlauf${name ? ` – ${name}` : ""}`;
    setModal(<div className="modal"><h2>{titel}</h2><p>Wird geladen …</p></div>);
    const d = await api("stundenVerlauf", studentId ? { studentId } : {});
    if (!d.ok) { info("Stundenverlauf", "", String(d.error || "Fehler.")); return; }
    const es = (d.eintraege as { wann: string; art: string; text: string }[]) || [];
    const farbe: Record<string, string> = {
      minus: "#C03A31", verfallen: "#8a949c", verschoben: "#8a949c",
      minusAusgleich: "#127a5c", nachEingeloest: "#127a5c", plus: "#127a5c",
      nach: "#3E7BB6", plusVerrechnet: "#3E7BB6",
    };
    setModal(<div className="modal histmodal"><h2>{titel}</h2>
      <p style={{ margin: "0 0 8px", color: "#666", fontSize: 14 }}>
        Jede Bewegung {name ? "des Stundenkontos" : "deines Stundenkontos"}, neueste zuerst – auch schon
        ausgeglichene Stunden. Die Zähler {name ? "in der Übersicht" : "oben"} zeigen nur die offenen.
      </p>
      {es.length === 0 ? <p>Noch keine Einträge – hier erscheint alles, sobald mal eine Stunde abgesagt oder nachgeholt wird.</p> : (
        <div style={{ maxHeight: 420, overflowY: "auto" }}>
          {es.map((e, i) => (
            <div key={i} style={{ borderBottom: "1px solid var(--line)", padding: "8px 0" }}>
              <div style={{ fontWeight: 700 }}>{e.wann}</div>
              <div style={{ fontSize: 13, color: farbe[e.art] || "#666" }}>{e.text}</div>
            </div>
          ))}
        </div>
      )}
      <div className="acts"><button className="btn g" onClick={() => setModal(null)}>Schließen</button></div></div>);
  }

  // Gesendete Mails direkt in der App zeigen – Kleana wusste das
  // Resend-Konto nicht mehr; der Server holt die Liste selbst ab.
  async function mailProtokollZeigen() {
    setModal(<div className="modal"><h2>📧 Gesendete Mails</h2><p>Wird geladen …</p></div>);
    const d = await api("mailProtokoll");
    if (!d.ok) { info("Gesendete Mails", "", String(d.error || "Fehler.")); return; }
    const mails = (d.mails as { an: string; betreff: string; wann: string; status: string }[]) || [];
    const statusDe: Record<string, string> = {
      delivered: "✓ zugestellt", sent: "gesendet", opened: "✓ geöffnet", clicked: "✓ Link geklickt",
      bounced: "⚠️ unzustellbar", complained: "⚠️ Spam-Beschwerde", delivery_delayed: "verzögert",
    };
    const wannDe = (iso: string) => { try { return new Date(iso).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch { return iso; } };
    setModal(<div className="modal histmodal"><h2>📧 Gesendete Mails</h2>
      <p style={{ margin: "0 0 8px", color: "#666", fontSize: 14 }}>Die letzten {mails.length} Mails, neueste zuerst.</p>
      {mails.length === 0 ? <p>Keine Mails gefunden.</p> : (
        <div style={{ maxHeight: 420, overflowY: "auto" }}>
          {mails.map((m, i) => (
            <div key={i} style={{ borderBottom: "1px solid var(--line)", padding: "8px 0" }}>
              <div style={{ fontWeight: 700 }}>{m.betreff}</div>
              <div style={{ fontSize: 13, color: "#666" }}>an {m.an} · {wannDe(m.wann)}{m.status ? ` · ${statusDe[m.status] || m.status}` : ""}</div>
            </div>
          ))}
        </div>
      )}
      <div className="acts"><button className="btn p" onClick={() => setModal(null)}>Schließen</button></div></div>);
  }
  // Übersicht aller Probestunden: kommende oben, die letzten 60 Tage darunter.
  async function probenZeigen() {
    setModal(<div className="modal"><h2>🎓 Probestunden</h2><p>Wird geladen …</p></div>);
    const d = await api("probeListe");
    if (!d.ok) { info("Probestunden", "", String(d.error || "Fehler.")); return; }
    const heute = String(d.heute || "");
    const proben = (d.proben as { date: string; hour: number; dauerMin: number; name: string; email: string | null; mode: string | null; status: string }[]) || [];
    const statusDe: Record<string, string> = { bestaetigt: "✓ bestätigt", angefragt: "⏳ noch bestätigen", abgesagt: "✕ abgesagt" };
    const zeile = (p: typeof proben[number], i: number) => (
      <div key={i} style={{ borderBottom: "1px solid var(--line)", padding: "8px 0" }}>
        <div style={{ fontWeight: 700 }}>{p.name}{p.mode ? ` ${modeEmoji(p.mode)}` : ""}</div>
        <div style={{ fontSize: 13, color: "#666" }}>
          {DAYS[(parseIso(p.date).getDay() + 6) % 7]} {dm(parseIso(p.date))} {fmtZeit(p.hour)}–{minZuZeit(Math.round(p.hour * 60) + p.dauerMin)} · {statusDe[p.status] || p.status}
        </div>
        {p.email && <div style={{ fontSize: 12, color: "#8a949c" }}>{p.email}</div>}
      </div>
    );
    const kommend = proben.filter((p) => p.date >= heute && p.status !== "abgesagt");
    const alt = proben.filter((p) => p.date < heute || p.status === "abgesagt").reverse();
    setModal(<div className="modal histmodal"><h2>🎓 Probestunden</h2>
      <div style={{ maxHeight: 440, overflowY: "auto" }}>
        <p style={{ margin: "0 0 4px", fontWeight: 700 }}>Kommende</p>
        {kommend.length === 0 ? <p style={{ color: "#666", fontSize: 14 }}>Keine Probestunde geplant. Eintragen: freien Slot antippen → „🎓 Probestunde“.</p> : kommend.map(zeile)}
        {alt.length > 0 && <>
          <p style={{ margin: "14px 0 4px", fontWeight: 700 }}>Vergangene &amp; abgesagte (letzte 60 Tage)</p>
          {alt.map(zeile)}
        </>}
      </div>
      <div className="acts"><button className="btn p" onClick={() => setModal(null)}>Schließen</button></div></div>);
  }
  // Namen ändern – z. B. wenn zwei Schüler gleich heißen (zwei Sophies) und
  // in Anfragen/Listen nicht auseinanderzuhalten sind. Der Name ist zugleich
  // der Anmeldename; Login per E-Mail-Adresse geht unabhängig davon weiter.
  function nameBearbeiten(r: OverviewRow) {
    const eingabe = window.prompt(
      `Neuer Name für „${r.name}“\n\nTipp bei doppelten Vornamen: Nachnamen oder Kürzel anhängen, z. B. „Sophie M.“.\nDer Name ist auch der Anmeldename – bitte der Familie Bescheid geben (Login per E-Mail geht weiterhin).`,
      r.name);
    if (eingabe === null) return;
    void act("renameStudent", { studentId: r.id, name: eingabe.trim() });
  }
  // Neue E-Mail-Adresse der Familie eintragen – dorthin gehen dann alle
  // Benachrichtigungen. Name und Passwort bleiben unverändert.
  function emailBearbeiten(r: OverviewRow) {
    const eingabe = window.prompt(
      `Neue E-Mail-Adresse für „${r.name}“\n\nAlle Benachrichtigungen gehen danach an die neue Adresse. Name und Passwort bleiben gleich.`,
      r.email || "");
    if (eingabe === null || !eingabe.trim()) return;
    void act("changeEmail", { studentId: r.id, email: eingabe.trim() });
  }
  // Passwort vergessen: Kleana erzeugt ein frisches und schickt es der
  // Familie selbst (z. B. per WhatsApp). Kein „Passwort vergessen"-Mailweg –
  // die Familien laufen ohnehin über Kleana.
  async function passwortNeu(r: OverviewRow) {
    if (busy) return;
    setBusy(true); setModal(null);
    const d = await api("resetPassword", { studentId: r.id });
    setBusy(false);
    if (d.ok) {
      info("Neues Passwort ✓", `Für ${r.name} gilt ab sofort:\n\nPasswort: ${d.password}\nAnmeldename: ${r.name} (oder die E-Mail-Adresse)\nAdresse: lernflix.lernemitanna.de/kalender\n\nBitte selbst weitergeben (z. B. per WhatsApp). Das alte Passwort gilt nicht mehr. Nach dem Login am besten ändern lassen (Menü → Passwort ändern).`);
    } else showToast(String(d.error || "Fehler."));
  }
  function confirmPasswort(r: OverviewRow) {
    setModal(<div className="modal"><h2>Neues Passwort</h2><p>Neues Passwort für <b>{r.name}</b> erzeugen? Das alte Passwort funktioniert danach nicht mehr. Das neue bekommst du angezeigt und schickst es der Familie selbst.</p>
      <div className="acts"><button className="btn g" onClick={() => setModal(null)}>Abbrechen</button>
        <button className="btn p" onClick={() => void passwortNeu(r)}>Neues Passwort erzeugen</button></div></div>);
  }
  function confirmRemove(r: OverviewRow) {
    setModal(<div className="modal"><h2>Schüler entfernen</h2><p>Möchtest du <b>{r.name}</b> wirklich entfernen? Der Zugang wird sofort gesperrt und aus der Übersicht ausgeblendet. Verträge, Zahlungen, Termine und der Klassenzimmer-Verlauf bleiben erhalten – bei Bedarf ist das jederzeit unter „Entfernte Schüler“ wiederherstellbar.</p>
      <div className="acts"><button className="btn g" onClick={() => setModal(null)}>Abbrechen</button>
        <button className="btn r" onClick={() => act("deleteStudent", { studentId: r.id })}>Entfernen</button></div></div>);
  }

  function openRequest(r: ReqRow) {
    // Fester Termin: Die Familie hat einen konkreten Starttag angeklickt
    // (r.ab, z. B. „ab 07.10."). Liegt er in der Zukunft, ist ER der Termin –
    // vorher sprang das Fenster zum NÄCHSTEN Wochentag und zeigte damit ein
    // anderes Datum als die Anfrage-Mail.
    const date = r.date || (r.ab && r.ab > today ? r.ab : nextWeekdayDate(r.weekday ?? 0));
    const hour = r.hour;
    const dt = parseIso(date);
    const when = `${DAYS[(dt.getDay() + 6) % 7]} ${dm(dt)} um ${fmtZeit(hour)}`;
    const kindLbl = r.kind === "fix" ? "Fester wöchentlicher Termin" : r.kind === "probe" ? "Probestunde" : "Extra-/Nachholstunde";
    jumpTo(date);
    setModal(<div className="modal"><h2>Anfrage bestätigen</h2><p><b>{r.who}</b> · {when}</p>
      {r.mail ? <p style={{ margin: "0 0 6px", color: "#8a949c", fontSize: 14 }}>{r.mail}</p> : null}
      <p style={{ margin: "0 0 8px" }}>{kindLbl}{r.mode ? " · " + modeText(r.mode) : ""}</p>
      {r.kind === "fix" ? <div className="okbox">Wird ab <b>{DAYS[(dt.getDay() + 6) % 7]} {dm(dt)}</b> <b>jede Woche</b> als fester Termin eingetragen.</div> : null}
      <div className="col">
        <button className="btn p" onClick={() => act("adminConfirm", { date, hour })}>Bestätigen &amp; Mail</button>
        <button className="btn g" onClick={() => act("adminConfirm", { date, hour, ohneMail: true })}>Bestätigen OHNE Mail</button>
        <button className="btn r" onClick={() => act("adminReject", { date, hour })}>Absagen &amp; Mail</button>
        <button className="btn g" onClick={() => act("adminReject", { date, hour, ohneMail: true })}>Absagen OHNE Mail</button>
        <button className="btn g" onClick={() => setModal(null)}>Abbrechen (Fenster schließen)</button>
      </div></div>);
  }

  function chooseMode(action: string, date: string, hour: number, title: string) {
    // Spätestes Ende: Ladenschluss (Mo–Fr 20:00, Sa/So 19:00)
    const wd = (parseIso(date).getDay() + 6) % 7;
    const schlussMin = (wd < 5 ? 20 : 19) * 60;
    setModal(<BuchungsWahl title={title} startHour={hour} schlussMin={schlussMin}
      onClose={() => setModal(null)}
      onSubmit={(m, vonMin, d) => act(action, { date, hour: vonMin / 60, mode: m, dauerMin: d })} />);
  }

  function openAddStudent() {
    setModal(<AddStudent onClose={() => setModal(null)} onCreate={async (name, email) => {
      const d = await api("createStudent", { name, email });
      if (d.ok) { extrasDirty.current = true; await loadWeek(); setModal(null); info("Schüler angelegt ✓", String(d.message || "")); return ""; }
      return String(d.error || "Fehler.");
    }} />);
  }

  // Datei zum Herunterladen anbieten (Export als eigene Sicherheitskopie)
  function herunterladen(inhalt: string, dateiname: string, typ: string) {
    const blob = new Blob([inhalt], { type: typ });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = dateiname; document.body.appendChild(a); a.click();
    a.remove(); URL.revokeObjectURL(url);
  }
  async function kalenderCsvExportieren() {
    if (exportLaeuft) return;
    setExportLaeuft(true);
    const d = await api("exportKalenderCsv", {});
    setExportLaeuft(false);
    if (d.ok) { herunterladen(String(d.csv), String(d.dateiname || "kalenderstand.csv"), "text/csv;charset=utf-8"); showToast("Heruntergeladen ✓"); }
    else showToast(String(d.error || "Export fehlgeschlagen."));
  }
  async function geloeschteLaden() {
    setGeloeschteOffen(!geloeschteOffen);
    if (geloeschte === null) {
      const d = await api("deletedStudents", {});
      if (d.ok) setGeloeschte((d.students as { id: string; name: string; deletedAt: string }[]) || []);
    }
  }
  async function wiederherstellen(id: string, name: string) {
    if (busy) return;
    setBusy(true);
    const d = await api("restoreStudent", { studentId: id });
    setBusy(false);
    if (d.ok) {
      setGeloeschte((alt) => (alt || []).filter((x) => x.id !== id));
      info("Wiederhergestellt ✓", `${name} kann sich wieder einloggen.\n\nNeues Passwort: ${d.password}\n\nBitte selbst weitergeben – am besten gleich danach vom Schüler ändern lassen (Menü → Passwort ändern).`);
      extrasDirty.current = true;
      void loadWeek();
    } else showToast(String(d.error || "Fehler."));
  }

  // Mini-Monatskalender wie in Outlook (Seitenleiste am PC, Aufklapper am
  // Handy). Tag anklicken springt zur Woche; onPick schließt den Aufklapper.
  function miniKalender(onPick?: () => void) {
    return (<>
      <div className="mnav"><button onClick={() => setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1))}>‹</button>
        <b>{MONTHS[viewMonth.getMonth()]} {viewMonth.getFullYear()}</b>
        <button onClick={() => setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1))}>›</button></div>
      <div className="minikal">
        <div className="mk-wd">{["M", "D", "M", "D", "F", "S", "S"].map((w, i) => <span key={i}>{w}</span>)}</div>
        {monthWeeks.map((w) => (
          <div key={w.key} className={"mk-woche" + (w.on ? " on" : "")}>
            {w.tage.map((t) => (
              <button key={t.iso} className={"mk-tag" + (t.aussen ? " aus" : "") + (t.iso === today ? " heute" : "")}
                onClick={() => { jumpTo(t.iso); onPick?.(); }}>{t.nr}</button>
            ))}
          </div>
        ))}
      </div>
    </>);
  }

  // Eine Tagesspalte der Outlook-Ansicht (Woche am PC, Einzeltag am Handy):
  // Hintergrund-Zellen (frei klickbar) + schwebende Termin-Blöcke; Absagen
  // erscheinen für Kleana als rote Info-Blöcke, der Zeitraum bleibt buchbar.
  function tagSpalte(d: Day) {
    const events: { start: number; dauer: number; s: Slot }[] = [];
    const seen = new Set<number>();
    d.slots.forEach((sl) => {
      if (sl.state !== "busy" && sl.state !== "req" && sl.state !== "block") return;
      const start = sl.cont && sl.anchor != null ? sl.anchor : sl.hour;
      if (seen.has(start)) return;
      seen.add(start);
      events.push({ start, dauer: sl.dauer || 30, s: { ...sl, hour: start, cont: false, anchor: undefined } });
    });
    return (
      <div key={d.date} className="otag">
        {HOURS.map((h) => {
          const sl = d.slots.find((x) => x.hour === h) || { hour: h, state: "closed" };
          const frei = sl.state === "free";
          // Ist der Filter "frei / buchbar" aktiv, bekommen die freien Zellen
          // selbst eine kraeftige Farbe (+ das Wort "frei" zur vollen Stunde).
          // Nur das Belegte auszublenden reichte nicht: uebrig blieb eine
          // blasse, leere Flaeche, und niemand verstand, was nun frei ist.
          const zeigeFrei = frei && filterCls === "free";
          const cls = sl.state === "closed" ? " zu" : sl.state === "past" ? " vorbei"
            : frei ? " frei" + (zeigeFrei ? " freiAn" + (h % 1 === 0 ? " freiWort" : "") : "") : "";
          return <div key={h} className={"ozelle" + cls} onClick={frei ? () => onSlot(d.date, sl) : undefined} />;
        })}
        {(d.absagen || []).map((ab, i) => {
          const dim = filterCls && filterCls !== "abges" ? " dim" : "";
          return (
            <button key={"ab" + i} className={"oblock abges" + dim}
              style={{ top: (ab.start - 8) * STUNDE_PX, height: Math.max(18, (ab.dauer / 60) * STUNDE_PX - 2) }}
              title="Abgesagt – der Zeitraum ist wieder frei"
              onClick={() => { const zelle = d.slots.find((x) => x.hour === Math.floor(ab.start * 2) / 2); if (zelle) onSlot(d.date, zelle); }}>
              <span className="obtitel">✗ {ab.name}</span>
              {ab.dauer >= 30 && <span className="obzeit">{fmtZeit(ab.start)}–{minZuZeit(Math.round(ab.start * 60) + ab.dauer)} · abgesagt</span>}
            </button>
          );
        })}
        {/* Schulfrei: der feste Termin fällt aus (Ferien/Feiertag) – grau und
            nicht klickbar, damit darunter weiter eine Einzelstunde buchbar ist */}
        {(d.schulfrei || []).map((sf, i) => (
          <div key={"sf" + i} className={"oblock schulfrei" + (filterCls && filterCls !== "schulfrei" ? " dim" : "")}
            style={{ top: (sf.start - 8) * STUNDE_PX, height: Math.max(18, (sf.dauer / 60) * STUNDE_PX - 2), pointerEvents: "none" }}
            title={`${sf.name}: kein Unterricht – ${sf.grund} (im Vertrag herausgerechnet)`}>
            <span className="obtitel">🏖️ {sf.name}</span>
            {sf.dauer >= 30 && <span className="obzeit">schulfrei · {sf.grund}</span>}
          </div>
        ))}
        {events.map((ev) => {
          const v = cellView(ev.s, role);
          const dim = filterCls && v.cls !== filterCls ? " dim" : "";
          return (
            <button key={ev.start} className={"oblock " + v.cls + dim}
              style={{ top: (ev.start - 8) * STUNDE_PX, height: Math.max(18, (ev.dauer / 60) * STUNDE_PX - 2) }}
              onClick={() => onSlot(d.date, ev.s)}>
              <span className="obtitel">{v.label || "Belegt"}</span>
              {ev.dauer >= 30 && <span className="obzeit">{fmtZeit(ev.start)}–{minZuZeit(Math.round(ev.start * 60) + ev.dauer)}</span>}
            </button>
          );
        })}
      </div>
    );
  }

  // ---- Sidebar-Wochenliste des Monats ----
  const monthWeeks: { key: string; on: boolean; tage: { iso: string; nr: number; aussen: boolean }[] }[] = [];
  {
    const last = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 0);
    let m = mondayOf(viewMonth);
    while (m <= last) {
      const tage = Array.from({ length: 7 }, (_, i) => {
        const t = addDays(m, i);
        return { iso: iso(t), nr: t.getDate(), aussen: t.getMonth() !== viewMonth.getMonth() };
      });
      monthWeeks.push({ key: iso(m), on: iso(m) === iso(weekStart), tage });
      m = addDays(m, 7);
    }
  }
  const role = session?.role || "public";
  const legend = buildLegend(role);
  const wEnd = addDays(weekStart, 6);
  const effSel = days.find((d) => d.date === selDay) ? selDay : (days.find((d) => d.date === today)?.date || days[0]?.date || "");
  function jumpTo(dateStr: string) {
    const d = parseIso(dateStr);
    setWeekStart(mondayOf(d)); setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1)); setSelDay(dateStr);
    // „ansehen" in den Listen: Ist die Zielwoche schon offen, änderte sich
    // bisher sichtbar NICHTS (die Listen stehen über dem Kalender) – Kleana
    // dachte, der Knopf sei kaputt. Deshalb immer zum Kalender rollen.
    setTimeout(() => document.querySelector(".titelbtn")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  }
  function nextWeekdayDate(wd: number) { const t = new Date(); t.setHours(0, 0, 0, 0); for (let i = 0; i < 14; i++) { const x = addDays(t, i); if ((x.getDay() + 6) % 7 === wd) return iso(x); } return iso(t); }

  return (
    <div className="kal">
      
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="wrap">
        <div className="hdr">
          <h1>Terminkalender</h1>
          <div className="sp">
            <a className="back nurdesk" href="https://lernemitanna.de">← lernemitanna.de</a>
            <a className="btn g sm applink nurdesk" style={{ textDecoration: "none" }} href="/app-installieren">📱 Als App</a>
            {session
              ? <>{session.role === "admin" && <a className="btn g sm" style={{ textDecoration: "none" }} href="/admin" title="Zur Admin-Übersicht: Kalender, Finanzheft, Verträge, …">🏠 Übersicht</a>}{meinTeams && session.role !== "admin" && <a className="btn p sm" style={{ textDecoration: "none" }} href={meinTeams} target="_blank" rel="noreferrer" title="Deine Video-Stunde in Microsoft Teams öffnen">📹 Teams</a>}<a className="btn p sm" style={{ textDecoration: "none" }} href="/klassenzimmer">🏫 Klassenzimmer</a>{session.role === "admin" && pushStatus && (
                  <button className="btn g sm"
                    title={pushStatus === "an"
                      ? "Termin-Erinnerungen sind AN: ca. 15 Minuten vor jedem Termin kommt eine Nachricht auf dieses Gerät. Tippen zum Ausschalten."
                      : "Termin-Erinnerungen einschalten: ca. 15 Minuten vor jedem Termin eine Nachricht auf dieses Gerät."}
                    onClick={() => void (pushStatus === "an" ? erinnerungenAus() : erinnerungenAn())}>
                    {pushStatus === "an" ? "🔔 an" : "🔕 aus"}
                  </button>
                )}<span className="who nurdesk">{session.name} · {session.role === "admin" ? "Kleana" : "Schüler"}</span><button className="btn g sm nurdesk" onClick={openPassword}>Passwort</button><button className="btn g sm nurdesk" onClick={() => { saveSession(null); setBalance(null); setOverview(null); }}>Abmelden</button></>
              : <button className="btn p sm" onClick={openLogin}>Einloggen</button>}
            <button className="btn g sm nurmobil" aria-label="Menü öffnen" onClick={openMobilMenu}>☰</button>
          </div>
        </div>

        {/* Kalender-Hinweis von Kleana (z. B. Abwesenheits-Woche) – für alle */}
        {hinweis && <div className="warn">📢 {hinweis}</div>}

        {!session && <div className="hint"><b>Neu hier?</b> Klick auf einen freien Slot, um eine <b>Probestunde</b> anzufragen (ohne Anmeldung).</div>}

        {session && nextLesson && nextLesson.id !== stundeWeg && (
          <StundenLeiste lesson={nextLesson} istLehrerin={session.role === "admin"}
            onWeg={() => { setStundeWeg(nextLesson.id); try { localStorage.setItem("lma_stunde_weg", nextLesson.id); } catch { } }} />
        )}

        {balance && (
          <div className="balance">
            {balance.fix && balance.fix.length > 0 && balance.fix.map((f, i) => (
              <button key={i} className="pill fixpill" title="Zum Termin springen" onClick={() => { const d = nextWeekdayDate(f.weekday); jumpTo(d); }}>
                Fester Termin: {DAYS[f.weekday]} {fmtZeit(f.hour)}{f.dauer && f.dauer !== 60 ? ` (${f.dauer} Min.)` : ""}{f.mode ? " " + modeEmoji(f.mode) : ""}
              </button>
            ))}
            <span className="lbl">Deine Stunden:</span>
            <span className="pill"><span className="m">Minus {balance.minus}/{MAX_MINUS}</span><span className="tip"><b>Minus-Stunden:</b><br />{zeilenListe(balance.dates.minus)}</span></span>
            <span className="pill"><span className="p">Plus {balance.plus}</span><span className="tip"><b>Plus-Stunden:</b><br />{zeilenListe(balance.dates.plus)}</span></span>
            <span className="pill"><span className="n">Gutschrift (Kleana) {balance.nach}</span><span className="tip"><b>Gutschrift von Kleana (kostenlos nachholbar):</b><br />{zeilenListe(balance.dates.nach)}</span></span>
            <button className="pill" style={{ cursor: "pointer", font: "inherit" }}
              title="Der komplette Verlauf deines Stundenkontos – auch schon ausgeglichene Stunden"
              onClick={() => void verlaufZeigen()}>📒 Verlauf</button>
          </div>
        )}
        {/* Fruehwarnung: nur noch eine Gutschrift frei (Punkt 1) */}
        {role === "student" && balance?.rate && (() => {
          const r = balance.rate;
          const mName = MONTHS[Number(r.monat.slice(5, 7)) - 1] || "";
          // Kleanas Wunsch: OHNE Betrag – die Familie kennt ihre Rate,
          // und nicht jeder, der aufs Handy schaut, muss sie mitlesen.
          if (r.status === "fehlt") return (
            <div className="warn" style={{ margin: "10px 0" }}>
              ⚠️ {mName}-Rate noch offen – bitte überweisen, sonst pausiert der Unterricht.
              {" "}{r.inhaber}{r.iban ? <> · IBAN <b>{r.iban}</b></> : null} · Verwendungszweck: „{r.zweck}“
            </div>
          );
          if (r.status === "faellig") return (
            <div className="okbox" style={{ margin: "10px 0" }}>
              💶 {mName}-Rate – bitte bis zum <b>10.</b> überweisen.
              {" "}{r.inhaber}{r.iban ? <> · IBAN <b>{r.iban}</b></> : null} · Verwendungszweck: „{r.zweck}“
            </div>
          );
          return (
            <div className="okbox" style={{ margin: "10px 0" }}>
              ✓ {mName}-Rate erledigt – danke!
            </div>
          );
        })()}
        {role === "student" && balance && balance.minus >= WARNUNG_AB_MINUS && (
          <div className="warn" style={{ margin: "10px 0" }}>
            {balance.minus >= MAX_MINUS
              ? <>Dein Stundenkonto ist <b>voll ({MAX_MINUS}/{MAX_MINUS})</b>. Eine weitere Absage
                  wird <b>nicht</b> gutgeschrieben und verfällt. Buch am besten bald Nachholtermine.</>
              : <>Du hast <b>{balance.minus} offene Minus-Stunden</b> – nur noch{" "}
                  <b>{freieGutschriften({ minus_hours: balance.minus, plus_hours: 0, makeup_credits: 0 })}</b>{" "}
                  Gutschrift frei. Buch am besten bald Nachholtermine.</>}
          </div>
        )}

        {/* Wege zu den Seiten des Schuljahresmodells – sonst sind sie nur ueber
            die Adresszeile erreichbar. */}
        {role === "admin" && (
          <div className="overview" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <b style={{ marginRight: 4 }}>Schuljahr:</b>
            <a className="minibtn" style={{ textDecoration: "none" }} href="/vertraege">📄 Verträge</a>
            <a className="minibtn" style={{ textDecoration: "none" }} href="/zahlungen">💶 Zahlungen</a>
            <a className="minibtn" style={{ textDecoration: "none" }} href="/schuljahr">🏫 Schuljahr &amp; Ferien</a>
            <button className="minibtn" title="Welche Mails hat das System an die Familien geschickt?" onClick={() => void mailProtokollZeigen()}>📧 Gesendete Mails</button>
            <button className="minibtn" title="Eine Nachricht an alle Familien schicken – das System kennt die Adressen" onClick={() => { void (async () => {
              // Erst nachsehen, ob vom letzten Versand Nachzügler offen sind –
              // dann bietet das Fenster das automatische Nachsenden an.
              let nz: { betreff: string; text: string; adressen: string[] } | null = null;
              try {
                const st = await api("rundmailStatus");
                if (st.ok && st.nachzuegler) nz = st.nachzuegler as { betreff: string; text: string; adressen: string[] };
              } catch { /* ohne Status geht das Fenster trotzdem auf */ }
              setModal(
              <RundmailForm onClose={() => setModal(null)} aktuellerHinweis={hinweis} nachzuegler={nz}
                onHinweisLoeschen={() => {
                  void (async () => {
                    const d = await api("kalenderHinweis", { loeschen: true });
                    setModal(null);
                    if (d.ok) { setHinweis(null); showToast("Kalender-Hinweis entfernt."); }
                    else info("Hinweis", "", String(d.error || "Fehler."));
                  })();
                }}
                onNurHinweis={async (hinweisNeu) => {
                  const h = await api("kalenderHinweis", hinweisNeu);
                  if (!h.ok) return String(h.error || "Fehler.");
                  setHinweis(hinweisNeu.text);
                  setModal(null);
                  info("Kalender-Hinweis", "", String(h.message || "Gespeichert."));
                  return "";
                }}
                onSubmit={async (betreff, text, hinweisNeu, nurAn) => {
                  const d = await api("rundmail", { betreff, text, nurAn });
                  if (!d.ok) return String(d.error || "Fehler.");
                  let hinweisMeldung = "";
                  if (hinweisNeu) {
                    const h = await api("kalenderHinweis", hinweisNeu);
                    hinweisMeldung = h.ok ? ` ${String(h.message || "")}` : ` ⚠️ Der Kalender-Hinweis ließ sich nicht speichern: ${String(h.error || "")}`;
                    if (h.ok) setHinweis(hinweisNeu.text);
                  }
                  setModal(null);
                  info("Rundmail", "", String(d.message || "Gesendet.") + hinweisMeldung);
                  return "";
                }} />
              );
            })(); }}>📨 Rundmail an alle</button>
            <button className="minibtn" title="Ganze Tage komplett blockieren – z. B. während einer Reise kann dann niemand buchen" onClick={() => setModal(
              <TageBlockForm onClose={() => setModal(null)} onSubmit={async (von, bis) => {
                const d = await api("tageBlockieren", { von, bis });
                if (!d.ok) return String(d.error || "Fehler.");
                setModal(null);
                info("Tage blockieren", "", String(d.message || "Geblockt."));
                void loadWeek();
                return "";
              }} />
            )}>🚫 Tage blockieren</button>
            <button className="minibtn" title="Alle Probestunden: kommende und vergangene, mit Status" onClick={() => void probenZeigen()}>🎓 Probestunden</button>
          </div>
        )}

        {role === "admin" && overview && (
          <div className="overview">
            <div className="ovh"><h3>Übersicht: Plus- &amp; Minus-Stunden</h3><span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{teamsDefault && <a className="minibtn" style={{ textDecoration: "none" }} href={teamsDefault} target="_blank" rel="noreferrer" title="Deinen Teams-Raum jetzt öffnen">▶ Teams öffnen</a>}<button className="minibtn" onClick={() => teamsBearbeiten(null, "Standard", teamsDefault)} title={teamsDefault ? `Standard: ${teamsDefault}` : "Noch kein Standard-Teams-Link hinterlegt"}>{teamsDefault ? "🎦 Teams-Link ✓" : "🎦 Teams-Link"}</button><button className="minibtn" disabled={exportLaeuft} onClick={() => void kalenderCsvExportieren()} title="Eigene Sicherheitskopie: Minus-Stunden, fester Termin und alle Absagen/Nachholtermine als CSV herunterladen">{exportLaeuft ? "… lädt" : "📥 Kalenderstand als CSV"}</button><button className="minibtn" onClick={openAddStudent}>+ Neuen Schüler anlegen</button></span></div>
            <div className="otblwrap"><table className="otbl"><thead><tr><th>Schüler</th><th>Fester Termin</th><th>Minus</th><th>Plus</th><th>Nachhol</th><th></th></tr></thead>
              <tbody>{overview.map((r) => (<tr key={r.id}><td><button className="namebtn" title="Kompletten Stundenverlauf ansehen" onClick={() => void verlaufZeigen(r.id, r.name)}>{r.name}</button> <a className="kzlink" title={`Klassenzimmer von ${r.name} öffnen`} href={`/klassenzimmer?schueler=${r.id}`}>🏫</a> <button className="kzlink" style={{ border: 0, background: "none", cursor: "pointer", opacity: r.teams ? 1 : 0.45 }} title={r.teams ? `Eigener Teams-Link: ${r.teams}` : "Eigenen Teams-Link für diesen Schüler setzen (sonst gilt der Standard)"} onClick={() => teamsBearbeiten(r.id, r.name, r.teams)}>🎦</button> <button className="kzlink" style={{ border: 0, background: "none", cursor: "pointer" }} title={`Neues Passwort für ${r.name} erzeugen (wenn der Login nicht mehr klappt)`} onClick={() => confirmPasswort(r)}>🔑</button> <button className="kzlink" style={{ border: 0, background: "none", cursor: "pointer" }} title={`Namen von ${r.name} ändern (z. B. bei zwei gleichen Vornamen)`} onClick={() => nameBearbeiten(r)}>✏️</button> <button className="kzlink" style={{ border: 0, background: "none", cursor: "pointer" }} title={`E-Mail-Adresse von ${r.name} ändern`} onClick={() => emailBearbeiten(r)}>✉️</button>{r.email ? <div style={{ color: "#8a949c", fontSize: 12, marginTop: 2 }}>{r.email}</div> : null}</td><td>{r.fix}</td>
                <td><span className="stp"><button className="stpb" onClick={() => act("adjustBalance", { studentId: r.id, field: "minus", delta: -1 })}>−</button><span className={"tag htip " + (r.minus ? "m" : "z")}>{r.minus}<span className="tt"><b>Minus:</b><br />{zeilenListe(r.minusD)}</span></span><button className="stpb" onClick={() => act("adjustBalance", { studentId: r.id, field: "minus", delta: 1 })}>+</button></span></td>
                <td><span className="stp"><button className="stpb" onClick={() => act("adjustBalance", { studentId: r.id, field: "plus", delta: -1 })}>−</button><span className={"tag htip " + (r.plus ? "p" : "z")}>{r.plus}<span className="tt"><b>Plus:</b><br />{zeilenListe(r.plusD)}</span></span><button className="stpb" onClick={() => act("adjustBalance", { studentId: r.id, field: "plus", delta: 1 })}>+</button></span></td>
                <td><span className="stp"><button className="stpb" onClick={() => act("adjustBalance", { studentId: r.id, field: "makeup", delta: -1 })}>−</button><span className={"tag htip " + (r.nach ? "p" : "z")}>{r.nach}<span className="tt"><b>Gutschrift:</b><br />{zeilenListe(r.nachD)}</span></span><button className="stpb" onClick={() => act("adjustBalance", { studentId: r.id, field: "makeup", delta: 1 })}>+</button></span></td>
                <td><button className="rmv" title="Schüler entfernen" onClick={() => confirmRemove(r)}>✕</button></td></tr>))}
                {overview.length === 0 && <tr><td colSpan={6} style={{ color: "#999" }}>Noch keine Schüler. Lege oben rechts den ersten an.</td></tr>}
              </tbody></table></div>
            {/* Handy: dieselbe Übersicht als Karten – nichts scrollt seitlich */}
            <div className="ovcards">
              {overview.map((r) => (
                <div key={r.id} className="ovcard">
                  <div className="ovtop">
                    <button className="namebtn" title="Kompletten Stundenverlauf ansehen" onClick={() => void verlaufZeigen(r.id, r.name)}>{r.name}</button>
                    <a className="kzlink" title={`Klassenzimmer von ${r.name} öffnen`} href={`/klassenzimmer?schueler=${r.id}`}>🏫</a>
                    <button className="kzlink" style={{ border: 0, background: "none", cursor: "pointer", opacity: r.teams ? 1 : 0.45 }} title={r.teams ? `Eigener Teams-Link: ${r.teams}` : "Eigenen Teams-Link setzen"} onClick={() => teamsBearbeiten(r.id, r.name, r.teams)}>🎦</button>
                    <button className="kzlink" style={{ border: 0, background: "none", cursor: "pointer" }} title={`Neues Passwort für ${r.name} erzeugen`} onClick={() => confirmPasswort(r)}>🔑</button>
                    <button className="kzlink" style={{ border: 0, background: "none", cursor: "pointer" }} title={`Namen von ${r.name} ändern`} onClick={() => nameBearbeiten(r)}>✏️</button>
                    <button className="kzlink" style={{ border: 0, background: "none", cursor: "pointer" }} title={`E-Mail-Adresse von ${r.name} ändern`} onClick={() => emailBearbeiten(r)}>✉️</button>
                    <button className="rmv" title="Schüler entfernen" onClick={() => confirmRemove(r)}>✕</button>
                  </div>
                  {r.email ? <div style={{ color: "#8a949c", fontSize: 12 }}>{r.email}</div> : null}
                  {r.fix ? <div className="ovfix">Fester Termin: {r.fix}</div> : null}
                  <div className="ovzahlen">
                    <span className="ovz"><span className="ovl">Minus</span><button className="stpb" onClick={() => act("adjustBalance", { studentId: r.id, field: "minus", delta: -1 })}>−</button><span className={"tag " + (r.minus ? "m" : "z")}>{r.minus}</span><button className="stpb" onClick={() => act("adjustBalance", { studentId: r.id, field: "minus", delta: 1 })}>+</button></span>
                    <span className="ovz"><span className="ovl">Plus</span><button className="stpb" onClick={() => act("adjustBalance", { studentId: r.id, field: "plus", delta: -1 })}>−</button><span className={"tag " + (r.plus ? "p" : "z")}>{r.plus}</span><button className="stpb" onClick={() => act("adjustBalance", { studentId: r.id, field: "plus", delta: 1 })}>+</button></span>
                    <span className="ovz"><span className="ovl">Gutschrift</span><button className="stpb" onClick={() => act("adjustBalance", { studentId: r.id, field: "makeup", delta: -1 })}>−</button><span className={"tag " + (r.nach ? "p" : "z")}>{r.nach}</span><button className="stpb" onClick={() => act("adjustBalance", { studentId: r.id, field: "makeup", delta: 1 })}>+</button></span>
                  </div>
                </div>
              ))}
              {overview.length === 0 && <p style={{ color: "#999", margin: "6px 0 0" }}>Noch keine Schüler.</p>}
            </div>
            <button className="legtoggle" style={{ marginTop: 10 }} onClick={() => void geloeschteLaden()}>Entfernte Schüler {geloeschteOffen ? "▴" : "▾"}</button>
            {geloeschteOffen && (
              <div style={{ marginTop: 6 }}>
                {geloeschte === null && <p style={{ color: "#999", margin: 0 }}>Lädt …</p>}
                {geloeschte && geloeschte.length === 0 && <p style={{ color: "#999", margin: 0 }}>Keine entfernten Schüler.</p>}
                {geloeschte && geloeschte.map((g) => (
                  <div key={g.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
                    <span style={{ flex: 1 }}>{g.name} <span style={{ color: "#999", fontSize: ".82rem" }}>· entfernt am {dm(new Date(g.deletedAt))}</span></span>
                    <button className="minibtn" onClick={() => void wiederherstellen(g.id, g.name)}>Wiederherstellen</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {role === "admin" && inbox && (inbox.requests.length > 0 || inbox.cancellations.length > 0) && (
          <div className="overview inbx">
            <h3>Offene Anfragen (alle Daten)</h3>
            {inbox.requests.length === 0 ? <p style={{ color: "#999", margin: "6px 0 0" }}>Keine offenen Anfragen.</p> :
              <div className="inbxlist">{inbox.requests.map((r, i) => {
                const when = r.date ? `${DAYS[(parseIso(r.date).getDay() + 6) % 7]} ${dm(parseIso(r.date))} ${fmtZeit(r.hour)}`
                  : `jeden ${DAYS[r.weekday ?? 0]} ${fmtZeit(r.hour)}${r.ab && r.ab > today ? ` (ab ${dm(parseIso(r.ab))})` : ""}`;
                const kindLbl = r.kind === "fix" ? "fester Termin" : r.kind === "probe" ? "Probestunde" : "Extra-Stunde";
                return <button key={i} className="inbxrow" onClick={() => openRequest(r)}>
                  <span className="ibw">{r.who}</span><span className="ibd">{when} · {kindLbl}{r.mode ? " · " + modeText(r.mode) : ""}{r.mail ? <><br /><span style={{ color: "#8a949c" }}>{r.mail}</span></> : null}</span><span className="ibgo">bestätigen ›</span></button>;
              })}</div>}
            {inbox.cancellations.length > 0 && <>
              <h3 style={{ marginTop: 16 }}>Letzte Absagen</h3>
              <div className="inbxlist">{inbox.cancellations.map((c, i) => (
                <div key={c.id || i} className="inbxrow cr">
                  <button className="ibmain" onClick={() => jumpTo(c.date)}><span className="ibw">{c.who}</span><span className="ibd">{DAYS[(parseIso(c.date).getDay() + 6) % 7]} {dm(parseIso(c.date))} {fmtZeit(c.hour)} · {c.verschobenAuf ? `von dir verschoben auf ${dm(parseIso(c.verschobenAuf))}`
                    : c.byAnna ? (c.plusVerr ? "von dir abgesagt (mit Plusstunde verrechnet)" : "von dir abgesagt")
                    : c.einzel ? `gebuchte Stunde storniert${c.wann ? ` (am ${new Date(c.wann).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" })} Uhr)` : ""}`
                    : c.plusVerr ? "Absage (mit Plusstunde verrechnet)"
                    : c.credited ? "Absage (Minus +1)" : "Absage (keine Gutschrift)"}</span><span className="ibgo">ansehen ›</span></button>
                  {c.id && <button className="ibweg" title="Gesehen – aus der Liste nehmen" aria-label={`Absage von ${c.who} ausblenden`} onClick={() => void absageGesehen(c.id!)}>✕</button>}
                </div>
              ))}</div>
            </>}
          </div>
        )}

        <div className="layout">
          <div className="side">
            {miniKalender()}
          </div>

          <div className="calwrap">
            {/* Kopfleiste wie in Outlook: Heute + Pfeile + Zeitraum */}
            <div className="wkhead">
              <button className="heutebtn" onClick={() => { const jetzt = new Date(); const n = mondayOf(jetzt); setWeekStart(n); setViewMonth(new Date(jetzt.getFullYear(), jetzt.getMonth(), 1)); setSelDay(iso(jetzt)); }}>→ Heute</button>
              <button className="pfeil" aria-label="Vorherige Woche" onClick={() => { const n = addDays(weekStart, -7); setWeekStart(n); setViewMonth(new Date(n.getFullYear(), n.getMonth(), 1)); }}>‹</button>
              <button className="pfeil" aria-label="Nächste Woche" onClick={() => { const n = addDays(weekStart, 7); setWeekStart(n); setViewMonth(new Date(n.getFullYear(), n.getMonth(), 1)); }}>›</button>
              {/* Titel antippen = Monatskalender aufklappen (wie in Outlook) */}
              <button className="titelbtn" onClick={() => setMkOffen(!mkOffen)}>
                <b>{weekStart.getMonth() === wEnd.getMonth()
                  ? `${weekStart.getDate()}. – ${wEnd.getDate()}. ${MONTHS[wEnd.getMonth()]} ${wEnd.getFullYear()}`
                  : `${weekStart.getDate()}. ${MONTHS[weekStart.getMonth()]} – ${wEnd.getDate()}. ${MONTHS[wEnd.getMonth()]} ${wEnd.getFullYear()}`}</b>
                <span className="caret">{mkOffen ? "▴" : "▾"}</span>
              </button>
            </div>
            {mkOffen && <div className="mkdrop">{miniKalender(() => setMkOffen(false))}</div>}
            {/* Handy: Legende eingeklappt hinter einem Aufklapp-Knopf, am PC immer sichtbar */}
            <button className="legtoggle" onClick={() => setLegendOffen(!legendOffen)}>Was bedeuten die Farben? {filterCls ? "· Filter aktiv " : ""}{legendOffen ? "▴" : "▾"}</button>
            <div className={"legend" + (legendOffen ? " offen" : "")}>{legend.map((l, i) => { const cls = SWATCH_CLS[l.c]; const on = filterCls === cls; return (
              <button key={i} className={"legitem" + (on ? " on" : "")} onClick={() => setFilterCls(on ? null : cls)}><i className={l.c} />{l.t}</button>
            ); })}{filterCls && <button className="legclear" onClick={() => setFilterCls(null)}>Filter aufheben ✕</button>}</div>
            {days.length === 0 ? (ladeFehler
              ? <div className="kloading" style={{ flexDirection: "column", gap: 12 }}>
                  <span>⚠️ Der Kalender ließ sich gerade nicht laden – meist nur ein kurzer Internet-Wackler.</span>
                  <button className="btn p" onClick={() => { setLadeFehler(false); extrasDirty.current = true; void loadWeek(); }}>↻ Neu laden</button>
                </div>
              : <div className="kloading"><span className="kspin" /> Kalender wird geladen…</div>) : <>
            <div className="deskgrid"><div className="owoche">
              <div className="okopf">
                <div />
                {days.map((d) => {
                  const dt = parseIso(d.date); const isToday = d.date === today;
                  return <div key={d.date} className={"otagkopf" + (isToday ? " today" : "")}>{DAYS[d.weekday]}<small>{dm(dt)}</small>{isToday ? <span className="now">heute</span> : null}</div>;
                })}
              </div>
              <div className="okoerper">
                <div>
                  {HOURS.filter((h) => h % 1 === 0).map((h) => <div key={h} className="ostunde">{fmtZeit(h)}</div>)}
                </div>
                {days.map((d) => tagSpalte(d))}
              </div>
            </div></div>
            <div className="dayview">
              <div className="daychips">{days.map((d) => (
                <button key={d.date} className={"daychip" + (d.date === effSel ? " on" : "") + (d.date === today ? " td" : "")} onClick={() => setSelDay(d.date)}>{DAYS[d.weekday]}<small>{dm(parseIso(d.date))}</small></button>
              ))}</div>
              {/* Handy: gleiche Outlook-Ansicht, nur ein Tag */}
              <div className="otagwrap">
                <div>
                  {HOURS.filter((h) => h % 1 === 0).map((h) => <div key={h} className="ostunde">{fmtZeit(h)}</div>)}
                </div>
                {(() => { const d = days.find((x) => x.date === effSel); return d ? tagSpalte(d) : null; })()}
              </div>
            </div>
            </>}
          </div>
        </div>
        <div className="rechtsfuss"><a href="/datenschutz">Datenschutz</a> · <a href="/impressum">Impressum</a></div>
      </div>
      {modal && <div className="ov">{modal}</div>}
      {busy && <div className="saving">Speichern…</div>}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

// ------- kleine Komponenten -------
function modeEmoji(m?: string | null) { return m === "online" ? "💻" : m === "vor_ort" ? "📍" : ""; }
function modeText(m?: string | null) { return m === "online" ? "💻 Online" : m === "vor_ort" ? "📍 Vor Ort" : ""; }
function cellView(s: Slot, role: string): { cls: string; label: string } {
  if (s.state === "closed") return { cls: "closed", label: "" };
  if (s.state === "past" && !s.cont) return { cls: "past", label: "" };
  if (s.state === "free") return { cls: "free", label: "frei" };
  // Kleanas Farbregel für alle sichtbar: BLAU = fester Wochentermin,
  // LILA = einmalige Stunde (Extra/Probe). Dazu ein klares Wort im Kästchen –
  // Farben allein muss man sich merken, „Fest belegt" versteht jeder.
  const belegCls = s.fixed ? "busy" : "einz";
  // Fortsetzungs-Zelle eines längeren Termins: gleiche Farbe, dezentes Zeichen
  if (s.cont) {
    const cls = s.state === "block" ? "blk" : s.mine ? "mine" : s.state === "req" ? (role === "admin" || s.mine ? "req" : belegCls) : belegCls;
    return { cls, label: "⋯" };
  }
  if (s.state === "block") return { cls: "blk", label: role === "admin" ? (s.name ? `🔒 ${s.name}` : "Geblockt") : "Belegt" };
  const e = modeEmoji(s.mode);
  const belegLbl = s.fixed ? "Fest belegt" : "Einmalig belegt";
  if (s.state === "req") {
    if (role === "admin") return { cls: "req", label: `${e ? e + " " : ""}${s.name || ""} (Anfrage)` };
    if (s.mine) return { cls: "req", label: `${e ? e + " " : ""}Angefragt` };
    return { cls: belegCls, label: belegLbl };
  }
  // busy / mine
  if (s.mine) return { cls: "mine", label: `${e ? e + " " : ""}Du` };
  if (role === "admin") return { cls: belegCls, label: `${e ? e + " " : ""}${s.name || "Belegt"}` };
  return { cls: belegCls, label: belegLbl };
}
// Datums-Listen der Zähler: ein Eintrag je Zeile („09.12., 15:00 – offen").
function zeilenListe(liste?: string[]) {
  if (!liste || !liste.length) return "keine";
  return liste.map((x, i) => <span key={i}>{x}<br /></span>);
}
function buildLegend(role: string) {
  const items = [{ c: "sw-free", t: "frei / buchbar" }];
  if (role === "public") items.push({ c: "sw-busy", t: "fest belegt (wöchentlich)" }, { c: "sw-einz", t: "einmalig belegt" });
  else if (role === "student") items.push({ c: "sw-mine", t: "deine Stunde" }, { c: "sw-req", t: "angefragt" }, { c: "sw-busy", t: "fest belegt (andere)" }, { c: "sw-einz", t: "einmalig belegt (andere)" }, { c: "sw-schulfrei", t: "schulfrei (kein Unterricht)" });
  else items.push({ c: "sw-busy", t: "fester Termin" }, { c: "sw-einz", t: "einmalige Stunde" }, { c: "sw-req", t: "Anfrage" }, { c: "sw-abges", t: "abgesagt" }, { c: "sw-schulfrei", t: "schulfrei (fällt aus)" }, { c: "sw-block", t: "geblockt (du)" });
  items.push({ c: "sw-closed", t: "geschlossen" });
  return items;
}

// Virtuelles Klassenzimmer: Leiste mit "Zur Stunde"-Button für die nächste
// anstehende Stunde. Schüler dürfen ab 15 Min vor Beginn rein (vorher zeigt
// der Button einen Countdown), Kleana jederzeit.
function StundenLeiste({ lesson, istLehrerin, onWeg }: { lesson: NextLesson; istLehrerin: boolean; onWeg: () => void }) {
  // Aktuelle Zeit als State, jede halbe Minute aktualisiert -> Countdown bleibt frisch
  const [jetzt, setJetzt] = useState<number | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setJetzt(Date.now());
    const t = window.setInterval(() => setJetzt(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);
  if (jetzt === null) return null; // erster Render (vor Mount): noch nichts anzeigen
  const start = new Date(lesson.starts_at);
  const einlassAb = start.getTime() - 15 * 60000;
  // Teams hat einen eigenen Wartebereich -> keine 15-Minuten-Sperre nötig
  const offen = istLehrerin || !!lesson.teamsLink || jetzt >= einlassAb;
  const wann = `${DAYS[(start.getDay() + 6) % 7]} ${dm(start)} um ${pad(start.getHours())}:${pad(start.getMinutes())}`;
  // Vor-Ort-Stunden brauchen keinen Video-Beitritt – nur freundlich erinnern
  if (lesson.mode === "vor_ort") {
    return (
      <div className="hint lessonbar">
        <span>🏫 <b>Nächste Stunde:</b> {lesson.title} – {wann} · vor Ort</span>
        <button className="lbweg" style={{ marginLeft: "auto" }} title="Hinweis ausblenden" onClick={onWeg}>✕</button>
      </div>
    );
  }
  const restMin = Math.max(1, Math.ceil((einlassAb - jetzt) / 60000));
  const rest = restMin >= 60
    ? (restMin >= 1440 ? `${Math.floor(restMin / 1440)} Tag(en)` : `${Math.floor(restMin / 60)} Std. ${restMin % 60} Min.`)
    : `${restMin} Min.`;
  return (
    <div className="hint lessonbar">
      <span>🎥 <b>Nächste Stunde:</b> {lesson.title} – {wann}</span>
      {offen
        ? (lesson.teamsLink
          ? <a className="btn p sm" href={lesson.teamsLink} target="_blank" rel="noreferrer">Zur Stunde (Teams)</a>
          : <a className="btn p sm" href={`/stunde/${lesson.id}`}>Zur Stunde</a>)
        : <button className="btn g sm" disabled title="Der Raum öffnet 15 Minuten vor Beginn">Beitritt in {rest}</button>}
      <button className="lbweg" title="Hinweis ausblenden" onClick={onWeg}>✕</button>
    </div>
  );
}

function Info({ title, msg, err, onClose }: { title: string; msg: string; err?: string; onClose: () => void }) {
  return <div className="modal"><h2>{title}</h2>{msg ? <p style={{ whiteSpace: "pre-line" }}>{msg}</p> : null}{err ? <div className="err">{err}</div> : null}
    <div className="acts"><button className="btn p" onClick={onClose}>OK</button></div></div>;
}
function Login({ onLogin, onClose }: { onLogin: (e: string, p: string) => Promise<string>; onClose: () => void }) {
  const [email, setEmail] = useState(""); const [pw, setPw] = useState(""); const [show, setShow] = useState(false); const [err, setErr] = useState(""); const [load, setLoad] = useState(false);
  // WICHTIG: load in JEDEM Fall zurücksetzen – bleibt eine Ausnahme
  // unbehandelt, stünde der Knopf sonst für immer auf "…" (eingefroren).
  async function go() {
    if (load) return;
    setLoad(true);
    try { setErr(await onLogin(email.trim(), pw)); }
    catch { setErr("Keine Verbindung – bitte Internet prüfen und noch einmal versuchen."); }
    finally { setLoad(false); }
  }
  return <div className="modal"><h2>Einloggen</h2><p>Mit deinem Namen und deinem Passwort. (E-Mail geht auch.)</p>
    <label>Name</label><input type="text" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} placeholder="z. B. Nora" autoComplete="username" />
    <label>Passwort</label>
    <div className="pwrow"><input type={show ? "text" : "password"} value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} />
      <button type="button" className="eye" onClick={() => setShow(!show)} title={show ? "verbergen" : "anzeigen"}>{show ? "🙈" : "👁"}</button></div>
    {err ? <div className="err">{err}</div> : null}
    <div className="acts"><button className="btn g" onClick={onClose}>Abbrechen</button><button className="btn p" onClick={go} disabled={load}>{load ? "…" : "Einloggen"}</button></div></div>;
}
// Start- und Endzeit wie in Outlook: Start = angeklickter Slot (fest),
// Ende per Auswahlliste (15-Minuten-Schritte bis Ladenschluss).
const minZuZeit = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const zeitZuMin = (z: string) => { const [h, m] = z.split(":").map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : NaN; };
// Von–Bis frei eintippbar, JEDE Minute möglich (auch 16:33) – einfach wie in
// Outlook: zwei Uhrzeit-Felder, tippen oder über die Uhr wählen.
function ZeitVonBis({ von, bis, setVon, setBis }: {
  von: string; bis: string; setVon: (z: string) => void; setBis: (z: string) => void;
}) {
  return (
    <div className="acts" style={{ marginTop: 6, alignItems: "center", flexWrap: "wrap" }}>
      <span style={{ fontWeight: 600 }}>Von</span>
      <input type="time" value={von} onChange={(e) => setVon(e.target.value)} aria-label="Startzeit" style={{ width: 110 }} />
      <span style={{ fontWeight: 600 }}>bis</span>
      <input type="time" value={bis} onChange={(e) => setBis(e.target.value)} aria-label="Endzeit" style={{ width: 110 }} />
    </div>
  );
}
// Prüfung der Von–Bis-Zeiten; leerer Text = alles gut
function zeitFehler(von: string, bis: string, schlussMin: number): string {
  const v = zeitZuMin(von), b = zeitZuMin(bis);
  if (!Number.isFinite(v) || !Number.isFinite(b)) return "Bitte Von- und Bis-Zeit angeben.";
  if (v < 480) return "Frühester Beginn: 08:00 Uhr.";
  if (b > schlussMin) return `Spätestes Ende: ${minZuZeit(schlussMin)} Uhr.`;
  if (b - v < 5) return "Die Stunde muss mindestens 5 Minuten dauern.";
  if (b - v > 300) return "Maximal 5 Stunden am Stück.";
  return "";
}
// Kleana trägt selbst einen Termin für einen Schüler ein – Startzeit
// minutengenau wählbar (z. B. 8:05), sofort bestätigt. Die Schülerliste
// lädt sich zur Sicherheit selbst nach, falls sie noch nicht da ist.
function AdminBuchen({ students, startHour, schlussMin, api, onSubmit, onClose }: {
  students: { id: string; name: string }[]; startHour: number; schlussMin: number;
  api: (a: string, p?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  onSubmit: (studentId: string, mode: string, vonMin: number, dauerMin: number, fest: boolean, ohneMail: boolean) => void; onClose: () => void;
}) {
  const startMin = Math.round(startHour * 60);
  const [liste, setListe] = useState(students);
  const [sid, setSid] = useState(students[0]?.id || "");
  const [von, setVon] = useState(minZuZeit(startMin));
  const [bis, setBis] = useState(minZuZeit(Math.min(startMin + 60, schlussMin)));
  const [fest, setFest] = useState(false);
  const [ohneMail, setOhneMail] = useState(false);
  useEffect(() => {
    if (liste.length > 0) return;
    (async () => {
      const d = await api("overview");
      const rows = ((d.students as { id: string; name: string }[]) || []).map((r) => ({ id: r.id, name: r.name }));
      setListe(rows);
      if (rows.length && !sid) setSid(rows[0].id);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const fehler = zeitFehler(von, bis, schlussMin);
  return <div className="modal"><h2>✏️ Termin eintragen</h2>
    <label>Für welchen Schüler?</label>
    <select value={sid} onChange={(e) => setSid(e.target.value)} style={{ width: "100%" }}>
      {liste.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
      {liste.length === 0 && <option value="">Lade Schüler …</option>}
    </select>
    <label>Von wann bis wann? (frei eintippbar, z. B. 16:33)</label>
    <ZeitVonBis von={von} bis={bis} setVon={setVon} setBis={setBis} />
    <label>Einmalig oder jede Woche?</label>
    <div className="acts" style={{ marginTop: 6 }}>
      <button type="button" className={"btn " + (!fest ? "p" : "g")} onClick={() => setFest(false)}>Nur dieses Datum</button>
      <button type="button" className={"btn " + (fest ? "p" : "g")} onClick={() => setFest(true)}>Jede Woche fest</button>
    </div>
    <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, cursor: "pointer" }}>
      <input type="checkbox" checked={ohneMail} onChange={(e) => setOhneMail(e.target.checked)} />
      <span>Ohne Mail eintragen (Familie ist schon informiert)</span>
    </label>
    {fehler ? <div className="err">{fehler}</div>
      : <p style={{ margin: "10px 0 4px" }}>Also <b>{von}–{bis}</b>{fest ? " (wöchentlich)" : ""}{ohneMail ? ", ohne Mail" : ""}. Und: online oder vor Ort?</p>}
    <div className="col">
      <button className="btn p" disabled={!sid || !!fehler} onClick={() => onSubmit(sid, "online", zeitZuMin(von), zeitZuMin(bis) - zeitZuMin(von), fest, ohneMail)}>💻 Online</button>
      <button className="btn p" disabled={!sid || !!fehler} onClick={() => onSubmit(sid, "vor_ort", zeitZuMin(von), zeitZuMin(bis) - zeitZuMin(von), fest, ohneMail)}>📍 Vor Ort</button>
      <button className="btn g" onClick={onClose}>Zurück</button>
    </div></div>;
}
// Blockieren minutengenau (z. B. 16:15–16:20 für eigene Arbeit sperren);
// mit wochentag = dauerhaft jede Woche, sonst nur dieses Datum.
// Beim Einzel-Datum darf ein privater Titel dazu (z. B. „Arzt"): Kleana
// trägt so eigene Termine direkt hier ein statt in einem zweiten Kalender –
// sie sieht den Titel, alle anderen sehen nur „belegt".
function BlockWahl({ when, startHour, schlussMin, wochentag, onSubmit, onClose }: {
  when: string; startHour: number; schlussMin: number; wochentag?: string;
  onSubmit: (vonMin: number, dauerMin: number, titel: string, vorlaufMin: number) => void; onClose: () => void;
}) {
  const startMin = Math.round(startHour * 60);
  const [von, setVon] = useState(minZuZeit(startMin));
  const [bis, setBis] = useState(minZuZeit(Math.min(startMin + 60, schlussMin)));
  const [titel, setTitel] = useState("");
  const [vorlauf, setVorlauf] = useState(15);
  const fehler = zeitFehler(von, bis, schlussMin);
  return <div className="modal"><h2>{wochentag ? `⛔ Jeden ${wochentag} blockieren` : "⛔ Blockieren / eigener Termin"}</h2><p>{when}</p>
    <div className="okbox">{wochentag
      ? `Gilt ab jetzt jede Woche am ${wochentag} – Schüler sehen den Zeitraum als „belegt“ und können nicht buchen.`
      : "Für eigene Arbeit oder private Termine sperren – Schüler sehen den Zeitraum nur als „belegt“ und können nicht buchen."}</div>
    <ZeitVonBis von={von} bis={bis} setVon={setVon} setBis={setBis} />
    {!wochentag && (
      <label style={{ display: "block", marginTop: 10 }}>
        <span style={{ fontSize: ".85rem", color: "var(--muted)" }}>Titel (optional – sehen nur Sie, z. B. „Arzt“). Mit Titel gibt es auch die Termin-Erinnerung.</span>
        <input value={titel} maxLength={60} placeholder="z. B. Arzt"
          onChange={(e) => setTitel(e.target.value)}
          style={{ display: "block", width: "100%", marginTop: 4, padding: "10px 12px", border: "1px solid var(--line)", borderRadius: 10, font: "inherit", boxSizing: "border-box" }} />
      </label>
    )}
    {!wochentag && titel.trim() && (
      <label style={{ display: "block", marginTop: 10 }}>
        <span style={{ fontSize: ".85rem", color: "var(--muted)" }}>Erinnerung aufs Handy:</span>
        <select value={vorlauf} onChange={(e) => setVorlauf(Number(e.target.value))}
          style={{ display: "block", width: "100%", marginTop: 4, padding: "10px 12px", border: "1px solid var(--line)", borderRadius: 10, font: "inherit", boxSizing: "border-box", background: "#fff" }}>
          <option value={15}>15 Minuten vorher (Standard)</option>
          <option value={5}>5 Minuten vorher</option>
          <option value={30}>30 Minuten vorher</option>
          <option value={60}>1 Stunde vorher</option>
          <option value={120}>2 Stunden vorher</option>
          <option value={1440}>1 Tag vorher</option>
          <option value={0}>keine Erinnerung</option>
        </select>
      </label>
    )}
    {fehler && <div className="err">{fehler}</div>}
    <div className="acts"><button className="btn g" onClick={onClose}>Zurück</button>
      <button className="btn p" disabled={!!fehler} onClick={() => onSubmit(zeitZuMin(von), zeitZuMin(bis) - zeitZuMin(von), titel.trim(), vorlauf)}>{wochentag ? "Dauerhaft blockieren" : titel.trim() ? "Termin eintragen" : "Blockieren"}</button></div></div>;
}
function BuchungsWahl({ title, startHour, schlussMin, onSubmit, onClose }: {
  title: string; startHour: number; schlussMin: number;
  onSubmit: (mode: string, vonMin: number, dauerMin: number) => void; onClose: () => void;
}) {
  const startMin = Math.round(startHour * 60);
  const [von, setVon] = useState(minZuZeit(startMin));
  const [bis, setBis] = useState(minZuZeit(Math.min(startMin + 60, schlussMin)));
  const fehler = zeitFehler(von, bis, schlussMin);
  return <div className="modal"><h2>{title}</h2>
    <p>Von wann bis wann soll die Stunde gehen? (frei eintippbar, z. B. 16:33)</p>
    <ZeitVonBis von={von} bis={bis} setVon={setVon} setBis={setBis} />
    {fehler ? <div className="err">{fehler}</div>
      : <p style={{ margin: "10px 0 4px" }}>Also <b>{von}–{bis}</b>. Und: online oder vor Ort?</p>}
    <div className="col">
      <button className="btn p" disabled={!!fehler} onClick={() => onSubmit("online", zeitZuMin(von), zeitZuMin(bis) - zeitZuMin(von))}>💻 Online</button>
      <button className="btn p" disabled={!!fehler} onClick={() => onSubmit("vor_ort", zeitZuMin(von), zeitZuMin(bis) - zeitZuMin(von))}>📍 Vor Ort</button>
      <button className="btn g" onClick={onClose}>Zurück</button>
    </div></div>;
}
// Ganze Tage komplett blockieren (z. B. Abwesenheits-Woche): von/bis wählen,
// jeder Tag bekommt einen Block über die kompletten Öffnungszeiten.
function TageBlockForm({ onSubmit, onClose }: {
  onSubmit: (von: string, bis: string) => Promise<string>; onClose: () => void;
}) {
  const [von, setVon] = useState("");
  const [bis, setBis] = useState("");
  const [err, setErr] = useState(""); const [load, setLoad] = useState(false);
  async function go() {
    if (!von || !bis) { setErr("Bitte beide Tage wählen."); return; }
    if (bis < von) { setErr("Das Bis-Datum liegt vor dem Von-Datum."); return; }
    if (!window.confirm(`Alle Tage von ${von.slice(8, 10)}.${von.slice(5, 7)}. bis ${bis.slice(8, 10)}.${bis.slice(5, 7)}. komplett blockieren? Niemand kann dann dort buchen.`)) return;
    setLoad(true); setErr(await onSubmit(von, bis)); setLoad(false);
  }
  return <div className="modal"><h2>🚫 Tage blockieren</h2>
    <p style={{ margin: "0 0 8px", color: "#666", fontSize: 14 }}>
      Blockt ganze Tage von 8 Uhr bis Ladenschluss – niemand kann dann Nachhol-,
      Zusatz- oder Probestunden buchen (z. B. während einer Reise). Zum
      Freigeben einfach den Block im Kalender antippen.
    </p>
    <label>von (erster Tag)</label>
    <input type="date" min={iso(new Date())} value={von} onChange={(e) => setVon(e.target.value)} />
    <label>bis (letzter Tag)</label>
    <input type="date" min={von || iso(new Date())} value={bis} onChange={(e) => setBis(e.target.value)} />
    {err ? <div className="err">{err}</div> : null}
    <div className="acts"><button className="btn g" onClick={onClose}>Abbrechen</button>
      <button className="btn p" onClick={go} disabled={load}>{load ? "…" : "Blockieren"}</button></div></div>;
}

// Rundmail an alle Familien: Betreff + Text eingeben, das System schickt sie
// an jede hinterlegte Eltern-Adresse (jede Adresse nur einmal – Geschwister
// teilen sich oft eine) im gewohnten Mail-Design mit „Lerne mit Anna"-Kopf.
function RundmailForm({ onSubmit, onClose, aktuellerHinweis, onHinweisLoeschen, onNurHinweis, nachzuegler }: {
  onSubmit: (betreff: string, text: string, hinweis: { text: string; bis: string } | null, nurAn: string) => Promise<string>;
  onClose: () => void; aktuellerHinweis: string | null; onHinweisLoeschen: () => void;
  onNurHinweis: (hinweis: { text: string; bis: string }) => Promise<string>;
  nachzuegler: { betreff: string; text: string; adressen: string[] } | null;
}) {
  const [betreff, setBetreff] = useState("");
  const [text, setText] = useState("");
  // Nachzügler-Versand: nur an diese Adressen (leer = an alle Familien)
  const [nurAn, setNurAn] = useState("");
  // Optional: zusätzlich ein Hinweis-Banner oben im Kalender, das alle
  // Familien beim Öffnen sehen – verschwindet nach dem „bis"-Tag von selbst.
  const [mitHinweis, setMitHinweis] = useState(false);
  const [hinweisText, setHinweisText] = useState("");
  const [hinweisBis, setHinweisBis] = useState("");
  const [err, setErr] = useState(""); const [load, setLoad] = useState(false);
  async function go() {
    if (betreff.trim().length < 3) { setErr("Bitte einen Betreff eingeben."); return; }
    if (text.trim().length < 20) { setErr("Bitte den Text der Mail eingeben (ein paar Sätze)."); return; }
    if (mitHinweis && (hinweisText.trim().length < 3 || !hinweisBis)) { setErr("Bitte Hinweis-Text und „anzeigen bis“ ausfüllen (oder das Häkchen entfernen)."); return; }
    const frage = nurAn.trim()
      ? `Die Mail „${betreff.trim()}“ jetzt NUR an die eingetragenen Adressen schicken?`
      : `Die Mail „${betreff.trim()}“ jetzt an ALLE Familien schicken?`;
    if (!window.confirm(frage)) return;
    setLoad(true);
    setErr(await onSubmit(betreff.trim(), text.trim(),
      mitHinweis ? { text: hinweisText.trim(), bis: hinweisBis } : null, nurAn.trim()));
    setLoad(false);
  }
  async function nurHinweisSpeichern() {
    if (hinweisText.trim().length < 3 || !hinweisBis) { setErr("Bitte Hinweis-Text und „anzeigen bis“ ausfüllen."); return; }
    setLoad(true); setErr(await onNurHinweis({ text: hinweisText.trim(), bis: hinweisBis })); setLoad(false);
  }
  return <div className="modal"><h2>📨 Rundmail an alle Familien</h2>
    <p style={{ margin: "0 0 8px", color: "#666", fontSize: 14 }}>
      Geht an jede hinterlegte Eltern-Adresse (jede nur einmal), im gewohnten
      Mail-Design mit „Lerne mit Anna“-Kopf. Leerzeile im Text = neuer Absatz.
      Der Versand ist gedrosselt und kann bis zu einer halben Minute dauern.
    </p>
    {/* Vom letzten Versand blieben Mails liegen? Ein Tipp schickt sie nach –
        nur an die Fehlenden, niemand bekommt etwas doppelt. */}
    {nachzuegler && (
      <div className="warn" style={{ fontSize: 14 }}>
        ⚠️ Beim letzten Versand („{nachzuegler.betreff}“) kamen <b>{nachzuegler.adressen.length} Mail(s) nicht an</b>.{" "}
        <button type="button" className="btn p sm" disabled={load} onClick={() => {
          if (!window.confirm(`Die Mail „${nachzuegler.betreff}“ jetzt automatisch an die ${nachzuegler.adressen.length} fehlende(n) Adresse(n) nachsenden?`)) return;
          void (async () => {
            setLoad(true);
            setErr(await onSubmit(nachzuegler.betreff, nachzuegler.text, null, nachzuegler.adressen.join(", ")));
            setLoad(false);
          })();
        }}>{load ? "wird gesendet …" : "Jetzt automatisch nachsenden"}</button>
      </div>
    )}
    <label>Betreff</label>
    <input value={betreff} onChange={(e) => setBetreff(e.target.value)} placeholder="z. B. Kurze Info – keine Nachhilfe vom 9. bis 12. November" />
    <label>Text</label>
    <textarea rows={10} value={text} onChange={(e) => setText(e.target.value)}
      placeholder={"Liebe Eltern, liebe Schülerinnen und Schüler,\n\n…\n\nLiebe Grüße\neure Kleana"} />
    <label>Nur an diese Adressen (leer = an alle)</label>
    <input value={nurAn} onChange={(e) => setNurAn(e.target.value)}
      placeholder="z. B. Nachzügler, mit Komma getrennt – sonst leer lassen" />
    <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
      <input type="checkbox" style={{ width: "auto" }} checked={mitHinweis}
        onChange={(e) => { setMitHinweis(e.target.checked); if (e.target.checked && !hinweisText) setHinweisText(betreff.trim()); }} />
      📢 Zusätzlich als Hinweis oben im Kalender anzeigen
    </label>
    {mitHinweis && (<>
      <label>Hinweis-Text (kurz)</label>
      <input value={hinweisText} onChange={(e) => setHinweisText(e.target.value)} maxLength={200}
        placeholder="z. B. Vom 9.–12. November keine Nachhilfe – alle Stunden werden gutgeschrieben." />
      <label>anzeigen bis (letzter Tag)</label>
      {/* min = heute: ein vergangenes Datum (13.10. statt 12.11.) machte den
          Hinweis beim ersten Versand unsichtbar – das geht jetzt nicht mehr. */}
      <input type="date" min={iso(new Date())} value={hinweisBis} onChange={(e) => setHinweisBis(e.target.value)} />
      <p style={{ margin: "8px 0 0" }}>
        <button type="button" className="btn g sm" disabled={load} onClick={() => void nurHinweisSpeichern()}>
          Nur Hinweis speichern (ohne Mail)
        </button>
      </p>
    </>)}
    {aktuellerHinweis && (
      <p style={{ margin: "10px 0 0", fontSize: 13, color: "#666" }}>
        Aktueller Hinweis im Kalender: „{aktuellerHinweis}“ –{" "}
        <button type="button" className="btn g sm" onClick={onHinweisLoeschen}>Hinweis entfernen</button>
      </p>
    )}
    {err ? <div className="err">{err}</div> : null}
    <div className="acts"><button className="btn g" onClick={onClose}>Abbrechen</button>
      <button className="btn p" onClick={go} disabled={load}>{load ? "wird gesendet … (bitte warten)" : "Senden"}</button></div></div>;
}

function ProbeForm({ when, startHour, schlussMin, onSubmit, onClose, titel, hinweisText, knopf, emailOptional }: { when: string; startHour: number; schlussMin: number; onSubmit: (name: string, email: string, mode: string, vonMin: number, dauerMin: number) => Promise<string>; onClose: () => void; titel?: string; hinweisText?: string; knopf?: string; emailOptional?: boolean }) {
  const startMin = Math.round(startHour * 60);
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [mode, setMode] = useState("");
  const [von, setVon] = useState(minZuZeit(startMin)); const [bis, setBis] = useState(minZuZeit(Math.min(startMin + 60, schlussMin)));
  const [err, setErr] = useState(""); const [load, setLoad] = useState(false);
  async function go() {
    // Kleana darf die E-Mail weglassen (Interessent läuft z. B. über WhatsApp)
    if (!name.trim() || (!email.trim() && !emailOptional)) { setErr("Bitte Name und E-Mail angeben."); return; }
    if (!mode) { setErr("Bitte online oder vor Ort wählen."); return; }
    const zf = zeitFehler(von, bis, schlussMin);
    if (zf) { setErr(zf); return; }
    setLoad(true); setErr(await onSubmit(name.trim(), email.trim(), mode, zeitZuMin(von), zeitZuMin(bis) - zeitZuMin(von))); setLoad(false);
  }
  return <div className="modal"><h2>{titel || "Probestunde anfragen"}</h2><p>{when}</p>
    {hinweisText ? <div className="okbox">{hinweisText}</div> : null}
    <label>{emailOptional ? "Name des Interessenten" : "Dein Name"}</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Vor- und Nachname" />
    <label>{emailOptional ? "E-Mail (freiwillig)" : "Deine E-Mail"}</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="du@example.com" />
    <label>Von wann bis wann?</label>
    <ZeitVonBis von={von} bis={bis} setVon={setVon} setBis={setBis} />
    <label>Online oder vor Ort?</label>
    <div className="acts" style={{ marginTop: 6 }}>
      <button type="button" className={"btn " + (mode === "online" ? "p" : "g")} onClick={() => setMode("online")}>💻 Online</button>
      <button type="button" className={"btn " + (mode === "vor_ort" ? "p" : "g")} onClick={() => setMode("vor_ort")}>📍 Vor Ort</button>
    </div>
    {err ? <div className="err">{err}</div> : null}
    <div className="acts"><button className="btn g" onClick={onClose}>Abbrechen</button><button className="btn p" onClick={go} disabled={load}>{load ? "…" : (knopf || "Anfragen")}</button></div></div>;
}
// Verschieben eines gebuchten Termins: Ziel-Datum + Von–Bis wählen. Der
// Ladenschluss richtet sich nach dem ZIEL-Wochentag (Mo–Fr 20, Sa/So 19 Uhr).
function VerschiebenForm({ when, name, fixed, date, startHour, dauerMin, onSubmit, onClose }: {
  when: string; name: string; fixed: boolean; date: string; startHour: number; dauerMin: number;
  onSubmit: (zielDatum: string, vonMin: number, dauerMin: number, ohneMail: boolean, dauerhaft: boolean) => Promise<string>; onClose: () => void;
}) {
  const startMin = Math.round(startHour * 60);
  const [zielDatum, setZielDatum] = useState(date);
  const [von, setVon] = useState(minZuZeit(startMin));
  const [bis, setBis] = useState(minZuZeit(startMin + dauerMin));
  const [ohneMail, setOhneMail] = useState(false);
  const [dauerhaft, setDauerhaft] = useState(false);
  const [err, setErr] = useState(""); const [load, setLoad] = useState(false);
  const datumOk = /^\d{4}-\d{2}-\d{2}$/.test(zielDatum);
  const wd = datumOk ? (parseIso(zielDatum).getDay() + 6) % 7 : 0;
  const schlussMin = (wd < 5 ? 20 : 19) * 60;
  const fehler = !datumOk ? "Bitte ein Ziel-Datum wählen." : zeitFehler(von, bis, schlussMin);
  async function go() {
    if (fehler) { setErr(fehler); return; }
    setLoad(true); setErr(await onSubmit(zielDatum, zeitZuMin(von), zeitZuMin(bis) - zeitZuMin(von), ohneMail, fixed && dauerhaft)); setLoad(false);
  }
  return <div className="modal"><h2>🔀 Termin verschieben</h2>
    <p><b>{name}</b> · bisher {when}</p>
    {fixed && <>
      <label>Nur einmal oder für immer?</label>
      <div className="acts" style={{ marginTop: 6 }}>
        <button type="button" className={"btn " + (!dauerhaft ? "p" : "g")} onClick={() => setDauerhaft(false)}>Nur diese eine Stunde</button>
        <button type="button" className={"btn " + (dauerhaft ? "p" : "g")} onClick={() => setDauerhaft(true)}>Dauerhaft (jede Woche)</button>
      </div>
    </>}
    <div className="okbox">{fixed
      ? (dauerhaft
        ? "Der feste Wochentermin wandert komplett: Ab dem gewählten Tag gilt der neue Wochentag jede Woche. Guthaben ändern sich nicht – hat der Schüler einen Vertrag, danach dort noch „Termin wechseln“ machen (kommt als Hinweis)."
        : "Nur DIESE eine Stunde wird verlegt – der feste Wochentermin bleibt bestehen. Guthaben und Abrechnung ändern sich nicht.")
      : "Der Termin wandert einfach – Guthaben und Abrechnung ändern sich nicht."}</div>
    <label>{fixed && dauerhaft ? "Erster Termin am neuen Tag?" : "Auf welchen Tag?"}</label>
    <input type="date" value={zielDatum} onChange={(e) => setZielDatum(e.target.value)}
      style={{ display: "block", width: "100%", marginTop: 4, padding: "10px 12px", border: "1px solid var(--line)", borderRadius: 10, font: "inherit", boxSizing: "border-box" }} />
    <label>Von wann bis wann? (frei eintippbar, z. B. 16:33)</label>
    <ZeitVonBis von={von} bis={bis} setVon={setVon} setBis={setBis} />
    <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, cursor: "pointer" }}>
      <input type="checkbox" checked={ohneMail} onChange={(e) => setOhneMail(e.target.checked)} />
      <span>Ohne Mail verschieben (Familie ist schon informiert)</span>
    </label>
    {err || fehler ? <div className="err">{err || fehler}</div>
      : <p style={{ margin: "10px 0 4px" }}>Also {fixed && dauerhaft
        ? <>jeden <b>{DAYS[wd]} {von}–{bis}</b>, ab {dm(parseIso(zielDatum))}</>
        : <>{DAYS[wd]} {dm(parseIso(zielDatum))} <b>{von}–{bis}</b></>}{ohneMail ? ", ohne Mail" : " – die Familie bekommt eine Mail"}.</p>}
    <div className="acts"><button className="btn g" onClick={onClose}>Zurück</button>
      <button className="btn p" onClick={go} disabled={load || !!fehler}>{load ? "…" : "Verschieben"}</button></div></div>;
}
function ChangePassword({ onSave, onClose }: { onSave: (pw: string) => Promise<string>; onClose: () => void }) {
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState(""); const [err, setErr] = useState(""); const [load, setLoad] = useState(false);
  async function go() {
    if (pw.length < 6) { setErr("Mindestens 6 Zeichen."); return; }
    if (pw !== pw2) { setErr("Die Passwörter stimmen nicht überein."); return; }
    setLoad(true); setErr(await onSave(pw)); setLoad(false);
  }
  return <div className="modal"><h2>Passwort ändern</h2><p>Wähle ein neues Passwort für deinen Zugang.</p>
    <label>Neues Passwort</label><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} />
    <label>Nochmal wiederholen</label><input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} />
    {err ? <div className="err">{err}</div> : null}
    <div className="acts"><button className="btn g" onClick={onClose}>Abbrechen</button><button className="btn p" onClick={go} disabled={load}>{load ? "…" : "Speichern"}</button></div></div>;
}
function AddStudent({ onCreate, onClose }: { onCreate: (n: string, e: string) => Promise<string>; onClose: () => void }) {
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [err, setErr] = useState(""); const [load, setLoad] = useState(false);
  async function go() { if (!name.trim() || !email.trim()) { setErr("Name und E-Mail nötig."); return; } setLoad(true); setErr(await onCreate(name.trim(), email.trim())); setLoad(false); }
  return <div className="modal"><h2>Neuen Schüler anlegen</h2><p>Der Schüler bekommt eine Einladung per Mail mit eigenem Passwort.</p>
    <label>Name</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Nora" />
    <label>E-Mail</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nora@example.com" />
    {err ? <div className="err">{err}</div> : null}
    <div className="acts"><button className="btn g" onClick={onClose}>Abbrechen</button><button className="btn p" onClick={go} disabled={load}>{load ? "…" : "Einladung senden"}</button></div></div>;
}
