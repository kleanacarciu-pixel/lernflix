import type { Metadata, Viewport } from "next";
import { service } from "@/lib/kalender";
import { datumLang, uhrzeitText } from "@/lib/veranstaltung-kern";

// Titel und Vorschau-Text für geteilte Links (z. B. in WhatsApp). Entwürfe
// verraten hier nichts – dort bleibt es beim allgemeinen Titel.
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const allgemein: Metadata = {
    title: "Info-Abend für Eltern – Lerne mit Anna",
    description: "Kostenloser Info-Abend für Eltern. Jetzt Platz sichern.",
  };
  try {
    const { data } = await service().from("veranstaltungen")
      .select("titel,untertitel,datum,beginn,ende,status").eq("slug", slug.toLowerCase()).maybeSingle();
    if (!data || data.status === "entwurf") return allgemein;
    const beschreibung = `${datumLang(data.datum)}, ${uhrzeitText(data)} · kostenlos${data.untertitel ? " · " + data.untertitel : ""}`;
    return {
      title: `${data.titel} – Lerne mit Anna`,
      description: beschreibung,
      openGraph: { title: data.titel, description: beschreibung, type: "website" },
    };
  } catch {
    return allgemein;
  }
}

export const viewport: Viewport = { themeColor: "#FFFFFF" };

export default function AbendLayout({ children }: { children: React.ReactNode }) {
  return children;
}
