import { MESSAGES, NOT_CHECKED, decodeRevert, directMintAnswer, refusalMessage } from "../../ui/refusals.js";

/** The three "Try to break it" checks: read-only simulations against the live contracts. Nothing is signed or sent. */
export type CheckId = "direct" | "huge" | "forged";

/** "Ask for 300 trillion": 300,000,000,000,000 mgUSD in the token's smallest unit. */
export const HUGE_AMOUNT = 300_000_000_000_000n * 10n ** 18n;

/** An ML-DSA-87 signature is 4,627 bytes (`PqcGate.SIGNATURE_BYTES`), so random bytes of that length reach the precompile. */
export const FORGED_SIGNATURE_BYTES = 4627;

/** Every error the contract gives for a signature that isn't a registered officer's (the same set `refusalMessage` calls forged). */
const FORGED_ERRORS = new Set(["SignatureRejected", "WrongSignatureLength", "UnpinnedKey", "NoKeyRegistered", "KeyPossessionUnproven", "WrongKeyAlgorithm", "ReservedText"]);

export interface CheckAnswer {
  refused: boolean;
  message: string;
  /** The contract's own error name, shown in small type as proof. */
  errorName?: string;
}

/**
 * What a check may say. Only the exact error each attack should meet counts as a refusal; a network failure or any
 * other error says the check couldn't run, so it is never shown as a security success.
 */
export function judgeCheck(id: CheckId, error: unknown): CheckAnswer {
  const revert = decodeRevert(error);
  if (id === "direct") {
    const message = directMintAnswer(error);
    return message === MESSAGES.mintDirectly ? { refused: true, message, errorName: revert?.name } : { refused: false, message: NOT_CHECKED };
  }
  if (id === "huge") return revert?.name === "OverPeriodCap" ? { refused: true, message: refusalMessage(error), errorName: revert.name } : { refused: false, message: NOT_CHECKED };
  return revert && FORGED_ERRORS.has(revert.name) ? { refused: true, message: MESSAGES.forged, errorName: revert.name } : { refused: false, message: NOT_CHECKED };
}

/** What a check says if the contract accepted the call, which should never happen. */
export const ACCEPTED = "The contract accepted this. This should never happen: please report it.";

/** The `left` argument of an `OverPeriodCap` refusal, to draw on the cap bar. */
export const overCapLeft = (error: unknown): bigint | undefined => {
  const revert = decodeRevert(error);
  return revert?.name === "OverPeriodCap" ? (revert.args[0] as bigint) : undefined;
};

interface ForgeCandidate {
  id: bigint;
  executed: boolean;
  cancelled: boolean;
  expiresAt: bigint;
  approvers: readonly string[];
}

/**
 * A request and an officer the forged-approval check can use: the newest request the contract would still let an
 * officer approve (not run, not cancelled, not expired) and an officer whose approval doesn't count on it yet.
 */
export function pickForgeTarget(requests: readonly ForgeCandidate[], officers: readonly string[], chainNow: bigint): { id: bigint; officer: string } | undefined {
  for (const r of [...requests].sort((a, b) => (a.id < b.id ? 1 : -1))) {
    if (r.executed || r.cancelled || chainNow >= r.expiresAt) continue;
    const officer = officers.find((o) => !r.approvers.some((a) => a.toLowerCase() === o.toLowerCase()));
    if (officer) return { id: r.id, officer };
  }
  return undefined;
}
