import { BaseError, ContractFunctionRevertedError, encodeErrorResult } from "viem";
import { describe, expect, it } from "vitest";

import { guardedTokenAbi, mintGuardAbi } from "../src/chain/generated/contracts.js";
import { judgeCheck, pickForgeTarget } from "../src/features/public/attackChecks.js";
import { MESSAGES, NOT_CHECKED } from "../src/ui/refusals.js";

type Abi = typeof mintGuardAbi | typeof guardedTokenAbi;

function revert(abi: Abi, errorName: string, args: readonly unknown[] = []) {
  const data = encodeErrorResult({ abi, errorName, args } as never);
  return new BaseError("Execution reverted", { cause: new ContractFunctionRevertedError({ abi, data, functionName: "x" } as never) });
}

const network = new BaseError("HTTP request failed", { cause: new Error("fetch failed") });

describe("Try to break it: only the expected refusal counts", () => {
  it("counts the token's NotController as the direct-mint refusal", () => {
    expect(judgeCheck("direct", revert(guardedTokenAbi, "NotController"))).toEqual({ refused: true, message: MESSAGES.mintDirectly, errorName: "NotController" });
  });

  it("counts OverPeriodCap as the 300 trillion refusal, with the plan's wording and live values", () => {
    const answer = judgeCheck("huge", revert(mintGuardAbi, "OverPeriodCap", [1_000_000n * 10n ** 18n, BigInt(Date.parse("2026-12-03T00:00:00Z") / 1000)]));
    expect(answer).toEqual({ refused: true, message: "That's more than this period's cap. 1,000,000 tokens are left until 00:00 UTC.", errorName: "OverPeriodCap" });
  });

  it("counts every forged-signature error as the forged-approval refusal", () => {
    for (const name of ["SignatureRejected", "UnpinnedKey", "NoKeyRegistered", "KeyPossessionUnproven"]) {
      expect(judgeCheck("forged", revert(mintGuardAbi, name))).toMatchObject({ refused: true, message: MESSAGES.forged, errorName: name });
    }
  });

  it("never shows a network failure as a refusal", () => {
    for (const id of ["direct", "huge", "forged"] as const) expect(judgeCheck(id, network)).toEqual({ refused: false, message: NOT_CHECKED });
  });

  it("never shows a different contract error as the expected refusal", () => {
    expect(judgeCheck("huge", revert(mintGuardAbi, "NotOperator"))).toEqual({ refused: false, message: NOT_CHECKED });
    expect(judgeCheck("forged", revert(mintGuardAbi, "AlreadyExecuted", [7n]))).toEqual({ refused: false, message: NOT_CHECKED });
    expect(judgeCheck("direct", revert(mintGuardAbi, "NotOperator"))).toEqual({ refused: false, message: NOT_CHECKED });
  });
});

describe("pickForgeTarget", () => {
  const officers = ["0x00000000000000000000000000000000000000a1", "0x00000000000000000000000000000000000000a2", "0x00000000000000000000000000000000000000a3"];
  const req = (id: bigint, over: object = {}) => ({ id, executed: false, cancelled: false, expiresAt: 1_000n, approvers: [] as string[], ...over });

  it("uses the newest request the contract still lets officers approve, with an officer who hasn't approved it", () => {
    const t = pickForgeTarget([req(1n), req(2n, { approvers: [officers[0]] }), req(3n, { executed: true })], officers, 500n);
    expect(t).toEqual({ id: 2n, officer: officers[1] });
  });

  it("finds nothing when every request ran, was cancelled or expired", () => {
    expect(pickForgeTarget([req(1n, { executed: true }), req(2n, { cancelled: true }), req(3n)], officers, 1_000n)).toBeUndefined();
  });
});
