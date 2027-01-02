/**
 * Where the home page's picture of the app opens for real: the component gallery's own page of a
 * surface, which mounts the Web App against an in-browser demo API. The surface ids and paths are
 * the gallery's own (packages/ui-gallery/src/app/surfaces.ts), imported rather than copied, so a
 * renamed one cannot leave the page linking nowhere. Both files are pure.
 */
import type { SurfaceId } from "../../../ui-gallery/src/app/surfaces";
import { surfacePath } from "../../../ui-gallery/src/lib/page-paths";
import { GALLERY_URL } from "./links";

/** The app at full size, in English as in the picture, and in the site's mode. */
export function gallerySurfaceUrl(surface: SurfaceId, dark: boolean): string {
  const params = new URLSearchParams({ lang: "en", mode: dark ? "dark" : "light" });
  return `${GALLERY_URL.replace(/\/$/, "")}${surfacePath(surface)}?${params.toString()}`;
}
