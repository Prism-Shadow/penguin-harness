/**
 * SubagentChip (src/components/chat/subagent-chip/subagent-chip.tsx): the row is named by the
 * caller (the name says the state), and its mark is decoration beside that name. Each state has a
 * mark of its own; one that finished has none.
 */
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { SubagentChip } from "../src/components/chat/subagent-chip/subagent-chip";
import type { TaskState } from "../src/components/icons/task-state/task-state";
import { renderStatic } from "../src/testing";

const chip = (state: TaskState) =>
  renderStatic(
    createElement(SubagentChip, {
      label: "Researcher",
      name: "Subagent Researcher",
      avatarId: "researcher",
      tag: "a1b2",
      state,
    }),
  );

describe("SubagentChip", () => {
  it("is a button named by the caller, showing the agent and the short id", () => {
    const html = chip("done");
    expect(html).toMatch(/^<button type="button" aria-label="Subagent Researcher"/);
    expect(html).toContain(">Researcher</span>");
    expect(html).toContain(">a1b2</span>");
    expect(html).not.toContain('data-live="spinner"');
  });

  it("marks every state but done, each its own way", () => {
    const states = ["running", "waiting", "queued", "failed", "stopped"] as const;
    expect(new Set([...states.map(chip), chip("done")]).size).toBe(states.length + 1);
  });
});
