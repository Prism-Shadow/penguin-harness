/**
 * The security page's rules, as cards of rows: the person's own first, then the factory ones by what
 * they are about. A factory rule reads as our sentence, with commands it catches; one whose name,
 * pattern or description was changed is the person's own, and reads by its description or its name.
 * Behind the "?" are the rule's stored name, by which a request for approval calls it, and its
 * regular expression.
 *
 * The cards only arrange: each row acts on its rule's place in the draft, which stays as stored.
 */
import type { ReactNode } from "react";
import type { CommandPolicyRuleDto } from "@prismshadow/penguin-server/api";
import { Badge, Switch } from "@prismshadow/penguin-kit";
import { PencilIcon } from "lucide-react";
import {
  IconAction,
  SettingsCard,
  SettingsRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import { S } from "@prismshadow/penguin-web/internal";

/**
 * The factory rules by subject, each with commands it catches (its row's example). A rule this list
 * lacks (a newer server's) is shown among the person's own, by its description.
 */
export const FACTORY_RULE_GROUPS = [
  {
    key: "files",
    rules: {
      "rm-recursive-force": ["rm -rf build"],
      mkfs: ["mkfs.ext4 /dev/sda1"],
      "dd-to-block-device": ["dd if=disk.img of=/dev/sda"],
      "overwrite-block-device": ["cat disk.img > /dev/sda"],
      "fork-bomb": [":(){ :|:& };:"],
    },
  },
  {
    key: "publish",
    rules: {
      "git-push-force": ["git push --force"],
      "git-push-default-branch": ["git push origin main"],
      "gh-pr-merge-close": ["gh pr merge", "gh pr close"],
      "gh-release": ["gh release create", "gh release delete"],
      "package-publish": ["npm publish", "pnpm publish"],
    },
  },
  {
    key: "windows",
    rules: {
      "windows-recursive-delete": ["Remove-Item build -Recurse -Force", "rd /s /q build"],
      "windows-format-volume": ["format D:", "Format-Volume"],
      "windows-disk-overwrite": ["Clear-Disk 1"],
      "windows-fork-bomb": ["%0|%0"],
    },
  },
] as const satisfies ReadonlyArray<{ key: string; rules: Record<string, readonly string[]> }>;

type GroupKey = (typeof FACTORY_RULE_GROUPS)[number]["key"];

/** What a rule reads as: our sentence with its examples, or the person's own words. */
interface RuleWords {
  group: GroupKey | null;
  title: string;
  detail: string | null;
}

function ruleWords(
  rule: CommandPolicyRuleDto,
  factory: readonly CommandPolicyRuleDto[],
): RuleWords {
  const untouched = factory.some(
    (f) =>
      f.name === rule.name &&
      f.pattern === rule.pattern &&
      (f.description ?? "") === (rule.description ?? ""),
  );
  const title = S.project.commandPolicySentences[rule.name];
  if (untouched && title !== undefined) {
    for (const { key, rules } of FACTORY_RULE_GROUPS) {
      const examples = (rules as Record<string, readonly string[]>)[rule.name];
      if (examples !== undefined) return { group: key, title, detail: examples.join("  ·  ") };
    }
  }
  const own = rule.description ?? "";
  return own === ""
    ? { group: null, title: rule.name, detail: null }
    : { group: null, title: own, detail: rule.name };
}

/** A rule the server refused to store, by identity in the draft, with the engine's reason. */
export interface RejectedRule {
  rule: CommandPolicyRuleDto;
  reason: string;
}

/** The anchor a rule's row carries, by its place in the list. */
export const ruleAnchor = (index: number): string => `command-policy-rule-${index}`;

export function RuleCards({
  rules,
  factory,
  isOwner,
  off,
  locked,
  editing,
  editor,
  rejected,
  onToggle,
  onEdit,
}: {
  /** The whole draft list. */
  rules: CommandPolicyRuleDto[];
  /** The factory rules, which are the ones that read as our sentences. */
  factory: readonly CommandPolicyRuleDto[];
  isOwner: boolean;
  /** The policy is off: the rules are dimmed, and nothing in them can be changed. */
  off: boolean;
  /** Every control off: a save in flight. */
  locked: boolean;
  /** The row being edited, "new" while the add form is open, null when idle. */
  editing: number | "new" | null;
  /** The editor that takes the place of the row at `index` while it is edited. */
  editor: (index: number) => ReactNode;
  rejected: RejectedRule | null;
  onToggle: (index: number, enabled: boolean) => void;
  onEdit: (index: number) => void;
}) {
  const rows = rules.map((rule, index) => ({ rule, index, words: ruleWords(rule, factory) }));
  return [null, ...FACTORY_RULE_GROUPS.map((g) => g.key)].map((group) => {
    const own = rows.filter((row) => row.words.group === group);
    if (own.length === 0) return null;
    return (
      <SettingsCard
        key={group ?? "own"}
        title={
          group === null ? S.project.commandPolicyOwnRules : S.project.commandPolicyGroups[group]
        }
      >
        {own.map(({ rule, index, words }) => {
          // Windows has the same sentences as the first card: its buttons say which one they are.
          const said =
            group === "windows"
              ? `${S.project.commandPolicyGroups.windows} ${words.title}`
              : words.title;
          if (editing === index) return <div key={index}>{editor(index)}</div>;
          const problem =
            rejected?.rule === rule
              ? S.project.commandPolicyPatternRejectedHint(rejected.reason)
              : rule.patternError !== undefined
                ? S.project.commandPolicyRuleSkipped(rule.patternError)
                : undefined;
          return (
            <SettingsRow
              key={index}
              anchor={ruleAnchor(index)}
              label={words.title}
              subject={said}
              info={
                <>
                  <span className="block">{S.project.commandPolicyRuleName}</span>
                  <code className="mb-2 block font-mono wrap-anywhere">{rule.name}</code>
                  <span className="block">{S.project.commandPolicyRulePattern}</span>
                  <code className="font-mono wrap-anywhere">{rule.pattern}</code>
                </>
              }
              disabled={off}
              description={
                words.detail !== null && <span className="font-mono">{words.detail}</span>
              }
              error={problem}
            >
              {(describedBy) => (
                <>
                  {rule.action === "ask" ? (
                    <span className="text-sm text-muted-foreground">
                      {S.project.commandPolicyActionAsk}
                    </span>
                  ) : (
                    <Badge variant="secondary">{S.project.commandPolicyActionDeny}</Badge>
                  )}
                  {isOwner && (
                    <IconAction
                      label={S.project.commandPolicyEditRuleNamed(said)}
                      disabled={off || locked || editing !== null}
                      onClick={() => onEdit(index)}
                    >
                      <PencilIcon />
                    </IconAction>
                  )}
                  <Switch
                    checked={rule.enabled}
                    aria-label={S.project.commandPolicyRuleSwitch(said)}
                    aria-describedby={describedBy}
                    disabled={!isOwner || off || locked}
                    onCheckedChange={(v) => onToggle(index, v)}
                  />
                </>
              )}
            </SettingsRow>
          );
        })}
      </SettingsCard>
    );
  });
}
