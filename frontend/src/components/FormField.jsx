import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { cn } from "../utils/cn";

const controlBase =
  "w-full rounded-2xl border bg-cream text-[0.925rem] text-ink placeholder:text-ink-mute/70 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] transition-all duration-200 focus:outline-none focus:ring-4 disabled:cursor-not-allowed disabled:opacity-60";
const toneOk = "border-ink/12 focus:border-coral focus:ring-coral/15";
const toneError = "border-coral/60 bg-coral/[0.03] focus:border-coral focus:ring-coral/20";

function describedBy(id, hint, error) {
  const ids = [];
  if (hint) ids.push(`${id}-hint`);
  if (error) ids.push(`${id}-error`);
  return ids.length > 0 ? ids.join(" ") : undefined;
}

export function FieldShell({ id, label, hint, error, optional, className, children }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {label && (
        <label htmlFor={id} className="flex items-baseline justify-between gap-3 text-sm font-semibold text-ink">
          <span>
            {label}
            {optional && <span className="ml-1.5 text-xs font-medium text-ink-mute">(optional)</span>}
          </span>
        </label>
      )}
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-xs leading-relaxed text-ink-mute">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs font-semibold leading-relaxed text-coral-deep">
          {error}
        </p>
      )}
    </div>
  );
}

export function TextInput({ id, label, hint, error, optional, icon: Icon, className, inputClassName, ...rest }) {
  const generated = useId();
  const fieldId = id ?? `field-${generated}`;
  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} optional={optional} className={className}>
      <div className="relative">
        {Icon && (
          <Icon
            size={17}
            strokeWidth={1.9}
            aria-hidden="true"
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-mute"
          />
        )}
        <input
          id={fieldId}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={describedBy(fieldId, hint, error)}
          className={cn(controlBase, "h-12 px-4", Icon && "pl-11", error ? toneError : toneOk, inputClassName)}
          {...rest}
        />
      </div>
    </FieldShell>
  );
}

export function PasswordInput({ id, label, hint, error, optional, className, inputClassName, ...rest }) {
  const generated = useId();
  const fieldId = id ?? `field-${generated}`;
  const [visible, setVisible] = useState(false);
  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} optional={optional} className={className}>
      <div className="relative">
        <input
          id={fieldId}
          type={visible ? "text" : "password"}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={describedBy(fieldId, hint, error)}
          className={cn(controlBase, "h-12 px-4 pr-12", error ? toneError : toneOk, inputClassName)}
          {...rest}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className="absolute right-2 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-ink-mute transition-colors hover:bg-ink/[0.05] hover:text-ink"
        >
          {visible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
        </button>
      </div>
    </FieldShell>
  );
}

export function SelectInput({ id, label, hint, error, optional, options = [], className, selectClassName, ...rest }) {
  const generated = useId();
  const fieldId = id ?? `field-${generated}`;
  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} optional={optional} className={className}>
      <select
        id={fieldId}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={describedBy(fieldId, hint, error)}
        className={cn(
          controlBase,
          "h-12 appearance-none bg-[length:14px] bg-[right_1rem_center] bg-no-repeat px-4 pr-10",
          error ? toneError : toneOk,
          selectClassName,
        )}
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%237c7467' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
        }}
        {...rest}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldShell>
  );
}

export function TextAreaInput({ id, label, hint, error, optional, className, inputClassName, rows = 3, ...rest }) {
  const generated = useId();
  const fieldId = id ?? `field-${generated}`;
  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} optional={optional} className={className}>
      <textarea
        id={fieldId}
        rows={rows}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={describedBy(fieldId, hint, error)}
        className={cn(controlBase, "resize-y px-4 py-3 leading-relaxed", error ? toneError : toneOk, inputClassName)}
        {...rest}
      />
    </FieldShell>
  );
}
