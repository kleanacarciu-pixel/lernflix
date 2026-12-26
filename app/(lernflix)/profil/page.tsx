import type { Metadata } from "next";
import ProfilSeite from "@/components/lernflix/ProfilSeite";

export const metadata: Metadata = { title: "Profil" };

export default function Seite() {
  return <ProfilSeite />;
}
