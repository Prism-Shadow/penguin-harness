/** The films of the app, shot from the component gallery's build of it (`racer.mjs`). */
import { filmSources } from "../../lib/home-films";
import type { Layout } from "./story";

const files = import.meta.glob<string>("./film/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});

export function filmOf(layout: Layout, mode: "light" | "dark") {
  const name = `racer-${layout}-en-${mode}`;
  return {
    /** The first frame and the last; the last is the picture where no film can play. */
    first: files[`./film/${name}.webp`],
    last: files[`./film/${name}-end.webp`],
    /** What to play, best first; empty where the films were not fetched. */
    sources: filmSources(name),
  };
}
