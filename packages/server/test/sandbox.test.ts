/**
 * The sandbox settings' ride on the parked platform context. The service's own dimensions,
 * fail-closed and capability-routing behavior lives in library/sandbox (sandbox.test.ts there).
 */
import { describe, expect, it, vi } from "vitest";
import { boot, initialDoc, parseManifest } from "@prismshadow/penguin-core/kernel";
import type { Json } from "@prismshadow/penguin-core/kernel";
import { HotResources } from "@prismshadow/penguin-hmr";
import { PENGUIN_FAMILY, HMR_INTERFACES_RESOURCE_ID } from "../src/hmr/capabilities.js";
import { packagedPlatform } from "../src/hmr/platform.js";
import { PluginHost, PLUGINS_RESOURCE_ID } from "@prismshadow/penguin-library-plugin/host";
import type { SandboxService } from "@prismshadow/penguin-library-sandbox/service";

describe("sandbox settings ride the parked context across a swap", () => {
  /**
   * Boots the packaged platform over a fresh registry carrying one observer plugin, and
   * returns what a plugin sees at "create" — the surface an actual consumer has. The
   * confiner itself is same-generation wiring into buildAppDeps (no caps published here,
   * so no business surface boots); enforcement is covered by the library suite.
   */
  async function bootObserved(doc: Json) {
    const resources = new HotResources();
    // A bare-kernel declaration — right family, no capabilities offered — is what makes a
    // terminals-only boot legal (see capabilities.ts's HmrClaim). The sandbox floor is
    // business-independent, so this is all these tests need behind the platform.
    resources.register(HMR_INTERFACES_RESOURCE_ID, { family: PENGUIN_FAMILY });
    // The observer is itself a plugin module requiring the sandbox — the surface an
    // actual consumer has.
    let seen: SandboxService | null = null;
    const host = new PluginHost();
    host.use({
      specifier: "observer",
      replaces: [],
      modules: [
        {
          manifest: parseManifest({
            name: "observer",
            requires: {
              sandbox: {
                iface: "@prismshadow/penguin-server#Sandbox",
                from: "SandboxModule",
              },
            },
            provides: {},
            contributes: {},
            children: [],
          }),
          create({ use }) {
            seen = use.sandbox as SandboxService;
            return { api: {} };
          },
        },
      ],
    });
    resources.register(PLUGINS_RESOURCE_ID, host);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const inst = await boot(
      packagedPlatform.impl,
      packagedPlatform.iface,
      initialDoc(packagedPlatform.iface, doc),
      resources,
    ).finally(() => warn.mockRestore());
    return { inst, ctx: () => ({ sandbox: { settings: () => seen!.currentSettings() } }) };
  }

  it("a confining mode survives park -> fresh boot instead of resetting to unconfined", async () => {
    // The settings live in the sandbox module's own parked document (platform v2).
    const a = await bootObserved({
      motd: "m",
      modules: { SandboxModule: { v: 1, self: { settings: { mode: "read-only" } } } },
    });
    try {
      expect(a.ctx().sandbox.settings()).toEqual({ mode: "read-only" });

      const parked = (await a.inst.api.park()) as {
        motd: string;
        modules: { SandboxModule?: { self: { settings?: { mode: string } } | null } };
      };
      expect(parked.modules.SandboxModule?.self).toEqual({ settings: { mode: "read-only" } });

      const b = await bootObserved(parked);
      try {
        expect(b.ctx().sandbox.settings()).toEqual({ mode: "read-only" });
      } finally {
        b.inst.dispose();
      }
    } finally {
      a.inst.dispose();
    }
  });

  it("the document stays readable across generations: a first-generation doc boots, and what parks is a first-generation doc", async () => {
    // The first platforms parked the settings as a top-level `sandbox` field, with no `modules`.
    const a = await bootObserved({ motd: "gen-1", sandbox: { mode: "read-only" } });
    try {
      expect(a.ctx().sandbox.settings()).toEqual({ mode: "read-only" });
      const parked = (await a.inst.api.park()) as {
        motd: string;
        sandbox?: unknown;
        modules: { SandboxModule?: { self: unknown }; sandbox?: unknown };
      };
      // Parked both ways: under the node for this generation, top-level for the first one —
      // so a rollback to a first-generation platform still confines.
      expect(parked.modules.SandboxModule?.self).toEqual({ settings: { mode: "read-only" } });
      expect(parked.sandbox).toEqual({ mode: "read-only" });
      // A document parked under the node's earlier hand-written name reads the same.
      const b = await bootObserved({
        motd: "gen-2",
        modules: { sandbox: { v: 1, self: { settings: { mode: "read-only" } } } },
      });
      try {
        expect(b.ctx().sandbox.settings()).toEqual({ mode: "read-only" });
      } finally {
        b.inst.dispose();
      }
    } finally {
      a.inst.dispose();
    }
  });

  it("a document parked before the sandbox field existed restores as the default (off)", async () => {
    const a = await bootObserved({ motd: "old-doc" });
    try {
      expect(a.ctx().sandbox.settings()).toEqual({ mode: "danger-full-access" });
      // Pristine settings park as nothing, not as present-and-default.
      const parked = (await a.inst.api.park()) as {
        motd: string;
        modules: { SandboxModule?: { self: unknown } };
      };
      expect(parked.modules.SandboxModule?.self ?? null).toBeNull();
      expect(parked.motd).toBe("old-doc");
    } finally {
      a.inst.dispose();
    }
  });
});
