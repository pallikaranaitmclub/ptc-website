import Image from "next/image";
import { portraitClass } from "@/components/club/styles";
import { testimonialLine } from "@/lib/content/club";
import { mediaUrl } from "@/lib/content/media";
import type { Testimonial } from "@/lib/content/types";

/** Who said it: their photo (only with photo consent), name, and a line with their ExCom role and the club's own words. */
export function TestimonialCaption({ item }: { item: Testimonial }) {
  const photo = mediaUrl(item.photoPath ?? null);
  const line = testimonialLine(item);
  return (
    <figcaption className="mt-6 flex items-center gap-4 border-t border-cool-gray pt-4">
      {photo && (
        <Image src={photo} alt={`Photo of ${item.name}`} width={56} height={56} unoptimized className={`size-14 ${portraitClass}`} />
      )}
      <span>
        <span className="block font-heading font-semibold text-loyal-blue">{item.name}</span>
        {line && <span className="block text-small text-true-maroon">{line}</span>}
      </span>
    </figcaption>
  );
}
