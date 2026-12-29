// @vitest-environment jsdom
/**
 * What the card of a waiting tool call shows before a person can answer it (tool-approval.tsx,
 * approval-request.tsx), on the card itself.
 */
import { act, createElement as h } from "react";
import { toolCall } from "@prismshadow/amsp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  S,
  ThemeProvider,
  approvalKey,
  createStreamModel,
  pushMessage,
  type PendingApproval,
  type ToolCallItem,
} from "@prismshadow/penguin-web/internal";
import { ToolApproval } from "@prismshadow/penguin-library-session/web/chat/tool-approval";
import { SessionToolCall } from "@prismshadow/penguin-library-session/web/chat/tool-call-card";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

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
});

/** The card of the call of `name`, waiting. */
async function card(
  name: string,
  args: object | string,
  outside?: PendingApproval["outside"],
): Promise<HTMLElement> {
  const model = createStreamModel();
  const json = typeof args === "string" ? args : JSON.stringify(args);
  const call = toolCall({ name, arguments: json, toolCallId: "c" });
  pushMessage(model, call);
  const pending: PendingApproval = { toolCall: call, ...(outside ? { outside } : {}) };
  const ctx = {
    origin: [],
    pendingApprovals: new Map([[approvalKey([], "c"), pending]]),
    onApprove: async () => {},
    taskRunning: true,
  };
  const { container } = await mount(
    h(
      ThemeProvider,
      null,
      h(SessionToolCall, { item: model.items[0] as ToolCallItem, ctx }),
      h(ToolApproval, { item: model.items[0] as ToolCallItem, ctx }),
    ),
  );
  return container.querySelector<HTMLElement>("[data-slot=confirmation]")!;
}

const slot = (at: Element, name: string) =>
  [...at.querySelectorAll<HTMLElement>(`[data-slot=${name}]`)].map((el) => el.textContent);
/** The parts of `text` stand in it one after the other. */
function expectInOrder(text: string, parts: readonly string[]): void {
  let from = 0;
  for (const part of parts) {
    const at = text.indexOf(part, from);
    expect(at, `${part} in ${text}`).toBeGreaterThanOrEqual(from);
    from = at + part.length;
  }
}

describe("the card of a waiting tool call", () => {
  it("shows every line of a command, and the model's description after it as the model's", async () => {
    const it = await card("exec_command", {
      description: "Say hello",
      cmd: "echo hallo\n  rm -f note.txt",
      workdir: "/w",
    });
    expect(slot(it, "code-block-line")).toEqual(["echo hallo", "  rm -f note.txt"]);
    expect(slot(it, "confirmation-title")).toEqual([S.chat.approvalAsk.tool["exec_command"]]);
    expectInOrder(it.textContent!, [
      "echo hallo",
      "  rm -f note.txt",
      S.chat.approvalArguments["workdir"]!,
      "/w",
      S.chat.approvalSaid,
      "Say hello",
      S.chat.deny,
    ]);
  });

  it("shows a path whole, and where it leads when that is outside the workspace", async () => {
    const file_path = "links/deep/down/in/the/tree/notes.md";
    const it = await card("write_file", { file_path, content: "a\nb" }, [
      { argument: "file_path", path: "/srv/elsewhere/notes.md" },
    ]);
    expectInOrder(it.textContent!, [
      "notes.md",
      S.chat.approvalOutside("/srv/elsewhere/notes.md"),
      file_path,
      S.chat.approvalArguments["content"]!,
      S.chat.deny,
    ]);
    expect(slot(it, "confirmation-title")).toEqual([
      S.chat.approvalAsk.file["write_file"]!.join("notes.md"),
    ]);
    await unmountAll();
    const named = await card("read_file", { file_path: "/srv/notes.md" }, [
      { argument: "file_path", path: "/srv/notes.md" },
    ]);
    expect(slot(named, "confirmation-warning")).toEqual([S.chat.approvalOutsideNamed]);
  });

  it("shows an edit as one change, whole and to the character", async () => {
    const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`);
    const old_string = [...lines, "end"].join("\n");
    const it = await card("edit_file", {
      file_path: "docs/a.md",
      old_string,
      new_string: [...lines, "e\u200bnd\r", ""].join("\n"),
    });
    const text = (kind: string) =>
      [...it.querySelectorAll(`[data-slot=diff-content] [data-kind=${kind}]`)].map((row) =>
        row.textContent!.replace(/^[\d\s+−-]*(?=[a-z])/, "").trim(),
      );
    expect(text("context")).toHaveLength(30);
    expect(text("del")).toEqual([expect.stringContaining("end")]);
    expect(text("add")[0]).toContain("eU+200Bnd");
    expect(text("add")[0]).toContain("CR");
    // The line the new text ends with, which the old one had not.
    expect(text("add")).toHaveLength(2);
    expect(it.textContent).toContain(S.chat.approvalHidden(2));
    expect(slot(it, "code-block-content")).toEqual([]);
  });

  it("says that a path leads elsewhere since the call was allowed, and that a name came twice", async () => {
    const it = await card("write_file", '{"file_path":"a","file_path":"b/notes.md"}', [
      { argument: "file_path", path: "/srv/notes.md", moved: true },
    ]);
    expectInOrder(it.textContent!, [
      S.chat.approvalMoved("/srv/notes.md"),
      S.chat.approvalRepeated("file_path"),
      "b/notes.md",
      S.chat.deny,
    ]);
  });

  it("says beside the buttons that the call starts above what is in sight, and brings its start", async () => {
    type Place = [seen: boolean, top: number];
    let report: (...places: Place[]) => void = () => {};
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(private readonly tell: (entries: unknown[]) => void) {}
        observe(el: Element) {
          if (el.getAttribute("data-slot") !== "confirmation-title") return;
          report = (...places) =>
            this.tell(
              places.map(([isIntersecting, top]) => ({
                isIntersecting,
                boundingClientRect: { top },
                rootBounds: { top: 56 },
              })),
            );
        }
        disconnect() {}
      },
    );
    const it = await card("exec_command", { cmd: "a\nb" });
    const start = () =>
      it.querySelector<HTMLElement>(
        "[data-slot=confirmation-actions] > button:not([data-decision]):not(.invisible)",
      );
    expect(start()).toBeNull();
    await act(async () => report([true, 100], [false, -300]));
    expect(start()!.textContent).toBe(S.chat.approvalStart);
    const scrolled = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
    vi.spyOn(it, "getBoundingClientRect").mockReturnValue(new DOMRect(0, -320, 300, 900));
    await act(async () => start()!.click());
    expect(scrolled).toHaveBeenCalledWith({ top: -320 - 56 });
    expect(document.activeElement).toBe(it);
    // Below what is in sight it has not been passed yet, and in sight there is nothing to say.
    await act(async () => report([false, 900]));
    expect(start()).toBeNull();
    await act(async () => report([false, -300], [true, 100]));
    expect(start()).toBeNull();
    await unmountAll();
    const warned = await card("exec_command", { cmd: "cat x\u202egpj.sh" });
    await act(async () => report([false, -300]));
    expect(slot(warned, "confirmation-actions")[0]).toContain(S.chat.approvalStartWarns);
  });

  it("lays out a command and a path left to right, whatever is in them", async () => {
    const it = await card("exec_command", {
      cmd: "cat \u05d0/1 \u05d1/2",
      workdir: "/\u05d0/1/\u05d1/2",
    });
    const ordered = [...it.querySelectorAll('[class*="unicode-bidi:bidi-override"]')];
    expect(ordered.map((el) => el.textContent)).toEqual([
      "cat \u05d0/1 \u05d1/2",
      "/\u05d0/1/\u05d1/2",
    ]);
  });

  it("marks a character nobody would see, and says so", async () => {
    const it = await card("exec_command", { cmd: "cat x\u202egpj.sh" });
    expect(it.querySelector("[data-exact-mark]")?.textContent).toBe("U+202E");
    expect(it.textContent).not.toContain("\u202e");
    expect(it.textContent).toContain(S.chat.approvalHidden(1));
  });

  it("shows every argument of a tool it does not know", async () => {
    const it = await card("mcp__tracker__create", {
      title: "Bug",
      description: "one\n\ntwo",
      options: { notify: ["a b"] },
      note: "",
    });
    expect(it.textContent).not.toContain(S.chat.approvalSaid);
    expect([...it.querySelectorAll("dt")].map((name) => name.textContent)).toEqual([
      "title",
      "description",
      "options",
      "note",
    ]);
    expectInOrder(it.textContent!, ["Bug", "one", "two", '"notify"', '"a b"']);
    expect(it.querySelector("dl")!.lastElementChild!.textContent).toBe(
      `note${S.chat.approvalEmpty}`,
    );
  });
});
