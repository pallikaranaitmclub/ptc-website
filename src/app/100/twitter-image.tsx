import { renderCelebrationImage, shareImageSize } from "@/lib/share-image";
import { CELEBRATION_IMAGE_ALT } from "@/lib/celebration/seo";

export const alt = CELEBRATION_IMAGE_ALT;
export const size = shareImageSize;
export const contentType = "image/png";

export default function Image() {
  return renderCelebrationImage();
}
