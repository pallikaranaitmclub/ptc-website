"use client";

import { useState } from "react";

/**
 * Light map card. The Google Maps frame loads only after the visitor asks,
 * which keeps the page fast and sends nothing to Google before that.
 */
export function MapCard({ embedUrl, directionsUrl, venueName }: { embedUrl: string; directionsUrl: string; venueName: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="overflow-hidden rounded-card border border-cool-gray bg-white">
      <div className="relative aspect-[16/10] bg-fair-gray md:aspect-[4/3]">
        {shown ? (
          <>
            <p className="absolute inset-0 flex items-center justify-center text-ink-soft" aria-hidden="true">
              Loading map…
            </p>
            <iframe
              src={embedUrl}
              title={`Map showing ${venueName}`}
              className="relative h-full w-full border-0"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
            <p className="max-w-xs text-small text-ink-soft">The map comes from Google Maps and loads only when you ask for it.</p>
            <button
              type="button"
              onClick={() => setShown(true)}
              className="inline-flex min-h-12 items-center rounded-button border-2 border-loyal-blue bg-white px-6 font-heading font-semibold text-loyal-blue underline-offset-4 hover:underline active:translate-y-px"
            >
              Show map
            </button>
          </div>
        )}
      </div>
      <div className="border-t border-cool-gray p-4">
        <a href={directionsUrl} className="inline-flex min-h-11 items-center font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline">
          Get directions in Google Maps
        </a>
      </div>
    </div>
  );
}
