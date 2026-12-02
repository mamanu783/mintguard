import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";
import { getAddress, zeroAddress } from "viem";

describe("GuardedToken", async () => {
  const { viem } = await network.create();
  const [controller, operator, holder, other] = await viem.getWalletClients();

  async function deploy() {
    return viem.deployContract("GuardedToken", ["MintGuard Demo Dollar", "mgUSD"], { client: { wallet: controller } });
  }

  it("records its deployer as the only controller", async () => {
    const token = await deploy();
    assert.equal(await token.read.controller(), getAddress(controller.account.address));
    assert.equal(await token.read.decimals(), 18);
    assert.equal(await token.read.symbol(), "mgUSD");
  });

  it("lets only the controller mint", async () => {
    const token = await deploy();
    await viem.assertions.revertWithCustomError(token.write.mint([holder.account.address, 1n], { account: operator.account }), token, "NotController");
    await token.write.mint([holder.account.address, 5n]);
    assert.equal(await token.read.balanceOf([holder.account.address]), 5n);
  });

  it("lets only the controller freeze and unfreeze", async () => {
    const token = await deploy();
    await viem.assertions.revertWithCustomError(token.write.setFrozen([holder.account.address, true], { account: operator.account }), token, "NotController");
    await viem.assertions.emitWithArgs(token.write.setFrozen([holder.account.address, true]), token, "FreezeChanged", [
      getAddress(holder.account.address),
      true,
    ]);
    await viem.assertions.revertWithCustomError(token.write.setFrozen([holder.account.address, false], { account: holder.account }), token, "NotController");
  });

  it("blocks a frozen account from sending, receiving and being minted to", async () => {
    const token = await deploy();
    await token.write.mint([holder.account.address, 10n]);
    await token.write.mint([other.account.address, 10n]);
    await token.write.setFrozen([holder.account.address, true]);
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.transfer([other.account.address, 1n], { account: holder.account }),
      token,
      "AccountFrozen",
      [getAddress(holder.account.address)],
    );
    await viem.assertions.revertWithCustomError(token.write.transfer([holder.account.address, 1n], { account: other.account }), token, "AccountFrozen");
    await viem.assertions.revertWithCustomError(token.write.mint([holder.account.address, 1n]), token, "AccountFrozen");
    await token.write.setFrozen([holder.account.address, false]);
    await token.write.transfer([other.account.address, 1n], { account: holder.account });
    assert.equal(await token.read.balanceOf([other.account.address]), 11n);
  });
  it("stops a frozen account moving other people's tokens through an allowance", async () => {
    const token = await deploy();
    await token.write.mint([holder.account.address, 10n]);
    await token.write.approve([other.account.address, 10n], { account: holder.account });
    await token.write.setFrozen([other.account.address, true]);
    await viem.assertions.revertWithCustomErrorWithArgs(
      token.write.transferFrom([holder.account.address, operator.account.address, 1n], { account: other.account }),
      token,
      "AccountFrozen",
      [getAddress(other.account.address)],
    );
    await token.write.setFrozen([other.account.address, false]);
    await token.write.transferFrom([holder.account.address, operator.account.address, 1n], { account: other.account });
    assert.equal(await token.read.balanceOf([operator.account.address]), 1n);
  });

  it("refuses to freeze the zero address, which every mint comes from", async () => {
    const token = await deploy();
    await viem.assertions.revertWithCustomError(token.write.setFrozen([zeroAddress, true]), token, "ZeroAddress");
    await token.write.mint([holder.account.address, 5n]);
    assert.equal(await token.read.balanceOf([holder.account.address]), 5n);
  });
});
