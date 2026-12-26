// Rahmen der neuen Lernflix-Oberfläche. Die Verwaltungsseiten liegen außerhalb
// dieser Gruppe und bleiben unverändert.
import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import "katex/dist/katex.min.css";
import "./lernflix.css";
import Speicher from "@/components/lernflix/Speicher";
import Rahmen from "@/components/lernflix/Rahmen";

export const metadata: Metadata = {
  title: { default: "Lernflix – das Netflix zum Lernen", template: "%s · Lernflix" },
  description: "Lernen wie Streamen: kurze Folgen, klare Regeln, Aufgaben von leicht bis Bombe. Staffel für Staffel bis zur Schulaufgabe.",
};
export const viewport: Viewport = { themeColor: "#FBF8F4" };

export default function LernflixLayout({ children }: { children: React.ReactNode }) {
  return (
    <Speicher>
      <Rahmen>{children}</Rahmen>
      <Analytics />
    </Speicher>
  );
}
