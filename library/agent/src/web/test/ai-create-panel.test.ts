/**
 * The "Create with AI" panel (library/agent/src/web/ai-create/ai-create-panel.tsx): the example whose
 * prompt the draft still equals is the selected one, the full-prompt fold shows what is
 * actually sent, and a caller's error (Edit in chat pressed on an empty draft) sits under the
 * box, which marks itself invalid.
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import { AiCreatePanel } from "@prismshadow/penguin-library-agent/web/ai-create/ai-create-panel";
import { composeAiPrompt } from "@prismshadow/penguin-library-agent/web/ai-create/ai-create-prompt";
import { S } from "@prismshadow/penguin-web/internal";

const agents = [{ agentId: "default_agent", name: "Penguin" } as AgentSummary];
const examples = [
  { key: "cli", label: "A CLI", description: "One command", prompt: "Build a CLI" },
  { key: "bot", label: "A bot", prompt: "Build a bot" },
];
const TAIL = "Confirm the name first.";

function render(value: string) {
  return renderToStaticMarkup(
    createElement(AiCreatePanel, {
      value,
      onChange: () => undefined,
      examples,
      tail: TAIL,
      agents,
      agentId: "default_agent",
    }),
  );
}

describe("AiCreatePanel", () => {
  it("marks the example the draft still equals as selected, and no other", () => {
    const html = render("Build a CLI");
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(1);
    expect(render("Build a CLI, edited").match(/aria-pressed="true"/g)).toBeNull();
  });

  it("names who does the work and previews the composed prompt in the fold", () => {
    const html = render("Build a CLI");
    expect(html).toContain(S.aiCreate.byAgent("Penguin"));
    expect(html).toContain(composeAiPrompt("Build a CLI", TAIL));
    expect(html).toContain(S.aiCreate.fullPrompt);
  });

  it("says that there is no Agent for an empty list, and nothing for one not read yet", () => {
    const lead = (listed: readonly AgentSummary[] | null) =>
      renderToStaticMarkup(
        createElement(AiCreatePanel, {
          value: "",
          onChange: () => undefined,
          examples,
          agents: listed,
          agentId: null,
        }),
      );
    expect(lead([])).toContain(S.aiCreate.noAgent);
    expect(lead(null)).not.toContain(S.aiCreate.noAgent);
  });

  it("says a caller's error under the prompt box and marks the box invalid", () => {
    const html = renderToStaticMarkup(
      createElement(AiCreatePanel, {
        value: "",
        onChange: () => undefined,
        examples,
        agents,
        agentId: "default_agent",
        error: S.aiCreate.promptRequired,
      }),
    );
    expect(html).toMatch(/<textarea[^>]*aria-invalid="true"/);
    expect(html).toContain('data-slot="field-error"');
    expect(html).toContain(S.aiCreate.promptRequired);
    expect(render("")).not.toContain("field-error");
  });
});
