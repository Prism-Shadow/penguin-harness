/** The films of the real app on the stage, shot from the component gallery's build of it. */
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import { filmSources } from "../../lib/home-films";
import type { Film } from "./app-film";

/** What the agent does in the first screen's films, in seconds. */
const OPENING_CUES: Film["cues"] = [
  { at: 0.4, signal: "write" },
  { at: 1.6, signal: "work" },
  { at: 5.7, signal: "fail" },
  { at: 7, signal: "work" },
  { at: 8.5, signal: "pass" },
];

const files = import.meta.glob<string>("./film/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});
const file = (name: string) => files[`./film/${name}`]!;

const desktopFilm = (locale: SiteLocale): Film => ({
  size: { width: 1200, height: 750 },
  still: file(`opening-${locale}.webp`),
  end: file(`opening-${locale}-end.webp`),
  sources: filmSources(`opening-${locale}`),
  cues: OPENING_CUES,
});
export const OPENING_FILM: Record<SiteLocale, Film> = {
  zh: desktopFilm("zh"),
  en: desktopFilm("en"),
};

/** The same job in the app's own phone layout, sooner at the point: a phone shows little else. */
const PHONE_CUES: Film["cues"] = [
  { at: 0.1, signal: "write" },
  { at: 1.05, signal: "work" },
  { at: 4.05, signal: "fail" },
  { at: 5.35, signal: "work" },
  { at: 6.85, signal: "pass" },
];
const phoneFilm = (locale: SiteLocale): Film => ({
  size: { width: 390, height: 844 },
  still: file(`phone-${locale}.webp`),
  end: file(`phone-${locale}-end.webp`),
  sources: filmSources(`phone-${locale}`),
  cues: PHONE_CUES,
});
export const OPENING_FILM_PHONE: Record<SiteLocale, Film> = {
  zh: phoneFilm("zh"),
  en: phoneFilm("en"),
};
