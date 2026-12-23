// @vitest-environment jsdom
/**
 * The pinned sidebar's width as the reader drags its edge (lib/sidebar-width.ts, through the kit's
 * `SidebarResizeHandle` in the app layout): kept in this browser, so it survives a reload; folded
 * to the rail and back, the sidebar returns at it; and the phone's sheet has no edge to drag. The
 * app window is the real layout on the fake server, without a desktop bridge. jsdom lays nothing
 * out, so the column starts at the window's left edge and the pointer's x is the width a drag
 * asks for. The width is the `--sidebar-width` the kit's provider carries.
 *
 * - Given the sidebar's edge dragged, the width is kept, and a reload opens the sidebar at it.
 * - Given a double click on the edge, the kept width is dropped, and a reload opens the sidebar
 *   at the app's own width.
 * - Given a kept width that does not read as a width, the sidebar opens at the app's width.
 * - Given the sidebar folded to the rail and unfolded, it is back at the dragged width; the rail
 *   has no edge to drag.
 * - Given the phone's sheet, the sidebar in it has no edge to drag.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { SIDEBAR_WIDTH_KEY } from "../src/lib/sidebar-width";
import { mountAppWindow } from "./helpers/app-window";
import { click, run, unmountAll, waitFor } from "./helpers/dom";

const named = (name: string) => [...document.querySelectorAll(`[aria-label="${name}"]`)];
const edges = () => named(en.nav.resizeSidebar);
const wrapper = () => document.querySelector<HTMLElement>('[data-slot="sidebar-wrapper"]')!;
/** The pinned column's width: the px the reader dragged it to, or "default" for the app's own. */
const drawn = () => {
  const width = wrapper().style.getPropertyValue("--sidebar-width");
  return width.startsWith("max(20rem,") ? "default" : width;
};

/** A pointer event at `x` (jsdom may lack `PointerEvent`). */
function pointer(type: string, x: number): Event {
  const Ctor = (globalThis as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent;
  return new Ctor(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 300 });
}

/** A drag on the sidebar's edge to `x`, released there (the edge captures the pointer). */
async function dragEdgeTo(x: number) {
  const edge = edges()[0]!;
  Object.assign(edge, { setPointerCapture: () => undefined });
  await run(() => edge.dispatchEvent(pointer("pointerdown", 0)));
  await run(() => edge.dispatchEvent(pointer("pointermove", x)));
  await run(() => edge.dispatchEvent(pointer("pointerup", x)));
}

/** Opens the app window, or opens it again as a reload does: what is kept in the browser stays. */
async function load() {
  await unmountAll();
  await mountAppWindow();
  await waitFor(() => named(en.nav.collapseSidebar).length > 0);
}

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(async () => {
  await unmountAll();
  localStorage.clear();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
});

describe("the sidebar's width", () => {
  it("is kept once dragged, and a reload opens the sidebar at it", async () => {
    await load();
    expect(drawn()).toBe("default");
    await dragEdgeTo(340);
    expect(drawn()).toBe("340px");
    expect(localStorage.getItem(SIDEBAR_WIDTH_KEY)).toBe("340");

    await load();
    expect(drawn()).toBe("340px");
  });

  it("goes back to the theme's on a double click, and stays there after a reload", async () => {
    await load();
    await dragEdgeTo(340);
    await run(() => edges()[0]!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(drawn()).toBe("default");

    await load();
    expect(drawn()).toBe("default");
    expect(localStorage.getItem(SIDEBAR_WIDTH_KEY)).toBeNull();
  });

  it("opens at the theme's when what is kept does not read as a width", async () => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, "wide");
    await load();
    expect(drawn()).toBe("default");
  });

  it("comes back with the sidebar unfolded from the rail, which has no edge of its own", async () => {
    await load();
    await dragEdgeTo(360);
    await click(named(en.nav.collapseSidebar)[0]!);
    // The edge stays in the page, and the shell's stylesheet takes it away (jsdom reads none).
    expect(document.querySelector<HTMLElement>(".ui-shell")!.dataset.sidebar).toBe("collapsed");
    // jsdom's own URL is none that `fs` takes, so the file is named by its path.
    expect(readFileSync(join(import.meta.dirname, "../src/window-chrome.css"), "utf8")).toMatch(
      /\.ui-shell\[data-sidebar="collapsed"\] \.pk-sidebar-resize-handle \{\s*display: none;/,
    );

    await click(named(en.nav.expandSidebar)[0]!);
    expect(drawn()).toBe("360px");
    expect(edges()).toHaveLength(1);
  });

  it("is not draggable on the phone's sheet", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    await unmountAll();
    await mountAppWindow();
    // The phone's top bar, at the head of the main column, opens the sheet.
    const opener = () =>
      document.querySelector<HTMLElement>(
        `[data-slot="app-shell-header"] button[aria-label="${en.chat.sessionList}"]`,
      );
    await waitFor(() => opener() !== null);
    await click(opener()!);
    // The sheet: the kit Sidebar's phone form, holding the sidebar's column.
    await waitFor(() => document.querySelector('[data-slot="sidebar"][data-mobile] nav') !== null);
    expect(edges()).toEqual([]);
  });
});
