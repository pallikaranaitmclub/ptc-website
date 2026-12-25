import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Notice, cardClass, linkClass } from "@/components/admin/ui";
import { getMemberContext } from "@/lib/members/auth";
import { MEMBER_MESSAGES } from "@/lib/members/messages";
import type { MemberData } from "@/lib/members/types";
import { groupResources, resourceKind } from "@/lib/resources/resources";

export const metadata: Metadata = { title: "Club resources" };

async function ResourceGroups({ data }: { data: MemberData }) {
  const resources = await data.clubResources().catch(() => null);
  if (resources === null) return <Notice tone="error">{MEMBER_MESSAGES.unavailable}</Notice>;
  if (resources.length === 0) return <p className="text-ink-soft">Nothing here yet. Ask the VPE for a video or a form you need.</p>;
  return groupResources(resources).map((g) => (
    <section key={g.value} aria-labelledby={`group-${g.value}`} className={`${cardClass} space-y-2`} data-testid="resource-group">
      <h2 id={`group-${g.value}`} className="text-h3 font-semibold text-loyal-blue">
        {g.label}
      </h2>
      <ul className="divide-y divide-cool-gray">
        {g.items.map((r) => (
          <li key={r.id} className="py-3">
            <a href={r.url} target="_blank" rel="noopener noreferrer" className={`${linkClass} inline-flex min-h-11 items-center`}>
              <span>
                {r.title}
                <span className="sr-only"> (opens in a new tab)</span>
              </span>
            </a>
            {r.note && <p>{r.note}</p>}
            <p className="text-small text-ink-soft">{resourceKind(r.url)}</p>
          </li>
        ))}
      </ul>
    </section>
  ));
}

/** Club resources: links to videos, forms and guides, for signed-in members (member_club_resources). */
export default async function ClubResourcesPage() {
  const ctx = await getMemberContext();
  if (ctx.state === "signed_out" || ctx.state === "not_configured") redirect("/members/login");
  return (
    <>
      <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">Club resources</h1>
      <p className="mt-4 text-ink-soft">Videos, forms and guides to help you prepare. Each one opens on its own website.</p>
      <div className="mt-8 space-y-8">
        {ctx.state === "member" ? (
          <ResourceGroups data={ctx.data} />
        ) : (
          <Notice tone={ctx.state === "not_linked" ? "info" : "error"}>{ctx.state === "not_linked" ? MEMBER_MESSAGES.notLinked : MEMBER_MESSAGES.unavailable}</Notice>
        )}
      </div>
      <p className="mt-10">
        <Link href="/members" className={`${linkClass} inline-flex min-h-11 items-center`}>
          Back to My profile
        </Link>
      </p>
    </>
  );
}
