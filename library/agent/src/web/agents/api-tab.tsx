/**
 * Agent settings page "API" tab: whether external programs may talk to this Agent over its public
 * API (the AMSP stream under /api/amsp/v1), the defaults its API conversations start with,
 * the address and id a program needs, the keys, and two examples that call it.
 *
 * Everything here is this server's, kept in its database — not in the Agent State, not in the
 * synced Project file — so the Agent can neither expose itself nor loosen its own approvals. Any
 * member reads it; only the Project owner changes it. Selectors apply immediately; typed
 * concurrency changes use Save. Turning the API on writes at once, while turning it off and
 * deleting a key ask first,
 * because a program using them is refused from then on. A new key's secret exists only in the
 * create response: it is shown once, in a panel with its copy button, until Done, and afterwards
 * the list names the key by its prefix alone. The name typed for a new key is a one-field form:
 * Create (or Enter) is live once a name is typed, Cancel or Esc drops it, and leaving the tab
 * with a name typed asks first.
 *
 * Laid out as a settings page: the switch alone while it is off; once on, the address as a
 * description list, the keys as a card whose rows each carry a menu (Delete) and whose foot holds
 * keyless access, the new-Session defaults and the run settings as field sets, the examples as a
 * card, and Try it last.
 *
 * The admin's server-wide switch (Settings › Server › Agent API) overrides every Agent: when it is
 * off the switch here is disabled and says so, and nothing is lost. The tab's own read carries that
 * switch (`serverEnabled`), so every member sees it, not only an admin.
 *
 * The owner's tab ends with Try it (api-try-panel.tsx): one real API run on the owner's sign-in,
 * its stream shown as a program would receive it.
 */
import { Fragment, useCallback, useEffect, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import type {
  AgentApiKeyInfo,
  AgentApiResponse,
  AgentApiSettings,
  AgentApiUpdateRequest,
  ApprovalMode,
} from "@prismshadow/penguin-server/api";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
  CopyButton,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Empty,
  EmptyDescription,
  EmptyHeader,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
  MetaLine,
  MetaLineItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  useHighlightedCode,
} from "@prismshadow/penguin-kit";
import {
  BookOpenIcon,
  EllipsisIcon,
  KeyRoundIcon,
  PlusIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from "lucide-react";
import { useUnsavedChanges } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  formatDateTime,
  S,
  useProject,
  useAgentLocation,
  useMachineInfo,
  toastApiError,
  failureNode,
} from "@prismshadow/penguin-web/internal";
import { APPROVAL_MODES } from "@prismshadow/penguin-web/internal-hub";
import { ApiSessionSettings, ApiConcurrencySettings } from "./api-session-settings";
import { ApiTryPanel } from "./api-try-panel";
import { ConfirmDialog, Loading, SwitchRow, Tip } from "./kit-parts";
export const AGENT_API_DOCS_URL = "https://penguin.ooo/docs/agent-api";

/** One example, highlighted, with its language as the title and a copy button. */
function ExampleCode({ code, language }: { code: string; language: string }) {
  const lines = useHighlightedCode(code, language);
  return (
    <CodeBlock data-language={language}>
      <CodeBlockHeader>
        <CodeBlockTitle>{language}</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={code} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent>
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

/** The public API's root on the server this page was served from. */
export function agentApiBaseUrl(origin: string): string {
  return `${origin}/api/amsp/v1`;
}

/** How the API names an Agent: the Project and the Agent, qualified. */
export function agentApiRef(projectId: string, agentId: string): string {
  return `${projectId}/${agentId}`;
}

/** A curl call and an SDK call against this Agent, with the key left as an environment variable. */
export function agentApiExamples(baseUrl: string, agentRef: string): { curl: string; sdk: string } {
  const curl = [
    `curl -N ${baseUrl}/agents/${agentRef}/runs \\`,
    `  -H "Authorization: Bearer $PENGUIN_AGENT_KEY" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{"input":"Hello"}'`,
  ].join("\n");
  const sdk = [
    `import { AgentClient } from "@prismshadow/amsp";`,
    ``,
    `const client = new AgentClient({`,
    `  baseUrl: "${baseUrl}",`,
    `  agent: "${agentRef}",`,
    `  apiKey: process.env.PENGUIN_AGENT_KEY,`,
    `});`,
    ``,
    `// The Session's records as they stream; run() returns the result alone.`,
    `const run = client.stream({ input: "Hello" });`,
    `for await (const record of run) {`,
    `  const p = record.payload;`,
    `  if ("type" in p && p.type === "partial_text") process.stdout.write(p.text);`,
    `}`,
    `const { text, sessionId } = await run.result();`,
  ].join("\n");
  return { curl, sdk };
}

/** Writes the Agent's API off. Reached only through the confirm. */
const switchOffAgentApi = (
  projectId: string,
  agentId: string,
  machineId: string | null,
): Promise<AgentApiResponse> => api.putAgentApi(projectId, agentId, { enabled: false }, machineId);

/** Opens the Agent to callers without a key. Reached only through the confirm. */
const switchOnKeyless = (
  projectId: string,
  agentId: string,
  machineId: string | null,
): Promise<AgentApiResponse> => api.putAgentApi(projectId, agentId, { open: true }, machineId);

/**
 * The warning before keyless access goes on, in the danger tone: once it is on, anything that
 * can reach the server talks to the Agent on the Project's models and credentials. Answered yes,
 * it says the write began, writes the switch on and hands on the outcome. Turning it off needs
 * no question.
 */
export function KeylessOnConfirm({
  open,
  projectId,
  agentId,
  machineId = null,
  onClose,
  onWriting,
  onSettled,
}: {
  open: boolean;
  projectId: string;
  agentId: string;
  /** The machine the Agent lives on, where the switch is written; null for this server. */
  machineId?: string | null;
  onClose: () => void;
  onWriting: () => void;
  onSettled: (outcome: AgentApiResponse | { error: unknown }) => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      title={S.agent.apiOpenTitle}
      onClose={onClose}
      onConfirm={() => {
        onClose();
        onWriting();
        switchOnKeyless(projectId, agentId, machineId).then(
          (res) => onSettled(res),
          (error: unknown) => onSettled({ error }),
        );
      }}
      confirmLabel={S.agent.apiOpenConfirm}
    >
      <p>{S.agent.apiOpenBody}</p>
    </ConfirmDialog>
  );
}

/** Deletes one key. Reached only through the confirm. */
const deleteKey = (
  projectId: string,
  agentId: string,
  keyId: string,
  machineId: string | null,
): Promise<void> => api.deleteAgentApiKey(projectId, agentId, keyId, machineId);

/**
 * The question before the Agent's API goes off, in the danger tone. Answered yes, it says the
 * write began, writes the switch off and hands on the outcome: what the server stored, or the
 * failure.
 */
export function AgentApiOffConfirm({
  open,
  projectId,
  agentId,
  machineId = null,
  onClose,
  onWriting,
  onSettled,
}: {
  open: boolean;
  projectId: string;
  agentId: string;
  /** The machine the Agent lives on, where the switch is written; null for this server. */
  machineId?: string | null;
  onClose: () => void;
  onWriting: () => void;
  onSettled: (outcome: AgentApiResponse | { error: unknown }) => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      title={S.agent.apiOffTitle}
      onClose={onClose}
      onConfirm={() => {
        onClose();
        onWriting();
        switchOffAgentApi(projectId, agentId, machineId).then(
          (res) => onSettled(res),
          (error: unknown) => onSettled({ error }),
        );
      }}
      confirmLabel={S.agent.apiOff}
    >
      <p>{S.agent.apiOffBody}</p>
    </ConfirmDialog>
  );
}

/**
 * The question before a key is deleted, naming it, in the danger tone. Answered yes, it deletes
 * the key and hands on which one went; a refused delete says why and hands on nothing.
 */
export function DeleteKeyConfirm({
  record,
  projectId,
  agentId,
  machineId = null,
  onClose,
  onDeleted,
}: {
  /** The key in question; null keeps the dialog closed. */
  record: AgentApiKeyInfo | null;
  projectId: string;
  agentId: string;
  /** The machine the Agent lives on, where the key is deleted; null for this server. */
  machineId?: string | null;
  onClose: () => void;
  onDeleted: (keyId: string) => void;
}) {
  return (
    <ConfirmDialog
      open={record !== null}
      title={S.agent.apiDeleteKey}
      onClose={onClose}
      onConfirm={() => {
        if (record === null) return;
        onClose();
        deleteKey(projectId, agentId, record.keyId, machineId).then(
          () => onDeleted(record.keyId),
          (error: unknown) => toastApiError(error),
        );
      }}
      confirmLabel={S.common.delete}
    >
      <p>{record !== null ? S.agent.apiDeleteKeyBody(record.name) : ""}</p>
    </ConfirmDialog>
  );
}

/** One value a program needs, in mono with its copy button. */
function ConnectionItem({ label, value }: { label: string; value: string }) {
  return (
    <DescriptionListItem>
      <DescriptionListTerm>{label}</DescriptionListTerm>
      <DescriptionListDetails className="flex items-start gap-1">
        <span className="min-w-0 flex-1 font-mono break-all">{value}</span>
        <Tip label={S.agent.apiCopy(label)}>
          <CopyButton value={value} size="icon-xs" aria-label={S.agent.apiCopy(label)} />
        </Tip>
      </DescriptionListDetails>
    </DescriptionListItem>
  );
}

/**
 * A just-created key's secret, the one time it is on screen: an alert in the warning tone that
 * stays until Done, the secret in mono with its copy button.
 */
export function OneTimeKey({ secret, onDone }: { secret: string; onDone: () => void }) {
  return (
    <Alert variant="warning">
      <KeyRoundIcon aria-hidden />
      <AlertTitle>{S.agent.apiKeyShownOnce}</AlertTitle>
      <AlertDescription className="flex items-start gap-1">
        <span className="min-w-0 flex-1 font-mono break-all text-foreground">{secret}</span>
        <Tip label={S.agent.apiCopySecret}>
          <CopyButton value={secret} size="icon-xs" aria-label={S.agent.apiCopySecret} />
        </Tip>
      </AlertDescription>
      <AlertAction>
        <Button size="sm" onClick={onDone}>
          {S.agent.apiKeyDone}
        </Button>
      </AlertAction>
    </Alert>
  );
}

/**
 * One key: its name, and under it the prefix it is told apart by, when it was made and when
 * it was last used. The owner's row ends in its menu, which holds Delete.
 */
function KeyRow({
  record,
  canDelete,
  onDelete,
}: {
  record: AgentApiKeyInfo;
  canDelete: boolean;
  onDelete: (record: AgentApiKeyInfo) => void;
}) {
  return (
    <Item data-testid="api-key" size="sm">
      <ItemMedia variant="icon">
        <KeyRoundIcon aria-hidden />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle>{record.name}</ItemTitle>
        {/* A MetaLine never wraps: each fact is its own line, side by side when there is room
            and stacked on a phone, so Created and Last used are never cut. */}
        <div className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
          <MetaLine>
            <MetaLineItem className="font-mono">{record.prefix}…</MetaLineItem>
          </MetaLine>
          <MetaLine>
            <MetaLineItem>
              {S.agent.apiKeyCreated}&nbsp;
              <span className="tabular-nums">{formatDateTime(record.createdAt)}</span>
            </MetaLineItem>
          </MetaLine>
          <MetaLine>
            <MetaLineItem>
              {S.agent.apiKeyLastUsed}&nbsp;
              <span className="tabular-nums">
                {record.lastUsedAt === null
                  ? S.agent.apiKeyNever
                  : formatDateTime(record.lastUsedAt)}
              </span>
            </MetaLineItem>
          </MetaLine>
        </div>
      </ItemContent>
      {canDelete && (
        <ItemActions>
          <DropdownMenu>
            <Tip label={S.agent.actionsFor(record.name)}>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={S.agent.actionsFor(record.name)}
                  />
                }
              >
                <EllipsisIcon aria-hidden />
              </DropdownMenuTrigger>
            </Tip>
            <DropdownMenuContent align="end">
              <DropdownMenuItem variant="destructive" onClick={() => onDelete(record)}>
                <Trash2Icon aria-hidden />
                {S.agent.apiDeleteKey}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </ItemActions>
      )}
    </Item>
  );
}

export interface ApiTabViewProps {
  projectId: string;
  agentId: string;
  settings: AgentApiSettings;
  /** The admin's server-wide switch, as the tab's own read reports it to every member. */
  serverEnabled: boolean;
  isOwner: boolean;
  busy: boolean;
  baseUrl: string;
  /** What the Base URL is called: by default plain; for a machine's Agent, where the URL is. */
  baseUrlLabel?: string;
  agentRef: string;
  /** The name typed for a new key; null while no key is being made. */
  draftName: string | null;
  draftError?: ReactNode;
  /** A just-created key's secret, until Done; null otherwise. */
  secret: string | null;
  sessionSettings: ReactNode;
  concurrencySettings: ReactNode;
  onToggleEnabled: (next: boolean) => void;
  onApprovalMode: (mode: ApprovalMode) => void;
  onToggleOpen: (next: boolean) => void;
  onStartKey: () => void;
  onDraftName: (name: string) => void;
  onCreateKey: () => void;
  onCancelKey: () => void;
  onSecretDone: () => void;
  onDeleteKey: (record: AgentApiKeyInfo) => void;
}

/**
 * The tab as it reads for one state of the settings: no state of its own. A settings page: the
 * switch, then how a program reaches the Agent (the address, the keys), how its conversations
 * run (the new-Session defaults, the run settings), and how to call it (the examples, Try it).
 */
export function ApiTabView(p: ApiTabViewProps) {
  const serverOff = !p.serverEnabled;
  const examples = agentApiExamples(p.baseUrl, p.agentRef);
  const nameTyped = (p.draftName ?? "").trim() !== "";
  // Plain, not useId: the view is a function of its props alone, and is called as one.
  const approvalId = `api-approval-mode-${p.agentRef}`;
  const draftId = `api-key-name-${p.agentRef}`;
  const onDraftKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && !e.nativeEvent.isComposing) {
      e.stopPropagation();
      p.onCancelKey();
    }
  };
  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-3">
        <SwitchRow
          label={S.agent.apiEnable}
          description={S.agent.apiEnableHint}
          checked={p.settings.enabled}
          onCheckedChange={p.onToggleEnabled}
          disabled={!p.isOwner || serverOff || p.busy}
        />
        {serverOff && (
          <Alert variant="warning">
            <TriangleAlertIcon aria-hidden />
            <AlertDescription>{S.agent.apiAdminOff}</AlertDescription>
          </Alert>
        )}
        {!p.isOwner && <FieldDescription>{S.agent.apiOwnerOnly}</FieldDescription>}
      </div>

      {p.settings.enabled && (
        <>
          <FieldSeparator />
          <FieldSet>
            <FieldLegend>{S.agent.apiConnection}</FieldLegend>
            <DescriptionList>
              <ConnectionItem label={p.baseUrlLabel ?? S.agent.apiBaseUrl} value={p.baseUrl} />
              <ConnectionItem label={S.agent.apiAgentId} value={p.agentRef} />
            </DescriptionList>
          </FieldSet>

          <Card>
            <CardHeader>
              <CardTitle>{S.agent.apiKeys}</CardTitle>
              {p.isOwner && p.draftName === null && (
                <CardAction>
                  <Button size="sm" variant="outline" disabled={p.busy} onClick={p.onStartKey}>
                    <PlusIcon data-icon="inline-start" aria-hidden />
                    {S.agent.apiNewKey}
                  </Button>
                </CardAction>
              )}
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {p.draftName !== null && (
                // A one-field form: Create (or Enter) once a name is typed, Cancel or Esc drops it.
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (nameTyped && !p.busy) p.onCreateKey();
                  }}
                >
                  <Field data-invalid={p.draftError ? true : undefined}>
                    <FieldLabel htmlFor={draftId}>{S.agent.apiKeyName}</FieldLabel>
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        id={draftId}
                        className="min-w-0 flex-1 sm:max-w-xs"
                        value={p.draftName}
                        maxLength={64}
                        aria-invalid={p.draftError ? true : undefined}
                        autoFocus
                        onChange={(e) => p.onDraftName(e.target.value)}
                        onKeyDown={onDraftKey}
                      />
                      <Button size="sm" type="submit" disabled={!nameTyped || p.busy}>
                        {p.busy && <Spinner data-icon="inline-start" />}
                        {S.common.create}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={p.onCancelKey}>
                        {S.common.cancel}
                      </Button>
                    </div>
                    <FieldError>{p.draftError}</FieldError>
                  </Field>
                </form>
              )}
              {p.secret !== null && <OneTimeKey secret={p.secret} onDone={p.onSecretDone} />}
              {p.settings.keys.length === 0 ? (
                <Empty className="border py-6">
                  <EmptyHeader>
                    <EmptyDescription>{S.agent.apiKeysEmpty}</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <ItemGroup className="rounded-xl border">
                  {p.settings.keys.map((record, i) => (
                    <Fragment key={record.keyId}>
                      {i > 0 && <ItemSeparator />}
                      <KeyRow record={record} canDelete={p.isOwner} onDelete={p.onDeleteKey} />
                    </Fragment>
                  ))}
                </ItemGroup>
              )}
              <FieldSeparator />
              <SwitchRow
                label={S.agent.apiOpen}
                description={S.agent.apiOpenHint}
                checked={p.settings.open}
                onCheckedChange={p.onToggleOpen}
                disabled={!p.isOwner || p.busy}
              />
            </CardContent>
          </Card>

          <FieldSeparator />
          {p.sessionSettings}
          <FieldSeparator />
          <FieldSet>
            <FieldLegend>{S.agent.apiRunLimits}</FieldLegend>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor={approvalId} info={S.agent.apiApprovalModeHint}>
                  {S.agent.apiApprovalMode}
                </FieldLabel>
                <Select
                  items={APPROVAL_MODES.map((mode) => ({
                    value: mode,
                    label: S.chat.approvalModeNames[mode] ?? mode,
                  }))}
                  value={p.settings.approvalMode}
                  disabled={!p.isOwner || p.busy}
                  onValueChange={(value) => {
                    const mode = APPROVAL_MODES.find((m) => m === value);
                    if (mode !== undefined) p.onApprovalMode(mode);
                  }}
                >
                  <SelectTrigger id={approvalId} className="w-full sm:max-w-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {APPROVAL_MODES.map((mode) => (
                      <SelectItem key={mode} value={mode}>
                        {S.chat.approvalModeNames[mode] ?? mode}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {p.concurrencySettings}
            </FieldGroup>
          </FieldSet>

          <Card>
            <CardHeader>
              <CardTitle>{S.agent.apiExamples}</CardTitle>
              <CardAction>
                <Button
                  variant="outline"
                  size="sm"
                  nativeButton={false}
                  render={<a href={AGENT_API_DOCS_URL} target="_blank" rel="noopener noreferrer" />}
                >
                  <BookOpenIcon data-icon="inline-start" aria-hidden />
                  {S.agent.apiReadDocs}
                </Button>
                <CopyButton
                  variant="outline"
                  size="sm"
                  value={() => S.agent.apiAgentPrompt(AGENT_API_DOCS_URL, p.baseUrl, p.agentRef)}
                >
                  {S.agent.apiCopyAgentPrompt}
                </CopyButton>
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <ExampleCode language="bash" code={examples.curl} />
              <ExampleCode language="typescript" code={examples.sdk} />
            </CardContent>
          </Card>

          {p.isOwner && (
            <ApiTryPanel
              // Another Agent's tab starts its own Try it: no Session carried over.
              key={p.agentRef}
              projectId={p.projectId}
              agentId={p.agentId}
              disabledReason={serverOff ? S.agent.apiAdminOff : undefined}
            />
          )}
        </>
      )}
    </div>
  );
}

export function ApiTab({
  projectId,
  agentId,
  isOwner,
}: {
  projectId: string;
  agentId: string;
  isOwner: boolean;
}) {
  const { reloadAgents: reloadHere } = useProject();
  /**
   * The machine the Agent lives on (null: this server). Its API is served by that machine's
   * server, on the port it listens on over there.
   */
  const machineId = useAgentLocation();
  const machine = useMachineInfo(machineId);
  const reloadAgents = useCallback(
    () => (machineId === null ? reloadHere() : Promise.resolve()),
    [machineId, reloadHere],
  );
  const [settings, setSettings] = useState<AgentApiSettings | null>(null);
  // Only the initial load failure renders inline; writes report via toast.
  const [loadError, setLoadError] = useState<ReactNode>(null);
  const [serverEnabled, setServerEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const [confirmKeyless, setConfirmKeyless] = useState(false);
  const [deleting, setDeleting] = useState<AgentApiKeyInfo | null>(null);
  const [draftName, setDraftName] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<ReactNode>(undefined);
  const [secret, setSecret] = useState<string | null>(null);
  /** Drops the name typed for a new key: Cancel, Esc, and what a confirmed leave runs. */
  const dropDraft = () => {
    setDraftName(null);
    setDraftError(undefined);
  };
  // A typed key name is unsaved input: leaving the tab with one asks first. The row's own
  // Cancel and Esc drop it without asking — they are the explicit discard, like a Reset.
  useUnsavedChanges((draftName ?? "").trim() !== "", { discard: dropDraft });

  useEffect(() => {
    let cancelled = false;
    setSettings(null);
    setLoadError(null);
    api.getAgentApi(projectId, agentId, machineId).then(
      (res) => {
        if (cancelled) return;
        setSettings(res.api);
        setServerEnabled(res.serverEnabled);
      },
      (e: unknown) => {
        if (cancelled) return;
        setLoadError(failureNode(e, { what: "an Agent's API settings could not be loaded" }));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [projectId, agentId, machineId]);

  /** One settings write: the stored answer replaces the view, a failure says why. */
  const write = useCallback(
    async (patch: AgentApiUpdateRequest) => {
      setBusy(true);
      try {
        const res = await api.putAgentApi(projectId, agentId, patch, machineId);
        setSettings(res.api);
        setServerEnabled(res.serverEnabled);
        // The Agents list marks an Agent whose API is on.
        if (patch.enabled !== undefined) void reloadAgents();
      } catch (e) {
        toastApiError(e);
      } finally {
        setBusy(false);
      }
    },
    [projectId, agentId, machineId, reloadAgents],
  );

  const createKey = async () => {
    const name = (draftName ?? "").trim();
    if (name === "" || busy) return;
    setBusy(true);
    try {
      const res = await api.createAgentApiKey(projectId, agentId, { name }, machineId);
      setSettings((prev) => (prev === null ? prev : { ...prev, keys: [...prev.keys, res.key] }));
      setSecret(res.secret);
      setDraftName(null);
      setDraftError(undefined);
    } catch (e) {
      setDraftError(failureNode(e, { what: "an Agent API key could not be created" }));
    } finally {
      setBusy(false);
    }
  };

  if (loadError !== null)
    return (
      <Alert variant="destructive">
        <TriangleAlertIcon aria-hidden />
        <AlertDescription>{loadError}</AlertDescription>
      </Alert>
    );
  if (settings === null) return <Loading rows={3} />;

  return (
    <>
      <ApiTabView
        projectId={projectId}
        agentId={agentId}
        settings={settings}
        serverEnabled={serverEnabled}
        isOwner={isOwner}
        busy={busy}
        baseUrl={agentApiBaseUrl(
          machineId === null
            ? window.location.origin
            : `http://localhost:${machine?.port ?? "<port>"}`,
        )}
        {...(machine !== null ? { baseUrlLabel: S.agent.apiBaseUrlOnMachine(machine.label) } : {})}
        agentRef={agentApiRef(projectId, agentId)}
        draftName={draftName}
        {...(draftError !== undefined ? { draftError } : {})}
        secret={secret}
        sessionSettings={
          <ApiSessionSettings
            key={`settings:${projectId}/${agentId}`}
            projectId={projectId}
            agentId={agentId}
            settings={settings}
            disabled={!isOwner || busy}
            onSaved={(res) => {
              setSettings(res.api);
              setServerEnabled(res.serverEnabled);
            }}
            onBusy={setBusy}
          />
        }
        concurrencySettings={
          <ApiConcurrencySettings
            key={`concurrency:${projectId}/${agentId}`}
            projectId={projectId}
            agentId={agentId}
            settings={settings}
            disabled={!isOwner || busy}
            onSaved={(res) => {
              setSettings(res.api);
              setServerEnabled(res.serverEnabled);
            }}
            onBusy={setBusy}
          />
        }
        onToggleEnabled={(next) => {
          if (next) void write({ enabled: true });
          else setConfirmOff(true);
        }}
        onApprovalMode={(approvalMode) => void write({ approvalMode })}
        onToggleOpen={(open) => {
          if (open) setConfirmKeyless(true);
          else void write({ open: false });
        }}
        onStartKey={() => {
          setDraftName("");
          setDraftError(undefined);
        }}
        onDraftName={(name) => {
          setDraftName(name);
          setDraftError(undefined);
        }}
        onCreateKey={() => void createKey()}
        onCancelKey={dropDraft}
        onSecretDone={() => setSecret(null)}
        onDeleteKey={setDeleting}
      />
      <AgentApiOffConfirm
        open={confirmOff}
        projectId={projectId}
        agentId={agentId}
        machineId={machineId}
        onClose={() => setConfirmOff(false)}
        onWriting={() => setBusy(true)}
        onSettled={(outcome) => {
          if ("api" in outcome) {
            setSettings(outcome.api);
            setServerEnabled(outcome.serverEnabled);
            void reloadAgents();
          } else toastApiError(outcome.error);
          setBusy(false);
        }}
      />
      <KeylessOnConfirm
        open={confirmKeyless}
        projectId={projectId}
        agentId={agentId}
        machineId={machineId}
        onClose={() => setConfirmKeyless(false)}
        onWriting={() => setBusy(true)}
        onSettled={(outcome) => {
          if ("api" in outcome) {
            setSettings(outcome.api);
            setServerEnabled(outcome.serverEnabled);
          } else toastApiError(outcome.error);
          setBusy(false);
        }}
      />
      <DeleteKeyConfirm
        record={deleting}
        projectId={projectId}
        agentId={agentId}
        machineId={machineId}
        onClose={() => setDeleting(null)}
        onDeleted={(keyId) =>
          setSettings((prev) =>
            prev === null ? prev : { ...prev, keys: prev.keys.filter((k) => k.keyId !== keyId) },
          )
        }
      />
    </>
  );
}
