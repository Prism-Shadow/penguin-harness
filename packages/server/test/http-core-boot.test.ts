/**
 * The HTTP core boots on its own: no DesktopBridgeModule, no PluginMarketModule — none of
 * the business groups at all. Its own children (the assembled surface, the hot-update push,
 * the health answer, the boot-identity handshake, the version report) reach for nothing but
 * the runtime capabilities, the settings store and the narrow auth face, which the reduced
 * tree here provides. The update half of /api/version is the desktop bridge's (it reads the
 * update job and the harness history); the core's half is the release identity alone.
 *
 * The tree is assembled from the platform's own group modules over the claimed capabilities
 * — the instances platformDef builds — with the two Observability nodes that read the
 * Project domain stood in for (their group is kept; the Project-facing nodes are the only
 * part of it that would drag Projects in).
 */
import { describe, expect, it } from "vitest";
import type {
  IfaceTable,
  ManifestTable,
  ModuleClass,
  ModuleDef,
} from "@prismshadow/penguin-core/kernel";
import { bootModules, moduleDefOf } from "@prismshadow/penguin-core/kernel";
import { usePreinstallExclusions } from "@prismshadow/penguin-core";
import { HmrHost, hmrControl } from "@prismshadow/penguin-hmr";
import { openDatabase } from "@prismshadow/penguin-library-db/database";
import {
  HMR_CHANNELS_RESOURCE_ID,
  HMR_CONFIG_RESOURCE_ID,
  HMR_CONTROL_RESOURCE_ID,
  HMR_DB_RESOURCE_ID,
  HMR_HOST_RESOURCE_ID,
  HMR_INTERFACES,
  HMR_INTERFACES_RESOURCE_ID,
  HMR_OVERRIDES_RESOURCE_ID,
  HMR_PROXY_RESOURCE_ID,
  RuntimeConfig,
  RuntimeDb,
  RuntimeChannels,
  RuntimeProxy,
  RuntimeHmr,
  RuntimeHmrControl,
  AppReassembly,
  RuntimeDesktop,
  RuntimeAuthState,
  RuntimeResourceGroups,
  claimHmrCapabilities,
  type HmrCapabilities,
} from "../src/hmr/capabilities.js";
import { applyProxySettings } from "../src/net/proxy.js";
import { ChannelHub } from "../src/runtime/channel.js";
import { packagedPlatform } from "../src/hmr/platform.js";
import {
  HttpCoreModule,
  IdentityModule,
  ObservabilityModule,
  SettingsModule,
  RuntimeModule,
} from "../src/platform.js";
import { makeTempRoot, removeTempRoot, testConfig } from "./helpers.js";

/** The capability nodes, pre-built over the claim — platformDef's own list. */
function capabilityInstances(caps: HmrCapabilities): Map<ModuleClass, object> {
  const entries: Array<[ModuleClass, object]> = [
    [RuntimeConfig, new RuntimeConfig(caps)],
    [RuntimeDb, new RuntimeDb(caps)],
    [RuntimeChannels, new RuntimeChannels(caps)],
    [RuntimeProxy, new RuntimeProxy(caps)],
    [RuntimeHmr, new RuntimeHmr(caps)],
    [RuntimeHmrControl, new RuntimeHmrControl(caps)],
    [AppReassembly, new AppReassembly(async () => false)],
    [RuntimeDesktop, new RuntimeDesktop(caps)],
    [RuntimeAuthState, new RuntimeAuthState(caps)],
    [RuntimeResourceGroups, new RuntimeResourceGroups(() => true)],
  ];
  return new Map(entries);
}

describe("the HTTP core boots without the desktop bridge or the plugin market", () => {
  it("boots a reduced tree of runtime, settings, identity, observability and the HTTP core", async () => {
    // Library-wide, as helpers.ts does for its own apps: this boot must not pull the
    // workbench app's preinstall (and its typecheck) into what is a boot-shape test.
    usePreinstallExclusions(["rsi-workbench"]);
    const root = await makeTempRoot();
    const config = { ...testConfig(root), dbPath: ":memory:" };
    const db = openDatabase(config.dbPath);
    const channels = new ChannelHub();
    const hmr = new HmrHost(root, packagedPlatform);
    const ctl = hmrControl(hmr, () => {});
    const resources = hmr.resources;
    // The claim, exactly as the App's boot publishes it: the descriptor leads, then the
    // objects themselves.
    resources.register(HMR_INTERFACES_RESOURCE_ID, HMR_INTERFACES);
    resources.register(HMR_CONFIG_RESOURCE_ID, config);
    resources.register(HMR_DB_RESOURCE_ID, db);
    resources.register(HMR_CHANNELS_RESOURCE_ID, channels);
    resources.register(HMR_PROXY_RESOURCE_ID, applyProxySettings);
    resources.register(HMR_HOST_RESOURCE_ID, hmr);
    resources.register(HMR_CONTROL_RESOURCE_ID, ctl);
    resources.register(HMR_OVERRIDES_RESOURCE_ID, []);
    const claim = claimHmrCapabilities(resources);
    if (claim.kind !== "claimed") {
      throw new Error(
        claim.kind === "refused" ? `the claim was refused: ${claim.reason}` : "the claim was bare",
      );
    }
    const caps = claim.caps;

    const { default: table } = await import("../src/ifaces.json");
    const manifests = table.modules as ManifestTable;
    const instances = capabilityInstances(caps);
    const def = (cls: Parameters<typeof moduleDefOf>[0], replace?: Record<string, ModuleDef>) =>
      moduleDefOf(cls, {
        manifests,
        instances,
        replace: replace === undefined ? undefined : new Map(Object.entries(replace)),
      });
    // A stand-in satisfies the kernel's post-boot shape check: every method the interface
    // table declares for the provision, as a function that answers nothing — nothing in
    // this reduced tree reaches for one.
    const stubbed = (ref: string): Record<string, () => Promise<null>> => {
      const methods = (table as unknown as IfaceTable).ifaces[ref]!.methods;
      return Object.fromEntries(Object.keys(methods).map((m) => [m, async () => null]));
    };
    // The two Observability nodes that read the Project domain stand aside; the group's
    // error sink — the part the HTTP core asks for — boots in full.
    const noProjects: Record<string, ModuleDef> = {
      UsageRecorder: {
        manifest: {
          name: "UsageRecorder",
          requires: {},
          provides: { UsageRecording: manifests["UsageRecorder"]!.provides["UsageRecording"]! },
          contributes: {},
          children: [],
        },
        create: () => ({
          api: {
            UsageRecording: stubbed(manifests["UsageRecorder"]!.provides["UsageRecording"]!),
          },
        }),
      },
      UsageServiceProvider: {
        manifest: {
          name: "UsageServiceProvider",
          requires: {},
          // The provisions keep the table's own aliases — `usageQueries`/`service` — so
          // every ref resolves the way the real node's does.
          provides: {
            usageQueries: manifests["UsageServiceProvider"]!.provides["usageQueries"]!,
            service: manifests["UsageServiceProvider"]!.provides["service"]!,
          },
          contributes: {},
          children: [],
        },
        create: () => ({
          api: {
            usageQueries: stubbed(manifests["UsageServiceProvider"]!.provides["usageQueries"]!),
            service: stubbed(manifests["UsageServiceProvider"]!.provides["service"]!),
          },
        }),
      },
    };
    const treeRoot: ModuleDef = {
      manifest: {
        name: "reduced-platform",
        requires: {},
        provides: {},
        contributes: {},
        children: [
          "RuntimeModule",
          "SettingsModule",
          "IdentityModule",
          "ObservabilityModule",
          "HttpCoreModule",
        ],
      },
      children: [
        def(RuntimeModule),
        def(SettingsModule),
        def(IdentityModule),
        def(ObservabilityModule, noProjects),
        def(HttpCoreModule),
      ],
      create: () => ({ api: {} }),
    };
    let tree: Awaited<ReturnType<typeof bootModules>> | null = null;
    try {
      // The interface table rides the same json the platform boots from (workbenches does
      // the same): the whole document carries it, the manifests are the `modules` member.
      tree = await bootModules(treeRoot, { ifaces: table as unknown as IfaceTable, resources });
      // The groups the core must not require are simply absent from the tree.
      expect(tree.has("DesktopBridgeModule")).toBe(false);
      expect(tree.has("PluginMarketModule")).toBe(false);
      expect(tree.has("HttpCoreModule")).toBe(true);
      // And the core serves: the health answer reaches a caller through the whole assembled
      // surface — the gate, the validators, the body cap included.
      const http = tree.api<{ fetch(request: Request): Promise<Response> }>(
        "HttpCoreModule",
        "Http",
      );
      const res = await http.fetch(new Request("http://localhost/api/health"));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });

      // The core's half of /api/version serves too: an admin caller (the process's own API
      // token, standing in for the runtime's) reads the release identity through it. The
      // update half answers nothing here — the desktop bridge, absent from this tree, is
      // what mounts it.
      caps.authState.apiToken = "core-boot-test-token";
      db.prepare(
        "INSERT INTO users (user_id, password_hash, is_admin, password_is_initial, display_name, avatar, created_at) VALUES ('admin', '', 1, 0, NULL, NULL, ?)",
      ).run(new Date().toISOString());
      const version = await http.fetch(
        new Request("http://localhost/api/version", {
          headers: { authorization: "Bearer core-boot-test-token" },
        }),
      );
      expect(version.status).toBe(200);
      const body = (await version.json()) as { version?: string };
      expect(typeof body.version).toBe("string");
    } finally {
      tree?.dispose();
      channels.dispose();
      db.close();
      await removeTempRoot(root);
    }
  });
});
