/**
 * A toolbar button that opens another module's panel (`ChatModule.toolbarPanels`): it is there
 * for a conversation the contributor offers it for, while the contributor's server half runs, and
 * says how many things wait; pressed, it brings the panel up, and pressed again puts it away.
 */
import { afterEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.hoisted(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  });
});

import { setRunningServerModules, setServerModuleGates } from "@prismshadow/penguin-web/internal";
import {
  ToolbarPanels,
  setToolbarPanels,
  togglePanel,
} from "@prismshadow/penguin-library-session/web/chat/toolbar-panels";
import { isTabShown } from "@prismshadow/penguin-library-session/web/dock/dock-state";

const shown = (sessionId: string) =>
  renderToStaticMarkup(createElement(ToolbarPanels, { sessionId }));

afterEach(() => {
  setToolbarPanels([]);
  setServerModuleGates(new Map());
  setRunningServerModules(null);
});

it("is there where it is offered, while its module runs", () => {
  setServerModuleGates(new Map([["BoardWebModule", ["BoardModule"]]]));
  setToolbarPanels([
    {
      kind: "board",
      useState: (sessionId) => (sessionId === "busy" ? { waiting: 3 } : null),
      from: "BoardWebModule",
    },
  ]);
  setRunningServerModules(["BoardModule"]);
  expect(shown("busy")).toMatch(/<button[^>]*aria-label="board \(3\)"/);
  expect(shown("other")).toBe("");
  setRunningServerModules([]);
  expect(shown("busy")).toBe("");
});

it("brings its panel up and puts it away again", () => {
  togglePanel("board");
  expect(isTabShown("board")).toBe(true);
  togglePanel("board");
  expect(isTabShown("board")).toBe(false);
});
