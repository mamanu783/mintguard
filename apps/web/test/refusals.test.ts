import { QorexError } from "../src/chain/qorexErrors.js";
import { BaseError, ContractFunctionRevertedError, decodeErrorResult, encodeErrorResult } from "viem";
import { describe, expect, it } from "vitest";

import { guardedTokenAbi, mintGuardAbi } from "../src/chain/generated/contracts.js";
import { MESSAGES, WRONG_NETWORK, decodeRevert, directMintAnswer, formatTokens, formatUtcTime, networkRefusal, refusalMessage } from "../src/ui/refusals.js";

type Abi = typeof mintGuardAbi | typeof guardedTokenAbi;

/** A viem error as a failed simulateContract throws it, carrying the decoded custom error. */
function revert(abi: Abi, errorName: string, args: readonly unknown[] = []) {
  const data = encodeErrorResult({ abi, errorName, args } as never);
  const inner = new ContractFunctionRevertedError({ abi, data, functionName: "approve" } as never);
  expect(decodeErrorResult({ abi, data }).errorName).toBe(errorName);
  return new BaseError("Execution reverted", { cause: inner });
}

const at = (iso: string) => BigInt(Date.parse(iso) / 1000);

describe("refusalMessage", () => {
  it("uses the flow's words for the operator minting directly", () => {
    expect(refusalMessage(revert(guardedTokenAbi, "NotController"))).toBe("Minting needs two officer approvals and the waiting period.");
  });

  it("uses the flow's words for a second approval", () => {
    expect(refusalMessage(revert(mintGuardAbi, "AlreadyApproved", [3n]))).toBe("You've already approved this request.");
  });

  it("says when a request can run, in UTC", () => {
    expect(refusalMessage(revert(mintGuardAbi, "TooEarly", [at("2026-12-01T16:40:00Z")]))).toBe("This request can run at 16:40 UTC.");
  });

  it("says how much of the cap is left and when it resets", () => {
    const left = 250_000n * 10n ** 18n;
    expect(refusalMessage(revert(mintGuardAbi, "OverPeriodCap", [left, at("2026-12-02T00:00:00Z")]))).toBe(
      "That's more than this period's cap. 250,000 tokens are left until 00:00 UTC.",
    );
  });

  it("calls every failed signature check a forged approval", () => {
    for (const name of ["SignatureRejected", "UnpinnedKey", "NoKeyRegistered", "KeyPossessionUnproven"]) {
      expect(refusalMessage(revert(mintGuardAbi, name))).toBe("This approval isn't from a registered officer's post-quantum key.");
    }
    expect(refusalMessage(revert(mintGuardAbi, "WrongSignatureLength", [4626n]))).toBe(MESSAGES.forged);
    expect(refusalMessage(revert(mintGuardAbi, "WrongKeyAlgorithm", [2]))).toBe(MESSAGES.forged);
  });

  it("says when a request expired and that it must be asked for again", () => {
    expect(refusalMessage(revert(mintGuardAbi, "Expired", [at("2026-12-07T16:40:00Z")]))).toBe("This request expired on 7 Dec at 16:40 UTC. Ask for it again.");
  });

  it("explains every other MintGuard error in plain English", () => {
    const errors = mintGuardAbi.filter((x) => x.type === "error");
    for (const e of errors) {
      const args = e.inputs.map((i) => (i.type === "address" ? "0x0000000000000000000000000000000000000001" : i.type === "uint8" ? 1 : 1n));
      const message = refusalMessage(revert(mintGuardAbi, e.name, args));
      expect(message, e.name).not.toMatch(/refused this \(|Something went wrong/);
    }
  });

  it("explains the cancel, stale-freeze and reference refusals", () => {
    expect(refusalMessage(revert(mintGuardAbi, "AlreadyCancelled", [3n]))).toBe("This request was cancelled.");
    expect(refusalMessage(revert(mintGuardAbi, "StaleFreeze", [3n]))).toMatch(/frozen again/);
    expect(refusalMessage(revert(mintGuardAbi, "NotAllowedToCancel"))).toMatch(/only by the officer who asked/);
    expect(refusalMessage(revert(mintGuardAbi, "RefNotPlain"))).toMatch(/plain letters/);
  });

  it("answers the direct-mint check only from the token's own refusal, never from a failed read", () => {
    expect(directMintAnswer(revert(guardedTokenAbi, "NotController"))).toBe(MESSAGES.mintDirectly);
    expect(directMintAnswer(new Error("fetch failed"))).toBe("Couldn't run this check. Try again in a moment.");
    expect(directMintAnswer(revert(mintGuardAbi, "NotOperator"))).toBe("Couldn't run this check. Try again in a moment.");
    expect(directMintAnswer(undefined)).toBe("Couldn't run this check. Try again in a moment.");
  });

  it("refuses to write from a wallet that is not on the testnet, or whose network is unknown", () => {
    expect(networkRefusal(9800, 9800)).toBeUndefined();
    expect(networkRefusal(9801, 9800)).toBe(WRONG_NETWORK);
    expect(networkRefusal(1, 9800)).toBe(WRONG_NETWORK);
    expect(networkRefusal(undefined, 9800)).toBe(WRONG_NETWORK);
  });

  it("explains wallet and window refusals", () => {
    expect(refusalMessage(new QorexError("You declined the signature in QoreX.", { code: 4001 }))).toBe("You declined the signature in QoreX.");
    expect(refusalMessage(new BaseError("x", { details: "User rejected the request." }))).toBe("You declined the request in your wallet.");
    expect(refusalMessage(new BaseError("x", { details: "the window does not list 0x54694F5125f908aA11f7C6eFB487d3c0B6ADB245 as an allowed recipient: EVM authorisation window exhausted" }))).toMatch(/doesn't allow this contract/);
    expect(refusalMessage(new Error("boom"))).toBe("Something went wrong. Please try again.");
  });

  it("finds the decoded error deep in the cause chain", () => {
    expect(decodeRevert(new BaseError("outer", { cause: revert(mintGuardAbi, "NonceUsed", [5n]) }))).toEqual({ name: "NonceUsed", args: [5n] });
    expect(decodeRevert(new Error("plain"))).toBeUndefined();
  });
});

describe("formatting", () => {
  it("formats UTC times and token amounts", () => {
    expect(formatUtcTime(at("2026-11-30T23:59:00Z"))).toBe("23:59");
    expect(formatTokens(10n ** 18n / 2n)).toBe("0.5");
    expect(formatTokens(300_000_000_000_000n * 10n ** 18n)).toBe("300,000,000,000,000");
  });
});
