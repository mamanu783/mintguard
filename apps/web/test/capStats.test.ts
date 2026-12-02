import { describe, expect, it } from "vitest";

import { capLeftOf, fitsCap, isLive, formatCountdown, periodEndOf, periodOf, periodStartOf, readyAtOf, secondsUntil } from "../src/features/public/capStats.js";

const DAY = 86_400n;
const CAP = 1_000_000n * 10n ** 18n;

describe("period arithmetic", () => {
  const boundary = 20_000n * DAY;

  it("counts the last second in its period and starts a new one at the boundary", () => {
    expect(periodOf(boundary - 1n, DAY)).toBe(19_999n);
    expect(periodOf(boundary, DAY)).toBe(20_000n);
    expect(periodEndOf(boundary - 1n, DAY)).toBe(boundary);
    expect(periodEndOf(boundary, DAY)).toBe(boundary + DAY);
    expect(periodStartOf(boundary + 5n, DAY)).toBe(boundary);
  });
});

describe("cap", () => {
  it("leaves what is not minted, never below zero", () => {
    expect(capLeftOf(0n, CAP)).toBe(CAP);
    expect(capLeftOf(750_000n * 10n ** 18n, CAP)).toBe(250_000n * 10n ** 18n);
    expect(capLeftOf(CAP, CAP)).toBe(0n);
    expect(capLeftOf(CAP + 1n, CAP)).toBe(0n);
  });

  it("allows exactly the cap and nothing above it", () => {
    expect(fitsCap(300_000n, 700_000n, 1_000_000n)).toBe(true);
    expect(fitsCap(300_001n, 700_000n, 1_000_000n)).toBe(false);
    expect(fitsCap(300_000_000_000_000n * 10n ** 18n, 0n, CAP)).toBe(false);
  });
});

describe("waits and countdowns", () => {
  it("makes mints and role changes wait, and unfreezes not", () => {
    expect(readyAtOf(1_000n, 300n, true)).toBe(1_300n);
    expect(readyAtOf(1_000n, 300n, false)).toBe(1_000n);
  });

  it("treats a request as live until the second before it expires", () => {
    expect(isLive(false, false, 1_000n, 999n)).toBe(true);
    expect(isLive(false, false, 1_000n, 1_000n)).toBe(false);
    expect(isLive(true, false, 1_000n, 10n)).toBe(false);
    expect(isLive(false, true, 1_000n, 10n)).toBe(false);
  });

  it("counts down to zero", () => {
    expect(secondsUntil(1_300n, 1_000n)).toBe(300n);
    expect(secondsUntil(1_300n, 1_300n)).toBe(0n);
    expect(secondsUntil(1_300n, 2_000n)).toBe(0n);
  });

  it("formats countdowns", () => {
    expect(formatCountdown(9n)).toBe("9s");
    expect(formatCountdown(245n)).toBe("4m 05s");
    expect(formatCountdown(3_725n)).toBe("1h 02m 05s");
  });
});
