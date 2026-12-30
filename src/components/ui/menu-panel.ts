/**
 * The folded menu below the sticky header on a small screen (public and admin).
 * The header stays put while the page scrolls, so a menu taller than the screen
 * could never be reached: it scrolls by itself instead. 100% is the height of
 * the header row the menu hangs from (its containing block), so this also fits
 * a header that wraps to two rows. From 1024px the menu is part of the header.
 */
export const foldedMenuScrollClass =
  "max-h-[calc(100dvh-100%)] overflow-y-auto overscroll-contain lg:max-h-none lg:overflow-visible lg:overscroll-auto";
