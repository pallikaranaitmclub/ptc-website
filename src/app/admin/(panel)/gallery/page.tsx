import type { Metadata } from "next";
import Link from "next/link";
import { PhotoUploader } from "@/components/admin/GalleryForms";
import { PhotoList } from "@/components/admin/PhotoList";
import { EmptyState, PageHeading, Select, cardClass, linkClass } from "@/components/admin/ui";
import { buttonClasses } from "@/components/ui/Button";
import { isUuid } from "@/lib/admin/validate";
import { formatInIndia } from "@/lib/datetime";
import { adminPageData, one, photoPreviews } from "../../_lib";

export const metadata: Metadata = { title: "Gallery" };

export default async function GalleryAdminPage({ searchParams }: PageProps<"/admin/gallery">) {
  const admin = await adminPageData();
  if (!admin) return null;
  const meetings = await admin.data.listMeetings();
  const asked = one((await searchParams).meeting);
  const meeting = (asked && isUuid(asked) ? meetings.find((m) => m.id === asked) : null) ?? meetings[0] ?? null;
  const photos = meeting ? await admin.data.listPhotos(meeting.id) : [];
  const previews = await photoPreviews(admin.data, photos);
  const shown = photos.filter((p) => p.published && p.storagePath.startsWith("public-media/")).length;

  return (
    <div className="space-y-8">
      <PageHeading
        title="Photo gallery"
        intro="Add photos for a meeting: its poster, group photos, winners and moments. A photo shows on the website only after you describe it, tick the consent box and publish it."
      />
      {meetings.length === 0 ? (
        <EmptyState action={<Link href="/admin/meetings/new" className={buttonClasses("primary")}>Add a meeting</Link>}>
          Add a meeting first. Photos belong to a meeting.
        </EmptyState>
      ) : (
        <>
          <form method="get" className={`${cardClass} flex flex-col gap-4 sm:flex-row sm:items-end`} aria-label="Choose a meeting">
            <div className="grow">
              <Select
                id="gallery-meeting"
                name="meeting"
                label="Meeting"
                defaultValue={meeting?.id}
                options={meetings.map((m) => ({ value: m.id, label: `Meeting #${m.number}, ${formatInIndia(m.startsAt, "shortDate")}${m.status === "draft" ? " (draft)" : ""}` }))}
              />
            </div>
            <button type="submit" className={buttonClasses("secondary")}>
              Show this meeting
            </button>
          </form>

          {meeting && (
            <>
              <PhotoUploader key={meeting.id} meeting={{ id: meeting.id, number: meeting.number }} />
              <section aria-labelledby="photos-title" className="space-y-4">
                <h2 id="photos-title" className="text-h3 font-semibold text-loyal-blue">
                  Photos of Meeting #{meeting.number} ({photos.length}, {shown} on the website)
                </h2>
                {shown > 0 && meeting.status === "published" && (
                  <p>
                    <Link href={`/gallery/${meeting.number}`} className={linkClass}>
                      See this album on the website
                    </Link>
                  </p>
                )}
                {photos.length === 0 ? (
                  <EmptyState>No photos for this meeting yet. Use Choose photos above.</EmptyState>
                ) : (
                  <PhotoList photos={photos} previews={previews} />
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
