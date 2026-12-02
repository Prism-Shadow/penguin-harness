/**
 * Shared scripted `fetch` fake for rsi-adapter unit tests (`testing.md` §3). Captures request
 * URLs, headers, and raw JSON bodies while replaying scripted JSON, non-JSON, or network errors.
 */
import type { RsiErrorCode } from "@prismshadow/rsi-protocol";

export interface RecordedFetchRequest {
  url: string;
  headers: Record<string, string>;
  bodyText: string;
  body: unknown;
}

export type ScriptedFetchStep =
  | {
      kind: "json";
      status?: number;
      body: unknown;
    }
  | {
      kind: "raw";
      status: number;
      bodyText: string;
      contentType?: string;
    }
  | {
      kind: "error";
      error: Error;
    };

export function rsiErrorStep(
  status: number,
  code: RsiErrorCode,
  options: { message?: string; retryable?: boolean; details?: Record<string, unknown> } = {},
): ScriptedFetchStep {
  return {
    kind: "json",
    status,
    body: {
      error: {
        code,
        message: options.message ?? code,
        phase: "push_traces",
        retryable: options.retryable ?? (status >= 500 || status === 429),
        repair_hint: "test",
        ...(options.details !== undefined ? { details: options.details } : {}),
      },
    },
  };
}

export function createScriptedFetch(steps: readonly ScriptedFetchStep[]): {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  requests: RecordedFetchRequest[];
} {
  let idx = 0;
  const requests: RecordedFetchRequest[] = [];
  return {
    requests,
    fetch: async (url, init) => {
      const bodyText = typeof init.body === "string" ? init.body : "";
      let parsedBody: unknown;
      try {
        parsedBody = bodyText === "" ? undefined : JSON.parse(bodyText);
      } catch {
        parsedBody = undefined;
      }
      const headers: Record<string, string> = {};
      if (init.headers && !Array.isArray(init.headers) && !(init.headers instanceof Headers)) {
        for (const [k, v] of Object.entries(init.headers)) {
          headers[k.toLowerCase()] = String(v);
        }
      }
      requests.push({ url, headers, bodyText, body: parsedBody });
      const step = steps[idx++];
      if (step === undefined) {
        throw new Error(`Unexpected extra fetch call #${idx} to ${url}`);
      }
      if (step.kind === "error") {
        throw step.error;
      }
      if (step.kind === "raw") {
        return new Response(step.bodyText, {
          status: step.status,
          headers: { "content-type": step.contentType ?? "text/plain" },
        });
      }
      return new Response(JSON.stringify(step.body), {
        status: step.status ?? 200,
        headers: { "content-type": "application/json" },
      });
    },
  };
}
