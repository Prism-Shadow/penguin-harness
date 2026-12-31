/** The films of the use cases, one scene each (packages/ui-gallery/scripts/films/scenes). */
import { filmSources } from "../../lib/home-films";
import type { FilmSource } from "../../lib/home-films";

const stills = import.meta.glob<string>("./film/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});

export interface CaseTake {
  name: string;
  /** The first frame. */
  still?: string;
  /** The last one, which says what came of it. */
  end?: string;
  /** Empty where the films were not fetched. */
  sources: readonly FilmSource[];
}

export const takeOf = (name: string): CaseTake => ({
  name,
  still: stills[`./film/${name}.webp`],
  end: stills[`./film/${name}-end.webp`],
  sources: filmSources(name),
});
