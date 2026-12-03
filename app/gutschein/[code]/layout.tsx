import type { Metadata, Viewport } from "next";

// Gutschein-Seiten nie in Suchmaschinen und ohne Vorschau-Text: Der Link
// enthält den persönlichen Code, und hier werden Daten von Kindern erhoben.
export const metadata: Metadata = {
  title: "Gutschein einlösen – Lerne mit Anna",
  description: "Workshop-Gutschein einlösen",
  robots: {
    index: false, follow: false, nocache: true,
    googleBot: { index: false, follow: false },
  },
  referrer: "no-referrer",
};

export const viewport: Viewport = { themeColor: "#FFFFFF" };

export default function GutscheinLayout({ children }: { children: React.ReactNode }) {
  return children;
}
