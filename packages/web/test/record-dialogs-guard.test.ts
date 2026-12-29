// @vitest-environment jsdom
/**
 * Record dialogs under the settings commit model: the ssh host forms — a new host filled in by
 * hand in the add dialog (features/machines/add-machine-dialog.tsx), and a host's configure
 * dialog (features/machines/ssh-host-dialog.tsx) — the chat's shortcut editor
 * (library/session/src/web/chat/saved-prompts.tsx) and the built-in browser's homepage
 * (plugins/browser-automation/src/web/homepage-dialog.tsx).
 *
 * - A new ssh host's Add is always pressable: pressed on an empty form it names each missing
 *   field's fix and sends nothing; after that a malformed value — or a name the page already
 *   has — is said under its field as it changes. A configured host's Save waits for a change; a
 *   homepage entry waits for one that opens another page than the saved one.
 * - A name the ssh config refuses leaves the add dialog open with the typing and the reason under
 *   the name.
 * - Closing with typing — or, in the add dialog, a host ticked — asks first; a blank form closes
 *   at once.
 * - A shortcut's save waits for its write: a refused one leaves the dialog open with the typing
 *   and the list as it was; a landed one closes it and lists the shortcut. A new shortcut
 *   opened from the composer's text can be saved as it stands, and closes untouched without a
 *   question.
 * - Back on New chat, a shortcut saved before its list is read again stays, and so does it when the
 *   next one is saved.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  Activity,
  act,
  createElement as h,
  Fragment,
  type ComponentProps,
  type ReactElement,
} from "react";

// The browser reaches the app's own helpers through the plugin face; this hands them over.
import "../src/web-app/plugin-host";
import "./helpers/kit-beside";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { en as browserEn } from "../../../plugins/browser-automation/src/web/strings";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
import type {
  MachineInfo,
  MachinesResponse,
  SshHostResponse,
} from "@prismshadow/penguin-server/api";
import { AddMachineDialog } from "@prismshadow/penguin-library-machine/web/add-machine-dialog";
import { SshHostDialog } from "@prismshadow/penguin-library-machine/web/ssh-host-dialog";
import { PromptActionRow } from "@prismshadow/penguin-library-session/web/chat/prompt-action-row";
import { SavedPrompts } from "@prismshadow/penguin-library-session/web/chat/saved-prompts";
import { HomepageDialog } from "../../../plugins/browser-automation/src/web/homepage-dialog";
import { apiError, holdNextRead, json, stubFetch } from "./helpers/fetch";
import {
  button,
  click,
  dialogs,
  field,
  hasButton,
  mount,
  pressEscape,
  run,
  settle,
  type,
  unmountAll,
  waitFor,
} from "./helpers/dom";

const promptOpen = () => hasButton(en.common.discard);
/**
 * An Escape press from where focus is: the kit's dialogs listen on the document, the shared
 * package's on the window, and a press from the focused element reaches both.
 */
async function escapeFromFocus(): Promise<void> {
  const from = document.activeElement ?? document.body;
  await act(async () => {
    from.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  await settle();
}

/** A choice of a kit `Segmented` (a radio), by its words. */
function choice(name: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find(
    (radio) => radio.textContent?.trim() === name,
  );
  if (found === undefined) throw new Error(`no choice named ${JSON.stringify(name)}`);
  return found;
}
const withPrompt = (element: ReactElement) => h(Fragment, null, element, h(UnsavedPrompt));

describe("record dialogs", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  describe("the ssh host forms", () => {
    const m = en.machines.host;
    const a = en.machines.addDialog;
    const machine = (alias: string, extra: Partial<MachineInfo> = {}): MachineInfo => ({
      id: `ssh:${alias}`,
      alias,
      installed: null,
      machineId: null,
      local: false,
      connection: null,
      socket: null,
      api: null,
      status: null,
      root: "$HOME/.penguin/data",
      ...extra,
    });
    const state: MachinesResponse = {
      machines: [machine("workstation", { id: "local", local: true }), machine("gpu-1")],
      imageVersion: "0.2.13",
      job: null,
      jobs: [],
    };

    /** The add dialog on its manual tab; the ssh config refuses every name written to it. */
    async function openManual() {
      const network = stubFetch(() => apiError(409, "ssh_host_exists", "alias already exists"));
      const onClose = vi.fn();
      await mount(
        withPrompt(h(AddMachineDialog, { projectId: "p1", state, onClose, onAdded: () => {} })),
      );
      await click(button(a.tabs.manual));
      return { network, onClose };
    }

    it("checks on Add: an empty host names each fix and sends nothing; then a bad value or a taken name", async () => {
      const { network } = await openManual();
      expect(button(a.submit).disabled).toBe(false);
      await type(field(m.name), "gpu-1");
      // Nothing is checked while typing.
      expect(document.body.textContent).not.toContain(m.exists);
      await type(field(m.name), "");
      await click(button(a.submit));
      expect(document.body.textContent).toContain(m.nameRequired);
      expect(document.body.textContent).toContain(m.hostNameRequired);
      expect(network.requests.filter((r) => r.method !== "GET")).toEqual([]);
      // After the press, each field is rechecked as it changes.
      await type(field(m.name), "gpu-1");
      expect(document.body.textContent).toContain(m.exists);
      await type(field(m.name), "build-box");
      await type(field(m.hostName), "10.0.0.5 extra");
      expect(document.body.textContent).toContain(m.oneWord);
      await type(field(m.hostName), "10.0.0.5");
      expect(document.body.textContent).not.toContain(m.oneWord);
      expect(document.body.textContent).not.toContain(m.hostNameRequired);
    });

    it("keeps the dialog and the typing when the config refuses the name, the reason under it", async () => {
      const { onClose } = await openManual();
      await type(field(m.name), "build-box");
      await type(field(m.hostName), "10.0.0.5");
      await click(button(a.submit));
      await waitFor(() => document.body.textContent?.includes(m.exists) === true);
      expect(onClose).not.toHaveBeenCalled();
      expect(field(m.hostName).value).toBe("10.0.0.5");
    });

    it("asks before Esc drops a host half filled in, and closes an untouched one at once", async () => {
      const { onClose } = await openManual();
      await type(field(m.name), "build-box");
      await escapeFromFocus();
      expect(promptOpen()).toBe(true);
      await click(button(en.common.keepEditing));
      await type(field(m.name), "");
      await escapeFromFocus();
      expect(promptOpen()).toBe(false);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("asks before Esc drops the hosts ticked, the dialog being one form", async () => {
      stubFetch(() => apiError(404, "not_found"));
      const onClose = vi.fn();
      await mount(
        withPrompt(h(AddMachineDialog, { projectId: "p1", state, onClose, onAdded: () => {} })),
      );
      const box = document.querySelector<HTMLElement>('[data-host="gpu-1"] [role="checkbox"]')!;
      await click(box);
      expect(button(a.submit).disabled).toBe(false);
      await escapeFromFocus();
      expect(promptOpen()).toBe(true);
      await click(button(en.common.keepEditing));
      await click(box);
      await escapeFromFocus();
      expect(promptOpen()).toBe(false);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("saves a configured host only once something changed, and asks before Esc drops the change", async () => {
      stubFetch(() => apiError(404, "not_found"));
      const host: SshHostResponse = {
        alias: "gpu-1",
        hostName: "10.0.0.21",
        user: "ubuntu",
        port: 2222,
        editable: true,
      };
      const onClose = vi.fn();
      await mount(
        withPrompt(h(SshHostDialog, { host, projectId: "p1", onClose, onSaved: () => {} })),
      );
      expect(button(en.common.save).disabled).toBe(true);
      await type(field(m.hostName), "10.0.0.99");
      expect(button(en.common.save).disabled).toBe(false);
      await escapeFromFocus();
      expect(promptOpen()).toBe(true);
      await click(button(en.common.discard));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("on a block written by hand, changes only how it signs in: the key over a saved password deletes it", async () => {
      const network = stubFetch(() => json(state));
      const host: SshHostResponse = {
        alias: "gpu-1",
        hostName: "10.0.0.21",
        identityFile: "~/.ssh/gpu",
        editable: false,
        passwordSaved: true,
      };
      const onClose = vi.fn();
      await mount(
        withPrompt(h(SshHostDialog, { host, projectId: "p1", onClose, onSaved: () => {} })),
      );
      // Saved, so nothing has to be typed; the block's own lines are not this form's.
      expect(field(m.password).value).toBe("");
      expect(field(m.password).placeholder).toBe(m.passwordSavedPlaceholder);
      expect(button(en.common.save).disabled).toBe(true);
      await click(choice(m.signInKey));
      expect(field(m.identityFile).disabled).toBe(true);
      expect(document.body.textContent).toContain(m.passwordDropped);
      await click(button(en.common.save));
      await waitFor(() => onClose.mock.calls.length === 1);
      expect(network.requests.at(-1)).toMatchObject({
        method: "PUT",
        path: "/api/projects/p1/machines/ssh-hosts/gpu-1",
        body: { hostName: "10.0.0.21", identityFile: "~/.ssh/gpu", password: null },
      });
    });
  });

  describe("the shortcut editor", () => {
    const s = en.chat.shortcuts;
    /** As New chat draws them. */
    const drawn: ComponentProps<typeof SavedPrompts>["renderActions"] = (prompts, manage) =>
      h(PromptActionRow, { prompts, ...(manage && { manage }) });

    /** The user's prefs: GET answers the stored list, PUT stores it unless told to refuse. */
    function prefsServer() {
      let stored: unknown[] = [];
      let refuse = false;
      stubFetch((req) => {
        if (req.path !== "/api/me/prefs") return apiError(404, "not_found");
        if (req.method === "PUT") {
          if (refuse) {
            refuse = false;
            return apiError(500, "internal", "refused by the test");
          }
          stored = (req.body as { draftShortcuts: unknown[] }).draftShortcuts;
        }
        return json({ prefs: { draftShortcuts: stored } });
      });
      return {
        refuseNext: () => {
          refuse = true;
        },
        titles: () => stored.map((shortcut) => (shortcut as { title: string }).title),
      };
    }

    async function openShortcuts() {
      const server = prefsServer();
      await mount(
        withPrompt(
          h(SavedPrompts, {
            renderActions: drawn,
            locale: "en",
            readComposerText: () => "Summarize the diff",
            onFill: () => {},
          }),
        ),
      );
      await waitFor(() => hasButton(s.new));
      return server;
    }

    it("reloads saved shortcuts before allowing edits when the initial read fails", async () => {
      const stored = { id: "sc-notes", title: "Notes", prompt: "Summarize my notes" };
      let reads = 0;
      stubFetch((req) => {
        expect(req.path).toBe("/api/me/prefs");
        expect(req.method).toBe("GET");
        return ++reads === 1
          ? apiError(500, "internal")
          : json({ prefs: { draftShortcuts: [stored] } });
      });
      await mount(
        h(SavedPrompts, {
          renderActions: drawn,
          locale: "en",
          readComposerText: () => "",
          onFill: () => {},
        }),
      );
      await waitFor(() => hasButton(s.retry));
      expect(hasButton(s.new)).toBe(false);
      expect(hasButton(s.manage)).toBe(false);
      await click(button(s.retry));
      await waitFor(() => hasButton(stored.title));
      expect(hasButton(s.manage)).toBe(true);
    });

    it("keeps the dialog and the typing when the write is refused, and lists the shortcut once it lands", async () => {
      const server = await openShortcuts();
      await click(button(s.new));
      await type(field(s.titleLabel), "Diff summary");
      server.refuseNext();
      await click(button(en.common.save));
      await waitFor(() => !button(en.common.save).disabled);
      expect(dialogs()).toHaveLength(1);
      expect(field(s.titleLabel).value).toBe("Diff summary");
      expect(hasButton("Diff summary")).toBe(false);

      await click(button(en.common.save));
      await waitFor(() => dialogs().length === 0);
      expect(hasButton("Diff summary")).toBe(true);
    });

    it("keeps a shortcut saved before the list read on coming back answers", async () => {
      const server = prefsServer();
      const at = (mode: "visible" | "hidden") =>
        h(Activity, {
          mode,
          children: h(SavedPrompts, {
            renderActions: drawn,
            locale: "en",
            readComposerText: () => "x",
            onFill: () => {},
          }),
        });
      const { rerender } = await mount(at("visible"));
      await waitFor(() => hasButton(s.new));
      await rerender(at("hidden"));
      const read = holdNextRead("/api/me/prefs");
      await rerender(at("visible"));
      await waitFor(read.asked);
      const add = async (title: string) => {
        // With a shortcut in the list, a new one is made from the list's dialog.
        if (hasButton(s.manage)) await click(button(s.manage));
        await click(button(s.new));
        await type(field(s.titleLabel), title);
        await click(button(en.common.save));
        await waitFor(() => dialogs().length === 0);
      };
      await add("First");
      await run(read.release);
      await settle();
      expect(hasButton("First")).toBe(true);
      await add("Second");
      expect(server.titles()).toEqual(["First", "Second"]);
    });

    it("saves a new shortcut as the composer filled it, and closes it untouched without a question", async () => {
      await openShortcuts();
      await click(button(s.new));
      expect(button(en.common.save).disabled).toBe(false);
      await escapeFromFocus();
      expect(promptOpen()).toBe(false);
      expect(dialogs()).toEqual([]);

      await click(button(s.new));
      await type(field(s.promptLabel), "Summarize the diff, briefly");
      await escapeFromFocus();
      expect(promptOpen()).toBe(true);
    });
  });

  describe("the homepage", () => {
    const bb = browserEn.builtinBrowser;

    it("waits for an entry that opens another page than the saved one, and asks before Esc drops it", async () => {
      stubFetch(() => apiError(404, "not_found"));
      const onClose = vi.fn();
      await mount(
        withPrompt(
          h(HomepageDialog, { homepage: "https://example.com/", currentPage: null, onClose }),
        ),
      );
      expect(button(en.common.save).disabled).toBe(true);
      await type(field(bb.homepageAddress), "example.com");
      expect(button(en.common.save).disabled).toBe(true);
      await type(field(bb.homepageAddress), "example.org");
      expect(button(en.common.save).disabled).toBe(false);
      await pressEscape();
      expect(promptOpen()).toBe(true);
      await click(button(en.common.discard));
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
