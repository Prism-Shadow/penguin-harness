// @vitest-environment jsdom
/**
 * The Task Manager page's rows (the task-manager plugin's web half) as a process list, not a
 * list of links: nothing on the page leaves for a conversation unless the user asks for it.
 *
 * - A click on a session row selects it and the page stays where it is; a double click does not
 *   open it either.
 * - The row's open button opens the conversation, and so does Enter on the row selected from the
 *   keyboard.
 * - A subagent's process row follows the same rule for the subagent's conversation.
 * - The header's refresh reads the tree again at once, shows that it is busy while the read runs,
 *   and keeps the selected row and the open process list.
 * - Copy session ID, Copy command and Copy PID hand the text to the app's clipboard writer and say
 *   "copied" once it got there. When the browser refuses the write, nothing says it was copied.
 */
// The face's host first: the page reads the tree through the app's `apiFetch`.
import "../src/web-app/plugin-host";
import { act, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  TaskProcessInfo,
  TaskSessionInfo,
  TaskTreeResponse,
} from "../../../plugins/task-manager/src/types";
import { S } from "../../../plugins/task-manager/src/web/strings";
import { TaskManagerPage } from "../../../plugins/task-manager/src/web/task-manager-page";
import { ClipboardWriterProvider, toastStore } from "@prismshadow/penguin-ui";
import { LocaleProvider } from "../src/state/locale";
import { ThemeProvider } from "../src/state/theme";
import { click, mount, run, unmountAll, waitFor } from "./helpers/dom";
import { apiError, json, stubFetch, type FakeFetch } from "./helpers/fetch";

const NO_TOKENS = { cacheRead: 0, cacheWrite: 0, output: 0, total: 0, requests: 0, cost: null };

function session(id: string, processes: TaskProcessInfo[] = []): TaskSessionInfo {
  return {
    sessionId: id,
    agentId: "agent-1",
    agentName: "Helper",
    title: `Chat ${id}`,
    status: "idle",
    source: "user",
    createdAt: "2026-12-11T08:00:00.000Z",
    lastActiveAt: "2026-12-11T08:00:00.000Z",
    tokens: NO_TOKENS,
    cpu: null,
    memory: null,
    processes,
  };
}

const subagentCall: TaskProcessInfo = {
  kind: "tool",
  id: "call-1",
  name: "run_subagent",
  description: "Review the diff",
  status: "running",
  startedAt: "2026-12-11T08:00:00.000Z",
  pid: null,
  cpu: null,
  memory: null,
  subagentSessionId: "session-child",
};

const devServer: TaskProcessInfo = {
  ...subagentCall,
  kind: "background",
  id: "proc-1",
  name: "pnpm dev",
  description: undefined,
  pid: 4242,
  subagentSessionId: null,
};

const tree: TaskTreeResponse = {
  at: "2026-12-11T08:00:00.000Z",
  machine: "box",
  users: [
    {
      userId: "owner",
      tokens: NO_TOKENS,
      apps: [],
      sessions: [session("session-a", [subagentCall]), session("session-b", [devServer])],
    },
  ],
  tokens: NO_TOKENS,
  idleTotal: 2,
};

/** jsdom has no `matchMedia`; the theme asks whether the system is dark. */
const unmatchedQuery = (media: string) => ({
  matches: false,
  media,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
});

/** Set to hold the next tree answer until `release` is called. */
let holdNext = false;
let release: () => void = () => undefined;

/** What the app's clipboard writer was handed, and whether the browser lets it through. */
let copied: string[] = [];
let clipboardAllowed = true;
const writeClipboard = async (text: string) => {
  copied.push(text);
  return clipboardAllowed;
};

async function open(): Promise<{ page: HTMLElement; fetch: FakeFetch }> {
  vi.stubGlobal("matchMedia", unmatchedQuery);
  const fetch = stubFetch(async (request) => {
    if (request.path !== "/api/me/tasks") return apiError(404, "not_found");
    if (holdNext) {
      holdNext = false;
      await new Promise<void>((resolve) => (release = resolve));
    }
    return json(tree);
  });
  const { container } = await mount(
    h(
      ClipboardWriterProvider,
      { write: writeClipboard },
      h(LocaleProvider, null, h(ThemeProvider, null, h(TaskManagerPage))),
    ),
  );
  await waitFor(() => container.querySelector('[data-testid="task-session-row"]') !== null);
  return { page: container, fetch };
}

function sessionRow(page: HTMLElement, id: string): HTMLElement {
  const row = page.querySelector<HTMLElement>(
    `[data-testid="task-session-row"][data-session-id="${id}"]`,
  );
  if (row === null) throw new Error(`no row for ${id}`);
  return row;
}

function openButton(row: Element): HTMLButtonElement {
  const button = row.querySelector<HTMLButtonElement>('[data-testid="task-open-session"] button');
  if (button === null) throw new Error("the row has no open button");
  return button;
}

async function press(element: Element, key: string): Promise<void> {
  await act(async () => {
    element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

/** Opens the row's menu with a right click and picks the item named `label`. */
async function pick(row: Element, label: string): Promise<void> {
  await act(async () => {
    row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  const item = [...document.querySelectorAll('[role="menuitem"]')].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (item === undefined) throw new Error(`no menu item named ${label}`);
  await click(item);
}

const toasts = () => toastStore.getState().items.map((t) => t.text);

const treeReads = (fetch: FakeFetch) =>
  fetch.requests.filter((r) => r.path === "/api/me/tasks").length;

beforeEach(() => {
  window.history.replaceState(null, "", "/tasks");
  holdNext = false;
  copied = [];
  clipboardAllowed = true;
  toastStore.setState({ items: [] });
});

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

describe("the Task Manager's rows", () => {
  it("selects a session row on click and stays on the page", async () => {
    const { page } = await open();
    const row = sessionRow(page, "session-b");
    await click(row);
    expect(window.location.pathname).toBe("/tasks");
    expect(row.getAttribute("aria-current")).toBe("true");
    expect(sessionRow(page, "session-a").hasAttribute("aria-current")).toBe(false);

    await act(async () => {
      row.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
    });
    expect(window.location.pathname).toBe("/tasks");
  });

  it("opens the conversation from the row's open button", async () => {
    const { page } = await open();
    await click(openButton(sessionRow(page, "session-b")));
    expect(window.location.pathname).toBe("/chat/session-b");
  });

  it("opens the selected conversation on Enter", async () => {
    const { page } = await open();
    const row = sessionRow(page, "session-b");
    // Reached from the keyboard: focusing a row selects it, without leaving the page.
    await act(async () => row.focus());
    expect(row.getAttribute("aria-current")).toBe("true");
    expect(window.location.pathname).toBe("/tasks");
    await press(row, "Enter");
    expect(window.location.pathname).toBe("/chat/session-b");
  });

  it("opens a subagent's conversation only through its process row's open button", async () => {
    const { page } = await open();
    await click(page.querySelector('[data-testid="toggle-session-processes"]')!);
    await waitFor(() => page.querySelector('[data-testid="task-process-row"]') !== null);
    const processRow = page.querySelector<HTMLElement>('[data-testid="task-process-row"]')!;

    await click(processRow);
    expect(window.location.pathname).toBe("/tasks");
    expect(processRow.getAttribute("aria-current")).toBe("true");

    await click(openButton(processRow));
    expect(window.location.pathname).toBe("/chat/session-child");
  });

  it.each([
    { allowed: true, name: "says a copy landed once it reached the clipboard" },
    { allowed: false, name: "does not say a copy landed when the browser refused it" },
  ])("$name", async ({ allowed }) => {
    clipboardAllowed = allowed;
    const { page } = await open();
    const row = sessionRow(page, "session-b");
    const toggles = page.querySelectorAll('[data-testid="toggle-session-processes"]');
    await click(toggles[toggles.length - 1]!);
    await waitFor(() => page.querySelector('[data-process-id="proc-1"]') !== null);
    const processRow = page.querySelector('[data-process-id="proc-1"]')!;

    await pick(row, S.tasks.copySessionId);
    await pick(processRow, S.tasks.copyProcessCommand);
    await pick(processRow, S.tasks.copyProcessPid);

    expect(copied).toEqual(["session-b", "pnpm dev", "4242"]);
    const said = [S.tasks.copiedSessionId, S.tasks.copiedProcessCommand, S.tasks.copiedProcessPid];
    expect(toasts()).toEqual(allowed ? said : []);
  });

  it("refreshes at once and keeps the selection and the open process list", async () => {
    const { page, fetch } = await open();
    const toggle = page.querySelector<HTMLElement>('[data-testid="toggle-session-processes"]')!;
    await click(toggle);
    await click(sessionRow(page, "session-b"));
    await waitFor(() => page.querySelector('[data-testid="task-process-row"]') !== null);
    const before = treeReads(fetch);

    holdNext = true;
    const refresh = page.querySelector<HTMLElement>('[data-testid="task-refresh"]')!;
    await click(refresh);
    expect(treeReads(fetch)).toBe(before + 1);
    expect(refresh.getAttribute("aria-busy")).toBe("true");

    await run(() => release());
    // The busy mark stays up for a short floor, so a fast answer does not flash it.
    await run(() => new Promise((resolve) => setTimeout(resolve, 450)));
    expect(refresh.hasAttribute("aria-busy")).toBe(false);
    expect(sessionRow(page, "session-b").getAttribute("aria-current")).toBe("true");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(page.querySelector('[data-testid="task-process-row"]')).not.toBeNull();
  });
});
