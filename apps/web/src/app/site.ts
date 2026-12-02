/**
 * Links shown in the footer and the proof section. The repository's public address isn't known until it is
 * pushed: set SOURCE_URL then, and the "Source" and "README" links appear. Until then the page says where the
 * guide is in words.
 */
export const SOURCE_URL = "";

/** The two write-ups of the October 2025 incident the README cites. */
export const INCIDENT_SOURCES = [
  { label: "Halborn", href: "https://www.halborn.com/blog/post/explained-the-paxos-pyusd-incident-october-2025" },
  { label: "PYMNTS", href: "https://www.pymnts.com/cryptocurrency/2025/paxos-accidentally-mints-300-trillion-excess-paypal-stablecoin/" },
] as const;

export const DEMO_SENTENCE = "Demo: mgUSD is a test token on QoreChain testnet (chain 9800). It has no value.";
