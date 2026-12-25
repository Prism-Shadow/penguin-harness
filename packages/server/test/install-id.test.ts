/**
 * The install-identity route's placement on the assembled server: /api/install rides the
 * PLATFORM, above the auth gate, so a pushed web bundle can never outrun the route it calls.
 *
 * The file behind the id, and the route's own behavior over a root (minted once, per-request
 * reads, overlapping callers), moved with the package that owns them:
 * library/setting/test/install-id.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { InstallResponse } from "../src/api/types.js";
import { readInstallId } from "@prismshadow/penguin-library-setting/install-id";
import { createTestApp } from "./helpers.js";
import type { TestApp } from "./helpers.js";

describe("GET /api/install", () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.cleanup();
  });

  it("mounts in the PLATFORM, so a pushed web bundle can never outrun the route it calls", async () => {
    // A hot push carries platform + cli + web dist as ONE version and never the runtime
    // (hmr/host.ts), so the route the pushed bundle asks for has to travel with the platform.
    // Mounted in the runtime it would be missing from exactly the installations that received
    // the new web dist by push, and the platform's own auth gate would 401 a public route.
    const platform = t.deps.tree.api<{ fetch(request: Request): Promise<Response> }>(
      "HttpModule",
      "http",
    );

    const res = await platform.fetch(new Request("http://localhost/api/install"));
    expect(res.status).toBe(200);
    expect(((await res.json()) as InstallResponse).installId).toBe(readInstallId(t.root));
  });
});

describe("runningCommit", () => {
  const build = {
    version: "0.2.13",
    describe: "v0.2.13-5-gabc1234",
    channel: "source" as const,
    buildDate: null,
    commit: "abc1234000000000000000000000000000000000",
    branch: null,
    dirty: false,
    runtime: { node: "24.0.0", platform: "linux", arch: "x64" },
  };
  const pushed = (revision: string) => ({
    ...build,
    harness: {
      source: { repo: "x", revision },
      pushedAt: null,
      bundles: { platform: null, cli: null, web: null },
    },
  });

  it("names the pushed harness's commit when a hot update put one here", () => {
    expect(runningCommit(pushed("v0.2.13-466-gE5FB8F261-dirty"))).toEqual({
      commit: "e5fb8f261",
      describe: "v0.2.13-466-gE5FB8F261-dirty",
    });
  });

  it("falls back to the build's commit when nothing was pushed or the revision names no commit", () => {
    const own = { commit: build.commit, describe: build.describe };
    expect(runningCommit({ ...build, harness: null })).toEqual(own);
    expect(runningCommit(pushed("v0.2.13"))).toEqual(own);
  });
});
