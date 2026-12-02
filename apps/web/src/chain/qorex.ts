import { toHex, type Hex } from "viem";

import { nativeAddress } from "./address.js";
import { QorexError, explainQorexError } from "./qorexErrors.js";

/** The most bytes QoreX signs in one text, and the prefix no signed text may begin with. */
export const MAX_TEXT_BYTES = 4096;
export const RESERVED_PREFIX = "qorechain-";
/** An ML-DSA-87 signature is always this long. */
export const SIGNATURE_BYTES = 4627;

/** The part of QoreX's native provider this app uses. */
export interface QorexProvider {
  capabilities?: readonly string[];
  signArbitrary?(chainId: string, signer: string, data: string): Promise<unknown>;
}

const providerOf = (scope: unknown): QorexProvider | undefined => (scope as { qorex?: { native?: QorexProvider } } | undefined)?.qorex?.native;

/**
 * Whether QoreX can sign a text here. If it lists its capabilities, `signArbitrary` must be among them; QoreX app
 * 1.2.0 lists none and is trusted when the method exists.
 */
export function qorexCanSignText(scope: unknown = globalThis): boolean {
  const native = providerOf(scope);
  if (!native) return false;
  return native.capabilities && native.capabilities.length > 0 ? native.capabilities.includes("signArbitrary") : typeof native.signArbitrary === "function";
}

/** Refuses a text QoreX would refuse: empty, longer than 4,096 bytes, or starting with QoreChain's reserved prefix. */
export function checkTextForSigning(text: string): void {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes === 0) throw new QorexError("There is nothing to sign.");
  if (bytes > MAX_TEXT_BYTES) throw new QorexError(`The text to sign is ${bytes} bytes; QoreX signs at most ${MAX_TEXT_BYTES}.`);
  if (text.startsWith(RESERVED_PREFIX)) throw new QorexError("The text to sign starts with a prefix QoreChain reserves, so nothing was signed.");
}

/** The ML-DSA-87 signature inside QoreX's answer (`pq.signature`, base64), checked for length. */
export function readPqSignature(answer: unknown): { pqSignatureHex: Hex } {
  const encoded = (answer as { pq?: { signature?: unknown } } | null | undefined)?.pq?.signature;
  if (typeof encoded !== "string" || encoded.trim() === "") throw new QorexError("QoreX did not return a post-quantum signature.");
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(encoded.trim()), (c) => c.charCodeAt(0));
  } catch (cause) {
    throw new QorexError("QoreX returned a post-quantum signature that could not be read.", { cause });
  }
  if (bytes.length !== SIGNATURE_BYTES) throw new QorexError(`QoreX returned a ${bytes.length}-byte post-quantum signature; ${SIGNATURE_BYTES} were expected.`);
  return { pqSignatureHex: toHex(bytes) };
}

/** Asks QoreX to sign `text` as `signer` on `chainId` (for example `qorechain-diana`) and returns the ML-DSA-87 part. */
export async function signApprovalText(args: { chainId: string; signer: string; text: string; scope?: unknown }): Promise<{ pqSignatureHex: Hex }> {
  checkTextForSigning(args.text);
  const native = providerOf(args.scope ?? globalThis);
  if (!native || typeof native.signArbitrary !== "function") throw new QorexError("QoreX isn't available in this browser.");
  let answer: unknown;
  try {
    answer = await native.signArbitrary(args.chainId, nativeAddress(args.signer), args.text);
  } catch (error) {
    throw explainQorexError(error);
  }
  return readPqSignature(answer);
}
