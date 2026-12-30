// @vitest-environment jsdom
/**
 * A subagent that waits for the person: who waits (lib/waiting-subagents.ts), and which subagent
 * the Agents panel shows (chat/use-shown-subagent.ts).
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { approvalKey } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import {
  waitingCalls,
  waitingSubagents,
  waitingWithin,
  type WaitingSubagent,
} from "@prismshadow/penguin-library-session/web/lib/waiting-subagents";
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

  it("counts what waits in a subagent and below it", () => {
    const waiting = waitingSubagents([
      approvalKey(["a", "b"], "call_1"),
      approvalKey(["a"], "call_2"),
      approvalKey(["c"], "call_3"),
    ]);
    expect([[], ["a"], ["a", "b"], ["b"]].map((origin) => waitingWithin(waiting, origin))).toEqual([
      3, 2, 1, 0,
    ]);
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
});
