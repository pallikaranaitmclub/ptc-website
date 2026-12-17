import type { ReactNode } from "react";

/**
 * Form controls from DESIGN.md: 48px inputs, a visible label above, a 1px
 * ink-soft border, and errors in true-maroon with an icon (never colour
 * alone). Every error and hint is tied to its input with aria-describedby.
 */

export const inputBase =
  "block min-h-12 w-full rounded-button border bg-white px-4 py-2 text-body text-ink " +
  "placeholder:text-ink-soft aria-invalid:border-2 aria-invalid:border-true-maroon";
export const inputBorder = "border-ink-soft";

export function ErrorIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" className="mt-1 shrink-0" fill="currentColor">
      <path d="M10 1.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Zm-.9 4.25h1.8v5.5H9.1v-5.5Zm0 7h1.8v1.8H9.1v-1.8Z" />
    </svg>
  );
}

export function FieldError({ id, children }: { id: string; children?: ReactNode }) {
  if (!children) return null;
  return (
    <p id={id} className="mt-2 flex gap-2 font-semibold text-true-maroon">
      <ErrorIcon />
      <span>
        <span className="sr-only">Error: </span>
        {children}
      </span>
    </p>
  );
}

export function describedBy(...ids: (string | false | null | undefined)[]): string | undefined {
  const list = ids.filter(Boolean);
  return list.length > 0 ? list.join(" ") : undefined;
}

function Label({ htmlFor, label, optional }: { htmlFor: string; label: string; optional?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="block font-semibold text-ink">
      {label}
      {optional && <span className="font-normal text-ink-soft"> (optional)</span>}
    </label>
  );
}

type TextFieldProps = {
  id: string;
  name: string;
  label: string;
  error?: string;
  hint?: ReactNode;
  optional?: boolean;
  /** Not required on its own and not marked "(optional)": a shared rule above says what is needed. */
  ruleBound?: boolean;
  type?: "text" | "tel" | "email";
  autoComplete?: string;
  inputMode?: "text" | "tel" | "email";
  /** Extra ids for aria-describedby, such as a shared rule. */
  describedByExtra?: string;
  /** Mark invalid without an error of its own (a shared rule failed). */
  invalid?: boolean;
};

export function TextField({
  id,
  name,
  label,
  error,
  hint,
  optional,
  ruleBound,
  type = "text",
  autoComplete,
  inputMode,
  describedByExtra,
  invalid,
}: TextFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = `${id}-error`;
  return (
    <div>
      <Label htmlFor={id} label={label} optional={optional} />
      {hint && (
        <p id={hintId} className="mt-1 text-small text-ink-soft">
          {hint}
        </p>
      )}
      <input
        id={id}
        name={name}
        type={type}
        autoComplete={autoComplete}
        inputMode={inputMode}
        aria-required={optional || ruleBound ? undefined : true}
        aria-invalid={error || invalid ? true : undefined}
        aria-describedby={describedBy(hintId, describedByExtra, error && errorId)}
        className={`mt-2 ${inputBase} ${inputBorder}`}
      />
      <FieldError id={errorId}>{error}</FieldError>
    </div>
  );
}

type TextAreaProps = {
  id: string;
  name: string;
  label: string;
  error?: string;
  counter: ReactNode;
  counterId: string;
  onInput: (length: number) => void;
};

export function TextAreaField({ id, name, label, error, counter, counterId, onInput }: TextAreaProps) {
  const errorId = `${id}-error`;
  return (
    <div>
      <Label htmlFor={id} label={label} />
      <textarea
        id={id}
        name={name}
        rows={6}
        aria-required
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(counterId, error && errorId)}
        onInput={(e) => onInput([...e.currentTarget.value].length)}
        className={`mt-2 ${inputBase} ${inputBorder} py-3 leading-normal`}
      />
      {counter}
      <FieldError id={errorId}>{error}</FieldError>
    </div>
  );
}

type SelectFieldProps = {
  id: string;
  name: string;
  label: string;
  options: readonly string[];
  error?: string;
  optional?: boolean;
  /** Preselected option; without it the empty "Choose one" option is selected. */
  defaultValue?: string;
};

export function SelectField({ id, name, label, options, error, optional, defaultValue }: SelectFieldProps) {
  const errorId = `${id}-error`;
  return (
    <div>
      <Label htmlFor={id} label={label} optional={optional} />
      <select
        id={id}
        name={name}
        defaultValue={defaultValue ?? ""}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(error && errorId)}
        className={`mt-2 ${inputBase} ${inputBorder} appearance-auto`}
      >
        {defaultValue === undefined && <option value="">Choose one</option>}
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      <FieldError id={errorId}>{error}</FieldError>
    </div>
  );
}

type RadioGroupProps = {
  name: string;
  legend: string;
  options: readonly { value: string; label: string }[];
  defaultValue?: string;
  error?: string;
};

export function RadioGroup({ name, legend, options, defaultValue, error }: RadioGroupProps) {
  const errorId = `${name}-error`;
  return (
    <fieldset aria-describedby={describedBy(error && errorId)}>
      <legend className="font-semibold text-ink">{legend}</legend>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {options.map((o) => (
          <label
            key={o.value}
            className="flex min-h-12 cursor-pointer items-center gap-3 rounded-button border border-ink-soft bg-white px-4 py-2 has-checked:border-2 has-checked:border-loyal-blue has-checked:bg-fair-gray"
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              defaultChecked={o.value === defaultValue}
              className="size-5 shrink-0 accent-loyal-blue"
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      <FieldError id={errorId}>{error}</FieldError>
    </fieldset>
  );
}

type CheckboxProps = {
  id: string;
  name: string;
  error?: string;
  /** An unticked box is a fine answer (no aria-required). */
  optional?: boolean;
  children: ReactNode;
};

export function CheckboxField({ id, name, error, optional, children }: CheckboxProps) {
  const errorId = `${id}-error`;
  return (
    <div>
      <div className="flex items-start gap-3">
        <input
          id={id}
          name={name}
          type="checkbox"
          value="yes"
          aria-required={optional ? undefined : true}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(error && errorId)}
          className="mt-1 size-6 shrink-0 accent-loyal-blue"
        />
        <label htmlFor={id} className="cursor-pointer">
          {children}
        </label>
      </div>
      <FieldError id={errorId}>{error}</FieldError>
    </div>
  );
}

/** Hidden from people and screen readers; bots tend to fill it in. */
export function Honeypot({ name }: { name: string }) {
  return (
    <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
      <label htmlFor={`hp-${name}`}>Leave this empty</label>
      <input id={`hp-${name}`} name={name} type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
    </div>
  );
}

export function SubmitButton({ pending, children }: { pending: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      aria-disabled={pending || undefined}
      className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-button bg-loyal-blue px-6 py-3 font-heading font-semibold text-white underline-offset-4 transition-transform duration-150 ease-out hover:underline active:translate-y-px aria-disabled:cursor-wait aria-disabled:opacity-60 sm:w-auto"
    >
      {pending ? "Sending..." : children}
    </button>
  );
}

/** A form-level message: errors as role=alert with the icon. */
export function FormAlert({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div role="alert" className="flex gap-3 rounded-button border-2 border-true-maroon bg-white p-4 text-true-maroon">
      <ErrorIcon />
      <div>
        <p className="font-semibold">{message}</p>
        {children}
      </div>
    </div>
  );
}
