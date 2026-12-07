import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DeleteButton } from "@/components/admin/ClubForms";
import { NewsletterForm } from "@/components/admin/NewsletterForm";
import { Notice, PageHeading, linkClass } from "@/components/admin/ui";
import { isUuid } from "@/lib/admin/validate";
import { MEDIA_LIMITS } from "@/lib/media/files";
import { splitPath } from "@/lib/media/paths";
import { deleteNewsletter } from "../../../_actions/media";
import { adminPageData, one } from "../../../_lib";

export const metadata: Metadata = { title: "Edit issue" };

export default async function EditIssuePage({ params, searchParams }: PageProps<"/admin/newsletters/[id]">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const issue = await admin.data.getNewsletter(id);
  if (!issue) notFound();
  const saved = one((await searchParams).saved);
  const pdf = splitPath(issue.pdfPath);
  // A short-lived link so an admin can check the file, private or public.
  const pdfLink = pdf ? await admin.data.signedFileUrl(pdf.bucket, pdf.name, MEDIA_LIMITS.previewSeconds) : null;
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/newsletters" className={linkClass}>
          Back to Newsletters
        </Link>
      </p>
      <PageHeading
        title={`Issue ${issue.issueNumber}`}
        intro={issue.published ? "On the website (Newsletter page)." : "Draft: the issue and its PDF are private, only admins can see them."}
      />
      {saved && (
        <Notice tone="ok">
          Saved.{" "}
          <Link href="/newsletter" className={linkClass}>
            See the Newsletter page
          </Link>
        </Notice>
      )}
      {pdfLink && (
        <p>
          <a href={pdfLink} className={linkClass}>
            Open the saved PDF
          </a>{" "}
          <span className="text-small text-ink-soft">(the link works for 5 minutes)</span>
        </p>
      )}
      <NewsletterForm key={saved ?? ""} issue={issue} />
      <DeleteButton id={issue.id} action={deleteNewsletter} what="issue" />
    </div>
  );
}
