/**
 * The built-in tools of an Agent's Tools part, a row each: what it may do is chosen in the row and
 * written at once; its limits and its call description are a small form behind the row's menu, and
 * so is taking the tool away, which asks first.
 */
import { useId, useState } from "react";
import type { AgentConfigResponse } from "@prismshadow/penguin-library-agent/types";
import type { ToolPermission } from "@prismshadow/penguin-core/interfaces";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Switch,
} from "@prismshadow/penguin-kit";
import {
  FilePlusIcon,
  FileTextIcon,
  KeyboardIcon,
  MessagesSquareIcon,
  SquarePenIcon,
  SquareTerminalIcon,
  UsersIcon,
  WrenchIcon,
} from "kubai-icons-react/line";
import { S, focusFirstInvalid, toolDisplayName } from "@prismshadow/penguin-web/internal";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import {
  SettingsCard,
  SettingsRow,
  ChoiceSelect,
  type RowIcon,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import { FormDialog, useDialogForm } from "./agent-forms";
import type { SaveConfig } from "./agent-runtime";
import { ConfirmDialog } from "./kit-parts";
import { RowMenu } from "./row-menu";
import {
  TOOL_NUMBER_DEFAULTS,
  hasDescriptionProperty,
  normalizeTools,
  toolsDraftOf,
  toolsErrors,
  toolsUpdateOf,
  withCallDescription,
  type ToolNumberField,
} from "./tools-form";

type Tool = AgentConfigResponse["config"]["toolsBuiltin"][number];

const ICONS: Readonly<Record<string, RowIcon>> = {
  read_file: FileTextIcon,
  write_file: FilePlusIcon,
  edit_file: SquarePenIcon,
  exec_command: SquareTerminalIcon,
  // Types into a command that is still running.
  input_command: KeyboardIcon,
  run_subagent: UsersIcon,
  // Talks with a subagent that is still at work.
  input_subagent: MessagesSquareIcon,
};

/** What a built-in tool does, in the chat's own words, and the name it is recorded by. */
function ToolName({ name }: { name: string }) {
  const word = toolDisplayName(name, true);
  if (word === name) return name;
  return (
    <>
      {word} <span className="font-mono text-xs text-muted-foreground">{name}</span>
    </>
  );
}

export function AgentTools({ data, onSave }: { data: AgentConfigResponse; onSave: SaveConfig }) {
  const T = S.agent.home;
  const stored = data.config.toolsBuiltin;
  // One write at a time: each sends the whole table, so one landing after the other would carry
  // the other's stale copy.
  const [picked, setPicked] = useState<{ name: string; permission: ToolPermission } | null>(null);
  const [removing, setRemoving] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const writing = picked !== null || removing;

  const pick = async (name: string, permission: ToolPermission) => {
    setPicked({ name, permission });
    try {
      const rows = toolsDraftOf(stored).map((r) => (r.name === name ? { ...r, permission } : r));
      await onSave({ config: { toolsBuiltin: toolsUpdateOf(stored, rows) } });
    } finally {
      setPicked(null);
    }
  };
  const remove = async (name: string) => {
    setRemoving(true);
    try {
      const res = await onSave({
        config: { toolsBuiltin: stored.filter((tool) => tool.name !== name) },
      });
      if (res !== null) setDeleting(null);
    } finally {
      setRemoving(false);
    }
  };

  return (
    <>
      <SettingsCard title={T.builtinTools} footnote={T.toolsFootnote}>
        {stored.length === 0 && <SettingsRow label={T.noTools} />}
        {stored.map((tool) => {
          const permission =
            picked?.name === tool.name ? picked.permission : (tool.permission ?? "rw");
          return (
            <SettingsRow
              key={tool.name}
              icon={ICONS[tool.name] ?? WrenchIcon}
              label={<ToolName name={tool.name} />}
              description={T.toolLimits(tool.timeoutMs, tool.maxOutputLength)}
            >
              <ChoiceSelect<ToolPermission>
                variant="plain"
                aria-label={`${tool.name} ${S.agent.toolPermission}`}
                value={permission}
                disabled={writing}
                options={[
                  { value: "r", label: S.agent.permissionReadLabel },
                  { value: "rw", label: S.agent.permissionReadWriteLabel },
                ]}
                onChange={(next) => void pick(tool.name, next)}
              />
              <RowMenu label={S.agent.actionsFor(tool.name)} disabled={writing}>
                <DropdownMenuItem onClick={() => setEditing(tool.name)}>
                  {T.toolEdit}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => setDeleting(tool.name)}>
                  {S.common.delete}
                </DropdownMenuItem>
              </RowMenu>
            </SettingsRow>
          );
        })}
      </SettingsCard>
      <DialogPresence when={stored.find((tool) => tool.name === editing) ?? null}>
        {(tool, presence) => (
          <ToolDialog
            {...presence}
            tool={tool}
            stored={stored}
            onSave={onSave}
            onClose={() => setEditing(null)}
          />
        )}
      </DialogPresence>
      <ConfirmDialog
        open={deleting !== null}
        title={S.agent.deleteTool}
        onClose={() => {
          if (!removing) setDeleting(null);
        }}
        onConfirm={() => {
          if (deleting !== null) void remove(deleting);
        }}
        confirmLabel={S.common.delete}
        busy={removing}
      >
        {deleting !== null ? S.agent.deleteToolBody(deleting) : ""}
      </ConfirmDialog>
    </>
  );
}

interface ToolDraft {
  timeoutMs: string;
  maxOutputLength: string;
  callDescription: boolean;
}

const draftOf = (tool: Tool): ToolDraft => {
  const row = toolsDraftOf([tool])[0]!;
  return {
    timeoutMs: row.timeoutMs,
    maxOutputLength: row.maxOutputLength,
    callDescription: tool.call_description !== false,
  };
};

/** One tool's limits and its call description. An empty box is the default. */
function ToolDialog({
  tool,
  stored,
  onSave,
  onClose,
  ...presence
}: {
  tool: Tool;
  stored: readonly Tool[];
  onSave: SaveConfig;
  onClose: () => void;
  open: boolean;
  onOpenChangeComplete: (open: boolean) => void;
}) {
  const id = useId();
  const rowOf = (draft: ToolDraft) => ({
    name: tool.name,
    permission: tool.permission,
    timeoutMs: draft.timeoutMs,
    maxOutputLength: draft.maxOutputLength,
  });
  const at = useDialogForm(draftOf(tool), onClose, (draft) => [
    normalizeTools([rowOf(draft)]),
    draft.callDescription,
  ]);
  const { form, busy } = at;
  // Checked on Save; after the first press, as the fields change.
  const [submitted, setSubmitted] = useState(false);
  const errors = toolsErrors([rowOf(form.draft)], [rowOf(form.baseline)]);

  const submit = () => {
    setSubmitted(true);
    if (errors !== null) {
      focusFirstInvalid();
      return;
    }
    const rows = toolsDraftOf(stored).map((r) => (r.name === tool.name ? rowOf(form.draft) : r));
    const toolsBuiltin = withCallDescription(
      toolsUpdateOf(stored, rows),
      tool.name,
      form.draft.callDescription,
    );
    void at.run(async () => (await onSave({ config: { toolsBuiltin } })) !== null);
  };

  const number = (field: ToolNumberField, label: string) => {
    const invalid = submitted && errors?.has(`${tool.name}/${field}`) === true;
    return (
      <Field data-invalid={invalid || undefined}>
        <FieldLabel htmlFor={`${id}-${field}`}>{label}</FieldLabel>
        <Input
          id={`${id}-${field}`}
          inputMode="numeric"
          value={form.draft[field]}
          disabled={busy}
          placeholder={S.agent.toolDefaultValue(TOOL_NUMBER_DEFAULTS[field])}
          aria-invalid={invalid || undefined}
          onChange={(e) => form.patch({ [field]: e.target.value } as Partial<ToolDraft>)}
        />
        {invalid && <FieldError>{S.agent.numberInvalid}</FieldError>}
      </Field>
    );
  };

  return (
    <FormDialog
      {...presence}
      at={at}
      title={<ToolName name={tool.name} />}
      submitLabel={S.common.save}
      onSubmit={submit}
    >
      <FieldGroup>
        {number("timeoutMs", S.agent.toolTimeout)}
        {number("maxOutputLength", S.agent.toolMaxOutput)}
        {hasDescriptionProperty(tool) && (
          <Field orientation="horizontal">
            <FieldLabel htmlFor={`${id}-call`} info={S.agent.callDescriptionHint}>
              {S.agent.toolCallDescription}
            </FieldLabel>
            <Switch
              id={`${id}-call`}
              checked={form.draft.callDescription}
              disabled={busy}
              onCheckedChange={(callDescription) => form.patch({ callDescription })}
            />
          </Field>
        )}
        {!hasDescriptionProperty(tool) && (
          <FieldDescription>{S.agent.toolCallDescriptionUnsupported}</FieldDescription>
        )}
      </FieldGroup>
    </FormDialog>
  );
}
