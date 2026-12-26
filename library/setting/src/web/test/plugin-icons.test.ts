/**
 * A plugin in Settings wears the market's icon (packages/web/test/one-icon.test.ts has the rule):
 * its drawing when it is ours, whether the library lists it or only its settings group names it;
 * another's own picture; and the default app icon when it carries none. Never a drawing of the
 * settings rail's.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PluginItem } from "@prismshadow/penguin-library-plugin/types";
import type { SettingsSectionCode } from "@prismshadow/penguin-web-plugin";
import type { PluginPage } from "../lib/plugin-pages";
import { PluginPageIcon } from "../plugin-page";
import { RowMedia } from "../settings-kit";

const LINE = { url: "/api/plugins/x/icon?rev=1", tint: true };
const COLOR = { url: "/api/plugins/x/color-icon?rev=1", tint: false };

const page = (name: string, more: Partial<PluginPage<SettingsSectionCode>> = {}) => ({
  key: `plugin:${name}` as const,
  package: name,
  title: name,
  personal: [],
  server: [],
  groups: [],
  ...more,
});
const drawn = (plugin: PluginPage<SettingsSectionCode>, size = 20) =>
  renderToStaticMarkup(createElement(PluginPageIcon, { page: plugin, size }));
const listed = (name: string, icons: Partial<PluginItem>) => ({
  library: { name, package: name, ...icons } as PluginItem,
});

describe("a plugin's icon in Settings", () => {
  it("is our drawing, listed by the library or not", () => {
    const goal = "@penguinharness/goal";
    expect(drawn(page(goal, listed(goal, { icon: LINE })))).toMatch(/--goal\.svg/);
    const sandbox = "@penguinharness/sandbox-seatbelt";
    expect(drawn(page(sandbox, { icon: LINE }))).toMatch(/--sandbox-seatbelt\.svg/);
  });

  it("is another plugin's own picture, else the default app icon", () => {
    const notes = "@acme/notes";
    expect(drawn(page(notes, listed(notes, { icon: LINE, colorIcon: COLOR })))).toContain(
      COLOR.url,
    );
    expect(drawn(page(notes))).toMatch(/default\.svg/);
  });

  it("stands on a row's card with no tile behind it", () => {
    const media = createElement(PluginPageIcon, {
      page: page("@penguinharness/goal"),
      size: "fill",
    });
    const row = renderToStaticMarkup(createElement(RowMedia, { media }));
    expect(row).toMatch(/data-slot="item-media"[^>]*class="[^"]*\bbg-transparent\b/);
  });
});
