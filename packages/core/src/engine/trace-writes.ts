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
