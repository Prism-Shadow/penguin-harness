/** The films of the app, shot from the component gallery's build of it (`racer.mjs`). */
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import type { Layout } from "./story";

const files = import.meta.glob<string>("./film/*.{mp4,webp}", {
  eager: true,
  query: "?url",
  import: "default",
});

export function filmOf(layout: Layout, locale: SiteLocale, mode: "light" | "dark") {
  const name = `./film/racer-${layout}-${locale}-${mode}`;
  return {
    /** The first frame and the last; the last is the picture where no film can play. */
    first: files[`${name}.webp`],
    last: files[`${name}-end.webp`],
    /** What to play, best first; empty in a checkout without the films, which are not in Git. */
    sources: [
      { src: files[`${name}.av1.mp4`], type: 'video/mp4; codecs="av01.0.12M.08"' },
      { src: files[`${name}.h264.mp4`], type: "video/mp4" },
    ].filter((source) => source.src),
  };
}
