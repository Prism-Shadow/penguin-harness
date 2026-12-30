// @vitest-environment jsdom
/**
 * The command policy's master switch on the Project settings' security page
 * (components/layout/project-dialogs.tsx): an instant control beside the rule list's draft.
 *
 * - Flipping it writes at once, alone: the PUT carries the rules as stored with the flag
 *   flipped, never the rule list being edited — an applied but unsaved rule stays in the list,
 *   still waiting for Save.
 * - A refused write puts the switch back as it was.
 * - The rule list's Save waits until the list differs from what is stored.
 * - The built-in deletion check shares the rule draft, survives a master switch
 *   change, and is the only check enabled after restoring the factory defaults.
 * - With the plugin stopped, its saved setting survives edits to other rules.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import {
  setActiveStrings,
  zh,
  en,
  UnsavedPrompt,
  AuthProvider,
  ProjectProvider,
} from "@prismshadow/penguin-web/internal";
import { ProjectSettingsDialog } from "@prismshadow/penguin-library-project/web/projects/project-dialogs/project-settings-dialog";
import {
  FACTORY_RULE,
  projectSettingsServer,
} from "@prismshadow/penguin-web/test-helpers/project-settings";
import {
  button,
  click,
  dialogs,
  field,
  hasButton,
  mount,
  switchNamed,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

async function openSecurityPage(dryRunAvailable = true) {
  const server = projectSettingsServer(undefined, { dryRunAvailable });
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
  await waitFor(() => hasButton(en.project.commandPolicyAddRule));
  return server;
}

const masterSwitch = () => switchNamed(en.project.commandPolicyEnable);
const checkSwitch = (name = en.project.commandPolicyDryRun) =>
  switchNamed(en.project.commandPolicyRuleSwitch(name));
const listShows = (text: string) =>
  document.querySelector('[role="dialog"]')!.textContent!.includes(text);

describe("the command policy's master switch", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("writes the stored rules with the flag flipped, and leaves an unsaved rule in the list", async () => {
    const server = await openSecurityPage();
    expect(button(en.common.save).disabled).toBe(true);
    await click(button(en.project.commandPolicyAddRule));
    await type(field(en.project.commandPolicyRuleName), "no-curl");
    await type(field(en.project.commandPolicyRulePattern), "curl ");
    await click(button(en.project.commandPolicyApplyRule));
    expect(button(en.common.save).disabled).toBe(false);

    await click(masterSwitch());
    await waitFor(() => server.policyPuts().length === 1);
    expect(server.policyPuts()[0]).toEqual({ enabled: false, dryRun: true, rules: [FACTORY_RULE] });
    expect(masterSwitch().getAttribute("aria-checked")).toBe("false");
    expect(listShows("no-curl")).toBe(true);
    expect(button(en.common.save).disabled).toBe(false);
  });

  it("goes back to the stored state when the write is refused", async () => {
    const server = await openSecurityPage();
    server.refuseNextPolicy();
    await click(masterSwitch());
    await waitFor(() => server.policyPuts().length === 1);
    await waitFor(() => masterSwitch().getAttribute("aria-checked") === "true");
    expect(server.policy().enabled).toBe(true);
  });

  it("saves the deletion check with the rule list and restores it as the only enabled rule", async () => {
    const server = await openSecurityPage();
    expect(hasButton(en.project.commandPolicyEditRuleNamed(en.project.commandPolicyDryRun))).toBe(
      false,
    );
    expect(hasButton(en.project.commandPolicyDeleteRuleNamed(en.project.commandPolicyDryRun))).toBe(
      false,
    );
    await click(checkSwitch());
    expect(server.policyPuts()).toHaveLength(0);
    await click(masterSwitch());
    await waitFor(() => !masterSwitch().disabled);
    expect(server.policy().dryRun).toBe(true);
    expect(checkSwitch().disabled).toBe(true);
    await click(masterSwitch());
    await waitFor(() => !masterSwitch().disabled);
    expect(checkSwitch().getAttribute("aria-checked")).toBe("false");
    await click(button(en.common.save));
    await waitFor(() => server.policy().dryRun === false);

    await click(button(en.project.commandPolicyRestore));
    const confirm = [...dialogs().at(-1)!.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === en.project.commandPolicyRestore,
    )!;
    await click(confirm);
    expect(server.policy().dryRun).toBe(false);
    expect(checkSwitch().getAttribute("aria-checked")).toBe("true");
    expect(checkSwitch(FACTORY_RULE.name).getAttribute("aria-checked")).toBe("false");
    await click(button(en.common.save));
    await waitFor(() => server.policy().dryRun);
    expect(server.policy().rules).toEqual([{ ...FACTORY_RULE, enabled: false }]);
  });

  it("keeps the saved deletion check while the plugin is unavailable", async () => {
    const server = await openSecurityPage(false);
    expect(listShows(en.project.commandPolicyDryRunUnavailable)).toBe(true);
    expect(checkSwitch().disabled).toBe(true);
    await click(checkSwitch(FACTORY_RULE.name));
    await click(button(en.common.save));
    await waitFor(() => server.policyPuts().length === 1);
    expect(server.policyPuts()[0]).toEqual({
      enabled: true,
      dryRun: true,
      rules: [{ ...FACTORY_RULE, enabled: false }],
    });
  });
});
