import { describe, expect, it } from "vitest";
import {
  bootModules,
  parseManifest,
  type IfaceTable,
  type ModuleDef,
} from "@prismshadow/penguin-core/kernel";
import { HotResources } from "@prismshadow/penguin-hmr";
import { PLUGINS_RESOURCE_ID, PluginHost } from "@prismshadow/penguin-library-plugin/host";
import { UnsatisfiedPluginsError } from "@prismshadow/penguin-library-plugin/unsatisfied";
import { openPushSlip, takePushSlip } from "../src/hmr/push-plugins.js";
import {
  PLATFORM_PLUGINS_RESOURCE_ID,
  type LoadedPlatformPlugins,
} from "../src/plugin/platform-plugins.js";
import {
  bootWithComposedPlugins,
  commitComposedPlugins,
  composedPluginIfaces,
  composedPluginModules,
} from "../src/plugin/plugin-composition.js";

function simpleDef(
  name: string,
  opts: {
    requires?: Record<string, { iface: string }>;
    provides?: Record<string, string>;
    children?: ModuleDef[];
  } = {},
): ModuleDef {
  return {
    manifest: parseManifest({
      name,
      requires: opts.requires ?? {},
      provides: opts.provides ?? {},
      contributes: {},
      children: (opts.children ?? []).map((c) => c.manifest.name),
    }),
    children: opts.children,
    create: () => ({ api: {} }),
  };
}

function fakeIface(name: string): IfaceTable["ifaces"][string] {
  return { name } as unknown as IfaceTable["ifaces"][string];
}

describe("shared plugin composition helpers", () => {
  it("applies user replacements inside required platform subtrees and preserves host > platform > user iface precedence", () => {
    const inner = simpleDef("InnerRepo");
    const group = simpleDef("PlatformGroup", { children: [inner] });
    const replacement = simpleDef("InnerRepo");
    const extraUser = simpleDef("UserMod");

    const platform: LoadedPlatformPlugins = {
      loaded: [],
      modules: () => [group],
      ifaces: (host) => ({
        ifaces: {
          ...host.ifaces,
          shared: host.ifaces.shared ?? fakeIface("shared"),
          platOnly: fakeIface("platOnly"),
        },
        types: { ...host.types },
      }),
      commit(resources) {
        resources.register(PLATFORM_PLUGINS_RESOURCE_ID, new Map());
      },
    };
    const host = new PluginHost();
    host.use({
      specifier: "user-p",
      modules: [extraUser],
      replaces: [replacement],
      ifaces: {
        ifaces: {
          shared: fakeIface("from-user"),
          platOnly: fakeIface("from-user"),
          userOnly: fakeIface("userOnly"),
        },
        types: {},
      },
    });

    const modules = composedPluginModules(platform, {
      modules: [extraUser],
      replacements: new Map([["InnerRepo", replacement]]),
    });
    expect(modules.map((m) => m.manifest.name)).toEqual(["PlatformGroup", "UserMod"]);
    expect(modules[0]!.children).toEqual([replacement]);
    expect(composedPluginModules(null, { modules: [extraUser], replacements: new Map() })).toEqual([
      extraUser,
    ]);

    const merged = composedPluginIfaces(
      { ifaces: { shared: fakeIface("from-host") }, types: {} },
      platform,
      host,
    );
    expect(merged.ifaces.shared?.name).toBe("from-host");
    expect(merged.ifaces.platOnly?.name).toBe("platOnly");
    expect(merged.ifaces.userOnly?.name).toBe("userOnly");
  });

  it("refuses unsatisfied optional plugins on interactive push without leaveOut, leaves them out with leaveOut, and commits resources only on commit", async () => {
    const host = new PluginHost();
    const broken = simpleDef("BrokenMod", {
      requires: { missing: { iface: "@missing/pkg#Missing" } },
    });
    host.use({ specifier: "broken-plugin", modules: [broken], replaces: [] });

    const rootDef = (extra: ModuleDef[]) => simpleDef("Root", { children: extra });
    const resources = new HotResources();
    openPushSlip(resources, false);
    const refuseSlip = takePushSlip(resources)!;

    const emptyIfaces: IfaceTable = { ifaces: {}, types: {} };
    await expect(
      bootWithComposedPlugins(host, refuseSlip, (sel) =>
        bootModules(rootDef(composedPluginModules(null, sel)), { resources, ifaces: emptyIfaces }),
      ),
    ).rejects.toBeInstanceOf(UnsatisfiedPluginsError);
    expect(refuseSlip.refused).toBe(true);
    expect(refuseSlip.unsatisfied.map((u) => u.specifier)).toEqual(["broken-plugin"]);
    expect(resources.claim(PLUGINS_RESOURCE_ID)).toBeUndefined();

    openPushSlip(resources, true);
    const leaveOutSlip = takePushSlip(resources)!;
    const { tree, unsatisfied } = await bootWithComposedPlugins(host, leaveOutSlip, (sel) =>
      bootModules(rootDef(composedPluginModules(null, sel)), { resources, ifaces: emptyIfaces }),
    );
    expect(unsatisfied.map((u) => u.specifier)).toEqual(["broken-plugin"]);
    commitComposedPlugins(resources, null, host, unsatisfied, leaveOutSlip);
    expect(resources.claim(PLUGINS_RESOURCE_ID)).toBe(host);
    expect([...host.unsatisfied().keys()]).toEqual(["broken-plugin"]);
    expect(leaveOutSlip.unsatisfied.map((u) => u.specifier)).toEqual(["broken-plugin"]);
    tree.dispose();
  });
});
