const THOUSANDS_NUMBER = /(?<![\w.,])\d{1,3}(?:,\d{3})+(?![\d,])/g;

/**
 * "swap 1,000 usdc to sol" → "swap 1000 usdc to sol"; "10,000.50" → "10000.50". Only whole groups
 * of three digits count as thousands: "0,5" and "1,00" are left as typed, for the caller to refuse.
 */
export function stripThousandsCommas(text: string): string {
  return text.replace(THOUSANDS_NUMBER, (number) => number.replace(/,/g, ""));
}
