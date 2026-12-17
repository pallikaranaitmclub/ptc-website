"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { NOT_FOUND_MARKER, buildVisitPayload, sendVisit } from "@/lib/visits/beacon";

/**
 * Counts a page view each time the visitor opens a page (src/lib/visits/).
 * Fires on a real navigation only: the first load, then each change of the
 * path. Router prefetches never change the path, and a page the browser
 * prerenders waits until it is shown. Admin pages, the email pages (a stop
 * link's path holds the member's token), the not-found page, Do Not
 * Track and Global Privacy Control send nothing. No cookies. Renders nothing.
 */
export function VisitBeacon() {
  const pathname = usePathname();
  const landing = useRef(true);
  const last = useRef<string | null>(null);

  useEffect(() => {
    if (!pathname || last.current === pathname) return;
    last.current = pathname;
    const isLanding = landing.current;
    landing.current = false;
    const send = () => {
      try {
        const nav = window.navigator as Navigator & { globalPrivacyControl?: boolean };
        const payload = buildVisitPayload({
          pathname,
          search: window.location.search,
          referrer: document.referrer,
          ownHost: window.location.hostname,
          screenWidth: window.screen?.width ?? 0,
          doNotTrack: nav.doNotTrack,
          globalPrivacyControl: nav.globalPrivacyControl,
          prerendering: false,
          landing: isLanding,
          notFound: document.querySelector(`[${NOT_FOUND_MARKER}]`) !== null,
        });
        if (!payload) return;
        sendVisit(payload, {
          sendBeacon: typeof nav.sendBeacon === "function" ? (url, data) => nav.sendBeacon(url, data) : undefined,
          fetch: typeof window.fetch === "function" ? (url, init) => window.fetch(url, init) : undefined,
        });
      } catch {
        // never break the page for a visit count
      }
    };
    if ((document as Document & { prerendering?: boolean }).prerendering) {
      document.addEventListener("prerenderingchange", send, { once: true });
      return;
    }
    send();
  }, [pathname]);

  return null;
}
