/** The films of the real app on the stage, shot from the component gallery's build of it. */
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import type { Film } from "./app-film";
import type { LoopFilm } from "./step-film";

/** What the agent does in the first screen's film, in seconds. */
const OPENING_CUES: Film["cues"] = [
  { at: 0.4, signal: "write" },
  { at: 1.6, signal: "work" },
  { at: 5.7, signal: "fail" },
  { at: 7, signal: "work" },
  { at: 8.5, signal: "pass" },
];

const files = import.meta.glob<string>("./film/*.{webp,mp4}", {
  eager: true,
  query: "?url",
  import: "default",
});
const file = (name: string) => files[`./film/${name}`]!;
/** AV1 where it plays, H.264 elsewhere; a film not shot yet is its still. */
const sources = (name: string): Film["sources"] =>
  file(`${name}.h264.mp4`)
    ? [
        { src: file(`${name}.av1.mp4`), type: 'video/mp4; codecs="av01.0.12M.08"' },
        { src: file(`${name}.h264.mp4`), type: "video/mp4" },
      ]
    : undefined;

const desktopFilm = (locale: SiteLocale): Film => ({
  size: { width: 1200, height: 750 },
  still: file(`opening-${locale}.webp`),
  end: file(`opening-${locale}-end.webp`),
  sources: sources(`opening-${locale}`),
  cues: OPENING_CUES,
});
export const OPENING_FILM: Record<SiteLocale, Film> = {
  zh: desktopFilm("zh"),
  en: desktopFilm("en"),
};

/** The app's own phone layout, with the bot it built open under the conversation. */
const PHONE_CUES: Film["cues"] = [
  { at: 0.3, signal: "write" },
  { at: 2.4, signal: "fail" },
  { at: 3.7, signal: "work" },
  { at: 5.2, signal: "pass" },
];
const phoneFilm = (locale: SiteLocale): Film => ({
  size: { width: 390, height: 844 },
  still: file(`phone-${locale}.webp`),
  end: file(`phone-${locale}-end.webp`),
  sources: sources(`phone-${locale}`),
  cues: PHONE_CUES,
});
export const OPENING_FILM_PHONE: Record<SiteLocale, Film> = {
  zh: phoneFilm("zh"),
  en: phoneFilm("en"),
};

/** Row and result of the case that decides, in the film's own px (scenes/loop.mjs). */
const LOOP: Omit<LoopFilm, "stills" | "sources" | "still"> = {
  size: { width: 808, height: 590 },
  ends: [1, 4, 6.5, 9.2, 10.6],
  rows: [
    null,
    { at: 2.6, y: 425, right: 696, tone: "fail" },
    null,
    { at: 8.2, y: 486, right: 696, tone: "pass" },
    null,
  ],
};

const loopFilm = (locale: SiteLocale): LoopFilm => ({
  ...LOOP,
  still: file(`loop-${locale}-1.webp`),
  stills: LOOP.ends.map((_, i) => file(`loop-${locale}-${i + 1}.webp`)),
  sources: sources(`loop-${locale}`),
});
export const LOOP_FILM: Record<SiteLocale, LoopFilm> = { zh: loopFilm("zh"), en: loopFilm("en") };
