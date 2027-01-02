/**
 * The films of the real app on the home page, made by packages/ui-gallery/scripts/films. They are
 * not in this repository: a build fetches the pinned ones from the community repository into
 * `.home-films/` (scripts/home-films-plugin.ts), and a new take put there by hand is shown before
 * it is published. What a section shows without its films is committed beside it.
 *
 * A film's name is the script's: `<scene>-<layout>-en-<mode>`. The app in them is in English on the
 * Chinese page as well.
 */
const files = import.meta.glob<string>("../../.home-films/*.mp4", {
  eager: true,
  query: "?url",
  import: "default",
});

export interface FilmSource {
  src: string;
  type: string;
}

/** Best first: AV1 where it plays, H.264 elsewhere. Empty where the film was not to be had. */
export function filmSources(name: string): readonly FilmSource[] {
  return [
    { src: files[`../../.home-films/${name}.av1.mp4`], type: 'video/mp4; codecs="av01.0.12M.08"' },
    { src: files[`../../.home-films/${name}.h264.mp4`], type: "video/mp4" },
  ].filter((source): source is FilmSource => source.src !== undefined);
}
