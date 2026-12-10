/**
 * Trace writes as the engine makes them: best-effort. Observability never interrupts the
 * ReAct loop, so a write that fails is reported on stderr and the Task goes on.
 */
import type { AmspRecord } from "@prismshadow/amsp/records";
import { messageOf } from "./payloads.js";
import type { TraceSink } from "./types.js";

/** Writes one record; a failure is reported, never thrown. */
export async function writeBestEffort(trace: TraceSink, record: AmspRecord): Promise<void> {
  try {
    await trace.write(record);
  } catch (err) {
    process.stderr.write(`[trace] write failed: ${messageOf(err)}\n`);
  }
}

/**
 * Starts the next Trace file and writes its head, in order: a file split, then every record
 * of `head`. A failure anywhere is reported and leaves the rest of the head unwritten — the
 * records behind it still land, in whichever file the sink is on.
 */
export async function openFileBestEffort(
  trace: TraceSink,
  head: readonly AmspRecord[],
): Promise<void> {
  try {
    if (trace.rotate) await trace.rotate();
    for (const record of head) await trace.write(record);
  } catch (err) {
    process.stderr.write(`[trace] rotate failed: ${messageOf(err)}\n`);
  }
}
