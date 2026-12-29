/**
 * The add / edit dialog of one MCP Server entry (mcp-servers-section.tsx lists them): a Dialog
 * holding one FieldGroup. The transport comes first and decides the fields under it; the
 * permission select and the three budgets follow a separator. Test connection, at the start of
 * the footer, probes the entry as typed (nothing saved; the result is a toast, the models dialog
 * idiom). The server fills vault values only into an entry saved as it
 * is: while the form still says what the saved entry says, the test sends the saved entry itself
 * (mcp-servers-form.ts `entryToTest`), and a new or changed entry that reads the vault is
 * answered "save first", a note in the form rather than a failure. An entry a plugin installed
 * says so under the title: reinstalling the plugin replaces it.
 *
 * A record dialog under the settings commit model: the dialog is one form, Save is live only
 * while the entry as Save would write it (mcp-servers-form.ts `formToServer`) differs from the
 * stored one and is valid, and closing it with unsaved edits (Cancel, Esc, the ×, a press
 * outside) asks first. A field's error shows once the field differs from what the dialog opened
 * with — an untouched required field is marked by its asterisk, not by an error — and every
 * error shows once a test is asked for an entry that cannot be built. A rejection from the
 * server is an alert over the footer, and the dialog stays open with what was typed. The form is
 * mounted only while the dialog is open.
 */
import { useId, useState, type ComponentProps, type ReactNode } from "react";
import type { MCPServerConfig } from "@prismshadow/penguin-core/interfaces";
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
  Input,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Textarea,
  toast,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-kit";
import { CircleAlertIcon, KeyRoundIcon, PlugIcon } from "lucide-react";
import type { Failure } from "@prismshadow/penguin-web/internal";

import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  apiErrorText,
  failureWords,
  useAgentLocation,
  toastApiError,
  toastFailure,
  toldFailure,
  focusFirstInvalid,
} from "@prismshadow/penguin-web/internal";
import {
  emptyMcpForm,
  entryToTest,
  formToServer,
  serverToForm,
  type McpFormError,
  type McpFormField,
  type McpPermissionMode,
  type McpServerFormState,
  type McpTransportKind,
} from "./mcp-servers-form";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/**
 * One labelled text field of the form: the label ("(optional)" after it when `optional`), the
 * control, the hint under it, and its error in place of nothing. `multiline` draws a textarea.
 */
function TextField({
  label,
  required = false,
  optional = false,
  hint,
  error,
  multiline = false,
  className,
  ...control
}: {
  label: string;
  required?: boolean;
  optional?: boolean;
  hint?: ReactNode;
  error?: string | undefined;
  multiline?: boolean;
  className?: string;
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  placeholder?: string;
  rows?: number;
  inputMode?: ComponentProps<"input">["inputMode"];
  /** While the dialog saves: it closes on the answer, over anything typed meanwhile. */
  readOnly?: boolean;
}) {
  const id = useId();
  const described = [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
    .filter((x) => x !== null)
    .join(" ");
  const shared = {
    id,
    required,
    autoComplete: "off",
    spellCheck: false,
    // A number is set in the UI face; a name, a command, a URL or a header is code.
    className: `${control.inputMode === "numeric" ? "tabular-nums" : "font-mono"} ${className ?? ""}`,
    "aria-invalid": error ? true : undefined,
    ...(described !== "" ? { "aria-describedby": described } : {}),
  } as const;
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id} optional={optional}>
        {label}
      </FieldLabel>
      {multiline ? <Textarea {...shared} {...control} /> : <Input {...shared} {...control} />}
      {hint && <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>}
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </Field>
  );
}

/** What an empty required field says: what to type there. */
const REQUIRED_TEXT: Partial<Record<McpFormField, () => string>> = {
  name: () => S.agent.mcpNameRequired,
  command: () => S.agent.mcpCommandRequired,
  url: () => S.agent.mcpUrlRequired,
};

/** Maps a validation error code to its localized message. */
function errorText(err: McpFormError | undefined, field: McpFormField): string | undefined {
  if (!err) return undefined;
  switch (err.code) {
    case "required":
      return REQUIRED_TEXT[field]?.() ?? S.common.requiredField;
    case "name_charset":
      return S.agent.mcpNameInvalid;
    case "url_invalid":
      return S.agent.mcpUrlInvalid;
    case "kv_line":
      return S.agent.mcpLineInvalid(err.line ?? 1);
    case "number":
      return S.agent.mcpNumberInvalid;
    case "duplicate":
      return S.agent.mcpDuplicateName;
  }
}

/** Every text field trimmed: the comparison basis of a form that does not build an entry yet. */
function trimmed(form: McpServerFormState): McpServerFormState {
  const out = { ...form };
  for (const key of Object.keys(out) as (keyof McpServerFormState)[]) {
    const value = out[key];
    if (typeof value === "string") (out as Record<string, unknown>)[key] = value.trim();
  }
  return out;
}

/** What Save would write, for the dirty comparison: the built entry, or the trimmed form. */
function normalizeMcp(form: McpServerFormState): unknown {
  const built = formToServer(form);
  return built.ok ? built.server : { invalid: trimmed(form) };
}

/** Where the docs say how each approval mode reads a server's permission level. */
const MCP_PERMISSION_DOCS_URL = "https://penguin.ooo/docs/agents#add-an-mcp-server";

export interface McpServerDialogProps extends DialogPresenceProps {
  /** The entry being edited; null adds a new one. */
  entry: MCPServerConfig | null;
  /** The other entries' names: the entry may not take one of them. */
  takenNames: readonly string[];
  projectId: string;
  agentId: string;
  /** A plugin's title in the UI language, by its name: who installed an entry that says so. */
  pluginTitle: (name: string) => string;
  /** Writes the entry; resolves with null when stored, else with why not (its report, for a failure). */
  onSubmit: (server: MCPServerConfig) => Promise<Failure | null>;
  onClose: () => void;
}

export function McpServerDialog({
  entry,
  takenNames,
  projectId,
  agentId,
  pluginTitle,
  onSubmit,
  onClose,
  open = true,
  onOpenChangeComplete,
}: McpServerDialogProps) {
  const [initial] = useState(() => (entry === null ? emptyMcpForm() : serverToForm(entry)));
  const form = useFormDraft(initial, { normalize: normalizeMcp });
  // Server-side rejection (transport validation 400), over the dialog's footer.
  const [refused, setRefused] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  // Connectivity probe: runs the current form through POST /config/mcp-test (server-side
  // connect + discovery, nothing saved); the result pops as a toast.
  const [testing, setTesting] = useState(false);
  /** The machine the Agent lives on: the probe runs there, where the server would. */
  const machineId = useAgentLocation();
  // The probe's "save first" answer (an unsaved entry that reads the vault), shown beside the
  // test button until the form changes.
  const [saveFirst, setSaveFirst] = useState(false);
  /**
   * Save, or a test, was pressed on an entry that cannot be built: from then on every error shows,
   * rechecked as the fields change (the kit's Forms pattern checks on submit, not while typing).
   */
  const [revealAll, setRevealAll] = useState(false);

  // http leads (the Add dialog's default), stdio second, legacy sse last.
  const transportOptions: ReadonlyArray<{ value: McpTransportKind; label: string }> = [
    { value: "http", label: "http" },
    { value: "stdio", label: "stdio" },
    { value: "sse", label: "sse" },
  ];
  const transportHints: Record<McpTransportKind, string> = {
    http: S.agent.mcpTransportHttp,
    stdio: S.agent.mcpTransportStdio,
    sse: S.agent.mcpTransportSse,
  };
  // auto leads (the default); an explicit level below it overrides every tool's readOnlyHint.
  const permissionOptions: ReadonlyArray<{
    value: McpPermissionMode;
    triggerLabel: string;
    label: string;
    description: string;
  }> = [
    {
      value: "auto",
      triggerLabel: S.agent.mcpPermissionAuto,
      label: S.agent.mcpPermissionAutoLabel,
      description: S.agent.mcpPermissionAutoDescription,
    },
    {
      value: "r",
      triggerLabel: S.agent.permissionReadLabel,
      label: S.agent.permissionReadLabel,
      description: S.agent.mcpPermissionReadDescription,
    },
    {
      value: "rw",
      triggerLabel: S.agent.permissionReadWriteLabel,
      label: S.agent.permissionReadWriteLabel,
      description: S.agent.mcpPermissionReadWriteDescription,
    },
  ];
  const permissionId = useId();
  const transportId = useId();

  const draft = form.draft;
  const built = formToServer(draft);
  const errors: Partial<Record<McpFormField, McpFormError>> = built.ok ? {} : { ...built.errors };
  // Same-name collision against the other rows (the edited row may keep its own name),
  // rendered under the name field itself, like every other validation error.
  if (built.ok && takenNames.includes(built.server.name)) errors.name = { code: "duplicate" };
  const valid = Object.keys(errors).length === 0;
  /** A field's error, once Save or a test was pressed. */
  const errorOf = (field: McpFormField): string | undefined =>
    revealAll ? errorText(errors[field], field) : undefined;

  const patch = (next: Partial<McpServerFormState>) => {
    form.patch(next);
    setRefused(null);
    setSaveFirst(false);
  };

  /**
   * Probes the form as typed (unsaved values on purpose: verify before persisting). An untouched
   * saved entry goes as saved; a new or changed one that reads the vault is answered "save
   * first" — no vault value is filled into an unsaved entry — which shows beside the button as a
   * note, not as a failure.
   */
  const testConnection = async () => {
    const tested = entryToTest(draft, entry ?? undefined);
    if (!tested.ok) {
      setRevealAll(true);
      focusFirstInvalid();
      return;
    }
    setTesting(true);
    setSaveFirst(false);
    try {
      const res = await api.testAgentMcpServer(projectId, agentId, tested.server, machineId);
      if (res.ok) toast.success(S.agent.mcpTestOk(res.tools?.length ?? 0, res.latencyMs));
      else if (res.saveFirst === true) setSaveFirst(true);
      // The report carries the server's words masked: a stdio child can print its command
      // line, a URL or an environment value.
      else
        toastFailure(
          toldFailure(S.agent.mcpTestFail(res.error ?? S.common.unknownError), {
            what: "an MCP server could not be connected",
            detail: res.error ?? null,
            mask: { hosts: true },
          }),
        );
    } catch (e) {
      toastApiError(e, { text: S.agent.mcpTestFail(apiErrorText(e)) });
    } finally {
      setTesting(false);
    }
  };

  const submit = async () => {
    if (busy) return;
    // An edited entry that changes nothing has nothing to write.
    if (entry !== null && !form.dirty) return;
    if (!built.ok || !valid) {
      setRevealAll(true);
      focusFirstInvalid();
      return;
    }
    setBusy(true);
    try {
      const refusal = await onSubmit(built.server);
      if (refusal === null) onClose();
      else setRefused(failureWords(refusal));
    } finally {
      setBusy(false);
    }
  };

  // The form's target field (command / url) — the same gate the models dialog uses for its
  // test button (disabled until the identity is filled in).
  const targetFilled =
    draft.transport === "stdio" ? draft.command.trim() !== "" : draft.url.trim() !== "";

  return (
    <Dialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{entry === null ? S.agent.mcpAdd : S.agent.mcpEditTitle}</DialogTitle>
          {draft.plugin !== undefined && (
            <DialogDescription>
              {S.agent.mcpFromPlugin(pluginTitle(draft.plugin))}
            </DialogDescription>
          )}
        </DialogHeader>
        <DialogBody>
          <FieldGroup>
            {/* Transport first — the choice decides every field below. A field of the entry,
                so it saves with it. */}
            <Field>
              <FieldLabel id={transportId}>{S.agent.mcpTransport}</FieldLabel>
              <Segmented
                aria-labelledby={transportId}
                className="w-full"
                value={draft.transport}
                disabled={busy}
                onValueChange={(v) => {
                  const next = transportOptions.find((o) => o.value === v);
                  if (next !== undefined) patch({ transport: next.value });
                }}
              >
                {transportOptions.map((option) => (
                  <SegmentedItem key={option.value} value={option.value} className="font-mono">
                    {option.label}
                  </SegmentedItem>
                ))}
              </Segmented>
              <FieldDescription>{transportHints[draft.transport]}</FieldDescription>
            </Field>
            <TextField
              readOnly={busy}
              label={S.agent.mcpName}
              required
              hint={S.agent.mcpNameHint}
              error={errorOf("name")}
              value={draft.name}
              onChange={(e) => patch({ name: e.target.value })}
              placeholder="filesystem"
            />
            {draft.transport === "stdio" ? (
              <>
                <TextField
                  readOnly={busy}
                  label={S.agent.mcpCommand}
                  required
                  error={errorOf("command")}
                  value={draft.command}
                  onChange={(e) => patch({ command: e.target.value })}
                  placeholder="npx"
                />
                <TextField
                  readOnly={busy}
                  multiline
                  label={S.agent.mcpArgs}
                  optional
                  hint={S.agent.mcpArgsHint}
                  rows={3}
                  value={draft.argsText}
                  onChange={(e) => patch({ argsText: e.target.value })}
                  placeholder={"-y\n@modelcontextprotocol/server-filesystem\n."}
                />
                <TextField
                  readOnly={busy}
                  multiline
                  label={S.agent.mcpEnv}
                  optional
                  hint={S.agent.mcpEnvHint}
                  error={errorOf("env")}
                  rows={2}
                  value={draft.envText}
                  onChange={(e) => patch({ envText: e.target.value })}
                  placeholder="API_TOKEN=..."
                />
                <TextField
                  readOnly={busy}
                  label={S.agent.mcpCwd}
                  optional
                  hint={S.agent.mcpCwdHint}
                  value={draft.cwd}
                  onChange={(e) => patch({ cwd: e.target.value })}
                />
              </>
            ) : (
              <>
                <TextField
                  readOnly={busy}
                  label={S.agent.mcpUrl}
                  required
                  error={errorOf("url")}
                  value={draft.url}
                  onChange={(e) => patch({ url: e.target.value })}
                  placeholder="https://example.com/mcp"
                />
                <TextField
                  readOnly={busy}
                  multiline
                  label={S.agent.mcpHeaders}
                  optional
                  hint={S.agent.mcpHeadersHint}
                  error={errorOf("headers")}
                  rows={2}
                  value={draft.headersText}
                  onChange={(e) => patch({ headersText: e.target.value })}
                  placeholder="Authorization: Bearer ..."
                />
              </>
            )}
            <FieldSeparator />
            <Field>
              <FieldLabel htmlFor={permissionId}>{S.agent.mcpPermission}</FieldLabel>
              <Select
                items={permissionOptions.map((o) => ({ value: o.value, label: o.triggerLabel }))}
                value={draft.permission}
                disabled={busy}
                onValueChange={(v) => {
                  const next = permissionOptions.find((o) => o.value === v);
                  if (next !== undefined) patch({ permission: next.value });
                }}
              >
                <SelectTrigger id={permissionId} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {permissionOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      <span className="flex flex-col">
                        <span>{option.label}</span>
                        <span className="text-muted-foreground">{option.description}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>
                {S.agent.mcpPermissionHint}{" "}
                <a
                  href={MCP_PERMISSION_DOCS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-3 hover:text-foreground"
                >
                  {S.agent.mcpPermissionDocs}
                </a>
              </FieldDescription>
            </Field>
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-3">
                <TextField
                  readOnly={busy}
                  label={S.agent.mcpConnectTimeout}
                  error={errorOf("connectTimeoutMs")}
                  value={draft.connectTimeoutMs}
                  inputMode="numeric"
                  onChange={(e) => patch({ connectTimeoutMs: e.target.value })}
                />
                <TextField
                  readOnly={busy}
                  label={S.agent.toolTimeout}
                  error={errorOf("timeoutMs")}
                  value={draft.timeoutMs}
                  inputMode="numeric"
                  onChange={(e) => patch({ timeoutMs: e.target.value })}
                />
                <TextField
                  readOnly={busy}
                  label={S.agent.toolMaxOutput}
                  error={errorOf("maxOutputLength")}
                  value={draft.maxOutputLength}
                  inputMode="numeric"
                  onChange={(e) => patch({ maxOutputLength: e.target.value })}
                />
              </div>
              <FieldDescription>{S.agent.mcpBudgetsHint}</FieldDescription>
            </div>
          </FieldGroup>
        </DialogBody>
        {/* What Test and Save answer stands over their buttons, not at the end of the fields, where
            the body can have it scrolled out of sight. */}
        {/* Not a failure: the entry reads the vault and is not saved as it is, so the test
            fills nothing in. */}
        {saveFirst && (
          <Alert>
            <KeyRoundIcon aria-hidden />
            <AlertDescription>{S.agent.mcpTestSaveFirst}</AlertDescription>
          </Alert>
        )}
        {refused && (
          <Alert variant="destructive">
            <CircleAlertIcon aria-hidden />
            <AlertDescription>{refused}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          {/* The entry-level action, live once the target (command / url) is filled in; its
              result pops as a toast. */}
          <Button
            type="button"
            variant="outline"
            className="sm:me-auto"
            disabled={testing || busy || !targetFilled}
            onClick={() => void testConnection()}
          >
            {testing ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <PlugIcon data-icon="inline-start" aria-hidden />
            )}
            {testing ? S.agent.mcpTesting : S.agent.mcpTest}
          </Button>
          <Button type="button" variant="outline" onClick={requestClose}>
            {S.common.cancel}
          </Button>
          {/* Adding is always pressable: pressing it says what is missing. Saving an edit waits
              for a change. */}
          <Button disabled={busy || (entry !== null && !form.dirty)} onClick={() => void submit()}>
            {busy && <Spinner data-icon="inline-start" />}
            {S.common.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
