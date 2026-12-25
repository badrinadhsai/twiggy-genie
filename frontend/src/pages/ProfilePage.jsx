import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Check,
  HeartHandshake,
  IndianRupee,
  Info,
  Leaf,
  Loader2,
  LogOut,
  Mail,
  MapPin,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { ALLERGENS, DIET_LABELS, DIET_OPTIONS } from "../utils/constants";
import { formatINR } from "../utils/format";
import { cn } from "../utils/cn";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { TextAreaInput, TextInput } from "../components/FormField";

const BUDGET_PRESETS = [200, 300, 500, 800, 1200];

function toDraft(profile) {
  return {
    name: profile.name ?? "",
    email: profile.email ?? "",
    city: profile.city ?? "",
    address: profile.address ?? "",
    diet: profile.diet ?? "nonveg",
    budget: String(profile.budget ?? ""),
    allergens: [...(profile.allergens ?? [])],
  };
}

function sameDraft(a, b) {
  return (
    a.name.trim() === b.name.trim() &&
    a.email.trim() === b.email.trim() &&
    a.city.trim() === b.city.trim() &&
    a.address.trim() === b.address.trim() &&
    a.diet === b.diet &&
    Number(a.budget) === Number(b.budget) &&
    [...a.allergens].sort().join("|") === [...b.allergens].sort().join("|")
  );
}

function initialsOf(name = "") {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export default function ProfilePage() {
  const navigate = useNavigate();
  const { profile, isSignedIn, isAuthLoading, updateProfile, signOut } = useAuth();
  const { push } = useToast();
  const [draft, setDraft] = useState(() => toDraft(profile));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    document.title = "Your profile — Twiggy Genie";
  }, []);

  useEffect(() => {
    setDraft(toDraft(profile));
  }, [profile]);

  const savedDraft = useMemo(() => toDraft(profile), [profile]);
  const dirty = !sameDraft(draft, savedDraft);

  const setField = (key) => (event) => {
    const value = event.target.value;
    setDraft((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const toggleAllergen = (key) => {
    setDraft((prev) => ({
      ...prev,
      allergens: prev.allergens.includes(key)
        ? prev.allergens.filter((entry) => entry !== key)
        : [...prev.allergens, key],
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setFormError(null);
    const nextErrors = {};
    if (draft.name.trim().length < 2) nextErrors.name = "Tell Genie what to call you (at least 2 characters).";
    if (draft.city.trim().length < 2) nextErrors.city = "Which city should Genie search in?";
    if (draft.address.trim().length < 8) nextErrors.address = "Add a delivery address (at least 8 characters).";
    const budgetNumber = Number(draft.budget);
    if (!String(draft.budget).trim() || !Number.isFinite(budgetNumber) || budgetNumber < 100 || budgetNumber > 5000) {
      nextErrors.budget = "Enter a budget between ₹100 and ₹5,000.";
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const saved = {
      name: draft.name.trim(),
      city: draft.city.trim(),
      address: draft.address.trim(),
      diet: draft.diet,
      budget: Math.round(budgetNumber),
      allergens: draft.allergens,
    };
    setSaving(true);
    try {
      const updated = await updateProfile(saved);
      setDraft(toDraft(updated));
      push({
        title: "Profile saved",
        description:
          "Your preferences are saved to your account — the backend enforces them on every cart, preview and order.",
        icon: "user",
      });
    } catch (error) {
      if (error?.details?.fieldErrors) {
        const mapped = {};
        for (const [field, messages] of Object.entries(error.details.fieldErrors)) {
          mapped[field] = messages?.[0] ?? "Please check this field.";
        }
        setErrors(mapped);
      } else {
        setFormError(error?.message ?? "Could not save your profile. Please try again.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    push({
      title: "Signed out",
      description: "Your session token was revoked on the server.",
      icon: "info",
    });
    navigate("/");
  };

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
        <div className="mx-auto max-w-2xl rounded-[1.9rem] border border-ink/[0.07] bg-cream p-8 text-center shadow-card">
          <p className="eyebrow text-coral">Your profile</p>
          <h1 className="display mt-4 text-[clamp(2.4rem,5vw,3.5rem)] text-ink">
            Make Genie <em className="text-coral">yours.</em>
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-ink-soft">
            Sign in or create an account to save your delivery address, diet, allergens and budget.
            Your profile is stored by the Twiggy Genie API and only you can read or change it.
          </p>
          <div className="mt-6 flex flex-col justify-center gap-2.5 sm:flex-row">
            <Button to="/login" variant="ink">
              Sign in
            </Button>
            <Button to="/signup" variant="outline">
              Create an account
            </Button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <>
      {/* Header */}
      <section className="paper-warm border-b border-ink/[0.06]">
        <div className="container-editorial pb-12 pt-12 lg:pb-16 lg:pt-16">
          <p className="eyebrow flex items-center gap-2.5 text-coral">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
            Your profile
          </p>
          <div className="mt-5 flex flex-col gap-7 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl">
              <h1 className="display text-balance text-[clamp(2.8rem,5.6vw,4.5rem)] text-ink">
                Make Genie <em className="text-coral">yours.</em>
              </h1>
              <p className="mt-5 max-w-2xl text-pretty text-base leading-relaxed text-ink-soft">
                Diet, allergens, budget and delivery address live here. They are saved to your
                account through the API, and the backend enforces them on every cart change, order
                preview and order placement.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-3 rounded-full border border-ink/[0.08] bg-cream/80 py-2 pl-2 pr-5 shadow-[0_14px_30px_-24px_rgba(28,26,23,0.5)]">
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-moss text-sm font-bold text-cream">
                {initialsOf(profile.name) || <UserRound size={16} aria-hidden="true" />}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold leading-tight text-ink">{profile.name}</p>
                <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-ink-mute">
                  Signed in
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="container-editorial pb-24 pt-8 lg:pb-28" aria-label="Profile editor">
        {formError && (
          <p
            role="alert"
            className="mb-6 rounded-2xl border border-coral/25 bg-coral-soft/60 px-4 py-3 text-sm font-semibold text-coral-deep"
          >
            {formError}
          </p>
        )}

        <div className="grid items-start gap-6 lg:grid-cols-12">
          {/* Form */}
          <form onSubmit={handleSubmit} noValidate className="space-y-5 lg:col-span-8">
            {/* About you */}
            <fieldset className="rounded-[1.9rem] border border-ink/[0.07] bg-cream p-5 shadow-card sm:p-7">
              <legend className="sr-only">About you</legend>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="eyebrow text-coral">About you</p>
                  <h2 className="mt-2 font-display text-[1.7rem] font-medium leading-tight tracking-[-0.02em] text-ink">
                    The basics
                  </h2>
                </div>
                <Badge tone="ink-soft">Saved to account</Badge>
              </div>

              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                <TextInput
                  id="profile-name"
                  label="Full name"
                  type="text"
                  icon={UserRound}
                  autoComplete="name"
                  value={draft.name}
                  onChange={setField("name")}
                  error={errors.name}
                  placeholder="e.g. Aarav Sharma"
                />
                <TextInput
                  id="profile-email"
                  label="Email"
                  type="email"
                  icon={Mail}
                  autoComplete="email"
                  value={draft.email}
                  readOnly
                  hint="Your sign-in email can't be changed here."
                  placeholder="you@example.com"
                />
                <TextInput
                  id="profile-city"
                  label="City"
                  type="text"
                  icon={MapPin}
                  autoComplete="address-level2"
                  value={draft.city}
                  onChange={setField("city")}
                  error={errors.city}
                  placeholder="Bengaluru"
                  className="sm:col-span-1"
                />
                <TextInput
                  id="profile-budget"
                  label="Usual budget per order (₹)"
                  type="number"
                  inputMode="numeric"
                  min={100}
                  max={5000}
                  step={50}
                  icon={IndianRupee}
                  value={draft.budget}
                  onChange={setField("budget")}
                  error={errors.budget}
                  hint="Between ₹100 and ₹5,000. Keep it handy — you can still say a different budget in chat."
                />
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-ink-mute">Quick pick:</span>
                {BUDGET_PRESETS.map((amount) => {
                  const active = Number(draft.budget) === amount;
                  return (
                    <button
                      key={amount}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setDraft((prev) => ({ ...prev, budget: String(amount) }));
                        if (errors.budget) setErrors((prev) => ({ ...prev, budget: undefined }));
                      }}
                      className={cn(
                        "rounded-full border px-3 py-1.5 text-xs font-semibold transition-all duration-300",
                        active
                          ? "border-coral bg-coral-soft text-coral-deep"
                          : "border-ink/12 bg-cream text-ink-soft hover:border-coral/40 hover:text-ink",
                      )}
                    >
                      {formatINR(amount)}
                    </button>
                  );
                })}
              </div>

              <TextAreaInput
                id="profile-address"
                label="Delivery address"
                className="mt-4"
                rows={3}
                autoComplete="street-address"
                value={draft.address}
                onChange={setField("address")}
                error={errors.address}
                placeholder="Flat, building, street, area, city, PIN"
                hint="Saved to your account and used as the delivery address when you place an order."
              />
            </fieldset>

            {/* How you eat */}
            <fieldset className="rounded-[1.9rem] border border-ink/[0.07] bg-cream p-5 shadow-card sm:p-7">
              <legend className="sr-only">How you eat</legend>
              <p className="eyebrow text-coral">How you eat</p>
              <h2 className="mt-2 font-display text-[1.7rem] font-medium leading-tight tracking-[-0.02em] text-ink">
                Preferences &amp; guardrails
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-soft">
                These fields are enforced by the backend on every cart add, update, order preview
                and order placement — not just by the Genie chat.
              </p>

              {/* Diet */}
              <div className="mt-6">
                <p id="diet-label" className="text-sm font-semibold text-ink">
                  Dietary preference
                </p>
                <p className="mt-1 text-xs text-ink-mute">
                  Genie never suggests or adds a dish that conflicts with this.
                </p>
                <div role="radiogroup" aria-labelledby="diet-label" className="mt-3 grid gap-2.5 sm:grid-cols-3">
                  {DIET_OPTIONS.map((option) => {
                    const checked = draft.diet === option.value;
                    return (
                      <label
                        key={option.value}
                        className={cn(
                          "relative flex cursor-pointer flex-col gap-1 rounded-2xl border p-3.5 transition-all duration-300 focus-within:ring-4 focus-within:ring-coral/15",
                          checked
                            ? "border-coral bg-coral/[0.06] shadow-[0_12px_26px_-22px_rgba(217,85,43,0.8)]"
                            : "border-ink/12 bg-cream hover:border-ink/25",
                        )}
                      >
                        <input
                          type="radio"
                          name="diet"
                          value={option.value}
                          checked={checked}
                          onChange={() => setDraft((prev) => ({ ...prev, diet: option.value }))}
                          className="sr-only"
                        />
                        <span className="flex items-center justify-between gap-2 text-sm font-semibold text-ink">
                          {option.label}
                          <span
                            className={cn(
                              "inline-flex h-5 w-5 items-center justify-center rounded-full border transition-colors",
                              checked ? "border-coral bg-coral text-cream" : "border-ink/20 text-transparent",
                            )}
                            aria-hidden="true"
                          >
                            <Check size={12} strokeWidth={3} />
                          </span>
                        </span>
                        <span className="text-[0.6875rem] leading-relaxed text-ink-mute">{option.hint}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Allergens */}
              <div className="mt-7 border-t border-ink/[0.07] pt-6">
                <p id="allergen-label" className="text-sm font-semibold text-ink">
                  Allergens to avoid
                </p>
                <p className="mt-1 text-xs text-ink-mute">
                  Tap to toggle. Selected allergens are filtered out of every suggestion and swap.
                </p>
                <div role="group" aria-labelledby="allergen-label" className="mt-3 flex flex-wrap gap-2">
                  {ALLERGENS.map((allergen) => {
                    const selected = draft.allergens.includes(allergen.key);
                    return (
                      <button
                        key={allergen.key}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleAllergen(allergen.key)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition-all duration-300",
                          selected
                            ? "border-coral bg-coral-soft text-coral-deep"
                            : "border-ink/12 bg-cream text-ink-soft hover:border-ink/25 hover:text-ink",
                        )}
                      >
                        {selected && <Check size={12} strokeWidth={3} aria-hidden="true" />}
                        {allergen.label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-3 flex items-start gap-2 rounded-2xl bg-ivory/70 px-3.5 py-2.5 text-[0.6875rem] leading-relaxed text-ink-mute">
                  <ShieldCheck size={13} className="mt-0.5 shrink-0 text-moss" aria-hidden="true" />
                  Server-enforced guardrail: dishes containing any selected allergen are rejected
                  when adding to cart and again before order placement. All seven allergen options
                  are checked on every menu item.
                </p>
              </div>
            </fieldset>

            {/* Save bar */}
            <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-[1.5rem] border border-ink/[0.08] bg-cream/95 px-4 py-3 shadow-float backdrop-blur-xl sm:px-5">
              <p className="flex items-center gap-2 text-xs font-semibold text-ink-soft" aria-live="polite">
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    dirty ? "bg-coral" : "bg-moss",
                  )}
                  aria-hidden="true"
                />
                {saving ? "Saving to your account…" : dirty ? "Unsaved changes" : "All changes saved to your account"}
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <Button type="submit" size="sm" disabled={!dirty || saving}>
                  {saving ? (
                    <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Check size={15} strokeWidth={2.6} aria-hidden="true" />
                  )}
                  {saving ? "Saving…" : "Save profile"}
                </Button>
              </div>
            </div>
          </form>

          {/* Sidebar */}
          <aside className="space-y-5 lg:sticky lg:top-24 lg:col-span-4">
            <section className="rounded-[1.75rem] border border-ink/[0.07] bg-cream p-5 shadow-card sm:p-6">
              <p className="eyebrow text-coral">How Genie uses this</p>
              <ul className="mt-4 space-y-4">
                {[
                  {
                    icon: Leaf,
                    title: "Diet first",
                    body: `Set to ${DIET_LABELS[profile.diet] ?? "Non-vegetarian"}. Vegetarian profiles only see veg dishes; Jain profiles only see Jain-friendly veg dishes.`,
                  },
                  {
                    icon: ShieldCheck,
                    title: "Allergens are hard stops",
                    body: "Dishes containing a listed allergen are removed before ranking — and swaps can't bring them back.",
                  },
                  {
                    icon: IndianRupee,
                    title: "Budget is a ceiling, not a target",
                    body: `Your usual budget is ${profile.budget ? formatINR(profile.budget) : "not set"}. Mention “under ₹300” in chat to override it for one search.`,
                  },
                ].map((row) => {
                  const Icon = row.icon;
                  return (
                    <li key={row.title} className="flex items-start gap-3">
                      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-coral-soft text-coral-deep">
                        <Icon size={16} strokeWidth={2} aria-hidden="true" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-ink">{row.title}</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">{row.body}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-4 border-t border-ink/[0.07] pt-3.5 text-[0.6875rem] leading-relaxed text-ink-mute">
                These guardrails are enforced server-side by the Commerce API for every cart change,
                order preview and order placement. The Genie agent follows the same rules.
              </p>
            </section>

            <section className="rounded-[1.75rem] border border-ink/[0.07] bg-cream p-5 shadow-card sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <p className="eyebrow text-coral">Account session</p>
                <Badge tone="sage" dot>
                  Signed in
                </Badge>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-ink-soft">
                You&apos;re signed in with a revocable bearer session token. Signing out revokes this
                token on the server and clears it from this browser.
              </p>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <Button type="button" variant="outline" size="sm" onClick={handleSignOut}>
                  <LogOut size={14} aria-hidden="true" />
                  Sign out
                </Button>
              </div>
              <p className="mt-3 text-[0.625rem] leading-relaxed text-ink-mute">
                Passwords are stored only as scrypt hashes on the server. Profile changes are sent to
                the API and are never kept in local storage.
              </p>
            </section>

            <section className="rounded-[1.75rem] bg-ink p-6 text-cream shadow-float">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-coral/20 text-coral-light">
                <HeartHandshake size={18} aria-hidden="true" />
              </span>
              <p className="mt-4 font-display text-[1.55rem] font-medium leading-tight tracking-[-0.02em] text-cream">
                Put these preferences to work.
              </p>
              <p className="mt-2 text-xs leading-relaxed text-cream/60">
                Start a fresh conversation and Genie will read your saved diet, allergens and
                budget straight away.
              </p>
              <Button to="/genie" size="sm" className="mt-5 w-full">
                Talk to Genie
                <ArrowRight size={15} aria-hidden="true" />
              </Button>
              <Link
                to="/restaurants"
                className="mt-3 block text-center text-xs font-semibold text-cream/60 underline-offset-4 transition-colors hover:text-cream hover:underline"
              >
                Or browse all restaurants
              </Link>
            </section>
          </aside>
        </div>
      </section>
    </>
  );
}
