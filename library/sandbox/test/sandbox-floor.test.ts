/**
 * The Linux floor, as the service sees it: where bubblewrap is refused (a default Ubuntu
 * 23.10+), the DSH adaptor confines files through Landlock, the service routes only what it
 * implements, and the card's headline names who enforces what.
 *
 * The card's own cases (the admin plugin-config surface on the assembled server) stay with the
 * server suite (packages/server/test/sandbox-floor.test.ts).
 */
import { describe, expect, it } from "vitest";
import type {
  SandboxDimension,
  SandboxProvider,
  SandboxProviderSource,
} from "@prismshadow/penguin-core/plugin";
import { SandboxService } from "../src/service.js";
import { enforcementNotice } from "../src/status.js";

const ARGV = ["bash", "-lc", "echo hi"];
const OPTS = { cwd: "/work/project", workspaceDir: "/work/project" };
const BWRAP_DIMENSIONS: SandboxDimension[] = ["fs-write", "network", "mask-paths", "closed-temp"];
const REFUSED =
  "'bwrap' is missing or refuses the base profile (setting up uid map: Permission denied)";

/** A backend that prefixes its label; `dimensions` absent = filesystem only. */
function fake(label: string, dimensions?: SandboxDimension[], mechanism?: string) {
  const calls: string[][] = [];
  const provider: SandboxProvider = {
    ...(dimensions !== undefined ? { dimensions } : {}),
    ...(mechanism !== undefined ? { mechanism } : {}),
    confine(argv) {
      calls.push([...argv]);
      return {
        argv: [label, ...argv],
        enforcement: "full",
        denialSignatures: [],
        runnerFailureRules: [],
      };
    },
  };
  return { provider, calls };
}

async function service(...entries: Array<[string, SandboxProviderSource]>) {
  const svc = new SandboxService(entries);
  await svc.whenReady();
  return svc;
}

describe("routing between bubblewrap and the DSH adaptor", () => {
  it("between backends implementing as much, registration order decides", async () => {
    const first = fake("first", ["fs-write", "network"]);
    const second = fake("second", ["fs-write", "mask-paths"]);
    const svc = await service(["first", first.provider], ["second", second.provider]);
    svc.configure({ mode: "read-only" });
    expect(svc.confiner()(ARGV, OPTS).argv).toEqual(["first", ...ARGV]);
    // A requirement only the second covers still reaches it.
    svc.configure({ mode: "read-only", maskPaths: ["/k"] });
    expect(svc.confiner()(ARGV, OPTS).argv).toEqual(["second", ...ARGV]);
  });

  it("where bubblewrap is refused, the adaptor serves files and a network cut fails closed", async () => {
    const dsh = fake("dsh", undefined, "Landlock");
    const svc = await service(
      ["penguin-bwrap", () => Promise.reject(new Error(REFUSED))],
      ["dsh-local", dsh.provider],
    );
    svc.configure({ mode: "workspace-write" });
    expect(svc.confiner()(ARGV, OPTS).argv).toEqual(["dsh", ...ARGV]);
    expect(svc.backends()).toEqual([
      { name: "dsh-local", dimensions: ["fs-write"], mechanism: "Landlock" },
    ]);
    svc.configure({ mode: "workspace-write", network: "none" });
    expect(() => svc.confiner()(ARGV, OPTS)).toThrow(
      `requires fs-write + network, but no mounted sandbox backend implements all of it (dsh-local: fs-write); backends not in use: penguin-bwrap (${REFUSED})`,
    );
    expect(dsh.calls).toHaveLength(1);
  });
});

describe("closing the temporary directory", () => {
  it("is routed only to a backend declaring closed-temp, and refused where none does", async () => {
    const dsh = fake("dsh", undefined, "Landlock");
    const svc = await service(["dsh-local", dsh.provider]);
    // The adaptor grants temp whatever the policy says: never handed one closing it.
    for (const mode of ["workspace-write", "read-only"] as const) {
      svc.configure({ mode, writableTemp: false });
      expect(() => svc.confiner()(ARGV, OPTS)).toThrow(
        "sandbox policy requires fs-write + closed-temp, but no mounted sandbox backend implements all of it (dsh-local: fs-write)",
      );
    }
    // Full access writes everywhere anyway: nothing to close, no backend asked.
    svc.configure({ mode: "danger-full-access", writableTemp: false });
    expect(svc.confiner()(ARGV, OPTS).argv).toEqual(ARGV);
    expect(dsh.calls).toHaveLength(0);

    const bwrap = fake("bwrap", BWRAP_DIMENSIONS, "bubblewrap");
    const both = await service(["dsh-local", dsh.provider], ["penguin-bwrap", bwrap.provider]);
    both.configure({ mode: "workspace-write", writableTemp: false });
    expect(both.confiner()(ARGV, OPTS).argv).toEqual(["bwrap", ...ARGV]);
  });
});

describe("the runner's informational lines", () => {
  it("reach the spawn as runnerLines, so it drops them from the command's stderr", async () => {
    const LINE = "landlock-run: partial enforcement (older Landlock ABI)";
    const landlock: SandboxProvider = {
      confine: (argv) => ({
        argv: ["landlock-run", "--", ...argv],
        enforcement: "partial",
        denialSignatures: [],
        runnerFailureRules: [{ fatalSignatures: ["landlock-run: "], informationalLines: [LINE] }],
      }),
    };
    const svc = await service(["dsh-local", landlock]);
    svc.configure({ mode: "workspace-write" });
    expect(svc.confiner()(ARGV, OPTS)).toEqual({
      argv: ["landlock-run", "--", ...ARGV],
      runnerLines: [LINE],
    });
    // A runner that reports nothing adds no field.
    const plain = await service(["dsh-local", fake("dsh").provider]);
    plain.configure({ mode: "workspace-write" });
    expect(plain.confiner()(ARGV, OPTS)).toEqual({ argv: ["dsh", ...ARGV] });
  });
});

describe("the enforcement headline", () => {
  const dsh = { name: "dsh-local", dimensions: ["fs-write"] as SandboxDimension[] };

  it("names every backend that adds a dimension, and only those", () => {
    const notice = enforcementNotice(
      [
        { name: "penguin-bwrap", dimensions: BWRAP_DIMENSIONS, mechanism: "bubblewrap" },
        { ...dsh, mechanism: "Landlock" },
        { name: "local-net", dimensions: ["fs-write", "network-local"] },
      ],
      [],
    );
    expect(notice.text).toBe(
      "Enforced here: file writes, network isolation, localhost-only network, masked paths and closing the temporary directory, by bubblewrap (penguin-bwrap) and local-net.",
    );
    expect(notice.textZh).toContain("由 bubblewrap (penguin-bwrap)、local-net 实施");
  });

  it("discloses the serving backend's limits, before why others are not in use", () => {
    const limited = {
      ...dsh,
      limits: [{ text: "scratchpad not writable", textZh: "scratchpad 不可写" }],
    };
    const notice = enforcementNotice([limited], [{ name: "penguin-bwrap", reason: "refused" }]);
    expect(notice.details).toBe(
      "scratchpad not writable\npenguin-bwrap is installed but not in use: refused\nSaving this card checks these backends again.",
    );
    expect(notice.detailsZh?.split("\n")[0]).toBe("scratchpad 不可写");
    // With no backend failing, the limits stand alone, and nothing is checked again.
    expect(enforcementNotice([limited], []).details).toBe("scratchpad not writable");
  });
});
