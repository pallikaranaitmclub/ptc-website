import Link from "next/link";
import type { FormEvent, ReactNode } from "react";
import { ErrorIcon, FieldError, describedBy, inputBase, inputBorder } from "@/components/forms/Fields";
import { buttonClasses } from "@/components/ui/Button";

/**
 * Small building blocks for the admin screens, on the DESIGN.md tokens and
 * the public form styles (48px inputs, label above, errors with an icon).
 */

export const linkClass = "font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline";
export const cardClass = "rounded-card border border-cool-gray bg-white p-4 sm:p-6";

export function PageHeading({ title, intro, action }: { title: string; intro?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-h2 font-bold text-loyal-blue md:text-h1">{title}</h1>
        {intro && <p className="mt-2 max-w-2xl text-ink-soft">{intro}</p>}
      </div>
      {action}
    </div>
  );
}

/** A success or error line. Errors use role="alert", successes role="status"; never colour alone. */
export function Notice({ tone, children, id }: { tone: "ok" | "error" | "info"; children: ReactNode; id?: string }) {
  if (!children) return null;
  const styles =
    tone === "error"
      ? "border-true-maroon text-true-maroon"
      : tone === "ok"
        ? "border-loyal-blue text-loyal-blue"
        : "border-cool-gray text-ink";
  return (
    <div id={id} role={tone === "error" ? "alert" : "status"} className={`flex gap-3 rounded-button border-2 bg-white px-4 py-3 font-semibold ${styles}`}>
      {tone === "error" ? (
        <ErrorIcon />
      ) : (
        <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" className="mt-1 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.5">
          {tone === "ok" ? <path d="M4 10.5l4 4 8-9" /> : <path d="M10 9v6M10 5v1" />}
        </svg>
      )}
      <span>
        {tone === "error" && <span className="sr-only">Error: </span>}
        {children}
      </span>
    </div>
  );
}

export function EmptyState({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-card border border-cool-gray bg-fair-gray p-6">
      <p>{children}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ButtonLinkTo({ href, children, variant = "primary" }: { href: string; children: ReactNode; variant?: "primary" | "secondary" }) {
  return (
    <Link href={href} className={buttonClasses(variant)}>
      {children}
    </Link>
  );
}

type InputProps = {
  id: string;
  name: string;
  label: string;
  defaultValue?: string | number | null;
  error?: string;
  hint?: ReactNode;
  optional?: boolean;
  type?: "text" | "tel" | "email" | "date" | "time" | "number" | "url" | "password";
  autoComplete?: string;
  inputMode?: "text" | "tel" | "email" | "numeric" | "url";
  required?: boolean;
  readOnly?: boolean;
  /** The id of a datalist with suggestions. */
  list?: string;
};

export function Input({ id, name, label, defaultValue, error, hint, optional, type = "text", autoComplete, inputMode, required, readOnly, list }: InputProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = `${id}-error`;
  return (
    <div>
      <label htmlFor={id} className="block font-semibold text-ink">
        {label}
        {optional && <span className="font-normal text-ink-soft"> (optional)</span>}
      </label>
      {hint && (
        <p id={hintId} className="mt-1 text-small text-ink-soft">
          {hint}
        </p>
      )}
      <input
        id={id}
        name={name}
        type={type}
        defaultValue={defaultValue ?? undefined}
        autoComplete={autoComplete}
        inputMode={inputMode}
        required={required}
        readOnly={readOnly}
        list={list}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(hintId, error && errorId)}
        className={`mt-2 ${inputBase} ${inputBorder} ${readOnly ? "bg-fair-gray" : ""}`}
      />
      <FieldError id={errorId}>{error}</FieldError>
    </div>
  );
}

export function TextArea({ id, name, label, defaultValue, error, hint, optional, rows = 5 }: Omit<InputProps, "type"> & { rows?: number }) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = `${id}-error`;
  return (
    <div>
      <label htmlFor={id} className="block font-semibold text-ink">
        {label}
        {optional && <span className="font-normal text-ink-soft"> (optional)</span>}
      </label>
      {hint && (
        <p id={hintId} className="mt-1 text-small text-ink-soft">
          {hint}
        </p>
      )}
      <textarea
        id={id}
        name={name}
        rows={rows}
        defaultValue={defaultValue ?? undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(hintId, error && errorId)}
        className={`mt-2 ${inputBase} ${inputBorder} py-3 leading-normal`}
      />
      <FieldError id={errorId}>{error}</FieldError>
    </div>
  );
}

/** A yes/no switch with a plain explanation under it (a checkbox, so it works without JavaScript). */
export function Switch({ id, name, label, explanation, defaultChecked }: { id: string; name: string; label: string; explanation: ReactNode; defaultChecked: boolean }) {
  return (
    <div className="flex gap-3 rounded-button border border-ink-soft bg-white p-3 has-checked:border-2 has-checked:border-loyal-blue">
      <input id={id} name={name} type="checkbox" defaultChecked={defaultChecked} aria-describedby={`${id}-explain`} className="mt-1 size-6 shrink-0 accent-loyal-blue" />
      <div>
        <label htmlFor={id} className="block cursor-pointer font-semibold text-ink">
          {label}
        </label>
        <p id={`${id}-explain`} className="text-small text-ink-soft">
          {explanation}
        </p>
      </div>
    </div>
  );
}

export function Choice({
  name,
  legend,
  options,
  defaultValue,
  error,
}: {
  name: string;
  legend: string;
  options: readonly { value: string; label: string; hint?: string }[];
  defaultValue: string;
  error?: string;
}) {
  const errorId = `${name}-error`;
  return (
    <fieldset aria-describedby={describedBy(error && errorId)}>
      <legend className="font-semibold text-ink">{legend}</legend>
      <div className="mt-2 grid gap-2">
        {options.map((o) => (
          <label
            key={o.value}
            className="flex min-h-12 cursor-pointer items-start gap-3 rounded-button border border-ink-soft bg-white px-4 py-3 has-checked:border-2 has-checked:border-loyal-blue has-checked:bg-fair-gray"
          >
            <input type="radio" name={name} value={o.value} defaultChecked={o.value === defaultValue} className="mt-1 size-5 shrink-0 accent-loyal-blue" />
            <span>
              <span className="block font-semibold">{o.label}</span>
              {o.hint && <span className="block text-small text-ink-soft">{o.hint}</span>}
            </span>
          </label>
        ))}
      </div>
      <FieldError id={errorId}>{error}</FieldError>
    </fieldset>
  );
}

/** "tel:" and WhatsApp links for a phone number as typed by a guest. */
export function PhoneLinks({ phone, message }: { phone: string; message?: string }) {
  const digits = phone.replace(/\D/g, "");
  const wa = digits.length === 10 ? `91${digits}` : digits;
  const tel = phone.trim().startsWith("+") ? `+${digits}` : digits.length === 10 ? `+91${digits}` : digits;
  return (
    <span className="flex flex-wrap gap-2">
      <a href={`tel:${tel}`} className={buttonClasses("secondary", "min-h-11 px-4 py-2 text-small")}>
        Call {phone}
      </a>
      <a
        href={`https://wa.me/${wa}${message ? `?text=${encodeURIComponent(message)}` : ""}`}
        className={buttonClasses("secondary", "min-h-11 px-4 py-2 text-small")}
      >
        WhatsApp
      </a>
    </span>
  );
}

/** A labelled select, 48px tall, label above (DESIGN.md inputs). */
export function Select({
  id,
  name,
  label,
  options,
  defaultValue,
  error,
  hint,
  placeholder,
}: {
  id: string;
  name: string;
  label: string;
  options: readonly { value: string; label: string }[];
  defaultValue?: string;
  error?: string;
  hint?: ReactNode;
  placeholder?: string;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = `${id}-error`;
  return (
    <div>
      <label htmlFor={id} className="block font-semibold text-ink">
        {label}
      </label>
      {hint && (
        <p id={hintId} className="mt-1 text-small text-ink-soft">
          {hint}
        </p>
      )}
      <select
        id={id}
        name={name}
        defaultValue={defaultValue ?? ""}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(hintId, error && errorId)}
        className={`mt-2 ${inputBase} ${inputBorder} appearance-auto`}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <FieldError id={errorId}>{error}</FieldError>
    </div>
  );
}

/** A file picker with its label, hint and error (newsletter PDF and cover, person photo). */
export function FileField({
  id,
  name,
  accept,
  label,
  hint,
  error,
  optional,
  onChange,
}: {
  id: string;
  name: string;
  accept: string;
  label: string;
  hint: string;
  error?: string;
  optional?: boolean;
  onChange?: (event: FormEvent<HTMLInputElement>) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="block font-semibold text-ink">
        {label}
        {optional && <span className="font-normal text-ink-soft"> (optional)</span>}
      </label>
      <p id={`${id}-hint`} className="mt-1 text-small text-ink-soft">
        {hint}
      </p>
      <input
        id={id}
        name={name}
        type="file"
        accept={accept}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(`${id}-hint`, error && `${id}-error`)}
        onChange={onChange}
        className="mt-2 block w-full rounded-button border border-ink-soft bg-white p-3 text-small file:mr-3 file:min-h-10 file:rounded-button file:border-0 file:bg-loyal-blue file:px-4 file:font-semibold file:text-white"
      />
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </div>
  );
}
