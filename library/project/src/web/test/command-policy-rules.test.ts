// @vitest-environment jsdom
/**
 * The security page's rules as cards of rows
 * (library/project/src/web/projects/project-dialogs/security-policy-section.tsx, command-policy-table.tsx).
 *
 * - Every rule is on one page, the factory ones as sentences under their subject, and Save sends
 *   the whole list in its stored order, each rule's name, pattern, description and action as they
 *   were: what the list blocks is the same before and after.
 * - A rule that is added goes to the head of the list, among the person's own.
 * - A factory rule somebody changed no longer reads as our sentence.
 * - When the server refuses a Save over a pattern it cannot compile, that rule's row says so with
 *   the engine's reason; the draft stays as it was, still waiting for Save.
 * - A stored rule the server reports it cannot compile (matching skips it) says so too; the rules
 *   around it do not, and editing its pattern clears the line.
 * - Switched off, the page is the switch and its sentence.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { DEFAULT_COMMAND_POLICY_RULES } from "@prismshadow/penguin-core";
import type { CommandPolicyRuleDto } from "@prismshadow/penguin-server/api";
import { FACTORY_RULE_GROUPS } from "@prismshadow/penguin-library-project/web/projects/project-dialogs/command-policy-table";
import { ProjectSettingsDialog } from "@prismshadow/penguin-library-project/web/projects/project-dialogs/project-settings-dialog";
import {
  setActiveStrings,
  zh,
  en,
  UnsavedPrompt,
  AuthProvider,
  ProjectProvider,
} from "@prismshadow/penguin-web/internal";
import { json } from "@prismshadow/penguin-web/test-helpers/fetch";
import { projectSettingsServer } from "@prismshadow/penguin-web/test-helpers/project-settings";
import {
  button,
  click,
  field,
  hasButton,
  mount,
  switchNamed,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

/** Fourteen rules of the person's own, zero-padded so no name is part of another. */
const RULES: CommandPolicyRuleDto[] = Array.from({ length: 14 }, (_, i) => {
  const n = String(i + 1).padStart(2, "0");
  return { name: `rule-${n}`, pattern: `pattern-${n}`, enabled: true };
});

/** The factory rules as the server hands them out. */
const FACTORY: CommandPolicyRuleDto[] = DEFAULT_COMMAND_POLICY_RULES.map((r) => ({
  ...r,
  enabled: r.enabled ?? true,
}));

/** Commands the factory rules stop, and harmless neighbours they let pass. */
const COMMANDS = [
  "rm -rf /tmp/x",
  "rm -r -f x",
  "rm x",
  "mkfs.ext4 /dev/sda1",
  "dd if=a of=/dev/sda",
  "dd if=a of=/dev/null",
  "echo x > /dev/sda",
  "echo x > /dev/null",
  ":(){ :|:& };:",
  "Remove-Item x -Recurse -Force",
  "Remove-Item x",
  "rd /s /q x",
  "format D:",
  "pnpm format",
  "Clear-Disk 1",
  "%0|%0",
  "gh pr merge 1",
  "gh pr view 1",
  "gh release create v1",
  "gh release view v1",
  "git push --force",
  "git push -f origin x",
  "git push",
  "git push origin main",
  "git push origin mainline",
  "npm publish",
  "npm install",
];

/**
 * What a list does with a command, as the matcher decides it (packages/core,
 * internal/command-policy.ts): every enabled rule on its own, a refusal over any question, and
 * within one action the first in the list.
 */
const decide = (command: string, rules: CommandPolicyRuleDto[]): string => {
  const hits = rules.filter((r) => r.enabled && new RegExp(r.pattern).test(command));
  const hit = hits.find((r) => (r.action ?? "deny") === "deny") ?? hits[0];
  return hit === undefined ? "runs" : `${hit.action ?? "deny"} ${hit.name}`;
};
const decisions = (rules: CommandPolicyRuleDto[]) =>
  COMMANDS.map((command) => [command, decide(command, rules)]);

async function openSecurityPage(
  rules: CommandPolicyRuleDto[] = RULES,
  stored: Parameters<typeof projectSettingsServer>[1] = {},
) {
  const server = projectSettingsServer(
    rules.map((r) => ({ ...r })),
    stored,
  );
  await mount(
    h(
      AuthProvider,
      null,
      h(
        ProjectProvider,
        null,
        h(ProjectSettingsDialog, { open: true, onClose: vi.fn() }),
        h(UnsavedPrompt),
      ),
    ),
  );
  await waitFor(() => hasButton(en.project.settingsTabSecurity));
  await click(button(en.project.settingsTabSecurity));
  await waitFor(() => document.querySelector('[role="switch"]') !== null);
  return server;
}

const shows = (text: string) =>
  document.querySelector('[role="dialog"]')!.textContent!.includes(text);
const ruleSwitch = (name: string) => switchNamed(en.project.commandPolicyRuleSwitch(name));
const isOn = (name: string) => ruleSwitch(name).getAttribute("aria-checked") === "true";
/** The text of every row that says its pattern does not compile. */
const markedRows = () =>
  [...document.querySelectorAll('[data-slot="item"] [role="alert"]')].map(
    (line) => line.closest('[data-slot="item"]')!.textContent ?? "",
  );
/** Each card's heading with its rows' names. */
const cards = () =>
  [...document.querySelectorAll('[data-slot="inset-group"]')]
    .map((card) => ({
      title: card.querySelector('[data-slot="inset-group-label"]')?.textContent ?? "",
      rows: [...card.querySelectorAll('[data-slot="item-title"]')].map((t) => t.textContent),
    }))
    .filter((card) => card.title !== "");

describe("the command policy's rules", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("shows the factory rules as sentences by subject, and saves them blocking the same", async () => {
    const own: CommandPolicyRuleDto = { name: "no-curl", pattern: "curl ", enabled: true };
    const server = await openSecurityPage([...FACTORY, own], { defaultRules: FACTORY });
    expect(cards().map((c) => c.title)).toEqual([
      en.project.commandPolicyOwnRules,
      en.project.commandPolicyGroups.files,
      en.project.commandPolicyGroups.publish,
      en.project.commandPolicyGroups.windows,
    ]);
    expect(cards()[0]!.rows).toEqual(["no-curl"]);
    const sentences = FACTORY.map((r) => en.project.commandPolicySentences[r.name]);
    expect(
      cards()
        .slice(1)
        .flatMap((c) => c.rows)
        .sort(),
    ).toEqual([...sentences].sort());
    // No pattern on the page: it is in the editor.
    for (const r of FACTORY) expect(shows(r.pattern)).toBe(false);

    await click(ruleSwitch("no-curl"));
    await waitFor(() => server.policyPuts().length === 1);
    const sent = (server.policyPuts()[0] as { rules: CommandPolicyRuleDto[] }).rules;
    expect(sent).toEqual([...FACTORY, { ...own, enabled: false }]);
    expect(decisions(sent)).toEqual(decisions(FACTORY));
  });

  it("gives every switch and edit button a name of its own", async () => {
    await openSecurityPage(FACTORY, { defaultRules: FACTORY });
    const names = [...document.querySelectorAll('[data-slot="item"] [aria-label]')].map((e) =>
      e.getAttribute("aria-label"),
    );
    expect(names.length).toBeGreaterThanOrEqual(FACTORY.length * 2);
    expect(new Set(names).size).toBe(names.length);
  });

  it("writes a switch without the edits that wait for Save beside it", async () => {
    const server = await openSecurityPage(FACTORY, { defaultRules: FACTORY });
    expect(hasButton(en.common.save)).toBe(false);
    await click(
      button(
        en.project.commandPolicyEditRuleNamed(
          en.project.commandPolicySentences["package-publish"]!,
        ),
      ),
    );
    await click(button(en.project.commandPolicyDeleteRule));
    expect(hasButton(en.common.save)).toBe(true);

    await click(ruleSwitch(en.project.commandPolicySentences["gh-release"]!));
    await waitFor(() => server.policyPuts().length === 1);
    const off = FACTORY.map((r) => (r.name === "gh-release" ? { ...r, enabled: false } : r));
    expect((server.policyPuts()[0] as { rules: unknown[] }).rules).toEqual(off);
    // The deletion still waits, and Save then sends both.
    await waitFor(() => !button(en.common.save).disabled);
    await click(button(en.common.save));
    await waitFor(() => server.policyPuts().length === 2);
    expect((server.policyPuts()[1] as { rules: unknown[] }).rules).toEqual(
      off.filter((r) => r.name !== "package-publish"),
    );
    await waitFor(() => !hasButton(en.common.save));
  });

  it("turns off exactly the rule whose switch is pressed", async () => {
    const server = await openSecurityPage(FACTORY, { defaultRules: FACTORY });
    await click(ruleSwitch(en.project.commandPolicySentences["git-push-force"]!));
    await waitFor(() => server.policyPuts().length === 1);
    const sent = (server.policyPuts()[0] as { rules: CommandPolicyRuleDto[] }).rules;
    expect(sent).toEqual(
      FACTORY.map((r) => (r.name === "git-push-force" ? { ...r, enabled: false } : r)),
    );
  });

  it("reads a factory rule somebody changed by its own words", async () => {
    const changed = { ...FACTORY[0]!, pattern: "rm " };
    await openSecurityPage([changed, ...FACTORY.slice(1)], { defaultRules: FACTORY });
    expect(cards()[0]).toEqual({
      title: en.project.commandPolicyOwnRules,
      rows: [changed.description],
    });
  });

  it("is the switch and its sentence while it is off", async () => {
    await openSecurityPage(FACTORY, { defaultRules: FACTORY, enabled: false });
    expect(shows(en.project.commandPolicyEnableInfo)).toBe(true);
    expect(document.querySelectorAll('[role="dialog"] [role="switch"]')).toHaveLength(1);
    expect(hasButton(en.project.commandPolicyAddRule)).toBe(false);
  });

  it("puts a rule that is added at the head of the list, and takes one off from its editor", async () => {
    const server = await openSecurityPage();
    await click(button(en.project.commandPolicyAddRule));
    await type(field(en.project.commandPolicyRuleName), "no-curl");
    await type(field(en.project.commandPolicyRulePattern), "curl ");
    await click(button(en.project.commandPolicyApplyRule));
    expect(cards()[0]!.rows[0]).toBe("no-curl");

    await click(button(en.project.commandPolicyEditRuleNamed("rule-05")));
    await click(button(en.project.commandPolicyDeleteRule));
    expect(shows("rule-05")).toBe(false);
    await click(button(en.common.save));
    await waitFor(() => server.policyPuts().length === 1);
    const sent = (server.policyPuts()[0] as { rules: CommandPolicyRuleDto[] }).rules;
    expect(sent.map((r) => r.name)).toEqual([
      "no-curl",
      ...RULES.map((r) => r.name).filter((name) => name !== "rule-05"),
    ]);
  });

  it("names the rule whose pattern the server refuses on its row, and keeps the draft", async () => {
    const server = await openSecurityPage();
    server.refuseNextPolicy(() =>
      json(
        {
          error: {
            code: "invalid_rule_pattern",
            message: 'Rule "rule-12" has an invalid regular expression: Invalid group.',
            details: { rule: "rule-12", index: "11", reason: "Invalid group" },
          },
        },
        400,
      ),
    );
    const was = isOn("rule-01");
    await click(ruleSwitch("rule-01"));
    await waitFor(() => markedRows().length > 0);
    const marked = markedRows();
    expect(marked).toHaveLength(1);
    expect(marked[0]).toContain("rule-12");
    expect(marked[0]).toContain(en.project.commandPolicyPatternRejectedHint("Invalid group"));
    // Nothing was stored, so the switch is back where it was.
    expect(isOn("rule-01")).toBe(was);
    expect(hasButton(en.common.save)).toBe(false);
  });

  it("marks a stored rule the server cannot compile, with its reason, until its pattern is edited", async () => {
    const rules = RULES.map((r) => ({ ...r }));
    rules[2] = { ...rules[2]!, patternError: "Invalid group" };
    await openSecurityPage(rules);

    const marked = markedRows();
    expect(marked).toHaveLength(1);
    expect(marked[0]).toContain("rule-03");
    expect(marked[0]).toContain(en.project.commandPolicyRuleSkipped("Invalid group"));

    await click(button(en.project.commandPolicyEditRuleNamed("rule-03")));
    await type(field(en.project.commandPolicyRulePattern), "fixed-pattern");
    await click(button(en.project.commandPolicyApplyRule));
    expect(markedRows()).toEqual([]);
  });
});

describe("the sentences of the factory rules", () => {
  const caughtBy = (command: string) =>
    FACTORY.filter((r) => new RegExp(r.pattern).test(command)).map((r) => r.name);
  const examples = FACTORY_RULE_GROUPS.flatMap(({ rules }) =>
    Object.entries(rules as Record<string, readonly string[]>),
  );

  it("there is one for every factory rule, in both languages, and none for a rule there is not", () => {
    const names = FACTORY.map((r) => r.name).sort();
    expect(examples.map(([name]) => name).sort()).toEqual(names);
    for (const dict of [zh, en]) {
      expect(Object.keys(dict.project.commandPolicySentences).sort()).toEqual(names);
    }
  });

  it("every example is a command that very rule catches, and no other", () => {
    for (const [name, commands] of examples) {
      for (const command of commands)
        expect([command, caughtBy(command)]).toEqual([command, [name]]);
    }
  });

  it("every factory rule asks, as no row says it refuses", () => {
    expect(FACTORY.filter((r) => r.action !== "ask")).toEqual([]);
  });
});
