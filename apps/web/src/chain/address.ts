import { evmToQor } from "@qorechain/sdk";

/** The `qor1…` form of a `0x…` address: the same 20 bytes, written the way QoreChain's native lane writes them. */
export const nativeAddress = (address: string): string => evmToQor(address);
