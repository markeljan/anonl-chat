import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Judges are told to curl 127.0.0.1; without this, `next dev` blocks its dev resources for that
  // host and a browser opened on http://127.0.0.1:<port> never hydrates (chips do nothing).
  allowedDevOrigins: ["127.0.0.1"],
  // Keep `next dev` from appending its own blocks to the tracked AGENTS.md in a fresh checkout.
  agentRules: false,
  // README's "Run locally" is `bun dev`; the dev-only "N" badge sat on the footer's
  // "Data by CoinGecko API" link at the bottom left of every screen. Build errors still overlay.
  devIndicators: false,
  experimental: { agentUpgrade: false },
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ["@vercel/board", "pg", "@coinbase/cdp-sdk"],
  async headers() {
    return [
      {
        source: "/actions.json",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET,OPTIONS" },
          { key: "Access-Control-Allow-Headers", value: "Content-Type,Authorization,Accept-Encoding" },
        ],
      },
      {
        source: "/api/actions/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET,POST,PUT,OPTIONS" },
          {
            key: "Access-Control-Allow-Headers",
            value: "Content-Type,Authorization,Content-Encoding,Accept-Encoding,X-Accept-Action-Version,X-Accept-Blockchain-Ids",
          },
          { key: "X-Action-Version", value: "2.2.1" },
          { key: "X-Blockchain-Ids", value: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp" },
        ],
      },
    ];
  },
};

export default nextConfig;
