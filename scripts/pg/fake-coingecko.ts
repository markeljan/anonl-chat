/**
 * A stand-in CoinGecko client for the scout store tests: returns the given pools (one SOL pair
 * each, clean token info) after an optional delay, so concurrent processes all read the stored
 * feed before any of them writes. No network.
 */
import type { Coingecko } from "@coingecko/coingecko-typescript";
import { WRAPPED_SOL_MINT } from "../../src/contracts/solana";

export interface FakePool {
  address: string;
  mint: string;
  reserve: string;
}

export function fakePool(n: number, reserve = "84000"): FakePool {
  const id = String.fromCharCode(64 + n).repeat(40);
  return { address: `TestPool${id}`.slice(0, 44), mint: `TestMint${id}`.slice(0, 44), reserve };
}

/** pools/multi requests this process sent through any fakeCoinGecko client. */
export const fakeCalls = { multi: 0 };

export function fakeCoinGecko(pools: () => FakePool[], delayMs = 0): Coingecko {
  const wait = () => (delayMs > 0 ? new Promise((resolve) => setTimeout(resolve, delayMs)) : Promise.resolve());
  const poolItem = (p: FakePool) => ({
    id: `solana_${p.address}`,
    type: "pool",
    attributes: { address: p.address, name: "AAA / SOL", pool_created_at: "2026-12-05T10:00:00Z", reserve_in_usd: p.reserve, volume_usd: { h24: "50000" } },
    relationships: {
      base_token: { data: { id: `solana_${p.mint}`, type: "token" } },
      quote_token: { data: { id: `solana_${WRAPPED_SOL_MINT}`, type: "token" } },
      dex: { data: { id: "raydium", type: "dex" } },
    },
  });
  return {
    onchain: {
      pools: {
        megafilter: {
          get: async () => {
            await wait();
            const list = pools();
            return {
              data: list.map(poolItem),
              included: [
                ...list.map((p) => ({ id: `solana_${p.mint}`, type: "token", attributes: { address: p.mint, symbol: "AAA" } })),
                { id: `solana_${WRAPPED_SOL_MINT}`, type: "token", attributes: { address: WRAPPED_SOL_MINT, symbol: "SOL" } },
              ],
            };
          },
        },
      },
      networks: {
        tokens: {
          info: {
            get: async (mint: string) => ({
              data: { id: `solana_${mint}`, type: "token", attributes: { address: mint, gt_score: 80.5, mint_authority: "no", freeze_authority: "no", holders: { count: 1234, distribution_percentage: { top_10: "20" } } } },
            }),
          },
        },
        // Re-check of followed pools: every requested pool still exists with the current reserves.
        pools: {
          multi: {
            getAddresses: async () => {
              fakeCalls.multi += 1;
              await wait();
              return { data: pools().map(poolItem) };
            },
          },
        },
      },
    },
  } as unknown as Coingecko;
}
