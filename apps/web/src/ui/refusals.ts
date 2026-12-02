import { QorexError } from "../chain/qorexErrors.js";
import { formatUnits } from "viem";

/** The refusals of the product flow, word for word; `{time}` and `{left}` are filled in. */
export const MESSAGES = {
  mintDirectly: "Minting needs two officer approvals and the waiting period.",
  alreadyApproved: "You've already approved this request.",
  tooEarly: "This request can run at {time} UTC.",
  overCap: "That's more than this period's cap. {left} tokens are left until {time} UTC.",
  forged: "This approval isn't from a registered officer's post-quantum key.",
} as const;

export const WRONG_NETWORK = "Switch your wallet to QoreChain testnet (chain 9800) first. MintGuard runs only there.";

/** The refusal to show when the wallet is not on `expected`, or nothing when it is. */
export const networkRefusal = (walletChainId: number | undefined, expected: number): string | undefined =>
  walletChainId === expected ? undefined : WRONG_NETWORK;

export const NOT_CHECKED = "Couldn't run this check. Try again in a moment.";

/** What the "mint without approvals" check may say: only the token's own refusal counts as an answer. */
export function directMintAnswer(error: unknown): string {
  return decodeRevert(error)?.name === "NotController" ? MESSAGES.mintDirectly : NOT_CHECKED;
}

export const EXPIRED = "This request expired on {date} at {time} UTC. Ask for it again.";

export const OTHER: Record<string, string> = {
  NotOperator: "Only the operator can do that.",
  NotOfficer: "Only an officer can do that.",
  NotOperatorOrOfficer: "Only the operator or an officer can ask to unfreeze an account.",
  NotEnoughApprovals: "This request needs two officer approvals before it can run.",
  AlreadyExecuted: "This request has already run.",
  NonceUsed: "That approval number was already used. Try approving again.",
  UnknownRequest: "There is no request with that number.",
  KeyNotProven: "That account has no registered, possession-proven ML-DSA-87 key, so it can't be an officer.",
  ZeroAddress: "Enter an address.",
  ZeroAmount: "Enter an amount above zero.",
  RefTooLong: "The reference can be at most 64 bytes.",
  BadSlot: "Choose the operator or officer 1, 2 or 3.",
  DuplicateRole: "That account already holds a role.",
  DuplicateKey: "That account's post-quantum key already belongs to another officer.",
  NotFrozen: "That account isn't frozen.",
  AlreadyCancelled: "This request was cancelled.",
  NotAllowedToCancel: "Only the operator or an officer can cancel a request, and a role change only by the officer who asked for it.",
  StaleFreeze: "That account was frozen again after this unfreeze was asked for. Ask to unfreeze it again.",
  RefNotPlain: "The reference can use only plain letters, digits, spaces and punctuation.",
  AccountFrozen: "That account is frozen: it can't send or receive tokens until two officers approve an unfreeze.",
  PrecompileUnavailable: "QoreChain's post-quantum check isn't active on this network, so nothing can be approved.",
  PrecompileFailed: "QoreChain's post-quantum check failed, so nothing can be approved.",
  InvalidConfig: "The period length and the cap must both be above zero.",
  StringsInsufficientHexLength: "The approval text couldn't be built.",
};

const FORGED = new Set(["SignatureRejected", "WrongSignatureLength", "UnpinnedKey", "NoKeyRegistered", "KeyPossessionUnproven", "WrongKeyAlgorithm", "ReservedText"]);

/** `16:40` in UTC for a unix time in seconds. */
export function formatUtcTime(unixSeconds: bigint): string {
  return new Date(Number(unixSeconds) * 1000).toISOString().slice(11, 16);
}

/** `7 Dec` in UTC for a unix time in seconds. */
export function formatUtcDate(unixSeconds: bigint): string {
  return new Date(Number(unixSeconds) * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** Token amount (18 decimals) with thousands separators: `250,000` or `0.5`. */
export function formatTokens(amount: bigint): string {
  const [whole, fraction = ""] = formatUnits(amount, 18).split(".");
  const grouped = BigInt(whole).toLocaleString("en-US");
  const trimmed = fraction.slice(0, 6).replace(/0+$/, "");
  return trimmed ? `${grouped}.${trimmed}` : grouped;
}

export interface Revert {
  name: string;
  args: readonly unknown[];
}

/** Finds a decoded custom error anywhere in a viem or wagmi error's cause chain. */
export function decodeRevert(error: unknown): Revert | undefined {
  for (let e: unknown = error, depth = 0; e && typeof e === "object" && depth < 10; depth++) {
    const data = (e as { data?: { errorName?: unknown; args?: unknown } }).data;
    if (data && typeof data.errorName === "string") {
      return { name: data.errorName, args: Array.isArray(data.args) ? data.args : [] };
    }
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}

function errorText(error: unknown): string {
  const parts: string[] = [];
  for (let e: unknown = error, depth = 0; e && typeof e === "object" && depth < 10; depth++) {
    const o = e as { details?: unknown; shortMessage?: unknown; message?: unknown; cause?: unknown };
    for (const v of [o.details, o.shortMessage, o.message]) if (typeof v === "string") parts.push(v);
    e = o.cause;
  }
  return parts.join(" ");
}

/** The plain-English message for a contract revert, a QoreX refusal or a window refusal. */
export function refusalMessage(error: unknown): string {
  const revert = decodeRevert(error);
  if (revert) {
    if (revert.name === "NotController") return MESSAGES.mintDirectly;
    if (revert.name === "AlreadyApproved") return MESSAGES.alreadyApproved;
    if (revert.name === "TooEarly") return MESSAGES.tooEarly.replace("{time}", formatUtcTime(revert.args[0] as bigint));
    if (revert.name === "OverPeriodCap") {
      return MESSAGES.overCap
        .replace("{left}", formatTokens(revert.args[0] as bigint))
        .replace("{time}", formatUtcTime(revert.args[1] as bigint));
    }
    if (FORGED.has(revert.name)) return MESSAGES.forged;
    if (revert.name === "Expired") {
      const at = revert.args[0] as bigint;
      return EXPIRED.replace("{date}", formatUtcDate(at)).replace("{time}", formatUtcTime(at));
    }
    if (OTHER[revert.name]) return OTHER[revert.name];
    return `The contract refused this (${revert.name}).`;
  }
  if (error instanceof QorexError) return error.message;
  const text = errorText(error);
  if (/user rejected|denied|declined|4001/i.test(text)) return "You declined the request in your wallet.";
  if (/does not list .* as an allowed recipient/i.test(text)) return "Your EVM window doesn't allow this contract. Open a window that lists it, then try again.";
  if (/authorisation window|evm window/i.test(text)) return "Your EVM window is missing or used up. Approve a new one in QoreX, then try again.";
  if (/insufficient funds/i.test(text)) return "This account doesn't have enough QOR for the fee.";
  return "Something went wrong. Please try again.";
}
