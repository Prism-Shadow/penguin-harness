// @vitest-environment jsdom
/**
 * A subagent that waits for the person: who waits (chat/waiting-subagents.ts), and which subagent
 * the Agents panel shows (chat/use-shown-subagent.ts).
 *
 * - Given approvals of the main conversation, of a subagent and of its own subagent, then the two
 *   subagents are listed in the order they asked, each with its chain and its count, and the main
 *   conversation is not among them.
 * - Given nothing waits in a subagent, then the list is empty.
 * - Given a subagent waits, when the panel opens with none named, then it opens on that one.
 * - Given the panel is open on one subagent, when another asks, then the choice stays.
 * - Given a subagent waits, when a press names another, then the named one is shown.
 * - Given a jump was obeyed, when the panel is mounted again with the same jump and a subagent
 *   waits, then the waiting one is shown; with none waiting, the jump's.
 * - Given the panel is closed over one subagent, when another asks and the panel opens again, then
 *   it opens on the one that waits.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { approvalKey } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import {
  waitingCalls,
  waitingSubagents,
  type WaitingSubagent,
} from "@prismshadow/penguin-library-session/web/chat/waiting-subagents";
import {
  useShownSubagent,
  type SubagentSelection,
} from "@prismshadow/penguin-library-session/web/chat/use-shown-subagent";

describe("waitingSubagents", () => {
  it("lists the subagents that wait in the order they asked, never the main conversation", () => {
    const waiting = waitingSubagents([
      approvalKey([], "main-call"),
      approvalKey(["b", "deep"], "1"),
      approvalKey(["a"], "2"),
      approvalKey(["b", "deep"], "3"),
    ]);
    expect(waiting).toEqual([
      { sessionId: "deep", origin: ["b", "deep"], count: 2 },
      { sessionId: "a", origin: ["a"], count: 1 },
    ]);
    expect(waitingCalls(waiting)).toBe(3);
  });

  it("is empty while only the main conversation asks, or nobody", () => {
    expect(waitingSubagents([approvalKey([], "main-call")])).toEqual([]);
    expect(waitingSubagents([])).toEqual([]);
  });
});

const child = (sessionId: string): SubagentSelection => ({ sessionId, origin: [sessionId] });
const asks = (sessionId: string): WaitingSubagent => ({ ...child(sessionId), count: 1 });

function Probe(props: {
  onScreen: boolean;
  command: SubagentSelection | null;
  waiting: WaitingSubagent[];
}) {
  const { selected } = useShownSubagent({
    ...props,
    onAnchor: () => undefined,
  });
  return h("output", null, selected?.sessionId ?? "none");
}

const shown = () => document.querySelector("output")!.textContent;

describe("the subagent on display", () => {
  afterEach(unmountAll);

  it("opens on the one that waits", async () => {
    const view = await mount(h(Probe, { onScreen: false, command: null, waiting: [asks("b")] }));
    expect(shown()).toBe("none");
    await view.rerender(h(Probe, { onScreen: true, command: null, waiting: [asks("b")] }));
    expect(shown()).toBe("b");
  });

  it("stays while another asks", async () => {
    const command = child("a");
    const view = await mount(h(Probe, { onScreen: true, command, waiting: [] }));
    expect(shown()).toBe("a");
    await view.rerender(h(Probe, { onScreen: true, command, waiting: [asks("b")] }));
    expect(shown()).toBe("a");
  });

  it("follows a press that names one, whoever waits", async () => {
    const view = await mount(h(Probe, { onScreen: false, command: null, waiting: [asks("b")] }));
    const command = child("a");
    await view.rerender(h(Probe, { onScreen: false, command, waiting: [asks("b")] }));
    await view.rerender(h(Probe, { onScreen: true, command, waiting: [asks("b")] }));
    expect(shown()).toBe("a");
  });

  it("does not obey an old press again before the one that waits", async () => {
    const command = child("a");
    await mount(h(Probe, { onScreen: true, command, waiting: [] }));
    await unmountAll();
    await mount(h(Probe, { onScreen: true, command, waiting: [asks("b")] }));
    expect(shown()).toBe("b");
    await unmountAll();
    await mount(h(Probe, { onScreen: true, command, waiting: [] }));
    expect(shown()).toBe("a");
  });

  it("opens again on the one that asked meanwhile", async () => {
    const command = child("a");
    const view = await mount(h(Probe, { onScreen: true, command, waiting: [] }));
    await view.rerender(h(Probe, { onScreen: false, command, waiting: [asks("b")] }));
    expect(shown()).toBe("a");
    await view.rerender(h(Probe, { onScreen: true, command, waiting: [asks("b")] }));
    expect(shown()).toBe("b");
  });
});
