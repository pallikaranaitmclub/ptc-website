import type { Wish } from "@/lib/content/types";
import { formatInIndia } from "@/lib/datetime";

/**
 * Approved wishes as plain text. React escapes the text, so any HTML in a
 * wish shows as typed; line breaks are kept with white-space: pre-line.
 */
export function WishList({ wishes, label }: { wishes: Wish[]; label: string }) {
  return (
    <ul aria-label={label} className="grid gap-4 md:grid-cols-2">
      {wishes.map((w) => (
        <li key={w.id} className="flex flex-col rounded-card border border-l-4 border-cool-gray border-l-true-maroon bg-white p-5 md:p-6">
          <p className="whitespace-pre-line [overflow-wrap:anywhere] text-ink">{w.message}</p>
          <div className="mt-4 border-t border-cool-gray pt-3">
            <p className="font-heading font-semibold [overflow-wrap:anywhere] text-loyal-blue">{w.name}</p>
            <p className="text-small text-ink-soft">
              {w.relation && <span>{w.relation} · </span>}
              <time dateTime={w.createdAt}>{formatInIndia(w.createdAt, "shortDate")}</time>
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
