// Public examples are independent of the Board store, event bus and wallet identity.
export const publicBoardPreview = {
  dataFreshness: "saved_sample",
  feed: [
    { room: "rwa-stocks", text: "Two Solana issuers appear in the saved Circle equity snapshot." },
    { room: "alpha-desks", text: "A sample swap cites the issuer comparison as its alpha source." },
  ],
  telemetry: [
    { label: "Feed entries", value: 2 },
    { label: "Cited sources", value: 1 },
  ],
  attribution: { label: "Data by CoinGecko API", url: "https://www.coingecko.com" },
  disclaimer: "App-computed — not a CoinGecko field.",
} as const;
