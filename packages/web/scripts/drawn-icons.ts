/**
 * What of a Kubai line icon the app draws. The package gives each in three weights, each as an outline
 * and as a solid shape, and with the script of its hover motion. The app draws outlines in two of the
 * weights (the strokes of kubai-size.ts and `strokeWidth` props up to 2) and moves none of them. Every
 * icon of the app is in its first files, so the rest is left out: two thirds of what they weigh. The
 * colour icons stay whole: a Settings page plays its icon's motion as it opens.
 *
 * To draw a solid icon or a heavier stroke, or to move one, keep that part here first.
 * `kubai-runtime.js` says so when it is asked for one.
 */
import type { Plugin } from "vite";

const LINE_ICON = /\/kubai-icons\/dist\/line\/icons\/[\w-]+\.js$/;
const HEAVIEST = "2.5";

interface LineIcon {
  w: Record<string, Record<string, unknown[]>>;
  fx?: unknown;
}

/** The module of a line icon with its outlines alone. */
export function drawnLineIcon(code: string): string {
  const start = code.indexOf('{"name"');
  const end = code.lastIndexOf(")");
  if (start < 0 || end < start) throw new Error("A Kubai line icon has another form than before.");
  const icon = JSON.parse(code.slice(start, end)) as LineIcon;
  delete icon.fx;
  delete icon.w[HEAVIEST];
  for (const weight of Object.values(icon.w)) delete weight.f;
  return code.slice(0, start) + JSON.stringify(icon) + code.slice(end);
}

export function drawnIcons(): Plugin {
  return {
    name: "penguin:drawn-icons",
    transform(code, id) {
      if (LINE_ICON.test(id)) return { code: drawnLineIcon(code), map: null };
      return undefined;
    },
  };
}
