import { CheckFailure, type DeployChecks } from "./checks";

const chatPath = "/api/chat";
const prompt = "/swap 1 SOL to ANONL";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Inspect the structured single-card response without printing upstream text. */
export function inspectSwapStream(body: string): string {
  let root: unknown;
  const elements = new Map<string, unknown>();
  const evidence = new Set<string>();
  let source = "unreported";
  let finished = false;
  let done = false;
  for (const block of body.replace(/\r\n?/g, "\n").split("\n\n")) {
    const data = block.split("\n").filter(line => line.startsWith("data:"))
      .map(line => line.slice(5).trimStart()).join("\n");
    if (!data) continue;
    if (done) throw new CheckFailure("unexpected data after stream end");
    if (data === "[DONE]") {
      done = true;
      continue;
    }
    let event: unknown;
    try { event = JSON.parse(data); } catch { throw new CheckFailure("invalid SSE event JSON"); }
    if (!record(event)) throw new CheckFailure("invalid SSE event");
    if (["error", "abort", "tool-input-error", "tool-output-error"].includes(String(event.type)) ||
        event.finishReason === "error") throw new CheckFailure("stream contains an error or abort");
    if (event.type === "finish") finished = true;
    if (event.type === "data-chat-source" && (event.data === "deterministic" || event.data === "gateway")) {
      source = event.data;
    }
    if (event.type === "data-blink-quote" && record(event.data) &&
        event.data.inputSymbol === "SOL" && event.data.outputSymbol === "ANONL" &&
        event.data.estimatedOutUi === "No liquidity pool yet" && typeof event.data.cardId === "string") {
      evidence.add(event.data.cardId);
    }
    if (event.type !== "data-spec" || !record(event.data)) continue;
    if (event.data.type === "flat" && record(event.data.spec) && record(event.data.spec.elements)) {
      root = event.data.spec.root;
      elements.clear();
      for (const [id, element] of Object.entries(event.data.spec.elements)) elements.set(id, element);
    }
    const patch = event.data.patch;
    if (event.data.type !== "patch" || !record(patch) || typeof patch.path !== "string") continue;
    if (patch.path === "/root") root = patch.value;
    const element = /^\/elements\/([^/]+)$/.exec(patch.path);
    if (element) elements.set(element[1], patch.value);
  }
  if (!done || !finished) throw new CheckFailure("incomplete chat stream");
  const card = typeof root === "string" ? elements.get(root) : undefined;
  if (!record(card) || card.type !== "BlinkSwapCard" || !record(card.props) ||
      typeof card.props.cardId !== "string" || !evidence.has(card.props.cardId)) {
    throw new CheckFailure("missing grounded SOL to ANONL swap card");
  }
  return `BlinkSwapCard, no liquidity, source=${source}`;
}

export async function checkChat(c: Pick<DeployChecks, "request" | "check">) {
  await c.check("swap chat stream", async () => {
    const capabilities = await c.request(chatPath, { method: "OPTIONS" });
    if (!capabilities.ok || capabilities.headers.get("x-anonl-read-only-swap") !== "anonl-no-liquidity-v1") {
      throw new CheckFailure("read-only swap capability unavailable; POST skipped");
    }
    const response = await c.request(chatPath, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", parts: [{ type: "text", text: prompt }] }] }),
    });
    if (response.status !== 200 || !response.headers.get("content-type")?.startsWith("text/event-stream")) {
      throw new CheckFailure(`expected a 200 chat event stream, HTTP ${response.status}`);
    }
    return inspectSwapStream(await response.text());
  });
}
