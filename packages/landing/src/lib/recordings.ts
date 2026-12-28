/**
 * The recorded runs the home page can replay, in the page's order of cases. Each is a file of its
 * own, `src/recordings/<case>.<lang>.json`, loaded when the player needs it. A case with no
 * recording in the page's language is not offered, and with none at all there is no section.
 *
 * In development `?replay-sample` offers the made-up samples of `test/fixtures/replay/` instead;
 * the build drops that branch and the files with it.
 */
import type { Recording } from "./replay";
import type { RecordedLoop } from "./rsi-loop";

const CASES = ["refund-bot", "settlement", "fare", "day-trip"] as const;
export type CaseId = (typeof CASES)[number];

type Loaders = Record<string, () => Promise<Recording>>;

const SAMPLES =
  import.meta.env.DEV && new URLSearchParams(window.location.search).has("replay-sample");

const FILES: Loaders =
  import.meta.env.DEV && SAMPLES
    ? import.meta.glob<Recording>("../../test/fixtures/replay/*.json", { import: "default" })
    : import.meta.glob<Recording>("../recordings/*.json", { import: "default" });

/** What each recording came to, step by step, without its conversation (scripts/recording-plugin.ts). */
const LOOPS: Record<string, RecordedLoop | null> =
  import.meta.env.DEV && SAMPLES
    ? import.meta.glob("../../test/fixtures/replay/*.json", {
        query: "?loop",
        import: "default",
        eager: true,
      })
    : import.meta.glob("../recordings/*.json", { query: "?loop", import: "default", eager: true });

/** The run beside the RSI Loop's steps: the first case that has one, so that nobody picks it. */
export function recordedLoop(lang: "zh" | "en"): { id: CaseId; loop: RecordedLoop } | undefined {
  for (const id of CASES) {
    const loop = Object.entries(LOOPS).find(([file]) => file.endsWith(`/${id}.${lang}.json`))?.[1];
    if (loop) return { id, loop };
  }
  return undefined;
}

export function recordedCases(lang: "zh" | "en"): { id: CaseId; load: () => Promise<Recording> }[] {
  return CASES.flatMap((id) => {
    const load = Object.entries(FILES).find(([file]) => file.endsWith(`/${id}.${lang}.json`))?.[1];
    return load ? [{ id, load }] : [];
  });
}
