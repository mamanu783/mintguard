/** MintGuard's mark: a filled bar stopping at a heavy cap line, the same picture as the cap bar. */
export function Mark({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <rect x="1" y="6" width="22" height="12" rx="3" fill="#f9d367" stroke="#1f1f1e" strokeWidth="1.5" />
      <rect x="4" y="9" width="10" height="6" rx="1" fill="#1f1f1e" />
      <rect x="17" y="3.5" width="2.5" height="17" rx="1" fill="#1f1f1e" />
    </svg>
  );
}
