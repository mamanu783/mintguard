import { Check, Clock, KeyRound, Minus, OctagonX, Play, ShieldCheck } from "lucide-react";

import { formatCountdown, secondsUntil } from "../features/public/capStats.js";
import { EXPIRED, formatUtcDate, formatUtcTime } from "./refusals.js";
import { APPROVALS_NEEDED, trackState, type TrackInput, type TrackState } from "./trackSteps.js";

const STALE = "That account was frozen again after this unfreeze was asked for. Ask to unfreeze it again.";

/** The one-line status under the track, in words. */
export function trackSentence(t: TrackState, r: TrackInput, now: bigint, me?: string): string {
  const mine = me && t.dots.find((d) => d.approved && d.address.toLowerCase() === me.toLowerCase());
  const approvedBy = t.dots.filter((d) => d.approved).map((d) => (mine && d === mine ? "you" : `Officer ${d.slot}`));
  switch (t.phase) {
    case "approvals":
      return `${t.count} of ${APPROVALS_NEEDED} approvals${approvedBy.length ? ` · approved by ${approvedBy.join(" and ")}` : ""}`;
    case "waiting":
      return `${t.count} of ${APPROVALS_NEEDED} approvals · can run at ${formatUtcTime(t.readyAt)} UTC (in ${formatCountdown(secondsUntil(t.readyAt, now))})`;
    case "ready":
      return `Ready. Anyone can run it until ${formatUtcDate(r.expiresAt)}, ${formatUtcTime(r.expiresAt)} UTC.`;
    case "ran":
      return "Ran.";
    case "cancelled":
      return "Cancelled.";
    case "expired":
      return EXPIRED.replace("{date}", formatUtcDate(r.expiresAt)).replace("{time}", formatUtcTime(r.expiresAt));
    case "stale":
      return STALE;
  }
}

const node = "flex size-8 shrink-0 items-center justify-center rounded-full border-2";

/**
 * The approval track: Requested → officer approvals (two of three, each ML-DSA-87 verified on chain) → wait → run.
 * It is an ordered list with every step in words; the circles and bar only repeat them.
 */
export function ApprovalTrack({ r, id, officers, delay, now, me }: { r: TrackInput; id: bigint; officers: readonly string[]; delay: bigint; now: bigint; me?: string }) {
  const t = trackState(r, officers, delay, now);
  const ended = t.phase === "cancelled" || t.phase === "expired" || t.phase === "stale";
  const approvalsDone = t.count >= APPROVALS_NEEDED;
  const waitDone = approvalsDone && t.waited >= 1;
  const tone = ended ? "opacity-60" : "";
  const sentence = trackSentence(t, r, now, me);
  const sentenceClass = t.phase === "ran" || t.phase === "ready" ? "text-ok" : t.phase === "waiting" || t.phase === "approvals" ? "text-pend" : "text-muted";
  const SentenceIcon = t.phase === "ran" ? ShieldCheck : t.phase === "ready" ? Play : ended ? Minus : Clock;

  return (
    <div className="max-w-2xl">
      <ol aria-label={`Request #${id} progress`} className={`grid grid-cols-[auto_1fr_auto_1fr_auto_1fr_auto] items-center gap-x-1.5 ${tone}`}>
        <li className="flex justify-center">
          <span className={`${node} border-ink bg-ink text-white`} aria-hidden="true">
            <Check className="size-4" strokeWidth={2.5} />
          </span>
          <span className="sr-only-text">Requested.</span>
        </li>
        <li aria-hidden="true" role="presentation" className={`h-0.5 rounded-full ${approvalsDone || t.count > 0 ? "bg-ink" : "bg-line-strong"}`} />
        <li className="flex justify-center">
          <span className="flex items-center gap-1" aria-hidden="true">
            {t.dots.map((d) => (
              <span
                key={d.slot}
                title={`Officer ${d.slot}: ${d.address}${d.approved ? " · ML-DSA-87 approval verified on chain" : ""}`}
                className={`flex size-7 items-center justify-center rounded-full border-2 text-[0.625rem] font-bold ${d.approved ? "dot-in border-ink bg-ink text-gold" : "border-line-strong bg-white text-muted"}`}
              >
                {d.approved ? <KeyRound className="size-3.5" strokeWidth={2.5} /> : `O${d.slot}`}
              </span>
            ))}
          </span>
          <span className="sr-only-text">
            {t.count} of {APPROVALS_NEEDED} approvals{t.dots.filter((d) => d.approved).map((d) => `, Officer ${d.slot} approved (ML-DSA-87 verified on chain)`).join("")}.
          </span>
        </li>
        <li aria-hidden="true" role="presentation" className={`h-0.5 rounded-full ${approvalsDone ? "bg-ink" : "bg-line-strong"}`} />
        <li className="flex justify-center">
          <span aria-hidden="true" className="relative block h-3 w-12 overflow-hidden rounded-full border border-line-strong bg-paper-2 sm:w-20">
            {t.waits && <span className="absolute inset-y-0 left-0 bg-ink" style={{ width: `${approvalsDone ? Math.round(t.waited * 100) : 0}%` }} />}
            {!t.waits && <span className="absolute inset-0 flex items-center justify-center text-[0.5625rem] font-bold uppercase leading-none text-muted">none</span>}
          </span>
          <span className="sr-only-text">{t.waits ? (waitDone ? "Wait over." : `Waits until ${formatUtcTime(t.readyAt)} UTC.`) : "No wait for unfreezes."}</span>
        </li>
        <li aria-hidden="true" role="presentation" className={`h-0.5 rounded-full ${waitDone ? "bg-ink" : "bg-line-strong"}`} />
        <li className="flex justify-center">
          <span
            aria-hidden="true"
            className={`${node} ${t.phase === "ran" ? "border-ok bg-ok text-white" : t.phase === "ready" ? "border-ok bg-white text-ok" : ended ? "border-line-strong bg-paper-2 text-muted" : "border-line-strong bg-white text-muted"}`}
          >
            {t.phase === "ran" ? <Check className="size-4" strokeWidth={2.5} /> : ended ? <OctagonX className="size-4" /> : <Play className="size-3.5" />}
          </span>
          <span className="sr-only-text">{t.phase === "ran" ? "Ran." : t.phase === "ready" ? "Ready to run." : "Not run yet."}</span>
        </li>
      </ol>
      <div aria-hidden="true" className={`mt-1.5 grid grid-cols-[auto_1fr_auto_1fr_auto_1fr_auto] text-[0.6875rem] font-semibold uppercase tracking-wider text-muted ${tone}`}>
        <span className="w-8 text-center">Ask</span>
        <span />
        <span className="text-center">{t.count} of 2</span>
        <span />
        <span className="w-12 text-center sm:w-20">Wait</span>
        <span />
        <span className="w-8 text-center">Run</span>
      </div>
      <p className={`num mt-2 flex items-start gap-1.5 text-sm font-medium ${sentenceClass}`}>
        <SentenceIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>{sentence}</span>
      </p>
    </div>
  );
}
