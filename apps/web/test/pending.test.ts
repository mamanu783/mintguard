import { describe, expect, it } from "vitest";

import { isPending, type RequestRow } from "../src/features/officers/ApprovalsPage.js";

const row = (over: Partial<RequestRow> = {}): RequestRow => ({
  id: 1n, action: 2, to: "0x0000000000000000000000000000000000000001", amount: 1n, ref: "", createdAt: 100n,
  executed: false, cancelled: false, requester: "0x0000000000000000000000000000000000000002", expiresAt: 1_000n,
  valid: 2, approvers: [], stale: false, ...over,
});

describe("isPending", () => {
  it("lists a request that can still run", () => {
    expect(isPending(row(), 500n)).toBe(true);
  });

  it("drops a request that ran, was cancelled, expired, or is an unfreeze answering an older freeze", () => {
    expect(isPending(row({ executed: true }), 500n)).toBe(false);
    expect(isPending(row({ cancelled: true }), 500n)).toBe(false);
    expect(isPending(row(), 1_000n)).toBe(false);
    expect(isPending(row({ stale: true }), 500n)).toBe(false);
  });
});
