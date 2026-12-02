import { LoaderCircle, OctagonX, Play, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { toHex, type Address } from "viem";
import { usePublicClient } from "wagmi";

import { CHAIN_ID, MINT_GUARD_ADDRESS, TOKEN_ADDRESS, guardedTokenAbi } from "../../chain/generated/contracts.js";
import { CapBar } from "../../ui/CapBar.js";
import { shortAddress } from "../../ui/AddressFull.js";
import { guard, type GuardData } from "../officers/ApprovalsPage.js";
import { ACCEPTED, FORGED_SIGNATURE_BYTES, HUGE_AMOUNT, judgeCheck, pickForgeTarget, type CheckAnswer, type CheckId } from "./attackChecks.js";

type Result = { state: "idle" } | { state: "running" } | { state: "done"; answer: CheckAnswer };

const CARDS: { id: CheckId; title: string; body: string; proof: string }[] = [
  { id: "direct", title: "The operator mints directly", body: "The operator's key calls the token's own mint function, skipping the officers.", proof: `GuardedToken ${shortAddress(TOKEN_ADDRESS)}` },
  { id: "huge", title: "Ask for 300 trillion", body: "The operator asks MintGuard to mint 300,000,000,000,000 mgUSD — the size of the October 2025 mistake.", proof: `MintGuard ${shortAddress(MINT_GUARD_ADDRESS)}` },
  { id: "forged", title: "Forge an officer's approval", body: "An officer's account sends an approval signed with a made-up 4,627-byte post-quantum signature.", proof: "checked by pqcVerify at 0x…0a01" },
];

/**
 * "Try to break it": three attacks simulated with `eth_call` against the live contracts, from the roles' real
 * addresses. No wallet is needed and nothing is sent.
 */
export function AttackChecks({ data, now, runAll }: { data: GuardData | undefined; now: bigint; runAll: number }) {
  const client = usePublicClient({ chainId: CHAIN_ID });
  const [results, setResults] = useState<Record<CheckId, Result>>({ direct: { state: "idle" }, huge: { state: "idle" }, forged: { state: "idle" } });
  const forgeTarget = data ? pickForgeTarget(data.requests, data.officers, data.chainNow) : undefined;

  async function run(id: CheckId) {
    if (!client || !data) return;
    setResults((r) => ({ ...r, [id]: { state: "running" } }));
    const operator = data.operator as Address;
    try {
      if (id === "direct") {
        await client.simulateContract({ address: TOKEN_ADDRESS, abi: guardedTokenAbi, functionName: "mint", args: [operator, 1n], account: operator });
      } else if (id === "huge") {
        await client.simulateContract({ ...guard, functionName: "requestMint", args: [operator, HUGE_AMOUNT, ""], account: operator } as never);
      } else {
        if (!forgeTarget) return setResults((r) => ({ ...r, forged: { state: "idle" } }));
        const signature = toHex(crypto.getRandomValues(new Uint8Array(FORGED_SIGNATURE_BYTES)));
        const nonce = BigInt(Date.now()) * 1000n;
        await client.simulateContract({ ...guard, functionName: "approve", args: [forgeTarget.id, nonce, signature], account: forgeTarget.officer as Address } as never);
      }
      setResults((r) => ({ ...r, [id]: { state: "done", answer: { refused: false, message: ACCEPTED } } }));
    } catch (error) {
      setResults((r) => ({ ...r, [id]: { state: "done", answer: judgeCheck(id, error) } }));
    }
  }

  useEffect(() => {
    if (runAll > 0 && data) {
      void run("direct");
      void run("huge");
      if (forgeTarget) void run("forged");
    }
  }, [runAll]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="mt-8 grid gap-5 lg:grid-cols-3">
      {CARDS.map((c, i) => {
        const res = results[c.id];
        const blocked = c.id === "forged" && data && !forgeTarget;
        return (
          <article key={c.id} className="card flex flex-col p-6 sm:p-7">
            <div className="flex items-baseline gap-3">
              <span className="font-serif text-3xl font-semibold italic">0{i + 1}</span>
              <h3 className="text-[0.6875rem] font-bold uppercase tracking-[0.12em]">{c.title}</h3>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-muted">{c.body}</p>
            {c.id === "forged" && forgeTarget && <p className="mt-2 text-xs text-muted">Uses request #{forgeTarget.id.toString()} and Officer {data!.officers.indexOf(forgeTarget.officer as Address) + 1}'s address.</p>}
            <div className="mt-auto pt-5">
              <button type="button" className="btn btn-secondary w-full" disabled={!data || res.state === "running" || !!blocked} onClick={() => void run(c.id)}>
                {res.state === "running" ? (
                  <>
                    <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> Checking…
                  </>
                ) : (
                  <>
                    <Play aria-hidden="true" className="size-4" /> {res.state === "done" ? "Run again" : "Run check"}
                  </>
                )}
              </button>
              {blocked && <p className="mt-2 text-sm text-muted">Needs a pending request — none right now.</p>}
            </div>
            <div aria-live="polite">
              {res.state === "done" && (
                <div className={`mt-4 rounded-control border px-4 py-3 text-sm ${res.answer.refused ? "border-danger bg-danger-tint" : "border-warn bg-warn-tint"}`}>
                  <p className="flex items-start gap-2 font-semibold">
                    {res.answer.refused ? <OctagonX aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-danger" /> : <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warn" />}
                    <span>
                      {res.answer.refused ? (c.id === "direct" ? "Refused by the token. " : "Refused. ") : ""}
                      {res.answer.message}
                    </span>
                  </p>
                  {res.answer.refused && (
                    <p className="mt-1.5 pl-6 font-mono text-xs text-ink-2 [overflow-wrap:anywhere]">
                      contract error {res.answer.errorName} · {c.proof}
                    </p>
                  )}
                  {c.id === "huge" && res.answer.refused && data && (
                    <div className="mt-3 rounded-md bg-white px-3 py-2">
                      <CapBar reads={data} now={now} proposed={HUGE_AMOUNT} size="sm" />
                    </div>
                  )}
                </div>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
