import { ChevronRight, CircleCheck, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { formatUnits, type Address } from "viem";
import { usePublicClient } from "wagmi";

import { CHAIN_ID, MINT_GUARD_ADDRESS } from "../../chain/generated/contracts.js";
import { qorexCanSignText } from "../../chain/qorex.js";
import { AddressFull } from "../../ui/AddressFull.js";
import { Notice } from "../../ui/Notice.js";
import { Sheet } from "../../ui/Sheet.js";
import { formatTokens, formatUtcDate, formatUtcTime } from "../../ui/refusals.js";
import { buildApprovalText, newNonce } from "./approvalText.js";
import { describe, guard, slotName, type RequestRow } from "./ApprovalsPage.js";

export const TEXT_MISMATCH = "The text to sign doesn't match the contract's, so nothing was signed.";

type Check = { state: "checking" } | { state: "match"; nonce: bigint; text: string } | { state: "mismatch" } | { state: "error" };

const ACTION_LABEL = ["", "Mint", "Unfreeze", "Role change"];

/**
 * The signing review: the approval text broken into labelled fields, with the raw text one click away. "Matches the
 * contract's own approval text" appears only after the text built here equals `approvalText(id, signer, nonce)`.
 */
export function SigningReview({ open, onClose, r, signer, onSign }: { open: boolean; onClose: () => void; r: RequestRow; signer: Address; onSign: (nonce: bigint) => void }) {
  const client = usePublicClient({ chainId: CHAIN_ID });
  const [check, setCheck] = useState<Check>({ state: "checking" });

  useEffect(() => {
    if (!open || !client) return;
    let live = true;
    setCheck({ state: "checking" });
    (async () => {
      try {
        const nonce = newNonce();
        const text = buildApprovalText({ controller: MINT_GUARD_ADDRESS, chainId: CHAIN_ID, signer, requestId: r.id, action: r.action, to: r.to, amount: r.amount, expiresAt: r.expiresAt, nonce });
        const onChain = await client.readContract({ ...guard, functionName: "approvalText", args: [r.id, signer, nonce] } as never);
        if (live) setCheck(onChain === text ? { state: "match", nonce, text } : { state: "mismatch" });
      } catch {
        if (live) setCheck({ state: "error" });
      }
    })();
    return () => {
      live = false;
    };
  }, [open, client, r.id, r.action, r.to, r.amount, r.expiresAt, signer]);

  const amountRow =
    r.action === 1 ? (
      <>
        {formatTokens(r.amount)} mgUSD <span className="text-muted">({formatUnits(r.amount, 0)} units)</span>
      </>
    ) : r.action === 2 ? (
      <>Freeze number {r.amount.toString()} of this account</>
    ) : (
      <>The {slotName(r.amount)} slot</>
    );

  const rows: [string, React.ReactNode][] = [
    ["Action", ACTION_LABEL[r.action] ?? describe(r)],
    [r.action === 3 ? "Role" : "Amount", amountRow],
    [r.action === 3 ? "New holder" : r.action === 2 ? "Account" : "To", <AddressFull key="to" address={r.to} link={false} />],
    ["Expires", `${formatUtcDate(r.expiresAt)} ${new Date(Number(r.expiresAt) * 1000).getUTCFullYear()}, ${formatUtcTime(r.expiresAt)} UTC`],
    ["Chain", `QoreChain testnet (${CHAIN_ID})`],
    ["Contract", <AddressFull key="c" address={MINT_GUARD_ADDRESS} link={false} />],
    ["Signer", <span key="s">you, <AddressFull address={signer} link={false} /></span>],
  ];

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Approve request #${r.id}`}
      actions={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Back
          </button>
          <button type="button" className="btn btn-primary" disabled={check.state !== "match"} onClick={() => check.state === "match" && onSign(check.nonce)}>
            Sign in QoreX
          </button>
        </>
      }
    >
      <p className="font-semibold">You are approving exactly this:</p>
      <dl className="mt-3 divide-y divide-line rounded-control border border-line">
        {rows.map(([k, v]) => (
          <div key={k} className="grid gap-1 px-4 py-2.5 sm:grid-cols-[7rem_1fr] sm:gap-4">
            <dt className="label mb-0 text-muted">{k}</dt>
            <dd className="num min-w-0 [overflow-wrap:anywhere]">{v}</dd>
          </div>
        ))}
      </dl>
      {check.state === "checking" && (
        <p className="mt-4 flex items-center gap-2 text-muted">
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> Checking against the contract's own approval text…
        </p>
      )}
      {check.state === "match" && (
        <>
          <p className="mt-4 flex items-center gap-2 font-semibold text-ok">
            <CircleCheck aria-hidden="true" className="size-4" /> Matches the contract's own approval text
          </p>
          <details className="group mt-3">
            <summary className="flex cursor-pointer list-none items-center gap-1 text-sm font-semibold">
              <ChevronRight aria-hidden="true" className="size-4 transition-transform group-open:rotate-90" /> Show the exact text QoreX will sign
            </summary>
            <code className="mt-2 block rounded-control bg-paper-2 p-3 font-mono text-xs leading-relaxed [overflow-wrap:anywhere]">{check.text}</code>
          </details>
        </>
      )}
      {check.state === "mismatch" && <Notice kind="refusal">{TEXT_MISMATCH}</Notice>}
      {check.state === "error" && <Notice kind="refusal">Couldn't read the contract's approval text from QoreChain testnet, so nothing can be signed. Try again in a moment.</Notice>}
      {!qorexCanSignText() && <Notice kind="info">QoreX isn't available in this browser, so officers can't sign approvals here. Anyone can still read this page.</Notice>}
      <p className="mt-4 text-muted">QoreX will show the same text. Approvals can't be withdrawn; a request can still be cancelled before it runs.</p>
    </Sheet>
  );
}
