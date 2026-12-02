/** A QoreX refusal or failure, with a message a person can act on. */
export class QorexError extends Error {
  readonly code?: number;

  constructor(message: string, options?: { code?: number; cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = "QorexError";
    this.code = options?.code;
  }
}

interface Loose {
  code?: unknown;
  reason?: unknown;
  message?: unknown;
  shortMessage?: unknown;
  cause?: unknown;
}

const asLoose = (value: unknown): Loose | undefined => (value && typeof value === "object" ? (value as Loose) : undefined);

/** The error code, reason and text of a wallet error, looking one level into its cause. */
function inspect(error: unknown) {
  const top = asLoose(error);
  const inner = asLoose(top?.cause);
  const code = typeof top?.code === "number" ? top.code : typeof inner?.code === "number" ? inner.code : undefined;
  const reason = typeof top?.reason === "string" ? top.reason : typeof inner?.reason === "string" ? inner.reason : undefined;
  const text = [typeof error === "string" ? error : undefined, top?.shortMessage, top?.message, inner?.message]
    .filter((v): v is string => typeof v === "string")
    .join(" ");
  return { code, reason, text: text.toLowerCase(), raw: text };
}

/** Turns whatever QoreX threw into a `QorexError` with plain-English wording. */
export function explainQorexError(error: unknown): QorexError {
  if (error instanceof QorexError) return error;
  const { code, reason, text, raw } = inspect(error);
  const cause = { code, cause: error };
  if (code === 4001) return new QorexError("You declined the signature in QoreX.", cause);
  if (reason === "pqc-key-missing" || text.includes("pqc-key-missing")) {
    return new QorexError("Send one transaction from QoreX first to register your post-quantum key.", { code: code ?? 4100, cause: error });
  }
  if (text.includes("coin 118") || text.includes("cannot send on qorechain's evm lane")) {
    return new QorexError("This QoreX account can't send on the EVM lane. Import a MetaMask (coin 60) account in QoreX.", { code: code ?? 4100, cause: error });
  }
  if (code === 4100) {
    const wrongNetwork = text.includes("switch the network") || text.includes("does not match");
    return new QorexError(wrongNetwork ? "Switch to the required network inside QoreX and try again." : "QoreX could not authorise this. Unlock QoreX and check the selected account and network.", cause);
  }
  if (code === 4200) return new QorexError("QoreX does not support this request.", cause);
  if (code === 4902) return new QorexError("QoreX does not sign for this network.", cause);
  return new QorexError(raw || "QoreX did not sign. Try again.", cause);
}
