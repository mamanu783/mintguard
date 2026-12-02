import { Info } from "lucide-react";
import { useState } from "react";

import { formatCountdown, secondsUntil } from "../features/public/capStats.js";
import { capGeometry, compactTokens, timesCapWords } from "./capGeometry.js";
import { formatTokens, formatUtcTime } from "./refusals.js";

const UNIT = 10n ** 18n;

export interface CapReads {
  periodCap: bigint;
  capLeft: bigint;
  periodEnd: bigint;
  periodLength: bigint;
}

/** "Cap today" when a period is one day; otherwise "Cap this period". The word comes from `periodLength`. */
export const capTitle = (periodLength: bigint) => (periodLength === 86_400n ? "Cap today" : "Cap this period");

/**
 * The cap bullet graph: minted this period (ink), a proposed amount (gold, hatched, outlined), the cap as a heavy
 * line, and anything past it in red hatch. Every value is a contract read; the caption says the same in words.
 */
export function CapBar({
  reads,
  now,
  proposed,
  size = "lg",
  keepOverflowRoom = false,
  caption,
  block,
}: {
  reads?: CapReads;
  now: bigint;
  proposed?: bigint;
  size?: "lg" | "md" | "sm";
  keepOverflowRoom?: boolean;
  /** Replaces the standard caption (for example with a refusal). */
  caption?: React.ReactNode;
  block?: bigint;
}) {
  const [explain, setExplain] = useState(false);
  const plotH = size === "lg" ? "h-12" : size === "md" ? "h-10" : "h-3";
  const capLineExtra = size === "sm" ? "-top-1 -bottom-1" : "-top-1.5 -bottom-1.5";

  if (!reads) {
    return (
      <figure className="m-0" aria-busy="true">
        <div className={`relative rounded-md border border-line-strong bg-paper-2 ${plotH} animate-pulse`} />
        <figcaption className="mt-2 text-sm text-muted">Reading the cap from QoreChain testnet…</figcaption>
      </figure>
    );
  }

  const minted = reads.periodCap - reads.capLeft;
  const g = capGeometry(reads.periodCap, minted, proposed ?? 0n, keepOverflowRoom);
  const reset = formatUtcTime(reads.periodEnd);
  const wait = formatCountdown(secondsUntil(reads.periodEnd, now));
  const title = capTitle(reads.periodLength);
  const pct = (x: number) => `${(x * 100).toFixed(3)}%`;
  const ticks = [0n, 1n, 2n, 3n, 4n].map((q) => (reads.periodCap * q) / 4n / UNIT);

  let standard: React.ReactNode;
  if (proposed !== undefined && proposed > 0n) {
    standard = g.fits ? (
      <>Minted {formatTokens(minted)} · This request {formatTokens(proposed)} · Left after it {formatTokens(g.leftAfter)} of {formatTokens(reads.periodCap)} mgUSD</>
    ) : (
      <>
        Minted {formatTokens(minted)} · This request {formatTokens(proposed)} · {formatTokens(g.overflow)} mgUSD past the cap
        {timesCapWords(proposed, reads.periodCap) && <> ({timesCapWords(proposed, reads.periodCap)})</>}
      </>
    );
  } else if (g.state === "empty") {
    standard = <>Nothing minted this period. {formatTokens(reads.periodCap)} mgUSD left until {reset} UTC.</>;
  } else if (g.state === "full") {
    standard = (
      <span className="text-pend">
        Cap reached. Minting resumes at {reset} UTC (in {wait}).
      </span>
    );
  } else {
    standard = <>Minted {formatTokens(minted)} · Left {formatTokens(g.leftNow)} of {formatTokens(reads.periodCap)} mgUSD</>;
  }

  return (
    <figure className="m-0" role="group" aria-label={title}>
      {size !== "sm" && (
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <figcaption className="flex items-center gap-1.5 text-sm font-semibold">
            {title}
            <button
              type="button"
              aria-expanded={explain}
              onClick={() => setExplain(!explain)}
              className="inline-flex size-6 items-center justify-center rounded-full text-muted hover:text-ink"
              aria-label="How the cap works"
            >
              <Info aria-hidden="true" className="size-3.5" />
            </button>
          </figcaption>
          <p className="num text-sm text-muted">
            resets {reset} UTC · in {wait}
          </p>
        </div>
      )}
      {explain && size !== "sm" && (
        <p className="mb-3 rounded-control bg-paper px-3 py-2 text-sm text-ink-2">
          The cap is per fixed period, not rolling: a full cap at the end of one period and another at the start of the next is possible. Every mint is checked against it again when it runs.
        </p>
      )}
      <div aria-hidden="true" className={`relative ${size === "sm" ? "my-1.5" : "my-2"}`}>
        <div className={`relative overflow-hidden rounded-md border border-line-strong bg-paper-2 ${plotH}`} style={{ width: pct(g.capX) }}>
          <div className="grow-in absolute inset-y-0 left-0 bg-ink" style={{ width: pct(g.mintedW / g.capX) }} />
          {g.proposedW > 0 && (
            <div className="hatch-proposed absolute inset-y-0 rounded-sm" style={{ left: `calc(${pct(g.mintedW / g.capX)} + 2px)`, width: `calc(${pct(g.proposedW / g.capX)} - 2px)` }} />
          )}
        </div>
        {g.overflowW > 0 && (
          <div className={`hatch-over absolute top-0 rounded-r-md ${plotH}`} style={{ left: pct(g.capX), width: pct(g.overflowW) }}>
            {g.clipped && <span className="absolute -right-0.5 top-1/2 -translate-y-1/2 bg-white px-0.5 text-xs font-bold leading-none text-danger">»</span>}
          </div>
        )}
        <div className={`absolute ${capLineExtra} w-[3px] -translate-x-1/2 rounded-full bg-ink`} style={{ left: pct(g.capX) }} />
      </div>
      {size === "lg" && (
        <div aria-hidden="true" className="num relative h-4 text-[0.6875rem] font-medium text-muted" style={{ width: pct(g.capX) }}>
          {ticks.map((t, i) => (
            <span key={i} className={`absolute whitespace-nowrap ${i === 0 ? "" : i === 4 ? "-translate-x-full" : "-translate-x-1/2"} ${i % 2 === 1 ? "hidden sm:inline" : ""}`} style={{ left: `${i * 25}%` }}>
              {i === 4 ? `${compactTokens(t)} cap` : compactTokens(t)}
            </span>
          ))}
        </div>
      )}
      <p className={`num ${size === "sm" ? "text-xs" : "mt-2 text-sm"} text-ink-2`} aria-live={g.state === "full" ? "off" : "polite"}>
        {caption ?? standard}
      </p>
      {size === "sm" && <p className="sr-only-text">{title}, resets {reset} UTC.</p>}
      {block !== undefined && <p className="num mt-1 text-xs text-muted">read at block {block.toLocaleString("en-US")}</p>}
    </figure>
  );
}
