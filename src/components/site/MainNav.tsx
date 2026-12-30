"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { foldedMenuScrollClass } from "@/components/ui/menu-panel";
import { MORE_ITEMS, NAV_ITEMS } from "./nav-items";

/**
 * Main navigation. Below 1024px the links sit behind a menu button;
 * from 1024px they show in a row. The four primary links come first; the
 * other pages sit in a "More" group (a details element, so it opens
 * without JavaScript too).
 */
export function MainNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const listId = useId();

  // Close the menu after navigating.
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
    setMoreOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        setMoreOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // More may have been opened before the page finished loading (the browser opens
  // <details> on its own, and onToggle was not listening yet): pick that up, so
  // the closing rules below apply to it too.
  useEffect(() => {
    if (moreRef.current?.open) setMoreOpen(true);
  }, []);

  // The More group closes on Escape (focus back on More), on a click outside it,
  // and when focus leaves it. With the small-screen menu open, Escape closes the
  // whole menu instead (above).
  useEffect(() => {
    if (!moreOpen) return;
    const details = moreRef.current;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || open) return;
      setMoreOpen(false);
      summaryRef.current?.focus();
    }
    function onPointer(event: PointerEvent) {
      if (details && !details.contains(event.target as Node)) setMoreOpen(false);
    }
    function onFocusOut(event: FocusEvent) {
      const next = event.relatedTarget as Node | null;
      if (next && details && !details.contains(next)) setMoreOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    details?.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      details?.removeEventListener("focusout", onFocusOut);
    };
  }, [moreOpen, open]);

  const linkClass = (current: boolean) =>
    `flex min-h-12 items-center rounded-button px-3 font-heading text-body font-semibold underline-offset-[6px] hover:underline lg:text-small ${
      current ? "text-true-maroon underline decoration-2" : "text-loyal-blue"
    }`;
  const moreCurrent = MORE_ITEMS.some((item) => item.href === pathname);

  return (
    <nav aria-label="Main" className="flex items-center">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex size-12 shrink-0 items-center justify-center rounded-button border-2 border-loyal-blue text-loyal-blue active:translate-y-px lg:hidden"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
          {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
        <span className="sr-only">Menu</span>
      </button>

      <ul
        id={listId}
        className={`${
          open ? "flex" : "hidden"
        } absolute inset-x-0 top-full flex-col border-b border-cool-gray bg-white px-4 py-2 md:px-6 lg:static lg:flex lg:flex-row lg:items-center lg:gap-1 lg:border-0 lg:p-0 ${foldedMenuScrollClass}`}
      >
        {NAV_ITEMS.map((item) => {
          const current = item.href === pathname;
          return (
            <li key={item.href}>
              <Link href={item.href} aria-current={current ? "page" : undefined} className={linkClass(current)}>
                {item.label}
              </Link>
            </li>
          );
        })}
        <li className="lg:relative">
          <details ref={moreRef} open={moreOpen} onToggle={(e) => setMoreOpen(e.currentTarget.open)} className="group">
            <summary ref={summaryRef} className={`${linkClass(moreCurrent)} cursor-pointer list-none gap-2 [&::-webkit-details-marker]:hidden`}>
              More
              <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" className="shrink-0 transition-transform duration-200 ease-out group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path d="M5 7.5l5 5 5-5" />
              </svg>
            </summary>
            <ul className="border-l-2 border-cool-gray pl-3 lg:absolute lg:right-0 lg:mt-1 lg:w-64 lg:rounded-card lg:border lg:border-cool-gray lg:bg-white lg:p-2 lg:shadow-[0_8px_24px_rgba(0,65,101,0.10)]">
              {MORE_ITEMS.map((item) => {
                const current = item.href === pathname;
                return (
                  <li key={item.href}>
                    <Link href={item.href} aria-current={current ? "page" : undefined} className={linkClass(current)}>
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </details>
        </li>
      </ul>
    </nav>
  );
}
