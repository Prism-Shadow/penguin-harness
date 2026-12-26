/**
 * Behavior tests for `SysControlModule` mounted inside the real `PlatformModule` tree via
 * `HttpModule.routes` and `HttpModule.upgrades` (and `attachUpgradeSeam`):
 *
 * - Given a normal server without `HMR_SYS_CONTROL_RESOURCE_ID`, `/api/v1/sys/health` is not
 *   mounted (404) and `/api/v1/sys/spawn` upgrades are refused 404.
 * - Given a server booted with an active `SysControl` capability, `/api/v1/sys/health` enforces
 *   Origin, Host, and Bearer with `Cache-Control: no-store`, `POST /api/v1/sys/promote` with a
 *   browser `Origin` header reaches `SysControlModule`'s own `origin_forbidden` gate (`403`),
 *   `WS /api/v1/sys/spawn` (`v5.channel.k8s.io`) runs through `attachUpgradeSeam` ->
 *   `HttpModule.upgrades` -> `SysControlModule`, and Full Mode `/api/hmr/assets/probe` rejects
 *   the bootstrap Bearer token (`401`).
 */
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { HmrHost } from "@prismshadow/penguin-hmr";
import { createSysAuthorizer } from "@prismshadow/penguin-library-sys/bootstrap";
import {
  K8S_CHANNEL,
  K8S_CHANNEL_V5_PROTOCOL,
  SYS_HEALTH_PATH,
  SYS_PROMOTE_PATH,
  SYS_SPAWN_PATH,
} from "@prismshadow/penguin-library-sys/control";
import { bootAppDeps, createApp, type ServerBoot } from "../src/app.js";
import { resolveServerConfig } from "../src/config.js";
import { HMR_SYS_CONTROL_RESOURCE_ID } from "../src/hmr/capabilities.js";
import { packagedPlatform, type PlatformApi } from "../src/hmr/platform.js";
import { attachUpgradeSeam, platformUpgradeDeps } from "../src/hmr/upgrade-seam.js";
import { createTestApp, makeTempRoot, type TestApp } from "./helpers.js";

const TOKEN = "b".repeat(64);

describe("SysControlModule inside PlatformModule", () => {
  let inactive: TestApp;

  beforeAll(async () => {
    inactive = await createTestApp();
  });

  afterAll(async () => {
    await inactive.cleanup();
  });

  it("exposes no /api/v1/sys/* routes or upgrades when inactive", async () => {
    const res = await inactive.app.request(SYS_HEALTH_PATH, {
      headers: { host: "localhost", authorization: `Bearer ${TOKEN}` },
    });
    expect(res.status).toBe(404);

    const server = http.createServer();
    attachUpgradeSeam(
      server,
      platformUpgradeDeps(inactive.deps.hmr, () => {}),
    );
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;
    try {
      const status = await new Promise<number>((resolve, reject) => {
        const ws = new WebSocket(
          `ws://127.0.0.1:${port}${SYS_SPAWN_PATH}?stdout=true&command=true`,
          [K8S_CHANNEL_V5_PROTOCOL],
          { headers: { Authorization: `Bearer ${TOKEN}`, Host: `127.0.0.1:${port}` } },
        );
        ws.on("unexpected-response", (_req, resp) => resolve(resp.statusCode ?? 0));
        ws.on("error", reject);
        ws.on("open", () => {
          ws.close();
          reject(new Error("expected 404 upgrade rejection"));
        });
      });
      expect(status).toBe(404);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  it("serves HTTP control and v5.channel.k8s.io spawn through HttpModule seams when active", async () => {
    const root = await makeTempRoot();
    const host = new HmrHost<PlatformApi>(root, packagedPlatform);
    host.resources.register(HMR_SYS_CONTROL_RESOURCE_ID, {
      active: true,
      canPromote: false,
      authorize: createSysAuthorizer({ token: TOKEN, allowedHosts: ["127.0.0.1"] }),
      mode: () => "full",
      promote: async () => {},
    });
    const config = {
      ...resolveServerConfig({ PENGUIN_HOME: root }),
      root,
      dbPath: ":memory:",
      seedAdminPassword: null,
    };
    const boot: ServerBoot = await bootAppDeps(config, [], undefined, undefined, host);
    const app = createApp(boot);
    const server = http.createServer();
    attachUpgradeSeam(
      server,
      platformUpgradeDeps(boot.hmr, () => {}),
    );
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;

    try {
      const auth = { host: `127.0.0.1:${port}`, authorization: `Bearer ${TOKEN}` };

      const health = await app.request(SYS_HEALTH_PATH, { headers: auth });
      expect(health.status).toBe(200);
      expect(health.headers.get("cache-control")).toBe("no-store");
      expect(((await health.json()) as { mode: string }).mode).toBe("full");

      const withOrigin = await app.request(SYS_PROMOTE_PATH, {
        method: "POST",
        headers: { ...auth, origin: "https://evil.test" },
      });
      expect(withOrigin.status).toBe(403);
      expect(((await withOrigin.json()) as { error: string }).error).toBe("origin_forbidden");

      // Full Mode /api/hmr/* uses real HmrRoutes (cookie / local API token), never the bootstrap token.
      const hmrProbe = await app.request("/api/hmr/assets/probe", {
        method: "POST",
        headers: { ...auth, "content-type": "application/json" },
        body: JSON.stringify({ shas: [] }),
      });
      expect(hmrProbe.status).toBe(401);

      const params = new URLSearchParams({ stdout: "true", stderr: "true" });
      for (const arg of [process.execPath, "-e", "process.stdout.write('ok-via-seam')"]) {
        params.append("command", arg);
      }
      const result = await new Promise<{ stdout: string; status: unknown; closeCode: number }>(
        (resolve, reject) => {
          const ws = new WebSocket(
            `ws://127.0.0.1:${port}${SYS_SPAWN_PATH}?${params.toString()}`,
            [K8S_CHANNEL_V5_PROTOCOL],
            { headers: { Authorization: `Bearer ${TOKEN}`, Host: `127.0.0.1:${port}` } },
          );
          const out: Buffer[] = [];
          const err: Buffer[] = [];
          ws.on("message", (data: Buffer) => {
            if (data[0] === K8S_CHANNEL.STDOUT) out.push(data.subarray(1));
            else if (data[0] === K8S_CHANNEL.ERR) err.push(data.subarray(1));
          });
          ws.on("close", (closeCode) =>
            resolve({
              stdout: Buffer.concat(out).toString("utf8"),
              status: JSON.parse(Buffer.concat(err).toString("utf8")),
              closeCode,
            }),
          );
          ws.on("error", reject);
        },
      );
      expect(result).toEqual({
        stdout: "ok-via-seam",
        status: { metadata: {}, status: "Success" },
        closeCode: 1000,
      });
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
      boot.hmr.dispose();
      boot.channels.dispose();
      boot.db.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
