// @vitest-environment jsdom
/**
 * The Runtime part of an Agent's page: two cards, each a form of its own.
 *
 * - A cleared number and one the server would refuse are named on Save and not sent.
 * - Save sends what changed in its card alone; the other card's typing stays.
 * - The thinking level shows the Project's until one is chosen, and a choice waits for Save.
 * - What is typed while a save is on its way stays, and so does a refused edit.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { hasUnsaved } from "@prismshadow/penguin-kit";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { AgentSettingsPage } from "@prismshadow/penguin-library-agent/web/agents/agent-settings-page";
import {
  normalizeRuntime,
  runtimeDraftOf,
  runtimeErrors,
  runtimeUpdateOf,
  type RuntimeDraft,
} from "@prismshadow/penguin-library-agent/web/agents/runtime-form";

import {
  AGENT_ID,
  agentConfig,
  agentServer,
  mountAgentApp,
} from "@prismshadow/penguin-web/test-helpers/agent-app";
import { pressOption } from "@prismshadow/penguin-web/test-helpers/agent-card";
import {
  button,
  click,
  dialogs,
  field,
  run,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { hearToasts } from "@prismshadow/penguin-web/test-helpers/toasts";

const STORED: RuntimeDraft = runtimeDraftOf(agentConfig().config);
const edit = (patch: Partial<RuntimeDraft>): RuntimeDraft => ({ ...STORED, ...patch });
const dirty = (draft: RuntimeDraft) =>
  JSON.stringify(normalizeRuntime(draft)) !== JSON.stringify(normalizeRuntime(STORED));

describe("the Runtime form's rules", () => {
  it("treats a box cleared of a saved value as a change Save cannot make", () => {
    const draft = edit({ maxTurns: "" });
    expect(dirty(draft)).toBe(true);
    expect(runtimeErrors(draft, STORED)).toEqual({ maxTurns: "cannotClear" });
  });

  it("accepts an integer > 0 or -1, and nothing else", () => {
    for (const ok of ["1", "-1", "300000"]) {
      expect(runtimeErrors(edit({ timeoutMs: ok }), STORED)).toBeNull();
    }
    for (const bad of ["0", "-2", "1.5", "abc"]) {
      expect(runtimeErrors(edit({ timeoutMs: bad }), STORED)).toEqual({ timeoutMs: "invalid" });
    }
  });

  it("accepts any integer of 0 or more as the tool rounds, and nothing else", () => {
    for (const ok of ["0", "1", "12"]) {
      expect(runtimeErrors(edit({ maxRounds: ok }), STORED)).toBeNull();
    }
    for (const bad of ["-1", "1.5", "abc"]) {
      expect(runtimeErrors(edit({ maxRounds: bad }), STORED)).toEqual({ maxRounds: "invalid" });
    }
  });

  it("sends only the keys that changed, each in its section", () => {
    const draft = edit({ maxTurns: "80", thinkingLevel: "high", prompt: "Shorter." });
    expect(runtimeUpdateOf(draft, STORED)).toEqual({
      maxTurns: 80,
      model: { thinkingLevel: "high" },
      compaction: { prompt: "Shorter." },
    });
  });
});

async function openRuntime(config = agentConfig(), projectThinking?: "low" | "high") {
  const server = agentServer(config, {
    chatDefaults: projectThinking === undefined ? {} : { thinkingLevel: projectThinking },
  });
  const router = await mountAgentApp(h(AgentSettingsPage), {
    at: `/agents/${AGENT_ID}?tab=runtime`,
  });
  await waitFor(() => document.querySelector("input[inputmode=numeric]") !== null);
  await waitFor(() => button(en.chat.thinkingLevel).textContent !== "…");
  return { server, router };
}

const maxTurns = () => field(en.agent.maxTurns);
const maxRounds = () => field(en.agent.maxRounds);
/** A button of the card that holds `at`: each card has its own Save and Reset. */
const inCard = (at: HTMLElement, label: string) =>
  [...at.closest('[data-slot="inset-group-content"]')!.querySelectorAll("button")].find(
    (b) => b.textContent === label,
  )!;
const save = (at: HTMLElement = maxTurns()) => inCard(at, en.common.save);
const reset = (at: HTMLElement = maxTurns()) => inCard(at, en.common.reset);

describe("the Runtime tab", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  let heard: ReturnType<typeof hearToasts>;
  beforeEach(() => {
    heard = hearToasts();
  });
  afterEach(async () => {
    await unmountAll();
  });

  it("holds Save while clean; a cleared saved number is named on Save and not sent; Reset restores", async () => {
    const { server } = await openRuntime();
    expect(save().disabled).toBe(true);
    await type(maxTurns(), "80");
    expect(save().disabled).toBe(false);

    await type(maxTurns(), "");
    expect(document.body.textContent).not.toContain(en.agent.numberCannotClear);
    await click(save());
    expect(document.body.textContent).toContain(en.agent.numberCannotClear);
    expect(server.writes("/config")).toEqual([]);
    expect(hasUnsaved()).toBe(true);

    await click(reset());
    expect(maxTurns().value).toBe("50");
    expect(save().disabled).toBe(true);
    expect(hasUnsaved()).toBe(false);
  });

  it("writes at once on Save, only what changed, and is clean on the stored answer", async () => {
    const { server } = await openRuntime();
    await type(maxTurns(), "80");
    await click(save());
    await waitFor(() => server.writes("/config").length === 1);
    expect(dialogs()).toEqual([]);
    expect(server.writes("/config")[0]!.body).toEqual({ config: { maxTurns: 80 } });
    await waitFor(() => save().disabled);
    expect(maxTurns().value).toBe("80");
    expect(hasUnsaved()).toBe(false);
  });

  it("shows the Project's thinking level, and sends a chosen one only on Save", async () => {
    const { server } = await openRuntime(agentConfig(), "low");
    const level = () => button(en.chat.thinkingLevel);
    expect(level().textContent).toContain("low");
    expect(hasUnsaved()).toBe(false);
    await click(level());
    const high = [...document.querySelectorAll<HTMLElement>('button, [role="option"]')].find(
      (row) => row.textContent?.trim() === "high",
    );
    await pressOption(high!);
    expect(server.writes()).toEqual([]);
    await click(save());
    await waitFor(() => !hasUnsaved());
    expect(server.writes("/config").map((write) => write.body)).toEqual([
      { config: { model: { thinkingLevel: "high" } } },
    ]);
  });

  it("saves one card and leaves what is typed in the other", async () => {
    const { server } = await openRuntime();
    await type(maxTurns(), "80");
    await type(maxRounds(), "3");
    await click(save());
    await waitFor(() => server.writes("/config").length === 1);
    expect(server.writes("/config")[0]!.body).toEqual({ config: { maxTurns: 80 } });
    expect(maxRounds().value).toBe("3");
    expect(hasUnsaved()).toBe(true);
    await click(save(maxRounds()));
    await waitFor(() => server.writes("/config").length === 2);
    expect(server.writes("/config")[1]!.body).toEqual({ config: { compaction: { maxRounds: 3 } } });
    await waitFor(() => !hasUnsaved());
  });

  it.each([
    ["a new number", "81"],
    ["the number stored before", "50"],
  ])("keeps %s typed while a save is on its way, and sends it with the next", async (_, typed) => {
    const { server } = await openRuntime();
    expect(maxTurns().value).toBe("50");
    await type(maxTurns(), "80");
    server.hold();
    await click(save());
    await type(maxTurns(), typed);
    await run(() => server.release());
    await waitFor(() => server.writes("/config").length === 1 && !save().disabled);
    expect(maxTurns().value).toBe(typed);
    expect(hasUnsaved()).toBe(true);
    await click(save());
    await waitFor(() => !hasUnsaved());
    expect(server.writes("/config").map((write) => write.body)).toEqual([
      { config: { maxTurns: 80 } },
      { config: { maxTurns: Number(typed) } },
    ]);
  });

  it("keeps a refused edit, still unsaved", async () => {
    const { server } = await openRuntime();
    server.refuseNext(400, "invalid_config", "max_turns refused");
    await type(maxTurns(), "80");
    await click(save());
    await waitFor(() => heard.length > 0);
    expect(heard.map(([kind]) => kind)).toEqual(["error"]);
    expect(maxTurns().value).toBe("80");
    expect(save().disabled).toBe(false);
    expect(hasUnsaved()).toBe(true);
  });
});
