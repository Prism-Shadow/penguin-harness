// @vitest-environment jsdom
/**
 * usePanelAutoOpen: the Agents panel opens when the running Task spawns its first subagent.
 *
 * - Given a running Task, the panel opens on its first subagent and once only.
 * - Given React renders the conversation and drops the result because no state changed (the run
 *   state was said again) while the first subagent is already in the model, the panel still
 *   opens with the conversation's next update.
 * - Given a finished Task, its subagents open nothing.
 */
import { act, createElement, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { approvalDecision, sessionMeta, toolCall, userText, withOrigin } from "@prismshadow/amsp";
import {
  createStreamModel,
  pushMessage,
  type StreamModel,
} from "@prismshadow/penguin-web/internal";
import {
  usePanelAutoOpen,
  type PanelAutoOpenStream,
} from "@prismshadow/penguin-library-session/web/chat/use-panel-auto-open";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(unmountAll);

type RunState = PanelAutoOpenStream["taskState"];

function spawn(model: StreamModel, child: string): void {
  pushMessage(model, toolCall({ name: "run_subagent", arguments: "{}", toolCallId: child }));
  pushMessage(model, approvalDecision("allow", child));
  const meta = sessionMeta({
    session_id: child,
    model_id: "m",
    provider: "custom",
    model_context_window: 200000,
    system_prompt: "",
    agent_state: "/a",
    workspace: "/w",
    source: "subagent",
  });
  pushMessage(model, withOrigin(meta, child));
}

/** A conversation on screen: its model changes in place, and `update` draws what changed. */
async function conversation(taskState: RunState) {
  const model = createStreamModel();
  const open = vi.fn();
  let renders = 0;
  let redraw = (): void => {};
  let sayState = (_state: RunState): void => {};
  function Conversation() {
    const [version, setVersion] = useState(0);
    const [state, setState] = useState(taskState);
    redraw = () => setVersion((v) => v + 1);
    sayState = setState;
    renders += 1;
    usePanelAutoOpen({ sessionId: "s", taskState: state, version, model }, "s", open);
    return null;
  }
  await mount(createElement(Conversation));
  return {
    model,
    open,
    renders: () => renders,
    update: () => act(async () => redraw()),
    say: (state: RunState) => act(async () => sayState(state)),
  };
}

describe("usePanelAutoOpen", () => {
  it("opens the panel once, on the running Task's first subagent", async () => {
    const chat = await conversation("running");
    pushMessage(chat.model, userText("count the files"));
    await chat.update();
    expect(chat.open).not.toHaveBeenCalled();
    spawn(chat.model, "first");
    await chat.update();
    expect(chat.open).toHaveBeenCalledTimes(1);
    spawn(chat.model, "second");
    await chat.update();
    expect(chat.open).toHaveBeenCalledTimes(1);
  });

  it("still opens it when the render that first saw the subagent was dropped", async () => {
    const chat = await conversation("running");
    pushMessage(chat.model, userText("count the files"));
    await chat.update();
    spawn(chat.model, "first");
    const before = chat.renders();
    await chat.say("running");
    expect(chat.renders(), "React rendered, and had nothing to commit").toBe(before + 1);
    await chat.update();
    expect(chat.open).toHaveBeenCalledTimes(1);
  });

  it("opens nothing for a Task that has ended", async () => {
    const chat = await conversation("idle");
    pushMessage(chat.model, userText("count the files"));
    spawn(chat.model, "first");
    await chat.update();
    expect(chat.open).not.toHaveBeenCalled();
  });
});
