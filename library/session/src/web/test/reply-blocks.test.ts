/**
 * Replies whose blocks another module draws (`ChatModule.replyBlocks`): while its server half
 * runs it draws the reply, and while it does not the reply is what the blocks say, never the tags.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReplyBlocks } from "@prismshadow/penguin-web-plugin";
import { setRunningServerModules, setServerModuleGates } from "@prismshadow/penguin-web/internal";
import {
  ReplyText,
  plainReply,
  setReplyBlocks,
} from "@prismshadow/penguin-library-session/web/chat/reply-blocks";

const notes: ReplyBlocks = {
  Body: ({ text }) => createElement("aside", null, text.replace(/<\/?Note>/g, "")),
  plain: (text) => text.replace(/<\/?Note>/g, ""),
};

const shown = (text: string) =>
  renderToStaticMarkup(createElement(ReplyText, { text, streaming: false, turn: [] }));

afterEach(() => {
  setReplyBlocks([]);
  setServerModuleGates(new Map());
  setRunningServerModules(null);
});

describe("a reply with blocks of a contributed language", () => {
  it("is drawn by the contributor while its server half runs, and read as text while it does not", () => {
    setServerModuleGates(new Map([["NotesWebModule", ["NotesModule"]]]));
    setReplyBlocks([{ blocks: notes, from: "NotesWebModule" }]);
    setRunningServerModules(["NotesModule"]);
    expect(shown("<Note>Bring water</Note>")).toContain("<aside>Bring water</aside>");
    setRunningServerModules([]);
    const plain = shown("<Note>Bring water</Note>");
    expect(plain).not.toContain("<aside>");
    expect(plain).toContain("Bring water");
    expect(plain).not.toContain("Note");
  });

  it("is copied and read aloud as text while its blocks are drawn", () => {
    setServerModuleGates(new Map([["NotesWebModule", ["NotesModule"]]]));
    setReplyBlocks([{ blocks: notes, from: "NotesWebModule" }]);
    setRunningServerModules(["NotesModule"]);
    expect(plainReply("<Note>Bring water</Note>", "en", [])).toBe("Bring water");
  });

  it("is ordinary Markdown when nothing contributes a language", () => {
    expect(shown("Bring **water**")).toContain("<strong>water</strong>");
  });
});
