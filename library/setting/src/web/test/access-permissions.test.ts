/**
 * What the page Agent permissions says an Agent may do in a new conversation
 * (pages/access/permissions.ts, start.ts), from what the server reports.
 *
 * - Given each preset the server ships, every permission has the answer the server enforces.
 * - Given a level no backend here enforces, the start is refused, whichever of the server's own
 *   word or its reported levels tells; full access with an open network runs without a backend.
 * - Given two defaults, the page knows what the second lets through that the first held.
 * - Given a change to the settings, the page asks for each thing it stops holding, a field it
 *   doesn't know among them, and for nothing where all that was held still is.
 * - Given the switch is off, the card shown as chosen is the row that does the same.
 */
import { describe, expect, it } from "vitest";
import { BUILTIN_PRESETS } from "@prismshadow/penguin-web/internal";
import type { SessionSandbox } from "@prismshadow/penguin-server/api";
import {
  alsoOf,
  loosened,
  permissionKeys,
  permissionsOf,
  type Loosened,
  type PermissionKey,
} from "../pages/access/permissions";
import {
  cardBlock,
  cardPresets,
  chosenPreset,
  refusal,
  startOf,
  startWith,
  type Preset,
} from "../pages/access/start";
import { looser } from "../pages/access/guard";

const NONE = { hidesPaths: false, closedTemp: false };
const MASKS = { hidesPaths: true, closedTemp: false };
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
const may = (id: string) => permissionsOf(startWith(ABLE, row(id), NONE));

describe("the permissions", () => {
  it.each([
    // read and change the workspace, read and change other files, go online, run
    ["full-access", "yes", "yes", "yes", "yes", "yes", "yes"],
    ["always-ask", "ask", "ask", "ask", "ask", "ask", "ask"],
    ["workspace-write", "yes", "yes", "yes", "no", "yes", "yes"],
    ["read-only", "yes", "no", "yes", "no", "yes", "yes"],
    ["workspace-write-ask", "ask", "ask", "ask", "no", "ask", "ask"],
    ["denied-all", "no", "no", "no", "no", "no", "no"],
  ])("answer what %s enforces", (id, ...answers) => {
    const got = may(id);
    expect(permissionKeys([got]).map((key) => got[key])).toEqual(answers);
  });

  it("ask before changes and commands where only reads pass unasked", () => {
    const start = startWith(ABLE, { ...row("full-access"), approvalMode: "read-only" }, NONE);
    expect(permissionsOf(start)).toMatchObject({
      readWorkspace: "yes",
      changeWorkspace: "ask",
      readComputer: "yes",
      changeComputer: "ask",
      online: "yes",
      run: "ask",
    });
  });

  it("have a row for this computer's own addresses only where one default tells them apart", () => {
    const local = permissionsOf(
      startWith(ABLE, { ...row("workspace-write"), network: "local" }, NONE),
    );
    expect([local.online, local.local]).toEqual(["no", "yes"]);
    expect(permissionKeys([may("full-access"), local])).toContain("local");
    expect(permissionKeys([may("full-access"), may("read-only")])).not.toContain("local");
  });

  it("come with what a yes or a no leaves out, where a column calls for it", () => {
    const start = (id: string, extras = NONE, level: Partial<Preset> = {}) =>
      startWith(ABLE, { ...row(id), ...level }, extras);
    const held = { hidesPaths: true, closedTemp: true };
    expect(alsoOf([start("full-access")])).toEqual(["policy"]);
    expect(alsoOf([start("workspace-write")])).toEqual(["commandsTemp", "policy"]);
    // Full access confines nothing, the hidden paths included.
    expect(alsoOf([start("full-access", held)])).toEqual(["policy"]);
    expect(alsoOf([start("full-access", held), start("read-only", held)])).toEqual([
      "commands",
      "hidden",
      "policy",
    ]);
    expect(alsoOf([start("workspace-write", NONE, { network: "none" })])).toContain("mcp");
    expect(alsoOf([start("workspace-write", NONE, { network: "local" })])).toContain(
      "mcpAndBrowser",
    );
    expect(alsoOf([start("denied-all")])).toEqual([]);
    const wsl = { ...ABLE, backendsInUse: ["penguin-wsl"] };
    expect(alsoOf([startWith(wsl, row("read-only"), NONE)])).toContain("wsl");
    expect(alsoOf([startWith(wsl, row("full-access"), NONE)])).not.toContain("wsl");
  });
});

describe("a default nothing here can enforce", () => {
  it("is refused, and full access needs no backend", () => {
    const refused = startWith(BARE, row("workspace-write"), NONE);
    expect(refused.refused).toBe(true);
    // What the permission means is the same with a backend and without.
    expect(permissionsOf(refused)).toEqual(may("workspace-write"));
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

  it("keeps a default from being chosen, unless a backend could be installed for it", () => {
    expect(cardBlock(BARE, row("read-only"), NONE)).toBeNull();
    const failed = [{ name: "bwrap", reason: "" }];
    expect(cardBlock({ ...BARE, unavailableBackends: failed }, row("read-only"), NONE)).toBe(
      "unavailable",
    );
    expect(cardBlock({ ...ABLE, maskPathsSupported: false }, row("read-only"), MASKS)).toBe(
      "mask-unsupported",
    );
    expect(cardBlock({ ...ABLE, maskPathsSupported: false }, row("full-access"), MASKS)).toBeNull();
    const temp = { ...ABLE, closedTempSupported: false };
    const closed = { hidesPaths: false, closedTemp: true };
    expect(cardBlock(temp, row("workspace-write"), closed)).toBe("temp-unsupported");
    expect(cardBlock(temp, row("always-ask"), closed)).toBeNull();
  });
});

describe("a default that lets more through", () => {
  const start = (id: string) => startWith(ABLE, row(id), NONE);

  const NOTHING = { unasked: [], opened: [], asked: [], unattended: [], hidden: false };
  const ALL: PermissionKey[] = [
    "readWorkspace",
    "changeWorkspace",
    "readComputer",
    "changeComputer",
    "online",
    "run",
  ];

  it.each<[string, string, Partial<Loosened>]>([
    ["workspace-write", "full-access", { opened: ["changeComputer"] }],
    ["always-ask", "full-access", { unasked: ALL }],
    // Read only changes nothing, so it is no change without asking.
    ["always-ask", "read-only", { unasked: ["readWorkspace", "readComputer", "online", "run"] }],
    // Each change is asked first, but not where nobody watches.
    [
      "workspace-write",
      "always-ask",
      { asked: ["changeComputer"], unattended: ["changeComputer"] },
    ],
    ["read-only", "workspace-write", { opened: ["changeWorkspace"] }],
    ["denied-all", "always-ask", { asked: ALL }],
    // It denies every call but those of the conversations nobody watches.
    ["workspace-write", "denied-all", { unattended: ["changeComputer"] }],
    ["full-access", "read-only", {}],
    ["workspace-write", "read-only", {}],
  ])("from %s to %s", (from, to, what) => {
    expect(loosened(start(from), start(to))).toEqual({ ...NOTHING, ...what });
  });

  it("counts the network and the hidden paths", () => {
    const cut = startWith(ABLE, { ...row("workspace-write"), network: "none" }, MASKS);
    expect(loosened(cut, start("full-access"))).toEqual({
      ...NOTHING,
      opened: ["changeComputer", "online"],
      hidden: true,
    });
  });
});

describe("a change to the settings", () => {
  const change = (name: string, values: Record<string, unknown>, update: Record<string, unknown>) =>
    looser({ name, values, configuration: { properties: {} } }, update);
  const NO_CHANGE = { level: null, unmasked: [], temp: false, drives: false, holder: null };

  it("names each path that is no longer hidden, one put in its place or not", () => {
    const values = { maskPaths: ["/a", "/b", "/c"] };
    const masks = (maskPaths: unknown) => change("sandbox", values, { maskPaths });
    expect(masks(["/a", "/c", "/d"])).toEqual({ ...NO_CHANGE, unmasked: ["/b"] });
    expect(masks(null)).toEqual({ ...NO_CHANGE, unmasked: ["/a", "/b", "/c"] });
    expect(masks(["/c", "/b", "/a", "/d"])).toBeNull();
  });

  it("sees the temporary folder opened, by its default too", () => {
    const temp = (from: unknown, to: unknown) =>
      change("sandbox", { writableTemp: from }, { writableTemp: to });
    expect(temp(false, true)).toEqual({ ...NO_CHANGE, temp: true });
    expect(temp(false, null)).toEqual({ ...NO_CHANGE, temp: true });
    expect(temp(true, false)).toBeNull();
    expect(temp(undefined, true)).toBeNull();
  });

  it("sees what a backend's own page lets through", () => {
    const wsl = "sandbox-wsl";
    expect(change(wsl, {}, { exposeWindowsDrives: true })).toEqual({ ...NO_CHANGE, drives: true });
    expect(change(wsl, { exposeWindowsDrives: true }, { exposeWindowsDrives: false })).toBeNull();
    expect(change(wsl, {}, { packages: ["git"] })).toBeNull();
    const runner = (from: unknown, to: unknown) =>
      change("sandbox-bwrap", { runner: from }, { runner: to });
    expect(runner(undefined, "/made-up/tool")).toEqual({ ...NO_CHANGE, holder: "/made-up/tool" });
    // Empty is the program the backend brings: another one too.
    expect(runner("/made-up/tool", null)).toEqual({ ...NO_CHANGE, holder: "" });
    expect(runner(undefined, "")).toBeNull();
  });

  it("asks where it can't tell: an unknown default, field or backend", () => {
    const unknown = { ...NO_CHANGE, level: "unknown" };
    const on = { enabled: true, defaultPreset: "gone" };
    expect(change("sandbox", on, { defaultPreset: "read-only" })).toEqual(unknown);
    expect(change("sandbox", on, { enabled: false })).toEqual({ ...NO_CHANGE, level: "free" });
    expect(change("sandbox", on, { fresh: 1 })).toEqual(unknown);
    expect(change("sandbox-other", {}, { runner: "x" })).toEqual(unknown);
    // From an open sandbox nothing opens further.
    expect(change("sandbox", { enabled: false }, { enabled: true })).toBeNull();
  });
});

describe("the columns", () => {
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
