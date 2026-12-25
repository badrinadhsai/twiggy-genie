import { ShieldCheck } from "lucide-react";
import { SmartImage } from "./ui/Reveal";

/**
 * Two-column editorial layout shared by the sign-in and sign-up screens.
 * Authentication is handled by the Twiggy Genie API (M1).
 */
export function AuthShell({
  eyebrow,
  title,
  description,
  image,
  imageAlt,
  quote,
  quoteBy,
  children,
  footer,
}) {
  return (
    <div className="paper-warm">
      <div className="container-editorial py-10 lg:py-16">
        <div className="grid gap-8 lg:grid-cols-12 lg:items-stretch">
          {/* Form column */}
          <div className="lg:col-span-6 xl:col-span-6">
            <div className="flex h-full flex-col rounded-[2rem] border border-ink/[0.07] bg-cream p-6 shadow-card sm:p-9 lg:p-10">
              <p className="eyebrow flex items-center gap-2.5 text-coral">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                {eyebrow}
              </p>
              <h1 className="display mt-5 text-balance text-[clamp(2.4rem,4.6vw,3.5rem)] text-ink">
                {title}
              </h1>
              {description && (
                <p className="mt-4 max-w-lg text-pretty text-[0.95rem] leading-relaxed text-ink-soft">
                  {description}
                </p>
              )}

              <div className="mt-6 flex items-start gap-3 rounded-2xl border border-coral/20 bg-coral-soft/55 px-4 py-3.5 text-xs leading-relaxed text-coral-deep">
                <ShieldCheck size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
                <p>
                  <span className="font-bold">Secure authentication.</span> Your password is
                  protected before it is stored and never saved in plain text. You stay signed in on
                  this device until you sign out.
                </p>
              </div>

              <div className="mt-7 flex-1">{children}</div>

              {footer && (
                <div className="mt-7 border-t border-ink/[0.07] pt-5 text-sm text-ink-soft">{footer}</div>
              )}
            </div>
          </div>

          {/* Editorial column */}
          <div className="relative hidden overflow-hidden rounded-[2rem] bg-ink shadow-card lg:col-span-6 lg:block">
            <SmartImage
              src={image}
              alt={imageAlt}
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-ink via-ink/55 to-ink/10"
            />
            <div className="absolute left-7 top-7">
              <span className="inline-flex items-center gap-2 rounded-full border border-cream/20 bg-ink/30 px-3.5 py-1.5 text-[0.625rem] font-bold uppercase tracking-[0.16em] text-cream/85 backdrop-blur-md">
                <span className="h-1.5 w-1.5 rounded-full bg-coral-light" aria-hidden="true" />
                Twiggy Genie · Secure accounts
              </span>
            </div>
            <figure className="absolute inset-x-0 bottom-0 p-8 lg:p-10">
              <blockquote className="display max-w-lg text-balance text-[clamp(2rem,3.2vw,2.8rem)] text-cream">
                &ldquo;{quote}&rdquo;
              </blockquote>
              <figcaption className="mt-4 text-xs font-semibold uppercase tracking-[0.16em] text-cream/55">
                {quoteBy}
              </figcaption>
            </figure>
          </div>
        </div>
      </div>
    </div>
  );
}
