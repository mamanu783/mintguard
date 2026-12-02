/**
 * Live check of QoreChain's PQC precompiles on testnet with plain eth_call (no state override, which would
 * make them return 0x). Reads pqcKeyStatus for every officer of the deployed MintGuard, and calls pqcVerify
 * once with a signature that must not verify.
 */
import { readFileSync } from "node:fs";
import { createPublicClient, decodeFunctionResult, encodeFunctionData, http, keccak256, type Address, type Hex } from "viem";

/** QoreChain's post-quantum precompiles, at their documented lowercase addresses. */
const PQC_VERIFY_ADDRESS: Address = "0x0000000000000000000000000000000000000a01";
const PQC_KEY_STATUS_ADDRESS: Address = "0x0000000000000000000000000000000000000a02";

const IQORE_PQC_ABI = [
  {
    type: "function",
    name: "pqcVerify",
    stateMutability: "view",
    inputs: [
      { name: "pubkey", type: "bytes" },
      { name: "signature", type: "bytes" },
      { name: "message", type: "bytes" },
    ],
    outputs: [{ name: "valid", type: "bool" }],
  },
  {
    type: "function",
    name: "pqcKeyStatus",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [
      { name: "registered", type: "bool" },
      { name: "algorithmId", type: "uint8" },
      { name: "pubkey", type: "bytes" },
      { name: "possessionProven", type: "bool" },
    ],
  },
] as const;

const RPC = process.env.QORE_EVM_RPC ?? "https://evm-testnet.qore.host";
const addresses = JSON.parse(
  readFileSync(new URL("../ignition/deployments/chain-9800/deployed_addresses.json", import.meta.url), "utf8"),
) as Record<string, Address>;
const mintGuard = addresses["MintGuardModule#MintGuard"];
const officersAbi = [
  {
    type: "function",
    name: "officers",
    stateMutability: "view",
    inputs: [],
    outputs: [
      { name: "list", type: "address[3]" },
      { name: "keyHashes", type: "bytes32[3]" },
    ],
  },
] as const;

const client = createPublicClient({ transport: http(RPC) });
console.log(`rpc ${RPC}, chain id ${await client.getChainId()}, block ${await client.getBlockNumber()}`);
const [officers, pinned] = await client.readContract({ address: mintGuard, abi: officersAbi, functionName: "officers" });

let firstKey: Hex | undefined;
for (const [i, officer] of officers.entries()) {
  const data = encodeFunctionData({ abi: IQORE_PQC_ABI, functionName: "pqcKeyStatus", args: [officer] });
  const raw = (await client.call({ to: PQC_KEY_STATUS_ADDRESS, data })).data ?? "0x";
  const [registered, algorithmId, pubkey, proven] = decodeFunctionResult({ abi: IQORE_PQC_ABI, functionName: "pqcKeyStatus", data: raw });
  firstKey ??= pubkey;
  const hash = keccak256(pubkey);
  console.log(
    `pqcKeyStatus(officer ${i + 1} ${officer}): ${(raw.length - 2) / 2} bytes; registered=${registered} algorithmId=${algorithmId} ` +
      `possessionProven=${proven} keyHash=${hash} pinned=${hash === pinned[i]}`,
  );
}

const probe = encodeFunctionData({
  abi: IQORE_PQC_ABI,
  functionName: "pqcVerify",
  args: [firstKey!, `0x${"00".repeat(4627)}`, "0x6d696e7467756172642d76327c70726f6265"],
});
const raw = (await client.call({ to: PQC_VERIFY_ADDRESS, data: probe })).data ?? "0x";
const valid = raw === "0x" ? "empty (inactive)" : decodeFunctionResult({ abi: IQORE_PQC_ABI, functionName: "pqcVerify", data: raw });
console.log(`pqcVerify(officer 1 key, zero signature, "mintguard-v2|probe"): ${(raw.length - 2) / 2} bytes; valid=${valid}`);
