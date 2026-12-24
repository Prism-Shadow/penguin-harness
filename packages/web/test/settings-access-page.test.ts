// @vitest-environment jsdom
/**
 * The card on Settings › Agent access (library/setting/src/web/pages/access/start-card.tsx).
 *
 * - Given a default that lets more through than the one in use, it is stored only after a yes, and
 *   the question says what it adds.
 * - Given any control of the page used after any other, nothing is stored that holds an Agent less
 *   without a question, and what holds them more is stored without one; also while the server has
 *   not said yet what the last save made of new conversations, or can't.
 * - Given a default that another window tightened, or a save whose answer got lost, the question
 *   compares with what the server holds, and the page then shows it; a server that doesn't say is
 *   asked about.
 * - Given a default no backend here holds, the warning stands above the list with the way out, the
 *   cells still say what the permission means, and the recommended one says what it waits for.
 * - Given the list of Projects still being read, the card waits: only an empty list means there is no
 *   Project. A list that can't be read says why, and Try again reads it.
 * - Given someone who can't change it, there is one column, no control, and who decides.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h, useState } from "react";
import { MemoryRouter } from "react-router";
import type {
  ChatDefaultsDto,
  PluginConfigEntry,
  SessionSandbox,
} from "@prismshadow/penguin-server/api";
import {
  StartCard,
  type StartEditing,
} from "../../../library/setting/src/web/pages/access/start-card";
import { useStart } from "../../../library/setting/src/web/pages/access/use-start";
import { AccessSettings } from "../../../library/setting/src/web/pages/access/settings";
import { PermissionGuard } from "../../../library/setting/src/web/pages/access/permission-guard";
import { PluginCard } from "../../../library/setting/src/web/plugin-config-card";
import { BUILTIN_PRESETS } from "../src/internal";
import { setActiveStrings } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { click, mount, run, settle, switchNamed, type, unmountAll } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";
import { stubMatchMedia } from "./helpers/settings-tree";

/** The Project whose defaults the page reads. */
vi.mock("../src/state/project", async (original) => ({
  ...(await original<typeof import("../src/state/project")>()),
  useProjectIfAny: () => projects,
}));
const PROJECT = { currentProject: { projectId: "harbour", name: "Harbour" } };
let projects: object = PROJECT;

const ABLE: SessionSandbox = {
  mode: "danger-full-access",
  network: "open",
  defaultApprovalMode: "always-ask",
  switchOn: true,
  confinementSupported: true,
  noNetworkSupported: true,
  localNetworkSupported: true,
  maskPathsSupported: true,
  unavailableBackends: [],
  presets: [...BUILTIN_PRESETS],
};

const choose = vi.fn<StartEditing["choose"]>(async () => undefined);
const install = vi.fn();

async function draw(sandbox: SessionSandbox, stored: string | null) {
  const defaults: ChatDefaultsDto = { thinkingLevel: "medium", sandbox };
  const editing: StartEditing | null =
    stored === null
      ? null
      : {
          stored,
          extras: { hidesPaths: false, closedTemp: false },
          busy: false,
          choose,
          install,
        };
  await mount(h(MemoryRouter, null, h(StartCard, { defaults, projectName: "Harbour", editing })));
  await settle();
}

const table = () => document.querySelector("table")!;
const radio = (name: string) =>
  [...table().querySelectorAll<HTMLElement>('[role="radio"]')].find((r) => {
    const id = r.getAttribute("aria-labelledby");
    return id !== null && document.getElementById(id)?.textContent === name;
  })!;
const isChosen = (name: string) => radio(name).getAttribute("aria-checked") === "true";
const button = (name: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === name)!;
/** One default's answers, by the words a screen reader says. */
const answers = (column: number) =>
  [...table().querySelectorAll("tbody tr")].map(
    (row) => row.querySelectorAll("td")[column]!.textContent,
  );

// Whole renders and many clicks: well under a second each, much longer on a loaded machine.
vi.setConfig({ testTimeout: 60_000 });

beforeEach(() => {
  projects = PROJECT;
  setActiveStrings(en);
  localStorage.setItem("penguin.locale", "en");
  stubMatchMedia();
  choose.mockClear();
  install.mockClear();
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

describe("a default nothing here can hold", () => {
  const bare: SessionSandbox = {
    ...ABLE,
    mode: "workspace-write",
    defaultApprovalMode: "allow-all",
    confinementSupported: false,
    noNetworkSupported: false,
    localNetworkSupported: false,
    maskPathsSupported: false,
    refusesCommands: true,
  };

  it("is warned of above the list, with the way out", async () => {
    await draw(bare, "workspace-write");
    const alert = document.querySelector('[data-slot="alert"]')!;
    expect(alert.textContent).toContain("Agents can't run any command right now");
    expect(alert.compareDocumentPosition(table())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await run(() => button("Install sandbox backend").click());
    expect(install).toHaveBeenCalledTimes(1);
  });

  it("says what each permission means all the same, and what it waits for", async () => {
    await draw(bare, "workspace-write");
    expect(answers(2)).toEqual(["Yes", "Yes", "Yes", "No", "Yes", "Yes"]);
    expect(answers(3)).toEqual(["Yes", "No", "Yes", "No", "Yes", "Yes"]);
    const heads = [...table().querySelectorAll("thead th")].map((th) => th.textContent);
    expect(heads.slice(3)).toEqual([
      "Workspace writeNeeds a sandbox backend",
      "Read onlyNeeds a sandbox backend",
    ]);
    expect(table().textContent).not.toContain("Recommended");
  });
});

it("offers a backend also while the default needs none", async () => {
  await draw({ ...ABLE, confinementSupported: false }, "always-ask");
  expect(document.querySelector('[data-slot="alert"]')).toBeNull();
  await run(() => button("Install sandbox backend").click());
  expect(install).toHaveBeenCalledTimes(1);
});

it("never recommends the default in use while everything is refused", async () => {
  const weak = { ...ABLE, mode: "workspace-write", defaultApprovalMode: "allow-all" } as const;
  await draw({ ...weak, refusesCommands: true }, "workspace-write");
  expect(table().textContent).not.toContain("Recommended");
  expect(table().textContent).toContain("The sandbox here can't hold this");
});

/** The sandbox's settings as the server declares them, as far as the page's controls go. */
const cell = (name: string, values: readonly string[]) => ({
  name,
  type: "enum" as const,
  title: name,
  options: values.map((value) => ({ value, title: value })),
});
const PROPERTIES: PluginConfigEntry["configuration"]["properties"] = {
  enabled: { type: "boolean", title: "Sandbox" },
  presets: {
    type: "table",
    title: "Presets",
    columns: [
      { name: "name", type: "string", title: "Name" },
      cell("mode", ["read-only", "workspace-write", "danger-full-access"]),
      cell("network", ["none", "local", "open"]),
      cell("approvalMode", ["always-ask", "read-only", "allow-all", "deny-all"]),
      { name: "enabled", type: "boolean", title: "Pin" },
    ],
    rows: BUILTIN_PRESETS.map(({ id, name, mode, network, approvalMode, enabled }) => ({
      id,
      values: { name, mode, network, approvalMode, enabled },
    })),
    rowChoice: { field: "defaultPreset", title: "Default" },
  },
  defaultPreset: {
    type: "enum",
    title: "Default preset",
    options: BUILTIN_PRESETS.map(({ id, name }) => ({ value: id, title: name })),
  },
  writableTemp: { type: "boolean", title: "Temporary folder writable" },
  maskPaths: { type: "list", title: "Masked paths" },
} as PluginConfigEntry["configuration"]["properties"];

type Values = Record<string, unknown>;
const PATHS = ["/made-up/a", "/made-up/b"];

describe("the page's own settings", () => {
  /** The server: what is stored, and whether it still says what conversations start with. */
  let stored: Values;
  let answers: "at once" | "never" | "fails";
  /** What the server does with the next question for its settings, and the next save. */
  let settingsRead: "answers" | "fails";
  let loseAnswer: boolean;
  /** What a reading and a save under way wait for. */
  let holdRead: Promise<void> | null;
  /** How often the settings were read, and the first reading that waits. */
  let settingsReads: number;
  let holdFrom: number;
  let holdSave: Promise<void> | null;
  let refuseSave: boolean;
  /** Gives the controls back at once, whatever the card is doing. */
  let clearBusy: () => void;
  let puts: Values[];

  const entryOf = (): PluginConfigEntry => ({
    name: "sandbox",
    values: { ...stored },
    configuration: { title: "Sandbox", switch: "enabled", properties: PROPERTIES },
  });
  const startNow = (): SessionSandbox => {
    const row = BUILTIN_PRESETS.find((p) => p.id === stored.defaultPreset)!;
    const on = stored.enabled === true;
    return {
      ...ABLE,
      mode: on ? row.mode : "danger-full-access",
      network: on ? row.network : "open",
      defaultApprovalMode: on ? row.approvalMode : "allow-all",
      switchOn: on,
    };
  };

  function Page() {
    const [entries, setEntries] = useState([entryOf()]);
    const [busy, setBusy] = useState<string | null>(null);
    clearBusy = () => setBusy(null);
    const [fold, setFold] = useState<HTMLElement | null>(null);
    return h(
      PermissionGuard,
      null,
      h(PluginCard, {
        members: entries,
        machine: null,
        busy,
        setBusy,
        locale: "en",
        onStored: (next) => setEntries([next]),
        onStoredAll: setEntries,
        onAction: () => {},
        onSwitchedOn: () => {},
        layout: (group) =>
          h(AccessSettings, {
            group: { ...group, machine: null, installBackend: undefined },
            fold,
            onNamed: () => {},
            onWait: () => undefined,
          }),
      }),
      h("div", { ref: setFold }),
    );
  }

  async function open(values: Values, how: typeof answers = "at once") {
    await unmountAll();
    stored = { enabled: true, writableTemp: true, maskPaths: [], ...values };
    answers = "at once";
    settingsRead = "answers";
    loseAnswer = false;
    holdRead = null;
    settingsReads = 0;
    holdFrom = 1;
    holdSave = null;
    refuseSave = false;
    puts = [];
    stubFetch(async (request) => {
      if (request.path === "/api/admin/plugin-config" && request.method === "GET") {
        const said =
          settingsRead === "fails" ? apiError(500, "internal") : json({ plugins: [entryOf()] });
        settingsReads += 1;
        if (settingsReads >= holdFrom) await holdRead;
        return said;
      }
      if (request.path === "/api/admin/plugin-config") {
        const { values: update } = request.body as { values: Values };
        puts.push(update);
        if (refuseSave) return apiError(500, "internal");
        const relative = (update.maskPaths as string[] | undefined)?.find((p) => p[0] !== "/");
        if (relative !== undefined) {
          return apiError(400, "plugin_config_invalid", `"maskPaths" is not absolute: ${relative}`);
        }
        await holdSave;
        stored = { ...stored, ...update };
        if (loseAnswer) return apiError(502, "gateway");
        return json({ plugins: [entryOf()] });
      }
      if (request.path.endsWith("/chat-defaults")) {
        if (answers === "never") return new Promise(() => {});
        if (answers === "fails") return apiError(500, "internal");
        return json({ thinkingLevel: "medium", sandbox: startNow() });
      }
      return apiError(404, "not_found");
    });
    if (how === "fails") answers = how;
    await mount(h(MemoryRouter, null, h(Page)));
    await settle();
    answers = how;
  }

  const question = () => document.querySelector('[role="alertdialog"]');
  const lines = () => [...question()!.querySelectorAll("li")].map((li) => li.textContent);
  const pressSwitch = (name: string) => click(switchNamed(name));
  const boxes = () => [
    ...document.querySelectorAll<HTMLInputElement>('input[aria-label^="Masked paths "]'),
  ];
  /** Makes the list these paths: a box each, one left empty for what goes. */
  const mask = async (paths: readonly string[]) => {
    while (boxes().length < paths.length) await click(button("Add"));
    for (const [i, box] of boxes().entries()) await type(box, paths[i] ?? "");
    await click(button("Save"));
  };

  it("asks before a default that lets more through, says what it adds, and stores it on a yes", async () => {
    await open({ defaultPreset: "always-ask" });
    await click(radio("Full access"));
    expect(puts).toEqual([]);
    expect(isChosen("Always ask")).toBe(true);
    expect(lines()[0]).toContain("No longer asks first: read files in the workspace");
    // What it opens is said with the title, not only drawn.
    const said = document.getElementById(question()!.getAttribute("aria-describedby")!)!;
    expect(said.textContent).toContain("run commands");
    await click(button("Use Full access"));
    await settle();
    expect(puts).toEqual([{ enabled: true, defaultPreset: "full-access" }]);
    expect(isChosen("Full access")).toBe(true);
  });

  it("names only what changes, and what holds where nobody watches", async () => {
    await open({ defaultPreset: "workspace-write" });
    await click(radio("Always ask"));
    expect(lines()).toEqual([
      "Allowed once you say yes: change other files on the computer",
      "Conversations opened by a scheduled task, an app or company mode have nobody to ask, so for them this is allowed at once: change other files on the computer",
    ]);
  });

  it("asks before one of several hidden paths goes, another in its place or not, and keeps the draft", async () => {
    for (const left of [["/made-up/a"], ["/made-up/a", "/made-up/c"]]) {
      await open({ defaultPreset: "workspace-write", maskPaths: PATHS });
      await mask(left);
      expect(lines()).toEqual(["No longer masked: /made-up/b"]);
      await click(button("Cancel"));
      expect(puts).toEqual([]);
      expect(
        boxes()
          .map((box) => box.value)
          .filter(Boolean),
      ).toEqual(left);
      await click(button("Save"));
      await click([...question()!.querySelectorAll("button")].at(-1)!);
      await settle();
      expect(puts).toEqual([{ maskPaths: left }]);
    }
  });

  it("takes the focus to the hidden path the server refuses, and keeps the draft", async () => {
    await open({ defaultPreset: "workspace-write", maskPaths: PATHS });
    await mask([...PATHS, "made-up/c"]);
    expect(puts).toHaveLength(1);
    expect(document.activeElement).toBe(boxes()[2]);
    // Read once, for the question: a reading after the refusal would take the focus away again.
    expect(settingsReads).toBe(1);
    expect(boxes().map((box) => box.value)).toEqual([...PATHS, "made-up/c"]);
    expect(stored.maskPaths).toEqual(PATHS);
  });

  it("keeps a switch where it is while it asks", async () => {
    await open({ defaultPreset: "read-only", writableTemp: false });
    const temp = "Temporary folder writable";
    await pressSwitch(temp);
    expect(question()!.textContent).toContain("Let Agents change the temporary folder?");
    expect(switchNamed(temp).getAttribute("aria-checked")).toBe("false");
    await click(button("Cancel"));
    expect(puts).toEqual([]);
    await pressSwitch(temp);
    await click(button("Allow"));
    await settle();
    expect(puts).toEqual([{ writableTemp: true }]);
  });

  it("compares with what the server holds, not with what the page still shows", async () => {
    await open({ defaultPreset: "full-access" });
    // Another window has tightened it meanwhile.
    stored = { ...stored, defaultPreset: "read-only" };
    await click(radio("Workspace write"));
    await settle();
    expect(lines()).toEqual(["Allowed from now on: change files in the workspace"]);
    await click(button("Cancel"));
    await settle();
    expect(puts).toEqual([]);
    expect(isChosen("Read only")).toBe(true);
  });

  it("asks again when the default was tightened while the question stood open", async () => {
    await open({ defaultPreset: "workspace-write" });
    await click(radio("Full access"));
    expect(lines()).toEqual(["Allowed from now on: change other files on the computer"]);
    stored = { ...stored, defaultPreset: "read-only" };
    await click(button("Use Full access"));
    await settle();
    expect(puts).toEqual([]);
    expect(lines()[0]).toContain("change files in the workspace");
    await click(button("Use Full access"));
    await settle();
    expect(puts).toHaveLength(1);
  });

  it("shows what was stored when a save's answer got lost", async () => {
    await open({ defaultPreset: "full-access" });
    loseAnswer = true;
    await click(radio("Read only"));
    await settle();
    loseAnswer = false;
    expect(isChosen("Read only")).toBe(true);
    await click(radio("Full access"));
    expect(question()).not.toBeNull();
    expect(puts).toHaveLength(1);
  });

  it("takes no change while a save is under way, whatever an older reading does", async () => {
    // The wait before a slow reading shows never ends here, however slow the machine is.
    const later = window.setTimeout.bind(window);
    vi.stubGlobal("setTimeout", (run: () => void, ms?: number) =>
      later(run, ms === 300 ? 1e6 : ms),
    );
    const gate = () => {
      let open!: () => void;
      return { shut: new Promise<void>((done) => (open = done)), open: () => run(open) };
    };
    await open({ defaultPreset: "full-access" });
    const reading = gate();
    const save = gate();
    // A save the server refuses: the page reads again what is stored, and that takes long.
    refuseSave = true;
    settingsReads = 0;
    holdFrom = 2;
    holdRead = reading.shut;
    await click(radio("Always ask"));
    expect(puts).toHaveLength(1);
    expect(settingsReads).toBe(2);
    // The next save takes long too, and the reading's answer comes while it is under way.
    refuseSave = false;
    holdRead = null;
    holdSave = save.shut;
    await click(radio("Read only"));
    expect(puts).toHaveLength(2);
    await reading.open();
    await click(radio("Full access"));
    expect(puts).toHaveLength(2);
    await save.open();
    await settle();
    expect(isChosen("Read only")).toBe(true);
    await click(radio("Full access"));
    expect(question()).not.toBeNull();
    expect(puts).toHaveLength(2);
  });

  it("takes no change while a save is under way, also when the controls are given back", async () => {
    await open({ defaultPreset: "full-access" });
    let answer!: () => void;
    holdSave = new Promise<void>((done) => (answer = done));
    await click(radio("Read only"));
    expect(puts).toHaveLength(1);
    await run(() => clearBusy());
    await click(radio("Workspace write"));
    await pressSwitch("Temporary folder writable");
    expect(puts).toHaveLength(1);
    await run(answer);
    await settle();
    expect(isChosen("Read only")).toBe(true);
    await click(radio("Workspace write"));
    expect(question()).not.toBeNull();
    expect(puts).toHaveLength(1);
  });

  it("asks when the server doesn't say what it holds", async () => {
    await open({ defaultPreset: "workspace-write" });
    settingsRead = "fails";
    await click(radio("Read only"));
    await settle();
    expect(lines()).toEqual([
      "The server's settings could not be read, so it can't be told whether this lets Agents do more.",
    ]);
    expect(puts).toEqual([]);
  });

  /** Every control the page stores something with: the columns, and what stands under them. */
  const COLUMNS: Record<string, () => Promise<void>> = {
    "Full access": () => click(radio("Full access")),
    "Always ask": () => click(radio("Always ask")),
    "Workspace write": () => click(radio("Workspace write")),
    "Read only": () => click(radio("Read only")),
  };
  const CONTROLS: Record<string, () => Promise<void>> = {
    ...COLUMNS,
    "the sandbox's switch": () => pressSwitch("Sandbox"),
    "the temporary folder": () => pressSwitch("Temporary folder writable"),
    "one hidden path less": () => mask(["/made-up/a"]),
    "one hidden path more": () => mask([...PATHS, "/made-up/c"]),
  };
  const RANK = { mode: ["read-only", "workspace-write", "danger-full-access"] };
  /** Whether `now` holds less than `was`, by the few defaults and settings used here. */
  const holdsLess = (was: Values, now: Values) => {
    const of = (v: Values) => {
      const row = BUILTIN_PRESETS.find((p) => p.id === v.defaultPreset)!;
      return v.enabled === true
        ? { mode: RANK.mode.indexOf(row.mode), asks: row.approvalMode === "always-ask" }
        : { mode: 2, asks: false };
    };
    const [a, b] = [of(was), of(now)];
    return (
      b.mode > a.mode ||
      (a.asks && !b.asks) ||
      (was.writableTemp === false && now.writableTemp !== false) ||
      (was.maskPaths as string[]).some((p) => !(now.maskPaths as string[]).includes(p))
    );
  };

  /** A walk that takes every control once right after every other, and after itself. */
  const walk = (names: readonly string[]) => [
    ...names.flatMap((a, i) => [a, ...names.slice(i + 1).flatMap((b) => [a, b])]),
    names[0]!,
  ];

  it.each(["never", "fails"] as const)(
    "lets no control, after any other, loosen without a question; the server's word on it: %s",
    async (how) => {
      await open({ defaultPreset: "workspace-write", writableTemp: false, maskPaths: PATHS }, how);
      let asked = 0;
      for (const [at, step] of walk(Object.keys(CONTROLS)).entries()) {
        // With the sandbox off, or the start unread, not every control is there.
        const drawn = step in COLUMNS ? how !== "fails" : stored.enabled === true;
        if (!drawn && step !== "the sandbox's switch") continue;
        const where = `${at}: ${step}`;
        const was = { ...stored };
        const sent = puts.length;
        await CONTROLS[step]!();
        await settle();
        if (question() === null) {
          expect(holdsLess(was, stored), where).toBe(false);
          continue;
        }
        asked++;
        expect(puts.length, where).toBe(sent);
        await click([...question()!.querySelectorAll("button")].at(-1)!);
        await settle();
        expect(puts.length, where).toBe(sent + 1);
        expect(holdsLess(was, stored), where).toBe(true);
      }
      expect(asked).toBeGreaterThan(5);
    },
    // Over a hundred clicks through whole renders: seconds alone, minutes on a loaded machine.
    300_000,
  );
});

it("shows someone who can't change it the one column that holds, and who decides", async () => {
  await draw(ABLE, null);
  expect(document.querySelectorAll("table")).toHaveLength(1);
  expect(document.querySelectorAll('[role="radio"]')).toHaveLength(0);
  expect(answers(0)).toEqual(["Asks", "Asks", "Asks", "Asks", "Asks", "Asks"]);
  expect(document.body.textContent).toContain(
    "The default permission is “Always ask”. An administrator decides it.",
  );
});

describe("without a Project on screen", () => {
  let start: ReturnType<typeof useStart>;
  const Read = () => {
    start = useStart(null);
    return null;
  };
  const reloadProjects = vi.fn(async () => undefined);
  const list = { currentProject: null, projectsLoading: false, projectsFailure: null };

  it("waits while the list of Projects is read, and only an empty one means there is none", async () => {
    projects = { ...list, projectsLoading: true, reloadProjects };
    await mount(h(Read));
    await settle();
    expect(start.read).toEqual({ state: "reading" });
    await unmountAll();
    projects = { ...list, reloadProjects };
    await mount(h(Read));
    await settle();
    expect(start.read).toEqual({ state: "none" });
  });

  it("says why the list can't be read, and reads it again", async () => {
    projects = {
      ...list,
      projectsFailure: { cause: new Error("the disk is full") },
      reloadProjects,
    };
    await mount(h(Read));
    await settle();
    expect(start.read).toMatchObject({ state: "failed" });
    expect(reloadProjects).not.toHaveBeenCalled();
    await run(() => start.reload());
    expect(reloadProjects).toHaveBeenCalledTimes(1);
  });
});
