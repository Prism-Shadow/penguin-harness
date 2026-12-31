/** The films of the use cases, one scene each (packages/ui-gallery/scripts/films/scenes). */
import { filmSources, firstFrame } from "../../lib/home-films";
import type { FilmSource } from "../../lib/home-films";

/** The last frames, which say what came of each case: all there is without the films. */
const ends = import.meta.glob<string>("./film/*-end.webp", {
  eager: true,
  query: "?url",
  import: "default",
});

export interface CaseTake {
  name: string;
  /** The picture before the film: its first frame. */
  still?: string;
  /** The picture after it. */
  end?: string;
  /** Empty where the films were not fetched. */
  sources: readonly FilmSource[];
}

export function takeOf(name: string): CaseTake {
  const end = ends[`./film/${name}-end.webp`];
  return { name, still: firstFrame(name) ?? end, end, sources: filmSources(name) };
}
