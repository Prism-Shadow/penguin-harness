// @vitest-environment jsdom
/**
 * Changing an Agent's compaction threshold from its conversation, against the fetch fake:
 * - Given a change, the line says what it was and what it is, for all the Agent's conversations,
 *   and Undo puts the old value back and says so.
 * - Given the server refuses, the change is reported as failed, with no Undo to press.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Toaster } from "@prismshadow/penguin-kit";
import { toastStore } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import { changeCompactionLimit } from "@prismshadow/penguin-library-session/web/chat/session/change-compaction-limit";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { click, mount, run, settle, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const CONFIG = "/api/projects/p/agents/a1/config";

/** The threshold the fake server has, and the one the page shows. */
let stored: number;
let shown: number;
let refuses: boolean;

beforeEach(() => {
  stored = shown = 300_000;
  refuses = false;
  toastStore.setState({ items: [] });
  stubFetch(({ path, method, body }) => {
    if (path !== CONFIG || method !== "PUT" || refuses) return apiError(500, "internal");
    const { config } = body as { config: { compaction: { maxContextLength: number } } };
    stored = config.compaction.maxContextLength;
    return json({ config });
  });
});
afterEach(unmountAll);

const undo = () =>
  [...document.querySelectorAll("button")].find((b) => b.textContent.startsWith(S.common.undo));

const change = (to: number) =>
  changeCompactionLimit({
    projectId: "p",
    agentId: "a1",
    machineId: null,
    from: shown,
    to,
    onSaved: (tokens) => (shown = tokens),
  });

describe("changing the compaction threshold", () => {
  it("says what changed for the whole Agent, and Undo puts it back", async () => {
    await mount(h(Toaster));
    await run(() => change(175_000));
    expect([stored, shown]).toEqual([175_000, 175_000]);
    expect(document.body.textContent).toContain(S.chat.contextThresholdChanged("300k", "175k"));
    await click(undo()!);
    await settle();
    expect([stored, shown]).toEqual([300_000, 300_000]);
    expect(toastStore.getState().items.at(-1)?.text).toBe(S.chat.contextThresholdRestored("300k"));
  });

  it("offers no Undo for a change the server refused", async () => {
    refuses = true;
    await expect(change(175_000)).rejects.toThrow();
    expect(shown).toBe(300_000);
    expect(toastStore.getState().items.map((toast) => toast.kind)).toEqual(["error"]);
    expect(undo()).toBeUndefined();
  });
});
