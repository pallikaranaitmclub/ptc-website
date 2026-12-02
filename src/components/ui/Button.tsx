import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

/**
 * Button styles from DESIGN.md: 48px tall, 8px radius, Montserrat 600.
 * Colours stay fixed on hover; hover adds an underline and press nudges the
 * button down (transform only, per the motion rules).
 */
export type ButtonVariant = "primary" | "secondary" | "onBlue" | "outlineOnBlue";

const base =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-button px-6 py-3 text-center font-heading text-body font-semibold leading-tight " +
  "underline-offset-4 hover:underline active:translate-y-px transition-transform duration-150 ease-out " +
  "disabled:cursor-not-allowed disabled:opacity-60 disabled:no-underline aria-disabled:pointer-events-none aria-disabled:opacity-60";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-loyal-blue text-white",
  secondary: "border-2 border-loyal-blue bg-white text-loyal-blue",
  onBlue: "bg-happy-yellow text-loyal-blue",
  outlineOnBlue: "border-2 border-white text-white",
};

export function buttonClasses(variant: ButtonVariant, extra = ""): string {
  return `${base} ${variants[variant]} ${extra}`.trim();
}

type ButtonLinkProps = Omit<ComponentProps<typeof Link>, "className"> & {
  variant: ButtonVariant;
  className?: string;
  children: ReactNode;
};

export function ButtonLink({ variant, className, children, ...props }: ButtonLinkProps) {
  return (
    <Link className={buttonClasses(variant, className)} {...props}>
      {children}
    </Link>
  );
}

/** A small speech bubble drawn in line. Decorative only. */
export function ChatIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <path d="M4 5h16v11H9l-5 4z" />
    </svg>
  );
}
