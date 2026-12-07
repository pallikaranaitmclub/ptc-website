"use client";

import { useEffect } from "react";

/**
 * Makes the photo viewer (PhotoViewer.tsx) friendlier with JavaScript on:
 * Escape closes, Left and Right arrows and a sideways swipe move between
 * photos, focus moves into the open photo and back to its thumbnail on close,
 * Tab stays inside the open photo, and the page behind does not scroll.
 * Without it the viewer still works as plain links.
 */
export function ViewerKeys() {
  useEffect(() => {
    const openViewer = (): HTMLElement | null => {
      const id = decodeURIComponent(location.hash.slice(1));
      if (!/^photo-\d+$/.test(id)) return null;
      const el = document.getElementById(id);
      return el?.hasAttribute("data-photo-viewer") ? el : null;
    };
    const click = (el: HTMLElement | null, selector: string) => el?.querySelector<HTMLAnchorElement>(selector)?.click();

    function sync() {
      const viewer = openViewer();
      document.documentElement.style.overflow = viewer ? "hidden" : "";
      if (viewer) {
        viewer.querySelector<HTMLElement>("[data-viewer-close]")?.focus({ preventScroll: true });
        return;
      }
      const thumb = /^#thumb-\d+$/.test(location.hash) ? document.getElementById(location.hash.slice(1)) : null;
      thumb?.focus({ preventScroll: true });
    }

    function onKey(event: KeyboardEvent) {
      const viewer = openViewer();
      if (!viewer) return;
      if (event.key === "Escape") {
        event.preventDefault();
        click(viewer, "[data-viewer-close]");
      } else if (event.key === "ArrowLeft") {
        click(viewer, "[data-viewer-prev]");
      } else if (event.key === "ArrowRight") {
        click(viewer, "[data-viewer-next]");
      } else if (event.key === "Tab") {
        const links = [...viewer.querySelectorAll<HTMLElement>("a[href]")];
        if (links.length === 0) return;
        const i = links.indexOf(document.activeElement as HTMLElement);
        const next = event.shiftKey ? (i <= 0 ? links.length - 1 : i - 1) : i === links.length - 1 ? 0 : i + 1;
        event.preventDefault();
        links[next].focus();
      }
    }

    let startX: number | null = null;
    let startY = 0;
    const onTouchStart = (e: TouchEvent) => {
      if (!openViewer() || e.touches.length !== 1) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
    };
    const onTouchEnd = (e: TouchEvent) => {
      const viewer = openViewer();
      if (!viewer || startX === null) return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      startX = null;
      if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy)) return;
      click(viewer, dx < 0 ? "[data-viewer-next]" : "[data-viewer-prev]");
    };

    sync();
    window.addEventListener("hashchange", sync);
    document.addEventListener("keydown", onKey);
    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchend", onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener("hashchange", sync);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchend", onTouchEnd);
      document.documentElement.style.overflow = "";
    };
  }, []);
  return null;
}
