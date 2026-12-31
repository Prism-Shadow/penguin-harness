/**
 * Update-check service: resolves the newest published release and compares it with the running
 * version (core's VERSION), for the web UI's update reminder (GET /api/version/update-check).
 * The GitHub Releases API is asked first. When it fails, or has not answered within a moment,
 * the OSS mirror's `latest.json` is asked too, and the first valid answer wins.
 *
 * It asks on its own, on every page load, so it is strictly fail-soft: check()
 * never throws and never surfaces an upstream failure as a 5xx — a failed lookup returns
 * a normal response with `error` set and `latestVersion` null. Outcomes are cached
 * in-memory (success for 1 hour, failure for 10 minutes) so a sidebar that opens on every
 * page load cannot hammer GitHub's unauthenticated rate limit; concurrent requests share
 * one in-flight lookup. `PENGUIN_UPDATE_CHECK=off` disables the lookup entirely (no
 * network call), for air-gapped or privacy-sensitive deployments.
 *
 * The GitHub request mirrors the CLI's fetchLatestVersion (packages/cli/src/commands/update.ts):
 * same endpoint, same accept / user-agent headers, same 15s timeout — the server
 * cannot import the CLI package (the dependency runs the other way), hence the small
 * duplication. fetch and the clock are injectable so tests never touch the network.
 */
import {
  BUILD_DATE,
  VERSION,
  compareVersions,
  normalizeVersion,
  userAgent,
} from "@prismshadow/penguin-core";
import type { UpdateCheckResponse } from "../api/types.js";
import { Bind, Component, Interface, Use } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { Hono } from "hono";
import type { ClassCtx, Opaque } from "@prismshadow/penguin-core/kernel";
import {
  coreVersionRoutes,
  versionUpdateRoutes,
} from "@prismshadow/penguin-library-setting/version-routes";
import {
  OSS_LATEST_JSON_URL,
  latestMirroredRelease,
} from "@prismshadow/penguin-library-setting/release-mirror";
import { firstDocument } from "@prismshadow/penguin-library-plugin/mirror-fetch";
import type { Clock, Config } from "../hmr/capabilities.js";
import { processRestart } from "./process-restart.js";
import { versionReport } from "../version-report.js";
import type { UpdateJob } from "./update-job.js";
import type { HarnessHistoryIface } from "./harness-history.js";

/** Repository the released artifacts come from (same slug as cli/update.ts's REPO_SLUG). */
const REPO_SLUG = "Prism-Shadow/penguin-harness";
/** Releases API endpoint for the newest published release. */
export const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO_SLUG}/releases/latest`;

/** How long a successful lookup is served from cache. */
export const SUCCESS_TTL_MS = 60 * 60 * 1000;
/** How long a failed lookup is served from cache (short: transient failures should heal). */
export const FAILURE_TTL_MS = 10 * 60 * 1000;

/** GitHub's cap. The mirror is asked while it still runs, so their waits overlap. */
const GITHUB_TIMEOUT_MS = 15_000;

type UpdateCheckError = NonNullable<UpdateCheckResponse["error"]>;

/** The newest release, as either source tells it. */
interface LatestRelease {
  version: string;
  releaseUrl: string | null;
  publishedAt: string | null;
}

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
        currentVersion: VERSION,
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
   * GitHub's answer, or the mirror's when GitHub gives none. With both failing, the error is
   * GitHub's: it is the source the reader knows, and the one the taxonomy describes.
   */
  private async resolveLatest(): Promise<UpdateCheckResponse> {
    const checkedAt = this.clock.now().toISOString();
    const base = { currentVersion: VERSION, buildDate: BUILD_DATE, checkedAt };
    let error: UpdateCheckError = "network";
    try {
      const { version, releaseUrl, publishedAt } = await firstDocument(
        [LATEST_RELEASE_API, OSS_LATEST_JSON_URL],
        async (address, signal) => {
          if (address === OSS_LATEST_JSON_URL) return this.fromMirror(signal);
          const answer = await this.fromGitHub(signal);
          if (typeof answer === "string") {
            error = answer;
            throw new Error(answer);
          }
          return answer;
        },
      );
      return {
        ...base,
        latestVersion: version,
        updateAvailable: compareVersions(version, VERSION) > 0,
        releaseUrl,
        publishedAt,
      };
    } catch {
      return {
        ...base,
        latestVersion: null,
        updateAvailable: false,
        releaseUrl: null,
        publishedAt: null,
        error,
      };
    }
  }

  /**
   * Failure taxonomy mirrors the CLI's fetchLatestVersion: an unreachable endpoint or
   * timeout is "network"; a 403/429 is "rate_limited" (unauthenticated clients hit
   * GitHub's per-IP limit); any other non-2xx status, an unparsable body, or a body
   * without a usable tag_name is "bad_response".
   */
  private async fromGitHub(signal: AbortSignal): Promise<LatestRelease | UpdateCheckError> {
    let res: Response;
    try {
      res = await this.http.fetch(LATEST_RELEASE_API, {
        headers: { accept: "application/vnd.github+json", "user-agent": userAgent() },
        signal: AbortSignal.any([signal, AbortSignal.timeout(GITHUB_TIMEOUT_MS)]),
      });
    } catch {
      return "network";
    }
    if (res.status === 403 || res.status === 429) return "rate_limited";
    if (!res.ok) return "bad_response";

    let body: { tag_name?: unknown; html_url?: unknown; published_at?: unknown };
    try {
      body = (await res.json()) as typeof body;
    } catch {
      return "bad_response";
    }
    const version = typeof body.tag_name === "string" ? normalizeVersion(body.tag_name) : "";
    if (version === "") return "bad_response";
    return {
      version,
      releaseUrl: typeof body.html_url === "string" ? body.html_url : null,
      publishedAt: typeof body.published_at === "string" ? body.published_at : null,
    };
  }

  /** The mirror's newest release. Its pointer carries no publish date. */
  private async fromMirror(signal: AbortSignal): Promise<LatestRelease> {
    const { tag } = await latestMirroredRelease((url, init) => this.http.fetch(url, init), signal);
    return {
      version: normalizeVersion(tag),
      releaseUrl: `https://github.com/${REPO_SLUG}/releases/tag/${tag}`,
      publishedAt: null,
    };
  }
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
