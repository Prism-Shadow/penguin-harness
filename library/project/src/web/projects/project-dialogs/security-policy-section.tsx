import { useEffect, useId, useState, type ReactNode } from "react";
import type { CommandPolicyDto } from "@prismshadow/penguin-server/api";
import type {
  CommandPolicyActionDto,
  CommandPolicyRuleDto,
} from "@prismshadow/penguin-library-machine/contract";
import {
  Alert,
  AlertDescription,
  Button,
  Empty,
  EscapeStep,
  EmptyDescription,
  EmptyHeader,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Segmented,
  SegmentedItem,
  Skeleton,
  Spinner,
} from "@prismshadow/penguin-kit";
import { toastError, toastSuccess, useFormDraft, useSaving } from "@prismshadow/penguin-ui";
import {
  ConfirmDialog,
  SettingsSection,
  SettingsGroup,
  SwitchField,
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
import {
  RulePager,
  RuleTable,
  pageCountOf,
  pageOf,
  type RejectedRule,
} from "./command-policy-table";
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
}: {
  initial: CommandPolicyRuleDto | null;
  /** The surface whose leave asks about the typing; a scope of its own when left out. */
  scope?: string;
  onApply: (rule: CommandPolicyRuleDto) => void;
  onCancel: () => void;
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
    <FieldGroup className="gap-4 py-3">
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
  /** Index being edited inline, "new" for the add form, null when idle. */
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const ids = useId();
  const opener = editing === null ? "" : `${ids}-edit-${editing}`;
  /** "Restore defaults" awaiting confirmation: it replaces every rule in the list. */
  const [confirmRestore, setConfirmRestore] = useState(false);
  /** The table's page; held past the last page only until the next render clamps it. */
  const [page, setPage] = useState(0);
  const pageCount = pageCountOf(rules.length);
  const shownPage = Math.min(page, pageCount - 1);
  /** The rule the last Save was refused over, marked on its row until that row changes. */
  const [rejected, setRejected] = useState<RejectedRule | null>(null);

  useEffect(() => {
    let cancelled = false;
    // Cleared first: the effect re-fires per project, and the error branch renders ahead of
    // the loaded one — a stale error would outlive a later successful load.
    setSaved(null);
    setLoadError(null);
    setEditing(null);
    setPage(0);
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
    setPage(0);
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
  /** What the switch's own part of the file was not understood for, a line each. */
  const switchNotes = [
    ...(unread?.enabled === undefined ? [] : [S.project.commandPolicySwitchUnread(unread.enabled)]),
    ...(saved?.unknownKeys === undefined ? [] : [S.project.configUnknownKeys(saved.unknownKeys)]),
  ];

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
      // A pattern the server cannot compile may sit on a page the person is not looking at:
      // turn to it and mark its row, so the toast's rule name has somewhere to point.
      const refused = refusedPattern(e, rules);
      if (refused === null) {
        toastApiError(e);
      } else {
        setRejected({ rule: rules[refused.index]!, reason: refused.reason });
        setPage(pageOf(refused.index));
        toastError(
          S.project.commandPolicyPatternRejected(rules[refused.index]!.name, refused.reason),
        );
      }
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
      {...(isOwner
        ? {
            actions: (
              // Blocked while a rule editor is open, like every other control here: the editor
              // is keyed by index, so a save that replaced the list underneath it would leave a
              // stale draft that Apply then writes over the wrong rule.
              <Button
                size="sm"
                disabled={busy || !savable || editing !== null || policySwitch.busy}
                onClick={() => void save()}
              >
                {busy && <Spinner />}
                {S.common.save}
              </Button>
            ),
          }
        : {})}
    >
      {/* The master switch commits on its own, with the stored rules; the list below is a draft
          that waits for Save. */}
      <SwitchField
        label={S.project.commandPolicyEnable}
        info={S.project.commandPolicyEnableInfo}
        {...(switchNotes.length > 0
          ? {
              description: switchNotes.map((note) => (
                <span key={note} className="block">
                  {note}
                </span>
              )),
            }
          : {})}
        checked={enabled}
        onChange={(next) => void policySwitch.set(next)}
        disabled={!isOwner || busy || policySwitch.busy}
      />
      {/* The list is inert while the master switch is off: every control below disables on
          `!enabled`, and the list dims to say so. */}
      <SettingsGroup
        className={enabled ? undefined : "opacity-60"}
        infoSubject={S.project.commandPolicyRules}
        title={
          <>
            {S.project.commandPolicyRules}
            <span className="font-normal text-muted-foreground tabular-nums">{rules.length}</span>
          </>
        }
        action={
          isOwner && (
            <>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy || !enabled || editing !== null || atDefaults}
                onClick={() => setConfirmRestore(true)}
              >
                {S.project.commandPolicyRestore}
              </Button>
              <Button
                id={`${ids}-edit-new`}
                size="sm"
                variant="outline"
                disabled={busy || !enabled || editing !== null}
                onClick={() => setEditing("new")}
              >
                {S.project.commandPolicyAddRule}
              </Button>
            </>
          )
        }
      >
        <div className="flex flex-col gap-4">
          {unread?.rules !== undefined && (
            <FieldDescription>{S.project.commandPolicyRulesUnread(unread.rules)}</FieldDescription>
          )}
          {unread?.noPattern !== undefined && (
            <FieldDescription>
              {S.project.commandPolicyRulesNoPattern(unread.noPattern)}
            </FieldDescription>
          )}
          {/* The add form opens above the list, right under the Add button, whichever page is
            showing; the rule it applies goes to the head of the list, so the list turns to the
            first page to show it there. The rules are order-independent — a deny match refuses
            wherever it sits, even past an ask match, and list order only picks which rule name
            a decision reports — so the head of the list is as good a home as the tail. */}
          {editing !== null && (
            <EscapeStep
              onEscape={() => setEditing(null)}
              back={() => document.getElementById(opener)}
            />
          )}
          {editing === "new" && (
            <RuleEditor
              initial={null}
              scope={PROJECT_SETTINGS_SCOPE}
              onApply={(nr) => {
                setRules([nr, ...rules]);
                setPage(0);
                setEditing(null);
              }}
              onCancel={() => setEditing(null)}
            />
          )}
          {rules.length === 0 && editing !== "new" ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyDescription>{S.project.commandPolicyEmpty}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <RuleTable
              rules={rules}
              page={shownPage}
              isOwner={isOwner}
              locked={busy || !enabled}
              editing={editing}
              rejected={rejected}
              editId={(i) => `${ids}-edit-${i}`}
              editor={(i) => (
                <RuleEditor
                  initial={rules[i]!}
                  scope={PROJECT_SETTINGS_SCOPE}
                  onApply={(nr) => {
                    setRules(rules.map((x, j) => (j === i ? nr : x)));
                    setEditing(null);
                  }}
                  onCancel={() => setEditing(null)}
                />
              )}
              onToggle={(i, v) =>
                setRules(rules.map((x, j) => (j === i ? { ...x, enabled: v } : x)))
              }
              onEdit={setEditing}
              onDelete={(i) => {
                setRules(rules.filter((_, j) => j !== i));
                setPage(Math.min(shownPage, pageCountOf(rules.length - 1) - 1));
              }}
            />
          )}
          {/* The page steps rest while a rule editor is open: the editor belongs to a row of the
            page it was opened on. */}
          {pageCount > 1 && (
            <RulePager
              page={shownPage}
              pageCount={pageCount}
              onChange={setPage}
              disabled={editing !== null}
            />
          )}
        </div>
      </SettingsGroup>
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
