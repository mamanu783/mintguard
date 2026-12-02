import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Copy, ShieldCheck, Snowflake, TriangleAlert, UserCog } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { isAddress, parseUnits } from "viem";
import { useReadContract } from "wagmi";

import { DEMO_SENTENCE } from "../../app/site.js";
import { CHAIN_ID, MINT_GUARD_ADDRESS, TOKEN_ADDRESS, guardedTokenAbi } from "../../chain/generated/contracts.js";
import { explorerTx, readWindow } from "../../chain/rest.js";
import { AddressFull } from "../../ui/AddressFull.js";
import { CapBar } from "../../ui/CapBar.js";
import { Notice, TxNotice } from "../../ui/Notice.js";
import { Sheet } from "../../ui/Sheet.js";
import { MESSAGES, OTHER, formatTokens, formatUtcTime } from "../../ui/refusals.js";
import { durationAdjective, durationWords, referenceProblem, wholeNumberInWords } from "../../ui/words.js";
import { RequestCard } from "../officers/RequestCard.js";
import { addressProblem, isPending, useGuard, useGuardWrite, useNow, type GuardData } from "../officers/ApprovalsPage.js";
import { judgeWindowTargets } from "./windowScope.js";

const MAX_UINT256 = 2n ** 256n - 1n;
const UNIT = 10n ** 18n;

export function parseTokens(value: string): bigint | undefined {
  try {
    if (!/^\d{1,40}(\.\d{1,18})?$/.test(value)) return undefined;
    const units = parseUnits(value, 18);
    return units <= MAX_UINT256 ? units : undefined;
  } catch {
    return undefined;
  }
}

function WindowStatus({ address }: { address: string }) {
  const { data, error } = useQuery({ queryKey: ["window", address], queryFn: () => readWindow(address), refetchInterval: 15_000 });
  if (error) return <Notice kind="refusal">Couldn't read your EVM window, so it can't be checked against MintGuard. Try again in a moment.</Notice>;
  if (!data) return <p className="mt-3 text-sm text-muted">Reading your EVM window…</p>;
  if (!data.found || !data.live) return <p className="mt-3 text-sm text-muted">EVM window: none open. QoreX opens one for each transaction you approve.</p>;
  const targets = data.allowedTargets.length ? data.allowedTargets.join(", ") : "any contract";
  const verdict = judgeWindowTargets(data.allowedTargets, MINT_GUARD_ADDRESS);
  return (
    <>
      <p className="mt-3 text-sm text-ink-2 [overflow-wrap:anywhere]">
        EVM window: {data.remainingTxs.toString()} transactions and {data.remainingValue.toString()} uqor left for {data.remainingBlocks.toString()} blocks; it admits: {targets}.
      </p>
      <Notice kind={verdict.ok ? "success" : "refusal"}>{verdict.message}</Notice>
    </>
  );
}

/** Copies the officers' deep link for a request. */
function CopyLink({ id }: { id: bigint }) {
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/approvals?id=${id}`;
  return (
    <span className="inline-flex flex-wrap items-center gap-3">
      <button
        type="button"
        className="btn btn-secondary min-h-9 px-3 py-1.5"
        onClick={() => {
          void navigator.clipboard?.writeText(url).then(() => setCopied(true));
        }}
      >
        <Copy aria-hidden="true" className="size-4" /> {copied ? "Link copied" : "Copy link for officers"}
      </button>
      <Link className="link text-sm" to={`/approvals?id=${id}`}>
        Open request #{id.toString()}
      </Link>
    </span>
  );
}

function MintForm({ data, now, isOperator, connected }: { data: GuardData | undefined; now: bigint; isOperator: boolean; connected: boolean }) {
  const mint = useGuardWrite();
  const { openConnectModal } = useConnectModal();
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [ref, setRef] = useState("");
  const [review, setReview] = useState(false);
  const units = parseTokens(amount);
  const toProblem = addressProblem(to);
  const amountProblem = amount !== "" && units === undefined ? "Enter an amount in mgUSD, such as 120000 or 120000.5." : units === 0n ? OTHER.ZeroAmount : undefined;
  const refProblem = referenceProblem(ref, { RefTooLong: OTHER.RefTooLong, RefNotPlain: OTHER.RefNotPlain });
  const overWholeCap = !!data && units !== undefined && units > data.periodCap;
  const overLeft = !!data && units !== undefined && !overWholeCap && units > data.capLeft;
  const words = units !== undefined && units > 0n ? wholeNumberInWords(units / UNIT) : undefined;
  const ready = isAddress(to) && units !== undefined && units > 0n && !refProblem && !overWholeCap;
  const bytes = new TextEncoder().encode(ref).length;
  const overCapText = data ? MESSAGES.overCap.replace("{left}", formatTokens(data.capLeft)).replace("{time}", formatUtcTime(data.periodEnd)) : "";
  const wait = data ? durationWords(data.delay) : "the waiting period";
  const waitAdj = data ? durationAdjective(data.delay) : "short";
  const newest = mint.state.done && data ? data.requests.find((r) => r.action === 1 && r.to.toLowerCase() === to.toLowerCase() && r.amount === units) : undefined;

  const why = !connected ? undefined : !isAddress(to) ? "Enter the recipient's full address." : units === undefined || units === 0n ? "Enter an amount above zero." : refProblem ? "Fix the reference." : overWholeCap ? "A request over the whole cap is refused." : undefined;

  return (
    <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
      <div className="card p-5 sm:p-7">
        <h2 className="font-serif text-3xl font-medium">Request a mint</h2>
        <p className="mt-1 text-sm text-muted">Only the operator can request mints. Anyone can see how a request would fit the cap.</p>
        <div className="mt-6 grid gap-5">
          <div>
            <label className="label" htmlFor="mint-to">
              Recipient
            </label>
            <input id="mint-to" className="input font-mono" placeholder="0x…" autoComplete="off" spellCheck={false} value={to} aria-invalid={!!toProblem} aria-describedby="mint-to-help" onChange={(e) => setTo(e.target.value.trim())} />
            {toProblem ? (
              <p id="mint-to-help" className="mt-1.5 text-sm text-danger">{toProblem}</p>
            ) : isAddress(to) ? (
              <p id="mint-to-help" className="mt-1.5 text-sm text-muted">
                <AddressFull address={to} />
              </p>
            ) : null}
          </div>
          <div>
            <label className="label" htmlFor="mint-amount">
              Amount (mgUSD)
            </label>
            <input id="mint-amount" className="input num" inputMode="decimal" placeholder="120000" autoComplete="off" value={amount} aria-invalid={!!amountProblem || overWholeCap} aria-describedby="mint-amount-help" onChange={(e) => setAmount(e.target.value.trim().replace(/,/g, ""))} />
            <p id="mint-amount-help" className={`mt-1.5 text-sm ${amountProblem || overWholeCap ? "text-danger" : overLeft ? "text-pend" : "text-muted"}`}>
              {amountProblem ??
                (overWholeCap
                  ? overCapText
                  : overLeft
                    ? `Doesn't fit now; it can still be asked for and will fit after ${formatUtcTime(data!.periodEnd)} UTC.`
                    : units !== undefined && units > 0n
                      ? <>{formatTokens(units)} mgUSD{words ? <> — {words}</> : null}</>
                      : "Whole tokens; up to 18 decimal places.")}
            </p>
          </div>
          <div>
            <div className="flex items-baseline justify-between">
              <label className="label" htmlFor="mint-ref">
                Reference
              </label>
              <span className={`num text-xs ${bytes > 64 ? "text-danger" : "text-muted"}`}>{bytes}/64</span>
            </div>
            <input id="mint-ref" className="input" placeholder="reserve report #12" autoComplete="off" value={ref} aria-invalid={!!refProblem} aria-describedby="mint-ref-help" onChange={(e) => setRef(e.target.value)} />
            <p id="mint-ref-help" className={`mt-1.5 text-sm ${refProblem ? "text-danger" : "text-muted"}`}>
              {refProblem ?? "The reserve report this mint is backed by. Plain letters, digits, spaces and punctuation."}
            </p>
          </div>
        </div>
        <p className="mt-6 rounded-control bg-paper px-4 py-3 text-sm text-ink-2">Needs 2 of 3 officer approvals, then a {waitAdj} wait.</p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
          {why && <p className="text-sm text-muted sm:mr-auto">{why}</p>}
          {connected ? (
            <button type="button" className="btn btn-primary w-full sm:w-auto" disabled={!ready || !!mint.state.pending} onClick={() => setReview(true)}>
              {mint.state.pending ? "Requesting…" : "Review request"} <ArrowRight aria-hidden="true" className="size-4" />
            </button>
          ) : (
            <button type="button" className="btn btn-primary w-full sm:w-auto" onClick={() => openConnectModal?.()}>
              Connect to request
            </button>
          )}
        </div>
        {connected && !isOperator && data && <Notice kind="info">The connected account isn't the operator, so MintGuard will refuse these requests.</Notice>}
        <TxNotice state={mint.state} explorerTx={explorerTx} />
        {newest && <CopyLink id={newest.id} />}
      </div>
      <div className="lg:sticky lg:top-28 lg:self-start">
        <div className="card p-5 sm:p-7">
          <CapBar reads={data} now={now} proposed={units} size="md" keepOverflowRoom />
          <p className="mt-4 border-t border-line pt-4 text-sm text-muted">
            {overWholeCap ? (
              <span className="flex items-start gap-1.5 text-danger">
                <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                {overCapText}
              </span>
            ) : (
              "Fits now; checked again when it runs."
            )}
          </p>
        </div>
      </div>
      <Sheet
        open={review}
        onClose={() => setReview(false)}
        title="Review mint request"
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
                mint.run("Mint requested: two officers must approve it.", "requestMint", [to, units, ref]);
              }}
            >
              Request mint
            </button>
          </>
        }
      >
        {ready && data && units !== undefined && (
          <>
            <p className="num">
              Mint <strong>{formatTokens(units)} mgUSD</strong>
              {words && <> ({words})</>} to <AddressFull address={to} link={false} />.{ref && <> Reference: “{ref}”.</>} It needs 2 of 3 officer approvals and then waits {wait}.{" "}
              {units <= data.capLeft
                ? `It fits the cap now: ${formatTokens(data.capLeft - units)} mgUSD left until ${formatUtcTime(data.periodEnd)} UTC.`
                : `It doesn't fit the cap now: ${formatTokens(data.capLeft)} mgUSD are left until ${formatUtcTime(data.periodEnd)} UTC.`}
            </p>
            <div className="mt-5 rounded-control bg-paper px-4 py-3">
              <CapBar reads={data} now={now} proposed={units} size="sm" />
            </div>
            <p className="mt-4 flex items-start gap-2 text-muted">
              <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" /> The contract checks this request before your wallet opens; a refusal shows here, not in the wallet.
            </p>
          </>
        )}
      </Sheet>
    </div>
  );
}

function FreezeForms() {
  const freeze = useGuardWrite();
  const unfreeze = useGuardWrite();
  const [target, setTarget] = useState("");
  const [confirm, setConfirm] = useState(false);
  const problem = addressProblem(target);
  const valid = isAddress(target);
  const balance = useReadContract({ chainId: CHAIN_ID, address: TOKEN_ADDRESS, abi: guardedTokenAbi, functionName: "balanceOf", args: valid ? [target] : undefined, query: { enabled: valid } });
  const frozen = useReadContract({ chainId: CHAIN_ID, address: TOKEN_ADDRESS, abi: guardedTokenAbi, functionName: "frozen", args: valid ? [target] : undefined, query: { enabled: valid } });
  return (
    <div className="card p-5 sm:p-7">
      <h2 className="flex items-center gap-2 font-serif text-3xl font-medium">
        <Snowflake aria-hidden="true" className="size-6" /> Freeze an account
      </h2>
      <p className="mt-1 text-sm text-muted">Freezing is instant. Only two officers can approve an unfreeze.</p>
      <div className="mt-6">
        <label className="label" htmlFor="freeze-target">
          Account
        </label>
        <input id="freeze-target" className="input font-mono" placeholder="0x…" autoComplete="off" spellCheck={false} value={target} aria-invalid={!!problem} aria-describedby="freeze-help" onChange={(e) => setTarget(e.target.value.trim())} />
        <p id="freeze-help" className={`mt-1.5 text-sm ${problem ? "text-danger" : "text-muted"}`}>
          {problem ??
            (valid ? (
              <>
                {frozen.data === true ? "Frozen now." : frozen.data === false ? "Not frozen." : "Reading…"} Balance {balance.data !== undefined ? `${formatTokens(balance.data)} mgUSD` : "…"}
              </>
            ) : (
              "Paste the account's full address."
            ))}
        </p>
      </div>
      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <button type="button" className="btn btn-danger-outline" disabled={!valid || !!freeze.state.pending} onClick={() => setConfirm(true)}>
          <Snowflake aria-hidden="true" className="size-4" /> Freeze…
        </button>
        <button type="button" className="btn btn-secondary" disabled={!valid || !!unfreeze.state.pending} onClick={() => unfreeze.run("Unfreeze requested: two officers must approve it.", "requestUnfreeze", [target])}>
          Ask to unfreeze
        </button>
        {!valid && <p className="self-center text-sm text-muted">Enter an address to freeze it or ask to unfreeze it.</p>}
      </div>
      <TxNotice state={freeze.state} explorerTx={explorerTx} />
      <TxNotice state={unfreeze.state} explorerTx={explorerTx} />
      <Sheet
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Freeze account"
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirm(false)}>
              Back
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                setConfirm(false);
                freeze.run("Frozen.", "freeze", [target]);
              }}
            >
              Freeze account
            </button>
          </>
        }
      >
        {valid && (
          <p>
            Freeze <AddressFull address={target} link={false} />? It can't send or receive mgUSD until two officers approve an unfreeze. Freezing is instant.
            {balance.data !== undefined && <> Its balance now: {formatTokens(balance.data)} mgUSD.</>}
          </p>
        )}
      </Sheet>
    </div>
  );
}

export function OperatorConsole() {
  const { data } = useGuard();
  const now = useNow();
  const probe = useGuardWrite();
  const address = probe.address;
  const isOperator = !!address && !!data && data.operator.toLowerCase() === address.toLowerCase();
  const mine = data ? data.requests.filter((r) => isPending(r, now) && r.requester.toLowerCase() === data.operator.toLowerCase()) : [];

  return (
    <section className="wrap py-10 sm:py-14">
      <div className="max-w-3xl">
        <span className="eyebrow">Operator</span>
        <h1 className="mt-3 font-serif text-4xl font-medium leading-tight sm:text-5xl">
          Operator <span className="italic">console</span>
        </h1>
        <p className="mt-4 text-ink-2 sm:text-[1.0625rem]">The operator is the day-to-day key. It can ask for mints and freeze an account at once, but it can't mint, unfreeze or change roles on its own.</p>
      </div>
      <Notice kind="demo">{DEMO_SENTENCE}</Notice>
      <div className="card mt-6 p-5 sm:p-6">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <UserCog aria-hidden="true" className="size-4" />
          <span className="font-semibold">{isOperator ? "You are the operator" : "Operator"}</span>
          {data ? <AddressFull address={data.operator} /> : <span className="text-muted">Reading…</span>}
        </p>
        {address && <WindowStatus address={address} />}
      </div>
      <div className="mt-6">
        <MintForm data={data} now={now} isOperator={isOperator} connected={!!address} />
      </div>
      <div className="mt-6">
        <FreezeForms />
      </div>
      <div className="mt-12">
        <h2 className="font-serif text-3xl font-medium">Waiting requests from the operator</h2>
        {data && mine.length === 0 && <p className="card mt-5 p-6 text-muted">No requests are waiting.</p>}
        {data && mine.length > 0 && (
          <ul className="mt-5 grid gap-5 p-0">
            {mine.map((r) => (
              <RequestCard key={r.id.toString()} r={r} data={data} now={now} />
            ))}
          </ul>
        )}
        <p className="mt-6 text-sm text-muted">
          Want to see the guard refuse a direct mint or a 300 trillion request?{" "}
          <Link className="link" to="/#try">
            Try to break it on the public page
          </Link>
          .
        </p>
      </div>
    </section>
  );
}
