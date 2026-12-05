import { address } from "@solana/kit";
import { TOKEN_2022_PROGRAM_ADDRESS } from "@solana-program/token-2022";
import type { CreditHolding } from "@/lib/rewards/credits";
import { mainnetRpc } from "./tx-bridge";

export async function readAnonlHolding(wallet: string): Promise<CreditHolding> {
  const mint = process.env.ANONL_TOKEN_MINT;
  if (!mint) return { balanceUi: 0, supplyPct: 0 };
  const rpc = mainnetRpc();
  const config = { commitment: "confirmed" as const };
  const opts = { abortSignal: AbortSignal.timeout(7_000) };
  const mintAddress = address(mint);
  const [accounts, supply, data] = await Promise.all([
    rpc.getTokenAccountsByOwner(address(wallet), { mint: mintAddress }, { ...config, encoding: "jsonParsed" }).send(opts),
    rpc.getTokenSupply(mintAddress, config).send(opts),
    rpc.getAccountInfo(mintAddress, { ...config, encoding: "base64", dataSlice: { length: 0, offset: 0 } }).send(opts),
  ]);
  if (data.value?.owner !== TOKEN_2022_PROGRAM_ADDRESS) throw new Error("ANONL mint is unavailable");
  const balance = accounts.value.reduce((total, { account }) => {
    if (account.owner !== TOKEN_2022_PROGRAM_ADDRESS || !("parsed" in account.data)) return total;
    const info = account.data.parsed.info as { tokenAmount: { amount: string }; mint: string; owner: string };
    return info.mint === mintAddress && info.owner === wallet ? total + BigInt(info.tokenAmount.amount) : total;
  }, 0n);
  const supplyUnits = BigInt(supply.value.amount);
  return {
    balanceUi: Number(balance) / (10 ** supply.value.decimals),
    supplyPct: supplyUnits ? 100 * Number(balance) / Number(supplyUnits) : 0,
  };
}
