import type { Metadata } from "next";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const image = `/api/og/game/${id}`;
  return {
    title: "Live market",
    openGraph: { images: [image] },
    twitter: { card: "summary_large_image", images: [image] },
  };
}

export default function GameLayout({ children }: { children: React.ReactNode }) {
  return children;
}
