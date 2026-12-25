import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Lock, Mail, MapPin, UserRound } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { AuthShell } from "../components/AuthShell";
import { PasswordInput, TextInput } from "../components/FormField";
import { Button } from "../components/ui/Button";

const INITIAL = { name: "", email: "", password: "", city: "Bengaluru" };

export default function SignupPage() {
  const navigate = useNavigate();
  const { signUp } = useAuth();
  const { push } = useToast();
  const [form, setForm] = useState(INITIAL);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.title = "Create an account — Twiggy Genie";
  }, []);

  const update = (key) => (event) => {
    const value = event.target.value;
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
    if (formError) setFormError(null);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);
    const nextErrors = {};
    if (form.name.trim().length < 2) nextErrors.name = "Tell us what to call you (at least 2 characters).";
    if (!form.email.trim()) nextErrors.email = "Enter an email address.";
    else if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) nextErrors.email = "That doesn't look like an email address.";
    if (form.password.length < 8) nextErrors.password = "Use at least 8 characters for your password.";
    if (form.city.trim().length < 2) nextErrors.city = "Which city are you ordering in?";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      const session = await signUp({
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        city: form.city.trim(),
      });
      push({
        title: "Account created",
        description: `Welcome, ${session.profile.name}. Your profile is ready — tune your diet, allergens and budget next.`,
        icon: "user",
      });
      navigate("/profile");
    } catch (error) {
      if (error?.code === "EMAIL_EXISTS") {
        setErrors((prev) => ({ ...prev, email: "An account with this email already exists." }));
      } else if (error?.details?.fieldErrors) {
        const mapped = {};
        for (const [field, messages] of Object.entries(error.details.fieldErrors)) {
          mapped[field] = messages?.[0] ?? "Please check this field.";
        }
        setErrors(mapped);
      } else {
        setFormError(error?.message ?? "Could not create your account. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      eyebrow="Join the table"
      title={
        <>
          Create your <em className="text-coral">account.</em>
        </>
      }
      description="A name, an email and a city are enough to get started. Diet, allergens and budget can be tuned on the next screen."
      image="/images/hero-spread.webp"
      imageAlt="A warm table spread of colourful dishes, breads and chutneys"
      quote="Tell Genie what you're craving. It remembers the rest."
      quoteBy="Twiggy Genie"
      footer={
        <p>
          Already have an account?{" "}
          <Link
            to="/login"
            className="font-semibold text-coral-deep underline-offset-4 transition-colors hover:text-ink hover:underline"
          >
            Sign in instead
          </Link>
        </p>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {formError && (
          <p
            role="alert"
            className="rounded-2xl border border-coral/25 bg-coral-soft/60 px-4 py-3 text-sm font-semibold text-coral-deep"
          >
            {formError}
          </p>
        )}

        <TextInput
          id="signup-name"
          label="Full name"
          type="text"
          icon={UserRound}
          autoComplete="name"
          placeholder="e.g. Meera Iyer"
          value={form.name}
          onChange={update("name")}
          error={errors.name}
        />

        <TextInput
          id="signup-email"
          label="Email"
          type="email"
          icon={Mail}
          autoComplete="email"
          placeholder="you@example.com"
          value={form.email}
          onChange={update("email")}
          hint="Used to sign in to your account. No spam."
          error={errors.email}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <PasswordInput
            id="signup-password"
            label="Password"
            autoComplete="new-password"
            placeholder="At least 8 characters"
            value={form.password}
            onChange={update("password")}
            hint="At least 8 characters. Hashed with scrypt on the server — never stored in plain text."
            error={errors.password}
          />
          <TextInput
            id="signup-city"
            label="City"
            type="text"
            icon={MapPin}
            autoComplete="address-level2"
            placeholder="Bengaluru"
            value={form.city}
            onChange={update("city")}
            error={errors.city}
          />
        </div>

        <div className="flex items-start gap-2.5 rounded-2xl bg-ivory/70 px-4 py-3 text-xs leading-relaxed text-ink-soft">
          <Lock size={14} className="mt-0.5 shrink-0 text-coral" aria-hidden="true" />
          <p>
            <span className="font-semibold text-ink">Real account, secure session.</span> Your
            password is hashed with scrypt before it is stored, and the API returns a revocable
            bearer token for this session. You can add your delivery address, diet, allergens and
            budget on the next screen.
          </p>
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={submitting}>
          {submitting ? "Creating account…" : "Create account"}
          <ArrowRight size={17} aria-hidden="true" />
        </Button>
      </form>
    </AuthShell>
  );
}
