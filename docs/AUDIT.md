# Audit

MintGuard's contracts are audited in two stages with QoreChain's QCAI Contract Auditor (dashboard → Build → AI Audit), using the same EVM/Solidity setting both times. Both reports are kept as dated PDFs in [`docs/audit/`](audit/).

## Setting and scope

- **Setting:** to be recorded from the Stage 1 run.
- **Source reviewed:** `apps/contracts/contracts/controller/MintGuard.sol` and `apps/contracts/contracts/token/GuardedToken.sol`, with the files they import (`pqc/IQoreChainPqc.sol`, `pqc/PqcGate.sol`, `controller/ApprovalText.sol`), pasted as one file in import order. The OpenZeppelin 5.6.1 files they build on (`token/ERC20/ERC20.sol`, `utils/Strings.sol`) are named in the paste, not pasted.
- **Quantum readiness:** an EVM setting reports it as “Not scored”; the post-quantum design is explained below instead.

## Review before Stage 1

Before Stage 1 the contracts, the web app and the repository were reviewed by hand, and every hole found was fixed with a test that fails without the fix. Stage 1 runs on the contracts as they are after these fixes (MintGuard `0xEDB54fa0400d952F616f08d98844BF4896c86d6a`).

| Finding | Severity | What was done | Test |
|---|---|---|---|
| An approved unfreeze could be run later, by anyone, to undo a newer freeze of the same account | Medium | An unfreeze now names the freeze it answers (the signed amount field carries the freeze's number); `execute` refuses it with `StaleFreeze` once the account was frozen again | `security.test.ts`: “lets an approved unfreeze answer only the freeze it was asked for” |
| A request with two approvals could not be stopped, only waited out for seven days | Medium | `cancel`: the operator or an officer can cancel a mint or an unfreeze; a role change only by the officer who asked | `security.test.ts`, “cancelling a request” (three tests) |
| An officer's approval kept counting after their key was pinned again, and came back when an officer left and returned | Low | Each slot counts its assignments; an approval counts only under the assignment it was made in. The officer can approve again after a re-pin | `security.test.ts`: “stops counting an officer's approval once their key is re-pinned…”, “does not bring an officer's approval back…” |
| The approval text did not name the signer or the expiry | Low | The text is now `mintguard-v2|approve|<chainId>|<controller>|<signer>|<id>|<action>|<to>|<amount>|<expiresAt>|<nonce>` | `security.test.ts`: “names the signer, the expiry and the controller…”; the shared text vectors in contract and web tests |
| The operator could freeze the zero address, which every mint comes from, and so block all minting | Low | Freezing the zero address is refused in `MintGuard.freeze` and in the token | `security.test.ts`: “refuses to freeze the zero address…”; `GuardedToken.test.ts` |
| A frozen account could still move other people's tokens through an allowance | Low | The token refuses an allowance spend by a frozen account | `GuardedToken.test.ts`: “stops a frozen account moving other people's tokens…” |
| A mint reference could hold line breaks or right-to-left marks that change what officers read | Low | A reference must be plain printable ASCII (`RefNotPlain`) | `security.test.ts`: “accepts only plain printable text…” |

Checked and found holding, with tests (`security.test.ts`, “the cap holds even against valid approvals”): several approved mints cannot pass one period's cap, and a mint counts in the period it runs in; a role change or a re-registered, re-pinned key does not reopen the cap; no function can change the cap or the period; only `execute` reaches the token's `mint`.

## Stage 1 findings

Stage 1 has not been run yet. Each finding will be listed here with what was done about it: a fix, a regression test, or the reason it is a false positive.

| # | Finding | Severity | What was done | Test |
|---|---|---|---|---|

## Stage 2

Stage 2 runs after every Stage 1 finding is handled.

## Post-quantum checks

Every sensitive action (mint, unfreeze, role change) needs approvals from two of three officers. Each approval is an ML-DSA-87 signature, made in QoreX with `signArbitrary`, over this text:

```
mintguard-v2|approve|<chainId>|<MintGuard address>|<signer>|<requestId>|<action>|<to>|<amount>|<expiresAt>|<nonce>
```

`<action>` is `mint`, `unfreeze` or `setrole`. `<amount>` is the amount for a mint, the number of the freeze for an unfreeze, and the slot (0 operator, 1–3 officers) for a role change. `<expiresAt>` is when the request can no longer be approved or run. The contract builds the text itself from the stored request and the officer sending the transaction, so an officer can only approve exactly the request they read, and a signature made for one officer, request, contract or chain fails for any other.

| Call | Where | What it protects | Tests |
|---|---|---|---|
| `pqcKeyStatus` (`0x…0a02`) | `PqcGate.sol:37`, reached from `MintGuard.approve` through `PqcGate.checkApproval` (`MintGuard.sol:171`) | Reads the approving officer's registered ML-DSA-87 key; refuses an unregistered key, any algorithm but ML-DSA-87 (1), and a key without proof of possession. | `MintGuard.test.ts`: “refuses a signature from a key that is not the officer's”, “refuses an officer's new key until it is pinned”; `failClosed.test.ts` |
| `pqcVerify` (`0x…0a01`) | `PqcGate.sol:64`, reached from `MintGuard.approve` through `PqcGate.checkApproval` (`MintGuard.sol:171`) | Checks the signature over `qorechain-msg-v1|qorechain-diana|<text>`, the bytes QoreX signs. A signature from another key, over another request, officer, action or contract, fails. | `MintGuard.test.ts`: “refuses a valid signature over another request”; `security.test.ts`: “refuses an approval signed for one request, action and account when sent for another”, “names the signer…”; `failClosed.test.ts` |
| key-hash pin | `MintGuard.sol:172` | The key `PqcGate` returns must hash to the key pinned for that officer's slot, so a key rotated or re-registered after pinning approves nothing until two officers re-pin it. | “refuses an officer's new key until it is pinned” |
| `pqcKeyStatus` (`0x…0a02`) | `MintGuard._provenKeyHash` (`MintGuard.sol:346`, reading through `PqcGate.keyStatus`, `PqcGate.sol:32`), called from the constructor and a role change's execution through `_assign` (`MintGuard.sol:118`, `120`, `207`) and from `requestRoleChange` (`MintGuard.sol:160`) | An officer can only be set if their key is registered, ML-DSA-87 and possession-proven; its `keccak256` is pinned. No two officers may share a key. | “refuses an officer whose key is not possession-proven”, “requires the new officer's key to be possession-proven, at request and at execution”, “refuses duplicate officers, a shared key and an empty cap” |

**Fail closed.** A precompile that is not active returns empty data instead of reverting. Every call above goes through `PqcGate`, which treats empty data as `PrecompileUnavailable` and a failed call as `PrecompileFailed`, so no approval, deploy or role change can pass without the real checks (`failClosed.test.ts`).

**Replay and staleness.** One approval per officer per request; each officer's nonce is single-use and belongs to that officer; an approval counts only while its officer holds the same slot under the same pin (`_counts`, `MintGuard.sol:303`), so removing an officer, re-pinning a key, or removing and re-adding an officer ends their earlier approvals; a request can be neither approved nor run from `expiresAt(id)` on, seven days after it became ready, and a cancelled request can be neither (`MintGuard.test.ts`, “expiry”; `security.test.ts`).

**Limits that hold even against valid keys.** Mints and role changes wait the configured delay; unfreezes need two approvals but no wait; mints are capped per period (`block.timestamp / periodLength`, `MintGuard.sol:198–200`), so even two stolen officer keys cannot mint more than one period's cap in that period. The cap and period are immutable and no function changes them. The cap is a fixed clock window, so a full cap can be minted at the end of one period and another at the start of the next; see the README's known limits.

Tests mock both precompiles with the project's own test doubles (`contracts/test/MockPqcVerify.sol`, `MockPqcKeyStatus.sol`), which accept only signatures that verified as real ML-DSA-87 signatures in TypeScript first; `PqcGate.test.ts` also checks the gate on its own (wrong length, reserved prefix, no key, wrong algorithm, no proof of possession, a rotated key, a reverting and an inactive precompile). On testnet, `apps/contracts/scripts/checkPrecompiles.ts` reads both precompiles live, without a state override.
