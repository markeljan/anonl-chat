export function walletProofMessage(origin: string, wallet: string, scope: string, timestamp: string, nonce: string) {
  return ["AnOnL wallet authorization", origin, wallet, scope, timestamp, nonce].join("\n");
}
