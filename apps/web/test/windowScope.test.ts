import { nativeAddress } from "../src/chain/address.js";
import { describe, expect, it } from "vitest";

import { judgeWindowTargets } from "../src/features/operator/windowScope.js";

const GUARD = "0xD602EF117Fd468831ae1E7030825A36D9695D3fC";
const TOKEN = "0x0b4f52feAA07Da0f056464F4F4fC62b22ED3E188";

describe("judgeWindowTargets", () => {
  it("accepts a window that lists only MintGuard, in either address form", () => {
    expect(judgeWindowTargets([GUARD], GUARD).ok).toBe(true);
    expect(judgeWindowTargets([GUARD.toLowerCase()], GUARD).ok).toBe(true);
    expect(judgeWindowTargets([nativeAddress(GUARD)], GUARD).ok).toBe(true);
  });

  it("warns about a window that admits any contract", () => {
    const verdict = judgeWindowTargets([], GUARD);
    expect(verdict.ok).toBe(false);
    expect(verdict.message).toMatch(/admits any contract/);
  });

  it("warns about every other contract a window lists, even beside MintGuard", () => {
    const verdict = judgeWindowTargets([GUARD, TOKEN], GUARD);
    expect(verdict.ok).toBe(false);
    expect(verdict.message).toContain(TOKEN);
    expect(judgeWindowTargets([TOKEN], GUARD).ok).toBe(false);
  });
});
