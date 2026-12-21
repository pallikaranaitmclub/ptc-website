import Link from "next/link";
import { CheckboxField } from "@/components/forms/Fields";

/**
 * The guest consent line and the email opt-in, word for word the same on
 * /visit and on the guest check-in at /m/<code>. Change the words here only,
 * and only with the privacy page.
 */

export function GuestConsentCheckbox({ id, error }: { id: string; error?: string }) {
  return (
    <CheckboxField id={id} name="consent" error={error}>
      I agree that the club may contact me about my visit.{" "}
      <Link href="/privacy" className="font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline">
        See how we use your details.
      </Link>
    </CheckboxField>
  );
}

export function GuestOptInCheckbox({ id }: { id: string }) {
  return (
    <CheckboxField id={id} name="email_opt_in" optional>
      Email me about future meetings{" "}
      <span className="text-ink-soft">(optional: a thank-you after your visit and an invitation to come again; every email has a stop link)</span>
    </CheckboxField>
  );
}
