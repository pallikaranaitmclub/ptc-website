import type { Metadata } from "next";

// Admin pages read the session on every request, so they block instead of
// prerendering (node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/02-route-segment-config/instant.md).
export const instant = false;

export const metadata: Metadata = {
  title: { default: "Club admin", template: "%s | Club admin" },
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

/** Admin pages: their own header (AdminHeader in the (auth) and (panel) layouts), never the public site menu. */
export default function AdminRootLayout({ children }: LayoutProps<"/admin">) {
  return <div className="flex flex-1 flex-col bg-white">{children}</div>;
}
