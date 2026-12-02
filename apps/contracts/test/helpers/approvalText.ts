/**
 * Builds an approval text in TypeScript, the way the web app does, so contract tests can compare it with the
 * text MintGuard builds: parts joined by `|`, addresses in lowercase, numbers in decimal.
 */
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export function approvalTextOf(version: string, action: string, chainId: number | bigint, fields: ReadonlyArray<string | bigint>): string {
  const parts = [version, action, chainId.toString(10), ...fields.map((f) => (typeof f === "bigint" ? f.toString(10) : ADDRESS.test(f) ? f.toLowerCase() : f))];
  return parts.join("|");
}
