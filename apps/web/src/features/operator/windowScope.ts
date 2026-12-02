import { nativeAddress } from "../../chain/address.js";

export interface ScopeVerdict {
  /** True only when the window lists MintGuard and nothing else. */
  ok: boolean;
  message: string;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Judges the contracts an EVM window admits against the one contract the operator's key should reach. */
export function judgeWindowTargets(targets: readonly string[], mintGuard: string): ScopeVerdict {
  if (targets.length === 0) {
    return { ok: false, message: "This window isn't limited to MintGuard: it admits any contract. Ask QoreX for a window that lists only MintGuard." };
  }
  const isMintGuard = (t: string) => same(t, mintGuard) || same(t, nativeAddress(mintGuard as `0x${string}`));
  const others = targets.filter((t) => !isMintGuard(t));
  if (others.length > 0) {
    return { ok: false, message: `This window also admits ${others.join(", ")}. The operator's window should list only MintGuard.` };
  }
  return { ok: true, message: "This window lists only MintGuard." };
}
