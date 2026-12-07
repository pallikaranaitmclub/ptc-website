import Image from "next/image";
import { cardClass, h2Class } from "@/components/club/styles";
import { Section } from "@/components/ui/Section";
import { mediaUrl } from "@/lib/content/media";
import type { LeaderMessage } from "@/lib/content/types";

/**
 * "Messages from our leaders": short messages from the District and club
 * leaders of a meeting. The read door sends only people who agreed to be
 * shown, and a photo only with photo consent. Plain text (React escapes it),
 * line breaks kept. Nothing at all when there are no messages. Photos have a
 * fixed size, so nothing moves while they load.
 */
export function LeaderMessages({ messages, id = "leaders-title", tone = "white" }: { messages: readonly LeaderMessage[]; id?: string; tone?: "white" | "fair" }) {
  if (messages.length === 0) return null;
  return (
    <Section labelledBy={id} tone={tone}>
      <h2 id={id} className={h2Class}>
        Messages from our leaders
      </h2>
      <ul className="mt-8 grid gap-6 md:grid-cols-2" data-testid="leader-messages">
        {messages.map((m, i) => {
          const photo = mediaUrl(m.photoPath);
          return (
            <li key={`${m.name}-${i}`} className={`${cardClass} min-w-0`}>
              <div className="flex items-center gap-4">
                {photo && (
                  <Image src={photo} alt={`Photo of ${m.name}`} width={64} height={64} unoptimized className="size-16 shrink-0 rounded-full object-cover" />
                )}
                <div className="min-w-0">
                  <h3 className="font-heading text-h3 font-semibold break-words text-loyal-blue">{m.name}</h3>
                  <p className="text-small font-semibold tracking-wide text-true-maroon uppercase">{m.role}</p>
                </div>
              </div>
              <blockquote className="mt-4 border-l-4 border-true-maroon pl-4">
                <p className="whitespace-pre-line break-words">{m.message}</p>
              </blockquote>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
