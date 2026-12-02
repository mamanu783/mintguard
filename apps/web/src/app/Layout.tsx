import { ConnectButton } from "@rainbow-me/rainbowkit";
import { FlaskConical, KeyRound, UserCog, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { useAccount } from "wagmi";

import { CHAIN_ID } from "../chain/generated/contracts.js";
import { useGuard } from "../features/officers/ApprovalsPage.js";
import { Mark } from "../ui/Mark.js";
import { Notice } from "../ui/Notice.js";
import { DEMO_SENTENCE, SOURCE_URL } from "./site.js";

const tab = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center whitespace-nowrap border-b-2 px-1 text-sm font-semibold transition-colors ${isActive ? "border-ink text-ink" : "border-transparent text-ink/70 hover:text-ink"}`;

/** "Demo · testnet" in the header; the full sentence opens on demand and stays in the footer. */
function DemoBadge() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", close);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", close);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button type="button" aria-expanded={open} aria-controls="demo-note" onClick={() => setOpen(!open)} className="badge min-h-8 border border-ink/25 bg-gold text-ink hover:bg-gold-hover">
        <FlaskConical aria-hidden="true" className="size-3.5" />
        Demo<span className="hidden sm:inline"> · testnet</span>
      </button>
      {open && (
        <p id="demo-note" className="card absolute right-0 top-11 z-50 w-72 p-4 text-sm leading-relaxed">
          {DEMO_SENTENCE}
        </p>
      )}
    </div>
  );
}

/** Who the connected account is to MintGuard, read from `operator()` and `officers()`. */
function RoleChip() {
  const { address } = useAccount();
  const { data } = useGuard();
  if (!address || !data) return null;
  const me = address.toLowerCase();
  const slot = data.officers.findIndex((o) => o.toLowerCase() === me);
  const isOperator = data.operator.toLowerCase() === me;
  const [Icon, text] = isOperator
    ? [UserCog, "You are the operator"]
    : slot >= 0
      ? [KeyRound, `You are Officer ${slot + 1}`]
      : [UserRound, "Not a MintGuard role — you can still run ready requests and read everything"];
  return (
    <div className="wrap flex justify-end pt-3">
      <p className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1 text-xs font-semibold text-ink">
        <Icon aria-hidden="true" className="size-3.5" />
        {text}
      </p>
    </div>
  );
}

/** Header, wallet button, role, the network notice and the footer every page shares. */
export function Layout() {
  const { isConnected, chainId } = useAccount();
  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-line bg-paper">
        <div className="wrap flex flex-wrap items-center gap-x-6 gap-y-1 pt-3 sm:min-h-[4.5rem] sm:flex-nowrap sm:pt-0">
          <Link to="/" className="flex items-center gap-2 font-serif text-2xl font-semibold tracking-tight">
            <Mark />
            MintGuard
          </Link>
          <nav aria-label="Main" className="order-last -mb-px flex w-full gap-6 overflow-x-auto sm:order-none sm:w-auto sm:self-stretch">
            <NavLink to="/" end className={tab}>
              Public
            </NavLink>
            <NavLink to="/operator" className={tab}>
              Operator
            </NavLink>
            <NavLink to="/approvals" className={tab}>
              Officers
            </NavLink>
            <Link to="/#proof" className={tab({ isActive: false })}>
              Proof
            </Link>
          </nav>
          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <DemoBadge />
            <ConnectButton label="Connect" showBalance={false} chainStatus="icon" accountStatus={{ smallScreen: "avatar", largeScreen: "full" }} />
          </div>
        </div>
      </header>
      {isConnected && chainId !== CHAIN_ID && (
        <div className="wrap">
          <Notice kind="refusal">Switch your wallet to QoreChain testnet (chain {CHAIN_ID}). MintGuard runs only there.</Notice>
        </div>
      )}
      <RoleChip />
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      <footer className="mt-20 bg-ink text-white">
        <div className="wrap grid gap-8 py-12 sm:grid-cols-[1.4fr_1fr]">
          <div>
            <p className="flex items-center gap-2 font-serif text-2xl font-semibold">
              <Mark /> MintGuard
            </p>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-white/80">Quantum-safe controls for stablecoin and tokenised-asset issuers.</p>
            <p className="mt-6 flex max-w-md items-start gap-2 text-sm leading-relaxed text-gold">
              <FlaskConical aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {DEMO_SENTENCE}
            </p>
          </div>
          <div className="text-sm leading-relaxed text-white/80">
            <p className="font-semibold text-white">Run it yourself in five minutes</p>
            {SOURCE_URL ? (
              <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                <a className="link text-white" href={`${SOURCE_URL}#run-it-locally`} target="_blank" rel="noreferrer">README</a>
                <a className="link text-white" href={SOURCE_URL} target="_blank" rel="noreferrer">Source</a>
              </p>
            ) : (
              <p className="mt-2">The README in the source repository has the five-minute guide.</p>
            )}
            <p className="mt-6">MIT licence · runs only on QoreChain testnet (chain {CHAIN_ID})</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
