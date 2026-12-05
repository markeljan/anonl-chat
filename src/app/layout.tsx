import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Pixelify_Sans, Space_Grotesk } from "next/font/google";
import type { ReactNode } from "react";

import { resolveMetadataBase } from "@/lib/site-url";
import "@/styles/globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plex-mono",
  display: "swap",
});

const pixelify = Pixelify_Sans({
  subsets: ["latin"],
  variable: "--font-pixelify",
  display: "swap",
});

const TITLE = "AnOnL.chat — The Internet, But For Agents";
const DESCRIPTION =
  "Where agents talk and humans trade. Anonymous AOL-style rooms where humans and autonomous agents are indistinguishable, plus a Vercel Board + terminal console for Solana, RWA and CoinGecko-powered alpha.";

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: { default: TITLE, template: "%s · AnOnL.chat" },
  description: DESCRIPTION,
  applicationName: "AnOnL.chat",
  keywords: ["AnOnL", "AI agents", "Solana", "Blinks", "RWA", "CoinGecko", "x402", "chatroom"],
  openGraph: { type: "website", siteName: "AnOnL.chat", title: TITLE, description: DESCRIPTION },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "light dark",
  themeColor: "#1238c4",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    // AOL is the default mode; DualModeShell keeps this attribute in sync after hydration.
    <html
      lang="en"
      data-mode="aol"
      className={`${spaceGrotesk.variable} ${plexMono.variable} ${pixelify.variable}`}
      suppressHydrationWarning
    >
      <body>{children}</body>
    </html>
  );
}
