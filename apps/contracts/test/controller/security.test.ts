import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { artifacts, network } from "hardhat";
import { approvalTextOf } from "../helpers/approvalText.js";
import { installDoubles, newTestKey, throwawayKeySeed, type TestKey } from "../helpers/pqcDoubles.js";
import { getAddress, zeroAddress, type Address } from "viem";

const T = 10n ** 18n;
const DELAY = 300n;
const PERIOD = 86_400n;
const CAP = 1_000_000n * T;
const LIFETIME = 7n * 86_400n;
const WORDS = ["", "mint", "unfreeze", "setrole"] as const;

describe("MintGuard security", async () => {
  const { viem, provider, networkHelpers } = await network.create();
  await installDoubles(provider, artifacts);
  const [admin, o1, o2, o3, operator, holder, outsider, candidate] = await viem.getWalletClients();
  const chainId = await (await viem.getPublicClient()).getChainId();
  const keys = new Map<Address, TestKey>();
  for (const w of [o1, o2, o3, operator, candidate]) {
    keys.set(w.account.address, await newTestKey(admin, w.account.address));
  }
  type Wallet = typeof o1;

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

  async function approveAs(guard: Guard, officer: Wallet, id: bigint, nonce: bigint, signer = keys.get(officer.account.address)!) {
    const signed = await signer.sign("qorechain-diana", await textFor(guard, id, officer.account.address, nonce));
    return guard.write.approve([id, nonce, signed.signatureHex], { account: officer.account });
  }

  const lastId = async (guard: Guard) => (await guard.read.requestCount()) as bigint;

  async function requestMint(guard: Guard, amount: bigint, to: Address = holder.account.address) {
    await guard.write.requestMint([to, amount, "reserve report #12"], { account: operator.account });
    return lastId(guard);
  }

  let nonceCounter = 1000n;
  const freshNonce = () => ++nonceCounter;

  /** A mint request approved by the first two officers. */
  async function approvedMint(guard: Guard, amount: bigint) {
    const id = await requestMint(guard, amount);
    const nonce = freshNonce();
    await approveAs(guard, o1, id, nonce);
    await approveAs(guard, o2, id, nonce);
    return id;
  }

  /** Moves the chain to ten seconds into a fresh period, so a test's mints all land in one period. */
  async function startOfPeriod() {
    const start = (BigInt(await networkHelpers.time.latest()) / PERIOD + 1n) * PERIOD;
    await networkHelpers.time.increaseTo(start + 10n);
    return start;
  }

  /** Puts `account` in `slot` through a role change approved by two other officers and run after the wait. */
  async function changeRole(guard: Guard, slot: number, account: Address, requester: Wallet, approvers: [Wallet, Wallet]) {
    await guard.write.requestRoleChange([slot, account], { account: requester.account });
    const id = await lastId(guard);
    const nonce = freshNonce();
    for (const w of approvers) await approveAs(guard, w, id, nonce);
    await networkHelpers.time.increase(DELAY);
    await guard.write.execute([id]);
    return id;
  }

  describe("the cap holds even against valid approvals", () => {
    it("lets several approved mints pass only up to the cap, then only after the period resets", async () => {
      const { guard, token } = await deploy();
      const start = await startOfPeriod();
      const ids = [];
      for (let i = 0; i < 4; i++) ids.push(await approvedMint(guard, 300_000n * T));
      const last = await approvedMint(guard, 100_000n * T);
      const extra = await approvedMint(guard, 1n);
      await networkHelpers.time.increase(DELAY);
      for (const id of ids.slice(0, 3)) await guard.write.execute([id]);
      await viem.assertions.revertWithCustomErrorWithArgs(guard.write.execute([ids[3]]), guard, "OverPeriodCap", [100_000n * T, start + PERIOD]);
      await guard.write.execute([last]);
      assert.equal(await guard.read.capLeft(), 0n);
      await viem.assertions.revertWithCustomError(guard.write.execute([extra]), guard, "OverPeriodCap");
      assert.equal(await token.read.totalSupply(), CAP);
      await networkHelpers.time.increaseTo(start + PERIOD + 5n);
      await guard.write.execute([ids[3]]);
      await guard.write.execute([extra]);
      assert.equal(await token.read.totalSupply(), CAP + 300_000n * T + 1n);
      assert.equal(await guard.read.minted([start / PERIOD]), CAP);
    });

    it("counts a mint in the period it runs in, not the one it was asked for in", async () => {
      const { guard } = await deploy();
      const start = await startOfPeriod();
      const a = await approvedMint(guard, CAP);
      const b = await approvedMint(guard, CAP);
      await networkHelpers.time.increase(DELAY);
      await guard.write.execute([a]);
      await viem.assertions.revertWithCustomError(guard.write.execute([b]), guard, "OverPeriodCap");
      await networkHelpers.time.setNextBlockTimestamp(start + PERIOD);
      await guard.write.execute([b]);
      assert.equal(await guard.read.minted([start / PERIOD + 1n]), CAP);
    });

    it("keeps the cap across a role change: a new officer's approval does not reopen it", async () => {
      const { guard } = await deploy();
      await startOfPeriod();
      const spent = await approvedMint(guard, CAP);
      await networkHelpers.time.increase(DELAY);
      await guard.write.execute([spent]);
      await changeRole(guard, 3, candidate.account.address, o1, [o1, o2]);
      const again = await requestMint(guard, T);
      const nonce = freshNonce();
      await approveAs(guard, o1, again, nonce);
      await approveAs(guard, candidate, again, nonce);
      await networkHelpers.time.increase(DELAY);
      await viem.assertions.revertWithCustomErrorWithArgs(guard.write.execute([again]), guard, "OverPeriodCap", [0n, await guard.read.periodEnd()]);
    });

    it("keeps the cap when an officer's key is re-registered and pinned again", async () => {
      const { guard } = await deploy();
      await startOfPeriod();
      const spent = await approvedMint(guard, CAP);
      await networkHelpers.time.increase(DELAY);
      await guard.write.execute([spent]);
      const officer = keys.get(o1.account.address)!;
      const rotated = await newTestKey(admin, o1.account.address, throwawayKeySeed());
      try {
        await changeRole(guard, 1, o1.account.address, o2, [o2, o3]);
        const again = await requestMint(guard, T);
        const nonce = freshNonce();
        await approveAs(guard, o1, again, nonce, rotated);
        await approveAs(guard, o2, again, nonce);
        await networkHelpers.time.increase(DELAY);
        await viem.assertions.revertWithCustomError(guard.write.execute([again]), guard, "OverPeriodCap");
      } finally {
        await officer.setStatus({ pubkey: officer.pubkeyHex });
      }
    });

    it("lets nothing but execute mint: no other function reaches the token, and none changes the cap", async () => {
      const { guard, token } = await deploy();
      const art = await artifacts.readArtifact("MintGuard");
      const writers = art.abi
        .filter((x) => x.type === "function" && x.stateMutability !== "view" && x.stateMutability !== "pure")
        .map((x) => (x as { name: string }).name)
        .sort();
      assert.deepEqual(writers, ["approve", "cancel", "execute", "freeze", "requestMint", "requestRoleChange", "requestUnfreeze"]);
      for (const w of [operator, o1, o2, o3, outsider]) {
        await viem.assertions.revertWithCustomError(token.write.mint([w.account.address, 1n], { account: w.account }), token, "NotController");
      }
      assert.equal(await guard.read.periodCap(), CAP);
    });
  });

  describe("approvals belong to one officer, one key and one request", () => {
    it("stops counting an officer's approval once their key is re-pinned, and lets them approve again", async () => {
      const { guard } = await deploy();
      const pending = await requestMint(guard, T);
      const first = freshNonce();
      await approveAs(guard, o1, pending, first);
      await approveAs(guard, o2, pending, first);
      assert.equal(await guard.read.validApprovals([pending]), 2n);
      assert.deepEqual(await guard.read.validApprovers([pending]), [getAddress(o1.account.address), getAddress(o2.account.address), zeroAddress]);
      const officer = keys.get(o1.account.address)!;
      const rotated = await newTestKey(admin, o1.account.address, throwawayKeySeed());
      try {
        await changeRole(guard, 1, o1.account.address, o2, [o2, o3]);
        assert.equal(await guard.read.validApprovals([pending]), 1n);
        assert.deepEqual(await guard.read.validApprovers([pending]), [zeroAddress, getAddress(o2.account.address), zeroAddress]);
        await viem.assertions.revertWithCustomErrorWithArgs(guard.write.execute([pending]), guard, "NotEnoughApprovals", [pending, 1n]);
        await approveAs(guard, o1, pending, freshNonce(), rotated);
        assert.equal(await guard.read.validApprovals([pending]), 2n);
        await guard.write.execute([pending]);
      } finally {
        await officer.setStatus({ pubkey: officer.pubkeyHex });
      }
    });

    it("does not bring an officer's approval back when they leave and later return", async () => {
      const { guard } = await deploy();
      const pending = await requestMint(guard, T);
      const nonce = freshNonce();
      await approveAs(guard, o1, pending, nonce);
      await approveAs(guard, o2, pending, nonce);
      await changeRole(guard, 1, candidate.account.address, o2, [o2, o3]);
      assert.equal(await guard.read.validApprovals([pending]), 1n);
      await changeRole(guard, 1, o1.account.address, o2, [o2, o3]);
      assert.equal(await guard.read.validApprovals([pending]), 1n);
      await viem.assertions.revertWithCustomErrorWithArgs(guard.write.execute([pending]), guard, "NotEnoughApprovals", [pending, 1n]);
    });

    it("refuses an approval signed for one request, action and account when sent for another", async () => {
      const { guard } = await deploy();
      await guard.write.freeze([holder.account.address], { account: operator.account });
      await guard.write.requestUnfreeze([holder.account.address], { account: operator.account });
      const unfreeze = await lastId(guard);
      const mint = await requestMint(guard, T);
      await guard.write.requestRoleChange([3, candidate.account.address], { account: o1.account });
      const role = await lastId(guard);
      const signer = keys.get(o1.account.address)!;
      const nonce = freshNonce();
      const forUnfreeze = await signer.sign("qorechain-diana", await textFor(guard, unfreeze, o1.account.address, nonce));
      for (const other of [mint, role]) {
        await viem.assertions.revertWithCustomError(guard.write.approve([other, nonce, forUnfreeze.signatureHex], { account: o1.account }), guard, "SignatureRejected");
      }
      await guard.write.approve([unfreeze, nonce, forUnfreeze.signatureHex], { account: o1.account });
    });

    it("names the signer, the expiry and the controller in the text, so another officer cannot reuse it", async () => {
      const { guard } = await deploy();
      const id = await requestMint(guard, T);
      const expiresAt = (await guard.read.expiresAt([id])) as bigint;
      const text = (await guard.read.approvalText([id, o1.account.address, 7n])) as string;
      assert.ok(text.includes(`|${o1.account.address.toLowerCase()}|`), text);
      assert.ok(text.includes(`|${expiresAt}|7`), text);
      assert.ok(text.includes(`|${guard.address.toLowerCase()}|`), text);
      assert.notEqual(text, await guard.read.approvalText([id, o2.account.address, 7n]));
      const signed = await keys.get(o1.account.address)!.sign("qorechain-diana", text);
      await viem.assertions.revertWithCustomError(guard.write.approve([id, 7n, signed.signatureHex], { account: o2.account }), guard, "SignatureRejected");
    });
  });

  describe("unfreezing", () => {
    it("lets an approved unfreeze answer only the freeze it was asked for", async () => {
      const { guard, token } = await deploy();
      await guard.write.freeze([holder.account.address], { account: operator.account });
      await guard.write.requestUnfreeze([holder.account.address], { account: operator.account });
      const first = await lastId(guard);
      await guard.write.requestUnfreeze([holder.account.address], { account: o3.account });
      const second = await lastId(guard);
      for (const id of [first, second]) {
        const nonce = freshNonce();
        await approveAs(guard, o1, id, nonce);
        await approveAs(guard, o2, id, nonce);
      }
      await guard.write.execute([first]);
      assert.equal(await token.read.frozen([holder.account.address]), false);
      await guard.write.freeze([holder.account.address], { account: operator.account });
      await viem.assertions.revertWithCustomErrorWithArgs(guard.write.execute([second]), guard, "StaleFreeze", [second]);
      assert.equal(await token.read.frozen([holder.account.address]), true);
    });

    it("still lets a fresh request unfreeze the later freeze", async () => {
      const { guard, token } = await deploy();
      for (let round = 0; round < 2; round++) {
        await guard.write.freeze([holder.account.address], { account: operator.account });
        await guard.write.requestUnfreeze([holder.account.address], { account: operator.account });
        const id = await lastId(guard);
        const nonce = freshNonce();
        await approveAs(guard, o2, id, nonce);
        await approveAs(guard, o3, id, nonce);
        await guard.write.execute([id]);
        assert.equal(await token.read.frozen([holder.account.address]), false);
      }
    });

    it("refuses to freeze the zero address, which would block every mint", async () => {
      const { guard, token } = await deploy();
      await viem.assertions.revertWithCustomError(guard.write.freeze([zeroAddress], { account: operator.account }), guard, "ZeroAddress");
      const id = await approvedMint(guard, T);
      await networkHelpers.time.increase(DELAY);
      await guard.write.execute([id]);
      assert.equal(await token.read.balanceOf([holder.account.address]), T);
    });
  });

  describe("cancelling a request", () => {
    it("lets the operator or an officer stop an approved mint or unfreeze, and nobody else", async () => {
      const { guard, token } = await deploy();
      const mint = await approvedMint(guard, T);
      await networkHelpers.time.increase(DELAY);
      await viem.assertions.revertWithCustomError(guard.write.cancel([mint], { account: outsider.account }), guard, "NotAllowedToCancel");
      await viem.assertions.revertWithCustomError(guard.write.cancel([mint], { account: holder.account }), guard, "NotAllowedToCancel");
      await viem.assertions.emitWithArgs(guard.write.cancel([mint], { account: o3.account }), guard, "Cancelled", [mint, getAddress(o3.account.address)]);
      await viem.assertions.revertWithCustomErrorWithArgs(guard.write.execute([mint]), guard, "AlreadyCancelled", [mint]);
      await viem.assertions.revertWithCustomErrorWithArgs(approveAs(guard, o3, mint, freshNonce()), guard, "AlreadyCancelled", [mint]);
      await viem.assertions.revertWithCustomErrorWithArgs(guard.write.cancel([mint], { account: o1.account }), guard, "AlreadyCancelled", [mint]);
      assert.equal(await token.read.totalSupply(), 0n);

      await guard.write.freeze([holder.account.address], { account: operator.account });
      await guard.write.requestUnfreeze([holder.account.address], { account: o1.account });
      const unfreeze = await lastId(guard);
      const nonce = freshNonce();
      await approveAs(guard, o1, unfreeze, nonce);
      await approveAs(guard, o2, unfreeze, nonce);
      await guard.write.cancel([unfreeze], { account: operator.account });
      await viem.assertions.revertWithCustomError(guard.write.execute([unfreeze]), guard, "AlreadyCancelled");
      assert.equal(await token.read.frozen([holder.account.address]), true);
    });

    it("lets only the officer who asked cancel a role change, so one officer cannot block the cure", async () => {
      const { guard } = await deploy();
      await guard.write.requestRoleChange([3, candidate.account.address], { account: o2.account });
      const role = await lastId(guard);
      for (const w of [operator, outsider, o1, o3]) {
        await viem.assertions.revertWithCustomError(guard.write.cancel([role], { account: w.account }), guard, "NotAllowedToCancel");
      }
      await guard.write.cancel([role], { account: o2.account });
      await viem.assertions.revertWithCustomErrorWithArgs(guard.write.execute([role]), guard, "AlreadyCancelled", [role]);
    });

    it("refuses to cancel a request that already ran or expired", async () => {
      const { guard } = await deploy();
      const ran = await approvedMint(guard, T);
      await networkHelpers.time.increase(DELAY);
      await guard.write.execute([ran]);
      await viem.assertions.revertWithCustomErrorWithArgs(guard.write.cancel([ran], { account: o1.account }), guard, "AlreadyExecuted", [ran]);
      const old = await requestMint(guard, T);
      const expires = (await guard.read.expiresAt([old])) as bigint;
      await networkHelpers.time.increaseTo(expires);
      await viem.assertions.revertWithCustomErrorWithArgs(guard.write.cancel([old], { account: o1.account }), guard, "Expired", [expires]);
      assert.equal(expires, (await getRequest(guard, old)).createdAt + DELAY + LIFETIME);
    });
  });

  describe("references", () => {
    it("accepts only plain printable text, so a reference cannot reorder or hide what officers read", async () => {
      const { guard } = await deploy();
      const bad = ["line\nbreak", "tab\there", "right-to-left ‮ override", "zero width​space", "del\u007f", "é"];
      for (const ref of bad) {
        await viem.assertions.revertWithCustomError(guard.write.requestMint([holder.account.address, T, ref], { account: operator.account }), guard, "RefNotPlain");
      }
      await guard.write.requestMint([holder.account.address, T, "reserve report #12 (Q4)"], { account: operator.account });
      await guard.write.requestMint([holder.account.address, T, ""], { account: operator.account });
      await guard.write.requestMint([holder.account.address, T, "x".repeat(64)], { account: operator.account });
    });
  });
});
