/** Small wording helpers shared by the pages. */

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES: [bigint, string][] = [
  [10n ** 15n, "quadrillion"],
  [10n ** 12n, "trillion"],
  [10n ** 9n, "billion"],
  [10n ** 6n, "million"],
  [1000n, "thousand"],
];

function under1000(n: number): string {
  const parts: string[] = [];
  if (n >= 100) {
    parts.push(`${ONES[Math.floor(n / 100)]} hundred`);
    n %= 100;
  }
  if (n >= 20) parts.push(TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ""));
  else if (n > 0) parts.push(ONES[n]);
  return parts.join(" ");
}

/**
 * A whole number in English words, so a typed amount can be checked by reading it: `120000` → "one hundred
 * twenty thousand". Returns nothing past the quadrillions, where words stop helping.
 */
export function wholeNumberInWords(value: bigint): string | undefined {
  if (value < 0n || value >= 10n ** 18n) return undefined;
  if (value === 0n) return "zero";
  const parts: string[] = [];
  let rest = value;
  for (const [size, word] of SCALES) {
    if (rest >= size) {
      parts.push(`${under1000(Number(rest / size))} ${word}`);
      rest %= size;
    }
  }
  if (rest > 0n) parts.push(under1000(Number(rest)));
  return parts.join(" ");
}

/** `300` → "5 minutes", `86400` → "1 day", `90` → "90 seconds". */
export function durationWords(seconds: bigint): string {
  const s = Number(seconds);
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (s > 0 && s % 86_400 === 0) return unit(s / 86_400, "day");
  if (s > 0 && s % 3_600 === 0) return unit(s / 3_600, "hour");
  if (s > 0 && s % 60 === 0) return unit(s / 60, "minute");
  return unit(s, "second");
}

/** "Officer 2", "the operator", or the short address of an account that holds no role now. */
export function roleName(account: string, operator: string, officers: readonly string[], short: (a: string) => string): string {
  const a = account.toLowerCase();
  if (a === operator.toLowerCase()) return "the operator";
  const i = officers.findIndex((o) => o.toLowerCase() === a);
  return i >= 0 ? `Officer ${i + 1}` : short(account);
}

/** The contract's own reference rule, checked while typing: at most 64 bytes of printable ASCII (`MintGuard._requirePlain`). */
export function referenceProblem(ref: string, messages: { RefTooLong: string; RefNotPlain: string }): string | undefined {
  const bytes = new TextEncoder().encode(ref);
  if (bytes.some((b) => b < 0x20 || b > 0x7e)) return messages.RefNotPlain;
  if (bytes.length > 64) return messages.RefTooLong;
  return undefined;
}

/** `300` → "5-minute", for "a 5-minute wait". */
export const durationAdjective = (seconds: bigint): string => durationWords(seconds).replace(/s$/, "").replace(" ", "-");
