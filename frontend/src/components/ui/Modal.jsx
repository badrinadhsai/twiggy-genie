import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { useLockBodyScroll } from "../../hooks/useLockBodyScroll";
import { cn } from "../../utils/cn";

/**
 * Accessible animated dialog used for confirmations and small decision flows.
 * Closes on Escape or backdrop click, locks scrolling, and restores focus.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  className,
}) {
  const generatedId = useId();
  const closeButtonRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLockBodyScroll(open);

  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (event) => {
      if (event.key === "Escape") onCloseRef.current?.();
    };
    document.addEventListener("keydown", handleKey);
    const previouslyFocused = document.activeElement;
    const focusTimer = setTimeout(() => closeButtonRef.current?.focus(), 40);
    return () => {
      document.removeEventListener("keydown", handleKey);
      clearTimeout(focusTimer);
      if (previouslyFocused instanceof HTMLElement && document.contains(previouslyFocused)) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open]);

  const titleId = title ? `tg-modal-${generatedId}` : undefined;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <div
            className="absolute inset-0 bg-ink/55 backdrop-blur-[3px]"
            aria-hidden="true"
            onClick={() => onCloseRef.current?.()}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className={cn(
              "relative z-10 flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-[1.75rem] bg-cream shadow-float sm:rounded-[1.75rem]",
              size === "sm" ? "sm:max-w-md" : size === "lg" ? "sm:max-w-2xl" : "sm:max-w-lg",
              className,
            )}
            initial={{ y: 28, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 18, opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          >
            <div
              className={cn(
                "flex items-start justify-between gap-4 px-6 pt-6 sm:px-7",
                !children && "pb-6",
              )}
            >
              <div>
                {title && (
                  <h2
                    id={titleId}
                    className="font-display text-[1.65rem] font-medium leading-tight tracking-[-0.02em] text-ink"
                  >
                    {title}
                  </h2>
                )}
                {description && (
                  <p className="mt-2 text-sm leading-relaxed text-ink-soft">{description}</p>
                )}
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => onCloseRef.current?.()}
                className="-mr-1 -mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-ink/[0.06] hover:text-ink"
                aria-label="Close dialog"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            {children && (
              <div className="overflow-y-auto px-6 pb-6 pt-5 sm:px-7">{children}</div>
            )}
            {footer && (
              <div className="flex flex-col-reverse gap-2.5 border-t border-ink/[0.08] bg-ivory/60 px-6 py-4 sm:flex-row sm:justify-end sm:px-7">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
