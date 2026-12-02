import { readyAtOf } from "../features/public/capStats.js";

/** What the approval track needs from a request: the fields `getRequest`, `validApprovers` and `expiresAt` give. */
export interface TrackInput {
  action: number;
  createdAt: bigint;
  executed: boolean;
  cancelled: boolean;
  expiresAt: bigint;
  approvers: readonly string[];
  stale: boolean;
}

export type Phase = "approvals" | "waiting" | "ready" | "ran" | "cancelled" | "expired" | "stale";

export interface TrackState {
  phase: Phase;
  /** Approvals that count (two are needed). */
  count: number;
  /** One per officer slot, in `officers()` order. */
  dots: { slot: number; address: string; approved: boolean }[];
  /** Unfreezes don't wait. */
  waits: boolean;
  readyAt: bigint;
  /** How much of the wait has passed, 0 to 1. */
  waited: number;
}

export const APPROVALS_NEEDED = 2;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Where a request stands. Progress moves only on chain state: approvals that count, the chain's wait, run or not. */
export function trackState(r: TrackInput, officers: readonly string[], delay: bigint, now: bigint): TrackState {
  const waits = r.action !== 2;
  const readyAt = readyAtOf(r.createdAt, delay, waits);
  const count = r.approvers.length;
  const dots = officers.map((address, i) => ({ slot: i + 1, address, approved: r.approvers.some((a) => same(a, address)) }));
  const span = readyAt - r.createdAt;
  const waited = !waits || span <= 0n ? 1 : now >= readyAt ? 1 : now <= r.createdAt ? 0 : Number(now - r.createdAt) / Number(span);
  let phase: Phase;
  if (r.executed) phase = "ran";
  else if (r.cancelled) phase = "cancelled";
  else if (r.stale) phase = "stale";
  else if (now >= r.expiresAt) phase = "expired";
  else if (count < APPROVALS_NEEDED) phase = "approvals";
  else if (now < readyAt) phase = "waiting";
  else phase = "ready";
  return { phase, count, dots, waits, readyAt, waited };
}
