/** MintGuard's event log, grouped one row per request (plus freezes and role assignments), newest first. */

export interface LogLike {
  eventName: string;
  args: Record<string, unknown>;
  blockNumber: bigint;
  transactionHash: string;
  logIndex: number;
}

export interface HistoryEvent {
  eventName: string;
  args: Record<string, unknown>;
  block: bigint;
  hash: string;
  logIndex: number;
}

export type Outcome = "ran" | "cancelled" | "waiting" | "expired" | "stale" | "not-run" | "frozen" | "roles";

export interface HistoryRow {
  key: string;
  kind: "request" | "freeze" | "roles";
  id?: bigint;
  /** 1 mint, 2 unfreeze, 3 role change (requests only). */
  action?: number;
  account?: string;
  amount?: bigint;
  ref?: string;
  outcome: Outcome;
  /** Officers whose approvals were recorded, in the order they came. */
  approvers: string[];
  /** The block of the row's first event, which orders the rows. */
  block: bigint;
  events: HistoryEvent[];
}

const order = (a: { block: bigint; logIndex: number }, b: { block: bigint; logIndex: number }) => (a.block === b.block ? a.logIndex - b.logIndex : a.block < b.block ? -1 : 1);

/**
 * Groups the logs. `statusOf` gives what the contract says now about a request that neither ran nor was cancelled
 * (waiting, expired or out of date); without it such a request reads "not run".
 */
export function groupHistory(logs: readonly LogLike[], statusOf: (id: bigint) => "waiting" | "expired" | "stale" | undefined = () => undefined): HistoryRow[] {
  const events = logs.map((l): HistoryEvent => ({ eventName: l.eventName, args: l.args, block: l.blockNumber, hash: l.transactionHash, logIndex: l.logIndex })).sort(order);
  const executedTx = new Map<string, bigint>();
  for (const e of events) if (e.eventName === "Executed") executedTx.set(e.hash, BigInt(e.args.id as bigint));

  const requests = new Map<bigint, HistoryRow>();
  const rows: HistoryRow[] = [];
  const rolesByTx = new Map<string, HistoryRow>();

  for (const e of events) {
    const id = e.args.id !== undefined ? BigInt(e.args.id as bigint) : undefined;
    if (e.eventName === "Requested" && id !== undefined) {
      const row: HistoryRow = {
        key: `request-${id}`, kind: "request", id, action: Number(e.args.action), account: e.args.to as string, amount: e.args.amount as bigint, ref: (e.args.ref as string) ?? "",
        outcome: "not-run", approvers: [], block: e.block, events: [e],
      };
      requests.set(id, row);
      rows.push(row);
    } else if ((e.eventName === "Approved" || e.eventName === "Executed" || e.eventName === "Cancelled") && id !== undefined) {
      const row = requests.get(id);
      if (!row) continue;
      row.events.push(e);
      if (e.eventName === "Approved") row.approvers.push(e.args.officer as string);
      if (e.eventName === "Executed") row.outcome = "ran";
      if (e.eventName === "Cancelled") row.outcome = "cancelled";
    } else if ((e.eventName === "Unfrozen" || e.eventName === "RoleChanged") && executedTx.has(e.hash)) {
      requests.get(executedTx.get(e.hash)!)?.events.push(e);
    } else if (e.eventName === "RoleChanged") {
      let row = rolesByTx.get(e.hash);
      if (!row) {
        row = { key: `roles-${e.hash}`, kind: "roles", outcome: "roles", approvers: [], block: e.block, events: [] };
        rolesByTx.set(e.hash, row);
        rows.push(row);
      }
      row.events.push(e);
    } else if (e.eventName === "Frozen") {
      rows.push({ key: `freeze-${e.hash}-${e.logIndex}`, kind: "freeze", account: e.args.account as string, outcome: "frozen", approvers: [], block: e.block, events: [e] });
    }
  }
  for (const row of requests.values()) {
    if (row.outcome === "not-run") row.outcome = statusOf(row.id!) ?? "not-run";
  }
  return rows.sort((a, b) => order(b.events[0], a.events[0]));
}
