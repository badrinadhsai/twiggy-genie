import { AnimatePresence, motion } from "motion/react";
import {
  CheckCircle2,
  Info,
  ShoppingBag,
  Sparkles,
  Trash2,
  TriangleAlert,
  UserRound,
  X,
} from "lucide-react";
import { useToast } from "../context/ToastContext";

const ICONS = {
  sparkles: Sparkles,
  bag: ShoppingBag,
  check: CheckCircle2,
  trash: Trash2,
  info: Info,
  alert: TriangleAlert,
  user: UserRound,
};

/** Global toast stack. Rendered once in SiteLayout. */
export function Toasts() {
  const { toasts, dismiss } = useToast();

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed inset-x-4 bottom-5 z-[100] flex flex-col items-center gap-2.5 sm:inset-x-auto sm:right-6 sm:items-end"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const Icon = ICONS[toast.icon] ?? Sparkles;
          return (
            <motion.div
              key={toast.id}
              role="status"
              layout
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border border-cream/10 bg-ink py-3.5 pl-4 pr-2.5 text-cream shadow-float sm:w-auto sm:min-w-[19rem] sm:max-w-sm"
            >
              <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-coral/20 text-coral-light">
                <Icon size={16} strokeWidth={2.2} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <p className="text-sm font-semibold leading-snug">{toast.title}</p>
                {toast.description && (
                  <p className="mt-0.5 text-xs leading-relaxed text-cream/65">{toast.description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                aria-label="Dismiss notification"
                className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-cream/55 transition-colors hover:bg-cream/10 hover:text-cream"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
