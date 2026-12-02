# MintGuard

> Quantum-safe controls for stablecoin and tokenised-asset issuers on QoreChain: minting, unfreezing and role changes need post-quantum (ML-DSA-87) approval from two of three officers, and even valid approvals are capped per period.

## At a glance

| | |
|---|---|
| Live demo | [mintguard-lilac.vercel.app](https://mintguard-lilac.vercel.app) |
| Network | QoreChain testnet (`qorechain-diana`, EVM chain id 9800) |
| `MintGuard` | `0xEDB54fa0400d952F616f08d98844BF4896c86d6a` |
| `GuardedToken` | `0x519f047831Da1fd7c753d82f1c29323EB212320A` |
| Wallet | QoreX |
| Code | Solidity contracts (Hardhat), React + Vite web app |
| Licence | MIT |

## Contents

- [Quick start](#quick-start)
- [Why it exists](#why-it-exists)
- [Walkthrough](#walkthrough)
- [Under the hood](#under-the-hood)
- [Project map](#project-map)
- [On chain](#on-chain)
- [Tests and checks](#tests-and-checks)
- [Limits](#limits)
- [Thanks](#thanks)
- [Licence](#licence)

## Quick start

Requires Node 22 or later and pnpm 11.

```sh
pnpm install
pnpm test     # Hardhat tests (contracts) and Vitest tests (web)
pnpm build
pnpm dev      # web app on http://localhost:5173, reading the testnet contracts
```

The web app needs no keys. To sign as an officer, open it in a browser with QoreX on QoreChain testnet.

### Deploy your own

1. Copy `apps/contracts/.env.example` to `apps/contracts/.env` and fill it in (never commit it).
2. Every officer needs a registered, possession-proven ML-DSA-87 key first. Set the officers, operator and demo values in `apps/contracts/ignition/modules/MintGuard.ts` or with Ignition `--parameters`.
3. Then:

```sh
pnpm --filter contracts window register    # once
pnpm --filter contracts window open        # an unscoped window: scoped windows refuse contract creation
pnpm --filter contracts run deploy         # `run` is needed: `pnpm deploy` is a pnpm command of its own
pnpm --filter contracts check:precompiles  # live pqcKeyStatus and pqcVerify, no state override
pnpm --filter contracts export:abi         # writes apps/web/src/chain/generated/contracts.ts
```

## Why it exists

An issuer key can create unlimited money. In October 2025 Paxos accidentally created about $300 trillion of PYUSD: a typo turned an intended $300 million internal transfer into $300 trillion, and the excess was burned ([Halborn](https://www.halborn.com/blog/post/explained-the-paxos-pyusd-incident-october-2025), [PYMNTS](https://www.pymnts.com/cryptocurrency/2025/paxos-accidentally-mints-300-trillion-excess-paypal-stablecoin/)). Issuer admin keys are classical, and their public keys are exposed; after Q-Day a forged mint would look exactly like a real one.

## Walkthrough

- **GuardedToken** (`mgUSD`, a demo ERC-20) can be minted, frozen and unfrozen only by the MintGuard contract that created it.
- **The operator** (the day-to-day key) asks for mints and can freeze an account at once. It can't mint, unfreeze or change roles on its own.
- **Three officers** approve requests. Any two approvals are needed, each an ML-DSA-87 signature made in QoreX over a readable text naming exactly that request. The contract checks each one with QoreChain's `pqcKeyStatus` and `pqcVerify` precompiles and against the officer's pinned key hash.
- **Mints and role changes wait** a delay after the request; **unfreezes** need two approvals but no wait.
- **Requests expire** seven days after they become ready, so an old approval can't be used long after the facts behind it changed.
- **A request can be cancelled** before it runs, even with two approvals: the operator or any officer can cancel a mint or an unfreeze, and only the officer who asked can cancel a role change, so one officer can't block their own replacement.
- **An approval counts only for what it names.** The signed text names the chain, the contract, the officer who signs, the request, the amount and the request's expiry. An approval stops counting when its officer is replaced or their key is pinned again, and an unfreeze answers one freeze only, so it can't undo a later freeze of the same account.
- **A per-period cap** holds even against valid approvals: a “300 trillion” request is refused outright.
- **The public page** shows the cap as a bar (minted this period, the cap line, when it resets), supply and pending requests with their approval tracks, one history row per request, and the contract addresses and officer key hashes, read live from testnet. Its **Try to break it** panel simulates three attacks against the live contracts with no wallet (the operator minting directly, a 300 trillion request, a forged approval) and shows the contract's own refusal; only the exact expected error counts as a refusal.

Every refusal is shown in plain English, for example “That's more than this period's cap. 250,000 tokens are left until 00:00 UTC.”

## Under the hood

| Folder | Made with |
|---|---|
| `apps/contracts` | `npx create-qorechain-dapp@0.14.0 contracts --template hardhat --network testnet --package-manager pnpm --yes --no-install` |
| `apps/web` | `npx create-qorechain-dapp@0.14.0 web --template viem-wagmi --network testnet --package-manager pnpm --yes --no-install` |

Both folders keep the template's structure. QoreX connects through the template's RainbowKit setup; officers sign approvals with QoreX `signArbitrary`, and every EVM transaction goes through a QoreChain EVM window.

## Project map

- Contracts: `apps/contracts/contracts/controller/MintGuard.sol`, `apps/contracts/contracts/token/GuardedToken.sol`; the precompile gate in `apps/contracts/contracts/pqc/` and the text builder in `apps/contracts/contracts/controller/ApprovalText.sol`. MintGuard depends on nothing but QoreChain's precompiles and OpenZeppelin.
- Contract tests: `apps/contracts/test/` (forged approvals, double approvals, nonce replay, waiting period, period cap and its boundary, several approved mints against one cap, freeze and unfreeze, cancelling, role changes and key re-pinning, fail-closed precompiles). The approval-text vectors in `apps/contracts/test/vectors/approval-text.json` are checked by both the contract and the web tests.
- ABIs and addresses for the web app: `apps/web/src/chain/generated/contracts.ts` (written by `scripts/exportAbi.ts`).
- Web tests: `apps/web/test/`.

## On chain

_QoreChain testnet, `qorechain-diana`, EVM chain 9800._

| Contract | 0x | qor1 |
|---|---|---|
| MintGuard | [`0xEDB54fa0400d952F616f08d98844BF4896c86d6a`](https://explore.qore.network/address/0xEDB54fa0400d952F616f08d98844BF4896c86d6a) | `qor1ak65lgzqpk2j7ct0prvcs39lfztvsmt23ngz45` |
| GuardedToken (mgUSD) | [`0x519f047831Da1fd7c753d82f1c29323EB212320A`](https://explore.qore.network/address/0x519f047831Da1fd7c753d82f1c29323EB212320A) | `qor12x0sg7p3mg0a036nmqh3c2fj86epyvs22dzdtr` |

Deploy transaction: [`0x01580db2…18a1`](https://explore.qore.network/tx/0x01580db2008f82795ae3f425ddde08987266454e2d19e5d8b76e7b3a340d18a1). Demo settings: a **5-minute** wait for mints and role changes, a **one-day** period (resets at 00:00 UTC) and a cap of **1,000,000 mgUSD** per period.

## Tests and checks

### Audit

Two-stage QCAI audit (EVM/Solidity setting): reports in [`docs/audit/`](docs/audit/), every finding and what was done about it, and every `pqcVerify` and `pqcKeyStatus` call explained, in [`docs/AUDIT.md`](docs/AUDIT.md).

## Limits

- QoreChain's post-quantum precompiles (`0x…0a01`, `0x…0a02`) are active on testnet only; MintGuard binds approvals to `qorechain-diana`.
- QoreX signs EVM transactions only for accounts imported from MetaMask (coin type 60); every MintGuard role sends EVM transactions.
- The 5-minute wait is a demo setting; a real issuer would use hours or days.
- There are always exactly three officer slots, so approval stays two of three: an officer is removed by putting someone else in their slot.
- A request that has not run seven days after it became ready expires and must be asked for again.
- **The cap is per period, not rolling.** The period is a fixed clock window (a day, from 00:00 UTC), so an issuer can mint a full cap in the last seconds of one period and another full cap in the first seconds of the next. Every mint is still capped, and each needs two approvals.
- **The operator can freeze any account at once**, and only two officers can unfreeze it. That is the intended asymmetry, so a compromised operator key can freeze every holder it knows of (it can't mint, unfreeze or change a role).
- **One officer can cancel a mint or an unfreeze** that two others approved. A role change can be cancelled only by the officer who asked for it, so a single officer can't stop their own replacement.
- Officers who approve in QoreX see the signed text; the web app checks it against the contract's own text before asking QoreX to sign, but QoreX's signing screen is the last check and is not part of this repository.
- The web app's security headers (`apps/web/vercel.json`) have not been tested on a live Vercel deployment.
- `pnpm audit --prod` lists six advisories in wallet-library dependencies (`ws`, `zod`, `uuid`, `decode-uri-component`); none is reachable in this app's use, which has no WebSocket server, no WalletConnect and no parsing of untrusted URLs.

## Thanks

### Design

The interface is a calm, editorial ledger: Playfair Display headlines, Plus Jakarta Sans text, near-black ink on off-white paper, and one warm gold for highlights. Status colours are fixed (green verified, amber waiting, copper warning, red refused) and always come with an icon and words. Every text colour pair meets WCAG 2.2 AA (4.5:1) and every meaningful non-interface pair 3:1; the pairs are computed by a script, not estimated.

- Original design: the look is adapted from “alliatus — Curated Mastermind Circle”, a free design from the Figma Community.
- Fonts: [Playfair Display](https://github.com/clauseggers/Playfair-Display) (The Playfair Display Project Authors), [Plus Jakarta Sans](https://github.com/tokotype/PlusJakartaSans) (The Plus Jakarta Sans Project Authors) and [IBM Plex Mono](https://github.com/IBM/plex) (IBM), all under the SIL Open Font License 1.1, self-hosted through the Fontsource packages `@fontsource-variable/playfair-display`, `@fontsource-variable/plus-jakarta-sans` and `@fontsource/ibm-plex-mono` 5.3.0. The page makes no request to a font CDN.
- Icons: [Lucide](https://lucide.dev) via `lucide-react` 1.86.0 (ISC).
- Styling: [Tailwind CSS](https://tailwindcss.com) 4.3.5 with its official Vite plugin `@tailwindcss/vite` (MIT).
- The cap bar, the approval track and the MintGuard mark are drawn by this project's own code; there are no illustrations or photos.

### Sources and libraries

- [create-qorechain-dapp](https://www.npmjs.com/package/create-qorechain-dapp) and its `hardhat` and `viem-wagmi` templates (QoreChain).
- QoreChain's PQC precompiles, called through our own gate (`apps/contracts/contracts/pqc/`), and QoreX's `signArbitrary`, called through our own small module (`apps/web/src/chain/qorex.ts`).
- `@qorechain/sdk` 0.14.0 (address conversion in the web app, accounts and windows in the scripts), `@qorechain/evm` 0.14.0, `@qorechain/qorex-rainbowkit`, and, for the contract tests only, `@qorechain/pqc` 0.2.3 and `@qorechain/qoresign` 0.2.0 (QoreChain).
- [OpenZeppelin Contracts](https://github.com/OpenZeppelin/openzeppelin-contracts) 5.6.1 (MIT): ERC-20 and `Strings`.
- [Hardhat](https://hardhat.org) 3 with Ignition and the viem toolbox; [viem](https://viem.sh); [wagmi](https://wagmi.sh); [RainbowKit](https://rainbowkit.com); [TanStack Query](https://tanstack.com/query); [React](https://react.dev); [Vite](https://vite.dev); [`react-router-dom`](https://reactrouter.com) 7.18.7; [Vitest](https://vitest.dev) 3.2.7.

## Licence

MIT; see [`LICENSE`](LICENSE).
