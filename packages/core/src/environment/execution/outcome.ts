/**
 * How a call ended: its status, and the markers its output closes with. Markers go behind the
 * visible text and outside its budget, so none is lost with long output.
 */
import type { ToolStatus } from "@prismshadow/amsp/records";
import { modelVisiblePath } from "../../internal/model-visible-path.js";
import {
  TRUNCATED_TOOL_OUTPUT_FILE_LIMIT_BYTES,
  type TruncatedToolOutputArchiveSaveResult,
} from "../truncated-tool-output-archive.js";

/** What is known once the tool is done with a call. */
export interface ToolEnd {
  /** The user stopped the call. */
  stopped: boolean;
  /** The timeout that ended the call, in ms; null when none did. */
  timedOutAfterMs: number | null;
  /** What the tool threw; null when it did not. */
  thrown: unknown;
  /** The status the tool reported itself. */
  reported: ToolStatus | undefined;
}

/**
 * The status, by the first that holds: the user's stop, the timeout, a throw, the tool's own
 * word. A stop also shows in how the tool ended — it says `aborted`, or an abort error comes
 * out of it — unless the timeout caused that: running out of time is a failure, not a stop.
 * Nothing in the harness retries a tool, so its failures are fatal.
 */
export function judge(end: ToolEnd): { status: ToolStatus; marker?: string } {
  const { stopped, timedOutAfterMs, thrown, reported } = end;
  const endedAsAborted =
    reported === "aborted" ||
    (thrown as { name?: string } | null | undefined)?.name === "AbortError";
  if (stopped || (timedOutAfterMs === null && endedAsAborted)) {
    return { status: "aborted", marker: "[interrupted: tool aborted by user]" };
  }
  if (timedOutAfterMs !== null) {
    return { status: "fatal", marker: `[tool timeout: exceeded ${timedOutAfterMs}ms]` };
  }
  if (thrown != null) {
    return {
      status: "fatal",
      marker: `[tool error] ${thrown instanceof Error ? thrown.message : String(thrown)}`,
    };
  }
  return { status: reported ?? "completed" };
}

/** Where the whole text of a cut output is, or why it is nowhere. */
export function archiveMarker(saved: TruncatedToolOutputArchiveSaveResult): string {
  if (saved.status === "failed") return `[output archive failed: ${saved.code}]`;
  const file = modelVisiblePath(saved.path);
  if (!saved.archiveTruncated) return `[output archived: ${file}]`;
  const limitMiB = Math.ceil(TRUNCATED_TOOL_OUTPUT_FILE_LIMIT_BYTES / (1024 * 1024));
  return `[output archived (${limitMiB} MiB limit; head and tail kept): ${file}]`;
}

/**
 * What the markers add to `visible`, on a line of their own. An output is never empty: a model
 * cannot tell an empty result from a failed call, and some providers refuse one.
 */
export function closingText(visible: string, markers: readonly string[]): string {
  if (markers.length > 0) return `${visible === "" ? "" : "\n"}${markers.join("\n")}`;
  return visible === "" ? "[no output]" : "";
}
