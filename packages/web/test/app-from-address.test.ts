/** @vitest-environment jsdom */
/**
 * An address that names an app of the App Center (a link, a reload, an old `/benchmark` one).
 *
 * - The app starts, also when React leaves out the effects that have a list of dependencies in the
 *   commit that brings the list of apps. React 19.2.7 did so in a browser where a draft of the page
 *   was thrown away and drawn again: the App Center was there, and the app was not. That can't be
 *   brought about here at will, so the test leaves those effects out itself.
 * - It starts once: closed while the address still names it, it stays closed.
 */
import { createElement as h, type DependencyList, type EffectCallback } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { AppCenterShortcut } from "@prismshadow/penguin-server/api";
import { AppCenterPage } from "@prismshadow/penguin-library-workbench/web/app-center/app-center-page";
import { closeApp, useRunningAppRecords } from "../src/lib/running-apps";
import { setActiveStrings } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ThemeProvider } from "../src/state/theme";
import { AGENT_ID, PROJECT_ID, agentServer, mountAgentApp } from "./helpers/agent-app";
import { run, settle, unmountAll, waitFor } from "./helpers/dom";

const lost = vi.hoisted(() => ({ on: false }));
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  const useLayoutEffect = (effect: EffectCallback, deps?: DependencyList) =>
    react.useLayoutEffect(() => (lost.on && deps?.length ? undefined : effect()), deps);
  return { ...react, useLayoutEffect, default: { ...react, useLayoutEffect } };
});

const APP = `${AGENT_ID}/reports`;
const SHORTCUT: AppCenterShortcut = {
  agentId: AGENT_ID,
  agentName: AGENT_ID,
  workbenchId: "reports",
  title: "Reports",
  path: `/app/${PROJECT_ID}/${AGENT_ID}/reports`,
  build: "ready",
};

let running: string[];
function Running() {
  running = useRunningAppRecords().map(({ key }) => key);
  return null;
}

const arrive = async () => {
  agentServer(undefined, { apps: [SHORTCUT] });
  await mountAgentApp(h(ThemeProvider, null, h(Running), h(AppCenterPage)), {
    route: "/apps",
    at: `/apps?app=${encodeURIComponent(APP)}`,
  });
  await waitFor(() => document.querySelector(`li[data-app="${APP}"]`) !== null);
  await settle();
};

beforeAll(() => setActiveStrings(en));
beforeEach(() => {
  running = [];
});
afterEach(async () => {
  lost.on = false;
  await run(() => closeApp(APP));
  await unmountAll();
});

it("starts the app the address names when React leaves out the effects with dependencies", async () => {
  lost.on = true;
  await arrive();
  expect(running).toEqual([APP]);
});

it("starts it once: closed while the address still names it, it stays closed", async () => {
  await arrive();
  expect(running).toEqual([APP]);
  await run(() => closeApp(APP));
  await settle();
  expect(running).toEqual([]);
});
