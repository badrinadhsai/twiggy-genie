import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Mail, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { AuthShell } from "../components/AuthShell";
import { PasswordInput, TextInput } from "../components/FormField";
import { Button } from "../components/ui/Button";

export default function LoginPage() {
  const navigate = useNavigate();
  const { isSignedIn, profile, signIn } = useAuth();
  const { push } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.title = "Sign in — Twiggy Genie";
  }, []);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);
    const nextErrors = {};
    if (!email.trim()) nextErrors.email = "Enter your email address to continue.";
    else if (!/^\S+@\S+\.\S+$/.test(email.trim())) nextErrors.email = "That doesn't look like an email address.";
    if (!password) nextErrors.password = "Enter your password.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      const session = await signIn({ email: email.trim(), password });
      push({
        title: "Signed in",
        description: `Welcome back, ${session.profile.name}.`,
        icon: "user",
      });
      navigate("/profile");
    } catch (error) {
      setFormError(
        error?.code === "UNAUTHORIZED"
          ? "Email or password is incorrect."
          : error?.message ?? "Could not sign in. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      eyebrow="Welcome back"
      title={
        <>
          Pull up a chair, <em className="text-coral">sign in.</em>
        </>
      }
      description="Sign in to your Twiggy Genie account to keep your diet, allergens, budget and cart in sync across the API."
      image="/images/story-hands.webp"
      imageAlt="Friends sharing plates of food around a table"
      quote="Good food begins with a conversation — and a seat saved just for you."
      quoteBy="Twiggy Genie"
      footer={
        <p>
          New to Twiggy Genie?{" "}
          <Link
            to="/signup"
            className="font-semibold text-coral-deep underline-offset-4 transition-colors hover:text-ink hover:underline"
          >
            Create an account
          </Link>
        </p>
      }
    >
      {isSignedIn && (
        <div
          role="status"
          className="mb-5 flex flex-col gap-3 rounded-2xl border border-moss/20 bg-sage/50 px-4 py-3.5 text-sm text-moss-deep sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="flex items-start gap-2">
            <ShieldCheck size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              You&apos;re already signed in as{" "}
              <span className="font-semibold">{profile.name}</span>.
            </span>
          </p>
          <Link
            to="/profile"
            className="shrink-0 text-xs font-bold underline underline-offset-4 hover:text-ink"
          >
            Open profile
          </Link>
        </div>
      )}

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
          id="login-email"
          label="Email"
          type="email"
          icon={Mail}
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
          }}
          hint="Use the email address you registered with."
          error={errors.email}
        />

        <PasswordInput
          id="login-password"
          label="Password"
          autoComplete="current-password"
          placeholder="Your password"
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
          }}
          hint="Passwords are verified on the server against a secure hash."
          error={errors.password}
        />

        <div className="rounded-2xl bg-ivory/70 px-4 py-3 text-xs leading-relaxed text-ink-soft">
          <span className="font-semibold text-ink">What happens when you press the button?</span>{" "}
          Your email and password are sent to the Twiggy Genie API for verification. On success the
          server returns a session token; your password is never stored in this browser.
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={submitting}>
          {submitting ? "Signing in…" : "Sign in"}
          <ArrowRight size={17} aria-hidden="true" />
        </Button>
      </form>
    </AuthShell>
  );
}
