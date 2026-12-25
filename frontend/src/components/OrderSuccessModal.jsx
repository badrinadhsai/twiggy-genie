import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, Check, Copy, PackageCheck, Volume2, VolumeX, X } from "lucide-react";
import { useLockBodyScroll } from "../hooks/useLockBodyScroll";
import { formatINR } from "../utils/format";
import {
  isSuccessSoundEnabled,
  playOrderSuccessChime,
  setSuccessSoundEnabled,
} from "../utils/successSound";
import { Button } from "./ui/Button";

/**
 * Celebratory order confirmation overlay shown ONLY after the backend has
 * confirmed successful placement and returned a real order ID.
 */
export function OrderSuccessModal({
  open,
  order,
  onTrackOrder,
  onContinueBrowsing,
  onClose,
}) {
  const reduceMotion = useReducedMotion();
  const [copied, setCopied] = useState(false);
  const [soundOn, setSoundOn] = useState(() => isSuccessSoundEnabled());
  const playedForIdRef = useRef(null);
  const trackBtnRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLockBodyScroll(open && Boolean(order?.id));

  // Play the optional gentle chime once per confirmed order ID.
  useEffect(() => {
    if (!open || !order?.id) {
      setCopied(false);
      return;
    }
    if (playedForIdRef.current !== order.id) {
      playedForIdRef.current = order.id;
      playOrderSuccessChime();
    }
  }, [open, order?.id]);

  // Keyboard Escape & initial focus on primary action.
  useEffect(() => {
    if (!open || !order?.id) return undefined;
    const handleKey = (event) => {
      if (event.key === "Escape") onCloseRef.current?.();
    };
    document.addEventListener("keydown", handleKey);
    const previouslyFocused = document.activeElement;
    const timer = setTimeout(() => trackBtnRef.current?.focus(), 60);
    return () => {
      document.removeEventListener("keydown", handleKey);
      clearTimeout(timer);
      if (previouslyFocused instanceof HTMLElement && document.contains(previouslyFocused)) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open, order?.id]);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSuccessSoundEnabled(next);
    if (next) playOrderSuccessChime();
  };

  const copyOrderId = async () => {
    if (!order?.id) return;
    try {
      await navigator.clipboard?.writeText(order.id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard may be unavailable */
    }
  };

  const visible = open && Boolean(order?.id);
  const restaurantName = order?.restaurant?.name ?? "the kitchen";
  const itemCount = Array.isArray(order?.items)
    ? order.items.reduce((sum, item) => sum + (Number(item.quantity ?? item.qty) || 0), 0)
    : null;

  return createPortal(
    <AnimatePresence>
      {visible && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.22 }}
        >
          <div
            className="absolute inset-0 bg-ink/55 backdrop-blur-[4px]"
            aria-hidden="true"
            onClick={() => onCloseRef.current?.()}
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-success-title"
            data-testid="order-success-modal"
            className="relative z-10 w-full max-w-md overflow-hidden rounded-[2rem] border border-ink/[0.08] bg-cream text-center shadow-float"
            initial={reduceMotion ? { opacity: 1 } : { opacity: 0, scale: 0.92, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: reduceMotion ? 0 : 0.36, ease: [0.22, 1, 0.36, 1] }}
          >
            {/* Top controls */}
            <div className="absolute right-4 top-4 z-10 flex items-center gap-1">
              <button
                type="button"
                onClick={toggleSound}
                aria-label={soundOn ? "Mute success sound" : "Enable success sound"}
                aria-pressed={!soundOn}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-mute transition-colors hover:bg-ink/[0.06] hover:text-ink"
              >
                {soundOn ? (
                  <Volume2 size={15} aria-hidden="true" />
                ) : (
                  <VolumeX size={15} aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => onCloseRef.current?.()}
                aria-label="Close confirmation"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-mute transition-colors hover:bg-ink/[0.06] hover:text-ink"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            {/* Warm top accent */}
            <div className="bg-gradient-to-b from-sage/65 via-sage/25 to-transparent px-6 pb-2 pt-10 sm:px-8 sm:pt-11">
              {/* Animated green checkmark */}
              <div className="relative mx-auto flex h-24 w-24 items-center justify-center">
                {!reduceMotion && (
                  <span
                    aria-hidden="true"
                    className="order-success-halo absolute inset-0 rounded-full bg-[#2f8f5b]/20"
                  />
                )}
                <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-[#2f8f5b] shadow-[0_18px_36px_-14px_rgba(47,143,91,0.7)]">
                  <svg
                    viewBox="0 0 52 52"
                    className="h-12 w-12 text-cream"
                    fill="none"
                    aria-hidden="true"
                  >
                    <motion.circle
                      cx="26"
                      cy="26"
                      r="23"
                      stroke="currentColor"
                      strokeOpacity="0.28"
                      strokeWidth="2.5"
                      initial={reduceMotion ? false : { pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.42, ease: "easeOut" }}
                    />
                    <motion.path
                      d="M15 27.5l7.2 7.2L37.5 19"
                      stroke="currentColor"
                      strokeWidth="4.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      initial={reduceMotion ? false : { pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.45, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    />
                  </svg>
                </div>
              </div>

              <h2
                id="order-success-title"
                className="mt-6 font-display text-[2rem] font-medium leading-[1.08] tracking-[-0.025em] text-ink"
              >
                Order placed successfully!
              </h2>
              <p className="mx-auto mt-2.5 max-w-xs text-sm leading-relaxed text-ink-soft">
                {restaurantName === "the kitchen"
                  ? "Your order has been received. You can follow every update on your tracking page."
                  : `Your order from ${restaurantName} has been received. You can follow every update on your tracking page.`}
              </p>
            </div>

            <div className="px-6 pb-7 pt-4 sm:px-8 sm:pb-8">
              {/* Order ID box */}
              <div className="rounded-2xl border border-ink/[0.08] bg-ivory/75 px-4 py-3.5">
                <p className="text-[0.625rem] font-bold uppercase tracking-[0.16em] text-ink-mute">
                  Order ID
                </p>
                <div className="mt-1 flex items-center justify-center gap-2">
                  <p
                    data-testid="order-success-id"
                    className="font-mono text-base font-bold tracking-wide text-ink"
                  >
                    {order.id}
                  </p>
                  <button
                    type="button"
                    onClick={copyOrderId}
                    aria-label={copied ? "Order ID copied" : "Copy order ID"}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full text-ink-mute transition-colors hover:bg-cream hover:text-ink"
                  >
                    {copied ? (
                      <Check size={14} className="text-[#2f8f5b]" aria-hidden="true" />
                    ) : (
                      <Copy size={13} aria-hidden="true" />
                    )}
                  </button>
                </div>
                {(itemCount > 0 || Number.isFinite(Number(order.total))) && (
                  <p className="mt-1.5 text-xs text-ink-soft">
                    {itemCount > 0 ? `${itemCount} ${itemCount === 1 ? "item" : "items"}` : ""}
                    {itemCount > 0 && Number.isFinite(Number(order.total)) ? " · " : ""}
                    {Number.isFinite(Number(order.total)) ? formatINR(order.total) : ""}
                  </p>
                )}
              </div>

              <div className="mt-5 flex flex-col gap-2.5 sm:flex-row-reverse">
                <Button
                  ref={trackBtnRef}
                  variant="ink"
                  size="lg"
                  className="w-full flex-1"
                  onClick={onTrackOrder}
                >
                  <PackageCheck size={16} aria-hidden="true" />
                  Track Order
                  <ArrowRight size={15} aria-hidden="true" />
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  className="w-full sm:w-auto"
                  onClick={onContinueBrowsing}
                >
                  Continue Browsing
                </Button>
              </div>

              <p className="mt-4 text-[0.6875rem] leading-relaxed text-ink-mute">
                No payment was charged. You can cancel while the order is still placed or accepted.
              </p>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
