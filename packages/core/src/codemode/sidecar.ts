import { createHash } from "node:crypto";
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { JsonValue, Redactor } from "../security/redactor.js";
import type { CodemodeDiagnostics, CodemodeRequest, CodemodeResult } from "./protocol.js";

/** Bounded, redacted detail for one execution. The main Trace only carries its events. */
export class CodemodeSidecar {
  private pending: Promise<void> = Promise.resolve();
  private ended = false;

  constructor(
    private readonly directory: () => string,
    private readonly executionId: string,
    private readonly redactor: Redactor,
  ) {}

  begin(request: CodemodeRequest, parentToolCallId: string, entrypoint: "tool" | "cli"): void {
    this.append({
      type: "execution_meta",
      entrypoint,
      parent_tool_call_id: parentToolCallId,
      script_sha256: createHash("sha256").update(request.code).digest("hex"),
      script_bytes: Buffer.byteLength(request.code),
      ...(request.input
        ? { input_preview: this.redactor.redactJson(request.input, 16 * 1024).value }
        : {}),
    });
  }

  tool(fields: {
    tool_call_id: string;
    tool: string;
    arguments: JsonValue;
    output?: JsonValue;
    error?: string;
    decision: string;
    duration_ms: number;
    status: string;
  }): void {
    if (this.ended) return;
    const { arguments: args, output, error, ...metadata } = fields;
    this.append({
      type: "tool_call",
      ...metadata,
      arguments: JSON.stringify(this.redactor.redactJson(args, 16 * 1024).value),
      ...(output === undefined
        ? {}
        : {
            output_preview: JSON.stringify(this.redactor.redactJson(output, 8 * 1024).value),
            output_bytes: Buffer.byteLength(JSON.stringify(output)),
          }),
      ...(error === undefined
        ? {}
        : { error: this.redactor.redactStringWithCap(error, 8 * 1024).text }),
    });
  }

  end(result: CodemodeResult, diagnostics?: CodemodeDiagnostics): Promise<void> {
    this.ended = true;
    this.append({
      type: "execution_end",
      status: result.status,
      output_truncated: result.output_truncated,
      call_count: diagnostics?.totalToolCalls ?? 0,
      ...(diagnostics
        ? { active_js_ms: diagnostics.activeJsMs, wall_clock_ms: diagnostics.wallClockMs }
        : {}),
    });
    return this.pending;
  }

  private append(fields: Record<string, unknown>): void {
    const line =
      JSON.stringify({
        ...fields,
        timestamp: new Date().toISOString(),
        execution_id: this.executionId,
        redacted: true,
      }) + "\n";
    this.pending = this.pending
      .then(async () => {
        const directory = this.directory();
        await mkdir(directory, { recursive: true });
        await appendFile(path.join(directory, `${this.executionId}.jsonl`), line, {
          encoding: "utf8",
          mode: 0o600,
        });
      })
      .catch(() => {
        process.stderr.write(
          `[penguin] CodeMode could not write execution trace ${this.executionId}\n`,
        );
      });
  }
}
