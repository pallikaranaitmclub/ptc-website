"use client";

import { useSelectedLayoutSegment } from "next/navigation";

/**
 * The public header and the <main> landmark for every page except the admin
 * pages, which bring their own header and <main> (src/app/admin/). So an
 * admin page never shows the public site menu, and a phone sees one menu
 * button at most. The footer stays on every page (root layout).
 */
export function PublicChrome({ header, children }: { header: React.ReactNode; children: React.ReactNode }) {
  if (useSelectedLayoutSegment() === "admin") return <>{children}</>;
  return (
    <>
      {header}
      <main id="main" tabIndex={-1} className="flex-1">
        {children}
      </main>
    </>
  );
}
