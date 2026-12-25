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
 * - With no session to list, the page has the button that starts one.
 * - What runs stands first, each row with a Stop that keeps the conversation: it cuts off the reply,
 *   or, between two replies, ends the commands and subagents that still work. Its word says which.
 *   The idle ones are folded away while something runs, and open when nothing does.
 * - A row that leaves with the keyboard's focus in it hands the focus to the next row, or to the
 *   idle ones' fold when it was the last.
 * - A row that waits for an approval opens with a click, at the question.
 * - The head, a row and the question before an archive count the same processes: those that still
 *   work or wait, not the ones that have ended.
 * - Session and process ids are copied from the menu, never written on a row.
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
import { TaskManagerPage } from "../../../plugins/task-manager/src/web/task-manager-page";
import { S } from "../../../plugins/task-manager/src/web/strings";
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
    title: `Chat ${id.at(-1)}`,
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

const tree: TaskTreeResponse = {
  at: "2026-12-11T08:00:00.000Z",
  machine: "box",
  users: [
    {
      userId: "owner",
      tokens: NO_TOKENS,
      apps: [],
      sessions: [session("session-a", [subagentCall]), session("session-b")],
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

async function open(
  answer = tree,
  shown = '[data-testid="task-session-row"]',
): Promise<{ page: HTMLElement; fetch: FakeFetch }> {
  vi.stubGlobal("matchMedia", unmatchedQuery);
  const fetch = stubFetch(async (request) => {
    if (request.path !== "/api/me/tasks") return apiError(404, "not_found");
    if (holdNext) {
      holdNext = false;
      await new Promise<void>((resolve) => (release = resolve));
    }
    return json(answer);
  });
  const { container } = await mount(
    h(LocaleProvider, null, h(ThemeProvider, null, h(TaskManagerPage))),
  );
  await waitFor(() => container.querySelector(shown) !== null);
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

/** The idle sessions are folded while something runs. */
const unfoldIdle = (page: HTMLElement) =>
  click(page.querySelector('[data-testid="idle-sessions"]')!);

const treeReads = (fetch: FakeFetch) =>
  fetch.requests.filter((r) => r.path === "/api/me/tasks").length;

beforeEach(() => {
  window.history.replaceState(null, "", "/tasks");
  holdNext = false;
});

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

describe("the Task Manager's rows", () => {
  it("selects a session row on click and stays on the page", async () => {
    const { page } = await open();
    await unfoldIdle(page);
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
    await unfoldIdle(page);
    await click(openButton(sessionRow(page, "session-b")));
    expect(window.location.pathname).toBe("/chat/session-b");
  });

  it("opens the selected conversation on Enter", async () => {
    const { page } = await open();
    await unfoldIdle(page);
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

  it("refreshes at once and keeps the selection and the open process list", async () => {
    const { page, fetch } = await open();
    await unfoldIdle(page);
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

  it("starts a new chat from the page with no session to list", async () => {
    const nobody = { ...tree, users: [{ ...tree.users[0]!, sessions: [] }], idleTotal: 0 };
    const { page } = await open(nobody, '[data-slot="empty"]');
    await click(page.querySelector('[data-slot="empty"] button')!);
    expect(window.location.pathname).toBe("/chat/new");
  });

  it("lists what runs first and folds the idle ones away while something does", async () => {
    const { page } = await open();
    expect(page.querySelectorAll('[data-testid="task-session-row"]').length).toBe(1);
    expect(sessionRow(page, "session-a")).not.toBeNull();
    const fold = page.querySelector('[data-testid="idle-sessions"]')!;
    expect(fold.textContent).toContain("2");
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    await unfoldIdle(page);
    expect(sessionRow(page, "session-b").querySelector('[data-testid="task-stop"]')).toBeNull();
  });

  it("opens the idle ones when nothing runs", async () => {
    const quiet = { ...tree, users: [{ ...tree.users[0]!, sessions: [session("session-b")] }] };
    const { page } = await open(quiet);
    expect(sessionRow(page, "session-b")).not.toBeNull();
    expect(page.querySelector('[data-testid="task-stop"]')).toBeNull();
  });

  it("Stop cuts off a reply and archives nothing", async () => {
    const replying = { ...session("session-a"), status: "running" as const };
    const { page, fetch } = await open({
      ...tree,
      users: [{ ...tree.users[0]!, sessions: [replying] }],
    });
    const stop = sessionRow(page, "session-a").querySelector('[data-testid="task-stop"]')!;
    expect(stop.textContent).toBe(S.tasks.stop);
    await click(stop);
    const posts = fetch.requests.filter((r) => r.method === "POST").map((r) => r.path);
    expect(posts).toEqual(["/api/sessions/session-a/abort"]);
    expect(window.location.pathname).toBe("/tasks");
  });

  it("between two replies, Stop ends each command that still runs", async () => {
    const command = (id: string, status: "running" | "exited"): TaskProcessInfo => ({
      kind: "background",
      id,
      name: "pnpm dev",
      status,
      startedAt: "2026-12-11T08:00:00.000Z",
      pid: 4821,
      cpu: null,
      memory: null,
    });
    const { page, fetch } = await open({
      ...tree,
      users: [
        {
          ...tree.users[0]!,
          sessions: [session("session-a", [command("b1", "running"), command("b2", "exited")])],
        },
      ],
    });
    const stop = sessionRow(page, "session-a").querySelector('[data-testid="task-stop"]')!;
    expect(stop.textContent).toBe(S.tasks.stopCommands(1));
    await click(stop);
    const posts = fetch.requests.filter((r) => r.method === "POST").map((r) => r.path);
    expect(posts).toEqual(["/api/me/tasks/sessions/session-a/processes/b1/signal"]);
  });

  it("between two replies, Stop ends a subagent and says so", async () => {
    const command: TaskProcessInfo = { ...subagentCall, kind: "background", id: "b1" };
    const quiet = (id: string, left: TaskProcessInfo[]) => session(id, left);
    const { page, fetch } = await open({
      ...tree,
      users: [
        {
          ...tree.users[0]!,
          sessions: [
            quiet("session-a", [subagentCall]),
            quiet("session-b", [subagentCall, command]),
          ],
        },
      ],
    });
    const stopOf = (id: string) =>
      sessionRow(page, id).querySelector<HTMLElement>('[data-testid="task-stop"]')!;
    expect(stopOf("session-a").textContent).toBe(S.tasks.stopSubagents(1));
    expect(stopOf("session-b").textContent).toBe(S.tasks.stopAll);
    await click(stopOf("session-b"));
    const posts = fetch.requests.filter((r) => r.method === "POST").map((r) => r.path);
    expect(posts).toEqual([
      "/api/me/tasks/sessions/session-b/processes/call-1/signal",
      "/api/me/tasks/sessions/session-b/processes/b1/signal",
    ]);
  });

  it("hands the focus on when a stopped row leaves", async () => {
    const replying = (id: string) => ({ ...session(id), status: "running" as const });
    const user = {
      ...tree.users[0]!,
      sessions: [replying("session-a"), replying("session-b"), session("session-c")],
    };
    const { page } = await open({ ...tree, users: [user] });
    const stop = async (id: string) => {
      const button = sessionRow(page, id).querySelector<HTMLElement>('[data-testid="task-stop"]')!;
      await act(async () => button.focus());
      user.sessions = user.sessions.map((s) => (s.sessionId === id ? session(id) : s));
      // By Enter, of which the browser makes a click before the key is up again.
      await press(button, "Enter");
      await act(async () => {
        button.click();
        button.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
      });
      await waitFor(() => page.querySelector(`[data-session-id="${id}"]`) === null);
    };
    await stop("session-a");
    expect(document.activeElement).toBe(sessionRow(page, "session-b"));
    await stop("session-b");
    expect(document.activeElement).toBe(page.querySelector('[data-testid="idle-sessions"]'));
  });

  it("opens a row that waits for an approval at its question, with one click", async () => {
    const asks: TaskProcessInfo = {
      ...subagentCall,
      name: "exec_command",
      status: "pending",
      startedAt: null,
      subagentSessionId: undefined,
    };
    const waiting = { ...session("session-a", [asks]), status: "running" as const };
    const { page } = await open({ ...tree, users: [{ ...tree.users[0]!, sessions: [waiting] }] });
    await click(sessionRow(page, "session-a"));
    expect(window.location.pathname + window.location.hash).toBe("/chat/session-a#question");
  });

  it("counts the processes that still work, in the head and in the row alike", async () => {
    const other: TaskProcessInfo = { ...subagentCall, id: "call-2", status: "pending" };
    const ended: TaskProcessInfo = { ...subagentCall, id: "call-3", status: "exited" };
    const sessions = [
      session("session-a", [ended, subagentCall, other]),
      session("session-b", [ended, subagentCall]),
      session("session-c", [ended, { ...ended, id: "call-4" }]),
    ];
    const { page } = await open({ ...tree, users: [{ ...tree.users[0]!, sessions }] });
    await unfoldIdle(page);
    const said = S.tasks.processCount(2);
    expect(page.querySelector('[data-testid="task-readings"]')!.textContent).toContain(
      S.tasks.processCount(3),
    );
    expect(sessionRow(page, "session-a").textContent).toContain(said);
    // One is named by what it does, and what has ended is no process any more.
    expect(sessionRow(page, "session-b").textContent).not.toContain(said);
    expect(sessionRow(page, "session-c").textContent).not.toContain(said);
  });

  it("writes no id and no pid on a row", async () => {
    const { page } = await open();
    await click(page.querySelector('[data-testid="toggle-session-processes"]')!);
    await unfoldIdle(page);
    const text = page.querySelector("[data-task-rows]")!.textContent!;
    expect(text).not.toMatch(/session-(a|b|child)|pid/i);
  });
});
