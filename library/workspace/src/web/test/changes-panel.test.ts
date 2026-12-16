// @vitest-environment jsdom
/**
 * The dock's Changes panel (library/workspace/src/web/changes-panel.tsx), beside a conversation
 * two of whose Tasks edited files.
 *
 * - Opened by itself it shows the latest Task, every file folded, its whole path on
 *   hover; opening one shows its diff.
 * - Opened from a card's row it shows that Task with that file unfolded.
 * - Picking the whole Session reads every Task's changes together.
 * - A Task that changed a single file opens it at once.
 * - A change the tool did not record line by line says so, and an empty file that it is empty.
 * - In a git repository it also offers what is not committed, read again on every return to the
 *   page; that is what it shows when no Task edited a file. Outside one it is not offered.
 * - Each file carries the mark of what happened to it. Binary files and a change of permissions
 *   alone say what they are; a renamed file shows both names, and opens only when it changed too.
 * - Line breaks that alone changed are told in words, not as lines that read the same twice; a line
 *   that only moved still shows its diff.
 * - With nothing that opens, it offers neither opening every file nor the side-by-side view.
 * - With nothing edited, or no conversation yet, it says so.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo, TaskChanges, WorkspaceChange } from "@prismshadow/penguin-server/api";
import { ChatSessionContext, S } from "@prismshadow/penguin-web/internal";
import type { ChatSession } from "@prismshadow/penguin-web/internal";
import { changesPanelDefinition } from "@prismshadow/penguin-library-workspace/web/changes-panel";
import {
  button,
  click,
  hasButton,
  mount,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const change = (path: string, text: string, over: Partial<WorkspaceChange> = {}) => ({
  path,
  status: "modified" as const,
  additions: 1,
  deletions: 0,
  patch: `@@ -1,1 +1,2 @@\n kept\n+${text}\n`,
  ...over,
});
const FIRST = "2026-01-01T00:00:00.000Z";
const SECOND = "2026-01-01T01:00:00.000Z";
const CHANGES: Record<string, WorkspaceChange[]> = {
  [FIRST]: [change("a.ts", "first a"), change("b.ts", "first b")],
  [SECOND]: [change("c.ts", "second c"), change("d.ts", "second d")],
  session: [change("a.ts", "both a"), change("c.ts", "both c")],
};
const TASKS: TaskChanges[] = [FIRST, SECOND].map((id, i) => ({
  id,
  endedAt: id,
  turn: i + 1,
  prompt: ["Add a", "Add c"][i]!,
  files: CHANGES[id]!,
}));

let changes: Record<string, WorkspaceChange[]>;
let uncommitted: WorkspaceChange[] | null;

beforeEach(() => {
  changes = { ...CHANGES };
  uncommitted = null;
  stubFetch(async ({ path, query }) =>
    json({
      files: path.endsWith("/uncommitted-changes")
        ? uncommitted
        : changes[query.get("task") ?? "session"],
    }),
  );
});

afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

async function show(over: Partial<ChatSession> = {}): Promise<HTMLElement> {
  const session = {
    selected: { sessionId: "session-1", workspace: "/w" } as SessionInfo,
    changesRequest: null,
    taskChanges: TASKS,
    settledTurnSignal: 0,
    ...over,
  } as ChatSession;
  const body = h(changesPanelDefinition.Body, { active: true } as never);
  return (await mount(h(ChatSessionContext.Provider, { value: session }, body))).container;
}

const rows = (page: HTMLElement) =>
  [...page.querySelectorAll<HTMLElement>("section button[aria-expanded]")].map((el) => ({
    path: el.querySelector('[role="img"] + *')!.textContent,
    open: el.getAttribute("aria-expanded") === "true",
  }));

describe("the Changes panel", () => {
  it("shows the latest Task's files folded, and unfolds one into its diff", async () => {
    const page = await show();
    await waitFor(() => rows(page).length > 0);
    expect(rows(page)).toEqual([
      { path: "c.ts", open: false },
      { path: "d.ts", open: false },
    ]);
    const hint = page.querySelector("section button")!.closest<HTMLElement>("[data-tooltip]")!;
    expect(hint.dataset["tooltip"]).toBe("/w/c.ts");
    // Without the mark a hint stays away from text that is not cut off.
    expect(hint.dataset["tooltipExtra"]).toBeDefined();
    await click(page.querySelector("section button[aria-expanded]")!);
    expect([...page.querySelectorAll("ins")].map((el) => el.textContent)).toEqual(["second c"]);
  });

  it("opens at the Task and file it was asked for", async () => {
    const page = await show({ changesRequest: { task: FIRST, path: "b.ts" } });
    await waitFor(() => rows(page).length > 0);
    expect(rows(page)).toEqual([
      { path: "a.ts", open: false },
      { path: "b.ts", open: true },
    ]);
  });

  it("shows every Task's changes together", async () => {
    const page = await show({ changesRequest: { task: "session" } });
    await waitFor(() => rows(page).length > 0);
    await click(button(S.changes.openAll));
    expect([...page.querySelectorAll("ins")].map((el) => el.textContent)).toEqual([
      "both a",
      "both c",
    ]);
  });

  it("says why an opened file has no lines", async () => {
    changes[SECOND] = [change("big.ts", "", { additions: 900, deletions: 900, patch: "" })];
    const page = await show();
    await waitFor(() => rows(page).length > 0);
    expect(rows(page)).toEqual([{ path: "big.ts", open: true }]);
    expect(page.textContent).toContain(S.changes.tooLarge);
    await unmountAll();

    changes[SECOND] = [change("new.ts", "", { status: "added", additions: 0, patch: "" })];
    const next = await show();
    await waitFor(() => rows(next).length > 0);
    expect(next.textContent).toContain(S.changes.empty);
  });

  it("offers what is not committed only in a git repository", async () => {
    const outside = await show();
    await waitFor(() => rows(outside).length > 0);
    await click(button(S.changes.scope(S.changes.turn(2))));
    expect(hasButton(S.changes.wholeSession)).toBe(true);
    expect(hasButton(S.changes.uncommitted)).toBe(false);
    await unmountAll();

    uncommitted = [change("scripted.ts", "by a command")];
    const page = await show();
    await waitFor(() => rows(page).length > 0);
    expect(rows(page).map((row) => row.path)).toEqual(["c.ts", "d.ts"]);
    const scope = button(S.changes.scope(S.changes.turn(2)));
    expect(scope.textContent).toBe(`${S.changes.turn(2)}Add c`);
    await click(scope);
    await waitFor(() => hasButton(S.changes.uncommitted));
    await click(button(S.changes.uncommitted));
    await waitFor(() => rows(page)[0]?.path === "scripted.ts");
  });

  it("follows git when no Task edited a file", async () => {
    uncommitted = [change("a.ts", "a")];
    const page = await show({ taskChanges: [] });
    await waitFor(() => rows(page).length === 1);
    expect(page.textContent).toContain(S.changes.uncommitted);

    uncommitted = [];
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => page.textContent!.includes(S.changes.allCommitted));
  });

  it("says what happened to a file whose lines do not show it", async () => {
    const bare = { additions: 0, deletions: 0, patch: "" };
    uncommitted = [
      change("gone.ts", "", {
        status: "deleted",
        ...bare,
        deletions: 1,
        patch: "@@ -1 +0,0 @@\n-x\n",
      }),
      change("src/new.ts", "", { status: "renamed", previousPath: "src/old.ts", ...bare }),
      change("logo.png", "", { binary: true, ...bare }),
      change("run.sh", "", bare),
    ];
    const page = await show({ taskChanges: [] });
    await waitFor(() => rows(page).length > 0);
    expect(rows(page).map((row) => row.path)).not.toContain("new.ts");
    expect(page.textContent).toContain("src/old.ts→new.ts");
    expect(
      [...page.querySelectorAll('[role="img"]')].map((el) => el.getAttribute("aria-label")),
    ).toEqual([S.changes.deleted, S.changes.renamed, S.changes.modified, S.changes.modified]);
    await click(button(S.changes.openAll));
    for (const text of [S.changes.binary, S.changes.modeOnly]) {
      expect(page.textContent).toContain(text);
    }
  });

  it.each([
    ["every line's break", 2, "@@ -1,2 +1,2 @@\n-a\r\n-b\r\n+a\n+b\n"],
    ["the last line's break", 1, "@@ -1,2 +1,2 @@\n a\n-b\n\\ No newline at end of file\n+b\n"],
  ])("tells a change to %s in words", async (_what, lines, patch) => {
    uncommitted = [change("a.txt", "", { additions: lines, deletions: lines, patch })];
    const page = await show({ taskChanges: [] });
    await waitFor(() => page.textContent!.includes(S.changes.lineBreaks));
    expect(page.querySelector("ins")).toBeNull();
  });

  it("shows the diff of a line that only moved", async () => {
    const patch = "@@ -1,3 +1,3 @@\n-a\n b\n c\n+a\n";
    uncommitted = [change("a.txt", "", { additions: 1, deletions: 1, patch })];
    const page = await show({ taskChanges: [] });
    await waitFor(() => page.querySelector("ins") !== null);
    expect(page.textContent).not.toContain(S.changes.lineBreaks);
  });

  it("offers nothing to unfold when files were only renamed", async () => {
    const renamed = { status: "renamed" as const, additions: 0, deletions: 0, patch: "" };
    uncommitted = [change("new.ts", "", { previousPath: "old.ts", ...renamed })];
    const page = await show({ taskChanges: [] });
    await waitFor(() => page.textContent!.includes("new.ts"));
    for (const name of [S.changes.openAll, S.changes.foldAll, S.changes.split]) {
      expect(hasButton(name)).toBe(false);
    }
  });

  it("says when there is nothing to show", async () => {
    changes["session"] = [];
    const page = await show({ taskChanges: [] });
    await waitFor(() => page.textContent === S.changes.none);
    await unmountAll();
    expect((await show({ selected: null })).textContent).toContain(S.dock.draftEmpty);
  });
});
