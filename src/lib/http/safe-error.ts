import { randomBytes } from "node:crypto";

/**
 * Public-safe handling for unexpected errors. Upstream messages (CoinGecko, Jupiter, Solana RPC,
 * Neon) can carry URLs, API keys, hostnames or SQL, so responses carry only a fixed message and
 * a short random id. The server log gets that id, the route scope and the error's class name
 * (plus a numeric status when present), never the message, stack or cause.
 */
export function newErrorId(): string {
  return randomBytes(4).toString("hex");
}

export function errorKind(error: unknown): string {
  if (error instanceof Error) return /^[A-Za-z][\w]{0,63}$/.test(error.name) ? error.name : "Error";
  return typeof error;
}

/** Log one unexpected error without its message and return the id to show the caller. */
export function logInternalError(scope: string, error: unknown): string {
  const errorId = newErrorId();
  const status = (error as { status?: unknown } | null)?.status;
  const statusPart = typeof status === "number" && Number.isInteger(status) ? ` status=${status}` : "";
  console.error(`[anonl] ${scope} internal error id=${errorId} kind=${errorKind(error)}${statusPart}`);
  return errorId;
}
