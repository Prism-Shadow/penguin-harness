// @vitest-environment jsdom
/**
 * Project settings over a config file that states a permission in a way nobody can read. The server
 * already applies the stricter reading; the page says which line it is and what applies instead.
 *
 * - Given a misspelled approval mode, the Defaults page shows "Always ask" with the line as the file
 *   has it, and Save is open at once: it writes the mode shown, and the notice goes.
 * - Given a member of the Project, the same line stands under the read-only defaults.
 * - Given a command policy whose switch, rule list or rule cannot be read, the Security page names
 *   each, and Save writes the switch and rules shown in their place. A rule without a pattern stays
 *   named: it stays in the file.
 * - Given only a rule without a pattern, Save waits for an edit, and with the policy switched off
 *   the line about it is not dimmed with the list.
 * - Given a file that reads whole, neither page has such a line and Save waits for an edit.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement as h, type ReactNode } from "react";
import {
  setActiveStrings,
  zh,
  en,
  UnsavedPrompt,
  AuthProvider,
  MachinesProvider,
  ProjectProvider,
  SessionsProvider,
} from "@prismshadow/penguin-web/internal";
import { ProjectSettingsDialog } from "@prismshadow/penguin-library-project/web/projects/project-dialogs/project-settings-dialog";
import { ChatDefaultsSection } from "@prismshadow/penguin-library-project/web/projects/project-dialogs/chat-defaults-section";
import {
  FACTORY_RULE,
  projectSettingsServer,
} from "@prismshadow/penguin-web/test-helpers/project-settings";
import {
  button,
  click,
  hasButton,
  mount,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

// A stored level too: one that is only shown keeps Save open by itself.
const UNREAD_MODE = {
  thinkingLevel: "medium",
  approvalMode: "always-ask",
  approvalModeUnread: 'approval_mode = "alway-ask"',
} as const;

const shows = (text: string) => document.body.textContent!.includes(text);

/** The providers the settings live under (the Workspace picker reads the machines and Sessions). */
const inApp = (...children: ReactNode[]) =>
  h(
    AuthProvider,
    null,
    h(ProjectProvider, null, h(MachinesProvider, null, h(SessionsProvider, null, ...children))),
  );

async function open(tab: string, ready: () => boolean) {
  await mount(inApp(h(ProjectSettingsDialog, { open: true, onClose: vi.fn() }), h(UnsavedPrompt)));
  await waitFor(() => hasButton(tab));
  await click(button(tab));
  await waitFor(ready);
}
const openDefaults = () => open(en.project.settingsTabDefaults, () => shows(en.chat.approvalMode));
const openSecurity = () =>
  open(en.project.settingsTabSecurity, () => hasButton(en.project.commandPolicyAddRule));

describe("a permission the Project's config file misspells", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("is named on the Defaults page, and Save writes the mode that stands in for it", async () => {
    const server = projectSettingsServer(undefined, { chatDefaults: UNREAD_MODE });
    await openDefaults();
    const notice = en.project.chatDefaultsApprovalUnread(UNREAD_MODE.approvalModeUnread);
    expect(shows(notice)).toBe(true);
    expect(shows(en.chat.approvalModeNames["always-ask"]!)).toBe(true);

    await click(button(en.common.save));
    await waitFor(() => server.defaultsPuts().length === 1);
    expect(server.defaultsPuts()[0]).toEqual({
      thinkingLevel: "medium",
      approvalMode: "always-ask",
    });
    await waitFor(() => !shows(notice));
    expect(button(en.common.save).disabled).toBe(true);
  });

  it("is named to a member, who cannot change it", async () => {
    projectSettingsServer(undefined, { chatDefaults: UNREAD_MODE });
    await mount(inApp(h(ChatDefaultsSection, { projectId: "p1", isOwner: false })));
    await waitFor(() => shows(en.project.chatDefaultsAgent));
    expect(shows(en.project.chatDefaultsApprovalUnread(UNREAD_MODE.approvalModeUnread))).toBe(true);
  });

  it("is named on the Security page, and Save writes the switch and rules shown in its place", async () => {
    const server = projectSettingsServer(undefined, {
      unreadPolicy: {
        enabled: 'enabled = "ture"',
        rules: 'rules = "strict"',
        noPattern: ["no-push", "rule 3"],
      },
    });
    await openSecurity();
    const notices = [
      en.project.commandPolicySwitchUnread('enabled = "ture"'),
      en.project.commandPolicyRulesUnread('rules = "strict"'),
    ];
    const noPattern = en.project.commandPolicyRulesNoPattern(["no-push", "rule 3"]);
    for (const notice of [...notices, noPattern]) expect(shows(notice)).toBe(true);

    await click(button(en.common.save));
    await waitFor(() => server.policyPuts().length === 1);
    expect(server.policyPuts()[0]).toEqual({ enabled: true, rules: [FACTORY_RULE] });
    await waitFor(() => !notices.some(shows));
    expect(shows(noPattern)).toBe(true);
    expect(button(en.common.save).disabled).toBe(true);
  });

  it("a rule without a pattern gives Save nothing to do, and its line is readable with the policy off", async () => {
    const server = projectSettingsServer(undefined, { unreadPolicy: { noPattern: ["no-push"] } });
    await openSecurity();
    const text = en.project.commandPolicyRulesNoPattern(["no-push"]);
    const line = () => [...document.querySelectorAll("span")].find((el) => el.textContent === text);
    expect(line()).toBeDefined();
    expect(button(en.common.save).disabled).toBe(true);

    await click(document.querySelector<HTMLElement>('[role="switch"]')!);
    await waitFor(() => server.policyPuts().length === 1);
    await waitFor(() => button(en.project.commandPolicyAddRule).disabled);
    expect(button(en.project.commandPolicyAddRule).closest(".opacity-50")).not.toBeNull();
    expect(line()!.closest(".opacity-50")).toBeNull();
  });

  it("has no line, and leaves Save waiting, when the file reads whole", async () => {
    projectSettingsServer(undefined, {
      chatDefaults: { thinkingLevel: "medium", approvalMode: "always-ask" },
    });
    await openDefaults();
    expect(shows("config file")).toBe(false);
    expect(button(en.common.save).disabled).toBe(true);
    await unmountAll();
    await openSecurity();
    expect(shows("config file")).toBe(false);
    expect(button(en.common.save).disabled).toBe(true);
  });
});
