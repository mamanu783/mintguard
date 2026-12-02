import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { artifacts, network } from "hardhat";
import { getAddress } from "viem";

import { KEY_STATUS_ADDRESS, VERIFY_ADDRESS, breakDouble, installDoubles, newTestKey } from "./helpers/pqcDoubles.js";

describe("fail closed when a PQC precompile is inactive or broken", async () => {
  const { viem, provider } = await network.create();
  const [admin, o1, o2, o3, operator, holder] = await viem.getWalletClients();
  const officers = [o1, o2, o3].map((w) => w.account.address) as [`0x${string}`, `0x${string}`, `0x${string}`];
  const args = [officers, operator.account.address, 300n, 86_400n, 10n ** 24n];
  const clearCode = (address: string) => provider.request({ method: "hardhat_setCode", params: [address, "0x"] });

  it("refuses to deploy while pqcKeyStatus is inactive", async () => {
    await assert.rejects(viem.deployContract("MintGuard", args), /PrecompileUnavailable/);
  });

  async function installAndDeploy() {
    await installDoubles(provider, artifacts);
    const signer = await newTestKey(admin, o1.account.address);
    for (const w of [o2, o3]) await newTestKey(admin, w.account.address);
    const guard = await viem.deployContract("MintGuard", args);
    await guard.write.requestMint([holder.account.address, 1n, "r"], { account: operator.account });
    const text = (await guard.read.approvalText([1n, o1.account.address, 1n])) as string;
    const signed = await signer.sign("qorechain-diana", text);
    return { guard, signature: signed.signatureHex };
  }

  it("refuses every approval while pqcVerify is inactive", async () => {
    const { guard, signature } = await installAndDeploy();
    await clearCode(VERIFY_ADDRESS);
    await viem.assertions.revertWithCustomErrorWithArgs(guard.write.approve([1n, 1n, signature], { account: o1.account }), guard, "PrecompileUnavailable", [
      getAddress(VERIFY_ADDRESS),
    ]);
  });

  it("refuses every approval and role change while pqcKeyStatus is inactive", async () => {
    const { guard, signature } = await installAndDeploy();
    await clearCode(KEY_STATUS_ADDRESS);
    await viem.assertions.revertWithCustomErrorWithArgs(guard.write.approve([1n, 1n, signature], { account: o1.account }), guard, "PrecompileUnavailable", [
      getAddress(KEY_STATUS_ADDRESS),
    ]);
    await viem.assertions.revertWithCustomError(guard.write.requestRoleChange([3, holder.account.address], { account: o1.account }), guard, "PrecompileUnavailable");
  });

  it("refuses every approval while pqcVerify reverts", async () => {
    const { guard, signature } = await installAndDeploy();
    await breakDouble(admin, "verify", true);
    await viem.assertions.revertWithCustomErrorWithArgs(guard.write.approve([1n, 1n, signature], { account: o1.account }), guard, "PrecompileFailed", [
      getAddress(VERIFY_ADDRESS),
    ]);
  });

  it("refuses every approval and role change while pqcKeyStatus reverts", async () => {
    const { guard, signature } = await installAndDeploy();
    await breakDouble(admin, "keyStatus", true);
    await viem.assertions.revertWithCustomErrorWithArgs(guard.write.approve([1n, 1n, signature], { account: o1.account }), guard, "PrecompileFailed", [
      getAddress(KEY_STATUS_ADDRESS),
    ]);
    await viem.assertions.revertWithCustomError(guard.write.requestRoleChange([3, holder.account.address], { account: o1.account }), guard, "PrecompileFailed");
  });
});
