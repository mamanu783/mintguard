import { describe, expect, it } from "vitest";

import { groupHistory, type LogLike } from "../src/features/public/historyGroups.js";

const A = "0x00000000000000000000000000000000000000aa";
const O1 = "0x00000000000000000000000000000000000000a1";
const O2 = "0x00000000000000000000000000000000000000a2";
let n = 0;
const log = (eventName: string, args: Record<string, unknown>, block: number, tx = `0x${(++n).toString(16)}`, logIndex = 0): LogLike => ({ eventName, args, blockNumber: BigInt(block), transactionHash: tx, logIndex });

describe("groupHistory", () => {
  const logs = [
    log("RoleChanged", { slot: 0, account: A }, 1, "0xdeploy", 0),
    log("RoleChanged", { slot: 1, account: O1 }, 1, "0xdeploy", 1),
    log("Requested", { id: 1n, action: 1, to: A, amount: 10n, ref: "r1" }, 10),
    log("Approved", { id: 1n, officer: O1 }, 11),
    log("Approved", { id: 1n, officer: O2 }, 12),
    log("Executed", { id: 1n }, 20),
    log("Frozen", { account: A }, 25),
    log("Requested", { id: 2n, action: 2, to: A, amount: 1n, ref: "" }, 30),
    log("Approved", { id: 2n, officer: O1 }, 31),
    log("Cancelled", { id: 2n, by: O2 }, 32),
    log("Requested", { id: 3n, action: 2, to: A, amount: 1n, ref: "" }, 40),
    log("Executed", { id: 3n }, 41, "0xrun3", 0),
    log("Unfrozen", { account: A }, 41, "0xrun3", 1),
    log("Requested", { id: 4n, action: 1, to: A, amount: 5n, ref: "" }, 50),
  ];

  it("makes one row per request, plus freezes and deploy-time roles, newest first", () => {
    const rows = groupHistory(logs);
    expect(rows.map((r) => r.key.replace(/^freeze-.*/, "freeze"))).toEqual(["request-4", "request-3", "request-2", "freeze", "request-1", "roles-0xdeploy"]);
  });

  it("gives each request its outcome and approvers", () => {
    const rows = groupHistory(logs, (id) => (id === 4n ? "waiting" : undefined));
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(byKey["request-1"]).toMatchObject({ outcome: "ran", approvers: [O1, O2], amount: 10n, ref: "r1" });
    expect(byKey["request-2"]).toMatchObject({ outcome: "cancelled", approvers: [O1] });
    expect(byKey["request-4"].outcome).toBe("waiting");
    expect(byKey["roles-0xdeploy"].events).toHaveLength(2);
  });

  it("keeps every event of a request, including what its run did, in order", () => {
    const run3 = groupHistory(logs).find((r) => r.key === "request-3")!;
    expect(run3.events.map((e) => e.eventName)).toEqual(["Requested", "Executed", "Unfrozen"]);
  });

  it("says 'not run' when the contract's state for an old request isn't known", () => {
    expect(groupHistory(logs).find((r) => r.key === "request-4")!.outcome).toBe("not-run");
  });
});
