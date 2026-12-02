import { MESSAGES } from "@/lib/forms/fields";
import { FormAlert } from "./Fields";

/** Shown in place of a form when the site is missing a setting it needs. */
export function FormNotAvailable({ whatsappHref }: { whatsappHref: string }) {
  return (
    <FormAlert message={MESSAGES.generic}>
      <a className="mt-2 inline-flex min-h-11 items-center font-semibold text-loyal-blue underline underline-offset-4" href={whatsappHref}>
        Message us on WhatsApp
      </a>
    </FormAlert>
  );
}
