/** Which requests the pages read: newest first, in pages, stopping once nothing older can still be live. */

/** How many requests one page of reads covers. */
export const READ_PAGE = 25;

/** The ids of the next page, newest first: at most `size` ids at or below `from`. */
export function idsBelow(from: bigint, size: number): bigint[] {
  const ids: bigint[] = [];
  for (let id = from; id >= 1n && ids.length < size; id--) ids.push(id);
  return ids;
}

/** Whether the events read from the node account for every request the contract counted. */
export const historyIsComplete = (requestedEvents: number, totalRequests: bigint): boolean => BigInt(requestedEvents) === totalRequests;

/**
 * Whether a request made at `createdAt` can still be live at `chainNow`: no request outlives
 * `createdAt + delay + lifetime`. Requests are numbered in time order, so once one is past that bound
 * every older one is too.
 */
export function mayStillBeLive(createdAt: bigint, delay: bigint, lifetime: bigint, chainNow: bigint): boolean {
  return createdAt + delay + lifetime > chainNow;
}
