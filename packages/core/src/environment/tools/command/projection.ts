import type { ProcessExit } from "./session.js";

// The ordinary command stream is truncated separately by Environment. Only projected
// calls retain this extra window, including output drained by input_command(kill).
const MAX_OUTPUT_CHARS = 512 * 1024;

export function commandProjection(maxOutputLength?: number) {
  const cap =
    maxOutputLength && maxOutputLength > 0 && maxOutputLength !== 16_000
      ? Math.min(maxOutputLength, MAX_OUTPUT_CHARS)
      : MAX_OUTPUT_CHARS;
  let output = "";
  let truncated = false;
  return {
    append(chunk: string) {
      if (truncated) return;
      const remaining = cap - output.length;
      output += chunk.slice(0, remaining);
      truncated = chunk.length > remaining;
    },
    running(processId: string, detached = false) {
      return {
        structured: {
          running: true,
          process_id: processId,
          output,
          truncated,
          ...(detached ? { detached } : {}),
        },
      };
    },
    exited(exit: ProcessExit | null, processId?: string, killed = false) {
      return {
        structured: {
          running: false,
          ...(processId ? { process_id: processId } : {}),
          output,
          truncated,
          exit_code: exit?.code ?? null,
          signal: exit?.signal ?? (killed && !exit ? "SIGTERM" : null),
          ...(killed ? { killed } : {}),
        },
      };
    },
  };
}
