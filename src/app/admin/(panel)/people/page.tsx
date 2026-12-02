import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLinkTo, EmptyState, PageHeading, cardClass, linkClass } from "@/components/admin/ui";
import { PERSON_KINDS } from "@/lib/admin/validate";
import { adminPageData } from "../../_lib";

export const metadata: Metadata = { title: "People" };

export default async function PeoplePage() {
  const admin = await adminPageData();
  if (!admin) return null;
  const people = await admin.data.listPeople();
  return (
    <div className="space-y-8">
      <PageHeading
        title="People"
        intro="Members, former members and guests of honour. Each person's switches decide what the website may show about them."
        action={<ButtonLinkTo href="/admin/people/new">Add a person</ButtonLinkTo>}
      />
      {people.length === 0 ? (
        <EmptyState action={<ButtonLinkTo href="/admin/people/new">Add a person</ButtonLinkTo>}>No people yet.</EmptyState>
      ) : (
        <ul className="space-y-3" aria-label="People">
          {people.map((p) => {
            const shown = [p.consentPhoto && "photo", p.consentPhone && "phone", p.consentEmail && "email"].filter(Boolean).join(", ");
            return (
              <li key={p.id} className={`${cardClass} flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between`}>
                <div>
                  <Link href={`/admin/people/${p.id}`} className={`${linkClass} font-heading`}>
                    {p.fullName}
                  </Link>
                  <p className="text-small">{PERSON_KINDS.find((k) => k.value === p.kind)?.label}</p>
                </div>
                <p className="text-small font-semibold">
                  {p.consentProfile ? `Shown on the website${shown ? `, with ${shown}` : ""}` : "Not shown on the website"}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
