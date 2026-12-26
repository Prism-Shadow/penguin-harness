// @vitest-environment jsdom
/**
 * The ground of an app that fills the window (workbenches/full-page.tsx): over the reader's
 * wallpaper the quiet text of what stands on it ("this app has no page") is drawn stronger, as it
 * is inside an app's own page; on the plain canvas it stays the theme's.
 */
import type { CSSProperties } from "react";
import { createElement as h } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { FullPage } from "../workbenches/full-page";

let wallpaper: CSSProperties | null = null;
vi.mock("@prismshadow/penguin-web/internal", async (original) => ({
  ...(await original<object>()),
  useWallpaper: () => wallpaper,
}));

afterEach(unmountAll);

const ground = () => document.querySelector<HTMLElement>("[data-wallpaper-surface]")!;

it("draws quiet text stronger over a wallpaper, and only there", async () => {
  await mount(h(FullPage, null, "text"));
  expect(ground().style.getPropertyValue("--muted-foreground")).toBe("");
  await unmountAll();
  wallpaper = { opacity: 0.25 };
  await mount(h(FullPage, null, "text"));
  expect(document.querySelector("[data-wallpaper-layer]")).not.toBeNull();
  expect(ground().style.getPropertyValue("--muted-foreground")).toBe(
    "color-mix(in srgb, var(--ui-fg) 80%, var(--ui-fg-muted))",
  );
});
