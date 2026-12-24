/**
 * What the page Agent permissions says an Agent may do in a new conversation
 * (pages/access/areas.ts), from what the server reports.
 *
 * - Given each preset the server ships, the four areas say what it enforces.
 * - Given a level no backend here enforces, everything is refused, whichever of the server's own
 *   word or its reported levels tells; full access with an open network runs without a backend.
 * - Given two defaults, the page knows what the second lets through that the first held.
 * - Given the switch is off, the card shown as chosen is the row that does the same.
 */
import { describe, expect, it } from "vitest";
import { BUILTIN_PRESETS } from "@prismshadow/penguin-web/internal";
import type { SessionSandbox } from "@prismshadow/penguin-server/api";
import {
  areasOf,
  cardBlock,
  cardPresets,
  chosenPreset,
  loosened,
  refusal,
  shortOf,
  startOf,
  startWith,
  type Preset,
  type Start,
} from "../pages/access/areas";

const NONE = { hidesPaths: false, closedTemp: false };
/** A machine whose backend does everything. */
const ABLE: SessionSandbox = {
  mode: "workspace-write",
  network: "open",
  defaultApprovalMode: "allow-all",
  switchOn: true,
  confinementSupported: true,
  noNetworkSupported: true,
  localNetworkSupported: true,
  maskPathsSupported: true,
  unavailableBackends: [],
  presets: [...BUILTIN_PRESETS],
};
const BARE: SessionSandbox = {
  ...ABLE,
  confinementSupported: false,
  noNetworkSupported: false,
  localNetworkSupported: false,
  maskPathsSupported: false,
};
const row = (id: string): Preset => BUILTIN_PRESETS.find((p) => p.id === id)!;
const words = (start: Start) =>
  Object.fromEntries(areasOf(start).areas.map((a) => [a.key, a.says]));
const also = (start: Start) => areasOf(start).also;
const open = (start: Start) => areasOf(start).areas.map((a) => a.open);

describe("the four areas", () => {
  it.each([
    ["full-access", "write", "write", "online", "runs"],
    ["always-ask", "writeAsks", "writeAsks", "onlineAsks", "runAsks"],
    ["workspace-write", "write", "look", "online", "runs"],
    ["read-only", "look", "look", "online", "runs"],
    ["workspace-write-ask", "writeAsks", "lookAsks", "onlineAsks", "runAsks"],
    ["denied-all", "filesClosed", "filesClosed", "networkClosed", "runClosed"],
  ])("say what %s enforces", (id, workspace, computer, network, run) => {
    expect(words(startWith(ABLE, row(id), NONE))).toEqual({ workspace, computer, network, run });
  });

  it("asks before changes and commands where reads alone are approved", () => {
    const start = startWith(ABLE, { ...row("full-access"), approvalMode: "read-only" }, NONE);
    expect(words(start)).toEqual({
      workspace: "writeAsksChanges",
      computer: "writeAsksChanges",
      network: "online",
      run: "runAsks",
    });
  });

  it("names what a cut network leaves open", () => {
    const cut = (network: Start["network"]) =>
      startWith(ABLE, { ...row("workspace-write"), network }, NONE);
    expect(words(cut("none")).network).toBe("offline");
    expect(also(cut("none"))).toContain("mcp");
    expect(words(cut("local")).network).toBe("local");
    expect(also(cut("local"))).toContain("mcpAndBrowser");
  });

  it("names the temporary folders and the hidden paths only where they hold", () => {
    const held = { hidesPaths: true, closedTemp: true };
    expect(also(startWith(ABLE, row("workspace-write"), NONE))).toEqual(["temp", "policy"]);
    expect(also(startWith(ABLE, row("read-only"), held))).toEqual(["hidden", "policy"]);
    // Full access confines nothing, the hidden paths included.
    expect(also(startWith(ABLE, row("full-access"), held))).toEqual(["policy"]);
  });

  it("call attention to what reaches past the workspace unasked, and to nothing else", () => {
    const of = (id: string) => open(startWith(ABLE, row(id), NONE));
    expect(of("full-access")).toEqual(["free", "wide", "free", "wide"]);
    for (const id of ["always-ask", "workspace-write", "read-only"]) {
      expect(of(id)).not.toContain("wide");
    }
  });

  it("have one line each for the shipped presets", () => {
    const line = (p: Preset) => shortOf({ mode: p.mode, approval: p.approvalMode });
    expect(BUILTIN_PRESETS.map((p) => [p.id, line(p)])).toEqual([
      ["full-access", "everywhere"],
      ["always-ask", "asks"],
      ["workspace-write", "workspace"],
      ["read-only", "look"],
      ["workspace-write-ask", "asks"],
      ["denied-all", "nothing"],
    ]);
  });
});

describe("a default nothing here can enforce", () => {
  it("refuses everything, and full access needs no backend", () => {
    const refused = startWith(BARE, row("workspace-write"), NONE);
    expect(refused.refused).toBe(true);
    expect(areasOf(refused).areas.every((a) => a.open === "closed")).toBe(true);
    expect(startWith(BARE, row("full-access"), NONE).refused).toBe(false);
    // The network cut alone needs one too.
    expect(startWith(BARE, { ...row("full-access"), network: "none" }, NONE).refused).toBe(true);
  });

  it("takes the server's word where the levels alone would pass", () => {
    expect(startOf(ABLE).refused).toBe(false);
    expect(startOf({ ...ABLE, refusesCommands: true }).refused).toBe(true);
  });

  it("says why: none installed, one that failed, one that does too little", () => {
    expect(refusal(BARE)).toEqual({ why: "none" });
    const failed = { name: "bwrap", reason: "no user namespaces" };
    expect(refusal({ ...BARE, unavailableBackends: [failed] })).toEqual({
      why: "failed",
      ...failed,
    });
    expect(refusal({ ...ABLE, noNetworkSupported: false })).toEqual({ why: "short" });
  });

  it("keeps a card from being chosen, unless a backend could be installed for it", () => {
    expect(cardBlock(BARE, row("read-only"), false)).toBeNull();
    const failed = [{ name: "bwrap", reason: "" }];
    expect(cardBlock({ ...BARE, unavailableBackends: failed }, row("read-only"), false)).toBe(
      "unavailable",
    );
    expect(cardBlock({ ...ABLE, maskPathsSupported: false }, row("read-only"), true)).toBe(
      "mask-unsupported",
    );
    expect(cardBlock({ ...ABLE, maskPathsSupported: false }, row("full-access"), true)).toBeNull();
  });
});

describe("a default that lets more through", () => {
  const start = (id: string) => startWith(ABLE, row(id), NONE);

  it.each([
    ["workspace-write", "full-access", ["files"]],
    ["always-ask", "full-access", ["asks"]],
    ["always-ask", "workspace-write", ["asks"]],
    ["read-only", "workspace-write", ["files"]],
    ["denied-all", "always-ask", ["asks"]],
    ["full-access", "read-only", []],
    ["workspace-write", "read-only", []],
  ])("from %s to %s", (from, to, what) => {
    expect(loosened(start(from), start(to))).toEqual(what);
  });

  it("counts the network and the hidden paths", () => {
    const cut = startWith(
      ABLE,
      { ...row("workspace-write"), network: "none" },
      { hidesPaths: true, closedTemp: false },
    );
    expect(loosened(cut, start("full-access"))).toEqual(["files", "network", "hidden"]);
  });
});

describe("the cards", () => {
  it("are the pinned presets and the default in use", () => {
    const ids = (chosen: Preset | null) => cardPresets(ABLE, chosen).map((p) => p.id);
    const pinned = ["full-access", "always-ask", "workspace-write", "read-only"];
    expect(ids(row("workspace-write"))).toEqual(pinned);
    expect(ids(row("denied-all"))).toEqual([...pinned, "denied-all"]);
  });

  it("show full access while the sandbox is off, whatever default is stored", () => {
    const off: SessionSandbox = { mode: "danger-full-access", network: "open", switchOn: false };
    expect(chosenPreset(off, "read-only")?.id).toBe("full-access");
    expect(chosenPreset(ABLE, "read-only")?.id).toBe("read-only");
    expect(chosenPreset(ABLE)?.id).toBe("workspace-write");
    // A start from before the presets, which no row gives.
    expect(chosenPreset({ ...ABLE, network: "local" })).toBeNull();
  });
});
