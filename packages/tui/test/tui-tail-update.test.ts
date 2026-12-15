/**
 * Tail-update fast path and full-sync fallback invariants for `TranscriptView.setItems`.
 */
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import type { ToolCallMetrics } from "@prismshadow/penguin-cli-runtime/transcript";
import { describe, expect, it, vi } from "vitest";
import { getScreenCopy } from "../src/screen/copy.js";
import { createScreenTheme } from "../src/screen/theme.js";
import { TranscriptView } from "../src/screen/transcript.js";
import type { SessionBanner, ToolTranscriptItem, TranscriptItem } from "../src/screen/types.js";

const BANNER: SessionBanner = {
  version: "0.2.22",
  agent: "default_agent",
  model: "claude-opus-4",
  workspace: "/repo/app",
  connection: "http://127.0.0.1:4123",
  sessionId: "s-tail",
};

function makeView(
  opts: {
    banner?: SessionBanner | null;
    toolsExpanded?: boolean;
    thinkingVisible?: boolean;
  } = {},
): TranscriptView {
  return new TranscriptView(
    opts.banner === undefined ? BANNER : opts.banner,
    {
      theme: createScreenTheme(false),
      copy: getScreenCopy("en"),
      toolsExpanded: opts.toolsExpanded ?? false,
      thinkingVisible: opts.thinkingVisible ?? false,
      toolCollapseHead: 4,
      toolCollapseTail: 4,
      maxExpandedToolLines: 400,
      maxStoredToolLines: 2000,
    },
    {
      createFrameBudget: () => ({
        now: () => 0,
        deadlineMs: Number.POSITIVE_INFINITY,
        exhausted: false,
      }),
    },
  );
}

const plain = (view: TranscriptView, width = 80): string =>
  stripTerminalSequences(view.render(width).join("\n"));

describe("TranscriptView.setItems tail snapshot optimization", () => {
  it("delegates terminal assistant streaming deltas to upsertItem once and reuses prefix snapshot", () => {
    const view = makeView();
    const u1: TranscriptItem = { id: "u1", kind: "user", text: "Explain caching." };
    const t1: TranscriptItem = {
      id: "t1",
      kind: "tool",
      name: "exec_command",
      summary: "echo ready",
      status: "done",
      output: "ready",
    };
    const a1: TranscriptItem = {
      id: "a1",
      kind: "assistant",
      text: "First line",
      streaming: true,
    };

    view.setItems([u1, t1, a1]);
    const initialLines = view.render(80);
    const layout1 = view.getStickyPromptLayout(80);
    const children = view.children;
    expect(children.length).toBe(4);

    const prefixSpies = children.slice(0, -1).map((child) => vi.spyOn(child, "render"));
    const tailChild = children[children.length - 1]! as unknown as {
      render: (w: number) => readonly string[];
      update: (...args: unknown[]) => boolean;
    };
    const tailRenderSpy = vi.spyOn(tailChild, "render");
    const tailUpdateSpy = vi.spyOn(tailChild, "update");
    const upsertSpy = vi.spyOn(view, "upsertItem");

    // Stream delta with freshly cloned prefix objects.
    view.setItems([
      { ...u1 },
      { ...t1 },
      { ...a1, text: "First line\nSecond line", streaming: true },
    ]);

    expect(upsertSpy).toHaveBeenCalledTimes(1);
    expect(tailUpdateSpy).toHaveBeenCalledTimes(1);

    const nextLines = view.render(80);
    const layout2 = view.getStickyPromptLayout(80);

    for (const spy of prefixSpies) expect(spy).not.toHaveBeenCalled();
    expect(tailRenderSpy).toHaveBeenCalledTimes(1);
    expect(layout2.version).toBe(layout1.version + 1);
    expect(layout2.blockIndexByKey).toBe(layout1.blockIndexByKey);
    expect(layout2.blockIndexByMemberId).toBe(layout1.blockIndexByMemberId);
    expect(layout2.promptIndexById).toBe(layout1.promptIndexById);
    expect(nextLines[0]).toBe(initialLines[0]);
    expect(nextLines.length).toBeGreaterThan(initialLines.length);
    expect(layout2.prompts[0]!.turnEndRow).toBe(nextLines.length);
    expect(stripTerminalSequences(nextLines.join("\n"))).toContain("Second line");
  });

  it("uses tail snapshot optimization for terminal tool streaming deltas (expanded and collapsed)", () => {
    for (const toolsExpanded of [true, false]) {
      const view = makeView({ toolsExpanded });
      const u1: TranscriptItem = { id: "u1", kind: "user", text: "Run build" };
      const t1: ToolTranscriptItem = {
        id: "t1",
        kind: "tool",
        name: "exec_command",
        summary: "npm run build",
        status: "running",
        lines: ["step 1", "step 2", "step 3", "step 4", "step 5", "step 6"],
        totalLines: 6,
      };

      view.setItems([u1, t1]);
      view.render(80);
      const layout1 = view.getStickyPromptLayout(80);

      const prefixSpies = view.children.slice(0, -1).map((child) => vi.spyOn(child, "render"));
      const tailChild = view.children[view.children.length - 1]! as unknown as {
        render: (w: number) => readonly string[];
        update: (...args: unknown[]) => boolean;
      };
      const tailRenderSpy = vi.spyOn(tailChild, "render");
      const tailUpdateSpy = vi.spyOn(tailChild, "update");

      view.setItems([
        { ...u1 },
        {
          ...t1,
          lines: [...t1.lines!, "step 7"],
          totalLines: 7,
        },
      ]);

      expect(tailUpdateSpy).toHaveBeenCalledTimes(1);
      const lines2 = view.render(80);
      const layout2 = view.getStickyPromptLayout(80);

      for (const spy of prefixSpies) expect(spy).not.toHaveBeenCalled();
      expect(tailRenderSpy).toHaveBeenCalledTimes(1);
      expect(layout2.blockIndexByKey).toBe(layout1.blockIndexByKey);
      expect(stripTerminalSequences(lines2.join("\n"))).toContain("step 7");
    }
  });

  it("keeps cached snapshot untouched when setItems receives unchanged items (non-empty and empty)", () => {
    const emptyView = makeView();
    const emptyLines1 = emptyView.render(80);
    const emptySpy = vi.spyOn(emptyView.children[0]!, "render");
    emptyView.setItems([]);
    expect(emptyView.render(80)).toBe(emptyLines1);
    expect(emptySpy).not.toHaveBeenCalled();

    const view = makeView();
    const items: TranscriptItem[] = [
      { id: "u1", kind: "user", text: "Hello" },
      { id: "a1", kind: "assistant", text: "World" },
    ];
    view.setItems(items);
    const lines1 = view.render(80);
    const layout1 = view.getStickyPromptLayout(80);
    const renderSpies = view.children.map((child) => vi.spyOn(child, "render"));

    view.setItems([
      { id: "u1", kind: "user", text: "Hello" },
      { id: "a1", kind: "assistant", text: "World" },
    ]);

    expect(view.render(80)).toBe(lines1);
    expect(view.getStickyPromptLayout(80)).toBe(layout1);
    for (const spy of renderSpies) expect(spy).not.toHaveBeenCalled();
  });

  it("falls back to full sync on prefix edits and still reconciles the last item", () => {
    const view = makeView();
    view.setItems([
      { id: "u1", kind: "user", text: "Original prompt" },
      { id: "a1", kind: "assistant", text: "Middle answer" },
      { id: "a2", kind: "assistant", text: "Tail v1" },
    ]);
    view.render(80);
    const layout1 = view.getStickyPromptLayout(80);
    const upsertSpy = vi.spyOn(view, "upsertItem");

    view.setItems([
      { id: "u1", kind: "user", text: "Edited prompt" },
      { id: "a1", kind: "assistant", text: "Middle answer" },
      { id: "a2", kind: "assistant", text: "Tail v2" },
    ]);

    expect(upsertSpy).not.toHaveBeenCalled();
    const rendered = plain(view);
    const layout2 = view.getStickyPromptLayout(80);
    expect(layout2.blockIndexByKey).not.toBe(layout1.blockIndexByKey);
    expect(layout2.prompts[0]!.previewText).toBe("Edited prompt");
    expect(rendered).toContain("Edited prompt");
    expect(rendered).toContain("Tail v2");
  });

  it("falls back to full sync on reorder and duplicate-ID reordering, while allowing duplicate-ID tail updates in same kept order", () => {
    const view = makeView({ banner: null });
    view.setItems([
      { id: "u1", kind: "user", text: "Prompt" },
      { id: "a1", kind: "assistant", text: "First" },
      { id: "a2", kind: "assistant", text: "Second" },
    ]);
    view.render(80);
    const layout1 = view.getStickyPromptLayout(80);

    // Same kept order after dedup: ["u1", "a1", "a2"] -> tail-only fast path.
    view.setItems([
      { id: "u1", kind: "user", text: "Prompt" },
      { id: "a1", kind: "assistant", text: "First" },
      { id: "a2", kind: "assistant", text: "Stale second" },
      { id: "a2", kind: "assistant", text: "Latest second" },
    ]);
    expect(plain(view)).toContain("Latest second");
    expect(plain(view)).not.toContain("Stale second");
    const layout2 = view.getStickyPromptLayout(80);
    expect(layout2.blockIndexByKey).toBe(layout1.blockIndexByKey);

    // Duplicate ID moves "a1" to the end: kept order becomes ["u1", "a2", "a1"] -> full sync.
    view.setItems([
      { id: "u1", kind: "user", text: "Prompt" },
      { id: "a1", kind: "assistant", text: "First old" },
      { id: "a2", kind: "assistant", text: "Latest second" },
      { id: "a1", kind: "assistant", text: "First moved" },
    ]);
    const textAfterDupReorder = plain(view);
    const layout3 = view.getStickyPromptLayout(80);
    expect(layout3.blockIndexByKey).not.toBe(layout2.blockIndexByKey);
    expect(textAfterDupReorder.indexOf("Latest second")).toBeLessThan(
      textAfterDupReorder.indexOf("First moved"),
    );

    // Explicit reorder -> full sync.
    view.setItems([
      { id: "u1", kind: "user", text: "Prompt" },
      { id: "a1", kind: "assistant", text: "First moved" },
      { id: "a2", kind: "assistant", text: "Latest second" },
    ]);
    const textAfterReorder = plain(view);
    const layout4 = view.getStickyPromptLayout(80);
    expect(layout4.blockIndexByKey).not.toBe(layout3.blockIndexByKey);
    expect(textAfterReorder.indexOf("First moved")).toBeLessThan(
      textAfterReorder.indexOf("Latest second"),
    );
  });

  it("cleans up deleted entries including live tools on removal", () => {
    const view = makeView({ banner: null });
    const liveMetric: ToolCallMetrics = {
      key: "m:1",
      toolCallId: "t1",
      entryId: 1,
      name: "exec_command",
      category: "command",
      phase: "running",
      isLive: true,
      fromReplay: false,
      elapsedMs: 120,
      outputState: "streaming",
      hasOutput: false,
      lastOutputAgeMs: null,
      rateBytesPerSec: null,
      receivedOutputBytes: 0,
      approvalPending: false,
    };
    view.setItems([
      { id: "u1", kind: "user", text: "Run" },
      {
        id: "t1",
        kind: "tool",
        name: "exec_command",
        summary: "sleep 10",
        status: "running",
        getMetrics: () => liveMetric,
      },
      { id: "a1", kind: "assistant", text: "Working" },
    ]);
    expect(view.hasLiveTools()).toBe(true);
    view.render(80);
    const layout1 = view.getStickyPromptLayout(80);

    view.setItems([
      { id: "u1", kind: "user", text: "Run" },
      { id: "a1", kind: "assistant", text: "Done" },
    ]);
    expect(view.hasLiveTools()).toBe(false);
    const text = plain(view);
    const layout2 = view.getStickyPromptLayout(80);
    expect(layout2.blockIndexByKey).not.toBe(layout1.blockIndexByKey);
    expect(text).not.toContain("sleep 10");
    expect(text).toContain("Done");
  });

  it("preserves hidden thinking behavior across prefix and terminal updates", () => {
    const view = makeView({ banner: null, thinkingVisible: false });
    view.setItems([
      { id: "u1", kind: "user", text: "Think" },
      { id: "th1", kind: "assistant", text: "", thinking: "Step 1" },
      { id: "a1", kind: "assistant", text: "", thinking: "Tail thought 1" },
    ]);
    const lines1 = view.render(80);
    const layout1 = view.getStickyPromptLayout(80);

    // Hidden thinking delta on last item leaves cached lines untouched.
    view.setItems([
      { id: "u1", kind: "user", text: "Think" },
      { id: "th1", kind: "assistant", text: "", thinking: "Step 1" },
      { id: "a1", kind: "assistant", text: "", thinking: "Tail thought 2" },
    ]);
    expect(view.render(80)).toBe(lines1);

    // Hidden thinking transitions to visible when answer text arrives -> full sync shows it.
    view.setItems([
      { id: "u1", kind: "user", text: "Think" },
      { id: "th1", kind: "assistant", text: "", thinking: "Step 1" },
      { id: "a1", kind: "assistant", text: "Answer 1", thinking: "Tail thought 2" },
    ]);
    expect(plain(view)).toContain("Answer 1");
    const layoutVisible = view.getStickyPromptLayout(80);
    expect(layoutVisible.blockIndexByKey).not.toBe(layout1.blockIndexByKey);

    // Hidden prefix thinking updates alongside a terminal assistant delta keep tail optimization,
    // and the updated prefix thinking appears once thinkingVisible is enabled.
    view.setItems([
      { id: "u1", kind: "user", text: "Think" },
      { id: "th1", kind: "assistant", text: "", thinking: "Step 1 + Step 2" },
      { id: "a1", kind: "assistant", text: "Answer 2", thinking: "Tail thought 2" },
    ]);
    expect(plain(view)).toContain("Answer 2");
    expect(view.getStickyPromptLayout(80).blockIndexByKey).toBe(layoutVisible.blockIndexByKey);

    view.updateRenderOptions({ thinkingVisible: true });
    expect(plain(view)).toContain("Step 1 + Step 2");
  });

  it("preserves read-only tool grouping and banner compact transitions", () => {
    const view = makeView({ banner: BANNER, toolsExpanded: false });
    view.setItems([{ id: "n1", kind: "notice", text: "Connected", tone: "info" }]);
    const welcomeText = plain(view);
    expect(welcomeText).toContain("Connected");
    const welcomeRows = view.render(80).length;

    // Same ID changing kind notice -> user must trigger syncChildren and compact the banner.
    view.setItems([{ id: "n1", kind: "user", text: "Read files" }]);
    const compactRows = view.render(80).length;
    expect(compactRows).toBeLessThan(welcomeRows);

    // Adjacent read-only tool completing as the last item must group with the previous read_file.
    view.setItems([
      { id: "n1", kind: "user", text: "Read files" },
      {
        id: "t1",
        kind: "tool",
        name: "read_file",
        summary: "src/a.ts",
        status: "done",
        output: "a",
      },
      {
        id: "t2",
        kind: "tool",
        name: "read_file",
        summary: "src/b.ts",
        status: "running",
      },
    ]);
    expect(plain(view)).toMatch(/Read src\/b\.ts\n\s*running/);

    view.setItems([
      { id: "n1", kind: "user", text: "Read files" },
      {
        id: "t1",
        kind: "tool",
        name: "read_file",
        summary: "src/a.ts",
        status: "done",
        output: "a",
      },
      {
        id: "t2",
        kind: "tool",
        name: "read_file",
        summary: "src/b.ts",
        status: "done",
        output: "b",
      },
    ]);
    expect(plain(view)).toContain("Read src/a.ts, src/b.ts");

    // Failing the last grouped read_file must ungroup it.
    view.setItems([
      { id: "n1", kind: "user", text: "Read files" },
      {
        id: "t1",
        kind: "tool",
        name: "read_file",
        summary: "src/a.ts",
        status: "done",
        output: "a",
      },
      {
        id: "t2",
        kind: "tool",
        name: "read_file",
        summary: "src/b.ts",
        status: "error",
      },
    ]);
    expect(plain(view)).toMatch(/Read src\/b\.ts\n\s*error/);

    // Clearing restores the full welcome banner.
    view.setItems([]);
    expect(view.render(80).length).toBeGreaterThan(compactRows);
  });
});
