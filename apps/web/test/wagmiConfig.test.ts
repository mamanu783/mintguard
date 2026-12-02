import { describe, expect, it } from "vitest";

import { CHAIN_ID } from "../src/chain/generated/contracts.js";
import { config } from "../src/wagmi.js";

describe("wallet configuration", () => {
  it("knows only QoreChain testnet, so no page can read or write another chain", () => {
    expect(config.chains.map((c) => c.id)).toEqual([CHAIN_ID]);
  });
});
