import { describe, expect, it } from "vitest";

import { trackState } from "../src/ui/trackSteps.js";

const officers = ["0x00000000000000000000000000000000000000a1", "0x00000000000000000000000000000000000000a2", "0x00000000000000000000000000000000000000a3"];
const req = (over: object = {}) => ({ action: 1, createdAt: 1_000n, executed: false, cancelled: false, expiresAt: 100_000n, approvers: [] as string[], stale: false, ...over });

describe("approval track", () => {
  it("waits for approvals until two count, marking who approved", () => {
    const t = trackState(req({ approvers: [officers[1]] }), officers, 300n, 1_010n);
    expect(t.phase).toBe("approvals");
    expect(t.count).toBe(1);
    expect(t.dots.map((d) => d.approved)).toEqual([false, true, false]);
  });

  it("waits the delay after two approvals, then is ready", () => {
    const two = req({ approvers: [officers[0], officers[2]] });
    const waiting = trackState(two, officers, 300n, 1_150n);
    expect(waiting.phase).toBe("waiting");
    expect(waiting.readyAt).toBe(1_300n);
    expect(waiting.waited).toBeCloseTo(0.5);
    expect(trackState(two, officers, 300n, 1_300n).phase).toBe("ready");
  });

  it("doesn't wait for an unfreeze", () => {
    const t = trackState(req({ action: 2, approvers: [officers[0], officers[1]] }), officers, 300n, 1_000n);
    expect(t).toMatchObject({ phase: "ready", waits: false, waited: 1 });
  });

  it("ends as ran, cancelled, out of date or expired", () => {
    expect(trackState(req({ executed: true }), officers, 300n, 2_000n).phase).toBe("ran");
    expect(trackState(req({ cancelled: true }), officers, 300n, 2_000n).phase).toBe("cancelled");
    expect(trackState(req({ stale: true }), officers, 300n, 2_000n).phase).toBe("stale");
    expect(trackState(req(), officers, 300n, 100_000n).phase).toBe("expired");
  });
});
