/**
 * Writes the MintGuard and GuardedToken ABIs, the testnet addresses and the deploy block into
 * apps/web/src/chain/generated/contracts.ts, from the build artifacts and the Ignition deployment.
 */
import { readFileSync, writeFileSync } from "node:fs";

const CHAIN_ID = 9800;
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const abiOf = (path: string) => (JSON.parse(read(path)) as { abi: unknown[] }).abi;
const deployments = `../ignition/deployments/chain-${CHAIN_ID}`;

const addresses = JSON.parse(read(`${deployments}/deployed_addresses.json`)) as Record<string, string>;
const journal = read(`${deployments}/journal.jsonl`)
  .split(/\r?\n/)
  .filter(Boolean)
  .map((line) => JSON.parse(line) as { type: string; futureId?: string; hash?: string; receipt?: { blockNumber: number } });
const deployed = journal.filter((e) => e.type === "TRANSACTION_CONFIRM" && e.futureId === "MintGuardModule#MintGuard").at(-1);
if (!deployed?.receipt) throw new Error("No confirmed MintGuard deployment in the Ignition journal");

const json = (value: unknown) => JSON.stringify(value, null, 2);
const out = `// Written by apps/contracts/scripts/exportAbi.ts. Do not edit by hand.

export const CHAIN_ID = ${CHAIN_ID};
export const MINT_GUARD_ADDRESS = "${addresses["MintGuardModule#MintGuard"]}" as const;
export const TOKEN_ADDRESS = "${addresses["MintGuardModule#GuardedToken"]}" as const;
export const DEPLOY_BLOCK = ${deployed.receipt.blockNumber}n;
export const DEPLOY_TX = "${deployed.hash}" as const;

export const mintGuardAbi = ${json(abiOf("../artifacts/contracts/controller/MintGuard.sol/MintGuard.json"))} as const;

export const guardedTokenAbi = ${json(abiOf("../artifacts/contracts/token/GuardedToken.sol/GuardedToken.json"))} as const;
`;
const target = new URL("../../web/src/chain/generated/contracts.ts", import.meta.url);
writeFileSync(target, out);
console.log(`wrote ${target.pathname}: MintGuard ${addresses["MintGuardModule#MintGuard"]}, token ${addresses["MintGuardModule#GuardedToken"]}, deploy block ${deployed.receipt.blockNumber}`);
