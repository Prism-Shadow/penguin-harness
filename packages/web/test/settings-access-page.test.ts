// @vitest-environment jsdom
/**
 * The card on Settings › Agent permissions (library/setting/src/web/pages/access/start-card.tsx).
 *
 * - Given a default that lets more through than the one in use, it is stored only after a yes, and
 *   the question says what it adds; one that lets less through is stored on the click.
 * - Given a server that refuses the change, the list goes back to the default in use.
 * - Given a default no backend here holds, the warning stands above the list with the way out, the
 *   cells still say what the permission means, and the recommended one says what it waits for.
 * - Given a change below the list that may let more through (the switch going off, the table's
 *   Save), it is asked first, also where the start in use is not known.
 * - Given someone who can't change it, there is one column, no control, and who decides.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import type { ChatDefaultsDto, SessionSandbox } from "@prismshadow/penguin-server/api";
import {
  StartCard,
  type StartEditing,
} from "../../../library/setting/src/web/pages/access/start-card";
import { AccessSettings } from "../../../library/setting/src/web/pages/access/settings";
import type { MachineGroupLayout } from "../../../library/setting/src/web/plugins-section";
import { BUILTIN_PRESETS } from "../src/internal";
import { setActiveStrings } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { mount, run, settle, unmountAll } from "./helpers/dom";
import { stubMatchMedia } from "./helpers/settings-tree";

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

beforeEach(() => {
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

describe("choosing a default", () => {
  it("asks before one that lets more through, and says what it adds", async () => {
    await draw(ABLE, "always-ask");
    await run(() => radio("Full access").click());
    expect(choose).not.toHaveBeenCalled();
    expect(isChosen("Always ask")).toBe(true);
    const dialog = document.querySelector('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain("No longer asks first: read files in the workspace");
    // What it opens is said with the title, not only drawn.
    const said = document.getElementById(dialog.getAttribute("aria-describedby")!)!;
    expect(said.textContent).toContain("run commands");
    await run(() => button("Use Full access").click());
    expect(choose.mock.calls.map(([preset]) => preset.id)).toEqual(["full-access"]);
  });

  it("names only what changes, and what holds where nobody watches", async () => {
    const start = { ...ABLE, mode: "workspace-write", defaultApprovalMode: "allow-all" } as const;
    await draw(start, "workspace-write");
    await run(() => radio("Always ask").click());
    const lines = [...document.querySelectorAll('[role="alertdialog"] li')].map(
      (li) => li.textContent,
    );
    expect(lines).toEqual([
      "Allowed once you say yes: change other files on the computer",
      "Scheduled tasks, apps and company mode conversations have nobody to ask, so for them this is allowed at once: change other files on the computer",
    ]);
  });

  it("stores one that lets less through on the click, and goes back when it is refused", async () => {
    let refuse = () => {};
    choose.mockImplementationOnce(() => new Promise<void>((done) => (refuse = done)));
    await draw({ ...ABLE, defaultApprovalMode: "allow-all" }, "full-access");
    await run(() => radio("Always ask").click());
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(choose).toHaveBeenCalledTimes(1);
    expect(isChosen("Always ask")).toBe(true);
    // Nothing new from the server: the default in use is still the old one.
    await run(() => refuse());
    await settle();
    expect(isChosen("Full access")).toBe(true);
  });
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

describe("the settings below the list", () => {
  const entry = {
    name: "sandbox",
    values: { enabled: true, defaultPreset: "always-ask" },
    configuration: { switch: "enabled", properties: { enabled: { type: "boolean" } } },
  } as unknown as MachineGroupLayout["entry"];
  const apply = vi.fn<MachineGroupLayout["apply"]>(async () => true);
  const beforeSave: MachineGroupLayout["beforeSave"] = { current: null };

  /** With no Project open, what conversations start with now is not known. */
  async function drawSettings() {
    apply.mockClear();
    const fold = document.createElement("div");
    document.body.append(fold);
    const group = {
      entry,
      live: true,
      titled: false,
      drawn: [["enabled", { type: "boolean" }]],
      control: () => null,
      disabled: false,
      onAction: () => {},
      locale: "en",
      nested: null,
      footer: null,
      machine: null,
      apply,
      beforeSave,
    } as unknown as MachineGroupLayout;
    await mount(h(MemoryRouter, null, h(AccessSettings, { group, fold, onNamed: () => {} })));
    await settle();
  }

  it("ask before the switch goes off, also while the start is not known", async () => {
    await drawSettings();
    await run(() => document.querySelector<HTMLElement>('[role="switch"]')!.click());
    expect(apply).not.toHaveBeenCalled();
    await run(() => button("Turn off the sandbox").click());
    expect(apply.mock.calls).toEqual([[{ enabled: false }]]);
  });

  it("ask before the table's Save too, and keep the draft on Cancel", async () => {
    await drawSettings();
    const answer = beforeSave.current!({ defaultPreset: "full-access" });
    await settle();
    await run(() => button("Cancel").click());
    expect(await answer).toBe(false);
    // What touches no permission is saved as it was.
    expect(await beforeSave.current!({ other: 1 })).toBe(true);
  });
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
