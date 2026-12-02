import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, ChevronRight, Clock, KeyRound, Minus, ShieldCheck, Snowflake, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { usePublicClient } from "wagmi";

import { CHAIN_ID, DEPLOY_BLOCK, MINT_GUARD_ADDRESS, mintGuardAbi } from "../../chain/generated/contracts.js";
import { explorerTx } from "../../chain/rest.js";
import { AddressFull, shortAddress } from "../../ui/AddressFull.js";
import { Notice } from "../../ui/Notice.js";
import { formatTokens, formatUtcDate, formatUtcTime } from "../../ui/refusals.js";
import { isPending, slotName, type GuardData } from "../officers/ApprovalsPage.js";
import { historyIsComplete } from "../officers/requestRange.js";
import { groupHistory, type HistoryEvent, type HistoryRow, type LogLike, type Outcome } from "./historyGroups.js";

/** QoreChain's EVM nodes answer eth_getLogs for at most 10,000 blocks at a time. */
const LOG_SPAN = 10_000n;

/** Block times never change, so each block is read once per visit. */
const blockTimes = new Map<bigint, bigint>();

export function useHistory() {
  const client = usePublicClient({ chainId: CHAIN_ID });
  return useQuery({
    queryKey: ["history"],
    enabled: !!client,
    refetchInterval: 30_000,
    queryFn: async () => {
      const latest = await client!.getBlockNumber();
      const spans: [bigint, bigint][] = [];
      for (let from = DEPLOY_BLOCK; from <= latest; from += LOG_SPAN) spans.push([from, from + LOG_SPAN - 1n > latest ? latest : from + LOG_SPAN - 1n]);
      const logs = [];
      for (let i = 0; i < spans.length; i += 6) {
        const batch = await Promise.all(
          spans.slice(i, i + 6).map(([fromBlock, toBlock]) => client!.getContractEvents({ address: MINT_GUARD_ADDRESS, abi: mintGuardAbi, fromBlock, toBlock })),
        );
        logs.push(...batch.flat());
      }
      const requested = logs.filter((log) => log.eventName === "Requested").length;
      const blocks = [...new Set(logs.map((l) => l.blockNumber))].filter((b) => !blockTimes.has(b));
      for (let i = 0; i < blocks.length; i += 6) {
        const got = await Promise.all(blocks.slice(i, i + 6).map((blockNumber) => client!.getBlock({ blockNumber })));
        for (const b of got) blockTimes.set(b.number, b.timestamp);
      }
      const plain: LogLike[] = logs.map((l) => ({ eventName: l.eventName, args: l.args as Record<string, unknown>, blockNumber: l.blockNumber, transactionHash: l.transactionHash, logIndex: l.logIndex }));
      return { logs: plain, requested, times: new Map(blockTimes) };
    },
  });
}

const OUTCOME: Record<Outcome, { label: string; icon: LucideIcon; cls: string }> = {
  ran: { label: "Ran", icon: ShieldCheck, cls: "bg-ok-tint text-ok" },
  cancelled: { label: "Cancelled", icon: Minus, cls: "bg-paper-2 text-muted" },
  waiting: { label: "Waiting", icon: Clock, cls: "bg-pend-tint text-pend" },
  expired: { label: "Expired", icon: Minus, cls: "bg-paper-2 text-muted" },
  stale: { label: "Out of date", icon: Minus, cls: "bg-paper-2 text-muted" },
  "not-run": { label: "Not run", icon: Minus, cls: "bg-paper-2 text-muted" },
  frozen: { label: "Frozen", icon: Snowflake, cls: "bg-paper-2 text-ink" },
  roles: { label: "Roles set", icon: KeyRound, cls: "bg-paper-2 text-ink" },
};

export function OutcomeBadge({ outcome }: { outcome: Outcome }) {
  const o = OUTCOME[outcome];
  const Icon = o.icon;
  return (
    <span className={`badge ${o.cls}`}>
      <Icon aria-hidden="true" className="size-3.5" />
      {o.label}
    </span>
  );
}

const when = (t: bigint | undefined) => (t === undefined ? "—" : `${formatUtcDate(t)} ${formatUtcTime(t)}`);

function what(row: HistoryRow): string {
  if (row.kind === "freeze") return `Freeze ${shortAddress(row.account!)}`;
  if (row.kind === "roles") return row.events.length > 1 ? "Roles set when MintGuard was deployed" : `${slotName(BigInt(row.events[0].args.slot as number))} set`;
  if (row.action === 1) return `Mint ${formatTokens(row.amount!)} mgUSD → ${shortAddress(row.account!)}`;
  if (row.action === 2) return `Unfreeze ${shortAddress(row.account!)}`;
  return `Make ${shortAddress(row.account!)} ${slotName(row.amount!)}`;
}

export function History({ data }: { data: GuardData | undefined }) {
  const history = useHistory();
  const [all, setAll] = useState(false);
  const officerLabel = (a: string) => {
    const i = data?.officers.findIndex((o) => o.toLowerCase() === a.toLowerCase()) ?? -1;
    return i >= 0 ? `O${i + 1}` : shortAddress(a);
  };
  const roleOf = (a: string) => {
    if (!data) return shortAddress(a);
    if (a.toLowerCase() === data.operator.toLowerCase()) return "the operator";
    const i = data.officers.findIndex((o) => o.toLowerCase() === a.toLowerCase());
    return i >= 0 ? `Officer ${i + 1}` : "an account that holds no role now";
  };

  const statusOf = (id: bigint) => {
    const r = data?.requests.find((x) => x.id === id);
    if (!r) return undefined;
    if (r.stale) return "stale" as const;
    if (isPending(r, data!.chainNow)) return "waiting" as const;
    if (data!.chainNow >= r.expiresAt) return "expired" as const;
    return undefined;
  };
  const rows = history.data ? groupHistory(history.data.logs, statusOf) : [];
  const shown = all ? rows : rows.slice(0, 8);
  const times = history.data?.times;

  function eventLine(e: HistoryEvent) {
    const a = e.args;
    switch (e.eventName) {
      case "Requested":
        return <>Requested{(a.ref as string) ? <> · reference “{a.ref as string}”</> : null}</>;
      case "Approved":
        return (
          <>
            Approved by {roleOf(a.officer as string)} (<AddressFull address={a.officer as string} />) · ML-DSA-87 verified on chain
          </>
        );
      case "Executed":
        return <>Ran</>;
      case "Cancelled":
        return <>Cancelled by {roleOf(a.by as string)}</>;
      case "Unfrozen":
        return (
          <>
            <AddressFull address={a.account as string} /> unfrozen
          </>
        );
      case "Frozen":
        return (
          <>
            <AddressFull address={a.account as string} /> frozen by the operator
          </>
        );
      case "RoleChanged":
        return (
          <>
            {slotName(BigInt(a.slot as number))[0].toUpperCase() + slotName(BigInt(a.slot as number)).slice(1)} set to <AddressFull address={a.account as string} />
          </>
        );
      default:
        return <>{e.eventName}</>;
    }
  }

  return (
    <div>
      {data && data.truncated && <Notice kind="info">Only the newest {data.requests.length} of {data.total.toString()} requests are checked for pending ones. Older ones are in the history below.</Notice>}
      {history.error && <Notice kind="refusal">Couldn't read the history from QoreChain testnet.</Notice>}
      {history.data && data && !historyIsComplete(history.data.requested, data.total) && (
        <Notice kind="refusal">
          The history looks incomplete: the node returned {history.data.requested} of {data.total.toString()} requests. Don't rely on this list; check the explorer.
        </Notice>
      )}
      {!history.data && !history.error && <p className="card mt-5 p-6 text-muted">Reading the history from block {DEPLOY_BLOCK.toLocaleString("en-US")}…</p>}
      {history.data && (
        <div className="card mt-5 overflow-hidden">
          <div aria-hidden="true" className="hidden grid-cols-[3.5rem_1fr_9rem_7rem_8rem_1.5rem] gap-4 border-b border-line bg-paper px-6 py-3 text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted md:grid">
            <span>#</span>
            <span>What</span>
            <span>Outcome</span>
            <span>Approvals</span>
            <span>When (UTC)</span>
            <span />
          </div>
          <ul className="divide-y divide-line">
            {shown.map((row) => (
              <li key={row.key}>
                <details className="group">
                  <summary className="grid cursor-pointer list-none grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 px-5 py-4 hover:bg-paper md:grid-cols-[3.5rem_1fr_9rem_7rem_8rem_1.5rem] md:items-center md:px-6">
                    <span className="hidden font-serif text-lg italic text-muted md:block">{row.id !== undefined ? `#${row.id}` : "—"}</span>
                    <span className="min-w-0 font-medium">
                      <span className="mr-1.5 font-serif italic text-muted md:hidden">{row.id !== undefined ? `#${row.id}` : ""}</span>
                      <span className="num [overflow-wrap:anywhere]">{what(row)}</span>
                    </span>
                    <span className="justify-self-end md:justify-self-start">
                      <OutcomeBadge outcome={row.outcome} />
                    </span>
                    <span className="num text-sm text-muted">
                      {row.kind === "request" ? (row.approvers.length ? row.approvers.map(officerLabel).join(" ") : "none") : row.kind === "freeze" ? "operator" : "deploy"}
                      <span className="md:hidden"> · {when(times?.get(row.block))} UTC</span>
                    </span>
                    <span className="num hidden text-sm text-muted md:block">{when(times?.get(row.block))}</span>
                    <ChevronRight aria-hidden="true" className="hidden size-4 text-muted transition-transform group-open:rotate-90 md:block" />
                    <span className="sr-only-text">Show every event</span>
                  </summary>
                  <ol className="grid gap-3 border-t border-line bg-paper px-5 py-4 text-sm md:px-6 md:pl-[5.5rem]">
                    {row.events.map((e) => (
                      <li key={`${e.hash}-${e.logIndex}`} className="grid gap-1 sm:grid-cols-[1fr_auto] sm:gap-4">
                        <span className="min-w-0 [overflow-wrap:anywhere]">{eventLine(e)}</span>
                        <span className="num text-muted">
                          {when(times?.get(e.block))} UTC · block {e.block.toLocaleString("en-US")} ·{" "}
                          <a className="link text-ink" href={explorerTx(e.hash)} target="_blank" rel="noreferrer">
                            tx<ArrowUpRight aria-hidden="true" className="ml-0.5 inline size-3.5" />
                            <span className="sr-only-text"> (opens the explorer)</span>
                          </a>
                        </span>
                      </li>
                    ))}
                  </ol>
                </details>
              </li>
            ))}
          </ul>
          {rows.length > 8 && (
            <div className="border-t border-line px-6 py-4">
              <button type="button" className="link text-sm" onClick={() => setAll(!all)}>
                {all ? "Show the newest 8" : `Show all ${rows.length} rows`}
              </button>
            </div>
          )}
        </div>
      )}
      {history.data && rows.length === 0 && <p className="card mt-5 p-6 text-muted">Nothing has happened yet.</p>}
    </div>
  );
}
