/**
 * The add / edit dialog of one MCP Server entry (mcp-servers-section.tsx lists them). Its fields
 * follow the chosen transport; the permission menu, the way the model gets at the tools, the
 * ones turned off and the three budgets sit beside them. A
 * standalone "test connection" button probes the entry as typed (nothing saved; the result is a
 * toast, the models dialog idiom). The server fills vault values only into an entry saved as it
 * is: while the form still says what the saved entry says, the test sends the saved entry itself
 * (mcp-servers-form.ts `entryToTest`), and a new or changed entry that reads the vault is
 * answered "save first", a muted note beside the button rather than a failure. A test also measures
 * what the server's tools take in every request, which is said where direct or on demand is chosen. An entry a plugin
 * installed says so at the top: reinstalling the plugin replaces it.
 *
 * Save stores the entry first, whatever its server says, and then checks the connection with the
 * same probe: the dialog closes once the server answers with its tools. A server that wants a
 * sign-in gets it as the next step of this dialog, and one that doesn't connect is told above
 * the buttons, with the form there to correct it. From the first save on the dialog edits that entry.
 * Closing it, or saving again, leaves an earlier answer unheard.
 *
 * A record dialog under the settings commit model: the dialog is one form, Save is live only
 * while the entry as Save would write it (mcp-servers-form.ts `formToServer`) differs from the
 * stored one and is valid, and closing it with unsaved edits (Cancel, Esc, the ×, a press
 * outside) asks first. A field's error shows once the field differs from what the dialog opened
 * with — an untouched required field is marked by its asterisk, not by an error — and every
 * error shows once a test is asked for an entry that cannot be built. A rejection from the
 * server lands above the buttons, and the dialog stays open with what was typed. The form is
 * mounted only while the dialog is open.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { MCPServerConfig } from "@prismshadow/penguin-core/interfaces";
import {
  Button,
  FailureText,
  GlyphIcon,
  ICONS,
  ICON_GAP,
  ICON_SIZE,
  Input,
  Modal,
  OptionMenu,
  Segmented,
  Spinner,
  Textarea,
  toastSuccess,
  useFormDraft,
  useGuardedClose,
  type Failure,
  type OptionMenuChoice,
} from "@prismshadow/penguin-ui";

import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  apiErrorText,
  formatBytes,
  toneInk,
  type Tone,
  useAgentLocation,
  failureOf,
  toastFailure,
  toldFailure,
} from "@prismshadow/penguin-web/internal";
import {
  definitionTokens,
  emptyMcpForm,
  entryToTest,
  formToServer,
  serverToForm,
  type McpExposure,
  type McpFormError,
  type McpFormField,
  type McpPermissionMode,
  type McpServerFormState,
  type McpTransportKind,
} from "./mcp-servers-form";
import { useSignInFlow } from "./mcp-sign-in";

/** Maps a validation error code to its localized message. */
function errorText(err: McpFormError | undefined): string | undefined {
  if (!err) return undefined;
  switch (err.code) {
    case "required":
      return S.common.requiredField;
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

/** The form field each validated field is typed into. */
const FIELD_INPUT: Record<McpFormField, keyof McpServerFormState> = {
  name: "name",
  command: "command",
  url: "url",
  env: "envText",
  headers: "headersText",
  connectTimeoutMs: "connectTimeoutMs",
  timeoutMs: "timeoutMs",
  maxOutputLength: "maxOutputLength",
};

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

export interface McpServerDialogProps {
  /** The entry being edited; null adds a new one. */
  entry: MCPServerConfig | null;
  /** The other entries' names: the entry may not take one of them. */
  takenNames: readonly string[];
  projectId: string;
  agentId: string;
  /** Who may sign the Agent in, and fill its vault. */
  isOwner: boolean;
  /** The vault keys the stored entry names and the vault lacks. */
  missingKeys: readonly string[];
  /** A plugin's title in the UI language, by its name: who installed an entry that says so. */
  pluginTitle: (name: string) => string;
  /** Writes the entry, which is `entry` from then on; resolves with null when stored, else with why not (its report, for a failure). */
  onSubmit: (server: MCPServerConfig) => Promise<Failure | null>;
  onSignedIn: () => void;
  onClose: () => void;
}

export function McpServerDialog({
  entry,
  takenNames,
  projectId,
  agentId,
  isOwner,
  missingKeys,
  pluginTitle,
  onSubmit,
  onSignedIn,
  onClose,
}: McpServerDialogProps) {
  // Follows the entry: once a new one is stored, the form is compared with that.
  const form = useFormDraft(entry === null ? emptyMcpForm() : serverToForm(entry), {
    normalize: normalizeMcp,
  });
  /** Told above the buttons: why the entry was not stored, or what the check of the stored one found. */
  const [foot, setFoot] = useState<{
    text: ReactNode;
    kind: "refused" | "failed" | "signIn";
  } | null>(null);
  /** This opening stored the entry: its close cancels nothing any more. */
  const [stored, setStored] = useState(false);
  const [busy, setBusy] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  /** The probe that runs (POST /config/mcp-test: server-side connect + discovery): the button's, or the one after a save. */
  const [probing, setProbing] = useState<"test" | "saved" | null>(null);
  /** Counts the probes: only the newest is heard, and none once the dialog is closed. */
  const latest = useRef(0);
  const isClosed = useRef(false);
  useEffect(() => {
    isClosed.current = false;
    return () => {
      isClosed.current = true;
    };
  }, []);
  // As it is when an answer arrives: text typed since the save is neither closed over nor covered by the sign-in.
  const isDirty = useRef(false);
  isDirty.current = form.dirty;
  /** The sign-in stands in the form's place. */
  const [signingIn, setSigningIn] = useState(false);
  /** The machine the Agent lives on: the probe runs there, where the server would. */
  const machineId = useAgentLocation();
  // The probe's answers that are no failure, shown beside the test button until the form changes:
  // the entry reads the vault and is not saved as it is, or its server wants a sign-in.
  const [testNote, setTestNote] = useState<"save" | "signIn" | null>(null);
  /** What the tools take in every request when they are direct, as the last test measured it. */
  const [measured, setMeasured] = useState<{ tools: number; bytes: number } | null>(null);
  /** A test was asked for an entry that cannot be built: every error shows, untouched or not. */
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
  const permissionOptions: ReadonlyArray<OptionMenuChoice<McpPermissionMode>> = [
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

  const exposureOptions: ReadonlyArray<OptionMenuChoice<McpExposure>> = [
    {
      value: "direct",
      triggerLabel: S.agent.mcpExposureDirect,
      label: S.agent.mcpExposureDirect,
      description: S.agent.mcpExposureDirectDescription,
    },
    {
      value: "on-demand",
      triggerLabel: S.agent.mcpExposureOnDemand,
      label: S.agent.mcpExposureOnDemand,
      description: S.agent.mcpExposureOnDemandDescription,
    },
  ];

  const draft = form.draft;
  const exposure = draft.exposure ?? "direct";
  const built = formToServer(draft);
  const errors: Partial<Record<McpFormField, McpFormError>> = built.ok ? {} : { ...built.errors };
  // Same-name collision against the other rows (the edited row may keep its own name),
  // rendered under the name field itself, like every other validation error.
  if (built.ok && takenNames.includes(built.server.name)) errors.name = { code: "duplicate" };
  const valid = Object.keys(errors).length === 0;
  /** A field's error, shown once the field was edited (an untouched required field has its asterisk). */
  const errorOf = (field: McpFormField): string | undefined => {
    const err = errors[field];
    if (err === undefined) return undefined;
    const input = FIELD_INPUT[field];
    const edited = draft[input] !== form.baseline[input];
    return revealAll || edited || err.code !== "required" ? errorText(err) : undefined;
  };

  const patch = (next: Partial<McpServerFormState>) => {
    form.patch(next);
    setFoot(null);
    setTestNote(null);
  };

  /**
   * Asks the server for its tools: for the button, or after a save. An untouched saved entry goes
   * as saved; a new or changed one that reads the vault is answered "save first" — no vault value
   * is filled into an unsaved entry — which is a note, not a failure.
   */
  const probe = async (server: MCPServerConfig, kind: "test" | "saved") => {
    const asked = ++latest.current;
    const isHeard = () => latest.current === asked && !isClosed.current;
    setProbing(kind);
    setTestNote(null);
    setFoot(null);
    const fail = (failure: Failure) => {
      if (kind === "test") toastFailure(failure);
      else setFoot({ text: <FailureText failure={failure} />, kind: "failed" });
    };
    const words = (reason: string) =>
      kind === "test" ? S.agent.mcpTestFail(reason) : S.agent.mcpSaved(S.agent.mcpTestFail(reason));
    try {
      const res = await api.testAgentMcpServer(projectId, agentId, server, machineId);
      if (!isHeard()) return;
      if (res.ok) {
        const tools = res.tools?.length ?? 0;
        if (res.definitionBytes !== undefined) setMeasured({ tools, bytes: res.definitionBytes });
        const connected = S.agent.mcpTestOk(tools, res.latencyMs);
        toastSuccess(kind === "test" ? connected : connected + S.agent.takesEffectSuffix);
        if (kind === "saved" && !isDirty.current) onClose();
      } else if (res.signInRequired === true) {
        if (kind === "test") setTestNote("signIn");
        else if (isOwner && !isDirty.current) setSigningIn(true);
        else setFoot({ text: S.agent.mcpSaved(needsSignIn), kind: "signIn" });
      } else if (res.saveFirst === true) setTestNote("save");
      // The report carries the server's words masked: a stdio child can print its command
      // line, a URL or an environment value.
      else
        fail(
          toldFailure(words(res.error ?? S.common.unknownError), {
            what: "an MCP server could not be connected",
            detail: res.error ?? null,
            mask: { hosts: true },
          }),
        );
    } catch (e) {
      if (isHeard()) fail(failureOf(e, { text: words(apiErrorText(e)) }));
    } finally {
      if (isHeard()) setProbing(null);
    }
  };
  const needsSignIn = isOwner ? S.mcpAuth.testSignIn : S.mcpAuth.ownerSignsIn;

  /** The button's probe, of the form as typed: verify before persisting. */
  const testConnection = () => {
    const tested = entryToTest(draft, entry ?? undefined);
    if (tested.ok) void probe(tested.server, "test");
    else setRevealAll(true);
  };

  const submit = async () => {
    if (!built.ok || !valid || !form.dirty || busy) return;
    latest.current++;
    setProbing(null);
    setBusy(true);
    const refusal = await onSubmit(built.server);
    setBusy(false);
    if (refusal !== null) {
      setFoot({ text: <FailureText failure={refusal} />, kind: "refused" });
      return;
    }
    setStored(true);
    isDirty.current = false;
    await probe(built.server, "saved");
  };

  const signIn = useSignInFlow({
    projectId,
    agentId,
    machineId,
    server: signingIn ? entry!.name : null,
    onDone: () => {
      setSigningIn(false);
      onSignedIn();
      if (!isClosed.current) void probe(entry!, "saved");
    },
  });

  /** What stands above the buttons, in view however far the form is scrolled. */
  const told: { text: ReactNode; tone: Tone } | null =
    probing === "saved"
      ? {
          tone: "muted",
          text: (
            <span className={`inline-flex items-center ${ICON_GAP.row}`}>
              <Spinner size="xs" label={S.common.loading} />
              {S.agent.mcpSaved(S.agent.mcpChecking)}
            </span>
          ),
        }
      : foot?.kind === "failed" && missingKeys.length > 0
        ? {
            tone: "attention",
            text: S.agent.mcpSaved(
              `${S.plugins.mcpNeedsSetup([...missingKeys])} · ${isOwner ? S.plugins.mcpSetUpWhere : S.plugins.mcpSetUpByOwner}`,
            ),
          }
        : foot && { text: foot.text, tone: foot.kind === "signIn" ? "attention" : "danger" };

  // The form's target field (command / url) — the same gate the models dialog uses for its
  // test button (disabled until the identity is filled in).
  const targetFilled =
    draft.transport === "stdio" ? draft.command.trim() !== "" : draft.url.trim() !== "";

  if (signingIn) {
    return (
      <Modal
        open
        title={S.mcpAuth.title(entry!.name)}
        onClose={requestClose}
        footer={
          <>
            <Button size="sm" onClick={requestClose}>
              {S.mcpAuth.later}
            </Button>
            {signIn.action}
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm">{S.mcpAuth.savedNeedsSignIn}</p>
          {signIn.body}
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      title={entry === null ? S.agent.mcpAdd : S.agent.mcpEditTitle}
      onClose={requestClose}
      footer={
        <>
          {told !== null && (
            <div
              role="status"
              className={`max-h-32 w-full overflow-y-auto text-xs [overflow-wrap:anywhere] ${toneInk[told.tone]}`}
            >
              {told.text}
            </div>
          )}
          <Button size="sm" onClick={requestClose}>
            {stored && !form.dirty ? S.common.close : S.common.cancel}
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={!form.dirty || !valid || busy}
            onClick={() => void submit()}
          >
            {S.common.save}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {draft.plugin !== undefined && (
          <p className="text-xs text-fg-muted">
            {S.agent.mcpFromPlugin(pluginTitle(draft.plugin))}
          </p>
        )}
        {/* Transport first, as tab-style switches — the choice decides every field below. A
            field of the entry, so it saves with it. */}
        <div className="space-y-1">
          <Segmented
            options={transportOptions}
            value={draft.transport}
            onChange={(v) => patch({ transport: v })}
          />
          <p className="text-xs text-gray-400 dark:text-gray-500">
            {transportHints[draft.transport]}
          </p>
        </div>
        {/* Entry-level action right under the tabs — the models dialog idiom: a standalone
            test button, enabled once the target (command / url) is filled in; the result
            pops as a toast. */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={probing !== null || busy || !targetFilled}
            onClick={testConnection}
          >
            {probing === "test" ? S.agent.mcpTesting : S.agent.mcpTest}
          </Button>
          {/* Not a failure: a muted line with its glyph in the attention tone, no red. */}
          {testNote !== null && (
            <span className={`inline-flex items-center ${ICON_GAP.row} text-xs text-fg-muted`}>
              <GlyphIcon
                d={testNote === "save" ? ICONS.key : ICONS.signIn}
                size={ICON_SIZE.inlineGlyph}
                className={`shrink-0 ${toneInk.attention}`}
              />
              {testNote === "save" ? S.agent.mcpTestSaveFirst : needsSignIn}
            </span>
          )}
          {testNote === "signIn" && isOwner && (
            <Button
              size="sm"
              disabled={busy || !valid}
              onClick={() => (form.dirty ? void submit() : setSigningIn(true))}
            >
              {form.dirty ? S.mcpAuth.saveAndSignIn : S.mcpAuth.signIn}
            </Button>
          )}
        </div>
        <Input
          size="sm"
          label={S.agent.mcpName}
          required
          hint={S.agent.mcpNameHint}
          error={errorOf("name")}
          value={draft.name}
          onChange={(e) => patch({ name: e.target.value })}
          className="font-mono"
          placeholder="filesystem"
          autoComplete="off"
        />
        {draft.transport === "stdio" ? (
          <>
            <Input
              size="sm"
              label={S.agent.mcpCommand}
              required
              error={errorOf("command")}
              value={draft.command}
              onChange={(e) => patch({ command: e.target.value })}
              className="font-mono"
              placeholder="npx"
              autoComplete="off"
            />
            <Textarea
              size="sm"
              mono
              label={S.agent.mcpArgs}
              hint={S.agent.mcpArgsHint}
              rows={3}
              value={draft.argsText}
              onChange={(e) => patch({ argsText: e.target.value })}
              placeholder={"-y\n@modelcontextprotocol/server-filesystem\n."}
            />
            <Textarea
              size="sm"
              mono
              label={S.agent.mcpEnv}
              hint={S.agent.mcpEnvHint}
              error={errorOf("env")}
              rows={2}
              value={draft.envText}
              onChange={(e) => patch({ envText: e.target.value })}
              placeholder="API_TOKEN=..."
            />
            <Input
              size="sm"
              label={S.agent.mcpCwd}
              hint={S.agent.mcpCwdHint}
              value={draft.cwd}
              onChange={(e) => patch({ cwd: e.target.value })}
              className="font-mono"
              autoComplete="off"
            />
          </>
        ) : (
          <>
            <Input
              size="sm"
              label={S.agent.mcpUrl}
              required
              error={errorOf("url")}
              value={draft.url}
              onChange={(e) => patch({ url: e.target.value })}
              className="font-mono"
              placeholder="https://example.com/mcp"
              autoComplete="off"
            />
            <Textarea
              size="sm"
              mono
              label={S.agent.mcpHeaders}
              hint={S.agent.mcpHeadersHint}
              error={errorOf("headers")}
              rows={2}
              value={draft.headersText}
              onChange={(e) => patch({ headersText: e.target.value })}
              placeholder="Authorization: Bearer ..."
            />
          </>
        )}
        <div className="space-y-1">
          <OptionMenu
            size="sm"
            fullWidth
            label={S.agent.mcpPermission}
            options={permissionOptions}
            value={draft.permission}
            onChange={(v) => patch({ permission: v })}
          />
          <p className="text-xs text-gray-400 dark:text-gray-500">{S.agent.mcpPermissionHint}</p>
        </div>
        <div className="space-y-1">
          <OptionMenu
            size="sm"
            fullWidth
            label={S.agent.mcpExposure}
            options={exposureOptions}
            value={exposure}
            // Back at what an entry that doesn't say it means: that is no change of the entry.
            onChange={(v) =>
              patch({
                exposure: v === "direct" && form.baseline.exposure === undefined ? undefined : v,
              })
            }
          />
          <p className="text-xs text-gray-400 dark:text-gray-500">
            {measured === null
              ? S.agent.mcpExposureHint
              : S.agent.mcpExposureMeasured(
                  measured.tools,
                  definitionTokens(measured.bytes),
                  formatBytes(measured.bytes),
                )}
          </p>
        </div>
        {exposure === "on-demand" && (
          <Input
            size="sm"
            label={S.agent.mcpDescription}
            hint={S.agent.mcpDescriptionHint}
            value={draft.description}
            onChange={(e) => patch({ description: e.target.value })}
            placeholder={S.agent.mcpDescriptionPlaceholder}
            autoComplete="off"
          />
        )}
        <Textarea
          size="sm"
          mono
          label={S.agent.mcpDisabledTools}
          hint={S.agent.mcpDisabledToolsHint}
          rows={2}
          value={draft.disabledToolsText}
          onChange={(e) => patch({ disabledToolsText: e.target.value })}
        />
        <div className="grid grid-cols-3 gap-2">
          <Input
            size="sm"
            label={S.agent.mcpConnectTimeout}
            error={errorOf("connectTimeoutMs")}
            value={draft.connectTimeoutMs}
            inputMode="numeric"
            onChange={(e) => patch({ connectTimeoutMs: e.target.value })}
            className="font-mono"
            autoComplete="off"
          />
          <Input
            size="sm"
            label={S.agent.toolTimeout}
            error={errorOf("timeoutMs")}
            value={draft.timeoutMs}
            inputMode="numeric"
            onChange={(e) => patch({ timeoutMs: e.target.value })}
            className="font-mono"
            autoComplete="off"
          />
          <Input
            size="sm"
            label={S.agent.toolMaxOutput}
            error={errorOf("maxOutputLength")}
            value={draft.maxOutputLength}
            inputMode="numeric"
            onChange={(e) => patch({ maxOutputLength: e.target.value })}
            className="font-mono"
            autoComplete="off"
          />
        </div>
        <p className="text-xs text-gray-400 dark:text-gray-500">{S.agent.mcpBudgetsHint}</p>
      </div>
    </Modal>
  );
}
