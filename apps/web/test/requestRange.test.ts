import { describe, expect, it } from "vitest";

import { READ_PAGE, historyIsComplete, idsBelow, mayStillBeLive } from "../src/features/officers/requestRange.js";

describe("idsBelow", () => {
  it("lists the newest ids first, one page at a time", () => {
    expect(idsBelow(10n, 3)).toEqual([10n, 9n, 8n]);
    expect(idsBelow(7n, READ_PAGE)).toEqual([7n, 6n, 5n, 4n, 3n, 2n, 1n]);
  });

  it("is empty when there is nothing left", () => {
    expect(idsBelow(0n, READ_PAGE)).toEqual([]);
  });
});

describe("historyIsComplete", () => {
  it("is complete only when the node returned an event for every counted request", () => {
    expect(historyIsComplete(7, 7n)).toBe(true);
    expect(historyIsComplete(0, 0n)).toBe(true);
    expect(historyIsComplete(6, 7n)).toBe(false);
    expect(historyIsComplete(0, 3n)).toBe(false);
  });
});

describe("mayStillBeLive", () => {
  const delay = 300n;
  const lifetime = 604_800n;

  it("is live until the latest second a request could expire", () => {
    expect(mayStillBeLive(1_000n, delay, lifetime, 1_000n + delay + lifetime - 1n)).toBe(true);
    expect(mayStillBeLive(1_000n, delay, lifetime, 1_000n + delay + lifetime)).toBe(false);
  });

  it("never stops early for an unfreeze, which expires sooner than a mint", () => {
    const unfreezeExpires = 1_000n + lifetime;
    expect(mayStillBeLive(1_000n, delay, lifetime, unfreezeExpires)).toBe(true);
  });
});
