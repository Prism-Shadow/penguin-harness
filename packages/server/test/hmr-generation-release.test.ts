/**
 * - Given `bootAppDeps` + `createApp` + `liveNode`, swapping to a new generation via `reassemble()`
 *   serves the new generation, falls back weakly mid-swap, releases Generation-0 `ModuleTree`,
 *   `Auth`, `Http`, `TerminalManager`, and `SessionManager` under V8 garbage collection, and keeps
 *   `/api/hmr/*` write routes reachable (`200`, cross-origin `403`, legacy pair `200`) after a
 *   treeless generation commits and V8 collects the previous tree.
 */
import { execFileSync } from "node:child_process";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ModuleTree } from "@prismshadow/penguin-core/kernel";
import { liveNode } from "../src/hmr/live-node.js";

describe("HMR generation release", () => {
  it(
    "falls back weakly mid-swap and releases Generation-0 ModuleTree, Auth, TerminalManager, and SessionManager under --expose-gc",
    { timeout: 60_000 },
    async () => {
      // 1. Mid-swap fallback behavior on liveNode.
      let active: { id: string } | null = { id: "gen0" };
      const fakeBoot = {
        get tree(): ModuleTree {
          if (active === null) throw new Error("mid-swap");
          const captured = active;
          return { api: () => captured } as unknown as ModuleTree;
        },
      };
      const node = liveNode<{ id: string }>(fakeBoot, "IdentityModule", "Auth");
      expect(node().id).toBe("gen0");
      const heldMidSwap = active;
      active = null;
      expect(node()).toBe(heldMidSwap);
      active = { id: "gen1" };
      expect(node().id).toBe("gen1");

      // 2. Real V8 --expose-gc verification over built bootAppDeps + createApp + liveNode + reassemble():
      //    after one in-place reassembly, Generation-0's ModuleTree, Auth, TerminalManager, and
      //    SessionManager must all be collected (0 stale strong retainers in app.ts / live-node.ts).
      const work = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-weakref-gc-"));
      try {
        const repoRoot = path.resolve(import.meta.dirname, "../../..");
        const probeScript = path.join(work, "gc-probe.mjs");
        const serverAppUrl = new URL("../src/app.ts", import.meta.url).href;
        const serverConfigUrl = new URL("../src/config.ts", import.meta.url).href;
        const serverPlatformUrl = new URL("../src/hmr/platform.ts", import.meta.url).href;
        const liveNodeUrl = new URL("../src/hmr/live-node.ts", import.meta.url).href;
        const hmrUrl = new URL("../../hmr/dist/index.js", import.meta.url).href;
        const tsxLoader = path.join(repoRoot, "node_modules", "tsx", "dist", "loader.mjs");

        await fsp.writeFile(
          probeScript,
          `
import path from "node:path";
import { HmrHost } from ${JSON.stringify(hmrUrl)};
import { bootAppDeps, createApp } from ${JSON.stringify(serverAppUrl)};
import { resolveServerConfig } from ${JSON.stringify(serverConfigUrl)};
import { packagedPlatform, PlatformIface, platformImpl } from ${JSON.stringify(serverPlatformUrl)};
import { liveNode } from ${JSON.stringify(liveNodeUrl)};

const root = ${JSON.stringify(path.join(work, "home"))};
let reassembleFn = null;
const host = new HmrHost(root, {
  ...packagedPlatform,
  iface: PlatformIface,
  impl: {
    create: (ctx, context, children) =>
      platformImpl.create(ctx, context, children, (r) => {
        reassembleFn = r;
      }),
  },
});
const config = {
  ...resolveServerConfig({ PENGUIN_HOME: root }),
  root,
  dbPath: ":memory:",
  webDist: path.join(root, "__no_web__"),
  seedAdminPassword: null,
  cliEntry: null,
};
const deps = await bootAppDeps(config, [], undefined, undefined, host);
const app = createApp(deps);
const authLive = liveNode(deps, "IdentityModule", "Auth");
// Touch authLive() before swap (as boot.ts seedAdmin() does), leaving createApp's other resolvers untouched!
await authLive().seedAdmin();

const refs = (() => {
  const tree0 = deps.tree;
  const auth0 = authLive();
  const terminals0 = tree0.api("TerminalModule", "terminals");
  const sessions0 = tree0.api("SessionRuntimeModule", "Sessions");
  const http0 = tree0.api("HttpCoreModule", "Http");
  return {
    tree: new WeakRef(tree0),
    auth: new WeakRef(auth0),
    terminals: new WeakRef(terminals0),
    sessions: new WeakRef(sessions0),
    http: new WeakRef(http0),
  };
})();

const ok = await reassembleFn();
if (!ok) throw new Error("reassemble failed");
// Exercise one anonymous request without hitting errors/settings/access resolvers.
await app.request("/api/version");

for (let i = 0; i < 6; i++) {
  global.gc();
  await new Promise((r) => setTimeout(r, 20));
}

const alive = Object.entries(refs)
  .filter(([, ref]) => ref.deref() !== undefined)
  .map(([k]) => k);

deps.hmr.dispose();
deps.channels.dispose();
deps.db.close();

// 3. Treeless generation + V8 GC: once business() becomes null and V8 collects the previous
//    ModuleTree and Http surface, /api/hmr/* write routes must remain reachable via legacyOwnOrigin.
let activeHttp = { ownOrigin: () => false };
let activeTree = {
  has: (m) => m === "HttpCoreModule",
  api: (m, a) => {
    if (m === "HttpCoreModule" && a === "Http" && activeHttp !== null) return activeHttp;
    throw new Error("missing " + m + "." + a);
  },
};
const treelessRoot = ${JSON.stringify(path.join(work, "treeless-home"))};
const treelessHost = new HmrHost(treelessRoot, {
  id: "treeless-probe",
  iface: PlatformIface,
  context: { motd: "probe" },
  impl: {
    create: async () => ({
      park: () => ({ motd: "probe" }),
      info: () => ({ impl: "treeless" }),
      log: () => {},
      http: async (req) =>
        new Response(JSON.stringify({ ok: true, path: new URL(req.url).pathname }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      terminals: () => ({ handleIds: () => [] }),
      attachStream: () => {},
      business: () => activeTree,
      shutdown: async () => {},
      drained: () => undefined,
    }),
  },
});
const treelessDeps = await bootAppDeps(
  {
    ...resolveServerConfig({ PENGUIN_HOME: treelessRoot }),
    root: treelessRoot,
    dbPath: ":memory:",
    webDist: path.join(treelessRoot, "__no_web__"),
    seedAdminPassword: null,
    cliEntry: null,
  },
  [],
  undefined,
  undefined,
  treelessHost,
);
const treelessApp = createApp(treelessDeps);
const treelessRefs = (() => ({
  tree: new WeakRef(activeTree),
  http: new WeakRef(activeHttp),
}))();
activeTree = null;
activeHttp = null;

for (let i = 0; i < 6; i++) {
  global.gc();
  await new Promise((r) => setTimeout(r, 20));
}
const gen1Collected =
  treelessRefs.tree.deref() === undefined && treelessRefs.http.deref() === undefined;
let treeThrows = false;
try {
  void treelessDeps.tree;
} catch {
  treeThrows = true;
}

const sameOriginRes = await treelessApp.request("http://localhost/api/hmr/assets/probe", {
  method: "POST",
  headers: {
    host: "localhost",
    origin: "http://localhost",
    "content-type": "application/json",
  },
  body: JSON.stringify({ hashes: [] }),
});
const crossOriginRes = await treelessApp.request("http://localhost/api/hmr/assets/probe", {
  method: "POST",
  headers: {
    host: "localhost",
    origin: "http://evil.example",
    "content-type": "application/json",
  },
  body: JSON.stringify({ hashes: [] }),
});
const legacyPairRes = await treelessApp.request(
  "http://localhost/api/builtin-browser/extension/pair",
  {
    method: "POST",
    headers: {
      host: "localhost",
      origin: "chrome-extension://dodgfhpcbmkjfcbgnoidablfgjjhhmgp",
      "content-type": "application/json",
    },
    body: "{}",
  },
);

treelessDeps.hmr.dispose();
treelessDeps.channels.dispose();
treelessDeps.db.close();

process.stdout.write(
  JSON.stringify({
    alive,
    treelessGc: {
      gen1Collected,
      treeThrows,
      sameOriginStatus: sameOriginRes.status,
      crossOriginStatus: crossOriginRes.status,
      legacyPairStatus: legacyPairRes.status,
    },
  }),
);
`,
          "utf8",
        );

        const raw = execFileSync(
          process.execPath,
          [
            "--expose-gc",
            "--disable-warning=ExperimentalWarning",
            "--import",
            tsxLoader,
            probeScript,
          ],
          { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
        );
        const lastBrace = raw.lastIndexOf('{"alive":');
        expect(lastBrace).toBeGreaterThanOrEqual(0);
        const parsed = JSON.parse(raw.slice(lastBrace)) as {
          alive: string[];
          treelessGc: {
            gen1Collected: boolean;
            treeThrows: boolean;
            sameOriginStatus: number;
            crossOriginStatus: number;
            legacyPairStatus: number;
          };
        };
        expect(parsed.alive).toEqual([]);
        expect(parsed.treelessGc).toEqual({
          gen1Collected: true,
          treeThrows: true,
          sameOriginStatus: 200,
          crossOriginStatus: 403,
          legacyPairStatus: 200,
        });
      } finally {
        await fsp.rm(work, { recursive: true, force: true });
      }
    },
  );
});
