/**
 * A block of a reply drawn from live data by another module (`ChatModule.liveBlocks`): it is bound
 * to the conversation the reply is in, and reads as text while its module's server half does not
 * run or where the reply is in no conversation.
 */
import { afterEach, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { LiveBlock } from "@prismshadow/penguin-web-plugin";
import { FloeReply } from "@prismshadow/penguin-ui/floe";
import { setRunningServerModules, setServerModuleGates } from "@prismshadow/penguin-web/internal";
import {
  LiveBlocks,
  setLiveBlocks,
} from "@prismshadow/penguin-library-session/web/chat/live-blocks";

const Board: LiveBlock = ({ sessionId, props }) =>
  createElement("aside", null, `${sessionId}: ${(props as { ids: string[] }).ids.join(" ")}`);

const shown = (sessionId: string | null) =>
  renderToStaticMarkup(
    createElement(LiveBlocks, {
      sessionId,
      children: createElement(FloeReply, {
        text: 'Here they are.\n\n<Sessions ids={["a", "b"]} />',
        streaming: false,
      }),
    }),
  );

afterEach(() => {
  setLiveBlocks([]);
  setServerModuleGates(new Map());
  setRunningServerModules(null);
});

it("is drawn for its conversation while the module that has the data runs", () => {
  setServerModuleGates(new Map([["BoardWebModule", ["BoardModule"]]]));
  setLiveBlocks([{ name: "Sessions", block: Board, from: "BoardWebModule" }]);
  setRunningServerModules(["BoardModule"]);
  expect(shown("chat")).toContain("<aside>chat: a b</aside>");
  expect(shown(null)).not.toContain("<aside>");

  setRunningServerModules([]);
  const text = shown("chat");
  expect(text).not.toContain("<aside>");
  expect(text).not.toContain("Sessions ids");
  expect(text).toContain("live board");
});
