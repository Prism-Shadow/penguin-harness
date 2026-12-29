// @vitest-environment jsdom
/**
 * Leaving the messaging binding editor with unsaved credentials, in both of its hosts: the
 * conversation's dock panel (features/messaging/messaging-panel.tsx) and the session-row dialog
 * (features/messaging/messaging-binding-modal.tsx).
 *
 * - The dock tab's ×, the gesture that unmounts the panel, asks while a form holds edits:
 *   "keep editing" keeps the tab and the typing, "discard" lets it close. A clean panel's tab
 *   closes without a question.
 * - Turning the bot off leaves what was typed and switched on the form, still to be saved.
 * - Save waits for an edit that can be sent: an App ID alone, with no secret stored, is not.
 * - A reply option changed before a scan is still as it was set after it, and still to be saved.
 * - The dialog's Close asks while it holds edits, through the app's one prompt.
 * - The two hosts keep separate scopes: edits in the panel do not make the dialog ask.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, createElement as h, Fragment } from "react";
import type { ReactNode } from "react";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
import { MessagingPanel } from "@prismshadow/penguin-library-messaging/web/messaging-panel";
import { MessagingBindingModal } from "@prismshadow/penguin-library-messaging/web/messaging-binding-modal";
import { ProjectProvider } from "../src/state/project";
import { confirmClose } from "../src/lib/dock-close-guard";
import { tabKey } from "@prismshadow/penguin-library-session/web/dock/dock-state";
import { json, stubFetch, type FetchRequest } from "./helpers/fetch";
import {
  button,
  click,
  field,
  hasButton,
  mount,
  settle,
  switchNamed,
  type,
  unmountAll,
  waitFor,
} from "./helpers/dom";

const MESSAGING_TAB = tabKey({ kind: "panel", panel: "messaging" });

/**
 * A server whose one Project has no Agents, and whose conversations have nothing bound; `answer`
 * comes first, for the requests a test answers itself.
 */
function noBindings(answer: (request: FetchRequest) => Response | null = () => null) {
  stubFetch((request) => {
    const own = answer(request);
    if (own !== null) return own;
    const { path } = request;
    if (path === "/api/projects") {
      return json({
        projects: [
          {
            projectId: "proj",
            name: "Project",
            role: "owner",
            ownerUserId: "admin",
            createdAt: "2026-01-01T00:00:00Z",
          },
        ],
      });
    }
    if (path === "/api/projects/proj/agents") return json({ agents: [] });
    return json({ bindings: [] });
  });
}

/** The editors read the current Project (where a bot's other holders are asked about). */
const inProject = (...children: ReactNode[]) =>
  h(ProjectProvider, null, h(Fragment, null, ...children));

const promptOpen = () => hasButton(en.common.discard);

/** Asks the dock whether the messaging tab may close; the answer lands once the prompt is answered. */
async function askToCloseTab() {
  const answer: { ok?: boolean } = {};
  await act(async () => {
    void confirmClose([MESSAGING_TAB]).then((ok) => {
      answer.ok = ok;
    });
  });
  await settle();
  return answer;
}

describe("the messaging dock panel", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  async function openPanel() {
    noBindings();
    await mount(inProject(h(MessagingPanel, { sessionId: "s1", active: false }), h(UnsavedPrompt)));
    await waitFor(() => document.querySelector(`input[aria-label="${en.feishu.appId}"]`) !== null);
  }

  it("asks before the tab's × drops typed credentials, and closes on discard", async () => {
    await openPanel();
    await type(field(en.feishu.appId), "cli_a1b2");
    const kept = await askToCloseTab();
    expect(promptOpen()).toBe(true);
    await click(button(en.common.keepEditing));
    expect(kept.ok).toBe(false);
    expect(field(en.feishu.appId).value).toBe("cli_a1b2");

    const closed = await askToCloseTab();
    await click(button(en.common.discard));
    expect(closed.ok).toBe(true);
  });

  it("turns the bot off without touching unsaved edits", async () => {
    const binding = (enabled: boolean) => ({
      channel: "feishu",
      sessionId: "s1",
      appId: "cli_a1b2",
      appSecretMasked: "made…-up",
      baseDomain: "https://open.feishu.cn",
      enabled,
      linePerMessage: false,
      finalReplyOnly: false,
      renderMarkdown: true,
      lastChatKnown: false,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    });
    const status = { state: "disconnected" };
    const states: unknown[] = [];
    noBindings(({ path, method, body }) => {
      if (!path.includes("/messaging")) return null;
      if (method === "GET") return json({ bindings: [{ binding: binding(true), status }] });
      states.push(body);
      return json({ binding: binding(false), status });
    });
    await mount(inProject(h(MessagingPanel, { sessionId: "s1", active: false }), h(UnsavedPrompt)));
    await waitFor(() => document.querySelector(`input[aria-label="${en.feishu.appId}"]`) !== null);
    await type(field(en.feishu.appSecret), "half");
    await type(field(en.feishu.baseDomain), "https://open.example.test");
    await click(switchNamed(en.messaging.renderMarkdown));

    const connection = () =>
      [...document.querySelectorAll("label")]
        .find((label) => label.textContent?.trim() === en.messaging.enabled)!
        .querySelector<HTMLElement>('[role="switch"]')!;
    expect(connection().getAttribute("aria-checked")).toBe("true");
    await click(connection());
    await waitFor(() => connection().getAttribute("aria-checked") === "false");
    expect(states).toHaveLength(1);
    expect(field(en.feishu.appSecret).value).toBe("half");
    expect(field(en.feishu.baseDomain).value).toBe("https://open.example.test");
    expect(switchNamed(en.messaging.renderMarkdown).getAttribute("aria-checked")).toBe("false");
    expect(button(en.common.save).disabled).toBe(false);
  });

  it("lets a clean panel's tab close without a question", async () => {
    await openPanel();
    const closed = await askToCloseTab();
    expect(promptOpen()).toBe(false);
    expect(closed.ok).toBe(true);
  });

  it("waits for an edit that can be sent before Save goes live", async () => {
    await openPanel();
    expect(button(en.common.save).disabled).toBe(true);
    await type(field(en.feishu.appId), "cli_a1b2");
    expect(button(en.common.save).disabled).toBe(true);
    await type(field(en.feishu.appSecret), "s3cret");
    expect(button(en.common.save).disabled).toBe(false);
  });

  it("keeps a reply option changed before a scan, still to be saved", async () => {
    const binding = {
      channel: "wechat",
      sessionId: "s1",
      botId: "made-up-bot",
      botTokenMasked: "made…-up",
      enabled: false,
      linePerMessage: false,
      finalReplyOnly: false,
      renderMarkdown: true,
      lastChatKnown: false,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    };
    const puts: unknown[] = [];
    noBindings(({ path, method, body }) => {
      if (path.endsWith("/wechat/scan"))
        return json({ taskId: "task", qrUrl: "https://example.test/code", pollMs: 5 });
      if (path.endsWith("/wechat/scan/poll"))
        return json({ status: "completed", botId: binding.botId, binding });
      if (method !== "PUT") return null;
      puts.push(body);
      return json({
        binding: { ...binding, renderMarkdown: false },
        status: { state: "disconnected" },
      });
    });
    await mount(inProject(h(MessagingPanel, { sessionId: "s1", active: false }), h(UnsavedPrompt)));
    const wechat = () =>
      [...document.querySelectorAll<HTMLElement>('[role="radio"], [role="tab"], button')].find(
        (choice) => choice.textContent?.trim() === en.messaging.channelName.wechat,
      );
    await waitFor(() => wechat() !== undefined);
    await click(wechat()!);
    const markdown = () => switchNamed(en.messaging.renderMarkdown).getAttribute("aria-checked");
    await click(switchNamed(en.messaging.renderMarkdown));
    expect(markdown()).toBe("false");

    await click(button(en.wechat.scanStart));
    await waitFor(() => hasButton(en.wechat.scanRescan), 200);
    // The scan stored the bot and nothing else: the option is as it was set, and Save sends it.
    expect(markdown()).toBe("false");
    await click(button(en.common.save));
    await waitFor(() => puts.length === 1);
    expect(puts[0]).toMatchObject({ renderMarkdown: false });
    await waitFor(() => button(en.common.save).disabled);
    expect(markdown()).toBe("false");
  });
});

describe("the messaging binding dialog", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("asks before Close drops typed credentials, keeping them on keep editing", async () => {
    noBindings();
    const onClose = vi.fn();
    await mount(
      inProject(h(MessagingBindingModal, { sessionId: "s1", onClose }), h(UnsavedPrompt)),
    );
    await waitFor(() => document.querySelector(`input[aria-label="${en.feishu.appId}"]`) !== null);
    await type(field(en.feishu.appId), "cli_a1b2");
    await click(button(en.common.close));
    expect(promptOpen()).toBe(true);
    await click(button(en.common.keepEditing));
    expect(onClose).not.toHaveBeenCalled();
    expect(field(en.feishu.appId).value).toBe("cli_a1b2");

    await click(button(en.common.close));
    await click(button(en.common.discard));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes at once while only the dock panel holds edits", async () => {
    noBindings();
    const onClose = vi.fn();
    await mount(
      inProject(
        h(MessagingPanel, { sessionId: "s2", active: false }),
        h(MessagingBindingModal, { sessionId: "s1", onClose }),
        h(UnsavedPrompt),
      ),
    );
    await waitFor(
      () => document.querySelectorAll(`input[aria-label="${en.feishu.appId}"]`).length === 2,
    );
    // The panel renders first: its App ID box comes first in the document.
    await type(
      document.querySelectorAll<HTMLInputElement>(`input[aria-label="${en.feishu.appId}"]`)[0]!,
      "cli_panel",
    );
    await click(button(en.common.close));
    expect(promptOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
