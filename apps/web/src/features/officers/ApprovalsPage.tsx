import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Clock, KeyRound, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { isAddress, type Address } from "viem";
import { useAccount, usePublicClient, useWriteContract } from "wagmi";

import { CHAIN_ID, MINT_GUARD_ADDRESS, guardedTokenAbi, mintGuardAbi } from "../../chain/generated/contracts.js";
import { qorexCanSignText } from "../../chain/qorex.js";
import { explorerTx } from "../../chain/rest.js";
import { AddressFull } from "../../ui/AddressFull.js";
import { Notice, TxNotice, type TxState } from "../../ui/Notice.js";
import { Sheet } from "../../ui/Sheet.js";
import { formatTokens, formatUtcTime, networkRefusal, refusalMessage } from "../../ui/refusals.js";
import { trackState } from "../../ui/trackSteps.js";
import { durationAdjective, durationWords } from "../../ui/words.js";
import { isLive } from "../public/capStats.js";
import { READ_PAGE, idsBelow, mayStillBeLive } from "./requestRange.js";
import { RequestCard } from "./RequestCard.js";

/** MintGuard, with the token's errors too: a refused mint or unfreeze bubbles up the token's own error. */
export const guard = { address: MINT_GUARD_ADDRESS, abi: [...mintGuardAbi, ...guardedTokenAbi.filter((x) => x.type === "error")] } as const;
const QOREX_CHAIN = "qorechain-diana";

export interface RequestRow {
  id: bigint;
  action: number;
  to: Address;
  amount: bigint;
  ref: string;
  createdAt: bigint;
  executed: boolean;
  cancelled: boolean;
  requester: Address;
  expiresAt: bigint;
  valid: number;
  approvers: Address[];
  /** An unfreeze whose account was frozen again after it was asked for: MintGuard will never run it. */
  stale: boolean;
}

/** Whether a request can still be approved or run: not run, not cancelled, not expired, not out of date. */
export const isPending = (r: RequestRow, now: bigint): boolean => isLive(r.executed, r.cancelled, r.expiresAt, now) && !r.stale;

const NO_ONE = "0x0000000000000000000000000000000000000000";

/**
 * MintGuard's configuration, roles and its newest `limit` requests, re-read every ten seconds. Requests are read
 * newest first and the reading stops once nothing older can still be live, so a flood of old requests can't slow
 * the page; `truncated` says that live requests may exist beyond `limit`.
 */
export function useGuard(limit = 100) {
  const client = usePublicClient({ chainId: CHAIN_ID });
  return useQuery({
    queryKey: ["mintguard", limit],
    enabled: !!client,
    refetchInterval: 10_000,
    queryFn: async () => {
      const read = <T,>(functionName: string, args: readonly unknown[] = []) =>
        client!.readContract({ ...guard, functionName, args } as never) as Promise<T>;
      const [delay, periodLength, periodCap, capLeft, periodEnd, total, operator, [officers, keyHashes], lifetime, block] = await Promise.all([
        read<bigint>("delay"), read<bigint>("periodLength"), read<bigint>("periodCap"), read<bigint>("capLeft"),
        read<bigint>("periodEnd"), read<bigint>("requestCount"), read<Address>("operator"), read<[Address[], string[]]>("officers"),
        read<bigint>("REQUEST_LIFETIME"), client!.getBlock(),
      ]);
      const readRequest = async (id: bigint): Promise<RequestRow> => {
        const [r, approvers, expiresAt] = await Promise.all([
          read<Omit<RequestRow, "id" | "valid" | "approvers" | "expiresAt" | "stale">>("getRequest", [id]),
          read<Address[]>("validApprovers", [id]),
          read<bigint>("expiresAt", [id]),
        ]);
        const counting = approvers.filter((a) => a !== NO_ONE);
        const stale = r.action === 2 && (await read<bigint>("freezeCount", [r.to])) !== r.amount;
        return { ...r, id, valid: counting.length, expiresAt, approvers: counting, stale };
      };
      const requests: RequestRow[] = [];
      let truncated = false;
      for (let next = total; next >= 1n; ) {
        if (requests.length >= limit) {
          truncated = true;
          break;
        }
        const ids = idsBelow(next, Math.min(READ_PAGE, limit - requests.length));
        const page = await Promise.all(ids.map(readRequest));
        requests.push(...page);
        next = ids[ids.length - 1] - 1n;
        if (page.some((r) => !mayStillBeLive(r.createdAt, delay, lifetime, block.timestamp))) break;
      }
      return { delay, periodLength, periodCap, capLeft, periodEnd, operator, officers, keyHashes, requests, total, truncated, chainNow: block.timestamp, blockNumber: block.number };
    },
  });
}

export type GuardData = NonNullable<ReturnType<typeof useGuard>["data"]>;

/** The current unix time in seconds, ticking once a second. */
export function useNow(): bigint {
  const [now, setNow] = useState(() => BigInt(Math.floor(Date.now() / 1000)));
  useEffect(() => {
    const t = setInterval(() => setNow(BigInt(Math.floor(Date.now() / 1000))), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export const slotName = (slot: bigint) => (slot === 0n ? "operator" : `officer ${slot}`);

/** What a request does, in words. */
export function describe(r: RequestRow): string {
  if (r.action === 1) return `Mint ${formatTokens(r.amount)} mgUSD`;
  if (r.action === 2) return `Unfreeze (freeze number ${r.amount})`;
  return `Make ${slotName(r.amount)}`;
}

/** Runs a MintGuard write: simulates it first, so a refusal shows before any wallet prompt. */
export function useGuardWrite() {
  const { address, chainId } = useAccount();
  const client = usePublicClient({ chainId: CHAIN_ID });
  const { writeContractAsync } = useWriteContract();
  const queryClient = useQueryClient();
  const [state, setState] = useState<TxState>({});
  async function run(label: string, functionName: string, args: readonly unknown[], before?: () => Promise<readonly unknown[]>) {
    if (!address || !client) return setState({ refusal: "Connect a wallet first." });
    const wrongNetwork = networkRefusal(chainId, CHAIN_ID);
    if (wrongNetwork) return setState({ refusal: wrongNetwork });
    try {
      setState({ pending: "Checking with the contract…" });
      const finalArgs = before ? await before() : args;
      const { request } = await client.simulateContract({ ...guard, functionName, args: finalArgs, account: address } as never);
      setState({ pending: "Confirm in your wallet…" });
      const hash = await writeContractAsync({ ...request, chainId: CHAIN_ID } as never);
      setState({ pending: "Waiting for the block…" });
      const receipt = await client.waitForTransactionReceipt({ hash });
      setState(receipt.status === "success" ? { done: { label, hash } } : { refusal: "The transaction was mined but reverted." });
      // Read the contract again at once, so a counted approval or a mint shows without waiting for the next poll.
      void queryClient.invalidateQueries();
    } catch (error) {
      setState({ refusal: refusalMessage(error) });
    }
  }
  return { state, run, address, client };
}


const SLOT_LABEL = ["the operator", "Officer 1", "Officer 2", "Officer 3"];

/** Field-level help for an address box: nothing while empty, the rule once something is typed. */
export function addressProblem(value: string): string | undefined {
  return value === "" || isAddress(value) ? undefined : "Enter a full 0x address (42 characters).";
}

function RoleChangeForm({ data }: { data: GuardData }) {
  const role = useGuardWrite();
  const [slot, setSlot] = useState("3");
  const [who, setWho] = useState("");
  const [review, setReview] = useState(false);
  const n = Number(slot);
  const current = n === 0 ? data.operator : data.officers[n - 1];
  const name = SLOT_LABEL[n];
  const problem = addressProblem(who);
  const wait = durationAdjective(data.delay);
  return (
    <div>
      <h3 className="font-serif text-xl font-medium">Ask for a role change</h3>
      <p className="mt-1 text-sm text-muted">Officers only. The new account needs a registered, possession-proven ML-DSA-87 key.</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-[12rem_1fr]">
        <div>
          <label className="label" htmlFor="role-slot">
            Replace
          </label>
          <select id="role-slot" className="input" value={slot} onChange={(e) => setSlot(e.target.value)}>
            <option value="0">Operator</option>
            <option value="1">Officer 1</option>
            <option value="2">Officer 2</option>
            <option value="3">Officer 3</option>
          </select>
        </div>
        <div className="min-w-0">
          <label className="label" htmlFor="role-who">
            With
          </label>
          <input id="role-who" className="input font-mono" placeholder="0x…" autoComplete="off" spellCheck={false} value={who} aria-invalid={!!problem} aria-describedby="role-who-help" onChange={(e) => setWho(e.target.value.trim())} />
          <p id="role-who-help" className={`mt-1.5 text-sm ${problem ? "text-danger" : "text-muted"}`}>
            {problem ?? <>Currently <AddressFull address={current} /></>}
          </p>
        </div>
      </div>
      <p className="mt-3 text-sm text-muted">
        After 2 approvals and a {wait} wait, {n === 0 ? "the new operator takes over" : `${name}'s earlier approvals stop counting`}.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-secondary" disabled={!isAddress(who) || !!role.state.pending} onClick={() => setReview(true)}>
          Review…
        </button>
        {!isAddress(who) && <span className="text-sm text-muted">Enter the new account's address to continue.</span>}
      </div>
      <TxNotice state={role.state} explorerTx={explorerTx} />
      <Sheet
        open={review}
        onClose={() => setReview(false)}
        title="Ask for a role change"
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setReview(false)}>
              Back
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setReview(false);
                role.run("Role change requested.", "requestRoleChange", [n, who]);
              }}
            >
              Ask for role change
            </button>
          </>
        }
      >
        <p>
          Replace {name} (<AddressFull address={current} link={false} />) with {isAddress(who) && <AddressFull address={who} link={false} />}? After 2 approvals and a {wait} wait,{" "}
          {n === 0 ? "the new account becomes the operator" : `${name}'s earlier approvals stop counting`}. Only you can cancel this request.
        </p>
      </Sheet>
    </div>
  );
}

function UnfreezeForm() {
  const unfreeze = useGuardWrite();
  const [account, setAccount] = useState("");
  const problem = addressProblem(account);
  return (
    <div>
      <h3 className="font-serif text-xl font-medium">Ask to unfreeze an account</h3>
      <p className="mt-1 text-sm text-muted">The operator or an officer can ask. It needs 2 officer approvals and no wait, and it answers this freeze only.</p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <label className="label" htmlFor="unfreeze-account">
            Account
          </label>
          <input id="unfreeze-account" className="input font-mono" placeholder="0x…" autoComplete="off" spellCheck={false} value={account} aria-invalid={!!problem} aria-describedby="unfreeze-help" onChange={(e) => setAccount(e.target.value.trim())} />
          <p id="unfreeze-help" className={`mt-1.5 text-sm ${problem ? "text-danger" : "text-muted"}`}>
            {problem ?? "Paste the frozen account's address."}
          </p>
        </div>
        <button type="button" className="btn btn-secondary sm:mt-6" disabled={!isAddress(account) || !!unfreeze.state.pending} onClick={() => unfreeze.run("Unfreeze requested: two officers must approve it.", "requestUnfreeze", [account])}>
          {unfreeze.state.pending ? "Asking…" : "Ask to unfreeze"}
        </button>
      </div>
      <TxNotice state={unfreeze.state} explorerTx={explorerTx} />
    </div>
  );
}

type Queue = "all" | "approvals" | "waiting" | "ready";

export function ApprovalsPage() {
  const [limit, setLimit] = useState(50);
  const { data, error, isLoading } = useGuard(limit);
  const { address } = useAccount();
  const now = useNow();
  const [params] = useSearchParams();
  const [queue, setQueue] = useState<Queue>("all");
  const linked = params.get("id");
  const linkedId = linked && /^\d+$/.test(linked) ? BigInt(linked) : undefined;

  useEffect(() => {
    if (linkedId === undefined || !data) return;
    document.getElementById(`request-${linkedId}`)?.scrollIntoView({ block: "start" });
  }, [linkedId, !!data]); // eslint-disable-line react-hooks/exhaustive-deps

  const header = (
    <div className="max-w-3xl">
      <span className="eyebrow">Officers</span>
      <h1 className="mt-3 font-serif text-4xl font-medium leading-tight sm:text-5xl">
        Officer <span className="italic">approvals</span>
      </h1>
      <p className="mt-4 text-ink-2 sm:text-[1.0625rem]">
        Any two of the three officers approve each mint, unfreeze and role change with their QoreX post-quantum (ML-DSA-87) key.
        {data && <> Mints and role changes then wait {durationWords(data.delay)}; anyone can run a request once it's ready, until it expires seven days later.</>}
      </p>
    </div>
  );

  if (isLoading)
    return (
      <section className="wrap py-10 sm:py-14">
        {header}
        <p className="mt-8 text-muted">Reading MintGuard…</p>
      </section>
    );
  if (error || !data)
    return (
      <section className="wrap py-10 sm:py-14">
        {header}
        <Notice kind="refusal">Couldn't read MintGuard from QoreChain testnet. Try again in a moment.</Notice>
      </section>
    );

  const me = address?.toLowerCase();
  const isOfficer = !!me && data.officers.some((o) => o.toLowerCase() === me);
  const pending = data.requests.filter((r) => isPending(r, now));
  const phaseOf = (r: RequestRow) => trackState(r, data.officers, data.delay, now).phase;
  const counts = {
    all: pending.length,
    approvals: pending.filter((r) => phaseOf(r) === "approvals" && !(isOfficer && r.approvers.some((a) => a.toLowerCase() === me))).length,
    waiting: pending.filter((r) => phaseOf(r) === "waiting").length,
    ready: pending.filter((r) => phaseOf(r) === "ready").length,
  };
  const shown = queue === "all" ? pending : pending.filter((r) => (queue === "approvals" ? phaseOf(r) === "approvals" && !(isOfficer && r.approvers.some((a) => a.toLowerCase() === me)) : phaseOf(r) === queue));
  const skew = Number(now) - Number(data.chainNow);
  const linkedRow = linkedId !== undefined ? data.requests.find((r) => r.id === linkedId) : undefined;
  const linkedGone = linkedId !== undefined && !pending.some((r) => r.id === linkedId);
  const goneWords: Record<string, string> = { ran: "it ran", cancelled: "it was cancelled", expired: "it expired", stale: "it is out of date" };

  const tabs: [Queue, string, React.ReactNode][] = [
    ["all", "All", null],
    ["approvals", isOfficer ? "Needs you" : "Needs approvals", <KeyRound key="k" aria-hidden="true" className="size-3.5" />],
    ["waiting", "Waiting", <Clock key="c" aria-hidden="true" className="size-3.5" />],
    ["ready", "Ready to run", <Play key="p" aria-hidden="true" className="size-3.5" />],
  ];

  return (
    <section className="wrap py-10 sm:py-14">
      {header}
      <div className="mt-8 grid gap-3 sm:grid-cols-3">
        {data.officers.map((o, i) => (
          <div key={o} className={`card p-4 ${me === o.toLowerCase() ? "border-ink" : ""}`}>
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <KeyRound aria-hidden="true" className="size-4" /> Officer {i + 1}
              {me === o.toLowerCase() && <span className="badge ml-auto bg-gold text-ink">you</span>}
            </p>
            <p className="mt-1">
              <AddressFull address={o} />
            </p>
          </div>
        ))}
      </div>
      {!qorexCanSignText() && <Notice kind="info">QoreX isn't available in this browser, so officers can't sign approvals here. Anyone can still read this page.</Notice>}
      {Math.abs(skew) > 120 && (
        <Notice kind="warning">
          This device's clock is {Math.abs(Math.round(skew / 60))} minutes {skew > 0 ? "ahead of" : "behind"} QoreChain's, so countdowns here can be wrong. MintGuard goes by the chain's clock.
        </Notice>
      )}
      {linkedGone && (
        <Notice kind="info">
          Request #{linkedId!.toString()} isn't waiting any more{linkedRow ? `: ${goneWords[phaseOf(linkedRow)] ?? "it can't run"}` : ""}. Its history is on the public page.
        </Notice>
      )}

      <div className="mt-10 flex flex-wrap items-end justify-between gap-4">
        <h2 className="font-serif text-3xl font-medium">Pending requests</h2>
        <div role="group" aria-label="Show" className="flex gap-2 overflow-x-auto">
          {tabs.map(([key, label, icon]) => (
            <button
              key={key}
              type="button"
              aria-pressed={queue === key}
              onClick={() => setQueue(key)}
              className={`badge min-h-9 border px-3 text-sm ${queue === key ? "border-ink bg-ink text-white" : "border-line-strong bg-white text-ink hover:border-ink"}`}
            >
              {icon}
              {label} <span className="num">({counts[key]})</span>
            </button>
          ))}
        </div>
      </div>
      {pending.length === 0 ? (
        <p className="card mt-5 p-6 text-muted">{data.truncated ? "None among the newest requests." : "Nothing is waiting."}</p>
      ) : shown.length === 0 ? (
        <p className="card mt-5 p-6 text-muted">None in this list right now.</p>
      ) : (
        <ul className="mt-5 grid gap-5 p-0">
          {shown.map((r) => (
            <RequestCard key={r.id.toString()} r={r} data={data} now={now} highlight={r.id === linkedId} />
          ))}
        </ul>
      )}
      {data.truncated && (
        <Notice kind="info">
          Showing the newest {data.requests.length} of {data.total.toString()} requests; older ones may still be waiting.{" "}
          <button type="button" className="link" onClick={() => setLimit(limit + 100)}>
            Show 100 more
          </button>
        </Notice>
      )}

      <details className="card group mt-10">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-5 sm:p-7">
          <span>
            <span className="eyebrow">Officer forms</span>
            <span className="mt-1 block font-serif text-2xl font-medium">Role changes and unfreezes</span>
          </span>
          <ChevronDown aria-hidden="true" className="size-5 shrink-0 transition-transform group-open:rotate-180" />
        </summary>
        <div className="grid gap-10 border-t border-line p-5 sm:p-7 lg:grid-cols-2">
          <RoleChangeForm data={data} />
          <UnfreezeForm />
        </div>
      </details>
      <p className="mt-6 text-sm text-muted">
        Cap left this period: <span className="num">{formatTokens(data.capLeft)}</span> of <span className="num">{formatTokens(data.periodCap)}</span> mgUSD, until {formatUtcTime(data.periodEnd)} UTC.
      </p>
    </section>
  );
}
