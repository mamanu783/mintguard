import type { Address } from "viem";

import { checkTextForSigning } from "../../chain/qorex.js";

/** Request actions as MintGuard numbers them, and the lowercase word each shows in the signed text. */
export const ACTION_WORDS = ["", "mint", "unfreeze", "setrole"] as const;
export type ActionWord = (typeof ACTION_WORDS)[1 | 2 | 3];

export interface ApprovalFields {
  controller: Address;
  chainId: number | bigint;
  signer: Address;
  requestId: bigint;
  action: number;
  to: Address;
  amount: bigint;
  expiresAt: bigint;
  nonce: bigint;
}

/**
 * `mintguard-v2|approve|<chainId>|<controller>|<signer>|<requestId>|<action>|<to>|<amount>|<expiresAt>|<nonce>`,
 * as MintGuard builds it. For an unfreeze `<amount>` is the number of the freeze it answers; for a role
 * change it is the slot.
 */
export function buildApprovalText(f: ApprovalFields): string {
  const word = ACTION_WORDS[f.action];
  if (!word) throw new Error(`Unknown request action ${f.action}`);
  const text = [
    "mintguard-v2",
    "approve",
    decimal(f.chainId),
    lowerAddress(f.controller),
    lowerAddress(f.signer),
    decimal(f.requestId),
    word,
    lowerAddress(f.to),
    decimal(f.amount),
    decimal(f.expiresAt),
    decimal(f.nonce),
  ].join("|");
  checkTextForSigning(text);
  return text;
}

/** A non-negative whole number in base 10; anything else would make a text the contract never builds. */
function decimal(value: number | bigint): string {
  if (typeof value === "number" && !Number.isSafeInteger(value)) throw new Error("An approval number must be a whole number.");
  const n = BigInt(value);
  if (n < 0n) throw new Error("An approval number can't be negative.");
  return n.toString(10);
}

/** `0x` and 40 lowercase hex digits, the way MintGuard writes an address in the text. */
function lowerAddress(value: string): string {
  if (!/^0x[0-9a-fA-F]{40}$/.test(value)) throw new Error(`Not an address: ${value}`);
  return value.toLowerCase();
}

/** A fresh approval nonce: milliseconds since 1970 plus a random suffix, unique per officer in practice. */
export function newNonce(): bigint {
  return BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000));
}
