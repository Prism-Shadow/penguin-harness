// @vitest-environment jsdom
/**
 * The dialog of a new channel (library/organization/src/web/company/channel-dialogs.tsx), which asks for the name alone.
 *
 * - Given only a name, when Create is pressed, then the channel is made at once with an id from it;
 *   no model is asked.
 * - Given the channel takes long, when Cancel is pressed meanwhile, then the dialog closes, and whoever
 *   opened it is told that nobody is there any more to be taken to it.
 * - Given somebody has the made id, then the next number is taken. A typed one that is refused keeps
 *   standing in its field, with the reason.
 */
import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import { NewChannelDialog } from "@prismshadow/penguin-library-organization/web/company/channel-dialogs";
import { S } from "../src/lib/strings";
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

afterEach(unmountAll);

const CHANNELS = "/api/projects/p1/organizations/acme/channels";

async function open() {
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
  await type(field(S.company.channels.nameField), "Release notes");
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
