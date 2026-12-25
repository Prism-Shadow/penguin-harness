import { useEffect, useId, useState, type ReactNode } from "react";
import type {
  CommandPolicyActionDto,
  CommandPolicyDto,
  CommandPolicyRuleDto,
} from "@prismshadow/penguin-server/api";
import {
  Alert,
  AlertDescription,
  Button,
  Empty,
  EscapeStep,
  EmptyDescription,
  EmptyHeader,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Segmented,
  SegmentedItem,
  Skeleton,
  Spinner,
  useFieldReturnFocus,
} from "@prismshadow/penguin-kit";
import { toastError, toastSuccess, useFormDraft, useSaving } from "@prismshadow/penguin-ui";
import {
  ConfirmDialog,
  SettingsCard,
  SettingsSection,
  SettingsSwitchRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import {
  ApiError,
  S,
  toastApiError,
  useInstantSetting,
  failureNode,
} from "@prismshadow/penguin-web/internal";
import * as api from "@prismshadow/penguin-web/internal";
import { PROJECT_SETTINGS_SCOPE } from "./shared";
import { RuleCards, ruleAnchor, type RejectedRule } from "./command-policy-table";

/**
 * The row a refused Save is about: the server answers a pattern it cannot compile with that
 * rule's place in the list it was sent, its name and the engine's reason. Null for any other
 * failure, or when that place does not hold that rule.
 */
function refusedPattern(
  err: unknown,
  sent: CommandPolicyRuleDto[],
): { index: number; reason: string } | null {
  if (!(err instanceof ApiError) || err.code !== "invalid_rule_pattern") return null;
  const index = Number(err.details?.index);
  if (!Number.isInteger(index) || sent[index]?.name !== err.details?.rule) return null;
  return { index, reason: err.details?.reason ?? "" };
}

/** Field-level equality for the security page's dirty check (description "" ≡ absent, action deny ≡ absent). */
export function sameRule(a: CommandPolicyRuleDto, b: CommandPolicyRuleDto): boolean {
  return (
    a.name === b.name &&
    a.pattern === b.pattern &&
    (a.description ?? "") === (b.description ?? "") &&
    a.enabled === b.enabled &&
    (a.action ?? "deny") === (b.action ?? "deny")
  );
}

export function RuleEditor({
  initial,
  scope,
  onApply,
  onCancel,
  onDelete,
}: {
  initial: CommandPolicyRuleDto | null;
  /** The surface whose leave asks about the typing; a scope of its own when left out. */
  scope?: string;
  onApply: (rule: CommandPolicyRuleDto) => void;
  onCancel: () => void;
  /** Takes the rule off the list; left out for a rule that is being added. */
  onDelete?: () => void;
}) {
  const form = useFormDraft(
    {
      name: initial?.name ?? "",
      pattern: initial?.pattern ?? "",
      desc: initial?.description ?? "",
      // A new rule asks first, as every factory rule does; an existing rule opens on what it
      // does now, and one stored without an action refuses.
      action: initial === null ? ("ask" as CommandPolicyActionDto) : (initial.action ?? "deny"),
    },
    {
      ...(scope !== undefined ? { scope } : {}),
      normalize: (d) => ({
        name: d.name.trim(),
        pattern: d.pattern.trim(),
        desc: d.desc.trim(),
        action: d.action,
      }),
    },
  );
  const { name, pattern, desc, action } = form.draft;
  const [err, setErr] = useState<string | undefined>(undefined);
  // Checked on Apply (the kit's Forms pattern); after the first press, as the fields change.
  const [submitted, setSubmitted] = useState(false);
  const ids = useId();
  useFieldReturnFocus();
  const nameError =
    submitted && name.trim() === "" ? S.project.commandPolicyRuleNameRequired : undefined;
  const patternError =
    err ??
    (submitted && pattern.trim() === "" ? S.project.commandPolicyRulePatternRequired : undefined);

  const apply = () => {
    const n = name.trim();
    const p = pattern.trim();
    setSubmitted(true);
    if (!n || !p) {
      document.getElementById(n ? `${ids}-pattern` : `${ids}-name`)?.focus();
      return;
    }
    try {
      new RegExp(p);
    } catch {
      setErr(S.project.commandPolicyInvalidPattern);
      document.getElementById(`${ids}-pattern`)?.focus();
      return;
    }
    const d = desc.trim();
    onApply({
      name: n,
      pattern: p,
      ...(d !== "" ? { description: d } : {}),
      enabled: initial?.enabled ?? true,
      // Stored only where it departs from the default, as the server serves it back.
      ...(action === "ask" ? { action } : {}),
    });
  };

  return (
    <FieldGroup className="gap-4 p-4">
      {/* Name and pattern are both required, checked when Apply is pressed; the description
          says (optional). */}
      <div className="flex flex-col gap-4 sm:flex-row">
        <Field className="sm:w-44" data-invalid={nameError !== undefined || undefined}>
          <FieldLabel htmlFor={`${ids}-name`}>{S.project.commandPolicyRuleName}</FieldLabel>
          <Input
            id={`${ids}-name`}
            required
            aria-invalid={nameError !== undefined || undefined}
            value={name}
            maxLength={64}
            // The editor mounts only on an explicit Add / Edit click, so taking focus is what
            // that click asked for: it puts the caret in the first field for a keyboard user,
            // and the browser's scroll-on-focus keeps the form in view on a short viewport.
            autoFocus
            onChange={(e) => form.patch({ name: e.target.value })}
          />
          {nameError !== undefined && <FieldError>{nameError}</FieldError>}
        </Field>
        <Field className="min-w-0 flex-1" data-invalid={patternError !== undefined || undefined}>
          <FieldLabel htmlFor={`${ids}-pattern`}>{S.project.commandPolicyRulePattern}</FieldLabel>
          <Input
            id={`${ids}-pattern`}
            className="font-mono"
            required
            value={pattern}
            maxLength={512}
            aria-invalid={patternError !== undefined || undefined}
            onChange={(e) => {
              form.patch({ pattern: e.target.value });
              if (err) setErr(undefined);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") apply();
            }}
          />
          {patternError !== undefined && <FieldError>{patternError}</FieldError>}
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor={`${ids}-desc`} optional>
          {S.project.commandPolicyRuleDesc}
        </FieldLabel>
        <Input
          id={`${ids}-desc`}
          value={desc}
          maxLength={300}
          onChange={(e) => form.patch({ desc: e.target.value })}
        />
      </Field>
      {/* What a hit does: refuse it, or wait for a person whatever the approval mode. */}
      <Field>
        <FieldLabel id={`${ids}-action`}>{S.project.commandPolicyRuleAction}</FieldLabel>
        <Segmented
          aria-labelledby={`${ids}-action`}
          value={action}
          onValueChange={(next) => form.patch({ action: next as CommandPolicyActionDto })}
          className="w-full sm:w-64"
        >
          <SegmentedItem value="deny">{S.project.commandPolicyActionDeny}</SegmentedItem>
          <SegmentedItem value="ask">{S.project.commandPolicyActionAsk}</SegmentedItem>
        </Segmented>
      </Field>
      <div className="flex justify-end gap-2">
        {onDelete !== undefined && (
          <Button size="sm" variant="destructive" className="me-auto" onClick={onDelete}>
            {S.project.commandPolicyDeleteRule}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {S.common.cancel}
        </Button>
        <Button size="sm" variant="outline" onClick={apply}>
          {S.project.commandPolicyApplyRule}
        </Button>
      </div>
    </FieldGroup>
  );
}

export function SecurityPolicySection({
  projectId,
  isOwner,
}: {
  projectId: string;
  isOwner: boolean;
}) {
  const [saved, setSaved] = useState<CommandPolicyDto | null>(null);
  const [loadError, setLoadError] = useState<ReactNode>(null);
  /** The list's Save is in flight, which holds the dialog's close (the switch's write does not). */
  const [busy, setBusy] = useState(false);
  useSaving(busy, PROJECT_SETTINGS_SCOPE);
  const form = useFormDraft<CommandPolicyRuleDto[]>(saved?.rules ?? [], {
    scope: PROJECT_SETTINGS_SCOPE,
    normalize: (list) =>
      list.map((r) => ({
        name: r.name,
        pattern: r.pattern,
        description: r.description ?? "",
        enabled: r.enabled,
        action: r.action ?? "deny",
      })),
  });
  const rules = form.draft;
  const setRules = form.setDraft;
  /** The master switch: written alone, with the stored rules, and adopted as the new stored policy. */
  const policySwitch = useInstantSetting(saved?.enabled ?? false, async (next) => {
    if (saved === null) return;
    setSaved(await api.putCommandPolicy(projectId, { enabled: next, rules: saved.rules }));
  });
  const enabled = policySwitch.value;
  /** A rule's switch is being written; the next press waits for it. */
  const [toggling, setToggling] = useState(false);
  /** Index being edited inline, "new" for the add form, null when idle. */
  const [editing, setEditing] = useState<number | "new" | null>(null);
  /** "Restore defaults" awaiting confirmation: it replaces every rule in the list. */
  const [confirmRestore, setConfirmRestore] = useState(false);
  /** The rule the last Save was refused over, marked on its row until that row changes. */
  const [rejected, setRejected] = useState<RejectedRule | null>(null);
  const rejectedAt = rejected === null ? -1 : rules.indexOf(rejected.rule);
  useEffect(() => {
    if (rejectedAt < 0) return;
    document
      .querySelector(`[data-settings-anchor="${ruleAnchor(rejectedAt)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [rejectedAt]);

  useEffect(() => {
    let cancelled = false;
    // Cleared first: the effect re-fires per project, and the error branch renders ahead of
    // the loaded one — a stale error would outlive a later successful load.
    setSaved(null);
    setLoadError(null);
    setEditing(null);
    setRejected(null);
    api
      .getCommandPolicy(projectId)
      .then((res) => {
        if (!cancelled) setSaved(res);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setLoadError(failureNode(e, { what: "a Project's command policy could not be loaded" }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const restoreDefaults = () => {
    if (saved === null) return;
    setRules(saved.defaultRules.map((r) => ({ ...r })));
    setConfirmRestore(false);
  };
  /** Already the factory set: there is nothing to restore, so the button rests disabled. */
  const atDefaults =
    saved !== null &&
    rules.length === saved.defaultRules.length &&
    rules.every((r, i) => sameRule(r, saved.defaultRules[i]!));

  /** What the file states and nobody can read; saving writes the policy shown here in its place. */
  const unread = saved?.unread;
  const savable = form.dirty || unread !== undefined;
  /** What was not understood in the Project's file, a line each. */
  const notes = [
    ...(unread?.enabled === undefined ? [] : [S.project.commandPolicySwitchUnread(unread.enabled)]),
    ...(unread?.rules === undefined ? [] : [S.project.commandPolicyRulesUnread(unread.rules)]),
    ...(unread?.noPattern === undefined
      ? []
      : [S.project.commandPolicyRulesNoPattern(unread.noPattern)]),
    ...(saved?.unknownKeys === undefined ? [] : [S.project.configUnknownKeys(saved.unknownKeys)]),
  ];

  /**
   * What a refused write says. A pattern the server cannot compile may sit out of sight: its row is
   * marked and scrolled to, so the toast's rule name has somewhere to point.
   */
  const refuse = (e: unknown, sent: CommandPolicyRuleDto[], shown: CommandPolicyRuleDto[]) => {
    const refused = refusedPattern(e, sent);
    const row = refused === null ? undefined : shown.find((r) => sameRule(r, sent[refused.index]!));
    if (refused === null || row === undefined) {
      toastApiError(e);
      return;
    }
    setRejected({ rule: row, reason: refused.reason });
    toastError(S.project.commandPolicyPatternRejected(row.name, refused.reason));
  };

  /**
   * A rule's switch writes itself: the stored rules with this one flipped, so other edits go on
   * waiting for Save. The draft and the stored list move together, and back together when it is
   * refused. A rule whose own edit is not saved yet is flipped in the draft alone.
   */
  const toggleRule = async (i: number, on: boolean) => {
    if (saved === null || toggling) return;
    const rule = rules[i]!;
    const flipped = { ...rule, enabled: on };
    setRules(rules.map((x) => (x === rule ? flipped : x)));
    const at = saved.rules.findIndex((r) => sameRule(r, rule));
    if (at < 0) return;
    const sent = saved.rules.map((r, j) => (j === at ? { ...r, enabled: on } : r));
    setToggling(true);
    setSaved({ ...saved, rules: sent });
    try {
      setSaved(await api.putCommandPolicy(projectId, { enabled: saved.enabled, rules: sent }));
      setRejected(null);
    } catch (e) {
      setSaved(saved);
      setRules((list) => list.map((x) => (x === flipped ? rule : x)));
      refuse(e, sent, rules);
    } finally {
      setToggling(false);
    }
  };

  const save = async () => {
    if (busy || !savable || saved === null) return;
    setBusy(true);
    try {
      const stored = await api.putCommandPolicy(projectId, { enabled: saved.enabled, rules });
      setSaved(stored);
      form.adopt(stored.rules);
      setRejected(null);
      toastSuccess(S.common.saved);
    } catch (e) {
      refuse(e, rules, rules);
    } finally {
      setBusy(false);
    }
  };

  if (loadError !== null) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{loadError}</AlertDescription>
      </Alert>
    );
  }
  if (saved === null) {
    return (
      <div className="flex flex-col gap-3" aria-busy="true" aria-label={S.common.loading}>
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-2/3" />
      </div>
    );
  }

  return (
    <SettingsSection
      {...(isOwner && (savable || busy)
        ? {
            actions: (
              // Blocked while a rule editor is open, like every other control here: the editor
              // is keyed by index, so a save that replaced the list underneath it would leave a
              // stale draft that Apply then writes over the wrong rule.
              <Button
                size="sm"
                disabled={busy || editing !== null || policySwitch.busy || toggling}
                onClick={() => void save()}
              >
                {busy && <Spinner />}
                {S.common.save}
              </Button>
            ),
          }
        : {})}
    >
      {/* Every switch writes itself. An edited, added or deleted rule waits for Save, which stands
          here only then. */}
      <div className="flex flex-col gap-6">
        <SettingsCard>
          <SettingsSwitchRow
            label={S.project.commandPolicyEnable}
            description={S.project.commandPolicyEnableInfo}
            {...(notes.length > 0
              ? {
                  status: notes.map((note) => (
                    <span key={note} className="block">
                      {note}
                    </span>
                  )),
                }
              : {})}
            checked={enabled}
            onChange={(next) => void policySwitch.set(next)}
            disabled={!isOwner || busy || toggling || policySwitch.busy}
          />
        </SettingsCard>
        {/* Off, the rules hold nothing back, so there is nothing to show: except a list with
            unsaved edits, which stays until it is saved or put back. */}
        {(enabled || form.dirty || editing !== null) && (
          <>
            {editing !== null && <EscapeStep onEscape={() => setEditing(null)} />}
            {/* The add form opens above the rules, and the rule it applies goes to the head of the
                list. The rules are order-independent: a deny match refuses wherever it sits, even
                past an ask match, and the order only picks which rule a decision names. */}
            {editing === "new" && (
              <SettingsCard title={S.project.commandPolicyAddRule}>
                <RuleEditor
                  initial={null}
                  scope={PROJECT_SETTINGS_SCOPE}
                  onApply={(nr) => {
                    setRules([nr, ...rules]);
                    setEditing(null);
                  }}
                  onCancel={() => setEditing(null)}
                />
              </SettingsCard>
            )}
            {rules.length === 0 && editing !== "new" ? (
              <Empty>
                <EmptyHeader>
                  <EmptyDescription>{S.project.commandPolicyEmpty}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <RuleCards
                rules={rules}
                factory={saved.defaultRules}
                isOwner={isOwner}
                locked={busy || toggling || policySwitch.busy}
                editing={editing}
                rejected={rejected}
                editor={(i) => (
                  <RuleEditor
                    initial={rules[i]!}
                    scope={PROJECT_SETTINGS_SCOPE}
                    onApply={(nr) => {
                      setRules(rules.map((x, j) => (j === i ? nr : x)));
                      setEditing(null);
                    }}
                    onCancel={() => setEditing(null)}
                    onDelete={() => {
                      setRules(rules.filter((_, j) => j !== i));
                      setEditing(null);
                    }}
                  />
                )}
                onToggle={(i, v) => void toggleRule(i, v)}
                onEdit={setEditing}
              />
            )}
            {isOwner && (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || editing !== null}
                  onClick={() => setEditing("new")}
                >
                  {S.project.commandPolicyAddRule}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy || editing !== null || atDefaults}
                  onClick={() => setConfirmRestore(true)}
                >
                  {S.project.commandPolicyRestore}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
      <ConfirmDialog
        open={confirmRestore}
        title={S.project.commandPolicyRestore}
        onClose={() => setConfirmRestore(false)}
        onConfirm={restoreDefaults}
        confirmLabel={S.project.commandPolicyRestore}
        cancelLabel={S.common.cancel}
        // The list it replaces is a draft until Save: a consequential step, not a lost one.
        tone="default"
      >
        {S.project.commandPolicyRestoreConfirm}
      </ConfirmDialog>
    </SettingsSection>
  );
}
