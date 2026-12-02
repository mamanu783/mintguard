import { QORECHAIN_REST_ENDPOINTS, evmWindowStatus, qorechainTestnet, type EvmWindow } from "@qorechain/evm";

/** QoreChain testnet REST, called straight from the browser: it answers with `Access-Control-Allow-Origin: *`. */
export const REST_URL = QORECHAIN_REST_ENDPOINTS[qorechainTestnet.id];

export const EXPLORER_URL = "https://explore.qore.network";

/** The account's EVM authorisation window, read over the native-lane REST API. */
export function readWindow(address: string): Promise<EvmWindow> {
  return evmWindowStatus({ rest: REST_URL, address });
}

export const explorerTx = (hash: string) => `${EXPLORER_URL}/tx/${hash}`;
export const explorerAddress = (address: string) => `${EXPLORER_URL}/address/${address}`;
