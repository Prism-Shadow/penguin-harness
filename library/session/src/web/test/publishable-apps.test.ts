/**
 * Which apps "Publish App" offers.
 *
 * - Given an app written by hand and one an agent built as a plugin linked from its own
 *   directory, both are offered.
 * - Given an app that came with a downloaded plugin, it is published already and not offered.
 */
import { expect, it } from "vitest";
import type { AppCenterShortcut } from "@prismshadow/penguin-library-workbench";
import { publishableApps } from "@prismshadow/penguin-library-session/web/chat/publishable-apps";

const app = (workbenchId: string, origin: Partial<AppCenterShortcut>): AppCenterShortcut => ({
  agentId: "default_agent",
  agentName: "General Agent",
  workbenchId,
  title: workbenchId,
  path: `/app/p1/default_agent/${workbenchId}`,
  build: "ready",
  ...origin,
});

it("offers what was written here, linked plugins included, and nothing the market already has", () => {
  const offered = publishableApps([
    app("handmade", {}),
    app("built", { plugin: "expense-log", pluginLinked: true }),
    app("slides", { plugin: "use-bento-slides" }),
  ]);
  expect(offered.map((a) => a.workbenchId)).toEqual(["handmade", "built"]);
});
