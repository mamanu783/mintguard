import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { artifacts, network } from "hardhat";
import { approvalTextOf } from "../helpers/approvalText.js";
import { installDoubles, newTestKey, throwawayKeySeed, type TestKey } from "../helpers/pqcDoubles.js";
import { getAddress, keccak256, toHex, type Address } from "viem";

const T = 10n ** 18n;
const DELAY = 300n;
const PERIOD = 86_400n;
const CAP = 1_000_000n * T;
const WORDS = ["", "mint", "unfreeze", "setrole"] as const;
const ACTIONS: Record<string, number> = { mint: 1, unfreeze: 2, setrole: 3 };

const vectors = JSON.parse(readFileSync(new URL("../vectors/approval-text.json", import.meta.url), "utf8")) as {
  appVersion: string;
  vectors: Array<Record<"name" | "chainId" | "controller" | "signer" | "requestId" | "action" | "to" | "amount" | "expiresAt" | "nonce" | "expected", string>>;
};

describe("MintGuard", async () => {
  const { viem, provider, networkHelpers } = await network.create();
  await installDoubles(provider, artifacts);
  const [admin, o1, o2, o3, operator, holder, outsider, candidate] = await viem.getWalletClients();
  const chainId = await (await viem.getPublicClient()).getChainId();
  const keys = new Map<Address, TestKey>();
  for (const w of [o1, o2, o3, operator, candidate]) {
    keys.set(w.account.address, await newTestKey(admin, w.account.address));
  }

  async function deploy() {
    const guard = await viem.deployContract("MintGuard", [
      [o1.account.address, o2.account.address, o3.account.address],
      operator.account.address,
      DELAY,
      PERIOD,
      CAP,
    ]);
    const token = await viem.getContractAt("GuardedToken", (await guard.read.token()) as Address);
    return { guard, token };
  }
  type Guard = Awaited<ReturnType<typeof deploy>>["guard"];

  async function getRequest(guard: Guard, id: bigint) {
    return (await guard.read.getRequest([id])) as { action: number; to: Address; amount: bigint; createdAt: bigint };
  }

  async function textFor(guard: Guard, id: bigint, signer: Address, nonce: bigint) {
    const r = await getRequest(guard, id);
    const expiresAt = (await guard.read.expiresAt([id])) as bigint;
    const text = approvalTextOf("mintguard-v2", "approve", chainId, [guard.address, signer, id, WORDS[r.action], r.to, r.amount, expiresAt, nonce]);
    assert.equal(await guard.read.approvalText([id, signer, nonce]), text);
    return text;
  }

  async function approveAs(guard: Guard, officer: typeof o1, id: bigint, nonce: bigint, signer = keys.get(officer.account.address)!) {
    const signed = await signer.sign("qorechain-diana", await textFor(guard, id, officer.account.address, nonce));
    return guard.write.approve([id, nonce, signed.signatureHex], { account: officer.account });
  }

  async function lastId(guard: Guard) {
    return (await guard.read.requestCount()) as bigint;
  }

  async function requestMint(guard: Guard, amount: bigint, to: Address = holder.account.address) {
    await guard.write.requestMint([to, amount, "reserve report #12"], { account: operator.account });
    return lastId(guard);
  }

  async function approvedMint(guard: Guard, amount: bigint, nonce: bigint) {
    const id = await requestMint(guard, amount);
    await approveAs(guard, o1, id, nonce);
    await approveAs(guard, o2, id, nonce);
    return id;
  }

  describe("approval text", () => {
    it("formats every shared vector byte for byte", async () => {
      const { guard } = await deploy();
      for (const v of vectors.vectors) {
        const text = await guard.read.formatApproval([
          {
            controller: v.controller as Address,
            chainId: BigInt(v.chainId),
            signer: v.signer as Address,
            id: BigInt(v.requestId),
            action: ACTIONS[v.action],
            to: v.to as Address,
            amount: BigInt(v.amount),
            expiresAt: BigInt(v.expiresAt),
            nonce: BigInt(v.nonce),
          },
        ]);
        assert.equal(text, v.expected, v.name);
      }
    });
  });

  describe("setup", () => {
    it("pins each officer's key hash and creates the token it controls", async () => {
      const { guard, token } = await deploy();
      const [list, hashes] = (await guard.read.officers()) as [Address[], string[]];
      assert.deepEqual(list, [o1, o2, o3].map((w) => getAddress(w.account.address)));
      assert.deepEqual(hashes, [o1, o2, o3].map((w) => keys.get(w.account.address)!.keyHash));
      assert.equal(await guard.read.operator(), getAddress(operator.account.address));
      assert.equal(await token.read.controller(), getAddress(guard.address));
    });

    it("refuses an officer whose key is not possession-proven", async () => {
      await keys.get(o3.account.address)!.setStatus({ possessionProven: false });
      try {
        await assert.rejects(deploy(), /KeyNotProven/);
      } finally {
        await keys.get(o3.account.address)!.setStatus({ possessionProven: true });
      }
    });

    it("refuses duplicate officers, a shared key and an empty cap", async () => {
      const args = (officers: Address[], cap = CAP) => [officers, operator.account.address, DELAY, PERIOD, cap];
      await assert.rejects(viem.deployContract("MintGuard", args([o1.account.address, o1.account.address, o3.account.address])), /DuplicateRole/);
      await assert.rejects(viem.deployContract("MintGuard", args([o1.account.address, operator.account.address, o3.account.address])), /DuplicateRole/);
      await assert.rejects(viem.deployContract("MintGuard", args([o1.account.address, o2.account.address, o3.account.address], 0n)), /InvalidConfig/);
      await keys.get(o3.account.address)!.setStatus({ pubkey: keys.get(o1.account.address)!.pubkeyHex });
      try {
        await assert.rejects(viem.deployContract("MintGuard", args([o1.account.address, o2.account.address, o3.account.address])), /DuplicateKey/);
      } finally {
        await keys.get(o3.account.address)!.setStatus({ pubkey: keys.get(o3.account.address)!.pubkeyHex });
      }
    });
  });

  describe("mint requests", () => {
    it("mints after two approvals and the wait", async () => {
      const { guard, token } = await deploy();
      const id = await approvedMint(guard, 10_000n * T, 1n);
      await networkHelpers.time.increase(DELAY);
      await viem.assertions.emitWithArgs(guard.write.execute([id], { account: outsider.account }), guard, "Executed", [id]);
      assert.equal(await token.read.balanceOf([holder.account.address]), 10_000n * T);
      assert.equal(await guard.read.capLeft(), CAP - 10_000n * T);
      await viem.assertions.revertWithCustomErrorWithArgs(guard.write.execute([id]), guard, "AlreadyExecuted", [id]);
    });

    it("refuses to execute with one approval or before the wait", async () => {
      const { guard } = await deploy();
      const id = await requestMint(guard, 5n * T);
      await approveAs(guard, o1, id, 1n);
      await viem.assertions.revertWithCustomErrorWithArgs(guard.write.execute([id]), guard, "NotEnoughApprovals", [id, 1n]);
      await approveAs(guard, o3, id, 1n);
      const readyAt = (await getRequest(guard, id)).createdAt + DELAY;
      await viem.assertions.revertWithCustomErrorWithArgs(guard.write.execute([id]), guard, "TooEarly", [readyAt]);
    });

    it("refuses requests from anyone but the operator, and bad inputs", async () => {
      const { guard } = await deploy();
      await viem.assertions.revertWithCustomError(guard.write.requestMint([holder.account.address, T, ""], { account: o1.account }), guard, "NotOperator");
      await viem.assertions.revertWithCustomError(guard.write.requestMint([holder.account.address, 0n, ""], { account: operator.account }), guard, "ZeroAmount");
      await viem.assertions.revertWithCustomError(guard.write.requestMint([holder.account.address, T, "x".repeat(65)], { account: operator.account }), guard, "RefTooLong");
      await viem.assertions.revertWithCustomError(guard.write.approve([99n, 1n, "0x"], { account: o1.account }), guard, "UnknownRequest");
    });
  });

  describe("forged approvals", () => {
    it("refuses a signature from a key that is not the officer's", async () => {
      const { guard } = await deploy();
      const id = await requestMint(guard, T);
      const attacker = await newTestKey(admin, outsider.account.address);
      await viem.assertions.revertWithCustomError(approveAs(guard, o1, id, 1n, attacker), guard, "SignatureRejected");
    });

    it("refuses a valid signature over another request", async () => {
      const { guard } = await deploy();
      const first = await requestMint(guard, T);
      const second = await requestMint(guard, 2n * T);
      const signed = await keys.get(o1.account.address)!.sign("qorechain-diana", await textFor(guard, second, o1.account.address, 1n));
      await viem.assertions.revertWithCustomError(guard.write.approve([first, 1n, signed.signatureHex], { account: o1.account }), guard, "SignatureRejected");
    });

    it("refuses one officer approving twice and a reused nonce", async () => {
      const { guard } = await deploy();
      const first = await requestMint(guard, T);
      const second = await requestMint(guard, T);
      await approveAs(guard, o1, first, 1n);
      await viem.assertions.revertWithCustomErrorWithArgs(approveAs(guard, o1, first, 2n), guard, "AlreadyApproved", [first]);
      await viem.assertions.revertWithCustomErrorWithArgs(approveAs(guard, o1, second, 1n), guard, "NonceUsed", [1n]);
      assert.equal(await guard.read.validApprovals([first]), 1n);
    });

    it("refuses approvals from accounts that are not officers", async () => {
      const { guard } = await deploy();
      const id = await requestMint(guard, T);
      await viem.assertions.revertWithCustomError(approveAs(guard, operator, id, 1n), guard, "NotOfficer");
    });

    it("refuses an officer's new key until it is pinned", async () => {
      const { guard } = await deploy();
      const id = await requestMint(guard, T);
      const officer = keys.get(o2.account.address)!;
      const rotated = await newTestKey(admin, o2.account.address, throwawayKeySeed());
      try {
        const signed = await rotated.sign("qorechain-diana", await textFor(guard, id, o2.account.address, 1n));
        await viem.assertions.revertWithCustomError(guard.write.approve([id, 1n, signed.signatureHex], { account: o2.account }), guard, "UnpinnedKey");
      } finally {
        await officer.setStatus({ pubkey: officer.pubkeyHex });
      }
    });
  });

  describe("expiry", () => {
    it("runs until the second before it expires", async () => {
      const { guard } = await deploy();
      const id = await approvedMint(guard, T, 1n);
      const expires = (await guard.read.expiresAt([id])) as bigint;
      assert.equal(expires, (await getRequest(guard, id)).createdAt + DELAY + 7n * 86_400n);
      await networkHelpers.time.setNextBlockTimestamp(expires - 1n);
      await guard.write.execute([id]);
    });

    it("refuses approvals and execution once a request has expired", async () => {
      const { guard } = await deploy();
      const id = await requestMint(guard, T);
      await approveAs(guard, o1, id, 1n);
      const expires = (await guard.read.expiresAt([id])) as bigint;
      await networkHelpers.time.increaseTo(expires);
      await viem.assertions.revertWithCustomErrorWithArgs(approveAs(guard, o2, id, 1n), guard, "Expired", [expires]);
      await viem.assertions.revertWithCustomErrorWithArgs(guard.write.execute([id]), guard, "Expired", [expires]);
    });

    it("gives unfreezes the same lifetime from the request, with no wait", async () => {
      const { guard } = await deploy();
      await guard.write.freeze([holder.account.address], { account: operator.account });
      await guard.write.requestUnfreeze([holder.account.address], { account: operator.account });
      const id = await lastId(guard);
      const createdAt = (await getRequest(guard, id)).createdAt;
      assert.equal(await guard.read.readyAt([id]), createdAt);
      assert.equal(await guard.read.expiresAt([id]), createdAt + 7n * 86_400n);
    });
  });

  describe("period cap", () => {
    it("refuses a request larger than the cap", async () => {
      const { guard } = await deploy();
      const end = await guard.read.periodEnd();
      await viem.assertions.revertWithCustomErrorWithArgs(
        guard.write.requestMint([holder.account.address, 300_000_000_000_000n * T, "typo"], { account: operator.account }),
        guard,
        "OverPeriodCap",
        [CAP, end],
      );
    });

    it("holds against valid approvals and allows exactly the cap", async () => {
      const { guard, token } = await deploy();
      const a = await approvedMint(guard, 700_000n * T, 1n);
      const b = await approvedMint(guard, 700_000n * T, 2n);
      const c = await approvedMint(guard, 300_000n * T, 3n);
      await networkHelpers.time.increase(DELAY);
      if (((await guard.read.periodEnd()) as bigint) - BigInt(await networkHelpers.time.latest()) < 10n) await networkHelpers.time.increase(20);
      await guard.write.execute([a]);
      await viem.assertions.revertWithCustomErrorWithArgs(guard.write.execute([b]), guard, "OverPeriodCap", [
        300_000n * T,
        await guard.read.periodEnd(),
      ]);
      await guard.write.execute([c]);
      assert.equal(await guard.read.capLeft(), 0n);
      assert.equal(await token.read.totalSupply(), CAP);
    });

    it("counts the last second in its period and resets at the boundary", async () => {
      const { guard } = await deploy();
      const start = (BigInt(await networkHelpers.time.latest()) / PERIOD + 1n) * PERIOD;
      await networkHelpers.time.increaseTo(start + 10n);
      const a = await approvedMint(guard, 700_000n * T, 1n);
      const b = await approvedMint(guard, 700_000n * T, 2n);
      const boundary = start + PERIOD;
      await networkHelpers.time.setNextBlockTimestamp(boundary - 1n);
      await guard.write.execute([a]);
      assert.equal(await guard.read.minted([start / PERIOD]), 700_000n * T);
      await networkHelpers.time.setNextBlockTimestamp(boundary);
      await guard.write.execute([b]);
      assert.equal(await guard.read.minted([boundary / PERIOD]), 700_000n * T);
      assert.equal(await guard.read.periodEnd(), boundary + PERIOD);
    });
  });

  describe("freeze and unfreeze", () => {
    it("freezes at once and unfreezes only with two approvals, without the wait", async () => {
      const { guard, token } = await deploy();
      const id = await approvedMint(guard, 100n * T, 1n);
      await networkHelpers.time.increase(DELAY);
      await guard.write.execute([id]);
      await viem.assertions.emitWithArgs(guard.write.freeze([holder.account.address], { account: operator.account }), guard, "Frozen", [
        getAddress(holder.account.address),
      ]);
      await viem.assertions.revertWithCustomError(token.write.transfer([outsider.account.address, T], { account: holder.account }), token, "AccountFrozen");
      await guard.write.requestUnfreeze([holder.account.address], { account: operator.account });
      const unfreeze = await lastId(guard);
      await approveAs(guard, o2, unfreeze, 7n);
      await viem.assertions.revertWithCustomErrorWithArgs(guard.write.execute([unfreeze]), guard, "NotEnoughApprovals", [unfreeze, 1n]);
      await approveAs(guard, o3, unfreeze, 7n);
      await guard.write.execute([unfreeze]);
      assert.equal(await token.read.frozen([holder.account.address]), false);
      await token.write.transfer([outsider.account.address, T], { account: holder.account });
    });

    it("lets only the operator freeze and only the operator or an officer ask to unfreeze", async () => {
      const { guard } = await deploy();
      await viem.assertions.revertWithCustomError(guard.write.freeze([holder.account.address], { account: o1.account }), guard, "NotOperator");
      await viem.assertions.revertWithCustomErrorWithArgs(guard.write.requestUnfreeze([holder.account.address], { account: o1.account }), guard, "NotFrozen", [
        getAddress(holder.account.address),
      ]);
      await guard.write.freeze([holder.account.address], { account: operator.account });
      await viem.assertions.revertWithCustomError(guard.write.requestUnfreeze([holder.account.address], { account: outsider.account }), guard, "NotOperatorOrOfficer");
      await guard.write.requestUnfreeze([holder.account.address], { account: o1.account });
    });
  });

  describe("role changes", () => {
    async function replaceOfficer3(guard: Guard) {
      await guard.write.requestRoleChange([3, candidate.account.address], { account: o1.account });
      const id = await lastId(guard);
      await approveAs(guard, o1, id, 100n);
      await approveAs(guard, o2, id, 100n);
      return id;
    }

    it("replaces an officer after two approvals and the wait, pinning the new key", async () => {
      const { guard } = await deploy();
      const pending = await approvedMint(guard, T, 1n);
      await approveAs(guard, o3, pending, 1n);
      const id = await replaceOfficer3(guard);
      await viem.assertions.revertWithCustomError(guard.write.execute([id]), guard, "TooEarly");
      await networkHelpers.time.increase(DELAY);
      await viem.assertions.emitWithArgs(guard.write.execute([id]), guard, "RoleChanged", [3, getAddress(candidate.account.address)]);
      const [list, hashes] = (await guard.read.officers()) as [Address[], string[]];
      assert.equal(list[2], getAddress(candidate.account.address));
      assert.equal(hashes[2], keys.get(candidate.account.address)!.keyHash);
      assert.equal(await guard.read.validApprovals([pending]), 2n);
      const next = await requestMint(guard, T);
      await viem.assertions.revertWithCustomError(approveAs(guard, o3, next, 9n), guard, "NotOfficer");
      await approveAs(guard, candidate, next, 9n);
    });

    it("stops counting a removed officer's earlier approvals", async () => {
      const { guard } = await deploy();
      const pending = await requestMint(guard, T);
      await approveAs(guard, o1, pending, 1n);
      await approveAs(guard, o3, pending, 1n);
      const id = await replaceOfficer3(guard);
      await networkHelpers.time.increase(DELAY);
      await guard.write.execute([id]);
      await viem.assertions.revertWithCustomErrorWithArgs(guard.write.execute([pending]), guard, "NotEnoughApprovals", [pending, 1n]);
    });

    it("requires the new officer's key to be possession-proven, at request and at execution", async () => {
      const { guard } = await deploy();
      const newcomer = keys.get(candidate.account.address)!;
      await newcomer.setStatus({ possessionProven: false });
      try {
        await viem.assertions.revertWithCustomError(guard.write.requestRoleChange([3, candidate.account.address], { account: o1.account }), guard, "KeyNotProven");
        await newcomer.setStatus({ possessionProven: true });
        const id = await replaceOfficer3(guard);
        await newcomer.setStatus({ registered: false });
        await networkHelpers.time.increase(DELAY);
        await viem.assertions.revertWithCustomError(guard.write.execute([id]), guard, "KeyNotProven");
      } finally {
        await newcomer.setStatus({ registered: true, possessionProven: true });
      }
    });

    it("lets only officers ask, and refuses a role an account already holds", async () => {
      const { guard } = await deploy();
      await viem.assertions.revertWithCustomError(guard.write.requestRoleChange([3, candidate.account.address], { account: operator.account }), guard, "NotOfficer");
      await viem.assertions.revertWithCustomError(guard.write.requestRoleChange([3, o1.account.address], { account: o1.account }), guard, "DuplicateRole");
      await viem.assertions.revertWithCustomError(guard.write.requestRoleChange([4, candidate.account.address], { account: o1.account }), guard, "BadSlot");
    });

    it("replaces the operator through slot 0", async () => {
      const { guard } = await deploy();
      await guard.write.requestRoleChange([0, outsider.account.address], { account: o2.account });
      const id = await lastId(guard);
      await approveAs(guard, o2, id, 5n);
      await approveAs(guard, o3, id, 5n);
      await networkHelpers.time.increase(DELAY);
      await guard.write.execute([id]);
      assert.equal(await guard.read.operator(), getAddress(outsider.account.address));
      await viem.assertions.revertWithCustomError(guard.write.freeze([holder.account.address], { account: operator.account }), guard, "NotOperator");
    });
  });

  it("pins keccak256 of the registered public key", () => {
    const officer = keys.get(o1.account.address)!;
    assert.equal(officer.keyHash, keccak256(toHex(officer.keyPair.publicKey)));
  });
});
