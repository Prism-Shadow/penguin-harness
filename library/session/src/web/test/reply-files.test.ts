// @vitest-environment jsdom
/**
 * The files of a reply in the conversation (message-stream.tsx, task-changes-card.tsx).
 *
 * - A link to a Workspace file, and inline code naming one, with or without a line, open the file
 *   in the Files panel. An audio file gets no player.
 * - A shortened path opens the one edited file it ends.
 * - Inline code naming a file that is not there stays plain, and so does code inside a web link.
 * - Once a Task that edited files ends, a card under its reply lists them with their line counts;
 *   a row opens the Changes panel at that file, the header's action at the Task. One that was
 *   stopped before it replied has the card too.
 * - A reply of a Task that edited nothing has no card.
 */
import { createElement } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskChanges } from "@prismshadow/penguin-server/api";
import {
  MessageStream,
  type StreamRenderContext,
} from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { type ChatItem, S, LocaleProvider, ThemeProvider } from "@prismshadow/penguin-web/internal";
import {
  button,
  click,
  mount,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const WS = "/home/user/workspaces/song";
const THERE = new Set(["take.mp3", "src/mix/levels.ts"]);
const ENDED = Date.parse("2026-01-01T00:01:00.000Z");
const TASK: TaskChanges = {
  id: "2026-01-01T00:00:00.000Z",
  turn: 1,
  endedAt: "2026-01-01T00:01:00.000Z",
  prompt: "Mix it",
  files: [
    { path: "src/mix/levels.ts", status: "modified", additions: 12, deletions: 3 },
    { path: "notes.md", status: "added", additions: 5, deletions: 0 },
  ],
};

const onOpenFile = vi.fn();
const onOpenChanges = vi.fn();

beforeEach(() => {
  stubLocalStorage(memoryStorage());
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});

afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function show(reply: string, endedAt = ENDED): Promise<HTMLElement> {
  const ctx: StreamRenderContext = {
    pendingApprovals: new Map(),
    onApprove: async () => {},
    origin: [],
    taskRunning: false,
    workspace: WS,
    onOpenFile,
    statFiles: async (paths) => new Set(paths.filter((path) => THERE.has(path))),
    taskChanges: [TASK],
    onOpenChanges,
  };
  const items = [
    { kind: "assistant_text", id: 1, text: reply, streaming: false },
    { kind: "task_stats", id: 2, stats: null, assistantText: reply, endedAtMs: endedAt },
  ] as ChatItem[];
  const stream = createElement(MessageStream, { items, version: 1, ctx, onAddExcerpt: () => {} });
  const routed = createElement(MemoryRouter, { initialEntries: ["/"] }, stream);
  const themed = createElement(ThemeProvider, null, routed);
  return (await mount(createElement(LocaleProvider, null, themed))).container;
}

const opener = (path: string) =>
  [...document.querySelectorAll("button")].find(
    (el) => el.getAttribute("aria-label") === S.company.pathCapsule.open(path),
  );

describe("a file a reply names", () => {
  it.each([
    ["a link", "Saved as [the take](take.mp3).", "take.mp3", "the take"],
    [
      "a link by its whole path",
      `See [levels](${WS}/src/mix/levels.ts).`,
      "src/mix/levels.ts",
      "levels",
    ],
    ["inline code", "Saved as `take.mp3`.", "take.mp3", "take.mp3"],
    ["an absolute path", `Saved as \`${WS}/take.mp3\`.`, "take.mp3", "take.mp3"],
    ["a line of it", "See `src/mix/levels.ts:42`.", "src/mix/levels.ts", "levels.ts:42"],
    [
      "a line the way GitHub writes it",
      "See `src/mix/levels.ts#L42`.",
      "src/mix/levels.ts",
      "levels.ts#L42",
    ],
    ["a shortened path", "See `mix/levels.ts`.", "src/mix/levels.ts", "levels.ts"],
  ])("opens from %s", async (_how, reply, path, reads) => {
    const page = await show(reply);
    const lines = /42$/.test(reads) ? { from: 42, to: 42 } : undefined;
    const name = lines === undefined ? path : path + reads.slice(reads.search(/[:#]/));
    await waitFor(() => opener(name) !== undefined);
    expect(opener(name)!.textContent).toBe(reads);
    await click(opener(name)!);
    expect(onOpenFile).toHaveBeenCalledExactlyOnceWith(path, lines);
    expect(page.querySelector("audio")).toBeNull();
  });

  it("shows its whole path on hover", async () => {
    await show("`take.mp3` and [levels](src/mix/levels.ts#L3)");
    await waitFor(() => opener("take.mp3") !== undefined);
    expect(opener("take.mp3")!.dataset["tooltip"]).toBe(`${WS}/take.mp3`);
    expect(opener("src/mix/levels.ts:3")!.dataset["tooltip"]).toBe(`${WS}/src/mix/levels.ts`);
  });

  it("stays plain when it is not there, or is the words of a web link", async () => {
    const page = await show("`gone.ts`, [`take.mp3`](https://example.com) and `src/mix/levels.ts`");
    await waitFor(() => opener("src/mix/levels.ts") !== undefined);
    expect([...page.querySelectorAll("code")].map((el) => el.textContent)).toEqual([
      "gone.ts",
      "take.mp3",
    ]);
    expect(opener("take.mp3")).toBeUndefined();
  });
});

describe("the card of what a Task edited", () => {
  it("lists the files with their line counts and opens them in the Changes panel", async () => {
    const page = await show("Done.");
    expect(page.textContent).toContain(S.changes.changed(2));
    expect(page.textContent).toContain("+17");
    const row = [...page.querySelectorAll("button")].find((el) =>
      el.textContent?.includes("levels.ts"),
    );
    expect(row?.textContent).toContain("+12−3");
    expect(row?.dataset["tooltip"]).toBe(`${WS}/src/mix/levels.ts`);
    // Without the mark a hint stays away from text that is not cut off.
    expect(row?.dataset["tooltipExtra"]).toBeDefined();

    await click(row!);
    expect(onOpenChanges).toHaveBeenLastCalledWith(TASK.id, "src/mix/levels.ts");
    await click(button(S.changes.view));
    expect(onOpenChanges).toHaveBeenLastCalledWith(TASK.id);
  });

  it("is there for a Task that was stopped before it replied", async () => {
    const page = await show("");
    expect(page.textContent).toContain(S.changes.changed(2));
  });

  it("is not under the reply of another Task", async () => {
    const page = await show("Nothing to edit.", ENDED + 60_000);
    expect(page.textContent).not.toContain(S.changes.changed(2));
  });
});
