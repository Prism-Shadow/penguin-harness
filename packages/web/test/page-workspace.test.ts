import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  closePage,
  emptyLayout,
  reorderPage,
  visitPage,
  type OpenPage,
} from "../src/lib/page-layout";

const a: OpenPage = { id: "chat:a", kind: "session", title: "A", path: "/chat/a" };
const b: OpenPage = { id: "chat:b", kind: "session", title: "B", path: "/chat/b" };
const x: OpenPage = { id: "app:x", kind: "window", title: "X", path: "/apps?app=x" };
const apps: OpenPage = { id: "catalog", kind: "catalog", title: "Apps", path: "/apps?folder=f" };
const models: OpenPage = { id: "app:models", kind: "system", title: "Models", path: "/models" };
const y: OpenPage = { id: "app:y", kind: "window", title: "Y", path: "/apps?app=y" };

describe("the open pages in a browser window", () => {
  it("opens each global destination alone after leaving a Session dock", () => {
    const open = visitPage(visitPage(emptyLayout, a), x);
    const dock = { ...open, visible: [a.id, x.id], focus: x.id };
    for (const page of [a, x, y, b]) {
      const next = visitPage(dock, page);
      expect(next.visible).toEqual([page.id]);
      expect(next.focus).toBe(page.id);
      expect(visitPage(next, page)).toBe(next);
    }
    const switched = visitPage(visitPage(dock, y), x);
    expect(switched.pages).toMatchObject([a, x, y]);
    expect(switched.visible).toEqual([x.id]);
  });
  it("shows a page that had the focus before it was in sight", () => {
    // Full screen from App Center: the app's window takes the keyboard first.
    const state = visitPage(visitPage(emptyLayout, x), apps);
    expect(visitPage({ ...state, focus: x.id }, x).visible).toEqual([x.id]);
  });
  it("reorders open pages without changing the visible one", () => {
    const state = visitPage(visitPage(emptyLayout, a), b);
    const next = reorderPage(state, b.id, a.id);
    expect(next.pages).toMatchObject([b, a]);
    expect(next.visible).toEqual([b.id]);
    expect(reorderPage(state, a.id, b.id, true).pages).toMatchObject([b, a]);
  });
  it("closing the active page chooses a visible neighbor and excludes minimized pages", () => {
    let state = visitPage(visitPage(visitPage(emptyLayout, a), x), y);
    state = closePage({ ...state, minimized: [x.id] }, y.id);
    expect(state.focus).toBe(a.id);
    expect(state.visible).toEqual([a.id]);
    expect(closePage(closePage(state, x.id), a.id)).toEqual(emptyLayout);
  });
  const visits = (...pages: OpenPage[]) => pages.reduce(visitPage, emptyLayout);
  it("closing an app returns to the page it was opened from, not to the app beside it", () => {
    expect(closePage(visits(apps, models), models.id).focus).toBe(apps.id);
    expect(closePage(visits(apps, x, apps, models), models.id).focus).toBe(apps.id);
    expect(closePage(visits(apps, models, apps, x), x.id).focus).toBe(apps.id);
    expect(closePage(visits(a, x, b, y), y.id).focus).toBe(b.id);
    // Reached again from a conversation or App Center it returns there; from another app it keeps
    // the page it had.
    expect(closePage(visits(apps, models, b, models), models.id).focus).toBe(b.id);
    expect(closePage(visits(apps, models, b, x, models), models.id).focus).toBe(apps.id);
    expect(closePage(visits(b, models, apps, models), models.id).focus).toBe(apps.id);
  });
  it("closing an app whose opener is closed, too, shows a neighbor", () => {
    const state = closePage(visits(a, b, x), b.id);
    expect(closePage(state, x.id).focus).toBe(a.id);
  });
  it("updates an app's inner address and title without reopening it", () => {
    const state = visitPage(visitPage(emptyLayout, a), x);
    const moved = { ...x, title: "Report", path: "/apps?app=x&at=detail" };
    const next = visitPage(state, moved);
    expect(next.pages).toMatchObject([a, moved]);
    expect(next.visible).toEqual([x.id]);
  });
});

describe("the page workspace context module", () => {
  // A second evaluation of the module mints a second context, and a consumer holding the first
  // reads null under a mounted provider. The dev server evaluates a module again when anything
  // it imports at runtime is edited, so this one may import only react.
  it("imports nothing at runtime but react", () => {
    const source = readFileSync(
      new URL("../src/lib/page-workspace-context.ts", import.meta.url),
      "utf8",
    );
    const runtime = [...source.matchAll(/^(?:import|export)\s(?!type\s)[^;]*?from\s+"([^"]+)"/gm)];
    expect(runtime.map((match) => match[1])).toEqual(["react"]);
    expect(source).not.toMatch(/\bimport\s*\(|^import\s+"/m);
  });
});
