import type { Metadata } from "next";
import Link from "next/link";
import { MoveButtons } from "@/components/admin/ClubForms";
import { ButtonLinkTo, EmptyState, Notice, PageHeading, cardClass, linkClass } from "@/components/admin/ui";
import { groupResources, resourceKind } from "@/lib/resources/resources";
import { moveResource } from "../../_actions/resources";
import { adminPageData, one } from "../../_lib";

export const metadata: Metadata = { title: "Resources" };

export default async function ResourcesAdminPage({ searchParams }: PageProps<"/admin/resources">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const groups = groupResources(await admin.data.listResources());
  const deleted = one((await searchParams).deleted);
  const add = <ButtonLinkTo href="/admin/resources/new">Add a resource</ButtonLinkTo>;
  return (
    <div className="space-y-8">
      <PageHeading title="Resources" intro="Links on the members' Club resources page: videos, evaluation forms and guides. Only signed-in members see them." action={add} />
      {deleted && <Notice tone="ok">Deleted. Members no longer see it.</Notice>}
      {groups.length === 0 ? (
        <EmptyState action={add}>No resources saved yet.</EmptyState>
      ) : (
        groups.map((g) => (
          <section key={g.value} aria-labelledby={`group-${g.value}`} className="space-y-3">
            <h2 id={`group-${g.value}`} className="text-h3 font-semibold text-loyal-blue">
              {g.label}
            </h2>
            <ol className="space-y-3">
              {g.items.map((r, i) => (
                <li key={r.id} className={`${cardClass} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`} data-testid="resource-row">
                  <div className="min-w-0">
                    <Link href={`/admin/resources/${r.id}`} className={`${linkClass} font-heading`}>
                      {r.title}
                    </Link>
                    <p className="text-small text-ink-soft">{resourceKind(r.url)}</p>
                    {!r.published && <p className="text-small font-semibold text-true-maroon">Draft, members don&apos;t see it</p>}
                  </div>
                  <MoveButtons id={r.id} action={moveResource} label={r.title} first={i === 0} last={i === g.items.length - 1} />
                </li>
              ))}
            </ol>
          </section>
        ))
      )}
    </div>
  );
}
