"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useState } from "react";

export const ADMIN_NAV = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/guests", label: "Guests and RSVPs" },
  { href: "/admin/messages", label: "Messages" },
  { href: "/admin/guestbook", label: "Guestbook" },
  { href: "/admin/meetings", label: "Meetings" },
  { href: "/admin/people", label: "People" },
  { href: "/admin/settings", label: "Settings" },
  { href: "/admin/team", label: "Team" },
] as const;

/** The admin menu. Below 1024px it folds behind an "Admin menu" button. */
export function AdminNav({ signOut }: { signOut: (formData: FormData) => void | Promise<void> }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(pathname);
  const listId = useId();
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }
  const current = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(`${href}/`));

  return (
    <nav aria-label="Admin" className="border-b border-cool-gray bg-fair-gray">
      <div className="mx-auto flex w-full max-w-content flex-col px-4 md:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center justify-between py-2 lg:hidden">
          <span className="font-heading font-semibold text-loyal-blue">Club admin</span>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((v) => !v)}
            className="inline-flex min-h-12 items-center gap-2 rounded-button border-2 border-loyal-blue bg-white px-4 font-heading font-semibold text-loyal-blue"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
            Admin menu
          </button>
        </div>
        <ul id={listId} className={`${open ? "flex" : "hidden"} flex-col pb-2 lg:flex lg:flex-row lg:flex-wrap lg:gap-1 lg:py-2`}>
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
        <form action={signOut} className={`${open ? "block" : "hidden"} pb-3 lg:block lg:pb-0`}>
          <button type="submit" className="min-h-12 rounded-button px-3 font-heading font-semibold text-loyal-blue underline underline-offset-4 hover:no-underline lg:text-small">
            Sign out
          </button>
        </form>
      </div>
    </nav>
  );
}
