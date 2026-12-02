import { CalendarClock, Info } from "lucide-react";
import { useState } from "react";

import { CHAIN_ID, MINT_GUARD_ADDRESS } from "../../chain/generated/contracts.js";
import { QorexError } from "../../chain/qorexErrors.js";
import { signApprovalText } from "../../chain/qorex.js";
import { explorerTx } from "../../chain/rest.js";
import { AddressFull, shortAddress } from "../../ui/AddressFull.js";
import { ApprovalTrack } from "../../ui/ApprovalTrack.js";
import { CapBar } from "../../ui/CapBar.js";
import { TxNotice } from "../../ui/Notice.js";
import { Sheet } from "../../ui/Sheet.js";
import { formatTokens, formatUtcDate, formatUtcTime } from "../../ui/refusals.js";
import { trackState } from "../../ui/trackSteps.js";
import { roleName } from "../../ui/words.js";
import { buildApprovalText } from "./approvalText.js";
import { describe, guard, useGuardWrite, type GuardData, type RequestRow } from "./ApprovalsPage.js";
import { SigningReview, TEXT_MISMATCH } from "./SigningReview.js";

const QOREX_CHAIN = "qorechain-diana";

const KIND = ["", "Mint", "Unfreeze", "Role change"];

/** The request's title line: what it does, large, and to whom. */
function Title({ r }: { r: RequestRow }) {
  return (
    <>
      <h3 className="font-serif text-2xl font-medium leading-snug">{describe(r)}</h3>
      <p className="mt-1 text-sm">
        <span className="text-muted">{r.action === 1 ? "to " : r.action === 2 ? "account " : "new holder "}</span>
        <AddressFull address={r.to} />
      </p>
    </>
  );
}

/** The mint drawn on this period's cap: "fits the cap now", never "will fit" — the cap is checked again when it runs. */
function MiniCap({ r, data, now }: { r: RequestRow; data: GuardData; now: bigint }) {
  const fits = r.amount <= data.capLeft;
  return (
    <div className="mt-4 rounded-control bg-paper px-4 py-3">
      <CapBar
        reads={data}
        now={now}
        proposed={r.amount}
        size="sm"
        caption={
          fits ? (
            <>Fits the cap now: {formatTokens(data.capLeft - r.amount)} mgUSD left after it (checked again when it runs).</>
          ) : (
            <span className="text-danger">Doesn't fit the cap now: {formatTokens(data.capLeft)} mgUSD are left until {formatUtcTime(data.periodEnd)} UTC.</span>
          )
        }
      />
    </div>
  );
}

/** One request: what it does, its approval track, its place on the cap, and the one thing the viewer can do next. */
export function RequestCard({ r, data, now, readOnly = false, highlight = false }: { r: RequestRow; data: GuardData; now: bigint; readOnly?: boolean; highlight?: boolean }) {
  const { state, run, address, client } = useGuardWrite();
  const [reviewing, setReviewing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const me = address?.toLowerCase();
  const isOfficer = !!me && data.officers.some((o) => o.toLowerCase() === me);
  const isOperator = !!me && data.operator.toLowerCase() === me;
  const canCancel = r.action === 3 ? !!me && r.requester.toLowerCase() === me : isOfficer || isOperator;
  const approvedByMe = !!me && r.approvers.some((a) => a.toLowerCase() === me);
  const t = trackState(r, data.officers, data.delay, now);
  const live = t.phase === "approvals" || t.phase === "waiting" || t.phase === "ready";

  const approve = (nonce: bigint) => {
    setReviewing(false);
    run(`Approved request ${r.id}. Your ML-DSA-87 approval was verified on chain.`, "approve", [], async () => {
      const text = buildApprovalText({
        controller: MINT_GUARD_ADDRESS, chainId: CHAIN_ID, signer: address!, requestId: r.id, action: r.action, to: r.to, amount: r.amount, expiresAt: r.expiresAt, nonce,
      });
      const onChain = await client!.readContract({ ...guard, functionName: "approvalText", args: [r.id, address!, nonce] });
      if (onChain !== text) throw new QorexError(TEXT_MISMATCH);
      const signed = await signApprovalText({ chainId: QOREX_CHAIN, signer: address!, text });
      return [r.id, nonce, signed.pqSignatureHex];
    });
  };

  let next: React.ReactNode = null;
  if (!readOnly && live) {
    if (t.phase === "ready") {
      next = (
        <button type="button" className="btn btn-primary w-full sm:w-auto" disabled={!!state.pending} onClick={() => run(`Request ${r.id} ran.`, "execute", [r.id])}>
          {state.pending ? "Running…" : `Run request #${r.id}`}
        </button>
      );
    } else if (approvedByMe) {
      next = <p className="text-sm font-semibold text-ok">You approved</p>;
    } else if (!address) {
      next = <p className="text-sm text-muted">Connect an officer's QoreX account to approve.</p>;
    } else if (!isOfficer) {
      next = <p className="text-sm text-muted">Only an officer can do that.</p>;
    } else {
      next = (
        <button type="button" className="btn btn-primary w-full sm:w-auto" disabled={!!state.pending} onClick={() => setReviewing(true)}>
          {state.pending ? "Approving…" : "Review and sign"}
        </button>
      );
    }
  }

  return (
    <li id={`request-${r.id}`} className={`card list-none scroll-mt-28 p-5 sm:p-7 ${highlight ? "outline-2 outline-offset-4 outline-ink" : ""}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-serif text-lg italic text-muted">#{r.id.toString()}</span>
        <span className="badge bg-paper-2 text-ink">{KIND[r.action]}</span>
      </div>
      <div className="mt-2">
        <Title r={r} />
      </div>
      <p className="mt-2 text-sm text-muted">
        {r.ref && (
          <>
            Reference: <span className="text-ink">“{r.ref}”</span> ·{" "}
          </>
        )}
        asked by {roleName(r.requester, data.operator, data.officers, shortAddress)} · {formatUtcDate(r.createdAt)} {formatUtcTime(r.createdAt)} UTC
      </p>
      <div className="mt-5">
        <ApprovalTrack r={r} id={r.id} officers={data.officers} delay={data.delay} now={now} me={address} />
      </div>
      {r.action === 1 && live && <MiniCap r={r} data={data} now={now} />}
      {live && (
        <p className="mt-3 flex items-center gap-1.5 text-sm text-muted">
          <CalendarClock aria-hidden="true" className="size-4" />
          Expires {formatUtcDate(r.expiresAt)} {formatUtcTime(r.expiresAt)} UTC if it hasn't run
        </p>
      )}
      {!readOnly && (next || (canCancel && live)) && (
        <div className="mt-5 flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-end">
          {canCancel && live && (
            <button type="button" className="btn btn-danger-outline w-full sm:w-auto" disabled={!!state.pending} onClick={() => setCancelling(true)}>
              Cancel…
            </button>
          )}
          {next}
        </div>
      )}
      <TxNotice state={state} explorerTx={explorerTx} />
      {readOnly && live && t.phase !== "ready" && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
          <Info aria-hidden="true" className="size-3.5" /> Officers approve on the Officers page with their QoreX key.
        </p>
      )}
      {!readOnly && address && (
        <>
          <SigningReview open={reviewing} onClose={() => setReviewing(false)} r={r} signer={address} onSign={approve} />
          <Sheet
            open={cancelling}
            onClose={() => setCancelling(false)}
            title={`Cancel request #${r.id}`}
            actions={
              <>
                <button type="button" className="btn btn-secondary" onClick={() => setCancelling(false)}>
                  Back
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => {
                    setCancelling(false);
                    run(`Request ${r.id} cancelled.`, "cancel", [r.id]);
                  }}
                >
                  Cancel request
                </button>
              </>
            }
          >
            <p>
              Cancel request #{r.id.toString()} ({describe(r)})? A cancelled request can't run or be approved again; it would have to be asked for again.
            </p>
          </Sheet>
        </>
      )}
    </li>
  );
}
