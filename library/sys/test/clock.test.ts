/**
 * Scenarios:
 * - Given `SystemClock` and `systemClock`, when `now()` is called, then both return a `Date` within the call's wall-clock bounds.
 * - Given `SysModule` mounted in a kernel module tree, when booted with the generated `Clock` manifest and interface table, then `Clock` resolves to `SystemClock` and returns a live `Date`.
 */
import { describe, expect, it } from "vitest";
import {
  bootModules,
  moduleDefOf,
  parseManifest,
  tableOf,
  type Resources,
} from "@prismshadow/penguin-core/kernel";
import sysPlugin, { Clock, SystemClock, systemClock, SysModule } from "../src/index.js";

const emptyResources: Resources = {
  register() {
    return () => {};
  },
  claim() {
    return undefined;
  },
};

const clockIfaces = tableOf({
  "penguin#Clock": {
    name: "Clock",
    methods: { now: { params: [], returns: { data: "unknown" } } },
    slots: {},
  },
  "penguin#SystemClock": {
    name: "SystemClock",
    methods: { now: { params: [], returns: { data: "unknown" } } },
    slots: {},
  },
});

const sysManifests = {
  SystemClock: parseManifest({
    name: "SystemClock",
    kind: "component",
    requires: {},
    provides: { SystemClock: "penguin#SystemClock", Clock: "penguin#Clock" },
    contributes: {},
    children: [],
  }),
  SysModule: parseManifest({
    name: "SysModule",
    kind: "module",
    requires: {},
    provides: { Clock: "penguin#Clock" },
    contributes: {},
    children: ["SystemClock"],
    exports: ["Clock"],
  }),
};

describe("Clock / SystemClock / SysModule", () => {
  it("returns the current wall-clock Date from SystemClock and systemClock", () => {
    const before = Date.now();
    const now = new SystemClock().now();
    const shared = systemClock.now();
    const after = Date.now();
    expect(now).toBeInstanceOf(Date);
    expect(now.getTime()).toBeGreaterThanOrEqual(before);
    expect(now.getTime()).toBeLessThanOrEqual(after);
    expect(shared.getTime()).toBeGreaterThanOrEqual(before);
    expect(shared.getTime()).toBeLessThanOrEqual(after);
  });

  it("boots SysModule and resolves Clock to SystemClock", async () => {
    expect(sysPlugin.modules).toEqual([SysModule]);
    const tree = await bootModules(moduleDefOf(SysModule, { manifests: sysManifests }), {
      ifaces: clockIfaces,
      resources: emptyResources,
    });
    try {
      const before = Date.now();
      const clock = tree.api<Clock>("SysModule", "Clock");
      const now = clock.now();
      const after = Date.now();
      expect(now).toBeInstanceOf(Date);
      expect(now.getTime()).toBeGreaterThanOrEqual(before);
      expect(now.getTime()).toBeLessThanOrEqual(after);
    } finally {
      tree.dispose();
    }
  });
});
