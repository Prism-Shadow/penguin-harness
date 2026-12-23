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
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { DropdownMenu } from "@prismshadow/penguin-kit";
import {
  LinkMenuRows,
  SelectionMenuRows,
  type CapturedSelection,
} from "@prismshadow/penguin-library-session/web/chat/stream-selection-menu";

import type { LinkRow } from "@prismshadow/penguin-web-plugin";
import { browserLinkRow } from "../../../plugins/browser-automation/src/web/link-row";
import type { ComposerControl } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import { ReferenceChip } from "@prismshadow/penguin-library-session/web/chat/reference-chip";
import { excerptLabel } from "../src/lib/selection-menu";
import type { ComposerReference } from "../src/lib/workspace-tree";
import { S, setActiveStrings, zh } from "../src/lib/strings";
import { S as B } from "../../../plugins/browser-automation/src/web/strings";
import { en } from "../src/lib/strings-en";

/** Toasts raised during a test (the real store would leave its dismiss timers running). */
const toasts = vi.hoisted(() => [] as string[]);

vi.mock("@prismshadow/penguin-kit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@prismshadow/penguin-kit")>();
  return {
    ...actual,
    toast: Object.assign(actual.toast, {
      success: (text: string) => {
        toasts.push(text);
      },
    }),
  };
});

/** Links handed to the built-in browser (its real call talks to the server and the dock). */
const openedInBrowser = vi.hoisted(() => [] as string[]);

vi.mock("../../../plugins/browser-automation/src/web/browser-actions", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../../plugins/browser-automation/src/web/browser-actions")
    >();
  return {
    ...actual,
    openLinkInBrowser: (url: string) => {
      openedInBrowser.push(url);
    },
  };
});

/** The clipboard entry's answer for the next write (its own behaviour is clipboard.test.ts's). */
const writeClipboard = vi.hoisted(() => vi.fn<(text: string) => Promise<boolean>>());

vi.mock("../src/lib/clipboard", () => ({ writeClipboard }));

const EXCERPT = "Run the migration first.\nThen restart the server so it picks up the new schema.";

/** A selection as the stream captures it: the text as selected (a trailing newline included). */
const SELECTION: CapturedSelection = { text: `${EXCERPT}\n`, range: {} as Range };

/** A row of the menu: a kit DropdownMenuItem, its icon then its words, and its press. */
type Row = ReactElement<{ onClick: () => void; children: ReactNode }>;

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
/** The row's words: the one span among its children. */
const label = (row: Row) =>
  (
    ([] as ReactNode[])
      .concat(row.props.children)
      .find((child) => isValidElement(child) && child.type === "span") as
      ReactElement<{ children: ReactNode }> | undefined
  )?.props.children;
/** Renders rows inside a menu root, as the panel does: kit menu items need one. */
const inMenu = (rows: ReactElement) =>
  renderToStaticMarkup(createElement(DropdownMenu, { open: true }, rows));

afterEach(() => {
  setActiveStrings(zh);
  toasts.length = 0;
  openedInBrowser.length = 0;
  writeClipboard.mockReset();
  vi.unstubAllGlobals();
});

describe("SelectionMenuRows", () => {
  it("draws Copy, then Add to conversation", () => {
    const html = inMenu(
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

  it("names the agent's Chrome tab while the agents drive the user's Chrome, and opens the link there", () => {
    const onDone = vi.fn();
    const rows = linkRows({ href: HREF, rows: browserRows("chrome"), desktopShell: false, onDone });
    expect(rows.map(label)).not.toContain(B.linkMenu.openInBuiltinBrowser);
    const row = rows.find((r) => label(r) === B.linkMenu.openInChromeTab);
    row!.props.onClick();
    expect(openedInBrowser).toEqual([HREF]);
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("follows the UI language", () => {
    setActiveStrings(en);
    const html = inMenu(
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
      addReference: (reference) => {
        staged.push(reference);
      },
      restoreMessage: () => false,
      handOver: () => ({ text: "", references: [], skills: [], tray: null }),
      sentBefore: vi.fn(),
      clearSent: () => {},
    };
    const onDone = vi.fn();
    const add = rows({ selection: SELECTION, onAddExcerpt: control.addReference, onDone }).find(
      (row) => label(row) === S.files.addToChat,
    );
    add!.props.onClick();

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

    // The chip the composer draws for it: the excerpt's start as its label (the whole excerpt is
    // the tooltip a hover mounts), the quotation mark, and no path, because an excerpt has none.
    const chip = renderToStaticMarkup(
      createElement(ReferenceChip, { reference: staged[0]!, onRemove: () => {} }),
    );
    const name = excerptLabel(EXCERPT);
    expect(name.endsWith("…")).toBe(true);
    expect(chip).toContain(`>${name}</`);
    expect(chip).toContain("lucide-quote");
    expect(chip).toContain(`aria-label="${S.files.removeReference} ${name}"`);
  });
});

describe("Copy", () => {
  it("writes the selection as it was selected, and confirms with a toast", async () => {
    writeClipboard.mockResolvedValue(true);
    const onDone = vi.fn();
    const copy = rows({ selection: SELECTION, onAddExcerpt: () => {}, onDone }).find(
      (row) => label(row) === S.common.copy,
    );
    copy!.props.onClick();

    expect(writeClipboard).toHaveBeenCalledExactlyOnceWith(SELECTION.text);
    expect(onDone).toHaveBeenCalledExactlyOnceWith(SELECTION);
    await vi.waitFor(() => expect(toasts).toEqual([S.common.copied]));
  });

  it("raises no toast when the write was refused", async () => {
    writeClipboard.mockResolvedValue(false);
    const onDone = vi.fn();
    const copy = rows({ selection: SELECTION, onAddExcerpt: () => {}, onDone }).find(
      (row) => label(row) === S.common.copy,
    );
    copy!.props.onClick();
    await writeClipboard.mock.results[0]?.value;
    await Promise.resolve();

    expect(toasts).toEqual([]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith(SELECTION);
  });
});

const HREF = "https://example.com/your-orders";

describe("LinkMenuRows", () => {
  it("draws Open in built-in browser, Open in system browser, then Copy link address", () => {
    const html = inMenu(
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
    const html = inMenu(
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
    const html = inMenu(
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

  it("opens the link in the built-in browser through the browser's own new tab", () => {
    const onDone = vi.fn();
    const row = linkRows({
      href: HREF,
      rows: browserRows("builtin"),
      desktopShell: true,
      onDone,
    }).find((r) => label(r) === B.linkMenu.openInBuiltinBrowser);
    row!.props.onClick();
    expect(openedInBrowser).toEqual([HREF]);
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("opens the link outside the app as a new window with no handle back", () => {
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    const onDone = vi.fn();
    const row = linkRows({ href: HREF, rows: browserRows(null), desktopShell: true, onDone }).find(
      (r) => label(r) === S.chat.linkMenu.openExternal,
    );
    row!.props.onClick();
    expect(open).toHaveBeenCalledExactlyOnceWith(HREF, "_blank", "noopener,noreferrer");
    expect(openedInBrowser).toEqual([]);
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("copies the address and confirms with a toast, as Copy does", async () => {
    writeClipboard.mockResolvedValue(true);
    const onDone = vi.fn();
    const row = linkRows({
      href: HREF,
      rows: browserRows("builtin"),
      desktopShell: true,
      onDone,
    }).find((r) => label(r) === S.chat.linkMenu.copyLink);
    row!.props.onClick();
    expect(writeClipboard).toHaveBeenCalledExactlyOnceWith(HREF);
    expect(onDone).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(toasts).toEqual([S.common.copied]));
  });
});
