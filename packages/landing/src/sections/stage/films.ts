/** The films of the real app on the stage, shot from the component gallery's build of it. */
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import { filmSources } from "../../lib/home-films";
import type { Film } from "./app-film";

/** The films' sizes, and what the agent does in them, in seconds. */
const LAYOUTS: Record<"opening" | "phone", Pick<Film, "size" | "cues">> = {
  opening: {
    size: { width: 1200, height: 750 },
    cues: [
      { at: 0.4, signal: "write" },
      { at: 1.6, signal: "work" },
      { at: 5.7, signal: "fail" },
      { at: 7, signal: "work" },
      { at: 8.5, signal: "pass" },
    ],
  },
  // The same job in the app's own phone layout, sooner at the point: a phone shows little else.
  phone: {
    size: { width: 390, height: 844 },
    cues: [
      { at: 0.1, signal: "write" },
      { at: 1.05, signal: "work" },
      { at: 4.05, signal: "fail" },
      { at: 5.35, signal: "work" },
      { at: 6.85, signal: "pass" },
    ],
  },
};

const files = import.meta.glob<string>("./film/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});
function still(name: string): string {
  const url = files[`./film/${name}.webp`];
  if (!url) throw new Error(`no still ${name}`);
  return url;
}

/** The first screen's film for a layout, a language and a theme. */
export function openingFilm(
  layout: keyof typeof LAYOUTS,
  locale: SiteLocale,
  mode: "light" | "dark",
): Film {
  const name = `${layout}-${locale}${mode === "light" ? "-light" : ""}`;
  return {
    ...LAYOUTS[layout],
    still: still(name),
    end: still(`${name}-end`),
    sources: filmSources(name),
  };
}
