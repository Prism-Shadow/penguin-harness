// @vitest-environment jsdom
/**
 * One first-run prompt, not two (lib/first-run-guide.ts with the models feature's
 * default-models-layer.tsx): a new Project with no model, opened on the chat page.
 *
 * - Given no plugin's guide (none declared, or its server module is not running), the model setup
 *   opens by itself, as it always has.
 * - Given a guide at work, nothing opens by itself, not even once that guide is closed; asked for
 *   (the guide's own button), the model setup opens.
 * - Given a guide that is not at work, or past the model with steps left, the model setup opens;
 *   one that is still being told is waited for first.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import type { FirstRunGuideStatus } from "@prismshadow/penguin-web-plugin";
import { DefaultModelsLayer } from "@prismshadow/penguin-library-model/web/models/default-models-layer";
import { AuthProvider } from "../src/state/auth";
import { LocaleProvider } from "../src/state/locale";
import { ProjectProvider } from "../src/state/project";
import { setFirstRunGuides } from "../src/lib/first-run-guide";
import { setRunningServerModules, setServerModuleGates } from "../src/lib/module-gate";
import { requestModelSetup } from "../src/lib/default-models-request";
import { S } from "../src/lib/strings";
import { apiError, json, stubFetch, type FakeFetch } from "./helpers/fetch";
import { mount, run, settle, unmountAll, waitFor } from "./helpers/dom";
import { SignedIn } from "./helpers/signed-in";

const PROJECT = {
  projectId: "p-new",
  name: "New",
  role: "owner",
  ownerUserId: "ada",
  createdAt: "2026-12-22T00:00:00Z",
};

let fetch: FakeFetch;

/** A plugin's guide whose word the case changes. */
function guide(start: FirstRunGuideStatus) {
  let status = start;
  const listeners = new Set<() => void>();
  return {
    status: () => status,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    say: (next: FirstRunGuideStatus) =>
      run(() => {
        status = next;
        listeners.forEach((listener) => listener());
      }),
  };
}

async function openChatPage() {
  window.localStorage.clear();
  fetch = stubFetch(({ path }) => {
    if (path === "/api/me") return json({ user: { userId: "ada", isAdmin: false }, prefs: {} });
    if (path === "/api/projects") return json({ projects: [PROJECT] });
    if (path === "/api/projects/p-new/agents") return json({ agents: [] });
    if (path === "/api/projects/p-new/models") return json({ models: [], providers: [] });
    return apiError(404, "not_found");
  });
  await mount(
    h(
      MemoryRouter,
      { initialEntries: ["/chat/new"] },
      h(
        AuthProvider,
        null,
        h(SignedIn, null, h(LocaleProvider, null, h(ProjectProvider, null, h(DefaultModelsLayer)))),
      ),
    ),
  );
  await waitFor(() => fetch.requests.some((r) => r.path === "/api/projects"));
  await settle();
}

const setupShown = () => document.body.textContent!.includes(S.defaultModels.guideTitle);

describe("the model setup beside a plugin's first-run guide", () => {
  afterEach(async () => {
    await unmountAll();
    setFirstRunGuides([]);
    setServerModuleGates(new Map());
    setRunningServerModules(null);
  });

  it("opens by itself with no guide", async () => {
    await openChatPage();
    await waitFor(setupShown);
    expect(setupShown()).toBe(true);
  });

  it("opens by itself with the guide's plugin off", async () => {
    setServerModuleGates(new Map([["GuideWebModule", ["GuideModule"]]]));
    setRunningServerModules([]);
    setFirstRunGuides([{ from: "GuideWebModule", guide: guide("active") }]);
    await openChatPage();
    await waitFor(setupShown);
    expect(setupShown()).toBe(true);
  });

  it("leaves the first word to a guide at work, and opens when asked", async () => {
    const at = guide("active");
    setFirstRunGuides([{ from: "GuideWebModule", guide: at }]);
    await openChatPage();
    await settle();
    expect(setupShown()).toBe(false);
    await at.say("idle");
    await settle();
    expect(setupShown()).toBe(false);
    await run(requestModelSetup);
    await waitFor(setupShown);
    expect(setupShown()).toBe(true);
  });

  it.each<FirstRunGuideStatus>(["idle", "open"])(
    "waits for a guide still being told, then opens when it says %s",
    async (word) => {
      const at = guide("pending");
      setFirstRunGuides([{ from: "GuideWebModule", guide: at }]);
      await openChatPage();
      await settle();
      expect(setupShown()).toBe(false);
      await at.say(word);
      await waitFor(setupShown);
      expect(setupShown()).toBe(true);
    },
  );
});
