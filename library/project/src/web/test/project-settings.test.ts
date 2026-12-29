// @vitest-environment jsdom
/**
 * The Project dialogs: what was typed is not lost, and a permission the file misspells is named.
 *
 * - Given edits, the rail and Escape ask before they drop them; given none, they don't.
 * - Given a save on its way, nothing closes the dialog or leaves its page, and what is typed on
 *   meanwhile stays, unsaved.
 * - Given a misspelled approval mode, the Defaults page names it to owner and member, and Save writes
 *   the stricter mode shown.
 * - Deleting the Project and removing a member ask first; Save on Defaults keeps every field.
 * - A new Project needs a name or a good id, and its form asks before it is dropped.
 */
import { createElement as h } from "react";
import { hasUnsaved } from "@prismshadow/penguin-kit";
import { en, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";
import {
  button,
  click,
  dialogs,
  field,
  hasButton,
  pressEscape,
  pressScrim,
  run,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { projectSettingsServer } from "@prismshadow/penguin-web/test-helpers/project-settings";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { ChatDefaultsSection } from "../projects/project-dialogs/chat-defaults-section";
import { CreateProjectDialog } from "../projects/project-dialogs/create-project-dialog";
import { mountInApp, openProjectSettings } from "./open-project-settings";

const nameField = () => field(en.project.displayName);
const asked = () => hasButton(en.common.discard);
const shows = (text: string) => document.body.textContent!.includes(text);
const save = () => click(button(en.common.save));

async function openGeneral() {
  const server = projectSettingsServer();
  const onClose = vi.fn();
  await openProjectSettings("general", onClose);
  await waitFor(() => document.querySelector("input") !== null);
  return { server, onClose };
}

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(unmountAll);

it("asks before the rail or Escape drops an edit, and not without one", async () => {
  const { onClose } = await openGeneral();
  await type(nameField(), "Research lab");
  for (const leave of [() => click(button(en.project.settingsTabMembers)), pressEscape]) {
    await leave();
    expect(asked()).toBe(true);
    await click(button(en.common.keepEditing));
    expect(nameField().value).toBe("Research lab");
  }
  expect(onClose).not.toHaveBeenCalled();

  await click(button(en.project.settingsTabSecurity));
  await click(button(en.common.discard));
  await waitFor(() => hasButton(en.project.commandPolicyAddRule));
  expect(hasUnsaved()).toBe(false);

  // A rule half typed is an edit too, before it is applied.
  await click(button(en.project.commandPolicyAddRule));
  await type(field(en.project.commandPolicyRuleName), "no-curl");
  await click(button(en.project.settingsTabGeneral));
  expect(asked()).toBe(true);
  await click(button(en.common.discard));
  await pressEscape();
  expect(asked()).toBe(false);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("holds the dialog and its page while a save runs, and keeps what is typed on", async () => {
  const { server, onClose } = await openGeneral();
  await type(nameField(), "Research lab");
  server.hold();
  await save();
  await type(nameField(), "Research lab 2");
  const leaves = [
    pressEscape,
    () => click(button("Close")),
    pressScrim,
    () => click(button(en.project.settingsTabMembers)),
  ];
  for (const leave of leaves) {
    await leave();
    expect(asked()).toBe(false);
  }
  expect(onClose).not.toHaveBeenCalled();
  expect(nameField().value).toBe("Research lab 2");

  await run(server.release);
  await waitFor(() => !button(en.common.save).disabled);
  expect(nameField().value).toBe("Research lab 2");
  expect(hasUnsaved()).toBe(true);
});

it("names a misspelled approval mode, and Save writes the one that stands in for it", async () => {
  // A stored level too: one that is only shown keeps Save open by itself.
  const chatDefaults = {
    thinkingLevel: "medium",
    approvalMode: "always-ask",
    approvalModeUnread: 'approval_mode = "alway-ask"',
  } as const;
  const notice = en.project.chatDefaultsApprovalUnread(chatDefaults.approvalModeUnread);
  const server = projectSettingsServer(undefined, { chatDefaults });
  await mountInApp(h(ChatDefaultsSection, { projectId: "p1", isOwner: false }));
  await waitFor(() => shows(notice));
  await unmountAll();

  await openProjectSettings("defaults");
  await waitFor(() => shows(notice));
  await save();
  await waitFor(() => server.defaultsPuts().length === 1);
  expect(server.defaultsPuts()[0]).toEqual({ thinkingLevel: "medium", approvalMode: "always-ask" });
  await waitFor(() => !shows(notice));
  expect(button(en.common.save).disabled).toBe(true);
});

it("asks before it deletes the Project or removes a member", async () => {
  const { server, onClose } = await openGeneral();
  const deletes = () => server.fetch.requests.filter((r) => r.method === "DELETE");
  const inQuestion = (name: string) =>
    [...dialogs().at(-1)!.querySelectorAll("button")].find((b) => b.textContent === name)!;

  await click(button(en.project.settingsTabMembers));
  await waitFor(() => hasButton(en.project.removeMember));
  await click(button(en.project.removeMember));
  expect(shows(en.project.removeMemberConfirm("mia"))).toBe(true);
  expect(deletes()).toEqual([]);
  await click(inQuestion(en.project.removeMember));
  await waitFor(() => deletes().length === 1);
  expect(deletes()[0]!.path).toBe("/api/projects/p1/members/mia");

  await click(button(en.project.settingsTabGeneral));
  await click(button(en.common.delete));
  expect(shows(en.project.deleteConfirm)).toBe(true);
  expect(deletes()).toHaveLength(1);
  await click(inQuestion(en.common.delete));
  await waitFor(() => onClose.mock.calls.length === 1);
  expect(deletes()[1]!.path).toBe("/api/projects/p1");
});

it("keeps every stored default that wasn't touched, and takes out keys nobody knows", async () => {
  const kept = { agentId: "helper", workspace: "/work/lab", thinkingLevel: "medium" } as const;
  const chatDefaults = { ...kept, approvalMode: "always-ask", unknownKeys: ["modle"] } as const;
  const server = projectSettingsServer(undefined, {
    chatDefaults: { ...chatDefaults, unknownKeys: [...chatDefaults.unknownKeys] },
  });
  await openProjectSettings("defaults");
  await waitFor(() => shows(en.project.configUnknownKeys(["modle"])));
  await save();
  await waitFor(() => server.defaultsPuts().length === 1);
  expect(server.defaultsPuts()[0]).toEqual({ ...kept, approvalMode: "always-ask" });
  await waitFor(() => !shows(en.project.configUnknownKeys(["modle"])));
});

it("creates no Project from an empty name or a broken id, and asks before Cancel", async () => {
  const server = projectSettingsServer();
  const onClose = vi.fn();
  await mountInApp(h(CreateProjectDialog, { onClose, onCreated: () => {} }));
  await waitFor(() => dialogs().length === 1);
  await click(button(en.common.create));
  expect(shows(en.project.nameRequired)).toBe(true);
  await click(button(en.semanticId.details));
  const label = [...document.querySelectorAll("label")].find((l) =>
    l.textContent?.startsWith(en.project.id),
  );
  const id = document.getElementById(label!.htmlFor) as HTMLInputElement;
  await type(id, "Bad Id");
  await click(button(en.common.create));
  expect(id.getAttribute("aria-invalid")).toBe("true");
  expect(server.fetch.requests.filter((r) => r.method !== "GET")).toEqual([]);

  await click(button(en.common.cancel));
  expect(asked()).toBe(true);
  await click(button(en.common.discard));
  expect(onClose).toHaveBeenCalledTimes(1);
});
