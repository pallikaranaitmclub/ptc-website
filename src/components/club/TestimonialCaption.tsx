import Image from "next/image";
import { mediaUrl } from "@/lib/content/media";
import type { Testimonial } from "@/lib/content/types";

/** Who said it: their photo (only with photo consent), name and, for an officer, their role. */
export function TestimonialCaption({ item }: { item: Testimonial }) {
  const photo = mediaUrl(item.photoPath ?? null);
  return (
    <figcaption className="mt-6 flex items-center gap-4 border-t border-cool-gray pt-4">
      {photo && (
        <Image src={photo} alt={`Photo of ${item.name}`} width={56} height={56} unoptimized className="size-14 shrink-0 rounded-full object-cover" />
      )}
      <span>
        <span className="block font-heading font-semibold text-loyal-blue">{item.name}</span>
        {item.role && <span className="block text-small text-true-maroon">{item.role}</span>}
      </span>
    </figcaption>
  );
}
