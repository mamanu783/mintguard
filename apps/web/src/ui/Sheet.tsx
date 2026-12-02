import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * A confirmation sheet on the native <dialog>: the rest of the page is inert while it is open, Esc and "Back"
 * close it, and focus goes back to whatever opened it.
 */
export function Sheet({ open, onClose, title, children, actions }: { open: boolean; onClose: () => void; title: string; children: ReactNode; actions: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      opener.current = document.activeElement;
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (opener.current instanceof HTMLElement) opener.current.focus();
      }}
    >
      {open && (
        <div className="flex max-h-[inherit] flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 pb-4 pt-5 sm:px-7 sm:pt-6">
            <h2 id={titleId} className="font-serif text-2xl font-medium leading-tight">
              {title}
            </h2>
            <button type="button" onClick={onClose} className="-mr-2 -mt-1 inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-line hover:border-ink" aria-label="Close">
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
          <div className="min-h-0 overflow-y-auto px-5 py-5 text-sm leading-relaxed sm:px-7">{children}</div>
          <div className="flex flex-col gap-3 border-t border-line px-5 py-4 sm:flex-row sm:justify-end sm:px-7">{actions}</div>
        </div>
      )}
    </dialog>
  );
}
