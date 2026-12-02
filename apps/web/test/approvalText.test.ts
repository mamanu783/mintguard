import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { ACTION_WORDS, buildApprovalText, newNonce } from "../src/features/officers/approvalText.js";

const file = JSON.parse(readFileSync(new URL("../../contracts/test/vectors/approval-text.json", import.meta.url), "utf8")) as {
  vectors: Array<Record<"name" | "chainId" | "controller" | "signer" | "requestId" | "action" | "to" | "amount" | "expiresAt" | "nonce" | "expected", string>>;
};

describe("buildApprovalText", () => {
  for (const v of file.vectors) {
    it(`matches the shared vector: ${v.name}`, () => {
      const text = buildApprovalText({
        controller: v.controller as `0x${string}`,
        chainId: BigInt(v.chainId),
        signer: v.signer as `0x${string}`,
        requestId: BigInt(v.requestId),
        action: ACTION_WORDS.indexOf(v.action as never),
        to: v.to as `0x${string}`,
        amount: BigInt(v.amount),
        expiresAt: BigInt(v.expiresAt),
        nonce: BigInt(v.nonce),
      });
      expect(new TextEncoder().encode(text)).toEqual(new TextEncoder().encode(v.expected));
    });
  }

  it("refuses an unknown action", () => {
    const base = { controller: "0x0000000000000000000000000000000000000001", chainId: 9800, signer: "0x0000000000000000000000000000000000000003", requestId: 1n, to: "0x0000000000000000000000000000000000000002", amount: 1n, expiresAt: 5n, nonce: 1n } as const;
    expect(() => buildApprovalText({ ...base, action: 0 })).toThrow(/Unknown request action/);
    expect(() => buildApprovalText({ ...base, action: 4 })).toThrow(/Unknown request action/);
  });

  const fields = { controller: "0x0000000000000000000000000000000000000001", chainId: 9800, signer: "0x0000000000000000000000000000000000000003", requestId: 1n, action: 1, to: "0x0000000000000000000000000000000000000002", amount: 1n, expiresAt: 5n, nonce: 1n } as const;

  it("names the signer, the controller, the chain and the expiry", () => {
    const text = buildApprovalText(fields);
    expect(text).toBe("mintguard-v2|approve|9800|0x0000000000000000000000000000000000000001|0x0000000000000000000000000000000000000003|1|mint|0x0000000000000000000000000000000000000002|1|5|1");
    expect(buildApprovalText({ ...fields, signer: "0x0000000000000000000000000000000000000004" })).not.toBe(text);
    expect(buildApprovalText({ ...fields, expiresAt: 6n })).not.toBe(text);
    expect(buildApprovalText({ ...fields, chainId: 9801 })).not.toBe(text);
  });

  it("makes nonces that differ", () => {
    expect(newNonce()).not.toEqual(newNonce() + 1_000_000n);
    expect(newNonce()).toBeGreaterThan(0n);
  });
});

describe("buildApprovalText limits", () => {
  const base = { controller: "0x0000000000000000000000000000000000000001", chainId: 9800, signer: "0x0000000000000000000000000000000000000003", requestId: 1n, action: 1, to: "0x0000000000000000000000000000000000000002", amount: 1n, expiresAt: 5n, nonce: 1n } as const;

  it("refuses an address that is not 20 bytes of hex", () => {
    expect(() => buildApprovalText({ ...base, to: "0x1234" as `0x${string}` })).toThrow(/Not an address/);
    expect(() => buildApprovalText({ ...base, signer: "qor1abc" as `0x${string}` })).toThrow(/Not an address/);
  });

  it("refuses a number that is negative or not whole", () => {
    expect(() => buildApprovalText({ ...base, amount: -1n })).toThrow(/negative/);
    expect(() => buildApprovalText({ ...base, chainId: 9800.5 })).toThrow(/whole number/);
  });

  it("writes the largest number the contract can hold, in full", () => {
    const max = 2n ** 256n - 1n;
    expect(buildApprovalText({ ...base, amount: max })).toContain(`|${max.toString()}|`);
  });
});
