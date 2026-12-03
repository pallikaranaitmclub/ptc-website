import Image from "next/image";
import type { PhotoGroup } from "@/lib/content/gallery";
import { ViewerKeys } from "./ViewerKeys";

/**
 * The album grid, grouped by kind (Poster, Group photos, Winners, Moments,
 * empty groups left out), and its photo viewer. Without JavaScript it is
 * plain links: each thumbnail links to #photo-N, which the CSS :target rule
 * shows over the page with Previous, Next and Close links (Close goes back
 * to the thumbnail). N counts through the groups in order, so the viewer
 * steps from the poster to the moments. ViewerKeys adds Escape, arrow keys,
 * swipe and focus handling. The large images are lazy and inside
 * display:none until opened, so they load only when someone opens one.
 * Every image sits in a fixed frame, so nothing shifts while it loads.
 */
export function PhotoViewer({ groups }: { groups: PhotoGroup[] }) {
  const photos = groups.flatMap((g) => g.photos);
  const n = photos.length;
  const nav = "inline-flex min-h-12 items-center rounded-button border-2 border-white px-4 font-heading font-semibold text-white underline-offset-4 hover:underline";
  const start = groups.map((_, gi) => groups.slice(0, gi).reduce((sum, g) => sum + g.photos.length, 0));
  return (
    <>
      {groups.map((g, gi) => (
        <div key={g.kind} className="mt-8" data-testid={`album-group-${g.kind}`}>
          <h3 id={`album-${g.kind}`} className="text-h3 font-semibold text-loyal-blue md:text-h3-lg">
            {g.title}
          </h3>
          <ul className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 lg:grid-cols-4" aria-labelledby={`album-${g.kind}`}>
            {g.photos.map((p, j) => {
              const i = start[gi] + j;
              return (
                <li key={p.id}>
                  <figure>
                    <a
                      href={`#photo-${i + 1}`}
                      id={`thumb-${i + 1}`}
                      className="relative block aspect-[4/3] overflow-hidden rounded-button bg-fair-gray"
                      data-testid="photo-thumb"
                    >
                      <Image
                        src={p.src}
                        alt={p.alt}
                        fill
                        sizes="(min-width: 1024px) 264px, (min-width: 768px) 33vw, calc(50vw - 22px)"
                        loading={i < 4 ? "eager" : "lazy"}
                        fetchPriority={i === 0 ? "high" : undefined}
                        className={p.kind === "poster" ? "object-contain" : "object-cover"}
                      />
                      <span className="sr-only">, open larger</span>
                    </a>
                    {p.caption && <figcaption className="mt-2 text-small text-ink-soft">{p.caption}</figcaption>}
                  </figure>
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      {photos.map((p, i) => (
        <section
          key={p.id}
          id={`photo-${i + 1}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby={`photo-${i + 1}-title`}
          className="fixed inset-0 z-50 hidden flex-col bg-ink text-white target:flex"
          data-photo-viewer
        >
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <h2 id={`photo-${i + 1}-title`} className="font-heading text-body font-semibold">
              Photo {i + 1} of {n}
            </h2>
            <a href={`#thumb-${i + 1}`} className={nav} data-viewer-close>
              Close<span className="sr-only"> the photo</span>
            </a>
          </div>
          <figure className="flex min-h-0 flex-1 flex-col">
            <div className="relative min-h-0 flex-1">
              <Image src={p.src} alt={p.alt} fill sizes="100vw" loading="lazy" className="object-contain" />
            </div>
            {p.caption && <figcaption className="px-4 pt-3 text-center">{p.caption}</figcaption>}
          </figure>
          <nav aria-label="More photos" className="flex justify-between gap-4 px-4 py-4">
            {i > 0 ? (
              <a href={`#photo-${i}`} className={nav} data-viewer-prev>
                Previous<span className="sr-only"> photo</span>
              </a>
            ) : (
              <span />
            )}
            {i < n - 1 ? (
              <a href={`#photo-${i + 2}`} className={nav} data-viewer-next>
                Next<span className="sr-only"> photo</span>
              </a>
            ) : (
              <span />
            )}
          </nav>
        </section>
      ))}
      <ViewerKeys />
    </>
  );
}
