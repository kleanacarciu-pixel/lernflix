import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { STAFFELN, staffel } from "@/lib/lernflix/katalog";
import FolgenSeite from "@/components/lernflix/FolgenSeite";

type P = { params: Promise<{ slug: string; folge: string }> };
export const generateStaticParams = () => STAFFELN.flatMap((s) => s.folgen.map((f) => ({ slug: s.slug, folge: String(f.n) })));
export const dynamicParams = false;

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { slug, folge } = await params;
  const f = staffel(slug)?.folgen.find((x) => String(x.n) === folge);
  return { title: f ? `${f.t} · Folge ${f.n}` : "Folge" };
}

export default async function Seite({ params }: P) {
  const { slug, folge } = await params;
  const f = staffel(slug)?.folgen.find((x) => String(x.n) === folge);
  if (!f) notFound();
  return <FolgenSeite n={f.n} />;
}
