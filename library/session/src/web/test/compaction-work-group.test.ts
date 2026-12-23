// @vitest-environment jsdom
/**
 * A compaction is a work group, the same group as the run's 运行中 / 运行完毕: the records go
 * through the stream model (lib/amsp/stream-model.ts) into the transcript's list renderer
 * (features/chat/message-stream.tsx), which draws the run group and the compaction row with one
 * component (features/chat/step-group.tsx).
 *
 * - Given a compaction that thought and wrote a hand-off file before its summary, the transcript
 *   shows one compaction group beside the run group before it, titled 压缩完毕 with 「1 步」 and
 *   its wall time; opened, its thinking, its write and its summary are its own rows, with no
 *   group nested between them and the write.
 * - Given a compaction that made no tool call, its head carries no step count.
 * - In Standard, a running compaction reads 压缩中, open, with its count so far; once it ends
 *   it reads 压缩完毕 and folds, as a finished run group does.
 * - Given a discard, it reads 清空完毕 with nothing to open; given a compaction whose next
 *   context could not be opened, it keeps the bare mode word and its reason, and its calls are
 *   gone with its drafts.
 * - Given a compaction stopped or failed while the reader watches, the same group loses its rows
 *   and says how it ended.
 * - The run group in front of it keeps its own head: 运行完毕, its step count, its rows.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assistantText,
  compactionBegin,
  compactionEnd,
  requestBegin,
  requestEnd,
  sessionMeta,
  taskBegin,
  taskEnd,
  thinkingMessage,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/amsp";
import type { AmspRecord, CompactionMode, StopReason } from "@prismshadow/amsp";
import { markerBlock, MARKER_TAGS } from "@prismshadow/amsp/markers";
import { MemoryRouter } from "react-router";
import { MessageItems } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import type { StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import {
  LocaleProvider,
  ThemeProvider,
  createStreamModel,
  finalizeHistory,
  pushMessages,
  setActiveStrings,
  zh,
  en,
  type ChatItem,
} from "@prismshadow/penguin-web/internal";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";
import { click, mount, unmountAll, waitForMotion } from "@prismshadow/penguin-web/test-helpers/dom";

const HANDOFF = "/data/agents/a1/scratchpad/s1/handoff/s1-record.md";

const ctx = (taskRunning: boolean): StreamRenderContext => ({
  origin: [],
  pendingApprovals: new Map(),
  onApprove: async () => {},
  taskRunning,
});

/** A turn that thought, ran one command and answered: the run group in front of the compaction. */
const firstTurn = (): AmspRecord[] => [
  sessionMeta({
    session_id: "s1",
    provider: "deepseek",
    model_id: "deepseek-flash",
    model_context_window: 131072,
    system_prompt: "",
    agent_state: "/a",
    workspace: "/w",
    source: "user",
  }),
  taskBegin(),
  userText("list the workspace"),
  requestBegin(),
  thinkingMessage("Look at the workspace first."),
  toolCall({ name: "exec_command", arguments: '{"cmd":"ls -la"}', toolCallId: "call_ls" }),
  requestEnd("completed"),
  toolCallOutput({ output: ".\n..", toolCallId: "call_ls", status: "completed" }),
  requestBegin(),
  assistantText("The workspace is empty."),
  requestEnd("completed"),
  taskEnd(),
];

const begin = (mode: CompactionMode = "summarize") =>
  compactionBegin({ reason: "manual", mode, context: 60_000, turns: 1 });
const end = (status: StopReason, mode: CompactionMode = "summarize", errorMessage?: string) =>
  compactionEnd({
    reason: "manual",
    mode,
    status,
    attempt: 1,
    ...(errorMessage !== undefined ? { errorMessage } : {}),
  });

/** The compaction request thinking, then writing the session record to its hand-off file. */
const thinkAndWrite = (): AmspRecord[] => [
  requestBegin(),
  thinkingMessage("Keep the record of this session in a file before compacting."),
  toolCall({
    name: "write_file",
    arguments: JSON.stringify({ file_path: HANDOFF, content: "# Session record" }),
    toolCallId: "call_handoff",
  }),
  requestEnd("completed"),
  toolCallOutput({
    output: `Created "${HANDOFF}".`,
    toolCallId: "call_handoff",
    status: "completed",
  }),
];

/** The summary request that ends a compaction. */
const summarize = (): AmspRecord[] => [
  requestBegin(),
  assistantText(markerBlock(MARKER_TAGS.summary, "The workspace is empty; the record is kept.")),
  requestEnd("completed"),
];

/** The Trace read back as the chat rebuilds it on opening the Session. */
function history(records: AmspRecord[]): ChatItem[] {
  const model = createStreamModel();
  pushMessages(model, records);
  finalizeHistory(model);
  return model.items;
}

const transcript = (items: ChatItem[], running = false) =>
  h(
    MemoryRouter,
    null,
    h(LocaleProvider, null, h(ThemeProvider, null, h(MessageItems, { items, ctx: ctx(running) }))),
  );

/** Every work group in the transcript, in order: its card, its head, its title and its count. */
function groups() {
  const card = "[data-slot='activity-card']";
  return Array.from(document.querySelectorAll<HTMLElement>(card))
    .filter((group) => !group.parentElement?.closest(card))
    .map((group) => {
      const head = Array.from(group.querySelectorAll<HTMLElement>("[data-slot='head']")).find(
        (h) => h.closest(card) === group,
      )!;
      return {
        card: group,
        head,
        title: head.querySelector("[data-slot='trace-title']")?.textContent,
        count: head.querySelector("[data-step-count]")?.textContent,
        open: head.getAttribute("aria-expanded"),
        rows: () =>
          Array.from(group.querySelectorAll("[data-slot='rows'] > [data-depth]")).filter(
            (row) => row.closest(card) === group,
          ),
      };
    });
}

beforeEach(() => {
  stubLocalStorage(memoryStorage());
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(unmountAll);

describe.each([
  ["zh", zh],
  ["en", en],
] as const)("a compaction as a work group (%s)", (lang, dict) => {
  beforeEach(() => {
    stubLocalStorage(memoryStorage({ "penguin.lang": lang }));
    setActiveStrings(dict);
  });
  afterEach(() => setActiveStrings(zh));

  it("puts the compaction's thinking, its write and its summary in one group titled with the step count, beside the run group", async () => {
    await mount(
      transcript(
        history([...firstTurn(), begin(), ...thinkAndWrite(), ...summarize(), end("completed")]),
      ),
    );
    const [run, compaction, ...rest] = groups();
    expect(rest).toHaveLength(0);
    expect(compaction!.title).toBe(dict.chat.compactionDone("summarize"));
    expect(compaction!.count).toBe(dict.chat.workGroupSteps(1));
    expect(compaction!.head.querySelector("[data-step-elapsed]")).not.toBeNull();
    // Settled, it is folded like the run group before it.
    expect(compaction!.open).toBe("false");
    expect(run!.open).toBe("false");

    await click(compaction!.head);
    const rows = compaction!.rows();
    expect(rows).toHaveLength(3);
    const [thinking, write, result] = rows;
    expect(thinking!.textContent).toContain(dict.chat.thinking);
    // The write is a row of the group itself, not of a group nested in it.
    expect(write!.textContent).toContain("s1-record.md");
    expect(write!.querySelector("[data-group-header]")).toBeNull();
    expect(result!.textContent).toContain(dict.chat.compactionResult);
  });

  it("carries no step count when the compaction made no tool call", async () => {
    await mount(transcript(history([...firstTurn(), begin(), ...summarize(), end("completed")])));
    const compaction = groups().at(-1)!;
    expect(compaction.title).toBe(dict.chat.compactionDone("summarize"));
    expect(compaction.count).toBeUndefined();
  });

  it("opens during compaction and folds when it ends in Standard mode", async () => {
    localStorage.setItem("penguin.activityDisplayMode", "standard");
    const model = createStreamModel();
    pushMessages(model, [...firstTurn(), begin(), ...thinkAndWrite()]);
    const view = await mount(transcript([...model.items]));
    let compaction = groups().at(-1)!;
    expect(compaction.title).toBe(dict.chat.compactionRunning("summarize"));
    expect(compaction.open).toBe("true");
    expect(compaction.count).toBe(dict.chat.workGroupSteps(1));
    expect(compaction.rows()).toHaveLength(2);

    pushMessages(model, [...summarize(), end("completed")]);
    await view.rerender(transcript([...model.items]));
    // The line settles and the body folds together once the page is idle again (activity-card.tsx).
    await waitForMotion(() => groups().at(-1)!.open === "false");
    compaction = groups().at(-1)!;
    expect(compaction.title).toBe(dict.chat.compactionDone("summarize"));
    expect(compaction.open).toBe("false");
    expect(compaction.count).toBe(dict.chat.workGroupSteps(1));
  });

  it("titles a discard as cleared, with nothing to open", async () => {
    await mount(
      transcript(history([...firstTurn(), begin("discard"), end("completed", "discard")])),
    );
    const compaction = groups().at(-1)!;
    expect(compaction.title).toBe(dict.chat.compactionDone("discard"));
    expect(compaction.open).toBeNull();
    expect(compaction.count).toBeUndefined();
  });

  it("keeps a failed compaction's mode word and reason, its calls gone with its drafts", async () => {
    await mount(
      transcript(
        history([
          ...firstTurn(),
          begin(),
          ...thinkAndWrite(),
          end("fatal", "summarize", "no client"),
        ]),
      ),
    );
    const compaction = groups().at(-1)!;
    expect(compaction.title).toBe(dict.chat.compactionTitle("summarize"));
    expect(compaction.head.textContent).toContain(dict.chat.compactionFailed("fatal", "no client"));
    expect(compaction.open).toBeNull();
    expect(compaction.count).toBeUndefined();
    expect(compaction.card.textContent).not.toContain("s1-record.md");
  });

  // The group stays on the page while it goes from open rows to a bare line.
  it.each(["aborted", "fatal"] as const)(
    "drops its rows in place when it ends %s under the reader's eyes",
    async (status) => {
      localStorage.setItem("penguin.activityDisplayMode", "standard");
      const model = createStreamModel();
      pushMessages(model, [...firstTurn(), begin(), ...thinkAndWrite()]);
      const view = await mount(transcript([...model.items]));
      const { card } = groups().at(-1)!;
      expect(groups().at(-1)!.open).toBe("true");

      pushMessages(model, [end(status, "summarize", "no client")]);
      await view.rerender(transcript([...model.items]));
      const title = dict.chat.compactionTitle("summarize");
      await waitForMotion(() => groups().at(-1)!.title === title);
      const compaction = groups().at(-1)!;
      expect(compaction.card, "the same group").toBe(card);
      expect(compaction.open).toBeNull();
      expect(compaction.head.textContent).toContain(
        dict.chat.compactionFailed(status, "no client"),
      );
      expect(compaction.rows()).toHaveLength(0);
    },
  );

  it("leaves the run group in front of it as it was: done, its count, its thinking and its command", async () => {
    await mount(
      transcript(
        history([...firstTurn(), begin(), ...thinkAndWrite(), ...summarize(), end("completed")]),
      ),
    );
    const run = groups()[0]!;
    expect(run.title).toBe(dict.chat.workDone);
    expect(run.count).toBe(dict.chat.workGroupSteps(1));
    await click(run.head);
    expect(run.rows()).toHaveLength(2);
    expect(run.card.textContent).not.toContain("s1-record.md");
  });
});
