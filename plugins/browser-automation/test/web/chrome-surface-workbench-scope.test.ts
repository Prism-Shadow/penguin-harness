/** @vitest-environment jsdom */
/**
 * Opening tabs from a remote Session's Chrome workbench.
 *
 * - Given Chrome is connected, no tab is open, and another conversation is focused, when the
 *   workbench's New tab button is pressed, the server is asked to open a tab in the workbench's
 *   Project, Session, and machine.
 * - Given the same workbench, when an address is entered with no tab open, the server is asked to
 *   open a tab at that address in the workbench's Project, Session, and machine.
 */
import { createElement } from "react";
import { afterEach, expect, it } from "vitest";
import type {
  BrowserBackendInfo,
  BuiltinBrowserStatus,
  BuiltinBrowserTab,
} from "@prismshadow/penguin-server/api";
// The browser reaches the app's own helpers through the plugin face; this hands them over.
import "@prismshadow/penguin-web/test/plugin-host";
import { BuiltinBrowserPanel } from "../../src/web/browser-panel";
import { dispatchBrowser } from "../../src/web/browser-store";
import { click, mount, run, type, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { json, stubFetch, type FakeFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const scope = {
  projectId: "remote-project",
  machineId: "remote-machine",
  agentId: "remote-agent",
  sessionId: "remote-session",
};

const CHROME: BrowserBackendInfo = {
  backend: "chrome",
  available: true,
  extension: {
    id: "ext-1",
    name: "Chrome 130",
    version: "0.2.22",
    connected: true,
    lastSeenAt: "2026-12-14T00:00:00.000Z",
  },
};

const STATUS: BuiltinBrowserStatus = {
  available: true,
  backend: "chrome",
  backends: [CHROME],
  tabs: [],
  activeTabId: null,
};

const openedTab: BuiltinBrowserTab = {
  id: 1,
  title: "",
  url: "about:blank",
  loading: true,
  canGoBack: false,
  canGoForward: false,
};

async function showWorkbench(): Promise<{ container: HTMLElement; fetched: FakeFetch }> {
  const fetched = stubFetch((request) =>
    request.method === "POST" && request.path === "/api/builtin-browser/tabs"
      ? json({ tab: openedTab })
      : new Response(null, { status: 204 }),
  );
  dispatchBrowser({ type: "status", status: STATUS });
  dispatchBrowser({ type: "scope", scope: "focused-session", projectId: "focused-project" });
  const rendered = await mount(createElement(BuiltinBrowserPanel, { active: true, scope }));
  return { container: rendered.container, fetched };
}

afterEach(async () => {
  await unmountAll();
  dispatchBrowser({ type: "supported", supported: false });
});

it("opens the New tab button's page in the workbench's Project, Session, and machine", async () => {
  const { container, fetched } = await showWorkbench();
  const button = container.querySelector<HTMLButtonElement>(
    '[data-testid="builtin-browser-new-tab"]',
  );
  expect(button).not.toBeNull();
  await click(button!);
  expect(fetched.requests).toHaveLength(1);
  expect(fetched.requests[0]).toMatchObject({
    method: "POST",
    machine: null,
    path: "/api/builtin-browser/tabs",
    body: {
      activate: true,
      projectId: "remote-project",
      sessionId: "remote-session",
      machineId: "remote-machine",
    },
  });
});

it("opens an address entered in the workbench in that Project, Session, and machine", async () => {
  const { container, fetched } = await showWorkbench();
  const address = container.querySelector<HTMLInputElement>(
    '[data-testid="builtin-browser-address"]',
  );
  expect(address).not.toBeNull();
  await type(address!, "https://example.test/remote");
  await run(() =>
    address!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    ),
  );
  expect(fetched.requests).toHaveLength(1);
  expect(fetched.requests[0]).toMatchObject({
    method: "POST",
    machine: null,
    path: "/api/builtin-browser/tabs",
    body: {
      activate: true,
      projectId: "remote-project",
      sessionId: "remote-session",
      machineId: "remote-machine",
      url: "https://example.test/remote",
    },
  });
});
