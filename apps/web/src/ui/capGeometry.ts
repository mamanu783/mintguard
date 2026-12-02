/**
 * The cap bar's geometry, from contract values only: `periodCap` is the scale, `minted` is `periodCap − capLeft()`,
 * `proposed` is a request's amount. Positions are fractions of the plot's width (0 to 1).
 */

export interface CapGeometry {
  /** Where the cap line sits: the right edge, or a little before it when room is kept for an overflow. */
  capX: number;
  mintedW: number;
  /** The part of the proposed amount that fits under the cap, starting where the minted bar ends. */
  proposedW: number;
  /** Drawn width of the part past the cap (clipped to the room after the line). */
  overflowW: number;
  /** True when the overflow is larger than the room drawn for it (the bar shows a break mark). */
  clipped: boolean;
  /** Tokens (smallest unit) past the cap; 0 when it fits. */
  overflow: bigint;
  /** Tokens left under the cap now, and after the proposed amount (never below 0). */
  leftNow: bigint;
  leftAfter: bigint;
  fits: boolean;
  state: "empty" | "partial" | "full";
}

/** Width kept after the cap line when an overflow can be drawn. */
export const OVERFLOW_ROOM = 0.14;

const frac = (part: bigint, whole: bigint): number => (whole <= 0n ? 0 : Number((part * 1_000_000n) / whole) / 1_000_000);

export function capGeometry(periodCap: bigint, minted: bigint, proposed = 0n, keepOverflowRoom = false): CapGeometry {
  const m = minted < 0n ? 0n : minted > periodCap ? periodCap : minted;
  const p = proposed < 0n ? 0n : proposed;
  const leftNow = periodCap - m;
  const overflow = m + p > periodCap ? m + p - periodCap : 0n;
  const capX = keepOverflowRoom || overflow > 0n ? 1 - OVERFLOW_ROOM : 1;
  const inside = p > leftNow ? leftNow : p;
  const overflowFull = frac(overflow, periodCap) * capX;
  const room = 1 - capX;
  return {
    capX,
    mintedW: frac(m, periodCap) * capX,
    proposedW: frac(inside, periodCap) * capX,
    overflowW: Math.min(overflowFull, room),
    clipped: overflowFull > room,
    overflow,
    leftNow,
    leftAfter: overflow > 0n ? 0n : leftNow - p,
    fits: overflow === 0n,
    state: m === 0n ? "empty" : m >= periodCap ? "full" : "partial",
  };
}

/** "300 million times the cap" for an absurd amount; nothing when the amount is under twice the cap. */
export function timesCapWords(amount: bigint, periodCap: bigint): string | undefined {
  if (periodCap <= 0n) return undefined;
  const times = amount / periodCap;
  if (times < 2n) return undefined;
  const scales: [bigint, string][] = [
    [10n ** 12n, "trillion"],
    [10n ** 9n, "billion"],
    [10n ** 6n, "million"],
  ];
  for (const [size, word] of scales) {
    if (times >= size) return `${(times / size).toLocaleString("en-US")} ${word} times the cap`;
  }
  return `${times.toLocaleString("en-US")} times the cap`;
}

/** Axis labels: `250k`, `1M`, `1.5M`, from whole tokens. */
export function compactTokens(wholeTokens: bigint): string {
  const n = Number(wholeTokens);
  if (n >= 1e9) return `${+(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${+(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${+(n / 1e3).toFixed(1)}k`;
  return n.toString();
}
