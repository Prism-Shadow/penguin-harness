/**
 * The conversation's own menu, rendered (react-dom/server static markup, and the rows' own
 * element tree for their click handlers — node env, no DOM): the rows it draws, and what each
 * does with the selection or the link it was opened on. "Add to conversation" stages a chip
 * through the composer's control — the same `addReference` the Files panel stages through —
 * and that chip shows the excerpt rather than a path; Copy writes the selection through the
 * clipboard entry and confirms with a toast, the menu-row convention — once the write landed.
 * A link's rows: the agent browser's contributed row first (open it in the built-in browser, or in
 * the agent's Chrome tab), then the app's own, which open it outside the app or copy its address.
 *
 * Reading the selection and the link off the page and anchoring the panel are DOM work this
 * environment cannot run; the rules deciding them are pinned in selection-menu.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { ICONS, toastStore } from "@prismshadow/penguin-ui";
// The browser reaches the app's own helpers through the plugin face; this hands them over.
import "../src/web-app/plugin-host";
import {
  LinkMenuRows,
  SelectionMenuRows,
  type CapturedSelection,
} from "@prismshadow/penguin-library-session/web/chat/stream-selection-menu";
import { isTabShown, setDockScope } from "@prismshadow/penguin-library-session/web/dock/dock-state";

import type { LinkRow } from "@prismshadow/penguin-web-plugin";
import { browserLinkRow } from "../../../plugins/browser-automation/src/web/link-row";
import { dispatchBrowser } from "../../../plugins/browser-automation/src/web/browser-store";
import type { ComposerControl } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import { ReferenceChip } from "@prismshadow/penguin-library-session/web/chat/reference-chip";
import { excerptLabel } from "../src/lib/selection-menu";
import type { ComposerReference } from "../src/lib/workspace-tree";
import { S, setActiveStrings, zh } from "../src/lib/strings";
import { S as B } from "../../../plugins/browser-automation/src/web/strings";
import { en } from "../src/lib/strings-en";
import { json, stubFetch } from "./helpers/fetch";

/** Toast messages raised during a test, read from the real UI toast store. */
const toasts = () => toastStore.getState().items.map((t) => t.text);

/** A minimal ClipboardItem: the flavours it was built with, by type. */
class FakeClipboardItem {
  constructor(readonly items: Record<string, Blob>) {}
}

/**
 * Installs a minimal clipboard environment so the real `writeClipboard` / `copy-to-clipboard`
 * path runs in Node. When `allow` is true, `navigator.clipboard.write` records each plain-text
 * write; when false, the non-secure `execCommand("copy")` fallback runs and returns false.
 */
function stubClipboard(allow: boolean): { written: string[]; execCalls: string[] } {
  const written: string[] = [];
  const execCalls: string[] = [];
  if (allow) {
    vi.stubGlobal("window", { isSecureContext: true });
    vi.stubGlobal("ClipboardItem", FakeClipboardItem);
    vi.stubGlobal("navigator", {
      clipboard: {
        write: async (items: FakeClipboardItem[]) => {
          const item = items[0]!;
          written.push(await item.items["text/plain"]!.text());
        },
      },
    });
    return { written, execCalls };
  }
  const range = {
    node: null as null | { textContent: string },
    selectNodeContents(n: { textContent: string }) {
      this.node = n;
    },
  };
  let ranges: (typeof range)[] = [];
  const selection = {
    type: "Range",
    get rangeCount() {
      return ranges.length;
    },
    getRangeAt: (i: number) => ranges[i],
    addRange: (r: typeof range) => ranges.push(r),
    removeRange: (r: typeof range) => {
      ranges = ranges.filter((x) => x !== r);
    },
    removeAllRanges: () => {
      ranges = [];
    },
  };
  vi.stubGlobal("window", { isSecureContext: false, prompt: vi.fn() });
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("document", {
    activeElement: { tagName: "DIV", parentElement: null },
    fullscreenElement: null,
    body: {
      appendChild: (el: unknown) => el,
      removeChild: (el: unknown) => el,
    },
    createElement: (tagName: string) => ({
      tagName: tagName.toUpperCase(),
      textContent: "",
      style: {},
      parentElement: null,
      addEventListener: () => {},
    }),
    createRange: () => ({ ...range }),
    getSelection: () => selection,
    execCommand: (command: string) => {
      execCalls.push(command);
      return false;
    },
  });
  return { written, execCalls };
}

const EXCERPT = "Run the migration first.\nThen restart the server so it picks up the new schema.";

/** A selection as the stream captures it: the text as selected (a trailing newline included). */
const SELECTION: CapturedSelection = { text: `${EXCERPT}\n`, range: {} as Range };

type Row = ReactElement<{ onSelect: () => void; label: ReactNode }>;

/** The rows as the component returns them, to reach their click handlers. */
function rows(props: Parameters<typeof SelectionMenuRows>[0]): Row[] {
  const fragment = SelectionMenuRows(props) as ReactElement<{ children: ReactNode }>;
  return ([] as ReactNode[]).concat(fragment.props.children).filter(isValidElement) as Row[];
}

/** The agent browser's contributed row for HREF while `target` can open links, as the menu takes it. */
const browserRows = (target: "builtin" | "chrome" | null): LinkRow[] => {
  const row = browserLinkRow(target, HREF);
  return row === null ? [] : [row];
};

/** The same for a link's rows. */
function linkRows(props: Parameters<typeof LinkMenuRows>[0]): Row[] {
  const fragment = LinkMenuRows(props) as ReactElement<{ children: ReactNode }>;
  return ([] as ReactNode[]).concat(fragment.props.children).filter(isValidElement) as Row[];
}

/** A row's visible label (the Menu row's own prop; the glyph is a separate one). */
const label = (row: Row) => row.props.label;

let scopeSeq = 0;
let activeScope = "";

beforeEach(() => {
  activeScope = `stream-selection-menu-${++scopeSeq}`;
  toastStore.setState({ items: [] });
  setDockScope(activeScope);
  dispatchBrowser({ type: "scope", scope: activeScope, projectId: "p" });
});

afterEach(() => {
  setActiveStrings(zh);
  toastStore.setState({ items: [] });
  setDockScope(null);
  dispatchBrowser({ type: "supported", supported: false });
  vi.unstubAllGlobals();
});

describe("SelectionMenuRows", () => {
  it("draws Copy, then Add to conversation", () => {
    const html = renderToStaticMarkup(
      createElement(SelectionMenuRows, {
        selection: SELECTION,
        onAddExcerpt: () => {},
        onDone: () => {},
      }),
    );
    const copy = html.indexOf(`>${S.common.copy}</span>`);
    const add = html.indexOf(`>${S.files.addToChat}</span>`);
    expect(copy).toBeGreaterThan(-1);
    expect(add).toBeGreaterThan(copy);
  });

  it("names the agent's Chrome tab while the agents drive the user's Chrome, and opens the link there", async () => {
    const fetch = stubFetch(() => json({ tab: { id: 7, url: HREF, title: "", loading: true } }));
    const onDone = vi.fn();
    const rows = linkRows({ href: HREF, rows: browserRows("chrome"), desktopShell: false, onDone });
    expect(rows.map(label)).not.toContain(B.linkMenu.openInBuiltinBrowser);
    const row = rows.find((r) => label(r) === B.linkMenu.openInChromeTab);
    row!.props.onSelect();
    expect(isTabShown("builtin-browser")).toBe(true);
    expect(onDone).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(fetch.requests).toHaveLength(1));
    expect(`${fetch.requests[0]!.method} ${fetch.requests[0]!.path}`).toBe(
      "POST /api/builtin-browser/tabs",
    );
    expect(fetch.requests[0]!.body).toEqual({
      url: HREF,
      activate: true,
      projectId: "p",
      sessionId: activeScope,
      userPage: true,
    });
  });

  it("follows the UI language", () => {
    setActiveStrings(en);
    const html = renderToStaticMarkup(
      createElement(SelectionMenuRows, {
        selection: SELECTION,
        onAddExcerpt: () => {},
        onDone: () => {},
      }),
    );
    expect(html).toContain(">Copy</span>");
    expect(html).toContain(">Add to conversation</span>");
  });
});

describe("Add to conversation", () => {
  it("stages the excerpt as a chip through the composer's control, and nothing else", () => {
    const staged: ComposerReference[] = [];
    const fillPrompt = vi.fn();
    const control: ComposerControl = {
      fillPrompt,
      focus: () => {},
      send: () => {},
      addReference: (reference) => {
        staged.push(reference);
      },
      restoreMessage: () => false,
    };
    const onDone = vi.fn();
    const add = rows({ selection: SELECTION, onAddExcerpt: control.addReference, onDone }).find(
      (row) => label(row) === S.files.addToChat,
    );
    add!.props.onSelect();

    // One reference, carried into the message as a blockquote; the draft itself is never filled.
    expect(staged).toEqual([
      {
        kind: "excerpt",
        excerpt: EXCERPT,
        text: "> Run the migration first.\n> Then restart the server so it picks up the new schema.",
      },
    ]);
    expect(fillPrompt).not.toHaveBeenCalled();
    // Then the panel closes and the highlight is put back, with the same selection.
    expect(onDone).toHaveBeenCalledExactlyOnceWith(SELECTION);

    // The chip the composer draws for it: the excerpt's start as its label, the whole excerpt
    // as its tooltip, the quotation glyph — and no path, because an excerpt has none.
    const chip = renderToStaticMarkup(
      createElement(ReferenceChip, { reference: staged[0]!, onRemove: () => {} }),
    );
    const name = excerptLabel(EXCERPT);
    expect(name.endsWith("…")).toBe(true);
    expect(chip).toContain(`data-tooltip="${EXCERPT}"`);
    expect(chip).toContain(`>${name}</span>`);
    expect(chip).toContain(`d="${ICONS.quote}"`);
    expect(chip).toContain(`aria-label="${S.files.removeReference} ${name}"`);
  });
});

describe("Copy", () => {
  it("writes the selection as it was selected, and confirms with a toast", async () => {
    const clipboard = stubClipboard(true);
    const onDone = vi.fn();
    const copy = rows({ selection: SELECTION, onAddExcerpt: () => {}, onDone }).find(
      (row) => label(row) === S.common.copy,
    );
    copy!.props.onSelect();

    expect(onDone).toHaveBeenCalledExactlyOnceWith(SELECTION);
    await vi.waitFor(() => expect(toasts()).toEqual([S.common.copied]));
    expect(clipboard.written).toEqual([SELECTION.text]);
  });

  it("raises no toast when the write was refused", async () => {
    const clipboard = stubClipboard(false);
    const onDone = vi.fn();
    const copy = rows({ selection: SELECTION, onAddExcerpt: () => {}, onDone }).find(
      (row) => label(row) === S.common.copy,
    );
    copy!.props.onSelect();
    await vi.waitFor(() => expect(clipboard.execCalls).toEqual(["copy"]));
    await Promise.resolve();

    expect(toasts()).toEqual([]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith(SELECTION);
  });
});

const HREF = "https://example.com/your-orders";

describe("LinkMenuRows", () => {
  it("draws Open in built-in browser, Open in system browser, then Copy link address", () => {
    const html = renderToStaticMarkup(
      createElement(LinkMenuRows, {
        href: HREF,
        rows: browserRows("builtin"),
        desktopShell: true,
        onDone: () => {},
      }),
    );
    const at = [
      B.linkMenu.openInBuiltinBrowser,
      S.chat.linkMenu.openExternal,
      S.chat.linkMenu.copyLink,
    ].map((name) => html.indexOf(`>${name}</span>`));
    expect(at.every((i) => i > -1)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("leaves the built-in browser out where it cannot run, and names a new tab in a browser", () => {
    const html = renderToStaticMarkup(
      createElement(LinkMenuRows, {
        href: HREF,
        rows: browserRows(null),
        desktopShell: false,
        onDone: () => {},
      }),
    );
    expect(html).not.toContain(B.linkMenu.openInBuiltinBrowser);
    expect(html).not.toContain(S.chat.linkMenu.openExternal);
    expect(html).toContain(`>${S.chat.linkMenu.openInNewTab}</span>`);
    expect(html).toContain(`>${S.chat.linkMenu.copyLink}</span>`);
  });

  it("follows the UI language", () => {
    setActiveStrings(en);
    const html = renderToStaticMarkup(
      createElement(LinkMenuRows, {
        href: HREF,
        rows: browserRows("builtin"),
        desktopShell: true,
        onDone: () => {},
      }),
    );
    expect(html).toContain(">Open in built-in browser</span>");
    expect(html).toContain(">Open in system browser</span>");
    expect(html).toContain(">Copy link address</span>");
  });

  it("opens the link in the built-in browser through the browser's own new tab", async () => {
    const fetch = stubFetch(() => json({ tab: { id: 7, url: HREF, title: "", loading: true } }));
    const onDone = vi.fn();
    const row = linkRows({
      href: HREF,
      rows: browserRows("builtin"),
      desktopShell: true,
      onDone,
    }).find((r) => label(r) === B.linkMenu.openInBuiltinBrowser);
    row!.props.onSelect();
    expect(isTabShown("builtin-browser")).toBe(true);
    expect(onDone).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(fetch.requests).toHaveLength(1));
    expect(`${fetch.requests[0]!.method} ${fetch.requests[0]!.path}`).toBe(
      "POST /api/builtin-browser/tabs",
    );
    expect(fetch.requests[0]!.body).toEqual({
      url: HREF,
      activate: true,
      projectId: "p",
      sessionId: activeScope,
      userPage: true,
    });
  });

  it("opens the link outside the app as a new window with no handle back", () => {
    const fetch = stubFetch();
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    const onDone = vi.fn();
    const row = linkRows({ href: HREF, rows: browserRows(null), desktopShell: true, onDone }).find(
      (r) => label(r) === S.chat.linkMenu.openExternal,
    );
    row!.props.onSelect();
    expect(open).toHaveBeenCalledExactlyOnceWith(HREF, "_blank", "noopener,noreferrer");
    expect(fetch.requests).toEqual([]);
    expect(isTabShown("builtin-browser")).toBe(false);
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("copies the address and confirms with a toast, as Copy does", async () => {
    const clipboard = stubClipboard(true);
    const onDone = vi.fn();
    const row = linkRows({
      href: HREF,
      rows: browserRows("builtin"),
      desktopShell: true,
      onDone,
    }).find((r) => label(r) === S.chat.linkMenu.copyLink);
    row!.props.onSelect();
    expect(onDone).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(toasts()).toEqual([S.common.copied]));
    expect(clipboard.written).toEqual([HREF]);
  });
});
