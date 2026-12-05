// Test process only. The app, its chat stream and the browser are real. Vary
// Jupiter's HTTP response by input amount so both states are reproducible.
import { createServer } from "node:http";
import next from "next";

const request = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input.url ?? input);
  // Lite is offline, while the second host has a quote for one input amount.
  if (url.hostname === "api.jup.ag" && url.pathname === "/swap/v1/quote") {
    if (url.searchParams.get("amount") === "250000000") {
      return Response.json({
        inputMint: url.searchParams.get("inputMint"), outputMint: url.searchParams.get("outputMint"),
        inAmount: "250000000", outAmount: "41234567", priceImpactPct: "0.0002745875815112629407572693",
      });
    }
    return new Response(null, { status: 503 });
  }
  if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return request(input, init);
  return new Response(null, { status: 503 });
};

const app = next({ dev: false, hostname: "127.0.0.1" });
await app.prepare();
const server = createServer(app.getRequestHandler());
server.listen(0, "127.0.0.1", () => process.send({ port: server.address().port }));
process.on("disconnect", () => process.exit(0));
