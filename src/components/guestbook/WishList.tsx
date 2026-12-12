import type { CSSProperties } from "react";
import type { Wish } from "@/lib/content/types";
import { formatInIndia } from "@/lib/datetime";
import { noteStyle } from "./note-style";

/**
 * Approved wishes as handwritten notes pinned to a card. React escapes the
 * text, so any HTML in a wish shows as typed; line breaks are kept with
 * white-space: pre-line. Each note's tilt and ink come from its id, so they
 * stay the same on every visit; the tilt is dropped under reduced motion.
 */
export function WishList({ wishes, label }: { wishes: Wish[]; label: string }) {
  return (
    <ul aria-label={label} className="grid gap-x-6 gap-y-8 pt-3 sm:grid-cols-2 lg:grid-cols-3">
      {wishes.map((w) => {
        const { tilt, ink } = noteStyle(w.id);
        return (
          <li
            key={w.id}
            style={{ "--tilt": `${tilt}deg`, "--ink": ink } as CSSProperties}
            className="relative flex flex-col rounded-card border border-cool-gray bg-white px-5 pt-7 pb-5 shadow-[0_2px_8px_rgb(31_41_51/0.08)] motion-safe:rotate-(--tilt) motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out motion-safe:hover:rotate-0 md:px-6"
          >
            <span aria-hidden="true" className="absolute -top-3 left-1/2 h-6 w-20 -translate-x-1/2 -rotate-2 rounded-sm bg-happy-yellow/80" />
            <p className="font-hand text-[1.625rem] leading-snug whitespace-pre-line [overflow-wrap:anywhere] text-(--ink)">
              {w.message}
            </p>
            <div className="mt-auto pt-4 text-right">
              <p className="font-hand text-[1.5rem] leading-tight [overflow-wrap:anywhere] text-(--ink)">
                <span aria-hidden="true">~ </span>
                {w.name}
              </p>
              <p className="text-small text-ink-soft">
                {w.relation && <span>{w.relation} · </span>}
                <time dateTime={w.createdAt}>{formatInIndia(w.createdAt, "shortDate")}</time>
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
