import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLinkTo, EmptyState, Notice, PageHeading, cardClass, linkClass } from "@/components/admin/ui";
import { roleRank } from "@/lib/content/club";
import { termName } from "@/lib/content/officer-terms";
import { adminPageData, one } from "../../_lib";

export const metadata: Metadata = { title: "ExCom" };

export default async function ExcomAdminPage({ searchParams }: PageProps<"/admin/excom">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const [officers, people] = await Promise.all([admin.data.listOfficers(), admin.data.listPeople()]);
  const shown = new Set(people.filter((p) => p.consentProfile).map((p) => p.id));
  const terms = [...new Set(officers.map((o) => o.termLabel))];
  const deleted = one((await searchParams).deleted);
  return (
    <div className="space-y-8">
      <PageHeading
        title="ExCom"
        intro="Officers for each term, on the Our ExCom page. The newest term shows first."
        action={<ButtonLinkTo href="/admin/excom/new">Add an officer</ButtonLinkTo>}
      />
      <Notice tone="info">
        Phone, email and photo follow each person&rsquo;s switches on the{" "}
        <Link href="/admin/people" className={linkClass}>
          People
        </Link>{" "}
        page. An officer whose &ldquo;Show this person on the website&rdquo; switch is off is not shown at all.
      </Notice>
      {deleted && <Notice tone="ok">Deleted. It is no longer on the website.</Notice>}
      {officers.length === 0 ? (
        <EmptyState action={<ButtonLinkTo href="/admin/excom/new">Add an officer</ButtonLinkTo>}>No officers saved yet. The page shows the club contact until you add them.</EmptyState>
      ) : (
        terms.map((term) => (
          <section key={term} aria-labelledby={`term-${term}`} className="space-y-3">
            <h2 id={`term-${term}`} className="text-h3 font-semibold text-loyal-blue md:text-h3-lg">
              Term {termName(term)}
            </h2>
            <ul className="space-y-3" aria-label={`Officers ${term}`}>
              {officers
                .filter((o) => o.termLabel === term)
                .sort((a, b) => roleRank(a.role) - roleRank(b.role) || a.sortOrder - b.sortOrder)
                .map((o) => (
                  <li key={o.id} className={`${cardClass} flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between`} data-testid="officer-row">
                    <div>
                      <Link href={`/admin/excom/${o.id}`} className={`${linkClass} font-heading`}>
                        {o.role}: {o.personName ?? "Unknown person"}
                      </Link>
                    </div>
                    <p className={`text-small font-semibold ${shown.has(o.personId) ? "text-loyal-blue" : "text-true-maroon"}`}>
                      {shown.has(o.personId) ? "On the website" : "Not shown: their People switch is off"}
                    </p>
                  </li>
                ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
