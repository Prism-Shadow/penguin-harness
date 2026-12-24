// @vitest-environment jsdom
/**
 * The card on Settings › Agent permissions (library/setting/src/web/pages/access/start-card.tsx).
 *
 * - Given a default that lets more through than the one in use, it is stored only after a yes, and
 *   the question says what it adds; one that lets less through is stored on the click.
 * - Given a server that refuses the change, the list goes back to the default in use.
 * - Given a default no backend here holds, the warning stands above the list with the way out, the
 *   cells still say what the permission means, and the recommended one says what it waits for.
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
    expect(dialog.textContent).toContain("without asking you first");
    await run(() => button("Use Full access").click());
    expect(choose.mock.calls.map(([preset]) => preset.id)).toEqual(["full-access"]);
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

it("shows someone who can't change it the one column that holds, and who decides", async () => {
  await draw(ABLE, null);
  expect(document.querySelectorAll("table")).toHaveLength(1);
  expect(document.querySelectorAll('[role="radio"]')).toHaveLength(0);
  expect(answers(0)).toEqual(["Asks", "Asks", "Asks", "Asks", "Asks", "Asks"]);
  expect(document.body.textContent).toContain(
    "The default permission is “Always ask”. An administrator decides it.",
  );
});
