/**
 * The real Web App, photographed at double and triple density while a refund support bot is made,
 * evaluated, corrected and retested in it. One set for each language and theme; the page asks for
 * the reader's only.
 */
const files = import.meta.glob<string>("../../assets/open-space/*.webp", {
  eager: true,
  query: "?url&no-inline",
  import: "default",
});

export type PictureName =
  "window" | "window-v1" | "first" | "score" | "improve" | "retest" | "upgrade";

export const picture = (name: PictureName, locale: "zh" | "en", dark: boolean): string =>
  files[`../../assets/open-space/${name}-${locale}-${dark ? "dark" : "light"}.webp`]!;
