/**
 * DockTabs (src/components/navigation/dock-tabs/dock-tabs.tsx): a dock's tab strip — a tab list
 * on the underline hook, whose pills hold a select button and a sibling ×, and an app's speaker
 * between them while the app sounds or is muted.
 */
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { DockTabs } from "../src/components/navigation/dock-tabs/dock-tabs";
import type { DockTabItem } from "../src/components/navigation/dock-tabs/dock-tabs";
import { renderStatic } from "../src/testing";

const TABS: DockTabItem[] = [
  { key: "workspace", label: "Files", glyph: "F", closeLabel: "Close tab" },
  {
    key: "trace",
    label: "Trace",
    title: "Trace — this conversation",
    glyph: "T",
    badge: true,
    closeLabel: "Close panel",
    closeShortcut: "Ctrl+W",
  },
];

const render = (active: string | null = "workspace") =>
  renderStatic(
    createElement(DockTabs, { tabs: TABS, active, onSelect: () => {}, onClose: () => {} }),
  );

describe("DockTabs", () => {
  it("is a tab list on the underline hook, with exactly the shown tab selected", () => {
    const html = render();
    expect(html).toMatch(
      /^<div role="tablist" data-testid="dock-tab-strip" class="ui-underline-nav /,
    );
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html).toContain('data-tab-id="workspace" data-active="true"');
    expect(render(null)).not.toContain('aria-selected="true"');
  });

  it("keeps the × a sibling of the select button, never nested in it", () => {
    const html = render();
    expect(html).not.toMatch(/<button[^>]*>(?:(?!<\/button>).)*<button/);
    expect(html.match(/data-testid="dock-tab-close"/g)).toHaveLength(2);
  });

  it("names each × after its tab, with the shortcut in the tooltip only", () => {
    const html = render();
    expect(html).toContain('aria-label="Close tab: Files"');
    expect(html).toContain('aria-label="Close panel: Trace"');
    expect(html).toContain('data-tooltip="Close panel (Ctrl+W)"');
    expect(html).toContain('data-tooltip="Trace — this conversation"');
  });

  it("wears an app's speaker between the name and the ×, a sibling of both", () => {
    const html = renderStatic(
      createElement(DockTabs, {
        tabs: [{ ...TABS[0]!, audio: { state: "muted", label: "Unmute app", onToggle: () => {} } }],
        active: "workspace",
        onSelect: () => {},
        onClose: () => {},
      }),
    );
    const speaker = html.indexOf('aria-label="Unmute app"');
    expect(speaker).toBeGreaterThan(html.indexOf("Files"));
    expect(speaker).toBeLessThan(html.indexOf('data-testid="dock-tab-close"'));
    expect(html).toContain('data-audio="muted"');
    expect(html).not.toMatch(/<button[^>]*>(?:(?!<\/button>).)*<button/);
    expect(render()).not.toContain("data-audio");
  });

  it("marks a tab's badge with one attention dot", () => {
    const html = render();
    expect(html.match(/bg-tone-attention-emphasis/g)).toHaveLength(1);
  });
});
