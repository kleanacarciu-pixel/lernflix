import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { STAFFELN, staffel } from "@/lib/lernflix/katalog";
import StaffelSeite from "@/components/lernflix/StaffelSeite";

export const generateStaticParams = () => STAFFELN.map((s) => ({ slug: s.slug }));
export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const s = staffel((await params).slug);
  return { title: s ? `${s.titel} · Staffel` : "Staffel" };
}

export default async function Seite({ params }: { params: Promise<{ slug: string }> }) {
  if (!staffel((await params).slug)) notFound();
  return <StaffelSeite />;
}
