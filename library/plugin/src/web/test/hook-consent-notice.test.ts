// @vitest-environment jsdom
/**
 * The line over the composer while a change to the Agent's hooks waits for the user, and the
 * dialog behind it.
 *
 * - The dialog shows the change in full, and Accept sends the hashes of exactly what it shows,
 *   also when another version took the proposal's place while it was open.
 * - Put away, the line stays away while the same proposals wait.
 * - An Agent with nothing waiting, and a server that knows no hook consent, show no line.
 */
import { createElement as h } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { HookConsentView, HookProposalItem } from "@prismshadow/penguin-library-plugin/types";
import { HookConsentNotice } from "@prismshadow/penguin-library-plugin/web/hook-consent/hook-consent-notice";
import { hookConsentEvents } from "@prismshadow/penguin-library-plugin/web/hook-consent/store";
import { LocaleProvider, S } from "@prismshadow/penguin-web/internal";
import {
  button,
  click,
  dialogs,
  mount,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const TARGET = { projectId: "p1", agentId: "helper", machineId: null };
const BASE = "/api/projects/p1/agents/helper/hook-consent";

const proposal = (id: string, script: string): HookProposalItem => ({
  id,
  package: "tone",
  kind: "change",
  says: { title: "A kinder tone", why: "You asked for it twice." },
  found: false,
  hash: `hash of ${id}`,
  baseHash: "hash of the old one",
  runs: { stop: false, preToolUse: false, userPrompt: true },
  touches: ["network"],
  files: [{ path: "say.mjs", before: "say('old')", after: script }],
  settings: [],
  status: "pending",
  createdAt: "2026-12-27T10:00:00.000Z",
});
const view = (...proposals: HookProposalItem[]): HookConsentView => ({
  guarded: true,
  proposals,
  packages: [],
});

const notice = () => mount(h(LocaleProvider, null, h(HookConsentNotice, TARGET)));
const changed = () =>
  hookConsentEvents.event(
    { type: "hook_consent_changed", projectId: "p1", agentId: "helper" },
    null,
  );

describe("a hook change that waits, over the composer", () => {
  afterEach(unmountAll);

  it("is shown in full, and accepted as shown even if another version came meanwhile", async () => {
    const server = stubFetch(() => json(view(proposal("first", "say('kind')"))));
    const { container } = await notice();
    await waitFor(() => container.textContent!.includes("A kinder tone"));
    await click(button(S.hookConsent.review));
    const shown = () => dialogs()[0]!.textContent!;
    expect(shown()).toContain("You asked for it twice.");
    expect(shown()).toContain("say('kind')");
    expect(shown()).toContain(S.hookConsent.touches.network);

    server.answer(() => json(view(proposal("second", "say('something else')"))));
    changed();
    await waitFor(() => server.requests.length > 1);
    expect(shown()).toContain("say('kind')");
    server.answer(() => json(view()));
    await click(button(S.hookConsent.accept));

    await waitFor(() => server.requests.some((r) => r.method === "POST"));
    const [sent] = server.requests.filter((r) => r.method === "POST");
    expect(sent).toMatchObject({
      path: `${BASE}/proposals/first/accept`,
      body: { hash: "hash of first", baseHash: "hash of the old one" },
    });
    await waitFor(() => dialogs().length === 0);
    expect(container.textContent).toBe("");
  });

  it("can be put away, and stays away for that proposal", async () => {
    stubFetch(() => json(view(proposal("put-away", "say('kind')"))));
    const { container } = await notice();
    await waitFor(() => container.textContent !== "");
    await click(button(S.hookConsent.later));
    expect(container.textContent).toBe("");
    await unmountAll();
    const again = await notice();
    await waitFor(() => true);
    expect(again.container.textContent).toBe("");
  });

  it("is not there when nothing waits or the server knows no hook consent", async () => {
    const server = stubFetch(() => json(view({ ...proposal("old", ""), status: "declined" })));
    const { container } = await notice();
    await waitFor(() => server.requests.length > 0);
    expect(container.textContent).toBe("");
    await unmountAll();
    stubFetch();
    expect((await notice()).container.textContent).toBe("");
  });
});
