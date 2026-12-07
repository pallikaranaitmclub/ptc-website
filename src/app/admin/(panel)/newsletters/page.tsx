import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLinkTo, EmptyState, Notice, PageHeading, cardClass, linkClass } from "@/components/admin/ui";
import { monthYear } from "@/lib/content/gallery";
import { adminPageData, one } from "../../_lib";

export const metadata: Metadata = { title: "Newsletters" };

export default async function NewslettersAdminPage({ searchParams }: PageProps<"/admin/newsletters">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const issues = await admin.data.listNewsletters();
  const deleted = one((await searchParams).deleted);
  return (
    <div className="space-y-8">
      <PageHeading
        title="Newsletters"
        intro="Issues of The Pallikaranai Pulse. A draft issue and its PDF stay private; publishing puts both on the Newsletter page."
        action={<ButtonLinkTo href="/admin/newsletters/new">Add an issue</ButtonLinkTo>}
      />
      {deleted && <Notice tone="ok">Deleted. The issue and its files are gone.</Notice>}
      {issues.length === 0 ? (
        <EmptyState action={<ButtonLinkTo href="/admin/newsletters/new">Add an issue</ButtonLinkTo>}>No issues saved yet.</EmptyState>
      ) : (
        <ul className="space-y-3" aria-label="Issues">
          {issues.map((n) => (
            <li key={n.id} className={cardClass} data-testid="issue-row">
              <Link href={`/admin/newsletters/${n.id}`} className={`${linkClass} font-heading`}>
                Issue {n.issueNumber}: {n.title}
              </Link>
              {n.publishedOn && <p className="text-small text-ink-soft">{monthYear(n.publishedOn)}</p>}
              <p className={`text-small font-semibold ${n.published ? "text-loyal-blue" : "text-true-maroon"}`}>
                {n.published ? "On the website" : "Draft, not on the website"}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
