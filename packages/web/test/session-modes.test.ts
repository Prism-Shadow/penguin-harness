// @vitest-environment jsdom
/**
 * Changing the modes of a conversation that has a Session (`useSessionModes`,
 * features/chat/prompt-modes.ts), against a server behind the package's fetch fake that keeps the
 * list and can hold or refuse a write.
 *
 * - A switch shows at once and is written at once; a send waits for it (`settled`).
 * - Two changes in a row end on the second, whatever the server answered to the first meanwhile.
 * - A refused change is toasted, the switch goes back, and the message that waited for it is held;
 *   the next message is not.
 * - A mode that is on but whose plugin has left the Agent is not shown, and a change keeps it.
 * - A Session of a server from before modes were kept has none to show.
 */
import { createElement as h, useState } from "react";
import { act } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { toastStore } from "@prismshadow/penguin-ui";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  useSessionModes,
  type ComposerSwitches,
  type PromptModes,
} from "@prismshadow/penguin-library-session/web/chat/prompt-modes";
import { apiError, json, stubFetch } from "./helpers/fetch";
import { mount, unmountAll, waitFor } from "./helpers/dom";

const mode = (name: string) => ({ name, title: name, description: "" });
const AGENT: PromptModes = {
  modes: [mode("plan"), mode("review")],
  offers: [],
  install: async () => false,
};

let shown: ComposerSwitches | undefined;
let kept: string[];
let refuse: boolean;
let held: Array<() => void> | null;

function Conversation({ session }: { session: SessionInfo }) {
  const [row, setRow] = useState(session);
  shown = useSessionModes(row, AGENT, setRow);
  return null;
}
const open = (fields: Partial<SessionInfo>) =>
  mount(h(Conversation, { session: { sessionId: "s1", ...fields } as SessionInfo }));
const change = (names: string[]) => act(async () => shown!.onChange(names));
const release = () =>
  act(async () => {
    for (const go of held!.splice(0)) go();
  });

beforeEach(() => {
  toastStore.setState({ items: [] });
  shown = undefined;
  kept = [];
  refuse = false;
  held = null;
  stubFetch(async (request) => {
    if (request.method !== "PATCH" || request.path !== "/api/sessions/s1") {
      return apiError(404, "not_found");
    }
    if (held !== null) await new Promise<void>((resolve) => held!.push(resolve));
    if (refuse) return apiError(409, "mode_not_installed");
    kept = [...(request.body as { modes: string[] }).modes].sort();
    return json({ session: { sessionId: "s1", modes: kept } });
  });
});
afterEach(unmountAll);

it("shows a change at once, and lets a message go once the server has it", async () => {
  held = [];
  await open({ modes: [] });
  await change(["plan"]);
  expect(shown!.on).toEqual(["plan"]);
  let sent: boolean | null = null;
  void shown!.settled!().then((ok) => (sent = ok));
  await act(async () => {});
  expect(sent).toBeNull();
  await release();
  await waitFor(() => sent !== null);
  expect(sent).toBe(true);
  expect(kept).toEqual(["plan"]);
  expect(shown!.on).toEqual(["plan"]);
});

it("ends on the last of several changes", async () => {
  held = [];
  await open({ modes: [] });
  await change(["plan"]);
  await change(["plan", "review"]);
  await change(["review"]);
  await release();
  expect(shown!.on).toEqual(["review"]);
  await waitFor(() => held!.length === 1);
  await release();
  await act(async () => void (await shown!.settled!()));
  expect(kept).toEqual(["review"]);
  expect(shown!.on).toEqual(["review"]);
});

it("goes back when the server refuses, holding only the message that waited", async () => {
  refuse = true;
  held = [];
  await open({ modes: ["review"] });
  await change(["review", "plan"]);
  const waited = shown!.settled!();
  await release();
  expect(await waited).toBe(false);
  await waitFor(() => shown!.on.length === 1);
  expect(shown!.on).toEqual(["review"]);
  expect(toastStore.getState().items.map((item) => item.kind)).toEqual(["error"]);
  expect(await shown!.settled!()).toBe(true);
});

it("does not show a mode the Agent has lost, and leaves it on the list", async () => {
  await open({ modes: ["gone", "plan"] });
  expect(shown!.on).toEqual(["plan"]);
  await change([]);
  await waitFor(() => kept.length > 0);
  expect(kept).toEqual(["gone"]);
});

it("has none to show for a Session whose server keeps no modes", async () => {
  await open({});
  expect(shown).toBeUndefined();
});
