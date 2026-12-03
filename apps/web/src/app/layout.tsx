import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Saira } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { Header, MobileNav } from "@/components/Header";
import { Footer } from "@/components/Footer";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const display = Saira({ subsets: ["latin"], variable: "--font-display", style: ["normal", "italic"], weight: ["600", "700", "800"] });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://vantline.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: "Vantline · Live markets on every game", template: "%s · Vantline" },
  description: "In-play sports markets on Solana. The price moves with every score, you can cash out any second, and every score is verified on-chain. Built on the Paradigm pm-AMM.",
  openGraph: {
    title: "Vantline · Live markets on every game",
    description: "The price moves with every score. Cash out any second. Every score verified on Solana.",
    images: ["/brand/vantline-logo.png"],
    siteName: "Vantline",
  },
  twitter: { card: "summary_large_image", title: "Vantline", description: "Live markets on every game, on Solana." },
};

export const viewport: Viewport = { themeColor: "#07060d", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${display.variable} ${mono.variable}`}>
      <body className="min-h-screen">
        <Providers>
          <Header />
          <main>{children}</main>
          <Footer />
          <MobileNav />
        </Providers>
      </body>
    </html>
  );
}
