/** @vitest-environment jsdom */
import { createElement as h } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { WorkbenchAppPage } from "@prismshadow/penguin-library-workbench/web/workbenches/workbench-app-page";
import { addedPaletteActions } from "../src/lib/palette-actions";
import { commandHandlerCount } from "../src/lib/shortcuts/dispatcher";
import { json, stubFetch } from "./helpers/fetch";
import { mount, unmountAll } from "./helpers/dom";

afterEach(async () => {
  await unmountAll();
  expect(commandHandlerCount("palette.toggle")).toBe(0);
  expect(addedPaletteActions()).toEqual([]);
  vi.unstubAllGlobals();
});

it("registers a full-page exit with the root palette, never a second toggle handler", async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  stubFetch(({ path }) =>
    path === "/api/me"
      ? json({ user: null })
      : path === "/api/version"
        ? // The app root's ReportEnvironmentSync reads the version report for the OS line
          // (and the sidebar footer for the version): an empty 200 would crash `osName`
          // on the missing runtime, so answer the real shape.
          json({
            version: "0.2.18",
            describe: "v0.2.18",
            channel: "release",
            buildDate: "2026-10-30",
            commit: null,
            branch: null,
            dirty: null,
            runtime: { node: "24.20.0", platform: "darwin", arch: "arm64" },
            harness: null,
          })
        : path.endsWith("/workbenches")
          ? json({ workbenches: [] })
          : json({}),
  );
  function Root() {
    return h(
      MemoryRouter,
      { initialEntries: ["/app/p/a/board"] },
      h(
        Routes,
        null,
        h(Route, { path: "/app/:projectId/:agentId/:workbenchId", element: h(WorkbenchAppPage) }),
      ),
    );
  }
  await mount(h(App, { Root }));
  expect(commandHandlerCount("palette.toggle")).toBe(1);
  expect(addedPaletteActions().map((a) => a.id)).toEqual(["exit-full-page"]);
});
