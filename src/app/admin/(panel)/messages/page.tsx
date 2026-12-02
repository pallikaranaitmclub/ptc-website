import type { Metadata } from "next";
import { HandledToggle } from "@/components/admin/Toggles";
import { EmptyState, PageHeading, PhoneLinks, cardClass } from "@/components/admin/ui";
import { buttonClasses } from "@/components/ui/Button";
import { formatInIndia } from "@/lib/datetime";
import { setMessageHandled } from "../../_actions/inbox";
import { adminPageData } from "../../_lib";

export const metadata: Metadata = { title: "Messages" };

export default async function MessagesPage() {
  const admin = await adminPageData();
  if (!admin) return null;
  const messages = await admin.data.listContactMessages();
  return (
    <div className="space-y-8">
      <PageHeading title="Messages" intro="Messages from the Contact page, newest first. Reply, then mark them as answered." />
      {messages.length === 0 ? (
        <EmptyState>No messages yet. Messages from the Contact page show here.</EmptyState>
      ) : (
        <ul className="space-y-3" aria-label="Contact messages">
          {messages.map((m) => (
            <li key={m.id} className={`${cardClass} space-y-3`} data-testid="message-row">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-heading text-h3 font-semibold text-ink">{m.fullName}</p>
                <p className="font-semibold">{m.handled ? "Answered" : "New"}</p>
              </div>
              <p className="text-small text-ink-soft">
                {formatInIndia(m.createdAt, "shortDate")}, {formatInIndia(m.createdAt, "time")}
              </p>
              <p className="whitespace-pre-line">{m.message}</p>
              <div className="flex flex-wrap gap-2">
                {m.email && (
                  <a
                    href={`mailto:${m.email}?subject=${encodeURIComponent("Your message to Pallikaranai Toastmasters Club")}`}
                    className={buttonClasses("secondary", "min-h-11 px-4 py-2 text-small")}
                  >
                    Email {m.email}
                  </a>
                )}
                {m.phone && <PhoneLinks phone={m.phone} message={`Hi ${m.fullName}, thank you for your message to Pallikaranai Toastmasters Club.`} />}
              </div>
              <HandledToggle id={m.id} handled={m.handled} action={setMessageHandled} doneLabel="Mark as answered" name={m.fullName} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
