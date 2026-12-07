import { ButtonLink, ChatIcon } from "@/components/ui/Button";

/** The two calls to action used across the page. */
export function CtaButtons({ whatsappUrl, onBlue = false }: { whatsappUrl: string; onBlue?: boolean }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      <ButtonLink href="/visit" variant={onBlue ? "onBlue" : "primary"}>
        Visit as a guest
      </ButtonLink>
      <ButtonLink href={whatsappUrl} variant={onBlue ? "outlineOnBlue" : "secondary"}>
        <ChatIcon />
        Chat on WhatsApp
      </ButtonLink>
    </div>
  );
}
