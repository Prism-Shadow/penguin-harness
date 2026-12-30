import { useEffect, useId, useRef, useState } from "react";
import { TriangleAlertIcon } from "lucide-react";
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
  Spinner,
  confirmDiscard,
  toast,
  useFormDraft,
  useSaving,
} from "@prismshadow/penguin-kit";
import {
  ConfirmDialog,
  SettingsCard,
  SettingsSection,
  SettingsSwitchRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import { ApiError, S, toastApiError, useInstantSetting } from "@prismshadow/penguin-web/internal";
import * as api from "@prismshadow/penguin-web/internal";
import { PageLoading, PROJECT_SETTINGS_SCOPE, usePageRead } from "./shared";
import { RuleCards, ruleAnchor, type RejectedRule } from "./command-policy-table";

/**
 * The rule a write was refused over, by its place in the list sent: the one failure that names a
 * rule is a pattern the server can't compile. Null for any other.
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

/** The server kept a policy that is no longer the one this page read. */
const changedElsewhere = (err: unknown): boolean =>
  err instanceof ApiError && err.code === "command_policy_changed";

/**
 * The same rule, switched on or off: an empty description is none, and a rule without an action
 * refuses.
 */
function sameText(a: CommandPolicyRuleDto, b: CommandPolicyRuleDto): boolean {
  return (
    a.name === b.name &&
    a.pattern === b.pattern &&
    (a.description ?? "") === (b.description ?? "") &&
    (a.action ?? "deny") === (b.action ?? "deny")
  );
}

const sameRule = (a: CommandPolicyRuleDto, b: CommandPolicyRuleDto): boolean =>
  sameText(a, b) && a.enabled === b.enabled;

function RuleEditor({
  initial,
  onApply,
  onCancel,
  onDelete,
}: {
  initial: CommandPolicyRuleDto | null;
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
      scope: PROJECT_SETTINGS_SCOPE,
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
  /** Checked on Apply, and from then on as the fields change. */
  const [submitted, setSubmitted] = useState(false);
  const ids = useId();
  /** Escape leaves the rule alone, not the dialog, and asks first when something was typed. */
  const leave = async () => {
    if (!form.dirty || (await confirmDiscard())) onCancel();
  };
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
      <EscapeStep onEscape={() => void leave()} />
      <div className="flex flex-col gap-4 sm:flex-row">
        <Field className="sm:w-44" data-invalid={nameError !== undefined || undefined}>
          <FieldLabel htmlFor={`${ids}-name`}>{S.project.commandPolicyRuleName}</FieldLabel>
          <Input
            id={`${ids}-name`}
            required
            aria-invalid={nameError !== undefined || undefined}
            aria-describedby={nameError !== undefined ? `${ids}-name-error` : undefined}
            value={name}
            maxLength={64}
            // Opened by a press on Add or Edit; the focus also scrolls the form into a low window.
            autoFocus
            onChange={(e) => form.patch({ name: e.target.value })}
          />
          <FieldError id={`${ids}-name-error`}>{nameError}</FieldError>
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
            aria-describedby={patternError !== undefined ? `${ids}-pattern-error` : undefined}
            onChange={(e) => {
              form.patch({ pattern: e.target.value });
              if (err) setErr(undefined);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") apply();
            }}
          />
          <FieldError id={`${ids}-pattern-error`}>{patternError}</FieldError>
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
  const {
    value: saved,
    setValue: setSaved,
    error: loadError,
  } = usePageRead(
    () => api.getCommandPolicy(projectId),
    "a Project's command policy could not be loaded",
  );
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
  /** Index being edited inline, "new" for the add form, null when idle. */
  const [editing, setEditing] = useState<number | "new" | null>(null);
  /** A list edit is unsaved, or a rule's editor is open on its place in the list. */
  const touched = form.dirty || editing !== null;
  /**
   * The policy is no longer the one this page read, so nothing was written. The edits stay, over the
   * policy as it is now: the next Save replaces it knowingly, and a note beside it says so until the
   * edits are saved or dropped. Under an open editor the list keeps still, and that Save is refused
   * once more.
   */
  const [stale, setStale] = useState(false);
  useEffect(() => {
    if (!touched) setStale(false);
  }, [touched]);
  const refuseStale = async () => {
    if (touched) setStale(true);
    else toast.error(S.project.commandPolicyReread);
    if (editing === null) await api.getCommandPolicy(projectId).then(setSaved, () => undefined);
  };
  /**
   * The master switch: written alone, with the stored rules, and adopted as the new stored policy.
   * The click is about the switch only, so with no edit in the way, rules changed since are read
   * again and written back.
   */
  const policySwitch = useInstantSetting(saved?.enabled ?? false, async (next) => {
    if (saved === null) return;
    const put = ({ rules, revision }: CommandPolicyDto) =>
      api.putCommandPolicy(projectId, { enabled: next, rules, revision });
    try {
      setSaved(await put(saved));
      setRejected(null);
    } catch (e) {
      if (!changedElsewhere(e)) {
        if (!markRefused(e, saved.rules)) throw e;
      } else if (touched) await refuseStale();
      else {
        setSaved(await put(await api.getCommandPolicy(projectId)));
        setRejected(null);
      }
    }
  });
  const enabled = policySwitch.value;
  /** A rule's switch is being written; the next press waits for it. */
  const [toggling, setToggling] = useState(false);
  /** "Restore defaults" awaiting confirmation: it replaces every rule in the list. */
  const [confirmRestore, setConfirmRestore] = useState(false);
  /** The rule the last write was refused over, marked on its row until that row changes. */
  const [rejected, setRejected] = useState<RejectedRule | null>(null);
  const rejectedAt = rejected === null ? -1 : rules.indexOf(rejected.rule);
  useEffect(() => {
    if (rejectedAt < 0) return;
    document
      .querySelector(`[data-settings-anchor="${ruleAnchor(rejectedAt)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [rejected, rejectedAt]);

  // The page may point at the config file, which is edited beside it: whoever comes back sees it as
  // it is now. Never under an edit: a list made from the old rules would be saved as if it held the
  // new ones.
  const resting = useRef(false);
  resting.current =
    saved !== null && !touched && !confirmRestore && !busy && !policySwitch.busy && !toggling;
  /** Counts the reads, and whatever has moved since: an answer from before a write is not taken. */
  const asked = useRef(0);
  if (!resting.current) asked.current++;
  useEffect(() => {
    let cancelled = false;
    const back = () => {
      if (document.visibilityState !== "visible" || !resting.current) return;
      const ask = ++asked.current;
      api.getCommandPolicy(projectId).then(
        (res) => {
          if (!cancelled && ask === asked.current) setSaved(res);
        },
        () => undefined,
      );
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, [projectId, setSaved]);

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

  /**
   * What the file states and nobody can read. Saving writes the switch and the rules shown here in
   * place of those it could not read, and drops the keys it does not know; a rule without a pattern
   * stays in the file as it is, so it gives Save nothing to do.
   */
  const unread = saved?.unread;
  const unknownKeys = saved?.unknownKeys;
  const savable =
    form.dirty ||
    unread?.enabled !== undefined ||
    unread?.rules !== undefined ||
    unknownKeys !== undefined;
  /** What was not understood in the Project's file, a line each. */
  const notes: string[] = [];
  if (unread?.enabled !== undefined)
    notes.push(S.project.commandPolicySwitchUnread(unread.enabled));
  if (unread?.rules !== undefined) notes.push(S.project.commandPolicyRulesUnread(unread.rules));
  if (unread?.noPattern !== undefined) {
    notes.push(S.project.commandPolicyRulesNoPattern(unread.noPattern));
  }
  if (unknownKeys !== undefined) notes.push(S.project.configUnknownKeys(unknownKeys));

  /**
   * One rule whose pattern the server can't compile refuses every write, whichever switch was
   * pressed: that rule's row says why, and is scrolled to. False when no row can say it, for a
   * toast to do so.
   */
  const markRefused = (e: unknown, sent: CommandPolicyRuleDto[]): boolean => {
    const refused = refusedPattern(e, sent);
    const row = refused === null ? undefined : rules.find((r) => sameText(r, sent[refused.index]!));
    if (refused === null || row === undefined) return false;
    setRejected({ rule: row, reason: refused.reason });
    return true;
  };

  /**
   * A rule's switch writes itself: the stored rules with this one flipped, so other edits go on
   * waiting for Save. The draft and the stored list move together, and back together when it is
   * refused. A rule whose own edit is not saved yet is flipped in the draft alone. A policy changed
   * since it was read is read again, and the rule flipped in it, if no other edit is in the way.
   */
  const toggleRule = async (i: number, on: boolean) => {
    if (saved === null || toggling) return;
    const rule = rules[i]!;
    const flipped = { ...rule, enabled: on };
    setRules(rules.map((x) => (x === rule ? flipped : x)));
    const at = saved.rules.findIndex((r) => sameRule(r, rule));
    if (at < 0) return;
    const sent = saved.rules.map((r, j) => (j === at ? { ...r, enabled: on } : r));
    const put = (policy: CommandPolicyDto, list: CommandPolicyRuleDto[]) => {
      const { enabled: isOn, revision } = policy;
      return api.putCommandPolicy(projectId, { enabled: isOn, rules: list, revision });
    };
    setToggling(true);
    setSaved({ ...saved, rules: sent });
    try {
      setSaved(await put(saved, sent));
      setRejected(null);
    } catch (e) {
      setSaved(saved);
      setRules((list) => list.map((x) => (x === flipped ? rule : x)));
      if (!changedElsewhere(e)) {
        if (!markRefused(e, sent)) toastApiError(e);
      } else if (touched) await refuseStale();
      else {
        try {
          const now = await api.getCommandPolicy(projectId);
          const again = now.rules.findIndex((r) => sameRule(r, rule));
          setSaved(now);
          if (again < 0) toast.error(S.project.commandPolicyReread);
          else {
            const list = now.rules.map((r, j) => (j === again ? { ...r, enabled: on } : r));
            setSaved(await put(now, list));
          }
        } catch (err) {
          toastApiError(err);
        }
      }
    } finally {
      setToggling(false);
    }
  };

  const save = async () => {
    if (busy || !savable || saved === null) return;
    setBusy(true);
    try {
      const { enabled: isOn, revision } = saved;
      const stored = await api.putCommandPolicy(projectId, { enabled: isOn, rules, revision });
      setSaved(stored);
      form.adopt(stored.rules);
      setRejected(null);
      toast.success(S.common.saved);
    } catch (e) {
      if (changedElsewhere(e)) await refuseStale();
      else if (!markRefused(e, rules)) toastApiError(e);
    } finally {
      setBusy(false);
    }
  };

  if (saved === null) {
    return (
      <PageLoading
        error={loadError}
        className="gap-3"
        rows={["h-12 w-full", "h-10 w-full", "h-10 w-full", "h-10 w-2/3"]}
      />
    );
  }

  return (
    <SettingsSection
      actions={
        isOwner && (savable || busy || stale) ? (
          <>
            {stale && (
              <Alert variant="warning" className="w-full">
                <TriangleAlertIcon />
                <AlertDescription>{S.project.commandPolicyChanged}</AlertDescription>
              </Alert>
            )}
            {/* Closed while a rule is open: the editor is keyed by its place, and a save that
                replaced the list under it would let Apply write over another rule. */}
            {(savable || busy) && (
              <Button
                size="sm"
                disabled={busy || editing !== null || policySwitch.busy || toggling}
                onClick={() => void save()}
              >
                {busy && <Spinner />}
                {S.common.save}
              </Button>
            )}
          </>
        ) : undefined
      }
    >
      {/* Every switch writes itself. An edited, added or deleted rule waits for Save, which stands
          here only then. */}
      <div className="flex flex-col gap-6">
        <SettingsCard>
          <SettingsSwitchRow
            label={S.project.commandPolicyEnable}
            description={S.project.commandPolicyEnableInfo}
            status={
              notes.length > 0
                ? notes.map((note) => (
                    <span key={note} className="block">
                      {note}
                    </span>
                  ))
                : undefined
            }
            checked={enabled}
            onChange={(next) => void policySwitch.set(next)}
            disabled={!isOwner || busy || toggling || policySwitch.busy}
          />
        </SettingsCard>
        {/* A new rule goes to the head of the list; the order decides nothing. */}
        {editing === "new" && (
          <SettingsCard title={S.project.commandPolicyAddRule}>
            <RuleEditor
              initial={null}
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
          // Off, the rules hold nothing back: they are dimmed, and can be read.
          <RuleCards
            rules={rules}
            factory={saved.defaultRules}
            isOwner={isOwner}
            off={!enabled}
            locked={busy || toggling || policySwitch.busy}
            editing={editing}
            rejected={rejected}
            editor={(i) => (
              <RuleEditor
                initial={rules[i]!}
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
              disabled={busy || !enabled || editing !== null}
              onClick={() => setEditing("new")}
            >
              {S.project.commandPolicyAddRule}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || !enabled || editing !== null || atDefaults}
              onClick={() => setConfirmRestore(true)}
            >
              {S.project.commandPolicyRestore}
            </Button>
          </div>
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
