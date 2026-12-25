// @vitest-environment jsdom
/**
 * Adding a rule on the Project settings security page (library/project/src/web/projects/project-dialogs/security-policy-section.tsx).
 *
 * - The rule editor puts the caret in its first field (the rule's name) and nowhere else, so
 *   opening the form is never silent.
 * - A rule added as the editor opens (Ask, the default, as for every factory rule) is saved with
 *   `action: "ask"`, and its row then says it asks first.
 * - A rule switched to "Deny" is saved with no action, as the server stores a refusal, and its row
 *   carries no mark.
 * - Editing a stored rule that refuses (no action stored) and applying it keeps it refusing: the
 *   new rule's default must not turn an existing refusal into a question.
 * - Escape in an open rule takes back that rule alone, with its old value, and gives the focus to
 *   the button that opened it. The next Escape closes the settings.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProjectSettingsDialog } from "@prismshadow/penguin-library-project/web/projects/project-dialogs/project-settings-dialog";
import { RuleEditor } from "@prismshadow/penguin-library-project/web/projects/project-dialogs/security-policy-section";
import {
  setActiveStrings,
  zh,
  en,
  UnsavedPrompt,
  AuthProvider,
  ProjectProvider,
} from "@prismshadow/penguin-web/internal";
import {
  FACTORY_RULE,
  projectSettingsServer,
} from "@prismshadow/penguin-web/test-helpers/project-settings";
import {
  button,
  click,
  field,
  hasButton,
  mount,
  pressEscape,
  type,
  unmountAll,
  waitFor,
  waitForMotion,
} from "@prismshadow/penguin-web/test-helpers/dom";

describe("command policy: adding a rule", () => {
  it("puts the caret in the first field, so the form is not silently opened", () => {
    const html = renderToStaticMarkup(
      h(RuleEditor, { initial: null, onApply: () => {}, onCancel: () => {} }),
    );
    // Exactly one field takes focus on mount, and it is the first one — the rule's name.
    expect(html.match(/autofocus/g) ?? []).toHaveLength(1);
    expect(/<input\b[^>]*>/.exec(html)?.[0] ?? "").toContain("autofocus");
  });
});

describe("command policy: what a new rule does on a hit", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  async function openSecurityPage(onClose = vi.fn()) {
    const server = projectSettingsServer();
    await mount(
      h(
        AuthProvider,
        null,
        h(
          ProjectProvider,
          null,
          h(ProjectSettingsDialog, { open: true, onClose }),
          h(UnsavedPrompt),
        ),
      ),
    );
    await waitFor(() => hasButton(en.project.settingsTabSecurity));
    await click(button(en.project.settingsTabSecurity));
    await waitFor(() => hasButton(en.project.commandPolicyAddRule));
    return server;
  }

  /** Adds a rule, choosing Deny when asked to and leaving the editor's default otherwise. */
  async function addRule(name: string, pattern: string, deny: boolean) {
    await click(button(en.project.commandPolicyAddRule));
    await type(field(en.project.commandPolicyRuleName), name);
    await type(field(en.project.commandPolicyRulePattern), pattern);
    if (deny) await click(radio(en.project.commandPolicyActionDeny));
    await click(button(en.project.commandPolicyApplyRule));
  }

  /** An option of the editor's action choice (a segmented control: one radio per option). */
  const radio = (name: string) => {
    const found = [...document.querySelectorAll('[role="radio"]')].find(
      (r) => r.textContent?.trim() === name,
    );
    if (found === undefined) throw new Error(`no option named ${JSON.stringify(name)}`);
    return found;
  };

  const dialogText = () => document.querySelector('[role="dialog"]')!.textContent!;

  /** The row that reads as `title`. */
  const rowOf = (title: string) =>
    [...document.querySelectorAll('[data-slot="item"]')].find(
      (row) => row.querySelector('[data-slot="item-title"]')?.textContent === title,
    )?.textContent;

  it("Apply on an empty rule names its name and pattern under them, and adds nothing", async () => {
    const server = await openSecurityPage();
    await click(button(en.project.commandPolicyAddRule));
    expect(button(en.project.commandPolicyApplyRule).disabled).toBe(false);
    await click(button(en.project.commandPolicyApplyRule));
    expect(dialogText()).toContain(en.project.commandPolicyRuleNameRequired);
    expect(dialogText()).toContain(en.project.commandPolicyRulePatternRequired);
    expect(field(en.project.commandPolicyRuleName).getAttribute("aria-invalid")).toBe("true");
    expect(server.policyPuts()).toEqual([]);
    await type(field(en.project.commandPolicyRuleName), "no-curl");
    expect(dialogText()).not.toContain(en.project.commandPolicyRuleNameRequired);
  });

  it("a rule added as the editor opens is saved asking, and its row does not say it refuses", async () => {
    const server = await openSecurityPage();
    await addRule("ask-deploy", "fly deploy", false);
    expect(rowOf("ask-deploy")).not.toContain(en.project.commandPolicyActionDeny);
    await click(button(en.common.save));
    await waitFor(() => server.policyPuts().length === 1);

    const body = server.policyPuts()[0] as { rules: unknown[] };
    expect(body.rules[0]).toEqual({
      name: "ask-deploy",
      pattern: "fly deploy",
      enabled: true,
      action: "ask",
    });
  });

  it("a rule switched to Deny is saved refusing, with no action stored", async () => {
    const server = await openSecurityPage();
    await addRule("no-curl", "curl ", true);
    expect(rowOf("no-curl")).toContain(en.project.commandPolicyActionDeny);
    await click(button(en.common.save));
    await waitFor(() => server.policyPuts().length === 1);

    const body = server.policyPuts()[0] as { rules: unknown[] };
    expect(body.rules[0]).toEqual({ name: "no-curl", pattern: "curl", enabled: true });
  });

  it("Escape takes back the open rule, and only then closes the settings", async () => {
    const onClose = vi.fn();
    await openSecurityPage(onClose);
    const edit = en.project.commandPolicyEditRuleNamed(FACTORY_RULE.name);
    button(edit).focus();
    await click(button(edit));
    await type(field(en.project.commandPolicyRuleName), "another-name");
    await pressEscape();
    // The row's editor fades out before it goes.
    await waitForMotion(() => !hasButton(en.project.commandPolicyApplyRule));
    await waitForMotion(() => document.activeElement === button(edit));
    expect(document.activeElement).toBe(button(edit));
    expect(hasButton(en.project.commandPolicyApplyRule)).toBe(false);
    expect(hasButton(en.common.discard)).toBe(false);
    expect(dialogText()).toContain(FACTORY_RULE.name);
    expect(dialogText()).not.toContain("another-name");

    button(en.project.commandPolicyAddRule).focus();
    await click(button(en.project.commandPolicyAddRule));
    await pressEscape();
    await waitForMotion(() => document.activeElement === button(en.project.commandPolicyAddRule));
    expect(hasButton(en.project.commandPolicyApplyRule)).toBe(false);
    expect(document.activeElement).toBe(button(en.project.commandPolicyAddRule));
    expect(onClose).not.toHaveBeenCalled();

    await pressEscape();
    await waitFor(() => onClose.mock.calls.length > 0);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("editing a stored refusal keeps it refusing", async () => {
    const server = await openSecurityPage();
    await click(button(en.project.commandPolicyEditRuleNamed(FACTORY_RULE.name)));
    await type(field(en.project.commandPolicyRuleDesc), "Wipes the disk");
    await click(button(en.project.commandPolicyApplyRule));
    expect(rowOf("Wipes the disk")).toContain(en.project.commandPolicyActionDeny);
    await click(button(en.common.save));
    await waitFor(() => server.policyPuts().length === 1);

    const body = server.policyPuts()[0] as { rules: unknown[] };
    expect(body.rules[0]).toEqual({ ...FACTORY_RULE, description: "Wipes the disk" });
  });
});
