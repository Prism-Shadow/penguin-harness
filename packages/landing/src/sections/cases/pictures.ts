/**
 * The pictures of the cases: each workbench as it starts (scripts/case-pictures.mjs takes them from
 * the page), and the strip of the app's dock over it, from the real app
 * (packages/ui-gallery/scripts/films/scenes/benches.mjs).
 */
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import type { CaseId } from "./apps";

const files = import.meta.glob<string>("./{pictures,strip}/*.webp", {
  eager: true,
  // Files of their own, however small: a visitor sees one language, theme and layout of them all.
  query: "?url&no-inline",
  import: "default",
});

export type Layout = "desktop" | "phone";
/** The workbench's own size, px: the page's widest, and a phone's. */
export const SIZES: Record<Layout, { width: number; height: number }> = {
  desktop: { width: 1184, height: 656 },
  phone: { width: 350, height: 576 },
};

export function picturesOf(id: CaseId, locale: SiteLocale, dark: boolean) {
  const look = `${locale}-${dark ? "dark" : "light"}`;
  return {
    /** For the row above the window. */
    small: files[`./pictures/${id}-small-${look}.webp`],
    full: (layout: Layout) => files[`./pictures/${id}-${layout}-${look}.webp`],
    /** The strip's left end with the tab, and its right end with the dock's buttons. */
    strip: (layout: Layout) => ({
      tab: files[`./strip/${id}-${layout}-${look}.webp`],
      buttons: files[`./strip/buttons-${layout}-${dark ? "dark" : "light"}.webp`],
    }),
  };
}
