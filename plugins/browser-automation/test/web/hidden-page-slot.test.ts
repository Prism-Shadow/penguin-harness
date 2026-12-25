/** @vitest-environment jsdom */
/**
 * The built-in browser's page is laid over its panel from outside the conversation, so hiding the
 * conversation does not hide it.
 *
 * - Given the panel on screen, when the app hides the conversation (another page takes its place),
 *   then the browser's page leaves the slot, and it comes back with the conversation.
 */
import { Activity, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BuiltinBrowserStatus } from "@prismshadow/penguin-server/api";
// The browser reaches the app's own helpers through the plugin face; this hands them over.
import "@prismshadow/penguin-web/test/plugin-host";
import { BuiltinBrowserPanel } from "../../src/web/browser-panel";
import { dispatchBrowser } from "../../src/web/browser-store";
import { hasVisibleSlot } from "../../src/web/slot-registry";
import { LocaleProvider } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

/** A conversation as the page area holds it (packages/web/src/lib/page-slot.tsx). */
const Page = ({ shown }: { shown: boolean }) =>
  h(LocaleProvider, {
    children: h(Activity, {
      mode: shown ? "visible" : "hidden",
      children: h(BuiltinBrowserPanel, { active: true }),
    }),
  });

describe("the built-in browser's page", () => {
  beforeEach(() => {
    // A window that can host the built-in browser (the desktop shell defines `<webview>`, a
    // name no page may register), and a server that drives it.
    const get = customElements.get.bind(customElements);
    vi.spyOn(customElements, "get").mockImplementation((name) =>
      name === "webview" ? HTMLElement : get(name),
    );
    dispatchBrowser({ type: "supported", supported: true });
    const status: BuiltinBrowserStatus = {
      available: true,
      backend: "builtin",
      backends: [{ backend: "builtin", available: true }],
      tabs: [],
      activeTabId: null,
    };
    dispatchBrowser({ type: "status", status });
  });
  afterEach(async () => {
    await unmountAll();
    dispatchBrowser({ type: "supported", supported: false });
    vi.restoreAllMocks();
  });

  it("leaves its slot while its conversation is hidden, and comes back with it", async () => {
    const page = await mount(h(Page, { shown: true }));
    expect(hasVisibleSlot()).toBe(true);

    await page.rerender(h(Page, { shown: false }));
    expect(hasVisibleSlot()).toBe(false);

    await page.rerender(h(Page, { shown: true }));
    expect(hasVisibleSlot()).toBe(true);
  });
});
