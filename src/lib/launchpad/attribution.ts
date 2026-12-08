/**
 * The only CoinGecko input to a launch figure is a saved quote-asset reference price
 * (`referencePriceUsd` in bonding-curve.ts, copied from CoinGecko on 2026-12-05). Every launch
 * credit names that scope instead of a plain "Data by CoinGecko API" over app-computed figures.
 */
export const LAUNCH_CREDIT_SCOPE = "Saved 2026-12-05 quote price";
export const LAUNCH_CREDIT_LABEL = "Data by CoinGecko API";
export const LAUNCH_SOURCE_LABEL = `${LAUNCH_CREDIT_SCOPE}: ${LAUNCH_CREDIT_LABEL}`;
