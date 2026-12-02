import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { artifacts, network } from "hardhat";
import { stringToHex, toHex, type Address } from "viem";

import { installDoubles, newTestKey, throwawayKeySeed } from "../helpers/pqcDoubles.js";

const CHAIN = "qorechain-diana";
const SIGNATURE_BYTES = 4627;

describe("PqcGate", async () => {
  const { viem, provider } = await network.create();
  await installDoubles(provider, artifacts);
  const [admin, signerWallet, other] = await viem.getWalletClients();
  const signer = signerWallet.account.address as Address;
  const key = await newTestKey(admin, signer);
  const harness = await viem.deployContract("PqcGateHarness");
  const text = "mintguard-v2|approve|9800|0x01|something";
  const check = (t: string, sig: `0x${string}`) => harness.read.checkApproval([signer, CHAIN, stringToHex(t), sig]);

  it("returns the hash of the key it checked", async () => {
    const { signatureHex } = await key.sign(CHAIN, text);
    assert.equal(await check(text, signatureHex), key.keyHash);
  });

  it("refuses a signature of the wrong length before calling any precompile", async () => {
    await viem.assertions.revertWithCustomErrorWithArgs(check(text, toHex(new Uint8Array(SIGNATURE_BYTES - 1))), harness, "WrongSignatureLength", [BigInt(SIGNATURE_BYTES - 1)]);
    await viem.assertions.revertWithCustomErrorWithArgs(check(text, toHex(new Uint8Array(SIGNATURE_BYTES + 1))), harness, "WrongSignatureLength", [BigInt(SIGNATURE_BYTES + 1)]);
  });

  it("refuses a text that starts with QoreChain's reserved prefix, and only that", async () => {
    const reserved = "qorechain-pqc-hybrid-v2|anything";
    const { signatureHex } = await key.sign(CHAIN, reserved);
    await viem.assertions.revertWithCustomError(check(reserved, signatureHex), harness, "ReservedText");
    const shortText = "qorechain"; // nine characters: shorter than the prefix
    const shortSig = await key.sign(CHAIN, shortText);
    assert.equal(await check(shortText, shortSig.signatureHex), key.keyHash);
    const nearMiss = "qorechain_pqc";
    assert.equal(await check(nearMiss, (await key.sign(CHAIN, nearMiss)).signatureHex), key.keyHash);
  });

  it("refuses a signature over another text, another chain, or from another key", async () => {
    const { signatureHex } = await key.sign(CHAIN, text);
    await viem.assertions.revertWithCustomError(check(`${text}!`, signatureHex), harness, "SignatureRejected");
    await viem.assertions.revertWithCustomError(harness.read.checkApproval([signer, "qorechain-vladi", stringToHex(text), signatureHex]), harness, "SignatureRejected");
    const forger = await newTestKey(admin, other.account.address);
    const forged = await forger.sign(CHAIN, text);
    await viem.assertions.revertWithCustomError(check(text, forged.signatureHex), harness, "SignatureRejected");
  });

  it("refuses a key that is missing, of another algorithm, or without proof of possession", async () => {
    const stranger = other.account.address as Address;
    const k = await newTestKey(admin, stranger);
    const sig = (await k.sign(CHAIN, text)).signatureHex;
    const run = () => harness.read.checkApproval([stranger, CHAIN, stringToHex(text), sig]);
    try {
      await k.setStatus({ registered: false });
      await viem.assertions.revertWithCustomError(run(), harness, "NoKeyRegistered");
      await k.setStatus({ registered: true, algorithmId: 2 });
      await viem.assertions.revertWithCustomErrorWithArgs(run(), harness, "WrongKeyAlgorithm", [2]);
      await k.setStatus({ algorithmId: 1, possessionProven: false });
      await viem.assertions.revertWithCustomError(run(), harness, "KeyPossessionUnproven");
      await k.setStatus({ possessionProven: true });
      assert.equal(await run(), k.keyHash);
    } finally {
      await k.setStatus({ registered: true, algorithmId: 1, possessionProven: true });
    }
  });

  it("follows a key rotation: the new key's hash comes back and the old key's signature is refused", async () => {
    const holderWallet = (await viem.getWalletClients())[3];
    const who = holderWallet.account.address as Address;
    const old = await newTestKey(admin, who);
    const oldSig = (await old.sign(CHAIN, text)).signatureHex;
    const fresh = await newTestKey(admin, who, throwawayKeySeed());
    const freshSig = (await fresh.sign(CHAIN, text)).signatureHex;
    assert.equal(await harness.read.checkApproval([who, CHAIN, stringToHex(text), freshSig]), fresh.keyHash);
    await viem.assertions.revertWithCustomError(harness.read.checkApproval([who, CHAIN, stringToHex(text), oldSig]), harness, "SignatureRejected");
  });
});

describe("ApprovalText", async () => {
  const { viem } = await network.create();
  const harness = await viem.deployContract("PqcGateHarness");

  it("writes numbers in decimal and addresses in lowercase hex", async () => {
    assert.equal(await harness.read.number([0n]), "0");
    assert.equal(await harness.read.number([2n ** 256n - 1n]), (2n ** 256n - 1n).toString());
    assert.equal(await harness.read.account(["0xFFfFfFffFFfffFFfFFfFFFFFffFFFffffFfFFFfF"]), "0xffffffffffffffffffffffffffffffffffffffff");
  });

  it("joins parts with a single pipe, and handles none, one and an empty part", async () => {
    assert.equal(await harness.read.join([[]]), "");
    assert.equal(await harness.read.join([["a"]]), "a");
    assert.equal(await harness.read.join([["a", "", "c"]]), "a||c");
  });
});
