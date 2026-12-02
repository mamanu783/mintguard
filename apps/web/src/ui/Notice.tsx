import { Clock, FlaskConical, Info, OctagonX, ShieldCheck, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export type NoticeKind = "info" | "success" | "pending" | "warning" | "refusal" | "demo";

/** Each status keeps one colour and one icon, and always carries words: never colour alone. */
const STYLE: Record<NoticeKind, { box: string; icon: LucideIcon; iconClass: string }> = {
  info: { box: "bg-white border-line-strong text-ink", icon: Info, iconClass: "text-ink" },
  success: { box: "bg-ok-tint border-ok text-ink", icon: ShieldCheck, iconClass: "text-ok" },
  pending: { box: "bg-pend-tint border-pend text-ink", icon: Clock, iconClass: "text-pend" },
  warning: { box: "bg-warn-tint border-warn text-ink", icon: TriangleAlert, iconClass: "text-warn" },
  refusal: { box: "bg-danger-tint border-danger text-ink", icon: OctagonX, iconClass: "text-danger" },
  demo: { box: "bg-gold-tint border-ink/30 text-ink", icon: FlaskConical, iconClass: "text-ink" },
};

/** A plain-English status or refusal message. */
export function Notice({ kind, children, className = "" }: { kind: NoticeKind; children: ReactNode; className?: string }) {
  const s = STYLE[kind];
  const Icon = s.icon;
  return (
    <div role={kind === "refusal" ? "alert" : "status"} className={`my-3 flex items-start gap-3 rounded-control border px-4 py-3 text-sm leading-relaxed ${s.box} ${className}`}>
      <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${s.iconClass}`} strokeWidth={2} />
      <div className="min-w-0 [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}

export interface TxState {
  pending?: string;
  done?: { label: string; hash: string };
  refusal?: string;
}

/** Shows what a transaction is doing, its explorer link once mined, or the plain-English refusal. */
export function TxNotice({ state, explorerTx }: { state: TxState; explorerTx: (hash: string) => string }) {
  if (state.pending) return <Notice kind="pending">{state.pending}</Notice>;
  if (state.refusal) return <Notice kind="refusal">{state.refusal}</Notice>;
  if (state.done) {
    return (
      <Notice kind="success">
        {state.done.label}{" "}
        <a className="link" href={explorerTx(state.done.hash)} target="_blank" rel="noreferrer">
          View the transaction
        </a>
      </Notice>
    );
  }
  return null;
}
