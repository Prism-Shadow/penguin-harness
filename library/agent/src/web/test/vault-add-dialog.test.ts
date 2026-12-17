// @vitest-environment jsdom
/**
 * The Vault tab's Add dialog (the agents feature's vault-add-dialog.tsx) as one record form under
 * the settings commit model.
 *
 * - Add is always pressable: pressed empty it names the key and the value under their fields and
 *   writes nothing; a broken key is named on Add, then rechecked as it changes.
 * - Enter writes nothing: a form of two fields commits only on Add.
 * - Esc, Cancel, a press outside and the × each ask while anything is typed; "keep editing"
 *   leaves the dialog and the typing.
 * - An untouched dialog closes at once.
 * - An added key closes the dialog without asking and joins the table.
 * - A key the server refuses keeps the dialog open with the reason under the key, still unsaved.
 * - A key that is already configured asks before its value is overwritten; Cancel there returns
 *   to the form.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { act, createElement as h } from "react";
import { hasUnsaved } from "@prismshadow/penguin-ui";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { VaultTab } from "@prismshadow/penguin-library-agent/web/agents/vault-tab";
import {
  AGENT_ID,
  agentServer,
  buttonIn,
  fieldIn,
  mountAgentApp,
  topDialog,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  dialogs,
  hasButton,
  settle,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

async function openAdd() {
  const server = agentServer();
  await mountAgentApp(h(VaultTab, { agentId: AGENT_ID }), { at: `/agents/${AGENT_ID}` });
  await waitFor(() => hasButton(en.aiCreate.manual));
  await click(button(en.aiCreate.manual));
  return server;
}

/**
 * Escape and a press outside, as the kit's dialog hears them: the key at the focused element (it
 * listens on the document, not the window), the press on its backdrop.
 */
async function pressEscape() {
  await act(async () => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  await settle();
}

async function pressScrim() {
  const scrims = document.querySelectorAll('[data-slot="dialog-overlay"]');
  const top = scrims[scrims.length - 1];
  if (top === undefined) throw new Error("no dialog backdrop on screen");
  await act(async () => {
    for (const kind of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      top.dispatchEvent(new MouseEvent(kind, { bubbles: true, cancelable: true, button: 0 }));
    }
  });
  await settle();
}

const key = () => fieldIn(topDialog(), en.vault.key);
const value = () => fieldIn(topDialog(), en.vault.value);
const add = () => buttonIn(topDialog(), en.vault.add);
const promptOpen = () => hasButton(en.common.discard);

/** Enter pressed in a field, as the keyboard delivers it. */
async function pressEnter(target: Element) {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
}

describe("adding a vault key", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("checks on Add: an empty form names the key and the value, and nothing is written", async () => {
    const server = await openAdd();
    expect(add().disabled).toBe(false);
    await click(add());
    expect(topDialog().textContent).toContain(en.vault.keyRequired);
    expect(topDialog().textContent).toContain(en.vault.valueRequired);
    expect(server.writes()).toEqual([]);
  });

  it("names a broken key on Add, not as it is typed, and clears it once the key keeps the rule", async () => {
    const server = await openAdd();
    await type(key(), "2FA KEY");
    await type(value(), "s3cret");
    expect(topDialog().textContent).not.toContain(en.vault.keyInvalid);
    await click(add());
    expect(topDialog().textContent).toContain(en.vault.keyInvalid);
    expect(server.writes()).toEqual([]);
    await type(key(), "OPENAI_API_KEY");
    expect(topDialog().textContent).not.toContain(en.vault.keyInvalid);
  });

  it("writes nothing on Enter, since a form of two fields commits only on Add", async () => {
    const server = await openAdd();
    await type(key(), "OPENAI_API_KEY");
    await type(value(), "sk-test");
    for (const box of [value, key]) {
      await pressEnter(box());
      expect(server.writes("/vault")).toEqual([]);
      expect(dialogs()).toHaveLength(1);
    }
  });

  it.each([
    ["Escape", pressEscape],
    ["Cancel", () => click(buttonIn(topDialog(), en.common.cancel))],
    ["a press outside", pressScrim],
    ["the ×", () => click(buttonIn(topDialog(), "Close"))],
  ])("asks on %s with anything typed, and keep editing keeps the typing", async (_, leave) => {
    await openAdd();
    await type(key(), "OPENAI_API_KEY");
    await leave();
    expect(promptOpen()).toBe(true);
    await click(button(en.common.keepEditing));
    expect(dialogs()).toHaveLength(1);
    expect(key().value).toBe("OPENAI_API_KEY");
  });

  it("closes an untouched dialog at once", async () => {
    await openAdd();
    await pressEscape();
    expect(promptOpen()).toBe(false);
    expect(dialogs()).toEqual([]);
  });

  it("closes without asking once added, and the key joins the table", async () => {
    const server = await openAdd();
    await type(key(), "OPENAI_API_KEY");
    await type(value(), "sk-test");
    await click(add());
    await waitFor(() => dialogs().length === 0);
    expect(promptOpen()).toBe(false);
    expect(hasUnsaved()).toBe(false);
    expect(server.vaultKeys()).toEqual(["GITHUB_TOKEN", "OPENAI_API_KEY"]);
    expect(document.body.textContent).toContain("OPENAI_API_KEY");
  });

  it("keeps a refused key open with the reason under it, still unsaved", async () => {
    const server = await openAdd();
    server.refuseNext(400, "invalid_vault", "that key is reserved");
    await type(key(), "PATH");
    await type(value(), "/bin");
    await click(add());
    await waitFor(() => topDialog().textContent?.includes("that key is reserved") === true);
    expect(key().getAttribute("aria-invalid")).toBe("true");
    expect(hasUnsaved()).toBe(true);
    expect(server.vaultKeys()).toEqual(["GITHUB_TOKEN"]);
  });

  it("asks before overwriting a configured key, and Cancel there returns to the form", async () => {
    const server = await openAdd();
    await type(key(), "GITHUB_TOKEN");
    await type(value(), "ghp-new");
    await click(add());
    expect(dialogs()).toHaveLength(2);
    expect(server.writes("/vault")).toEqual([]);
    await click(buttonIn(topDialog(), en.common.cancel));
    expect(dialogs()).toHaveLength(1);
    expect(value().value).toBe("ghp-new");

    await click(add());
    await click(buttonIn(topDialog(), en.common.save));
    await waitFor(() => dialogs().length === 0);
    expect(server.writes("/vault")).toHaveLength(1);
  });
});
