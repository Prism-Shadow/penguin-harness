import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import {
  RSI_ERROR_META,
  RsiError,
  type EvalJob,
  type EvalJobAccepted,
  type EvalRunRequest,
  type EvalRunResult,
  type HarnessInfo,
  type RsiErrorCode,
  type RsiErrorPhase,
  type SkillsPullResponse,
  type SkillsPushResponse,
  type SkillsRollbackResponse,
} from "@prismshadow/rsi-protocol";
import { decryptControlToken } from "../service/crypto.js";
import type { RsiSourceRow } from "../store/types.js";
import {
  resolveAndValidateHost,
  SsrfError,
  validateAdapterUrl,
  type HostLookupFn,
  type ResolvedAddress,
  type SsrfPolicy,
} from "./ssrf.js";

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_RESPONSE_BYTES = 20 * 1024 * 1024;
const TRACE_PULL_MAX_RESPONSE_BYTES = 68 * 1024 * 1024;
const EVAL_MAX_RESPONSE_BYTES = 32 * 1024 * 1024;

export interface AdapterClientOptions {
  masterKey: Buffer;
  ssrfPolicy?: SsrfPolicy;
  caCert?: string | Buffer;
  timeoutMs?: number;
  lookup?: HostLookupFn;
}

export class AdapterClient {
  private readonly masterKey: Buffer;
  private readonly ssrfPolicy: SsrfPolicy;
  private readonly caCert?: string | Buffer;
  private readonly timeoutMs: number;
  private readonly lookup?: HostLookupFn;

  constructor(options: AdapterClientOptions) {
    this.masterKey = options.masterKey;
    this.ssrfPolicy = options.ssrfPolicy ?? {};
    this.caCert = options.caCert;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.lookup = options.lookup;
  }

  async getInfo(source: RsiSourceRow): Promise<HarnessInfo> {
    return this.request<HarnessInfo>(source, "GET", "/v1/info", "discovery");
  }

  async listTraces(source: RsiSourceRow, body: Record<string, unknown> = {}): Promise<unknown> {
    return this.request(source, "POST", "/v1/traces/list", "pull_traces", body);
  }

  async pullTrace(source: RsiSourceRow, body: Record<string, unknown>): Promise<unknown> {
    return this.request(
      source,
      "POST",
      "/v1/traces/pull",
      "pull_traces",
      body,
      TRACE_PULL_MAX_RESPONSE_BYTES,
    );
  }

  async pullSkills(
    source: RsiSourceRow,
    body: Record<string, unknown> = {},
  ): Promise<SkillsPullResponse> {
    return this.request<SkillsPullResponse>(source, "POST", "/v1/skills/pull", "skills", body);
  }

  async pushSkills(
    source: RsiSourceRow,
    body: Record<string, unknown>,
  ): Promise<SkillsPushResponse> {
    return this.request<SkillsPushResponse>(source, "POST", "/v1/skills/push", "push", body);
  }

  async rollbackSkills(
    source: RsiSourceRow,
    body: Record<string, unknown>,
  ): Promise<SkillsRollbackResponse> {
    return this.request<SkillsRollbackResponse>(
      source,
      "POST",
      "/v1/skills/rollback",
      "rollback",
      body,
    );
  }

  async runEval(
    source: RsiSourceRow,
    body: EvalRunRequest,
  ): Promise<EvalRunResult | EvalJobAccepted> {
    return this.request<EvalRunResult | EvalJobAccepted>(
      source,
      "POST",
      "/v1/eval/run",
      "eval",
      body,
      EVAL_MAX_RESPONSE_BYTES,
      { requireControlToken: true, requireEvalCapability: true },
    );
  }

  async getEvalJob(source: RsiSourceRow, jobId: string): Promise<EvalJob> {
    return this.request<EvalJob>(
      source,
      "GET",
      `/v1/eval/jobs/${encodeURIComponent(jobId)}`,
      "eval",
      undefined,
      EVAL_MAX_RESPONSE_BYTES,
      { requireControlToken: true, requireEvalCapability: true },
    );
  }

  private async request<T>(
    source: RsiSourceRow,
    method: "GET" | "POST",
    routePath: string,
    phase: RsiErrorPhase,
    body?: unknown,
    maxBytes = DEFAULT_MAX_RESPONSE_BYTES,
    options: { requireControlToken?: boolean; requireEvalCapability?: boolean } = {},
  ): Promise<T> {
    if (!source.connectionModes.includes("pull")) {
      throw new RsiError(
        "unsupported_capability",
        `Source ${source.sourceId} is configured as push-only.`,
        { phase },
      );
    }
    if (source.endpointUrl === null || source.endpointUrl === "") {
      throw new RsiError(
        "source_unavailable",
        `Source ${source.sourceId} has no endpoint_url configured.`,
        { phase },
      );
    }
    if (
      options.requireControlToken === true &&
      (source.controlTokenEnc === null || source.controlTokenEnc === undefined)
    ) {
      throw new RsiError(
        "unauthorized",
        `Source ${source.sourceId} has no control token for ${phase}.`,
        { phase },
      );
    }
    if (options.requireEvalCapability === true && !source.capabilities.eval.run) {
      throw new RsiError(
        "unsupported_capability",
        `Source ${source.sourceId} does not offer eval.run.`,
        { phase },
      );
    }

    const baseUrl = validateAdapterUrl(source.endpointUrl, this.ssrfPolicy);
    const resolved = await resolveAndValidateHost(baseUrl, this.ssrfPolicy, this.lookup);
    const targetUrl = new URL(routePath.replace(/^\//, ""), ensureTrailingSlash(baseUrl));
    const authToken =
      source.controlTokenEnc !== null && source.controlTokenEnc !== undefined
        ? decryptControlToken(this.masterKey, source.sourceId, source.controlTokenEnc)
        : null;

    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers: Record<string, string> = {
      accept: "application/json",
    };
    if (authToken !== null) headers.authorization = `Bearer ${authToken}`;
    if (payload !== undefined) {
      headers["content-type"] = "application/json";
      headers["content-length"] = String(Buffer.byteLength(payload, "utf8"));
    }

    const res = await dispatchPinnedRequest({
      url: targetUrl,
      pinned: resolved,
      method,
      headers,
      payload,
      caCert: this.caCert,
      timeoutMs: this.timeoutMs,
      maxBytes,
      phase,
    });

    if (res.statusCode >= 300 && res.statusCode < 400) {
      throw new SsrfError(
        "redirect_disallowed",
        `Adapter responded with disallowed HTTP ${res.statusCode} redirect.`,
      );
    }
    if (res.statusCode >= 400) {
      throw errorFromAdapterResponse(res.statusCode, res.bodyText, phase);
    }
    try {
      return JSON.parse(res.bodyText) as T;
    } catch {
      throw new RsiError("source_unavailable", "Adapter returned malformed JSON.", { phase });
    }
  }
}

function ensureTrailingSlash(url: URL): URL {
  const copy = new URL(url.toString());
  if (!copy.pathname.endsWith("/")) copy.pathname = `${copy.pathname}/`;
  return copy;
}

function pinnedLookup(pinned: ResolvedAddress): LookupFunction {
  return (_hostname, options, callback) => {
    if (options.all === true) {
      callback(null, [{ address: pinned.address, family: pinned.family }]);
      return;
    }
    callback(null, pinned.address, pinned.family);
  };
}

function dispatchPinnedRequest(args: {
  url: URL;
  pinned: ResolvedAddress;
  method: "GET" | "POST";
  headers: Record<string, string>;
  payload?: string;
  caCert?: string | Buffer;
  timeoutMs: number;
  maxBytes: number;
  phase: RsiErrorPhase;
}): Promise<{ statusCode: number; bodyText: string }> {
  return new Promise((resolve, reject) => {
    const isHttps = args.url.protocol === "https:";
    const lookup = pinnedLookup(args.pinned);
    const req = isHttps
      ? https.request(args.url, {
          method: args.method,
          headers: args.headers,
          lookup,
          ...(args.caCert !== undefined ? { ca: args.caCert } : {}),
        })
      : http.request(args.url, {
          method: args.method,
          headers: args.headers,
          lookup,
        });

    let settled = false;
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      req.destroy();
      reject(err);
    };

    req.setTimeout(args.timeoutMs, () => {
      fail(
        new RsiError(
          "source_unavailable",
          `Adapter request timed out after ${args.timeoutMs} ms.`,
          {
            phase: args.phase,
            retryable: true,
          },
        ),
      );
    });

    req.on("error", (err) => {
      fail(
        new RsiError("source_unavailable", `Adapter request failed: ${err.message}`, {
          phase: args.phase,
          retryable: true,
        }),
      );
    });

    req.on("response", (res) => {
      const statusCode = res.statusCode ?? 0;
      if (statusCode >= 300 && statusCode < 400) {
        res.resume();
        if (!settled) {
          settled = true;
          resolve({ statusCode, bodyText: "" });
        }
        return;
      }

      const chunks: Buffer[] = [];
      let total = 0;
      res.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total > args.maxBytes) {
          fail(
            new RsiError("payload_too_large", "Adapter response exceeded the size limit.", {
              phase: args.phase,
            }),
          );
          return;
        }
        chunks.push(chunk);
      });
      res.on("end", () => {
        if (settled) return;
        settled = true;
        resolve({ statusCode, bodyText: Buffer.concat(chunks).toString("utf8") });
      });
      res.on("error", (err) => {
        fail(
          new RsiError("source_unavailable", `Adapter response stream failed: ${err.message}`, {
            phase: args.phase,
            retryable: true,
          }),
        );
      });
    });

    if (args.payload !== undefined) req.write(args.payload, "utf8");
    req.end();
  });
}

function errorFromAdapterResponse(
  statusCode: number,
  bodyText: string,
  fallbackPhase: RsiErrorPhase,
): RsiError {
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: {
        code?: unknown;
        message?: unknown;
        phase?: unknown;
        retryable?: unknown;
        repair_hint?: unknown;
        details?: unknown;
      };
    };
    const err = parsed?.error;
    if (
      err !== undefined &&
      typeof err.code === "string" &&
      Object.hasOwn(RSI_ERROR_META, err.code) &&
      typeof err.message === "string"
    ) {
      const details =
        typeof err.details === "object" && err.details !== null && !Array.isArray(err.details)
          ? (err.details as Record<string, string>)
          : undefined;
      return new RsiError(err.code as RsiErrorCode, err.message, {
        phase: typeof err.phase === "string" ? (err.phase as RsiErrorPhase) : fallbackPhase,
        ...(typeof err.retryable === "boolean" ? { retryable: err.retryable } : {}),
        ...(typeof err.repair_hint === "string" ? { repair_hint: err.repair_hint } : {}),
        ...(details !== undefined ? { details } : {}),
      });
    }
  } catch {
    // Non-JSON or unexpected error body falls through to source_unavailable.
  }
  return new RsiError("source_unavailable", `Adapter responded with HTTP ${statusCode}.`, {
    phase: fallbackPhase,
    retryable: statusCode >= 500,
  });
}
