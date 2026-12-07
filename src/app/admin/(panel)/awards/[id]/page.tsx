import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AwardForm, DeleteButton } from "@/components/admin/ClubForms";
import { Notice, PageHeading, linkClass } from "@/components/admin/ui";
import { isUuid } from "@/lib/admin/validate";
import { deleteAward, saveAward } from "../../../_actions/club";
import { adminPageData, one } from "../../../_lib";

export const metadata: Metadata = { title: "Edit award" };

export default async function EditAwardPage({ params, searchParams }: PageProps<"/admin/awards/[id]">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [award, people] = await Promise.all([admin.data.getAward(id), admin.data.listPeople()]);
  if (!award) notFound();
  const saved = one((await searchParams).saved);
  return (
    <div className="space-y-6">
      <p>
        <Link href="/admin/awards" className={linkClass}>
          Back to awards
        </Link>
      </p>
      <PageHeading title={award.title} intro={award.published ? "On the website (Wall of Fame)." : "Draft: only admins can see this award."} />
      {saved && (
        <Notice tone="ok">
          Saved.{" "}
          <Link href="/wall-of-fame" className={linkClass}>
            See the Wall of Fame
          </Link>
        </Notice>
      )}
      <AwardForm key={saved ?? ""} award={award} action={saveAward} people={people.map((p) => ({ id: p.id, fullName: p.fullName, isPublic: p.consentProfile }))} />
      <DeleteButton id={award.id} action={deleteAward} what="award" />
    </div>
  );
}
