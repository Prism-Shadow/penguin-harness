// @vitest-environment jsdom
/**
 * Where the offer of a plugin stands (plugin-offer.tsx, chat-input.tsx), on the new-chat page
 * against the draft world's server.
 *
 * - An Agent made before the plugin is offered it above the text box; it gives way while goal mode
 *   is on, and comes back.
 * - With no default model the page asks for one instead, and offers no plugin beside it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModelsResponse } from "@prismshadow/penguin-server/api";
import { S, setPluginOffers } from "@prismshadow/penguin-web/internal";
import {
  button,
  click,
  hasButton,
  settle,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { MODELS, draftWorld, mountDraft } from "@prismshadow/penguin-web/test-helpers/draft-world";
import { json } from "@prismshadow/penguin-web/test-helpers/fetch";
import type { FetchRequest } from "@prismshadow/penguin-web/test-helpers/fetch";

vi.mock("@prismshadow/penguin-web/test/socket-stand-in", async (importActual) => {
  const actual =
    await importActual<typeof import("@prismshadow/penguin-web/test/socket-stand-in")>();
  const { socketWorld } = await import("@prismshadow/penguin-web/test-helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

/** The Project's models with no default among them. */
const NO_DEFAULT = { ...MODELS, defaultModel: undefined } as unknown as ModelsResponse;

const PROMISE = "Replies can show charts.";
const offered = () => document.body.textContent?.includes(PROMISE) ?? false;

/** The Agent's plugin lists: it lacks the plugin its Project got after it was made. */
const oldAgent = (request: FetchRequest) =>
  request.path.endsWith("/agents/helper/plugins")
    ? json({
        skills: [],
        hooks: [],
        mcpServers: [],
        workbenches: [],
        modules: [
          {
            plugin: "charts",
            package: "@acme/charts",
            builtin: true,
            state: "running",
            listed: true,
          },
        ],
        newerPlugins: ["charts"],
      })
    : undefined;

beforeEach(() =>
  setPluginOffers([
    {
      order: 10,
      plugin: "charts",
      skill: "charts",
      words: { title: () => "Charts", promise: (lang) => (lang === "en" ? PROMISE : "?") },
      from: "ChartsWebModule",
    },
  ]),
);
afterEach(async () => {
  await unmountAll();
  setPluginOffers([]);
  localStorage.clear();
  sessionStorage.clear();
});

/** Picks Goal mode in the "+" menu, which turns it on or off. */
async function toggleGoal() {
  await click(button(S.chat.plusMenu));
  const row = [...document.querySelectorAll("button")].find((b) =>
    b.textContent?.startsWith(S.chat.goalMode),
  );
  await click(row!);
}

describe("the offer above the text box", () => {
  it("gives way to goal mode, and comes back when it is off", async () => {
    draftWorld({ extra: oldAgent });
    await mountDraft();
    await waitFor(offered, 40);
    expect(offered()).toBe(true);

    await toggleGoal();
    expect(offered()).toBe(false);
    await toggleGoal();
    expect(offered()).toBe(true);
  });

  it("is not made while the page asks for a default model", async () => {
    const world = draftWorld({ extra: oldAgent, models: NO_DEFAULT });
    await mountDraft();
    await waitFor(() => hasButton(S.chat.plusMenu), 40);
    await settle();
    await settle();
    expect(offered()).toBe(false);
    expect(world.installs()).toEqual([]);
  });
});
