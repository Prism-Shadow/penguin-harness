/**
 * The conversation's menu as data (stream-menu.tsx): which entries a link, a file, a picture, a
 * selection, a code block and a message get, their letters, and what each does. Which message a
 * gesture landed on is found in the stream's items by its block. Reading the thing off the page
 * is DOM work, which e2e/context-menus.spec.mjs and e2e/selection-menu.spec.mjs cover; the rules
 * on selections and links are selection-menu.test.ts's.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  replyOfBlock,
  streamMenu,
  type StreamActs,
  type StreamTarget,
} from "@prismshadow/penguin-library-session/web/chat/stream-menu";
import { ReferenceChip } from "@prismshadow/penguin-library-session/web/chat/reference-chip";
import { browserLinkRow } from "../../../plugins/browser-automation/src/web/link-row";
import { S as B } from "../../../plugins/browser-automation/src/web/strings";
import type { ChatItem } from "../src/internal";
import { excerptLabel } from "../src/lib/selection-menu";
import type { ComposerReference } from "../src/lib/workspace-tree";
import { S } from "../src/lib/strings";

const toasts = vi.hoisted(() => [] as string[]);
vi.mock("@prismshadow/penguin-kit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@prismshadow/penguin-kit")>();
  const say = (text: string) => void toasts.push(text);
  return { ...actual, toast: Object.assign(actual.toast, { success: say, error: say }) };
});

/** Links handed to the built-in browser (its real call talks to the server and the dock). */
const openedInBrowser = vi.hoisted(() => [] as string[]);
vi.mock("../../../plugins/browser-automation/src/web/browser-actions", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../../plugins/browser-automation/src/web/browser-actions")
  >()),
  openLinkInBrowser: (url: string) => void openedInBrowser.push(url),
}));

const clipboard = vi.hoisted(() => ({
  text: vi.fn<(text: string) => Promise<boolean>>(),
  image: vi.fn<(src: string) => Promise<boolean>>(),
  takesImages: true,
}));
vi.mock("../src/lib/clipboard", () => ({
  writeClipboard: clipboard.text,
  writeClipboardImage: clipboard.image,
  canCopyImage: () => clipboard.takesImages,
}));

const startDownload = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/downloads", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/downloads")>()),
  startDownload,
}));

afterEach(() => {
  toasts.length = 0;
  openedInBrowser.length = 0;
  clipboard.text.mockReset();
  clipboard.image.mockReset();
  clipboard.takesImages = true;
  startDownload.mockReset();
  vi.unstubAllGlobals();
});

/** A conversation that can do everything. */
const acts = (over: Partial<StreamActs> = {}): StreamActs => ({
  desktopShell: true,
  onOpenFile: vi.fn(),
  fileUrl: (path) => `/files/${path}`,
  revealFile: vi.fn(),
  onQuote: vi.fn(),
  onFork: vi.fn(),
  ...over,
});
/** The entries as a person reads them: letter and words, group by group. */
const read = (target: StreamTarget, over?: Partial<StreamActs>) =>
  streamMenu(target, acts(over)).map((e) => `${e.hotkey ?? "-"} ${e.label}`);
const press = (target: StreamTarget, letter: string, over?: Partial<StreamActs>) =>
  streamMenu(target, acts(over))
    .find((e) => e.hotkey === letter)!
    .onSelect();

const HREF = "https://example.com/your-orders";
const browserRow = (target: "builtin" | "chrome") => [browserLinkRow(target, HREF)!];
const message: StreamTarget = {
  text: { of: "message", value: "The whole reply." },
  fork: { assistantText: "The whole reply.", position: { fileIndex: 1, ordinal: 7 } },
};

describe("streamMenu", () => {
  it("copies, quotes and forks at a reply", () => {
    expect(read(message)).toEqual([
      `c ${S.common.copy}`,
      `q ${S.chat.quote}`,
      `f ${S.chat.forkSession}`,
    ]);
    const onFork = vi.fn();
    press(message, "f", { onFork });
    expect(onFork).toHaveBeenCalledExactlyOnceWith({
      assistantText: "The whole reply.",
      position: { fileIndex: 1, ordinal: 7 },
    });
  });

  it("copies a reply in Markdown, and one with marks in it as its words alone", async () => {
    clipboard.text.mockResolvedValue(true);
    const value = "**Written** to `plan.md`.";
    const marked: StreamTarget = {
      text: { of: "message", value, plain: () => "Written to plan.md." },
    };
    expect(read(marked).slice(0, 2)).toEqual([`c ${S.common.copy}`, `t ${S.chat.copyPlain}`]);
    press(marked, "c");
    press(marked, "t");
    expect(clipboard.text.mock.calls).toEqual([[value], ["Written to plan.md."]]);
    await vi.waitFor(() => expect(toasts).toHaveLength(2));
    // Without a mark the two would copy the same.
    const words = (text: string) =>
      read({ text: { of: "message", value: text, plain: () => text } }).includes(
        `t ${S.chat.copyPlain}`,
      );
    expect(["Two boats, one tide.", "snake_case - 3.5"].map(words)).toEqual([false, false]);
    expect(["# Tides", "- one", "1. one", "> one", "[a](b)", "__a__"].map(words)).toEqual(
      Array(6).fill(true),
    );
  });

  it("offers what the conversation can do: no message box, no quote; no fork, no entry", () => {
    expect(read(message, { onQuote: undefined, onFork: undefined })).toEqual([
      `c ${S.common.copy}`,
    ]);
  });

  it("greys the fork of a reply still being written, with the reason", () => {
    const onFork = vi.fn();
    const fork = streamMenu(
      { text: message.text!, fork: { blocked: "Running" } },
      acts({ onFork }),
    ).at(-1)!;
    expect(fork.disabled).toBe("Running");
    fork.onSelect();
    expect(onFork).not.toHaveBeenCalled();
  });

  it("names a code block's copy for what it copies", async () => {
    clipboard.text.mockResolvedValue(true);
    const code: StreamTarget = { ...message, text: { of: "code", value: "pnpm test\n" } };
    expect(read(code)[0]).toBe(`c ${S.chat.copyCode}`);
    press(code, "c");
    expect(clipboard.text).toHaveBeenCalledExactlyOnceWith("pnpm test\n");
    await vi.waitFor(() => expect(toasts).toEqual([S.common.copied]));
  });

  it("raises no toast when the write was refused", async () => {
    clipboard.text.mockResolvedValue(false);
    press(message, "c");
    await clipboard.text.mock.results[0]!.value;
    await Promise.resolve();
    expect(toasts).toEqual([]);
  });

  it("quotes into the message box as a chip that shows the excerpt", () => {
    const staged: ComposerReference[] = [];
    const value = "Run the migration first.\nThen restart the server so it picks up the schema.\n";
    press({ text: { of: "selection", value } }, "q", { onQuote: (r) => void staged.push(r) });
    const excerpt = value.trimEnd();
    expect(staged).toEqual([{ kind: "excerpt", excerpt, text: excerpt.replace(/^/gm, "> ") }]);
    const chip = renderToStaticMarkup(
      createElement(ReferenceChip, { reference: staged[0]!, onRemove: () => {} }),
    );
    expect(chip).toContain(`>${excerptLabel(excerpt)}</`);
    expect(chip).toContain("lucide-quote");
  });

  it("opens a web link in the app's browser first, then outside, then copies its address", () => {
    expect(read({ linkHref: HREF }, { linkRows: browserRow("builtin") })).toEqual([
      `o ${B.linkMenu.openInBuiltinBrowser}`,
      `w ${S.chat.linkMenu.openExternal}`,
      `l ${S.chat.linkMenu.copyLink}`,
    ]);
    press({ linkHref: HREF }, "o", { linkRows: browserRow("builtin") });
    expect(openedInBrowser).toEqual([HREF]);
    expect(read({ linkHref: HREF }, { linkRows: browserRow("chrome") })[0]).toBe(
      `o ${B.linkMenu.openInChromeTab}`,
    );
  });

  it("names a new tab in a browser, and opens it with no handle back", () => {
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    expect(read({ linkHref: HREF }, { desktopShell: false })[0]).toBe(
      `w ${S.chat.linkMenu.openInNewTab}`,
    );
    press({ linkHref: HREF }, "w");
    expect(open).toHaveBeenCalledExactlyOnceWith(HREF, "_blank", "noopener,noreferrer");
  });

  it("adds the selection's entries to a link's, with no letter twice", () => {
    const letters = streamMenu(
      { linkHref: HREF, text: { of: "selection", value: "orders" } },
      acts({ linkRows: browserRow("builtin") }),
    ).map((e) => e.hotkey);
    expect(letters).toEqual(["o", "w", "l", "c", "q"]);
  });

  it("opens, shows, copies the path of and downloads a file", () => {
    const over = { onOpenFile: vi.fn(), revealFile: vi.fn() };
    expect(read({ file: "docs/plan.md" })).toEqual([
      `o ${S.common.open}`,
      `b ${S.files.revealInFolder}`,
      `c ${S.files.copyPath}`,
      `d ${S.files.download}`,
    ]);
    press({ file: "docs/plan.md" }, "o", over);
    press({ file: "docs/plan.md" }, "b", over);
    press({ file: "docs/plan.md" }, "d", over);
    expect(over.onOpenFile).toHaveBeenCalledExactlyOnceWith("docs/plan.md");
    expect(over.revealFile).toHaveBeenCalledExactlyOnceWith("docs/plan.md");
    expect(startDownload).toHaveBeenCalledExactlyOnceWith({
      url: "/files/docs/plan.md",
      name: "plan.md",
    });
  });

  it("shows a file in its folder in the desktop window alone", () => {
    expect(read({ file: "a.md" }, { desktopShell: false })).not.toContain(
      `b ${S.files.revealInFolder}`,
    );
  });

  it("opens, copies and downloads a picture, and says when it can't be copied", async () => {
    clipboard.image.mockResolvedValue(false);
    const open = vi.fn();
    const image = { src: "/api/files/cat.jpg", name: "cat.jpg", open };
    expect(read({ image })).toEqual([
      `o ${S.common.open}`,
      `c ${S.chat.copyImage}`,
      `d ${S.files.download}`,
    ]);
    press({ image }, "o");
    expect(open).toHaveBeenCalledOnce();
    press({ image }, "c");
    await vi.waitFor(() => expect(toasts).toEqual([S.chat.copyImageFailed]));
  });

  it("leaves out what a picture or the page can't do", () => {
    clipboard.takesImages = false;
    expect(read({ image: { src: "data:image/png;base64,AA==", name: "image.png" } })).toEqual([]);
  });
});

const item = (over: Partial<ChatItem> & { id: number; kind: string }) => over as ChatItem;
const turn = [
  item({ id: 1, kind: "user_text", text: "Go" } as never),
  item({ id: 2, kind: "assistant_text", text: "Looking." } as never),
  item({ id: 3, kind: "assistant_text", text: "Done." } as never),
];
const stats = item({
  id: 4,
  kind: "task_stats",
  assistantText: "Looking.\n\nDone.",
  forkable: true,
  forkPosition: 9,
  atMs: 5,
} as never);

describe("replyOfBlock", () => {
  it("finds a finished turn's words and where it forks", () => {
    expect(replyOfBlock([...turn, stats], "turn-2", false)).toEqual({
      text: { of: "message", value: "Looking.\n\nDone." },
      fork: { assistantText: "Looking.\n\nDone.", position: 9, atMs: 5 },
    });
  });

  it("takes the words so far of a turn still being written, and says why it can't fork", () => {
    expect(replyOfBlock(turn, "turn-2", true)).toEqual({
      text: { of: "message", value: "Looking.\n\nDone." },
      fork: { blocked: S.chat.statusRunning },
    });
  });

  it("offers no fork on the part of a turn before a steer, nor on a turn that can't fork", () => {
    const steer = item({ id: 5, kind: "user_steering", text: "Wait" } as never);
    expect(replyOfBlock([...turn, steer, stats], "turn-2", true)).toEqual({
      text: { of: "message", value: "Looking.\n\nDone." },
    });
    const bare = { ...stats, forkable: false } as ChatItem;
    expect(replyOfBlock([...turn, bare], "turn-2", false)).not.toHaveProperty("fork");
  });

  it("finds nothing for a block that is no turn, is gone, or has no words", () => {
    expect(replyOfBlock(turn, "anchor-1", false)).toBeNull();
    expect(replyOfBlock(turn, "turn-99", false)).toBeNull();
    expect(replyOfBlock([item({ id: 2, kind: "tool_call" } as never)], "turn-2", true)).toBeNull();
  });
});
