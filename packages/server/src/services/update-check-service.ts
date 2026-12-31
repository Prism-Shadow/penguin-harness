/**
 * Update-check service: resolves the newest published release from the GitHub Releases
 * API and compares it with the running version (core's VERSION), for the web UI's
 * update reminder (GET /api/version/update-check).
 *
 * This is the server's only outbound internet call, so it is strictly fail-soft: check()
 * never throws and never surfaces an upstream failure as a 5xx — a failed lookup returns
 * a normal response with `error` set and `latestVersion` null. Outcomes are cached
 * in-memory (success for 1 hour, failure for 10 minutes) so a sidebar that opens on every
 * page load cannot hammer GitHub's unauthenticated rate limit; concurrent requests share
 * one in-flight lookup. `PENGUIN_UPDATE_CHECK=off` disables the lookup entirely (no
 * network call), for air-gapped or privacy-sensitive deployments.
 *
 * The request mirrors the CLI's fetchLatestVersion (packages/cli/src/commands/update.ts):
 * same endpoint, same accept / user-agent headers, same 15s timeout — the server
 * cannot import the CLI package (the dependency runs the other way), hence the small
 * duplication. fetch and the clock are injectable so tests never touch the network.
 */
import {
  BUILD_DATE,
  VERSION,
  compareVersions,
  isCandidateVersion,
  normalizeVersion,
  offeredVersion,
  readReleaseList,
  userAgent,
} from "@prismshadow/penguin-core";
import type { ListedRelease } from "@prismshadow/penguin-core";
import type { UpdateCheckResponse } from "../api/types.js";
import { Bind, Component, Interface, Use } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { Hono } from "hono";
import type { ClassCtx, Opaque } from "@prismshadow/penguin-core/kernel";
import {
  coreVersionRoutes,
  versionUpdateRoutes,
} from "@prismshadow/penguin-library-setting/version-routes";
import type { Clock, Config } from "../hmr/capabilities.js";
import { processRestart } from "./process-restart.js";
import { versionReport } from "../version-report.js";
import type { UpdateJob } from "./update-job.js";
import type { HarnessHistoryIface } from "./harness-history.js";

/** Repository the released artifacts come from (same slug as cli/update.ts's REPO_SLUG). */
const REPO_SLUG = "Prism-Shadow/penguin-harness";
/** Releases API endpoint for the newest published release. A pre-release is never its answer. */
export const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO_SLUG}/releases/latest`;
/** The recent releases, candidates included: asked only by a server that runs a candidate. */
export const RELEASE_LIST_API = `https://api.github.com/repos/${REPO_SLUG}/releases?per_page=20`;

/** How long a successful lookup is served from cache. */
export const SUCCESS_TTL_MS = 60 * 60 * 1000;
/** How long a failed lookup is served from cache (short: transient failures should heal). */
export const FAILURE_TTL_MS = 10 * 60 * 1000;

/** The network, as the update check reaches it; a test stands in a canned one. */
@Interface()
export abstract class HttpFetch {
  abstract fetch(
    input: string,
    init?: Opaque<"RequestInit", RequestInit>,
  ): Promise<Opaque<"Response", Response>>;
}
@Component()
export class GlobalFetch implements HttpFetch {
  fetch(input: string, init?: RequestInit): Promise<Response> {
    return fetch(input, init);
  }
}

@Component()
export class UpdateCheckService implements UpdateCheck {
  @Use() private readonly http!: HttpFetch;
  @Use() private readonly clock!: Clock;
  /** Environment to read PENGUIN_UPDATE_CHECK from; a test wires its own. */
  private env: Record<string, string | undefined> = process.env;
  /** The version offers are made for; a test wires its own. */
  private current: string = VERSION;
  private cached: { response: UpdateCheckResponse; expiresAt: number } | null = null;
  private inflight: Promise<UpdateCheckResponse> | null = null;

  /**
   * Never throws; never makes a network call when disabled or (without `force`) while
   * the cache is fresh. `force` — the web's manual "check for updates" action — skips
   * the freshness check and performs a real lookup even over a warm cache: the cache
   * exists to shield GitHub's unauthenticated rate limit from *passive* checks fired
   * by every sidebar open, and an explicit user click is rare enough to press through
   * it. Everything else is unchanged: the opt-out stays authoritative (force never
   * dials out under PENGUIN_UPDATE_CHECK=off), the outcome lands in the same cache
   * (subsequent passive checks reuse it), and concurrent callers — forced or not —
   * still share one in-flight lookup.
   */
  async check(force = false): Promise<UpdateCheckResponse> {
    if (this.env["PENGUIN_UPDATE_CHECK"] === "off") {
      return {
        currentVersion: this.current,
        buildDate: BUILD_DATE,
        latestVersion: null,
        updateAvailable: false,
        releaseUrl: null,
        publishedAt: null,
        checkedAt: this.clock.now().toISOString(),
        disabled: true,
      };
    }
    if (!force && this.cached && this.clock.now().getTime() < this.cached.expiresAt) {
      return this.cached.response;
    }
    this.inflight ??= this.lookup().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  /** One real lookup; stores the outcome (success or failure) in the cache with its TTL. */
  private async lookup(): Promise<UpdateCheckResponse> {
    const response = await this.resolveLatest();
    const ttl = response.error === undefined ? SUCCESS_TTL_MS : FAILURE_TTL_MS;
    this.cached = { response, expiresAt: this.clock.now().getTime() + ttl };
    return response;
  }

  /**
   * Failure taxonomy mirrors the CLI's fetchLatestVersion: an unreachable endpoint or
   * timeout is "network"; a 403/429 is "rate_limited" (unauthenticated clients hit
   * GitHub's per-IP limit); any other non-2xx status, an unparsable body, or a body
   * without a usable tag_name is "bad_response".
   */
  private async resolveLatest(): Promise<UpdateCheckResponse> {
    const checkedAt = this.clock.now().toISOString();
    const base = { currentVersion: this.current, buildDate: BUILD_DATE, checkedAt };
    const failure = (error: "network" | "rate_limited" | "bad_response"): UpdateCheckResponse => ({
      ...base,
      latestVersion: null,
      updateAvailable: false,
      releaseUrl: null,
      publishedAt: null,
      error,
    });

    const candidate = isCandidateVersion(this.current);
    let res: Response;
    try {
      res = await this.http.fetch(candidate ? RELEASE_LIST_API : LATEST_RELEASE_API, {
        headers: { accept: "application/vnd.github+json", "user-agent": userAgent() },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      return failure("network");
    }
    if (res.status === 403 || res.status === 429) return failure("rate_limited");
    if (!res.ok) return failure("bad_response");

    let body: unknown;
    try {
      body = await res.json();
    } catch {
      return failure("bad_response");
    }
    const found = candidate ? this.offerFrom(body) : latestRelease(body);
    if (found === null) return failure("bad_response");
    return {
      ...base,
      latestVersion: found.version,
      updateAvailable: compareVersions(found.version, this.current) > 0,
      releaseUrl: found.url,
      publishedAt: found.publishedAt,
    };
  }

  /** What the release list offers the running candidate; the candidate itself when nothing newer. */
  private offerFrom(list: unknown): ListedRelease | null {
    const newest = readReleaseList(list);
    if (newest === null) return null;
    const offered = offeredVersion(this.current, {
      release: newest.release?.version ?? null,
      candidate: newest.candidate?.version ?? null,
    });
    return (
      [newest.release, newest.candidate].find((r) => r?.version === offered) ?? {
        version: offered,
        url: null,
        publishedAt: null,
      }
    );
  }
}

/** The one release `releases/latest` answers with; null for a body without a usable tag. */
function latestRelease(body: unknown): ListedRelease | null {
  if (typeof body !== "object" || body === null) return null;
  const { tag_name, html_url, published_at } = body as Record<string, unknown>;
  const version = typeof tag_name === "string" ? normalizeVersion(tag_name) : "";
  if (version === "") return null;
  return {
    version,
    url: typeof html_url === "string" ? html_url : null,
    publishedAt: typeof published_at === "string" ? published_at : null,
  };
}

@Interface()
export abstract class UpdateCheck {
  abstract check(force?: boolean): Promise<UpdateCheckResponse>;
}

/**
 * The core's half of /api/version: the running release identity alone. Lives in the HTTP
 * core (src/platform.ts) so it needs nothing of the desktop bridge or the plugin market;
 * everything that reads the update job, the update check or the harness history is
 * VersionUpdateRoutes, mounted by the desktop bridge.
 */
@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "VersionModule.routes",
        prefix: "/api/version",
        auth: "user",
        order: 20,
      },
    ],
  },
})
export class VersionRoutes {
  @Use() private readonly config!: Config;
  @Bind("VersionModule.routes") routes!: Hono<AppEnv>;
  setup() {
    this.routes = coreVersionRoutes({ config: this.config, versionReport });
  }
}

/**
 * The desktop bridge's half of the same prefix: the update-check reminder, the admin
 * self-update with its restart, and the version history. Mounted beside the bridge's
 * other update plumbing (src/platform.ts); the core boots without it.
 */
@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "VersionUpdateModule.routes",
        prefix: "/api/version",
        auth: "user",
        order: 21,
      },
    ],
  },
})
export class VersionUpdateRoutes {
  @Use() private readonly updateCheck!: UpdateCheck;
  @Use() private readonly updateJob!: UpdateJob;
  @Use() private readonly history!: HarnessHistoryIface;
  @Bind("VersionUpdateModule.routes") routes!: Hono<AppEnv>;
  setup() {
    this.routes = versionUpdateRoutes({
      updateCheck: this.updateCheck,
      updateJob: this.updateJob,
      // The platform's own, claimed from nothing: the environment and the process it runs in.
      restart: processRestart(),
      history: this.history,
    });
  }
}
