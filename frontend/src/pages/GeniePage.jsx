import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useCatalog } from "../context/CatalogContext";
import { useGenie } from "../hooks/useGenie";
import { formatMessageTime } from "../utils/format";
import { cn } from "../utils/cn";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { OrderSuccessModal } from "../components/OrderSuccessModal";
import { ToolActivity } from "../components/genie/ToolActivity";
import { LiveCartSummary, ProfileSnapshot } from "../components/genie/LiveCartPanel";
import { NoticeCard, PlacedCard, PreviewCard } from "../components/genie/ChatCards";
import { messageText } from "../services/genieStream";

function GenieAvatar({ size = "md" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-coral text-cream shadow-[0_10px_20px_-12px_rgba(217,85,43,0.9)]",
        size === "sm" ? "h-8 w-8" : "h-11 w-11",
      )}
    >
      <Sparkles size={size === "sm" ? 14 : 18} strokeWidth={2.1} />
    </span>
  );
}

function UserBubble({ message }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[88%] sm:max-w-[78%]">
        <div className="rounded-[1.4rem] rounded-br-md bg-ink px-4 py-3 text-[0.925rem] leading-relaxed text-cream shadow-[0_16px_30px_-22px_rgba(28,26,23,0.7)]">
          {messageText(message)}
        </div>
        {message.at && (
          <p className="mt-1.5 pr-1 text-right text-[0.5625rem] font-bold uppercase tracking-[0.14em] text-ink-mute">
            You · {formatMessageTime(message.at)}
          </p>
        )}
      </div>
    </div>
  );
}

function AssistantBubble({ message }) {
  const text = messageText(message).trim();
  const notices = (message.parts ?? []).filter(
    (part) =>
      part.type === "error" ||
      (part.type === "data" && part.dataType === "preview-invalidated"),
  );

  if (!text && notices.length === 0) return null;

  return (
    <div className="flex items-start gap-2.5 sm:gap-3">
      <span className="mt-1 hidden sm:inline-flex">
        <GenieAvatar size="sm" />
      </span>
      <div className="min-w-0 flex-1 sm:max-w-[94%]">
        {text && (
          <div className="rounded-[1.4rem] rounded-tl-md border border-ink/[0.06] bg-cream px-4 py-3.5 shadow-[0_16px_34px_-30px_rgba(28,26,23,0.5)] sm:px-5">
            <p className="whitespace-pre-line text-[0.925rem] leading-relaxed text-ink-soft">
              {text}
            </p>
          </div>
        )}
        {notices.length > 0 && (
          <div className="mt-2 space-y-2">
            {notices.map((part, index) => (
              <NoticeCard
                key={index}
                tone={part.type === "error" ? "error" : "info"}
              >
                {part.type === "error"
                  ? part.errorText
                  : (part.data?.message ??
                    "Your cart changed, so the previous order preview is no longer valid. Ask Genie to preview the order again.")}
              </NoticeCard>
            ))}
          </div>
        )}
        <p className="mt-1.5 pl-1 text-[0.5625rem] font-bold uppercase tracking-[0.14em] text-ink-mute">
          Genie{message.at ? ` · ${formatMessageTime(message.at)}` : ""}
        </p>
      </div>
    </div>
  );
}

const STEP_PROGRESS_LABELS = {
  search_restaurants: "Finding restaurants…",
  get_menu: "Checking the menu…",
  add_to_cart: "Updating your cart…",
  view_cart: "Reviewing your cart…",
  preview_order: "Preparing your order preview…",
  track_order: "Checking your order…",
  cancel_order: "Updating your order…",
};

function ThinkingBubble({ toolParts }) {
  const running = toolParts.filter(
    (part) => part.state === "input-streaming" || part.state === "input-available",
  );
  const progressText =
    running.length > 0
      ? (STEP_PROGRESS_LABELS[running[running.length - 1].toolName] ?? "Checking details…")
      : "Genie is thinking…";
  return (
    <div className="flex items-start gap-2.5 sm:gap-3" data-testid="genie-typing">
      <span className="mt-1 hidden sm:inline-flex">
        <GenieAvatar size="sm" />
      </span>
      <div className="min-w-0 flex-1 sm:max-w-[94%]">
        <div className="rounded-[1.4rem] rounded-tl-md border border-coral/20 bg-cream px-4 py-3.5 shadow-[0_16px_34px_-30px_rgba(28,26,23,0.5)] sm:px-5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1" aria-hidden="true">
              {[0, 1, 2].map((dot) => (
                <span
                  key={dot}
                  className="h-1.5 w-1.5 rounded-full bg-coral animate-pulse-dot"
                  style={{ animationDelay: `${dot * 160}ms` }}
                />
              ))}
            </span>
            <span className="text-xs font-medium text-ink-mute" aria-hidden="true">
              {progressText}
            </span>
            <span className="sr-only">Genie is replying</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function UnavailableBanner() {
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 border-b border-[#d9b36a]/50 bg-[#f6e7c8] px-4 py-3 text-[0.75rem] leading-relaxed text-[#7a5416] sm:px-6"
    >
      <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div>
        <p className="font-bold">Genie is temporarily unavailable.</p>
        <p className="mt-0.5">
          You can still browse restaurants, build your cart, and place orders normally. Please try
          chatting again in a few minutes.
        </p>
      </div>
    </div>
  );
}

function GenieChat() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    messages,
    isThinking,
    toolParts,
    preview,
    placement,
    successOrder,
    dismissSuccess,
    confirming,
    confirmError,
    streamError,
    agentStatus,
    suggestions,
    send,
    confirm,
    newChat,
  } = useGenie();
  const [input, setInput] = useState("");
  const scrollRef = useRef(null);
  const textareaRef = useRef(null);
  const handledQRef = useRef(null);

  const statusReady = agentStatus.status === "ready";
  const aiConfigured = statusReady && agentStatus.configured;
  const chatDisabled = !aiConfigured || agentStatus.status === "loading";

  useEffect(() => {
    document.title = "Genie — Twiggy Genie";
  }, []);

  // Auto-send the prompt passed from the home page: /genie?q=...
  useEffect(() => {
    const q = (searchParams.get("q") ?? "").trim();
    if (!q) {
      handledQRef.current = null;
      return;
    }
    if (!aiConfigured || isThinking) return;
    if (handledQRef.current === q) return;
    handledQRef.current = q;
    send(q);
    const next = new URLSearchParams(searchParams);
    next.delete("q");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, send, aiConfigured, isThinking]);

  // Keep the newest message (or typing indicator) in view.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, isThinking, preview, placement, confirmError]);

  const submit = (raw) => {
    const text = String(raw ?? "").trim();
    if (!text || isThinking || chatDisabled) return;
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "";
    send(text);
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    submit(input);
  };

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit(input);
    }
  };

  const handleInput = (event) => {
    setInput(event.target.value);
    const el = event.target;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight || 48, 128)}px`;
  };

  const statusLabel = statusReady
    ? agentStatus.configured
      ? "Online · Ready to help"
      : "Temporarily unavailable"
    : "Connecting…";

  return (
    <div className="paper-warm min-h-[calc(100dvh-4.5rem)]">
      <div className="container-editorial py-6 lg:py-8">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21.5rem] xl:grid-cols-[minmax(0,1fr)_23rem]">
          {/* Chat panel */}
          <section
            aria-label="Chat with Genie"
            className="flex h-[calc(100dvh-7.75rem)] min-h-[32rem] flex-col overflow-hidden rounded-[2rem] border border-ink/[0.07] bg-cream shadow-card lg:h-[calc(100dvh-8rem)] lg:min-h-[36rem] lg:max-h-[58rem]"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 border-b border-ink/[0.07] px-4 py-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <GenieAvatar />
                <div className="min-w-0">
                  <h1 className="font-display text-[1.55rem] font-medium leading-none tracking-[-0.025em] text-ink">
                    Genie
                  </h1>
                  <p
                    data-testid="genie-status"
                    className="mt-1.5 flex items-center gap-1.5 text-[0.6875rem] font-semibold text-ink-mute"
                  >
                    <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
                      <span
                        className={cn(
                          "absolute inline-flex h-full w-full rounded-full opacity-60",
                          aiConfigured ? "bg-coral" : "bg-ink-mute",
                        )}
                      />
                      <span
                        className={cn(
                          "relative inline-flex h-1.5 w-1.5 rounded-full",
                          aiConfigured ? "bg-coral" : "bg-ink-mute",
                        )}
                      />
                    </span>
                    {statusLabel}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  newChat();
                  setInput("");
                }}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-ink/12 bg-cream px-3.5 text-xs font-semibold text-ink-soft transition-all duration-300 hover:border-ink/30 hover:text-ink"
              >
                <RotateCcw size={13} strokeWidth={2.2} aria-hidden="true" />
                New chat
              </button>
            </div>

            {/* Availability banner */}
            {statusReady && !aiConfigured && <UnavailableBanner />}
            {agentStatus.status === "error" && (
              <div
                role="alert"
                className="flex items-start gap-2.5 border-b border-coral/20 bg-coral-soft/55 px-4 py-2.5 text-[0.75rem] leading-relaxed text-coral-deep sm:px-6"
              >
                <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                <p>
                  Genie is having trouble connecting right now. Please refresh the page or try
                  again shortly.
                </p>
              </div>
            )}

            {/* Messages */}
            <div
              ref={scrollRef}
              className="flex-1 space-y-6 overflow-y-auto bg-gradient-to-b from-cream to-ivory/70 px-4 py-6 sm:px-6"
            >
              <div
                role="log"
                aria-label="Conversation with Genie"
                aria-live="polite"
                className="space-y-6"
              >
                {messages.map((message) =>
                  message.role === "user" ? (
                    <UserBubble key={message.id} message={message} />
                  ) : (
                    <AssistantBubble key={message.id} message={message} />
                  ),
                )}
              </div>

              {isThinking && <ThinkingBubble toolParts={toolParts} />}

              {preview && (
                <PreviewCard
                  key={`${preview.expiresAt}-${preview.totals?.total}`}
                  preview={preview}
                  onConfirm={confirm}
                  confirming={confirming}
                  error={confirmError}
                />
              )}
              {!preview && confirmError && (
                <NoticeCard tone="error">{confirmError.message}</NoticeCard>
              )}
              {placement && <PlacedCard placement={placement} />}
            </div>

            {/* Composer */}
            <div className="border-t border-ink/[0.07] bg-cream px-3 pb-3.5 pt-3 sm:px-6 sm:pb-4">
              {streamError && !isThinking && (
                <div
                  role="alert"
                  className="mb-3 flex items-start gap-2 rounded-2xl border border-coral/30 bg-coral-soft/50 px-3.5 py-2.5 text-xs leading-relaxed text-coral-deep"
                >
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <p>{streamError.message}</p>
                </div>
              )}

              {suggestions.length > 0 && (
                <div
                  className="no-scrollbar -mx-1 mb-3 flex gap-2 overflow-x-auto px-1 pb-0.5"
                  role="group"
                  aria-label="Suggested prompts"
                >
                  {suggestions.map((text) => (
                    <button
                      key={text}
                      type="button"
                      onClick={() => submit(text)}
                      disabled={isThinking || chatDisabled}
                      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-ink/12 bg-ivory/70 px-3.5 py-2 text-xs font-semibold text-ink-soft transition-all duration-300 hover:border-coral/40 hover:bg-cream hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Sparkles size={12} className="text-coral" aria-hidden="true" />
                      {text}
                    </button>
                  ))}
                </div>
              )}

              <form onSubmit={handleSubmit} className="flex items-end gap-2">
                <label htmlFor="genie-input" className="sr-only">
                  Message Genie
                </label>
                <div className="flex min-w-0 flex-1 items-end rounded-[1.5rem] border border-ink/12 bg-ivory/60 py-1.5 pl-4 pr-2 transition-all duration-200 focus-within:border-coral/50 focus-within:bg-cream focus-within:ring-4 focus-within:ring-coral/10">
                  <textarea
                    id="genie-input"
                    ref={textareaRef}
                    rows={1}
                    value={input}
                    onChange={handleInput}
                    onKeyDown={handleKeyDown}
                    disabled={chatDisabled}
                    placeholder={
                      chatDisabled
                        ? agentStatus.status === "loading"
                          ? "Connecting to Genie…"
                          : "Genie is temporarily unavailable"
                        : "Tell Genie what you're craving…"
                    }
                    autoComplete="off"
                    className="max-h-32 min-h-[2.5rem] w-full resize-none bg-transparent py-1.5 text-[0.925rem] leading-relaxed text-ink placeholder:text-ink-mute/75 focus:outline-none disabled:cursor-not-allowed"
                  />
                  <button
                    type="submit"
                    disabled={isThinking || chatDisabled || input.trim() === ""}
                    aria-label="Send message"
                    className="mb-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-coral text-cream shadow-[0_10px_20px_-12px_rgba(217,85,43,0.9)] transition-all duration-300 hover:bg-coral-deep active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-coral"
                  >
                    <Send size={16} strokeWidth={2.2} aria-hidden="true" />
                  </button>
                </div>
              </form>
              <p className="mt-2 px-1 text-[0.625rem] leading-relaxed text-ink-mute">
                Enter to send · Shift + Enter for a new line · You&apos;ll always review your order
                before anything is placed.
              </p>
            </div>
          </section>

          {/* Right rail */}
          <aside
            aria-label="Order activity and cart"
            className="no-scrollbar flex flex-col gap-5 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7.5rem)] lg:self-start lg:overflow-y-auto lg:pr-0.5"
          >
            <ToolActivity toolParts={toolParts} />
            <LiveCartSummary />
            <ProfileSnapshot />
            <div className="rounded-[1.5rem] border border-dashed border-ink/15 px-4 py-4 text-center">
              <p className="text-xs leading-relaxed text-ink-soft">
                Prefer browsing?{" "}
                <Link
                  to="/restaurants"
                  className="font-semibold text-coral-deep underline-offset-4 hover:underline"
                >
                  Explore all restaurants
                </Link>{" "}
                and their full menus.
              </p>
            </div>
          </aside>
        </div>

        <div className="mt-8 flex flex-col items-start justify-between gap-3 rounded-[1.75rem] border border-ink/[0.07] bg-cream/70 px-5 py-4 sm:flex-row sm:items-center">
          <p className="max-w-3xl text-xs leading-relaxed text-ink-soft">
            Your diet, allergen, and budget preferences are checked on every suggestion and order.
            Nothing is placed until you confirm the preview, and no real payment is charged.
          </p>
          <Button to="/track" variant="outline" size="sm" className="shrink-0">
            Track your orders
          </Button>
        </div>
      </div>

      <OrderSuccessModal
        open={Boolean(successOrder?.id)}
        order={successOrder}
        onClose={dismissSuccess}
        onTrackOrder={() => {
          const id = successOrder?.id ?? "";
          dismissSuccess();
          navigate(`/track?order=${encodeURIComponent(id)}`);
        }}
        onContinueBrowsing={() => {
          dismissSuccess();
          navigate("/restaurants");
        }}
      />
    </div>
  );
}

/**
 * Genie needs the API catalogue for shared lookups and shows an honest auth
 * gate, because every agent turn and every cart action belongs to an account.
 */
export default function GeniePage() {
  const { isSignedIn, isAuthLoading } = useAuth();
  const { status, error, reload, restaurants } = useCatalog();

  if (isAuthLoading) {
    return (
      <section className="container-editorial flex min-h-[55vh] items-center justify-center py-20" role="status">
        <Loader2 size={26} className="animate-spin text-coral" aria-hidden="true" />
      </section>
    );
  }

  if (!isSignedIn) {
    return (
      <section className="container-editorial py-16 lg:py-24">
        <EmptyState
          as="h1"
          icon={Lock}
          title="Sign in to talk to Genie"
          description="Genie searches restaurants, edits your cart and previews orders on your Twiggy Genie account. Sign in or create an account to start the conversation."
          className="mx-auto max-w-2xl"
          action={
            <div className="flex flex-col items-center gap-2.5 sm:flex-row">
              <Button to="/login" variant="ink">
                Sign in
              </Button>
              <Button to="/signup" variant="outline">
                Create an account
              </Button>
            </div>
          }
        />
      </section>
    );
  }

  if (status === "loading" && restaurants.length === 0) {
    return (
      <section className="container-editorial flex min-h-[55vh] flex-col items-center justify-center gap-3 py-20 text-center" role="status">
        <Loader2 size={26} className="animate-spin text-coral" aria-hidden="true" />
        <p className="text-sm font-semibold text-ink-soft">Loading Genie…</p>
      </section>
    );
  }

  if (status === "error" && restaurants.length === 0) {
    return (
      <section className="container-editorial flex min-h-[55vh] flex-col items-center justify-center gap-3 py-20 text-center" role="alert">
        <AlertTriangle size={26} className="text-coral" aria-hidden="true" />
        <p className="font-display text-2xl font-medium text-ink">Genie can&apos;t reach the catalogue</p>
        <p className="max-w-md text-sm text-ink-soft">
          {error?.message ?? "We couldn't reach the restaurant catalogue. Please try again in a moment."}
        </p>
        <Button variant="ink" onClick={reload}>
          <RefreshCw size={15} aria-hidden="true" />
          Try again
        </Button>
      </section>
    );
  }

  return <GenieChat />;
}
