import { describe, expect, it } from "vitest";

import { nativeAddress } from "../src/chain/address.js";
import { MAX_TEXT_BYTES, SIGNATURE_BYTES, checkTextForSigning, qorexCanSignText, readPqSignature, signApprovalText } from "../src/chain/qorex.js";
import { QorexError, explainQorexError } from "../src/chain/qorexErrors.js";

const b64 = (bytes: number) => btoa(String.fromCharCode(...new Uint8Array(bytes).fill(7)));
const provider = (over: object) => ({ qorex: { native: over } });

describe("qorexCanSignText", () => {
  it("is false without QoreX, and true when signArbitrary is listed or, with no list, present", () => {
    expect(qorexCanSignText({})).toBe(false);
    expect(qorexCanSignText(provider({ capabilities: ["signArbitrary"], signArbitrary: async () => ({}) }))).toBe(true);
    expect(qorexCanSignText(provider({ signArbitrary: async () => ({}) }))).toBe(true);
    expect(qorexCanSignText(provider({}))).toBe(false);
  });

  it("trusts a capability list over the presence of the method", () => {
    expect(qorexCanSignText(provider({ capabilities: ["signAndBroadcast"], signArbitrary: async () => ({}) }))).toBe(false);
  });
});

describe("checkTextForSigning", () => {
  it("accepts 1 to 4,096 bytes and counts bytes, not characters", () => {
    expect(() => checkTextForSigning("a")).not.toThrow();
    expect(() => checkTextForSigning("a".repeat(MAX_TEXT_BYTES))).not.toThrow();
    expect(() => checkTextForSigning("a".repeat(MAX_TEXT_BYTES + 1))).toThrow(/at most 4096/);
    expect(() => checkTextForSigning("é".repeat(MAX_TEXT_BYTES / 2 + 1))).toThrow(/at most 4096/);
    expect(() => checkTextForSigning("")).toThrow(/nothing to sign/);
  });

  it("refuses QoreChain's reserved prefix", () => {
    expect(() => checkTextForSigning("qorechain-msg-v1|x")).toThrow(/reserves/);
    expect(() => checkTextForSigning("mintguard-v2|qorechain-")).not.toThrow();
  });
});

describe("readPqSignature", () => {
  it("returns the 4,627-byte signature as hex", () => {
    const { pqSignatureHex } = readPqSignature({ pq: { signature: b64(SIGNATURE_BYTES) } });
    expect(pqSignatureHex).toHaveLength(2 + 2 * SIGNATURE_BYTES);
  });

  it("refuses an answer with no signature, an empty one, bad base64 or the wrong length", () => {
    expect(() => readPqSignature(undefined)).toThrow(QorexError);
    expect(() => readPqSignature({})).toThrow(/did not return/);
    expect(() => readPqSignature({ pq: { signature: " " } })).toThrow(/did not return/);
    expect(() => readPqSignature({ pq: { signature: "***" } })).toThrow(/could not be read/);
    expect(() => readPqSignature({ pq: { signature: b64(SIGNATURE_BYTES - 1) } })).toThrow(/4626-byte/);
  });
});

describe("signApprovalText", () => {
  const signer = "0xD602EF117Fd468831ae1E7030825A36D9695D3fC";

  it("asks QoreX with the qor1 form of the signer and returns the signature", async () => {
    const seen: unknown[] = [];
    const scope = provider({ signArbitrary: async (...a: unknown[]) => (seen.push(a), { pq: { signature: b64(SIGNATURE_BYTES) } }) });
    const signed = await signApprovalText({ chainId: "qorechain-diana", signer, text: "hello", scope });
    expect(seen).toEqual([["qorechain-diana", "qor16cpw7ytl635gxxhpuupssfdrdktft5lue8al5r", "hello"]]);
    expect(signed.pqSignatureHex).toMatch(/^0x[0-9a-f]+$/);
  });

  it("does not call QoreX for a text it would refuse, and says so when QoreX is missing", async () => {
    let called = false;
    const scope = provider({ signArbitrary: async () => ((called = true), {}) });
    await expect(signApprovalText({ chainId: "c", signer, text: "qorechain-x", scope })).rejects.toThrow(/reserves/);
    expect(called).toBe(false);
    await expect(signApprovalText({ chainId: "c", signer, text: "x", scope: {} })).rejects.toThrow(/isn't available/);
  });

  it("explains a declined signature in plain English", async () => {
    const scope = provider({ signArbitrary: async () => { throw Object.assign(new Error("denied"), { code: 4001 }); } });
    await expect(signApprovalText({ chainId: "c", signer, text: "x", scope })).rejects.toThrow("You declined the signature in QoreX.");
  });
});

describe("explainQorexError", () => {
  it("maps QoreX's codes and reasons", () => {
    expect(explainQorexError(Object.assign(new Error("x"), { code: 4001 })).message).toMatch(/declined/);
    expect(explainQorexError(Object.assign(new Error("x"), { reason: "pqc-key-missing" })).message).toMatch(/register your post-quantum key/);
    expect(explainQorexError(new Error("this is a coin 118 key")).message).toMatch(/MetaMask \(coin 60\)/);
    expect(explainQorexError(Object.assign(new Error("Switch the network"), { code: 4100 })).message).toMatch(/Switch to the required network/);
    expect(explainQorexError(Object.assign(new Error("locked"), { code: 4100 })).message).toMatch(/Unlock QoreX/);
    expect(explainQorexError(Object.assign(new Error("x"), { code: 4200 })).message).toMatch(/does not support/);
    expect(explainQorexError(Object.assign(new Error("x"), { code: 4902 })).message).toMatch(/does not sign for this network/);
    expect(explainQorexError("odd").message).toBe("odd");
    expect(explainQorexError(undefined).message).toMatch(/Try again/);
  });

  it("reads the code from the cause and keeps an existing QorexError as it is", () => {
    expect(explainQorexError({ message: "wrapped", cause: { code: 4001 } }).message).toMatch(/declined/);
    const own = new QorexError("kept");
    expect(explainQorexError(own)).toBe(own);
  });
});

describe("nativeAddress", () => {
  it("writes the same 20 bytes in QoreChain's qor1 form", () => {
    expect(nativeAddress("0xD602EF117Fd468831ae1E7030825A36D9695D3fC")).toBe("qor16cpw7ytl635gxxhpuupssfdrdktft5lue8al5r");
    expect(nativeAddress("0x0b4f52feAA07Da0f056464F4F4fC62b22ED3E188")).toBe("qor1pd849l42qldq7ptyvn60flrzkghd8cvgr7qwxk");
  });
});
