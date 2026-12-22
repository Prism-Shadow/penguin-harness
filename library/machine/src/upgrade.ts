/**
 * Sending THIS server's hot-pushed build to a machine, and applying it there.
 *
 * The same three artifacts the local server was pushed — platform, cli, web (plus any native
 * assets) — are re-packed into the body `/api/hmr/upgrade` takes and POSTed to the machine's
 * OWN copy of that endpoint, through the connection this side holds to it. What the far side
 * answers is the endpoint's own JSON, with its own error codes, exactly as the local push
 * reads it.
 *
 * The result is a hot swap: seconds, no restart, and nothing that machine was running dies.
 * That is the difference between this and reinstalling, which replaces the program on disk
 * and needs the server bounced to take effect.
 */
import http from "node:http";
import { machineApi } from "./machine-api.js";
import type { MachineBuildReader, MachineResidentIdentity } from "./ports.js";
import { LEAVE_OUT, UNSATISFIED_PLUGINS_HEADER } from "./contract.js";

/**
 * Media type for manifest-gated hot upgrades on POST /api/hmr/upgrade (matches
 * `packages/hmr/src/main.ts` `HMR_MANIFEST_UPGRADE_CONTENT_TYPE`), so receivers without
 * resident-identity enforcement reject with HTTP 400 instead of silently applying.
 */
export const HMR_MANIFEST_UPGRADE_CONTENT_TYPE =
  "application/vnd.penguin.hmr-manifest-upgrade+gzip";

export type { MachineResidentIdentity };

/**
 * How long the request may go without a byte moving (a socket idle timeout, not a deadline on
 * the whole exchange): a build of any size crosses a slow link as long as it keeps moving, and
 * the far side's unpack, boot and commit before it answers fit inside. The far side's own
 * server allows a long body the same way (packages/server's index.ts, REQUEST_TIMEOUT_MS).
 */
const APPLY_TIMEOUT_MS = 10 * 60_000;

export type UpgradeOutcome =
  /**
   * The machine took the build and is running it. `persisted` is its own word on whether the
   * version was also written to its disk: false means live now and gone at its next restart
   * (host.ts's persistVersion), which is not the same fact as upgraded, and is not recorded
   * as one.
   */
  | { kind: "upgraded"; detail: string; persisted: boolean }
  /**
   * The machine answered, and said no — a refused body, a runtime that cannot take it.
   * `residentMismatch` is set only on explicit HTTP 409 `resident_mismatch` from the remote
   * server's resident-admission gate; generic 4xx refusals (such as HTTP 400) do not set it.
   */
  | { kind: "refused"; detail: string; residentMismatch?: true }
  /** Nothing to send: this server has never been pushed to. */
  | { kind: "no-build" }
  /**
   * Nothing to update: no server is running over there. A hot swap replaces the code a
   * RUNNING server is serving, so this is not a failure — whatever is on its disk is what it
   * will load when it next starts.
   */
  | { kind: "no-server" }
  /** Could not reach it, or it never answered; `detail` is its own words where there are any. */
  | { kind: "failed"; step: string; detail: string };

/** The machine's own words for a refusal: the API error envelope's message, else the text. */
export function refusalDetail(status: number, text: string): string {
  try {
    const body = JSON.parse(text) as { error?: { message?: string } };
    const message = body.error?.message;
    if (typeof message === "string" && message !== "") return message;
  } catch {
    // Not the API's error envelope; the text itself is the best there is.
  }
  const said = text.trim();
  return said === "" ? `it refused with ${status} and said nothing` : said;
}

/** Applies this server's build on the machine reachable at `port`. Never throws. */
export async function upgradeRemote(opts: {
  /** A dial through the machine's connection, and its server's port over there. */
  agent: http.Agent;
  port: number;
  /** A session on that machine, as its own cookie (`penguin_session=…`). */
  cookie: string;
  dataRoot: string;
  /**
   * Reads this server's own pushed build (the assembly binds the server's push seam). Omitted
   * only where there is nothing to read — the packaged build — which answers `no-build`.
   */
  readBuild?: MachineBuildReader;
  /**
   * Verified resident runtime/host identity of this server. When present, the request uses the
   * manifest-gated content type and carries `resident` so a remote server with a different
   * runtime or host refuses the hot swap instead of applying onto a mismatched resident.
   */
  resident?: MachineResidentIdentity | null;
  onProgress?: (line: string) => void;
}): Promise<UpgradeOutcome> {
  const resident = opts.resident ?? null;
  const payload =
    opts.readBuild !== undefined
      ? opts.readBuild(opts.dataRoot, resident !== null ? { resident } : undefined)
      : null;
  if (payload === null) return { kind: "no-build" };
  const contentType = resident !== null ? HMR_MANIFEST_UPGRADE_CONTENT_TYPE : "application/gzip";
  opts.onProgress?.(`Sending this build (${(payload.byteLength / 1048576).toFixed(1)} MB)…`);
  let answer: { status: number; text: string };
  try {
    answer = await machineApi(opts.agent, opts.port, opts.cookie).postBytes(
      "/api/hmr/upgrade",
      contentType,
      payload,
      APPLY_TIMEOUT_MS,
      // Whether to run this build was decided on this server; the machine follows it, and
      // is not left on another build for a plugin of its own that this one cannot run. What
      // it runs without is said on the machine: its installed-plugins page and error record.
      { [UNSATISFIED_PLUGINS_HEADER]: LEAVE_OUT },
    );
  } catch (err) {
    return {
      kind: "failed",
      step: "apply",
      detail: (err instanceof Error ? err.message : String(err)).slice(0, 400),
    };
  }
  return classifyUpgradeAnswer(answer.status, answer.text);
}

/**
 * What the endpoint's answer means. A refusal is an ANSWER: the machine was reached and said
 * no, which is not the same as failing to reach it, and the page offers different things for
 * the two. And a 2xx is not yet a yes: `/api/hmr/upgrade` answers 200 for `blocked` — the
 * running version kept serving, the body names what would have been discarded — so clients
 * keep one parsing path (hmr/routes.ts), and scripts/deploy.mjs reads it the same way.
 */
export function classifyUpgradeAnswer(status: number, text: string): UpgradeOutcome {
  if (status < 200 || status >= 300) {
    let errorCode: string | undefined;
    try {
      const parsed = JSON.parse(text) as { error?: { code?: unknown } };
      if (typeof parsed.error?.code === "string") errorCode = parsed.error.code;
    } catch {
      // Non-JSON error body.
    }
    const residentMismatch = status === 409 && errorCode === "resident_mismatch";
    return {
      kind: "refused",
      detail: refusalDetail(status, text).slice(0, 400),
      ...(residentMismatch ? { residentMismatch: true as const } : {}),
    };
  }
  let body: {
    status?: unknown;
    persisted?: unknown;
    dropped?: unknown;
    missing?: unknown;
    invalid?: unknown;
  };
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    return {
      kind: "refused",
      detail: `it answered ${status} with something that is not its outcome: ${text.trim().slice(0, 200)}`,
    };
  }
  if (body.status === "blocked") {
    const names = (key: "dropped" | "missing" | "invalid") =>
      Array.isArray(body[key]) && body[key].length > 0
        ? `${key}: ${(body[key] as string[]).join(", ")}`
        : null;
    const why = [names("missing"), names("invalid"), names("dropped")]
      .filter((s) => s !== null)
      .join("; ");
    return {
      kind: "refused",
      detail: `it kept its current version${why === "" ? "" : ` — ${why}`}`.slice(0, 400),
    };
  }
  if (body.status !== "ok") {
    return {
      kind: "refused",
      detail: `it answered ${status} with an outcome this build does not know: ${text.trim().slice(0, 200)}`,
    };
  }
  return {
    kind: "upgraded",
    detail: text.trim().slice(0, 400),
    persisted: body.persisted !== false,
  };
}
