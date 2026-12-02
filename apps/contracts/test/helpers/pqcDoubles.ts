import { mldsa87, type KeyPair } from "@qorechain/pqc";
import { messagePqSignBytes } from "@qorechain/qoresign";
import { encodeAbiParameters, keccak256, toHex, type Address, type Hex } from "viem";

/** Where QoreChain puts the signature check and the key lookup; the doubles are installed at these addresses. */
export const VERIFY_ADDRESS: Address = "0x0000000000000000000000000000000000000a01";
export const KEY_STATUS_ADDRESS: Address = "0x0000000000000000000000000000000000000a02";

const KEY_STATUS_ABI = [
  {
    type: "function",
    name: "set",
    stateMutability: "nonpayable",
    inputs: [
      { name: "who", type: "address" },
      { name: "registered", type: "bool" },
      { name: "algorithmId", type: "uint8" },
      { name: "pubkey", type: "bytes" },
      { name: "possessionProven", type: "bool" },
    ],
    outputs: [],
  },
  { type: "function", name: "setBroken", stateMutability: "nonpayable", inputs: [{ name: "value", type: "bool" }], outputs: [] },
] as const;

const VERIFY_ABI = [
  { type: "function", name: "accept", stateMutability: "nonpayable", inputs: [{ name: "digest", type: "bytes32" }], outputs: [] },
  { type: "function", name: "setBroken", stateMutability: "nonpayable", inputs: [{ name: "value", type: "bool" }], outputs: [] },
] as const;

export interface DoubleWriter {
  writeContract(args: { address: Address; abi: readonly unknown[]; functionName: string; args?: readonly unknown[] }): Promise<Hex>;
}

/** Puts the two test doubles' code at the precompile addresses. */
export async function installDoubles(provider: { request(a: { method: string; params?: unknown[] }): Promise<unknown> }, artifacts: { readArtifact(name: string): Promise<{ deployedBytecode: string }> }) {
  for (const [name, address] of [["MockPqcVerify", VERIFY_ADDRESS], ["MockPqcKeyStatus", KEY_STATUS_ADDRESS]] as const) {
    const { deployedBytecode } = await artifacts.readArtifact(name);
    if (!deployedBytecode || deployedBytecode === "0x") throw new Error(`${name} has no deployed code`);
    await provider.request({ method: "hardhat_setCode", params: [address, deployedBytecode] });
  }
}

/** Makes every call to a double revert (or work again). */
export const breakDouble = (wallet: DoubleWriter, which: "verify" | "keyStatus", broken: boolean) =>
  wallet.writeContract({
    address: which === "verify" ? VERIFY_ADDRESS : KEY_STATUS_ADDRESS,
    abi: which === "verify" ? VERIFY_ABI : KEY_STATUS_ABI,
    functionName: "setBroken",
    args: [broken],
  });

export interface KeyOverrides {
  registered?: boolean;
  algorithmId?: number;
  pubkey?: Hex;
  possessionProven?: boolean;
}

/** A throwaway ML-DSA-87 key registered for `account` in the key-lookup double. */
export interface TestKey {
  account: Address;
  keyPair: KeyPair;
  pubkeyHex: Hex;
  keyHash: Hex;
  /** Changes what the key lookup reports for this account. */
  setStatus(overrides: KeyOverrides): Promise<Hex>;
  /** Signs `text` for `cosmosChainId` as QoreX does, checks it in TypeScript, and registers it with the verify double. */
  sign(cosmosChainId: string, text: string): Promise<{ signatureHex: Hex; signature: Uint8Array }>;
}

export async function newTestKey(wallet: DoubleWriter, account: Address, seed?: Uint8Array): Promise<TestKey> {
  const keyPair = mldsa87.keygen(seed);
  const pubkeyHex = toHex(keyPair.publicKey);
  let current = { registered: true, algorithmId: 1, pubkey: pubkeyHex as Hex, possessionProven: true };
  const push = () =>
    wallet.writeContract({
      address: KEY_STATUS_ADDRESS,
      abi: KEY_STATUS_ABI,
      functionName: "set",
      args: [account, current.registered, current.algorithmId, current.pubkey, current.possessionProven],
    });
  await push();
  return {
    account,
    keyPair,
    pubkeyHex,
    keyHash: keccak256(pubkeyHex),
    async setStatus(overrides) {
      current = { ...current, ...overrides };
      return push();
    },
    async sign(cosmosChainId, text) {
      const message = messagePqSignBytes(cosmosChainId, text);
      const signature = mldsa87.sign(keyPair.secretKey, message);
      if (!mldsa87.verify(keyPair.publicKey, message, signature)) throw new Error("the test signature does not verify");
      const digest = keccak256(
        encodeAbiParameters([{ type: "bytes" }, { type: "bytes" }, { type: "bytes" }], [pubkeyHex, toHex(signature), toHex(message)]),
      );
      await wallet.writeContract({ address: VERIFY_ADDRESS, abi: VERIFY_ABI, functionName: "accept", args: [digest] });
      return { signatureHex: toHex(signature), signature };
    },
  };
}

/** A fresh throwaway key pair, for tests that rotate or forge keys. */
export const throwawayKeySeed = (): Uint8Array => mldsa87.keygen().secretKey.slice(0, 32);
