// @vitest-environment jsdom
/**
 * The Project dialogs: what was typed is not lost.
 *
 * - Given edits, the rail and Escape ask before they drop them; given none, they don't.
 * - Given a save on its way, nothing closes the dialog or leaves its page, and what is typed on
 *   meanwhile stays, unsaved.
 * - A new Project needs a good id, and its form asks before it is dropped.
 * - Deleting the Project and removing a member ask first.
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

it("creates no Project without an id or with a broken one, and asks before Cancel", async () => {
  const server = projectSettingsServer();
  const onClose = vi.fn();
  await mountInApp(h(CreateProjectDialog, { onClose, onCreated: () => {} }));
  await waitFor(() => dialogs().length === 1);
  await type(nameField(), "Lab");
  expect(button(en.common.create).disabled).toBe(true);
  await type(field(en.project.id), "Bad Id");
  expect(field(en.project.id).getAttribute("aria-invalid")).toBe("true");
  expect(button(en.common.create).disabled).toBe(true);
  expect(server.fetch.requests.filter((r) => r.method !== "GET")).toEqual([]);

  await click(button(en.common.cancel));
  expect(asked()).toBe(true);
  await click(button(en.common.discard));
  expect(onClose).toHaveBeenCalledTimes(1);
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
