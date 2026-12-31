// @vitest-environment jsdom
/**
 * The Project settings' security page: what it writes decides which commands wait or are refused.
 *
 * - Given a list, a switch writes itself with the stored rules; edits beside it wait for Save, and
 *   Save sends the list in its order, every rule as it was but for the edit.
 * - Given a new rule, it asks unless Deny was chosen; editing a refusal keeps it refusing.
 * - Given a refused write, the switch goes back and the rule it was refused over says why, there
 *   alone.
 * - A member, and an owner with the policy off, read every rule: what it matches, and whether it
 *   asks or refuses.
 * - Given the name a request for approval gives, the factory rule that has it is found.
 * - Given a rule the server can't compile, or a policy nobody can read, the page says so. A rule
 *   without a pattern stays in the file, so it gives Save nothing to do.
 * - Given a policy changed meanwhile, in the file or on another page, nothing that was added there is
 *   dropped without a word: a switch is written over the rules as they are now; beside an unsaved
 *   edit nothing is written, the page says so, and the next Save replaces the policy.
 * - Coming back to the window shows the policy as it is now, unless something is being edited, or was
 *   written while that read was out.
 * - A factory rule reads as our sentence only while it is unchanged, and the sentence's example is a
 *   command that very rule catches.
 */
import { DEFAULT_COMMAND_POLICY_RULES } from "@prismshadow/penguin-core";
import type { CommandPolicyRuleDto } from "@prismshadow/penguin-server/api";
import { en, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";
import {
  button,
  click,
  field,
  hasButton,
  pressEscape,
  run,
  settle,
  switchNamed,
  type,
  unmountAll,
  waitFor,
  waitForMotion,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { holdNextRead, json } from "@prismshadow/penguin-web/test-helpers/fetch";
import { hearToasts } from "@prismshadow/penguin-web/test-helpers/toasts";
import {
  FACTORY_RULE,
  projectSettingsServer,
} from "@prismshadow/penguin-web/test-helpers/project-settings";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { FACTORY_RULE_GROUPS } from "../projects/project-dialogs/command-policy-table";
import { openProjectSettings } from "./open-project-settings";

const T = en.project;
/** The factory rules as the server hands them out. */
const FACTORY: CommandPolicyRuleDto[] = DEFAULT_COMMAND_POLICY_RULES.map((r) => ({
  ...r,
  enabled: r.enabled ?? true,
}));
const SENTENCE = T.commandPolicySentences;

async function open(
  rules: CommandPolicyRuleDto[] = [FACTORY_RULE],
  stored: Parameters<typeof projectSettingsServer>[1] = {},
  onClose?: () => void,
) {
  const server = projectSettingsServer(rules, stored);
  await openProjectSettings("security", onClose);
  await waitFor(() => rules.every((r) => shows(r.name) || SENTENCE[r.name] !== undefined));
  await waitFor(() => document.querySelector('[role="switch"]') !== null);
  /** The rules of the nth write. */
  const sent = async (n: number) => {
    await waitFor(() => server.policyPuts().length === n);
    return (server.policyPuts()[n - 1] as { rules: CommandPolicyRuleDto[] }).rules;
  };
  return { server, sent };
}

async function edit(rule: { name?: string; pattern?: string; deny?: boolean }) {
  if (rule.name !== undefined) await type(field(T.commandPolicyRuleName), rule.name);
  if (rule.pattern !== undefined) await type(field(T.commandPolicyRulePattern), rule.pattern);
  if (rule.deny) {
    const radios = [...document.querySelectorAll('[role="radio"]')];
    await click(radios.find((r) => r.textContent === T.commandPolicyActionDeny)!);
  }
  await click(button(T.commandPolicyApplyRule));
}
const save = () => click(button(en.common.save));
const shows = (text: string) =>
  document.querySelector('[role="dialog"]')!.textContent!.includes(text);
const ruleSwitch = (name: string) => switchNamed(T.commandPolicyRuleSwitch(name));
const isOn = (control: Element) => control.getAttribute("aria-checked") === "true";
const isLocked = (control: Element) => control.hasAttribute("data-disabled");
/** The rows, each by the text it starts with. */
const row = (title: string) =>
  [...document.querySelectorAll('[data-slot="item"]')].find((r) => r.textContent?.startsWith(title))
    ?.textContent;

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(unmountAll);

it("writes a switch alone, and the edits beside it with Save", async () => {
  const { sent } = await open(FACTORY, { defaultRules: FACTORY });
  await click(button(T.commandPolicyEditRuleNamed(SENTENCE["package-publish"]!)));
  await click(button(T.commandPolicyDeleteRule));

  await click(ruleSwitch(SENTENCE["gh-release"]!));
  const off = FACTORY.map((r) => (r.name === "gh-release" ? { ...r, enabled: false } : r));
  expect(await sent(1)).toEqual(off);
  await waitFor(() => !button(en.common.save).disabled);

  await save();
  expect(await sent(2)).toEqual(off.filter((r) => r.name !== "package-publish"));
  await waitFor(() => !hasButton(en.common.save));
});

it("writes the master switch with the stored rules, and puts it back when refused", async () => {
  const { server } = await open();
  const master = () => switchNamed(T.commandPolicyEnable);
  await click(button(T.commandPolicyAddRule));
  await edit({ name: "no-curl", pattern: "curl" });
  await click(master());
  await waitFor(() => server.policyPuts().length === 1);
  expect(server.policyPuts()[0]).toEqual({ enabled: false, rules: [FACTORY_RULE] });
  // The rule that was not saved is still there, and still waits.
  expect(shows("no-curl")).toBe(true);
  await waitFor(() => !button(en.common.save).disabled);

  server.refuseNextPolicy();
  await click(master());
  await waitFor(() => server.policyPuts().length === 2);
  await waitFor(() => !isOn(master()));
});

it("saves a new rule first and asking, one switched to Deny refusing", async () => {
  const { sent } = await open();
  await click(button(T.commandPolicyAddRule));
  await edit({ name: "ask-deploy", pattern: "fly deploy" });
  await click(button(T.commandPolicyAddRule));
  await edit({ name: "no-curl", pattern: "curl", deny: true });
  expect(row("no-curl")).toContain(T.commandPolicyActionDeny);
  expect(row("ask-deploy")).toContain(T.commandPolicyActionAsk);
  await save();
  expect(await sent(1)).toEqual([
    { name: "no-curl", pattern: "curl", enabled: true },
    { name: "ask-deploy", pattern: "fly deploy", enabled: true, action: "ask" },
    FACTORY_RULE,
  ]);
});

it("keeps a stored refusal refusing when it is edited", async () => {
  const { sent } = await open();
  await click(button(T.commandPolicyEditRuleNamed(FACTORY_RULE.name)));
  await edit({ pattern: "rm -rf" });
  await save();
  expect(await sent(1)).toEqual([{ ...FACTORY_RULE, pattern: "rm -rf" }]);
});

it("takes back only the open rule on Escape, and asks first once something was typed", async () => {
  const onClose = vi.fn();
  await open(undefined, undefined, onClose);
  const editRule = () => click(button(T.commandPolicyEditRuleNamed(FACTORY_RULE.name)));
  await editRule();
  await pressEscape();
  await waitForMotion(() => !hasButton(T.commandPolicyApplyRule));

  await editRule();
  await type(field(T.commandPolicyRuleName), "another-name");
  await pressEscape();
  await click(button(en.common.keepEditing));
  expect(field(T.commandPolicyRuleName).value).toBe("another-name");
  await pressEscape();
  await click(button(en.common.discard));
  await waitForMotion(() => !hasButton(T.commandPolicyApplyRule));
  expect(shows(FACTORY_RULE.name)).toBe(true);
  expect(onClose).not.toHaveBeenCalled();
  await pressEscape();
  await waitFor(() => onClose.mock.calls.length === 1);
});

it("marks the rule a write was refused over, and puts the switch back", async () => {
  const { server } = await open([FACTORY_RULE, { name: "broken", pattern: "(", enabled: true }]);
  // Beside an edit that waits for Save, which must not keep the switch where it was pressed.
  await click(button(T.commandPolicyAddRule));
  await edit({ name: "no-curl", pattern: "curl" });
  let why = "";
  // Any switch is refused over it: another rule's, its own, the policy's.
  for (const pressed of [FACTORY_RULE.name, "broken", null]) {
    const reason = `Invalid group, pressed ${pressed}`;
    why = T.commandPolicyPatternRejectedHint(reason);
    const details = { rule: "broken", index: "1", reason };
    server.refuseNextPolicy(() =>
      json(
        { error: { code: "invalid_rule_pattern", message: "said by the server", details } },
        400,
      ),
    );
    const control = () =>
      pressed === null ? switchNamed(T.commandPolicyEnable) : ruleSwitch(pressed);
    const writes = server.policyPuts().length;
    await click(control());
    await waitFor(() => server.policyPuts().length > writes && !isLocked(control()));
    expect(row("broken")).toContain(why);
    expect(document.body.textContent).not.toContain("said by the server");
    expect(isOn(control())).toBe(true);
  }
  const said = ruleSwitch("broken").getAttribute("aria-describedby")!.split(" ");
  expect(said.map((id) => document.getElementById(id)?.textContent)).toContain(why);
  expect(shows("no-curl")).toBe(true);
});

it("marks a stored rule that guards nothing, as the server can't compile it", async () => {
  await open([
    FACTORY_RULE,
    { name: "broken", pattern: "(", enabled: true, patternError: "Invalid group" },
  ]);
  expect(row("broken")).toContain(T.commandPolicyRuleSkipped("Invalid group"));
  expect(row(FACTORY_RULE.name)).not.toContain(T.commandPolicyRuleSkipped("Invalid group"));
});

it("lets a member, and an owner with the policy off, read every rule", async () => {
  const rules: CommandPolicyRuleDto[] = [
    { name: "ask-deploy", pattern: "fly deploy", enabled: true, action: "ask" },
    FACTORY_RULE,
  ];
  for (const [role, enabled] of [
    ["member", true],
    ["owner", false],
  ] as const) {
    await open(rules, { role, enabled });
    expect(row("ask-deploy")).toContain(T.commandPolicyActionAsk);
    expect(row(FACTORY_RULE.name)).toContain(T.commandPolicyActionDeny);
    expect(isLocked(ruleSwitch("ask-deploy"))).toBe(true);
    await click(button(en.common.moreInfoAbout("ask-deploy")));
    await waitFor(() => document.body.textContent!.includes("fly deploy"));
    await unmountAll();
  }
});

it("lets Save take out keys it does not know, with nothing else to save", async () => {
  const { server } = await open(undefined, { unknownPolicyKeys: ["strictness"] });
  await save();
  await waitFor(() => !shows(T.configUnknownKeys(["strictness"])));
  expect(server.policyPuts()).toEqual([{ enabled: true, rules: [FACTORY_RULE] }]);
});

it('gives a factory rule\'s own name behind its "?", as a request for approval does', async () => {
  await open(FACTORY, { defaultRules: FACTORY, role: "member" });
  const { name, pattern } = FACTORY.find((r) => r.name === "git-push-force")!;
  expect(document.body.textContent).not.toContain(name);
  await click(button(en.common.moreInfoAbout(SENTENCE[name]!)));
  await waitFor(() => document.body.textContent!.includes(pattern));
  expect(document.body.textContent).toContain(name);
});

it("names what it could not read in the file, and Save writes the policy shown instead", async () => {
  const { server } = await open(undefined, {
    unreadPolicy: { enabled: 'enabled = "ture"', rules: 'rules = "strict"', noPattern: ["rule 3"] },
    unknownPolicyKeys: ["strictness"],
  });
  const notices = [
    T.commandPolicySwitchUnread('enabled = "ture"'),
    T.commandPolicyRulesUnread('rules = "strict"'),
    T.commandPolicyRulesNoPattern(["rule 3"]),
    T.configUnknownKeys(["strictness"]),
  ];
  for (const notice of notices) expect(shows(notice)).toBe(true);
  await save();
  await waitFor(() => server.policyPuts().length === 1);
  expect(server.policyPuts()[0]).toEqual({ enabled: true, rules: [FACTORY_RULE] });
  const stays = T.commandPolicyRulesNoPattern(["rule 3"]);
  await waitFor(() => !notices.some((notice) => notice !== stays && shows(notice)));
  expect(shows(stays)).toBe(true);
  expect(hasButton(en.common.save)).toBe(false);
});

const ADDED = { name: "no-push", pattern: "git push", enabled: true };
/** A rule is added in the file while the page is open. */
const addInFile = ({ server }: Awaited<ReturnType<typeof open>>) =>
  server.changePolicy({ rules: [FACTORY_RULE, ADDED] });
const addRule = async () => {
  await click(button(T.commandPolicyAddRule));
  await edit({ name: "no-curl", pattern: "curl" });
};
const comeBack = () => run(() => window.dispatchEvent(new Event("focus")));

it.each([
  ["the policy's switch", () => switchNamed(T.commandPolicyEnable), true],
  ["a rule's switch", () => ruleSwitch(FACTORY_RULE.name), false],
])("keeps a rule that appeared meanwhile when %s is flipped", async (_, control, ruleOn) => {
  const page = await open();
  const heard = hearToasts();
  addInFile(page);
  await click(control());
  await waitFor(() => page.server.policyPuts().length === 2);
  expect(page.server.policy()).toMatchObject({
    enabled: !ruleOn,
    rules: [{ ...FACTORY_RULE, enabled: ruleOn }, ADDED],
  });
  expect(heard).toEqual([]);
});

it.each([
  ["Save", () => button(en.common.save)],
  ["the policy's switch", () => switchNamed(T.commandPolicyEnable)],
  ["a rule's switch", () => ruleSwitch(FACTORY_RULE.name)],
])(
  "writes nothing over such a rule beside an edit, by %s, until Save again",
  async (_, control) => {
    const page = await open();
    await addRule();
    addInFile(page);
    const before = page.server.policy();
    await click(control());
    await waitFor(() => shows(T.commandPolicyChanged));
    expect(page.server.policy()).toBe(before);
    expect(shows("no-curl")).toBe(true);

    await waitFor(() => !button(en.common.save).disabled);
    await save();
    await waitFor(() => page.server.policy() !== before);
    expect(page.server.policy()).toMatchObject({
      enabled: true,
      rules: [{ name: "no-curl" }, FACTORY_RULE],
    });
    await waitFor(() => !shows(T.commandPolicyChanged));
  },
);

it("says no more of edits when a rule whose switch was flipped is gone", async () => {
  const page = await open();
  const heard = hearToasts();
  page.server.changePolicy({ rules: [ADDED] });
  await click(ruleSwitch(FACTORY_RULE.name));
  await waitFor(() => heard.some(([, text]) => text === T.commandPolicyReread));
  expect(shows(T.commandPolicyChanged)).toBe(false);
});

it("shows the policy as it is now when the window comes back, but never under an edit", async () => {
  const page = await open();
  addInFile(page);
  await comeBack();
  await waitFor(() => shows(ADDED.name));
  expect(hasButton(en.common.save)).toBe(false);

  await addRule();
  page.server.changePolicy({ rules: [FACTORY_RULE] });
  await comeBack();
  await settle();
  expect(shows(ADDED.name)).toBe(true);
  expect(shows("no-curl")).toBe(true);
});

it("keeps a switch flipped before the read of coming back answers", async () => {
  const page = await open();
  const read = holdNextRead("/api/projects/p1/command-policy");
  await comeBack();
  await waitFor(read.asked);
  await click(ruleSwitch(FACTORY_RULE.name));
  await waitFor(() => page.server.policyPuts().length === 1);
  await settle();
  await run(read.release);
  await settle();
  expect(isOn(ruleSwitch(FACTORY_RULE.name))).toBe(false);
});

it("reads a factory rule somebody changed by its own words", async () => {
  const factory = FACTORY.find((r) => r.name === "package-publish")!;
  const changed = { ...factory, pattern: "publish" };
  await open([changed], { defaultRules: FACTORY });
  expect(shows(SENTENCE[changed.name]!)).toBe(false);
  expect(row(changed.description!)).toBeDefined();
});

it("has a sentence for every factory rule, with examples that rule catches", () => {
  const examples = FACTORY_RULE_GROUPS.flatMap(({ rules }) =>
    Object.entries(rules as Record<string, readonly string[]>),
  );
  const names = FACTORY.map((r) => r.name).sort();
  expect(examples.map(([name]) => name).sort()).toEqual(names);
  for (const dict of [zh, en]) {
    expect(Object.keys(dict.project.commandPolicySentences).sort()).toEqual(names);
  }
  for (const [name, commands] of examples) {
    for (const command of commands) {
      const caughtBy = FACTORY.filter((r) => new RegExp(r.pattern).test(command));
      expect([command, caughtBy.map((r) => r.name)]).toEqual([command, [name]]);
    }
  }
});
