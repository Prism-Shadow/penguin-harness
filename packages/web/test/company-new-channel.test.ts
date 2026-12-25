// @vitest-environment jsdom
/**
 * The dialog of a new channel (library/organization/src/web/company/channel-dialogs.tsx), which asks for the name alone.
 *
 * - Given only a name, when Create is pressed, then the id is made from it and the channel with it.
 * - Given the id takes long, when Cancel is pressed meanwhile, then the dialog closes and no
 *   channel is made, also when the id comes later, or while the question about the typed name stands.
 *   Kept instead, the form can be sent again.
 * - Given somebody took the made id meanwhile, then the id stands in its field, with the reason.
 */
import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import { NewChannelDialog } from "@prismshadow/penguin-library-organization/web/company/channel-dialogs";
import { S } from "../src/lib/strings";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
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

const SUGGEST = "/api/projects/p1/suggest-id";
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

it("makes the id from the name", async () => {
  const net = stubFetch((req) =>
    req.path === SUGGEST ? json({ id: "release_notes" }) : json({ channelId: "release_notes" }),
  );
  const { onCreated } = await open();
  await click(button(S.common.create));
  await waitFor(() => onCreated.mock.calls.length > 0);
  expect(net.requests.find((r) => r.path === CHANNELS)?.body).toEqual({
    channelId: "release_notes",
    name: "Release notes",
  });
});

it("can be left while the id is being made", async () => {
  let answer = (_: Response) => {};
  const net = stubFetch((req) =>
    req.path === SUGGEST ? new Promise((resolve) => (answer = resolve)) : json({}),
  );
  const { onClose, onCreated } = await open();
  await click(button(S.common.create));
  await click(button(S.common.cancel));
  // The typed name is asked about first, as in every form.
  if (hasButton(S.common.discard)) await click(button(S.common.discard));
  expect(onClose).toHaveBeenCalled();
  await run(() => answer(json({ id: "release_notes" })));
  expect(net.requests.some((r) => r.path === CHANNELS)).toBe(false);
  expect(onCreated).not.toHaveBeenCalled();
});

it("makes nothing while it asks whether to leave", async () => {
  const answers: ((response: Response) => void)[] = [];
  const net = stubFetch((req) =>
    req.path === SUGGEST
      ? new Promise((resolve) => answers.push(resolve))
      : json({ channelId: "release_notes" }),
  );
  const { onClose, onCreated } = await open();
  await click(button(S.common.create));
  await click(button(S.common.cancel));
  await run(() => answers[0]!(json({ id: "release_notes" })));
  expect(net.requests.some((r) => r.path === CHANNELS)).toBe(false);

  await click(button(S.common.keepEditing));
  await click(button(S.common.create));
  await click(button(S.common.cancel));
  await click(button(S.common.discard));
  await run(() => answers[1]!(json({ id: "release_notes" })));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(net.requests.some((r) => r.path === CHANNELS)).toBe(false);
  expect(onCreated).not.toHaveBeenCalled();
});

it("shows the made id where it is refused", async () => {
  stubFetch((req) =>
    req.path === SUGGEST ? json({ id: "release_notes" }) : apiError(409, "channel_exists"),
  );
  await open();
  await click(button(S.common.create));
  await waitFor(() => document.querySelector("[aria-invalid=true]") !== null);
  expect(document.querySelector<HTMLInputElement>("[aria-invalid=true]")!.value).toBe(
    "release_notes",
  );
});
