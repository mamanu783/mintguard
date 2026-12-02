/** Period and cap arithmetic, mirroring MintGuard: `period = timestamp / periodLength`. */

export interface CapConfig {
  periodLength: bigint;
  periodCap: bigint;
}

export const periodOf = (timestamp: bigint, periodLength: bigint): bigint => timestamp / periodLength;

export const periodStartOf = (timestamp: bigint, periodLength: bigint): bigint => periodOf(timestamp, periodLength) * periodLength;

/** When the period containing `timestamp` ends and the cap resets (unix seconds). */
export const periodEndOf = (timestamp: bigint, periodLength: bigint): bigint => periodStartOf(timestamp, periodLength) + periodLength;

export function capLeftOf(mintedThisPeriod: bigint, periodCap: bigint): bigint {
  return mintedThisPeriod >= periodCap ? 0n : periodCap - mintedThisPeriod;
}

/** Whether `amount` fits in the period cap after `mintedThisPeriod`. */
export const fitsCap = (amount: bigint, mintedThisPeriod: bigint, periodCap: bigint): boolean => mintedThisPeriod + amount <= periodCap;

/** When a request may run: mints and role changes wait `delay`; unfreezes do not wait. */
export function readyAtOf(createdAt: bigint, delay: bigint, waits: boolean): bigint {
  return waits ? createdAt + delay : createdAt;
}

/** Whether a request can still be approved or run: MintGuard refuses it once it ran or was cancelled, and from `expiresAt` on. */
export const isLive = (executed: boolean, cancelled: boolean, expiresAt: bigint, now: bigint): boolean => !executed && !cancelled && now < expiresAt;

export function secondsUntil(target: bigint, now: bigint): bigint {
  return target > now ? target - now : 0n;
}

/** `1h 02m 05s`, `4m 05s` or `9s`. */
export function formatCountdown(seconds: bigint): string {
  const s = Number(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  if (h > 0) return `${h}h ${pad(m)}m ${pad(sec)}s`;
  if (m > 0) return `${m}m ${pad(sec)}s`;
  return `${sec}s`;
}
