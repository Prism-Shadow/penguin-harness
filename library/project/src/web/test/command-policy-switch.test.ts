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
 *
 * The policy can change behind the page: in the file, which a note on it points at, or on another
 * page. What was added there is never dropped without a word.
 *
 * - Flipping the switch then writes the rules as they are now.
 * - With an unsaved edit neither the switch nor Save writes: the page says so and keeps the edit,
 *   and the next Save replaces the policy.
 * - Coming back to the window shows the policy as it is now, unless something is being edited.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { toastStore } from "@prismshadow/penguin-ui";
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
  field,
  hasButton,
  mount,
  run,
  settle,
  switchNamed,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

async function openSecurityPage() {
  const server = projectSettingsServer();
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
const listShows = (text: string) =>
  document.querySelector('[role="dialog"]')!.textContent!.includes(text);

describe("the command policy's master switch", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  beforeEach(() => toastStore.setState({ items: [] }));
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
    expect(server.policyPuts()[0]).toEqual({ enabled: false, rules: [FACTORY_RULE] });
    expect(masterSwitch().getAttribute("aria-checked")).toBe("false");
    expect(listShows("no-curl")).toBe(true);
    expect(button(en.common.save).disabled).toBe(false);
  });

  const CORRECTED = { name: "no-push", pattern: "git push", enabled: true };
  /** The rule is corrected in the file while the page is open. */
  const correctInFile = (server: Awaited<ReturnType<typeof openSecurityPage>>) =>
    server.changePolicy({ rules: [FACTORY_RULE, CORRECTED] });
  const addRule = async () => {
    await click(button(en.project.commandPolicyAddRule));
    await type(field(en.project.commandPolicyRuleName), "no-curl");
    await type(field(en.project.commandPolicyRulePattern), "curl ");
    await click(button(en.project.commandPolicyApplyRule));
  };
  const names = (rules: { name: string }[]) => rules.map((r) => r.name);
  const toasts = () => toastStore.getState().items.map((item) => item.text);

  it("keeps a rule that appeared since the page read the list", async () => {
    const server = await openSecurityPage();
    correctInFile(server);
    await click(masterSwitch());
    await waitFor(() => server.policy().enabled === false);
    expect(names(server.policy().rules)).toEqual([FACTORY_RULE.name, "no-push"]);
    await waitFor(() => listShows("no-push"));
    expect(toasts()).toEqual([]);
  });

  it.each(["Save", "the switch"])(
    "writes nothing over such a rule with an edit unsaved, whether by %s, until Save is pressed again",
    async (by) => {
      const server = await openSecurityPage();
      await addRule();
      correctInFile(server);
      await click(by === "Save" ? button(en.common.save) : masterSwitch());
      await waitFor(() => toasts().includes(en.project.commandPolicyChanged));
      expect(names(server.policy().rules)).toEqual([FACTORY_RULE.name, "no-push"]);
      expect(server.policy().enabled).toBe(true);
      expect(listShows("no-curl")).toBe(true);

      await waitFor(() => !button(en.common.save).disabled);
      await click(button(en.common.save));
      await waitFor(() => server.policy().rules[0]?.name === "no-curl");
      expect(names(server.policy().rules)).toEqual(["no-curl", FACTORY_RULE.name]);
    },
  );

  it("shows the policy as it is now when the window comes back, but never under an edit", async () => {
    const server = await openSecurityPage();
    correctInFile(server);
    await run(() => window.dispatchEvent(new Event("focus")));
    await waitFor(() => listShows("no-push"));
    expect(button(en.common.save).disabled).toBe(true);

    await addRule();
    server.changePolicy({ rules: [FACTORY_RULE] });
    await run(() => window.dispatchEvent(new Event("focus")));
    await settle();
    expect(listShows("no-push")).toBe(true);
    expect(listShows("no-curl")).toBe(true);
  });

  it("goes back to the stored state when the write is refused", async () => {
    const server = await openSecurityPage();
    server.refuseNextPolicy();
    await click(masterSwitch());
    await waitFor(() => server.policyPuts().length === 1);
    await waitFor(() => masterSwitch().getAttribute("aria-checked") === "true");
    expect(server.policy().enabled).toBe(true);
  });
});
