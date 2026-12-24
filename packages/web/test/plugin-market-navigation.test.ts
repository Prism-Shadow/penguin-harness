// @vitest-environment jsdom
/**
 * Given an installed plugin's detail in the market, when Open takes the user to its
 * workbench or to a new chat, the detail must leave the destination unobstructed.
 * Back restores the detail and dismissing it returns to the original list.
 */
import { createElement as h } from "react";
import { Route, Routes } from "react-router";
import { afterEach, expect, it } from "vitest";
import { PluginsPage } from "@prismshadow/penguin-library-plugin/web/plugins-page";
import * as dock from "@prismshadow/penguin-library-session/web/dock";
import { PageArea } from "@prismshadow/penguin-library-workspace/web/page-workspace";
import { PageWorkspace } from "../src/lib/page-workspace";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import {
  AGENT_ID,
  agentServer,
  buttonIn,
  mountAgentApp,
  topDialog,
  whereIs,
} from "./helpers/agent-app";
import { CHART, CHARTS } from "./helpers/agent-plugins";
import { click, dialogs, pressScrim, run, unmountAll, waitFor } from "./helpers/dom";
import { SYSTEM_APP_PAGES } from "./helpers/system-app-pages";

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
  setActiveStrings(zh);
});

it.each([
  {
    destination: "workbench",
    path: `/apps?app=${AGENT_ID}%2Fboard`,
    workbenches: CHARTS.workbenches!,
  },
  { destination: "chat", path: "/chat/new", workbenches: [] },
])(
  "leaves no market dialog over the $destination and restores it on Back",
  async ({ path, workbenches }) => {
    setActiveStrings(en);
    agentServer(undefined, {
      library: [{ ...CHARTS, hooks: [], mcpServers: [], workbenches }],
      parts: {
        skills: [CHART],
        receipts: workbenches.map((item) => ({ ...item, plugin: CHARTS.name })),
      },
    });

    // The workspace keeps the market mounted at its own address after navigation.
    const area = h(PageArea, {
      layers: null,
      renderRoute: (location) =>
        h(
          Routes,
          { location },
          h(Route, { path: "/plugins", element: h(PluginsPage) }),
          h(Route, { path: "*", element: h("p", null, "Destination") }),
        ),
    });
    const router = await mountAgentApp(h(PageWorkspace, { dock }, area), {
      route: "*",
      at: "/plugins",
      pages: SYSTEM_APP_PAGES,
    });
    await waitFor(() => !!document.querySelector('[data-market-action="open"]'));
    await click(document.querySelector('[data-plugin="charts"] [data-store-open]')!);
    await click(buttonIn(topDialog(), `${en.plugins.openApp} charts`));
    expect(whereIs(router)).toBe(path);
    expect(dialogs()).toHaveLength(0);

    await run(() => router.navigate(-1));
    expect(topDialog().getAttribute("aria-label")).toBe("Charts");
    await pressScrim();
    expect(whereIs(router)).toBe("/plugins");
    expect(dialogs()).toHaveLength(0);
  },
);
