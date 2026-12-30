"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { foldedMenuScrollClass } from "@/components/ui/menu-panel";
import { viewWebsiteClass } from "./header-classes";

export const ADMIN_NAV = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/visitors", label: "Visitors" },
  { href: "/admin/guests", label: "Guests and RSVPs" },
  { href: "/admin/feedback", label: "Feedback" },
  { href: "/admin/messages", label: "Messages" },
  { href: "/admin/guestbook", label: "Guestbook" },
  { href: "/admin/meetings", label: "Meetings" },
  { href: "/admin/role-report", label: "Role report" },
  { href: "/admin/awards", label: "Awards" },
  { href: "/admin/journey", label: "Journey" },
  { href: "/admin/faqs", label: "FAQs" },
  { href: "/admin/testimonials", label: "Testimonials" },
  { href: "/admin/excom", label: "ExCom" },
  { href: "/admin/gallery", label: "Gallery" },
  { href: "/admin/newsletters", label: "Newsletters" },
  { href: "/admin/resources", label: "Resources" },
  { href: "/admin/people", label: "People" },
  { href: "/admin/birthdays", label: "Birthdays" },
  { href: "/admin/settings", label: "Settings" },
  { href: "/admin/team", label: "Team" },
] as const;

/**
 * The admin menu, inside the admin header. Below 1024px the links, "View
 * website" and "Sign out" fold behind one "Admin menu" button; from 1024px
 * they show as a second row of the header.
 */
export function AdminNav({ signOut }: { signOut: (formData: FormData) => void | Promise<void> }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(pathname);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const current = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(`${href}/`));

  return (
    <nav aria-label="Admin" className="flex items-center lg:order-last lg:w-full">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-12 items-center gap-2 rounded-button border-2 border-loyal-blue bg-white px-4 font-heading font-semibold text-loyal-blue active:translate-y-px lg:hidden"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
          {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
        Admin menu
      </button>
      <div
        id={listId}
        className={`${
          open ? "flex" : "hidden"
        } absolute inset-x-0 top-full flex-col border-b border-cool-gray bg-white px-4 py-2 md:px-6 lg:static lg:flex lg:w-full lg:flex-row lg:items-center lg:justify-between lg:border-0 lg:p-0 ${foldedMenuScrollClass}`}
      >
        <ul className="flex flex-col lg:flex-row lg:flex-wrap lg:gap-1">
          {ADMIN_NAV.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={current(item.href) ? "page" : undefined}
                className={`flex min-h-12 items-center rounded-button px-3 font-heading font-semibold underline-offset-[6px] hover:underline lg:text-small ${
                  current(item.href) ? "text-true-maroon underline decoration-2" : "text-loyal-blue"
                }`}
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex flex-col border-t border-cool-gray pt-2 lg:flex-row lg:items-center lg:gap-1 lg:border-0 lg:pt-0">
          <Link href="/" className={viewWebsiteClass}>
            View website
          </Link>
          <form action={signOut}>
            <button type="submit" className="min-h-12 rounded-button px-3 font-heading font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline lg:text-small">
              Sign out
            </button>
          </form>
        </div>
      </div>
    </nav>
  );
}
