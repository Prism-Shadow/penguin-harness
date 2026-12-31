/**
 * Where the home page's picture of the app opens for real: the component gallery's own page of a
 * surface, which mounts the Web App against an in-browser demo API. The surface ids and paths are
 * the gallery's own (packages/ui-gallery/src/app/surfaces.ts), imported rather than copied, so a
 * renamed one cannot leave the page linking nowhere. Both files are pure.
 */
import type { SurfaceId } from "../../../ui-gallery/src/app/surfaces";
import { surfacePath } from "../../../ui-gallery/src/lib/page-paths";
import type { SiteLocale as Locale } from "@prismshadow/penguin-ui/site";
import { GALLERY_URL } from "./links";

/** The app at full size, in the site's language and mode. */
export function gallerySurfaceUrl(surface: SurfaceId, locale: Locale, dark: boolean): string {
  const params = new URLSearchParams({ lang: locale, mode: dark ? "dark" : "light" });
  return `${GALLERY_URL.replace(/\/$/, "")}${surfacePath(surface)}?${params.toString()}`;
}
