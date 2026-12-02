import { ArrowDown, ArrowUpRight, CircleCheck, KeyRound, ShieldCheck, Timer, UserCog } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { useReadContract } from "wagmi";

import { INCIDENT_SOURCES, SOURCE_URL } from "../../app/site.js";
import { CHAIN_ID, DEPLOY_BLOCK, DEPLOY_TX, MINT_GUARD_ADDRESS, TOKEN_ADDRESS, guardedTokenAbi } from "../../chain/generated/contracts.js";
import { nativeAddress } from "../../chain/address.js";
import { explorerTx } from "../../chain/rest.js";
import { AddressFull } from "../../ui/AddressFull.js";
import { CapBar } from "../../ui/CapBar.js";
import { Notice } from "../../ui/Notice.js";
import { formatTokens } from "../../ui/refusals.js";
import { durationWords } from "../../ui/words.js";
import { RequestCard } from "../officers/RequestCard.js";
import { isPending, useGuard, useNow } from "../officers/ApprovalsPage.js";
import { AttackChecks } from "./AttackChecks.js";
import { History } from "./History.js";

function SectionHead({ eyebrow, title, children }: { eyebrow: string; title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="max-w-2xl">
      <span className="eyebrow">{eyebrow}</span>
      <h2 className="mt-3 font-serif text-3xl font-medium leading-tight sm:text-[2.5rem]">{title}</h2>
      {children && <p className="mt-3 text-ink-2">{children}</p>}
    </div>
  );
}

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a className="link" href={href} target="_blank" rel="noreferrer">
      {children}
      <ArrowUpRight aria-hidden="true" className="ml-0.5 inline size-3.5" />
      <span className="sr-only-text"> (opens in a new tab)</span>
    </a>
  );
}

export function PublicPage() {
  const { data, error, dataUpdatedAt } = useGuard();
  const now = useNow();
  const { hash } = useLocation();
  const [runAll, setRunAll] = useState(0);
  const supply = useReadContract({ chainId: CHAIN_ID, address: TOKEN_ADDRESS, abi: guardedTokenAbi, functionName: "totalSupply", query: { refetchInterval: 10_000 } });
  const controller = useReadContract({ chainId: CHAIN_ID, address: TOKEN_ADDRESS, abi: guardedTokenAbi, functionName: "controller" });

  useEffect(() => {
    if (!hash) return;
    const el = document.getElementById(hash.slice(1));
    if (el) el.scrollIntoView({ block: "start" });
  }, [hash, !!data]); // eslint-disable-line react-hooks/exhaustive-deps

  const pending = data ? data.requests.filter((r) => isPending(r, now)) : [];
  const age = dataUpdatedAt ? Math.max(0, Number(now) - Math.floor(dataUpdatedAt / 1000)) : undefined;
  const capWord = data?.periodLength === 86_400n ? "today's" : "this period's";
  const delay = data ? durationWords(data.delay) : "…";

  const tryIt = () => {
    setRunAll((n) => n + 1);
    document.getElementById("try")?.scrollIntoView({ block: "start" });
  };

  return (
    <>
      {/* 1–5: live line, headline, the cap bar, three numbers, one primary action */}
      <section className="wrap pb-6 pt-8 sm:pt-11">
        <p className="num flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-ink-2" aria-live="off">
          {data ? (
            <>
              <span aria-hidden="true" className="inline-block size-2 rounded-full bg-ok" />
              <span>Live on QoreChain testnet</span>
              <span aria-hidden="true">·</span>
              <span>block {data.blockNumber.toLocaleString("en-US")}</span>
              <span aria-hidden="true">·</span>
              {age !== undefined && age > 30 ? <span className="text-pend">Last read {age} s ago</span> : <span>read {age ?? 0} s ago</span>}
            </>
          ) : error ? (
            <span className="text-danger">Couldn't read MintGuard from QoreChain testnet. Try again in a moment.</span>
          ) : (
            <span>Reading from QoreChain testnet…</span>
          )}
        </p>
        <h1 className="mt-4 max-w-4xl font-serif text-[2.375rem] font-medium leading-[1.06] tracking-tight sm:text-6xl lg:text-[3.75rem]">
          A stolen or mistyped issuer key can't mint more than <span className="italic">{capWord} cap.</span>
        </h1>
        <p className="mt-4 max-w-2xl text-[1.0625rem] leading-relaxed text-ink-2 sm:text-lg">
          Every mint needs two officers' post-quantum (ML-DSA-87) approvals, and even approved mints stop at the cap.
        </p>

        <div className="card mt-8 p-5 sm:px-8 sm:py-6">
          {error && !data ? (
            <Notice kind="refusal">Couldn't read the cap from QoreChain testnet. Retrying in 10 s.</Notice>
          ) : (
            <CapBar reads={data} now={now} size="lg" block={data?.blockNumber} />
          )}
        </div>

        <dl className="card mt-3 grid grid-cols-3 divide-x divide-line">
          {[
            ["Supply", supply.data !== undefined ? formatTokens(supply.data) : supply.error ? "couldn't be read" : "—", "mgUSD in circulation"],
            ["Pending", data ? pending.length.toString() : "—", pending.length === 1 ? "request waiting" : "requests waiting"],
            ["Officers", data ? data.officers.length.toString() : "—", "any 2 approve"],
          ].map(([k, v, note]) => (
            <div key={k} className="min-w-0 px-3 py-4 sm:px-7 sm:py-5">
              <dt className="eyebrow">{k}</dt>
              <dd className="num mt-1.5 font-serif text-2xl font-semibold [overflow-wrap:anywhere] sm:text-4xl">{v}</dd>
              <dd className="mt-1 text-xs text-muted sm:text-sm">{note}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
          <button type="button" className="btn btn-primary min-h-12 px-7 text-base" onClick={tryIt}>
            Try to break it
          </button>
          <a href="#how" className="link inline-flex items-center gap-1.5 self-start text-sm sm:self-auto">
            How it works <ArrowDown aria-hidden="true" className="size-4" />
          </a>
        </div>
      </section>

      {/* 6: why this exists */}
      <section className="wrap py-10 sm:py-14" aria-labelledby="why-title">
        <div className="rounded-panel border border-ink/10 bg-gold p-7 shadow-editorial sm:p-12">
          <span className="eyebrow text-ink">Why this exists</span>
          <p id="why-title" className="mt-4 max-w-3xl font-serif text-2xl font-medium leading-snug sm:text-[2.125rem]">
            In October 2025 a typo turned an intended $300 million PYUSD transfer into about <span className="italic">$300 trillion.</span>
          </p>
          <p className="mt-5 max-w-2xl text-ink-2">
            Issuer keys are classical, and their public keys are exposed. With MintGuard, that request is refused before anyone signs: no request can be larger than the cap, and every mint needs two officers' post-quantum approvals.
          </p>
          <p className="mt-4 text-sm text-ink-2">
            Sources:{" "}
            {INCIDENT_SOURCES.map((s, i) => (
              <span key={s.href}>
                {i > 0 && ", "}
                <ExternalLink href={s.href}>{s.label}</ExternalLink>
              </span>
            ))}
          </p>
        </div>
      </section>

      {/* 7: try to break it */}
      <section id="try" className="wrap scroll-mt-24 py-10 sm:py-14">
        <SectionHead eyebrow="Simulated against the live contract · nothing is sent" title={<>Try to <span className="italic">break it</span></>}>
          Each check asks QoreChain testnet what the contracts would do, from the roles' real addresses. No wallet is needed. Only the exact refusal the contract should give counts.
        </SectionHead>
        <AttackChecks data={data} now={now} runAll={runAll} />
      </section>

      {/* 8: how it works */}
      <section id="how" className="wrap scroll-mt-24 py-10 sm:py-14">
        <SectionHead eyebrow="How it works" title={<>Three steps, <span className="italic">every time</span></>} />
        <ol className="mt-8 grid gap-5 md:grid-cols-3">
          {[
            { icon: UserCog, title: "The operator asks", body: "The day-to-day key can ask for a mint or freeze an account. It can't mint: the token takes mints from MintGuard only." },
            { icon: KeyRound, title: "Two of three officers approve", body: "Each signs the exact request in QoreX with an ML-DSA-87 key. The chain checks the signature with its pqcVerify precompile." },
            { icon: Timer, title: "Wait, then anyone runs it", body: data ? `Mints wait ${delay}. A mint runs only if it fits the cap: ${formatTokens(data.periodCap)} mgUSD per ${durationWords(data.periodLength).replace(/^1 /, "")}.` : "Mints wait, then run only if they fit the cap." },
          ].map((s, i) => (
            <li key={s.title} className={`flex flex-col rounded-card border p-7 ${i === 0 ? "border-ink/10 bg-gold-tint" : "border-line bg-white"} shadow-editorial`}>
              <div className="flex items-baseline gap-3">
                <span className="font-serif text-4xl font-semibold italic">0{i + 1}</span>
                <s.icon aria-hidden="true" className="size-5 self-center" />
              </div>
              <h3 className="mt-4 text-[0.6875rem] font-bold uppercase tracking-[0.12em]">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">{s.body}</p>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-xs text-muted">Diagram · the wait and the cap are read live from the contract.</p>
      </section>

      {/* 9: live requests and history */}
      <section id="requests" className="wrap scroll-mt-24 py-10 sm:py-14">
        <SectionHead eyebrow="Live from the contract" title={<>Pending <span className="italic">requests</span></>} />
        {!data && !error && <p className="card mt-5 p-6 text-muted">Reading…</p>}
        {data && pending.length === 0 && <p className="card mt-5 p-6 text-muted">No requests are waiting.</p>}
        {data && pending.length > 0 && (
          <ul className="mt-5 grid gap-5 p-0">
            {pending.map((r) => (
              <RequestCard key={r.id.toString()} r={r} data={data} now={now} readOnly />
            ))}
          </ul>
        )}
      </section>
      <section id="history" className="wrap scroll-mt-24 py-10 sm:py-14">
        <SectionHead eyebrow="Every request, newest first" title={<>Recent <span className="italic">activity</span></>}>
          One row per request. Open a row for every event, with its time, block and transaction.
        </SectionHead>
        <History data={data} />
      </section>

      {/* 10: proof */}
      <section id="proof" className="wrap scroll-mt-24 py-10 sm:py-14">
        <SectionHead eyebrow="Check it yourself" title={<>The <span className="italic">proof</span></>}>
          Everything on this page is read from these contracts on QoreChain testnet (chain {CHAIN_ID}).
        </SectionHead>
        <dl className="card mt-8 divide-y divide-line">
          {[
            [
              "MintGuard",
              <>
                <AddressFull address={MINT_GUARD_ADDRESS} />
                <span className="mt-1 block break-all font-mono text-xs text-muted">{nativeAddress(MINT_GUARD_ADDRESS)}</span>
              </>,
            ],
            [
              "mgUSD token",
              <>
                <AddressFull address={TOKEN_ADDRESS} />
                <span className="mt-1 block break-all font-mono text-xs text-muted">{nativeAddress(TOKEN_ADDRESS)}</span>
              </>,
            ],
            [
              "Deployed",
              <>
                block {DEPLOY_BLOCK.toLocaleString("en-US")} · <ExternalLink href={explorerTx(DEPLOY_TX)}>deploy transaction</ExternalLink>
              </>,
            ],
            [
              "Who can mint",
              controller.data ? (
                controller.data.toLowerCase() === MINT_GUARD_ADDRESS.toLowerCase() ? (
                  <span className="flex items-start gap-1.5 text-ok">
                    <CircleCheck aria-hidden="true" className="mt-1 size-4 shrink-0" />
                    <span>The token's controller is MintGuard, fixed when it was deployed: no other key can mint (read live).</span>
                  </span>
                ) : (
                  <span className="text-danger">The token's controller is not MintGuard ({controller.data}).</span>
                )
              ) : (
                <span className="text-muted">Reading the token's controller…</span>
              ),
            ],
            ["Operator", data ? <AddressFull address={data.operator} /> : "…"],
            [
              "Officer keys",
              data ? (
                <>
                  <ul className="grid gap-3">
                    {data.officers.map((o, i) => (
                      <li key={o}>
                        <span className="mr-2 font-semibold">Officer {i + 1}</span>{" "}<AddressFull address={o} />
                        <span className="mt-0.5 block break-all font-mono text-xs text-muted">key hash {data.keyHashes[i]}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-sm text-muted">Each key hash is the hash of that officer's ML-DSA-87 public key, pinned in MintGuard and checked with the pqcKeyStatus precompile (0x…0a02). Every approval is verified with pqcVerify (0x…0a01).</p>
                </>
              ) : (
                "…"
              ),
            ],
            [
              "Audit",
              SOURCE_URL ? <ExternalLink href={`${SOURCE_URL}/blob/main/docs/AUDIT.md`}>docs/AUDIT.md</ExternalLink> : <span>docs/AUDIT.md in the source repository</span>,
            ],
          ].map(([k, v]) => (
            <div key={k as string} className="grid gap-1.5 px-5 py-5 sm:grid-cols-[10rem_1fr] sm:gap-6 sm:px-8">
              <dt className="label mb-0 pt-0.5">{k}</dt>
              <dd className="min-w-0 text-sm [overflow-wrap:anywhere]">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* 11: the end */}
      <section className="wrap py-10 sm:py-14">
        <div className="card flex flex-col gap-4 p-7 sm:flex-row sm:items-center sm:justify-between sm:p-10">
          <div>
            <p className="flex items-center gap-2 font-serif text-2xl font-medium sm:text-3xl">
              <ShieldCheck aria-hidden="true" className="size-6" /> Run it yourself in <span className="italic">five minutes</span>
            </p>
            <p className="mt-2 text-sm text-ink-2">
              <code className="rounded bg-paper-2 px-1.5 py-0.5 font-mono text-[0.8125rem]">pnpm install && pnpm test && pnpm dev</code> — the web app needs no keys, and reads the same testnet contracts.
            </p>
          </div>
          {SOURCE_URL && (
            <a className="btn btn-secondary" href={`${SOURCE_URL}#run-it-locally`} target="_blank" rel="noreferrer">
              Open the README <ArrowUpRight aria-hidden="true" className="size-4" />
            </a>
          )}
        </div>
      </section>
    </>
  );
}
