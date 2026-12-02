import type { Metadata } from "next";
import Link from "next/link";
import { MoveButtons } from "@/components/admin/ClubForms";
import { ButtonLinkTo, EmptyState, Notice, PageHeading, cardClass, linkClass } from "@/components/admin/ui";
import { moveFaq } from "../../_actions/club";
import { adminPageData, one } from "../../_lib";

export const metadata: Metadata = { title: "FAQs" };

export default async function FaqsAdminPage({ searchParams }: PageProps<"/admin/faqs">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const faqs = await admin.data.listFaqs();
  const deleted = one((await searchParams).deleted);
  return (
    <div className="space-y-8">
      <PageHeading
        title="FAQs"
        intro="The questions on the New to Toastmasters page, in this order. Until you add one, the page shows two answered questions and five marked as coming soon."
        action={<ButtonLinkTo href="/admin/faqs/new">Add a question</ButtonLinkTo>}
      />
      {deleted && <Notice tone="ok">Deleted. It is no longer on the website.</Notice>}
      {faqs.length === 0 ? (
        <EmptyState action={<ButtonLinkTo href="/admin/faqs/new">Add a question</ButtonLinkTo>}>No questions saved yet.</EmptyState>
      ) : (
        <ol className="space-y-3" aria-label="Questions">
          {faqs.map((f, i) => (
            <li key={f.id} className={`${cardClass} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`} data-testid="faq-row">
              <div>
                <Link href={`/admin/faqs/${f.id}`} className={`${linkClass} font-heading`}>
                  {f.question}
                </Link>
                <p className={`text-small font-semibold ${f.published ? "text-loyal-blue" : "text-true-maroon"}`}>
                  {f.published ? "On the website" : "Draft, not on the website"}
                </p>
              </div>
              <MoveButtons id={f.id} action={moveFaq} label={f.question} first={i === 0} last={i === faqs.length - 1} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
