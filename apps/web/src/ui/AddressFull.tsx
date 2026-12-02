import { ArrowUpRight } from "lucide-react";
import { getAddress } from "viem";

import { explorerAddress } from "../chain/rest.js";

/** A full checksummed address in groups of four, so nobody has to trust a shortened one; it wraps between groups. */
export function AddressFull({ address, link = true }: { address: string; link?: boolean }) {
  const full = getAddress(address);
  const groups = full.slice(2).match(/.{1,4}/g) ?? [];
  const body = (
    <code className="address font-mono text-[0.8125rem] leading-relaxed sm:text-sm" title={full}>
      0x {groups.join(" ")}
    </code>
  );
  return link ? (
    <a href={explorerAddress(full)} target="_blank" rel="noreferrer" className="underline decoration-line-strong decoration-1 underline-offset-4 hover:decoration-ink">
      {body}
      <ArrowUpRight aria-hidden="true" className="ml-0.5 inline size-3.5 align-[-2px]" />
      <span className="sr-only-text"> (opens the explorer)</span>
    </a>
  ) : (
    body
  );
}

/** `0x 7Ba8 48c2 … b046`: a short label for lists where the full address is one click away. */
export function shortAddress(address: string): string {
  const full = getAddress(address);
  return `0x ${full.slice(2, 6)} ${full.slice(6, 10)} … ${full.slice(-4)}`;
}
