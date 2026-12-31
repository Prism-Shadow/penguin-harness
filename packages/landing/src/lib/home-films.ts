/**
 * The films of the real app on the home page, made by packages/ui-gallery/scripts/films. Like the
 * blog's pictures they live in the community repository, in `assets/videos/home/`; copies in
 * `.home-films/` (never committed) come before them, to look at a new film before it is there.
 *
 * A film's name is the script's: `<scene>-<layout>-<language>-<mode>`.
 */
import { homeFilmUrl } from "./community-assets";

const local = import.meta.glob<string>("../../.home-films/*.{webp,mp4}", {
  eager: true,
  query: "?url",
  import: "default",
});
const url = (file: string) => local[`../../.home-films/${file}`] ?? homeFilmUrl(file);

export interface HomeFilm {
  name: string;
  /** The first frame. */
  still: string;
  /** The last one, which says what came of it. */
  end: string;
  /** Best first: AV1 where it plays, H.264 elsewhere. */
  sources: readonly { src: string; type: string }[];
}

export function homeFilm(name: string): HomeFilm {
  return {
    name,
    still: url(`${name}.webp`),
    end: url(`${name}-end.webp`),
    sources: [
      { src: url(`${name}.av1.mp4`), type: 'video/mp4; codecs="av01.0.08M.08"' },
      { src: url(`${name}.h264.mp4`), type: "video/mp4" },
    ],
  };
}
