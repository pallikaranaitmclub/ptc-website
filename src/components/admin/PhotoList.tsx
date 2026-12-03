import { deletePhoto } from "@/app/admin/_actions/media";
import { PHOTO_KIND_LABELS } from "@/lib/admin/media-forms";
import type { AdminPhoto } from "@/lib/admin/types";
import { PHOTO_KINDS } from "@/lib/forms/backend/types";
import { DeleteButton } from "./ClubForms";
import { PhotoCard } from "./GalleryForms";

/**
 * One meeting's photos grouped by kind (Poster, Group photos, Winners,
 * Moments; empty groups left out), each with its card and Delete button.
 * Used by the gallery screen and the meeting screen, so both look the same.
 */
export function PhotoList({ photos, previews }: { photos: AdminPhoto[]; previews: (string | null)[] }) {
  const groups = PHOTO_KINDS.map((kind) => ({
    kind,
    items: photos.flatMap((photo, i) => (photo.kind === kind ? [{ photo, preview: previews[i] ?? null }] : [])),
  })).filter((g) => g.items.length > 0);
  return (
    <div className="space-y-8">
      {groups.map((g) => (
        <div key={g.kind} className="space-y-4" data-testid={`admin-photo-group-${g.kind}`}>
          <h3 id={`admin-photos-${g.kind}`} className="text-h3 font-semibold text-loyal-blue">
            {PHOTO_KIND_LABELS[g.kind].group} ({g.items.length})
          </h3>
          <ul className="grid gap-6 md:grid-cols-2" aria-labelledby={`admin-photos-${g.kind}`}>
            {g.items.map(({ photo: p, preview }) => (
              <li key={`${p.id}-${p.storagePath}-${p.published}-${p.consentConfirmed}-${p.kind}`} className="space-y-3">
                <PhotoCard photo={p} previewUrl={preview} />
                <DeleteButton id={p.id} action={deletePhoto} what="photo" />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
