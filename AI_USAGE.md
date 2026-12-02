# How AI was used

## Workflow

An AI coding agent (Claude Code) built MintGuard from a written product description, flow and architecture plan, in one supervised run per stage. It worked under fixed rules:

- every fact a line of code relies on was first checked by running it, or by reading the source at a pinned version or a saved page, and recorded with its source;
- every contract guard has a test, and each guard was broken on purpose once to confirm its test fails, then restored;
- no commits, publishing or mainnet, and no secrets in any output.

## What AI generated

- The two contracts, their Hardhat tests, the Ignition module, and the `checkPrecompiles` and `exportAbi` scripts.
- The web app's pages and helpers, and their Vitest tests.
- This README, `docs/AUDIT.md` and this file.
- It ran the commands: the two create-qorechain-dapp scaffolds, installs, tests and builds, and the testnet deploys. With test accounts, it ran an end-to-end check on testnet: a mint request, two ML-DSA-87 approvals, the wait and the execution; the attacks refused; a freeze and an unfreeze; and an officer replacement.

## How the interface was made

The owner chose a free Figma Community design, “alliatus — Curated Mastermind Circle”, as a mood board for the look: its type pairing, palette, spacing, card and button styles. An AI coding session then built the interface from the project's own UI research (what each page shows, in what order, the two key visuals and every message) in that style, writing its own components rather than copying the reference. The session checked every colour pair's contrast with a script, ran three read-only attack simulations against the live testnet contracts to confirm the exact errors the public page shows, and looked at screenshots of every page at desktop and phone width.

## What people did

- Chose the problem and the product, and wrote the flow the code follows: roles, the approval text, the waiting period and the per-period cap.
- Set the working rules above and the decisions the agent applied.
- Reviewed the results, and own every release decision.

## How the output was checked

- 65 contract tests and 84 web tests. The approval text is checked byte for byte against shared vectors by both the Solidity and the TypeScript tests.
- On testnet: both precompiles read live without a state override, and the end-to-end run above.
- The web app was loaded in a headless browser against the live contracts.
- A security review followed the build: the agent attacked its own contracts and web app, wrote a failing test for each hole it could show, fixed it, and redeployed to testnet. The holes it found and fixed include an unfreeze approval that could undo a later freeze, requests that could not be cancelled, and approvals that survived a key re-pin.
