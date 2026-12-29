// @vitest-environment jsdom
/**
 * Leaving the messaging binding editor with unsaved credentials, in both of its hosts: the
 * conversation's dock panel (features/messaging/messaging-panel.tsx) and the session-row dialog
 * (features/messaging/messaging-binding-modal.tsx).
 *
 * - The dock tab's ×, the gesture that unmounts the panel, asks while a form holds edits:
 *   "keep editing" keeps the tab and the typing, "discard" lets it close. A clean panel's tab
 *   closes without a question.
 * - Connect never waits for the form to be right: pressed with an App ID alone and no secret
 *   stored, it names the missing secret under its field and sends nothing. Pressed with both, it
 *   stores them and turns the bot on.
 * - A delivery switch writes itself, with the stored credentials, whatever is being typed.
 * - Turning the bot off leaves a half-typed secret where it is, still to be saved.
 * - An own Feishu address, stored or typed, is there again after Feishu or Lark was chosen, until
 *   the form is saved.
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
import "./helpers/kit-beside";
import { json, stubFetch } from "./helpers/fetch";
import {
  button,
  click,
  field,
  hasButton,
  mount,
  settle,
  type,
  unmountAll,
  waitFor,
} from "./helpers/dom";

const MESSAGING_TAB = tabKey({ kind: "panel", panel: "messaging" });

/** A server whose one Project has no Agents, and whose conversations have nothing bound. */
function noBindings(
  answer: (request: { path: string; method: string; body: unknown }) => Response | null = () =>
    null,
) {
  return stubFetch(({ path, method, body }) => {
    const own = answer({ path, method, body });
    if (own !== null) return own;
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

/** Whether a field with that label (its `<label>` or `aria-label`) is on screen yet. */
const hasField = (label: string): boolean => {
  try {
    field(label);
    return true;
  } catch {
    return false;
  }
};

/** Every App ID box on screen, by the label each one's `<label for>` carries. */
const appIdBoxes = (): HTMLInputElement[] =>
  [...document.querySelectorAll("label")]
    .filter((l) => l.textContent?.replace("*", "").trim() === en.feishu.appId && l.htmlFor)
    .map((l) => document.getElementById(l.htmlFor) as HTMLInputElement);

describe("the messaging dock panel", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  async function openPanel() {
    const network = noBindings();
    await mount(inProject(h(MessagingPanel, { sessionId: "s1", active: false }), h(UnsavedPrompt)));
    await waitFor(() => hasField(en.feishu.appId));
    return network;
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

  it("lets a clean panel's tab close without a question", async () => {
    await openPanel();
    const closed = await askToCloseTab();
    expect(promptOpen()).toBe(false);
    expect(closed.ok).toBe(true);
  });

  it("checks on Connect: a missing secret is named and nothing is sent", async () => {
    const network = await openPanel();
    expect(hasButton(en.common.save)).toBe(false);
    await type(field(en.feishu.appId), "cli_a1b2");
    expect(document.body.textContent).not.toContain(en.feishu.appSecretRequired);
    await click(button(en.messaging.connect));
    expect(document.body.textContent).toContain(en.feishu.appSecretRequired);
    expect(network.requests.filter((r) => r.method !== "GET")).toEqual([]);
    await type(field(en.feishu.appSecret), "s3cret");
    expect(document.body.textContent).not.toContain(en.feishu.appSecretRequired);
  });

  it("stores the credentials and turns the bot on in one press, then shows the connection", async () => {
    const binding = (enabled: boolean) => ({
      channel: "feishu",
      sessionId: "s1",
      appId: "cli_a1b2",
      appSecretMasked: "s3cr…FAKE",
      baseDomain: "https://open.feishu.cn",
      enabled,
      linePerMessage: false,
      finalReplyOnly: false,
      renderMarkdown: true,
      lastChatKnown: false,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    });
    const network = noBindings(({ path, method }) => {
      if (path.endsWith("/account-holders")) return json({ holders: [], unreachable: [] });
      if (method === "PUT")
        return json({ binding: binding(false), status: { state: "disconnected" } });
      if (method === "POST" && path.endsWith("/feishu/state"))
        return json({ binding: binding(true), status: { state: "connecting" } });
      return null;
    });
    await mount(inProject(h(MessagingPanel, { sessionId: "s1", active: false }), h(UnsavedPrompt)));
    await waitFor(() => hasField(en.feishu.appId));
    await type(field(en.feishu.appId), "cli_a1b2");
    await type(field(en.feishu.appSecret), "s3cret");
    await click(button(en.messaging.connect));
    await waitFor(() => document.querySelector('[role="switch"][aria-checked="true"]') !== null);
    // Who else holds the bot is asked before it is turned on.
    expect(
      network.requests
        .filter((r) => r.method !== "GET" || r.path.endsWith("/account-holders"))
        .map((r) => `${r.method} ${r.path.split("/messaging")[1]}`),
    ).toEqual(["PUT /feishu", "GET /account-holders", "POST /feishu/state"]);
    // The connection has taken the steps' place, and nothing typed is left unsaved.
    expect(document.body.textContent).toContain(en.messaging.status.connecting);
    expect(hasButton(en.messaging.connect)).toBe(false);
    expect(hasButton(en.common.save)).toBe(false);
    expect((await askToCloseTab()).ok).toBe(true);
  });

  it("writes a delivery switch as it is flipped, leaving a half-typed secret alone", async () => {
    const puts: unknown[] = [];
    let refuse = false;
    const binding = (finalReplyOnly: boolean) => ({
      channel: "feishu",
      sessionId: "s1",
      appId: "cli_a1b2",
      appSecretMasked: "s3cr…FAKE",
      baseDomain: "https://open.larksuite.com",
      enabled: false,
      linePerMessage: true,
      finalReplyOnly,
      renderMarkdown: true,
      lastChatKnown: false,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    });
    const status = { state: "disconnected" };
    noBindings(({ path, method, body }) => {
      if (!path.includes("/messaging")) return null;
      if (method !== "PUT") return json({ bindings: [{ binding: binding(false), status }] });
      puts.push(body);
      if (refuse) return json({ error: { code: "internal", message: "refused" } }, 500);
      return json({ binding: binding(true), status });
    });
    await mount(inProject(h(MessagingPanel, { sessionId: "s1", active: false }), h(UnsavedPrompt)));
    const row = () => {
      const label = [...document.querySelectorAll("label")].find((l) =>
        l.textContent?.includes(en.messaging.finalReplyOnly),
      );
      return label!.closest('[data-slot="item"]')!.querySelector<HTMLElement>('[role="switch"]')!;
    };
    await waitFor(() => document.body.textContent!.includes(en.messaging.finalReplyOnly));
    await click(button(en.messaging.changeCredentials));
    await type(field(en.feishu.appSecret), "half");
    expect(button(en.common.save).disabled).toBe(false);

    await click(row());
    await waitFor(() => puts.length === 1);
    // The stored credentials stay: neither the typed half nor a clear goes along.
    expect(puts[0]).toEqual({
      appId: "cli_a1b2",
      baseDomain: "https://open.larksuite.com",
      linePerMessage: true,
      finalReplyOnly: true,
      renderMarkdown: true,
    });
    expect(row().getAttribute("aria-checked")).toBe("true");
    expect(field(en.feishu.appSecret).value).toBe("half");

    refuse = true;
    await click(row());
    await waitFor(() => puts.length === 2);
    await waitFor(() => row().getAttribute("aria-checked") === "true");
    // With the secret taken out again nothing is unsaved, so there is nothing to press.
    await type(field(en.feishu.appSecret), "");
    expect(hasButton(en.common.save)).toBe(false);
  });

  it("turns the bot off without touching a half-typed secret", async () => {
    const binding = (enabled: boolean) => ({
      channel: "feishu",
      sessionId: "s1",
      appId: "cli_a1b2",
      appSecretMasked: "s3cr…FAKE",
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
    await waitFor(() => hasButton(en.messaging.changeCredentials));
    await click(button(en.messaging.changeCredentials));
    await type(field(en.feishu.appSecret), "half");
    const connection = () =>
      document.querySelector<HTMLElement>('[data-messaging-connection] [role="switch"]')!;
    expect(connection().getAttribute("aria-checked")).toBe("true");
    await click(connection());
    await waitFor(() => connection().getAttribute("aria-checked") === "false");
    expect(states).toHaveLength(1);
    expect(field(en.feishu.appSecret).value).toBe("half");
    expect(hasButton(en.common.save)).toBe(true);
  });

  it("keeps an own Feishu address while Feishu or Lark is chosen, until the form is saved", async () => {
    const OWN = "https://open.example.test";
    const platform = (name: string) =>
      [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find(
        (radio) => radio.textContent?.trim() === name,
      )!;
    const { feishu, lark, own } = en.feishu.platformName;
    const binding = (baseDomain: string) => ({
      channel: "feishu",
      sessionId: "s1",
      appId: "cli_a1b2",
      appSecretMasked: "s3cr…FAKE",
      baseDomain,
      enabled: false,
      linePerMessage: false,
      finalReplyOnly: false,
      renderMarkdown: true,
      lastChatKnown: false,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    });
    const status = { state: "disconnected" };
    noBindings(({ path, method, body }) => {
      if (!path.includes("/messaging")) return null;
      if (method !== "PUT") return json({ bindings: [{ binding: binding(OWN), status }] });
      return json({ binding: binding((body as { baseDomain: string }).baseDomain), status });
    });
    await mount(inProject(h(MessagingPanel, { sessionId: "s1", active: false }), h(UnsavedPrompt)));
    await waitFor(() => hasButton(en.messaging.changeCredentials));
    await click(button(en.messaging.changeCredentials));
    expect(field(en.feishu.baseDomain).value).toBe(OWN);

    // The stored address comes back, and with it there is nothing to save.
    await click(platform(feishu));
    expect(hasField(en.feishu.baseDomain)).toBe(false);
    await click(platform(own));
    expect(field(en.feishu.baseDomain).value).toBe(OWN);
    expect(hasButton(en.common.save)).toBe(false);

    // So does a typed one, also after a look at Lark and at another channel.
    await type(field(en.feishu.baseDomain), `${OWN}:8443`);
    await click(platform(feishu));
    await click(platform(lark));
    const tab = (name: string) =>
      [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
        (t) => t.textContent?.trim() === name,
      )!;
    await click(tab(en.messaging.channelName.telegram));
    await click(tab(en.messaging.channelName.feishu));
    expect(platform(lark).getAttribute("aria-checked")).toBe("true");
    await click(platform(own));
    expect(field(en.feishu.baseDomain).value).toBe(`${OWN}:8443`);

    // Saved as Feishu, the form holds what is stored and no other address.
    await click(platform(feishu));
    await click(button(en.common.save));
    await waitFor(() => !hasButton(en.common.save));
    await click(platform(own));
    expect(field(en.feishu.baseDomain).value).toBe("");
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
    await waitFor(() => hasField(en.feishu.appId));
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
    await waitFor(() => appIdBoxes().length === 2);
    // The panel renders first: its App ID box comes first in the document.
    await type(appIdBoxes()[0]!, "cli_panel");
    await click(button(en.common.close));
    expect(promptOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
