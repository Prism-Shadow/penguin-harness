// @vitest-environment jsdom
/**
 * What the card of a waiting tool call shows before a person can answer it (tool-call-card.tsx,
 * approval-request.tsx), on the card itself:
 *
 * - Given a command of two lines and a harmless description, then both lines are there with their
 *   blanks, ahead of the description, which is named as the agent's word and is not the title.
 * - Given a path deep in folders that leads out of the workspace, then it is there whole, and the
 *   card says where it leads.
 * - Given a character nobody would see, then a mark stands for it and the card counts it.
 * - Given a tool the app does not know, then every argument is there under its own name.
 * - Only a file's content is marked as a sample for the approval keys: a command never is.
 */
import { createElement as h } from "react";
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
  args: object,
  outside?: PendingApproval["outside"],
): Promise<HTMLElement> {
  const model = createStreamModel();
  const call = toolCall({ name, arguments: JSON.stringify(args), toolCallId: "c" });
  pushMessage(model, call);
  const pending: PendingApproval = { toolCall: call, ...(outside ? { outside } : {}) };
  const ctx = {
    origin: [],
    pendingApprovals: new Map([[approvalKey([], "c"), pending]]),
    onApprove: async () => {},
    taskRunning: true,
  };
  const { container } = await mount(
    h(ThemeProvider, null, h(SessionToolCall, { item: model.items[0] as ToolCallItem, ctx })),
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
    expect(slot(it, "confirmation-title")).toEqual([S.chat.toolAliases["exec_command"]]);
    expectInOrder(it.textContent!, [
      "echo hallo",
      "  rm -f note.txt",
      "workdir",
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
      "file_path",
      file_path,
      S.chat.approvalOutside("/srv/elsewhere/notes.md"),
      "content",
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

  it("lets the approval keys take the start of a file's content for enough, and of nothing else", async () => {
    const samples = async (name: string, args: object) =>
      [
        ...(await card(name, args)).querySelectorAll<HTMLElement>("[data-slot=code-block-content]"),
      ].map((box) => [box.getAttribute("aria-label"), box.hasAttribute("data-sample")]);
    expect(await samples("exec_command", { cmd: "a\nb" })).toEqual([["cmd", false]]);
    await unmountAll();
    expect(await samples("write_file", { file_path: "a", content: "a\nb" })).toEqual([
      ["content", true],
    ]);
    await unmountAll();
    expect(await samples("post", { content: "a\nb" })).toEqual([["content", false]]);
  });
});
