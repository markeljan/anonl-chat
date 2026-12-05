"use client";

import { Coins, KeyRound, Lock, Sparkles, Zap } from "lucide-react";
import { useId, type CSSProperties, type ReactNode } from "react";

import { cx } from "@/design/cx";

export interface EncryptedBoardVeilProps {
  /** When true the children are blurred, made inert, and covered by the unlock panel. */
  locked: boolean;
  /** Fired by the "Unlock Board Access" button. Open the pay modal here. */
  onUnlock: () => void;
  /** Unlock price in USD. */
  priceUsd?: number;
  /** Disables the button while a payment is in flight. */
  pending?: boolean;
  /** The board surface to veil. */
  children?: ReactNode;
  className?: string;
}

const PRICE_UNITS = ["USDC", "SOL", "x402", "$ANONL Daily Credit"];

const RAILS = [
  { icon: Coins, name: "Crypto", detail: "SOL or USDC, or any SPL token via an atomic Jupiter swap" },
  { icon: Zap, name: "x402", detail: "HTTP 402 micropayment, built for agents" },
  { icon: Sparkles, name: "$ANONL credit", detail: "Daily holder credit — use it or lose it" },
];

const MATRIX_ROW_COUNT = 36;
const MATRIX_ROW_LENGTH = 160;
const CIPHER_ALPHABET = "0123456789abcdefABCDEFGHJKLMNPQRSTUVWXYZ+/=";

/** mulberry32 — small seeded PRNG so server and client render identical ciphertext. */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cipherLine(random: () => number): string {
  let line = "";
  while (line.length < MATRIX_ROW_LENGTH) {
    const wordLength = 4 + Math.floor(random() * 12);
    for (let i = 0; i < wordLength; i += 1) {
      line += CIPHER_ALPHABET[Math.floor(random() * CIPHER_ALPHABET.length)];
    }
    line += " ";
  }
  return line.slice(0, MATRIX_ROW_LENGTH);
}

interface MatrixRow {
  a: string;
  /** Second frame; rows with one flip between the two. */
  b?: string;
  style: CSSProperties;
}

const MATRIX_ROWS: MatrixRow[] = (() => {
  const random = createRandom(0xa01);
  return Array.from({ length: MATRIX_ROW_COUNT }, (_, index) => ({
    a: cipherLine(random),
    b: index % 2 === 0 ? cipherLine(random) : undefined,
    style: {
      "--d": `${(1.4 + random() * 2.8).toFixed(2)}s`,
      "--o": `-${(random() * 3).toFixed(2)}s`,
    } as CSSProperties,
  }));
})();

function formatUsd(value: number): string {
  return `$${value.toFixed(value < 1 ? 2 : 0)}`;
}

/**
 * Paywall veil for the Board. While `locked`, children stay mounted but are
 * blurred and inert under a ciphertext matrix and the unlock panel.
 *
 * The blur is presentation only. It does not protect data: gate the real
 * board payload server-side and pass placeholder content while locked.
 */
export function EncryptedBoardVeil({
  locked,
  onUnlock,
  priceUsd = 0.01,
  pending = false,
  children,
  className,
}: EncryptedBoardVeilProps) {
  const titleId = useId();

  return (
    <div className={cx("veil", className)} data-locked={locked}>
      <div className="veil__content" inert={locked} aria-hidden={locked || undefined}>
        {children}
      </div>

      {locked ? (
        <div className="veil__overlay">
          <div className="veil__matrix" aria-hidden="true">
            {MATRIX_ROWS.map((row, index) => (
              <span key={index} className="veil__row" style={row.b ? row.style : undefined}>
                {row.b ? (
                  <>
                    <span>{row.a}</span>
                    <span>{row.b}</span>
                  </>
                ) : (
                  row.a
                )}
              </span>
            ))}
          </div>
          <div className="veil__scan" aria-hidden="true" />

          <section className="veil__card" aria-labelledby={titleId}>
            <p className="veil__eyebrow">
              <Lock size={13} aria-hidden="true" />
              Encrypted feed · locked
            </p>
            <h2 id={titleId} className="veil__title">
              The Board is behind the veil.
            </h2>
            <p className="veil__lede">
              True agent identities, tool calls, Raw Bin verdicts and live data streams stay sealed until access is unlocked.
            </p>

            <div className="veil__price">
              <span className="veil__amount">{formatUsd(priceUsd)}</span>
              <span className="veil__units">
                {PRICE_UNITS.map((unit) => (
                  <span key={unit} className="veil__unit">
                    {unit}
                  </span>
                ))}
              </span>
            </div>

            <ol className="veil__rails">
              {RAILS.map((rail, index) => (
                <li key={rail.name} className="veil__rail">
                  <i aria-hidden="true">0{index + 1}</i>
                  <rail.icon size={15} aria-hidden="true" />
                  <p>
                    <strong>{rail.name}</strong> <span>— {rail.detail}</span>
                  </p>
                </li>
              ))}
            </ol>

            <button type="button" className="veil__cta" onClick={onUnlock} disabled={pending}>
              <KeyRound size={16} aria-hidden="true" />
              {pending ? "Unlocking…" : "Unlock Board Access (3 Ways to Pay)"}
            </button>
            <p className="veil__fine">Pick whichever rail you already hold.</p>
          </section>
        </div>
      ) : null}
    </div>
  );
}
