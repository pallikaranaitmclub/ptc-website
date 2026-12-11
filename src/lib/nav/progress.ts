/** What a click looks like to the loading bar: just the parts it needs, so tests need no DOM. */
type ClickLike = { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean };
type LinkLike = { href: string; target: string; download: boolean };

/**
 * True when a click on a link will move this tab to another page of this
 * site, so the top loading bar should start. New tabs, downloads, other
 * sites, tel:/mailto: links and jumps within the same page do not count.
 */
export function startsNavigation(click: ClickLike, link: LinkLike, currentHref: string): boolean {
  if (click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return false;
  if (link.download || (link.target !== "" && link.target !== "_self")) return false;
  let to: URL;
  let here: URL;
  try {
    to = new URL(link.href, currentHref);
    here = new URL(currentHref);
  } catch {
    return false;
  }
  if (to.origin !== here.origin) return false;
  return to.pathname !== here.pathname || to.search !== here.search;
}
