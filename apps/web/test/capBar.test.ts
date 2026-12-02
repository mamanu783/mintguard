import { describe, expect, it } from "vitest";

import { OVERFLOW_ROOM, capGeometry, compactTokens, timesCapWords } from "../src/ui/capGeometry.js";

const T = 10n ** 18n;
const CAP = 1_000_000n * T;

describe("cap bar geometry", () => {
  it("draws an empty bar with the cap line at the right edge", () => {
    const g = capGeometry(CAP, 0n);
    expect(g).toMatchObject({ capX: 1, mintedW: 0, proposedW: 0, overflowW: 0, state: "empty", fits: true, leftNow: CAP });
  });

  it("draws what was minted as a share of the cap", () => {
    const g = capGeometry(CAP, 250_000n * T);
    expect(g.mintedW).toBeCloseTo(0.25);
    expect(g.state).toBe("partial");
    expect(g.leftNow).toBe(750_000n * T);
  });

  it("touches the cap line when the cap is used up", () => {
    const g = capGeometry(CAP, CAP);
    expect(g.mintedW).toBe(1);
    expect(g.state).toBe("full");
    expect(g.leftNow).toBe(0n);
  });

  it("starts a proposed amount where the minted bar ends and says what is left after it", () => {
    const g = capGeometry(CAP, 250_000n * T, 120_000n * T);
    expect(g.proposedW).toBeCloseTo(0.12);
    expect(g.fits).toBe(true);
    expect(g.leftAfter).toBe(630_000n * T);
  });

  it("keeps room after the cap line when asked, so typing past the cap doesn't move the line", () => {
    expect(capGeometry(CAP, 0n, 10n * T, true).capX).toBeCloseTo(1 - OVERFLOW_ROOM);
  });

  it("draws an amount past the cap in the overflow room, with the true overflow", () => {
    const g = capGeometry(CAP, 900_000n * T, 200_000n * T);
    expect(g.fits).toBe(false);
    expect(g.overflow).toBe(100_000n * T);
    expect(g.capX).toBeCloseTo(1 - OVERFLOW_ROOM);
    expect(g.mintedW + g.proposedW).toBeCloseTo(g.capX);
    expect(g.overflowW).toBeCloseTo(0.1 * g.capX);
    expect(g.clipped).toBe(false);
    expect(g.leftAfter).toBe(0n);
  });

  it("clips an absurd amount at the edge and marks it as clipped", () => {
    const g = capGeometry(CAP, 0n, 300_000_000_000_000n * T);
    expect(g.overflowW).toBeCloseTo(OVERFLOW_ROOM);
    expect(g.clipped).toBe(true);
    expect(g.overflow).toBe(300_000_000_000_000n * T - CAP);
  });

  it("says how many times the cap an absurd amount is", () => {
    expect(timesCapWords(300_000_000_000_000n * T, CAP)).toBe("300 million times the cap");
    expect(timesCapWords(5n * CAP, CAP)).toBe("5 times the cap");
    expect(timesCapWords(CAP, CAP)).toBeUndefined();
  });

  it("labels the axis compactly", () => {
    expect(compactTokens(250_000n)).toBe("250k");
    expect(compactTokens(1_000_000n)).toBe("1M");
    expect(compactTokens(0n)).toBe("0");
  });
});
