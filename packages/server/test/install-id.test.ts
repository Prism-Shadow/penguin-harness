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
