/**
 * The version routes, mounted standalone (the route group this package owns — the server's
 * services/update-check-service.ts keeps the @Component that binds the real ports: the version
 * report, the update check, the self-update job and the restart control).
 *
 * - A signed-in account reads the version report and the update-check reminder; each route
 *   serves its port's answer unchanged, and `?force=1` reaches the check as the manual
 *   check's force.
 * - The self-update and the restart are admin-only; a member is refused `403 admin_required`.
 * - POST /update labels the run with the server's own lookup (never the request) and the CLI
 *   entry the environment names, and answers the job status the port returns.
 * - A restart on a process nothing supervises answers `no_supervisor` and does not leave; a
 *   supervised one answers first and asks the supervisor to relaunch.
 *
 * The check's own behavior (caching, fail-soft, opt-out), the update job's run, the version
 * report's assembler and the history's records are the server's ports; their cases stay with
 * the server suite (packages/server/test/version.test.ts).
 */
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { VersionReport } from "@prismshadow/penguin-core";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import { HarnessHistoryIface } from "@prismshadow/penguin-library-trace/harness-history";
import { versionRoutes } from "../src/version-routes.js";
import type {
  RestartResponse,
  UpdateCheckResponse,
  UpdateJobStatus,
  VersionRouteDeps,
} from "../src/version-routes.js";
import { asUser, makeTempRoot, removeTempRoot, userRow } from "./helpers.js";

/** The report the port hands over, served unchanged. */
const REPORT = {
  version: "0.2.20",
  describe: "v0.2.20",
  channel: "source",
  harness: null,
} as VersionReport;

/** The check's answer, served unchanged. */
const CHECK: UpdateCheckResponse = {
  currentVersion: "0.2.20",
  buildDate: null,
  latestVersion: "99.0.0",
  updateAvailable: true,
  releaseUrl: "https://example.com/penguin-harness/releases/tag/v99.0.0",
  publishedAt: "2026-07-01T00:00:00.000Z",
  checkedAt: "2026-07-01T00:00:00.000Z",
};

/** The history port the routes reach; its records are the server's own. */
class StubHistory extends HarnessHistoryIface {
  list = async () => ({ current: null, entries: [], lastRollback: null });
  table = async () => null;
  rollback = async () => false;
}

/** One standalone mount over stub ports, with every port's calls recorded. */
async function mount(
  user: { id: string; isAdmin: boolean },
  overrides: Partial<VersionRouteDeps> = {},
) {
  const root = await makeTempRoot();
  const calls = {
    reportRoots: [] as string[],
    checkForced: [] as boolean[],
    started: [] as Array<{ cliEntry: string | null; target: string | null }>,
    restartRequests: 0,
  };
  const deps: VersionRouteDeps = {
    config: { root },
    updateCheck: {
      check: async (force = false) => {
        calls.checkForced.push(force);
        return CHECK;
      },
    },
    updateJob: {
      status: () => ({ state: "idle", targetVersion: null, output: "" }),
      start: (cliEntry, target) => {
        calls.started.push({ cliEntry, target });
        return { state: "done", targetVersion: target, output: "" };
      },
    },
    restart: {
      supervised: () => false,
      request: () => {
        calls.restartRequests++;
      },
    },
    history: new StubHistory(),
    versionReport: async (reportRoot) => {
      calls.reportRoots.push(reportRoot);
      return REPORT;
    },
    ...overrides,
  };
  const app = new Hono();
  app.onError(handleError);
  app.use("*", asUser(userRow(user.id, user.isAdmin)));
  app.route("/api/version", versionRoutes(deps));
  return {
    app,
    root,
    calls,
    close: () => removeTempRoot(root),
  };
}

const errorCode = async (res: Response) =>
  ((await res.json()) as { error: { code: string } }).error.code;

describe("GET /api/version", () => {
  it("serves the version report the port assembled, for the server's configured root", async () => {
    const t = await mount({ id: "admin", isAdmin: true });
    try {
      const res = await t.app.request("/api/version");
      expect(res.status).toBe(200);
      expect((await res.json()) as VersionReport).toEqual(REPORT);
      expect(t.calls.reportRoots).toEqual([t.root]);
    } finally {
      await t.close();
    }
  });
});

describe("GET /api/version/update-check", () => {
  it("serves the check's answer unchanged", async () => {
    const t = await mount({ id: "admin", isAdmin: true });
    try {
      const res = await t.app.request("/api/version/update-check");
      expect(res.status).toBe(200);
      expect((await res.json()) as UpdateCheckResponse).toEqual(CHECK);
      expect(t.calls.checkForced).toEqual([false]);
    } finally {
      await t.close();
    }
  });

  it("reaches ?force=1 through as the manual check's force", async () => {
    const t = await mount({ id: "admin", isAdmin: true });
    try {
      const res = await t.app.request("/api/version/update-check?force=1");
      expect(res.status).toBe(200);
      expect(t.calls.checkForced).toEqual([true]);
    } finally {
      await t.close();
    }
  });
});

describe("GET|POST /api/version/update", () => {
  let savedEntry: string | undefined;

  beforeEach(() => {
    savedEntry = process.env.PENGUIN_CLI_ENTRY;
    delete process.env.PENGUIN_CLI_ENTRY;
  });
  afterEach(() => {
    if (savedEntry === undefined) delete process.env.PENGUIN_CLI_ENTRY;
    else process.env.PENGUIN_CLI_ENTRY = savedEntry;
  });

  it("is admin-only both ways, and starts nothing for a member", async () => {
    const t = await mount({ id: "member", isAdmin: false });
    try {
      expect((await t.app.request("/api/version/update")).status).toBe(403);
      const post = await t.app.request("/api/version/update", { method: "POST" });
      expect(post.status).toBe(403);
      expect(await errorCode(post)).toBe("admin_required");
      expect(t.calls.started).toEqual([]);
    } finally {
      await t.close();
    }
  });

  it("answers an admin with the job status, and labels the run with the server's own lookup", async () => {
    const t = await mount({ id: "admin", isAdmin: true });
    try {
      const get = await t.app.request("/api/version/update");
      expect(get.status).toBe(200);
      expect((await get.json()) as UpdateJobStatus).toEqual({
        state: "idle",
        targetVersion: null,
        output: "",
      });

      const post = await t.app.request("/api/version/update", { method: "POST" });
      expect(post.status).toBe(200);
      expect((await post.json()) as UpdateJobStatus).toEqual({
        state: "done",
        targetVersion: "99.0.0",
        output: "",
      });
      expect(t.calls.started).toEqual([{ cliEntry: null, target: "99.0.0" }]);
    } finally {
      await t.close();
    }
  });

  it("hands the CLI entry the environment names to the job", async () => {
    process.env.PENGUIN_CLI_ENTRY = "/bin/penguin";
    const t = await mount({ id: "admin", isAdmin: true });
    try {
      await t.app.request("/api/version/update", { method: "POST" });
      expect(t.calls.started).toEqual([{ cliEntry: "/bin/penguin", target: "99.0.0" }]);
    } finally {
      await t.close();
    }
  });

  it("targets nothing when the server's own lookup found no update", async () => {
    const t = await mount(
      { id: "admin", isAdmin: true },
      {
        updateCheck: {
          check: async () => ({
            currentVersion: "0.2.20",
            buildDate: null,
            latestVersion: null,
            updateAvailable: false,
            releaseUrl: null,
            publishedAt: null,
            checkedAt: "2026-07-01T00:00:00.000Z",
          }),
        },
      },
    );
    try {
      await t.app.request("/api/version/update", { method: "POST" });
      expect(t.calls.started).toEqual([{ cliEntry: null, target: null }]);
    } finally {
      await t.close();
    }
  });
});

describe("POST /api/version/restart", () => {
  it("is admin-only", async () => {
    const t = await mount({ id: "member", isAdmin: false });
    try {
      const res = await t.app.request("/api/version/restart", { method: "POST" });
      expect(res.status).toBe(403);
      expect(await errorCode(res)).toBe("admin_required");
      expect(t.calls.restartRequests).toBe(0);
    } finally {
      await t.close();
    }
  });

  it("answers no_supervisor and does not leave when nothing supervises the process", async () => {
    const t = await mount({ id: "admin", isAdmin: true });
    try {
      const res = await t.app.request("/api/version/restart", { method: "POST" });
      expect(res.status).toBe(200);
      expect((await res.json()) as RestartResponse).toEqual({
        restarting: false,
        reason: "no_supervisor",
      });
      expect(t.calls.restartRequests).toBe(0);
    } finally {
      await t.close();
    }
  });

  it("answers first, then asks the supervisor to relaunch", async () => {
    const supervised = { value: true };
    const t = await mount(
      { id: "admin", isAdmin: true },
      {
        restart: {
          supervised: () => supervised.value,
          request: () => {
            t.calls.restartRequests++;
          },
        },
      },
    );
    try {
      const res = await t.app.request("/api/version/restart", { method: "POST" });
      expect(res.status).toBe(200);
      expect((await res.json()) as RestartResponse).toEqual({ restarting: true });
      // The answer is on the wire before the leaving; the delay lets the response flush.
      expect(t.calls.restartRequests).toBe(0);
      await new Promise((resolve) => setTimeout(resolve, 120));
      expect(t.calls.restartRequests).toBe(1);
    } finally {
      await t.close();
    }
  });
});
