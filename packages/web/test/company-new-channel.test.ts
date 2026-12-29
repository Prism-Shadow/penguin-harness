// @vitest-environment jsdom
/**
 * The dialog of a new channel (library/organization/src/web/company/channel-dialogs.tsx), which asks for the name alone.
 *
 * - Given only a name, when Create is pressed, then the channel is made at once with an id from it;
 *   no model is asked.
 * - Given the channel takes long, when Cancel is pressed meanwhile, then the dialog closes, and whoever
 *   opened it is told that nobody is there any more to be taken to it.
 * - Given it was closed meanwhile and the channel is then refused, then that is said by its name, and
 *   the next opening has every word, which Cancel asks about. Dropped there, or once somebody signs
 *   in, the words are gone.
 * - Given somebody has the made id, then the next number is taken. A typed one that is refused keeps
 *   standing in its field, with the reason.
 */
import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import { NewChannelDialog } from "@prismshadow/penguin-library-organization/web/company/channel-dialogs";
import { S } from "../src/lib/strings";
import { dropKeptDrafts } from "../src/lib/kept-drafts";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
import "./helpers/kit-beside";
import {
  button,
  click,
  field,
  hasButton,
  mount,
  run,
  type,
  unmountAll,
  waitFor,
} from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";
import { hearToasts } from "./helpers/toasts";

afterEach(async () => {
  await unmountAll();
  dropKeptDrafts();
  vi.restoreAllMocks();
});

const CHANNELS = "/api/projects/p1/organizations/acme/channels";

async function open(name = "Release notes") {
  const onClose = vi.fn();
  const onCreated = vi.fn();
  await mount(
    h(
      MemoryRouter,
      null,
      h(NewChannelDialog, {
        open: true,
        projectId: "p1",
        orgId: "acme",
        taken: [],
        onClose,
        onCreated,
      }),
      h(UnsavedPrompt),
    ),
  );
  if (name !== "") await type(field(S.company.channels.nameField), name);
  return { onClose, onCreated };
}

it("makes the id from the name, without asking a model", async () => {
  const net = stubFetch(() => json({ channelId: "ch_release_notes" }));
  const { onCreated } = await open();
  await click(button(S.common.create));
  await waitFor(() => onCreated.mock.calls.length > 0);
  expect(onCreated.mock.calls[0]![1]).toBe(false);
  expect(net.requests.map((r) => [r.path, r.body])).toEqual([
    [CHANNELS, { channelId: "ch_release_notes", name: "Release notes" }],
  ]);
});

it("can be left while the channel is being made", async () => {
  let answer = (_: Response) => {};
  stubFetch(() => new Promise((resolve) => (answer = resolve)));
  const { onClose, onCreated } = await open();
  await click(button(S.common.create));
  await click(button(S.common.cancel));
  expect(hasButton(S.common.discard)).toBe(false);
  expect(onClose).toHaveBeenCalledTimes(1);
  await run(() => answer(json({ channelId: "ch_release_notes" })));
  expect(onCreated).toHaveBeenCalledWith({ channelId: "ch_release_notes" }, true);
});

/** Creates a channel, closes the dialog before the answer, and gets a refusal. */
async function leaveThenRefuse() {
  let answer = (_: Response) => {};
  stubFetch(() => new Promise((resolve) => (answer = resolve)));
  await open();
  await type(field(S.company.channels.purpose), "What we ship, and when");
  await click(button(S.common.create));
  await click(button(S.common.cancel));
  await unmountAll();
  await run(() => answer(apiError(400, "invalid_request")));
}
const nameNow = () => field(S.company.channels.nameField).value;

it("has every word again when a channel that was left is refused", async () => {
  const heard = hearToasts();
  await leaveThenRefuse();
  await waitFor(() => heard.length > 0);
  expect(heard).toEqual([["error", expect.stringContaining("Release notes")]]);

  const { onClose } = await open("");
  expect(nameNow()).toBe("Release notes");
  expect(field(S.company.channels.purpose).value).toBe("What we ship, and when");
  expect(document.body.textContent).toContain(S.semanticId.draftRestored);

  await click(button(S.common.cancel));
  await click(button(S.common.discard));
  expect(onClose).toHaveBeenCalledTimes(1);
  await unmountAll();
  await open("");
  expect(nameNow()).toBe("");
  expect(document.body.textContent).not.toContain(S.semanticId.draftRestored);
});

it("keeps no word for whoever signs in next", async () => {
  await leaveThenRefuse();
  dropKeptDrafts();
  await open("");
  expect(nameNow()).toBe("");
});

it("takes the next number where somebody has the made id", async () => {
  const net = stubFetch((req) =>
    (req.body as { channelId: string }).channelId === "ch_release_notes"
      ? apiError(409, "channel_exists")
      : json({ channelId: "ch_release_notes_2" }),
  );
  const { onCreated } = await open();
  await click(button(S.common.create));
  await waitFor(() => onCreated.mock.calls.length > 0);
  expect(net.requests.map((r) => (r.body as { channelId: string }).channelId)).toEqual([
    "ch_release_notes",
    "ch_release_notes_2",
  ]);
});

it("shows a typed id with the reason where it is refused", async () => {
  const net = stubFetch(() => apiError(409, "channel_exists"));
  await open();
  await click(button(S.semanticId.details));
  await type(field(S.company.channels.idField), "notes");
  await click(button(S.common.create));
  await waitFor(() => document.querySelector("[aria-invalid=true]") !== null);
  expect(document.querySelector<HTMLInputElement>("[aria-invalid=true]")!.value).toBe("notes");
  expect(net.requests).toHaveLength(1);
});
