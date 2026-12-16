/**
 * Tools tab's "MCP Server" block: the configured servers as a list, one row each (its name, and on
 * one line its transport, permission and target), with vault-style immediate persistence — Add/Edit happens in a dialog whose
 * fields follow the chosen transport (mcp-server-dialog.tsx), deletion sits behind a
 * confirmation. Every operation PUTs the whole `mcpServers` list through the config route;
 * the server re-validates each entry via the core transport resolver, so a rejected save
 * surfaces inside the dialog instead of half-applying.
 *
 * Connectivity testing mirrors the models page: the dialog carries a standalone
 * "test connection" button (result as a toast, tool count + latency — the models dialog
 * idiom), each row's menu tests that server alone, and the section header offers a bulk test that
 * probes every configured server sequentially behind a confirm dialog, writing a toned badge onto
 * each row as its result lands (the group speed-test idiom). A row's Edit opens the dialog; its
 * menu holds the test and Remove. The server fills vault values only into an entry
 * saved as it is (the user's rule): the dialog sends the saved entry itself while its form is
 * unchanged, and a new or changed entry that reads the vault is answered "save first", a muted
 * note beside the button rather than a failure.
 *
 * The permission control mirrors the builtin tool table's, with a third `auto` state: it
 * decides which of the server's tool calls stop for approval, and nothing about what the
 * remote server is able to do.
 *
 * A server a plugin installed carries the plugin's name: a puzzle mark after its name says
 * which plugin (by its title, read from the library once), the edit dialog says reinstalling
 * the plugin replaces the entry, and the removal says Install on Agent can put it back. What
 * keeps a server from connecting — vault keys its `${KEY}` references name and the vault
 * lacks, an OAuth sign-in this version cannot do — is read from the server (GET …/mcp-servers)
 * and shown as marks on the row, whoever added the server.
 */
import { Fragment, useCallback, useEffect, useState } from "react";
import type { MCPServerConfig } from "@prismshadow/penguin-core/interfaces";
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  InfoPopover,
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
  MetaLine,
  MetaLineItem,
  Section,
  SectionAction,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Spinner,
} from "@prismshadow/penguin-kit";
import { EllipsisIcon, PlugIcon, PlusIcon, PuzzleIcon, Trash2Icon } from "lucide-react";
import { toastSuccess } from "@prismshadow/penguin-ui";
import type { Failure } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import type { McpServerTestResponse } from "@prismshadow/penguin-server/api";
import type { AgentMcpServerItem } from "@prismshadow/penguin-library-plugin/types";
import {
  S,
  apiErrorText,
  useLocale,
  useProject,
  useAgentLocation,
  localizedText,
  toastFailure,
  failureOf,
} from "@prismshadow/penguin-web/internal";
import { McpServerMarks } from "@prismshadow/penguin-web/internal-hub";
import { permissionOf, transportOf } from "./mcp-servers-form";
import { McpServerDialog } from "./mcp-server-dialog";
import { ConfirmDialog, Tip } from "./kit-parts";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** The row's target: the spawn line for stdio, the URL for http/sse. */
function targetOf(entry: MCPServerConfig): string {
  const c = entry.config;
  if (typeof c["url"] === "string") return c["url"];
  const command = typeof c["command"] === "string" ? c["command"] : "";
  const args = Array.isArray(c["args"]) ? c["args"].map((a) => String(a)).join(" ") : "";
  return args ? `${command} ${args}` : command;
}

/** One row's bulk-test outcome ("pending" while its turn runs). */
type RowTestResult = McpServerTestResponse | "pending";

/** Row badge for the bulk test (the model card's speed-badge idiom: small, toned, reason on hover). */
function TestBadge({ result }: { result: RowTestResult | undefined }) {
  if (result === undefined) return null;
  if (result === "pending") {
    return (
      <Badge variant="outline" className="whitespace-nowrap">
        <Spinner data-icon="inline-start" />
        {S.agent.mcpTestPending}
      </Badge>
    );
  }
  if (result.ok) {
    return (
      <Badge variant="success" className="whitespace-nowrap tabular-nums">
        {S.agent.mcpTestBadge(result.tools?.length ?? 0, result.latencyMs)}
      </Badge>
    );
  }
  // The row changed on disk since the list was read: nothing was tested, nothing failed.
  if (result.saveFirst === true) {
    return (
      <Tip label={S.agent.mcpTestSaveFirst}>
        <Badge variant="outline" tabIndex={0} className="whitespace-nowrap">
          {S.agent.mcpTestSaveFirstBadge}
        </Badge>
      </Tip>
    );
  }
  return (
    <Tip label={result.error}>
      <Badge variant="destructive" tabIndex={0} className="whitespace-nowrap">
        {S.agent.mcpTestBadgeFail}
      </Badge>
    </Tip>
  );
}

export function McpServersSection({
  agentId,
  initial,
}: {
  agentId: string;
  initial: MCPServerConfig[];
}) {
  const permissionNames = {
    auto: S.agent.mcpPermissionAuto,
    r: S.agent.permissionReadLabel,
    rw: S.agent.permissionReadWriteLabel,
  };
  const { currentProject } = useProject();
  const { locale } = useLocale();
  const projectId = currentProject?.projectId ?? null;
  const isOwner = currentProject?.role === "owner";
  /** The machine the Agent lives on (null: this server): its servers, probes and library. */
  const machineId = useAgentLocation();

  const [servers, setServers] = useState<MCPServerConfig[]>(initial);
  /** What keeps each server from connecting, by name, as the server reads it. */
  const [status, setStatus] = useState<ReadonlyMap<string, AgentMcpServerItem>>(new Map());
  /** Plugin name → its title in the UI language, for the provenance marks; a plugin not in the library shows its name. */
  const [pluginTitles, setPluginTitles] = useState<ReadonlyMap<string, string>>(new Map());
  const [busy, setBusy] = useState(false);
  // The add / edit dialog: null closed, `index` null adding, a number editing that row.
  const [dialog, setDialog] = useState<{ index: number | null } | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  // Bulk test: confirm dialog open / run in progress / per-row results keyed by server name.
  const [testAllOpen, setTestAllOpen] = useState(false);
  const [testAllRunning, setTestAllRunning] = useState(false);
  const [rowResults, setRowResults] = useState<Map<string, RowTestResult>>(new Map());

  /** Reads the servers' state again: what each waits for moved with the list (or the vault). */
  const reloadStatus = useCallback(() => {
    if (!projectId || !agentId) return;
    api.getAgentMcpServers(projectId, agentId, machineId).then(
      (res) => setStatus(new Map(res.servers.map((server) => [server.name, server]))),
      () => setStatus(new Map()),
    );
  }, [projectId, agentId, machineId]);
  useEffect(reloadStatus, [reloadStatus]);

  // The library, once, for the titles of the plugins that installed servers here.
  const hasPluginEntries = servers.some((entry) => entry.plugin !== undefined);
  useEffect(() => {
    if (!hasPluginEntries) return;
    let cancelled = false;
    api.getPluginLibrary(machineId).then(
      (res) => {
        if (cancelled) return;
        const titles = new Map<string, string>();
        for (const plugin of res.groups.flatMap((group) => group.plugins)) {
          titles.set(
            plugin.name,
            localizedText(locale, plugin.title || plugin.name, plugin.titleZh),
          );
        }
        setPluginTitles(titles);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [hasPluginEntries, locale, machineId]);
  const pluginTitle = (name: string) => pluginTitles.get(name) ?? name;

  /** Persist the full list (immediate, vault-style); returns null on success or an error message. */
  const persist = async (next: MCPServerConfig[]): Promise<Failure | null> => {
    if (!projectId || !agentId) return { text: S.common.unknownError, report: null };
    setBusy(true);
    try {
      const res = await api.putAgentConfig(
        projectId,
        agentId,
        { config: { mcpServers: next } },
        machineId,
      );
      setServers(res.config.mcpServers);
      reloadStatus();
      toastSuccess(S.agent.savedTakesEffect);
      return null;
    } catch (e) {
      return failureOf(e);
    } finally {
      setBusy(false);
    }
  };

  /**
   * Bulk test (section-level): every configured server through the same probe, strictly
   * sequential — parallel probes would spawn every stdio child at once — with each row's
   * badge updating as its result lands.
   */
  const runTestAll = async () => {
    if (!projectId) return;
    setTestAllRunning(true);
    try {
      for (const entry of servers) await testOne(entry);
    } finally {
      setTestAllRunning(false);
    }
  };

  /** One server through the probe, its row's badge saying how it went. */
  const testOne = async (entry: MCPServerConfig) => {
    if (!projectId) return;
    setRowResults((prev) => new Map(prev).set(entry.name, "pending"));
    let result: McpServerTestResponse;
    try {
      result = await api.testAgentMcpServer(projectId, agentId, entry, machineId);
    } catch (e) {
      result = { ok: false, error: apiErrorText(e) };
    }
    setRowResults((prev) => new Map(prev).set(entry.name, result));
  };

  /** The dialog's write: the entry added, or put in place of the row it edits. */
  const submitEntry = (index: number | null, server: MCPServerConfig) =>
    persist(
      index === null ? [...servers, server] : servers.map((s, i) => (i === index ? server : s)),
    );

  const confirmDelete = async () => {
    if (deleting === null) return;
    const failure = await persist(servers.filter((_, i) => i !== deleting));
    if (failure !== null) toastFailure(failure);
    setDeleting(null);
  };

  if (!projectId) return null;

  const waiting = (name: string) => {
    const state = status.get(name);
    return state !== undefined && (state.missingKeys.length > 0 || state.signIn);
  };
  const testing = (name: string) => rowResults.get(name) === "pending";

  return (
    <Section>
      <SectionHeader>
        <SectionTitle render={<h2 />}>
          {S.agent.mcpServers}
          <InfoPopover subject={S.agent.mcpServers}>{S.agent.mcpDesc}</InfoPopover>
        </SectionTitle>
        <SectionAction className="flex flex-wrap gap-2">
          {/* Tests every row, so it says so; one server is tested from its row's menu. */}
          {servers.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy || testAllRunning}
              onClick={() => setTestAllOpen(true)}
            >
              {testAllRunning ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <PlugIcon data-icon="inline-start" aria-hidden />
              )}
              {testAllRunning ? S.agent.mcpTestPending : S.agent.mcpTestAll}
            </Button>
          )}
          <Button size="sm" disabled={busy} onClick={() => setDialog({ index: null })}>
            <PlusIcon data-icon="inline-start" aria-hidden />
            {S.agent.mcpAdd}
          </Button>
        </SectionAction>
      </SectionHeader>

      <SectionContent>
        {servers.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <PlugIcon aria-hidden />
              </EmptyMedia>
              <EmptyTitle>{S.agent.mcpEmpty}</EmptyTitle>
              <EmptyDescription>{S.agent.mcpDesc}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ItemGroup className="rounded-xl border bg-card">
            {servers.map((entry, index) => (
              <Fragment key={entry.name}>
                {index > 0 && <ItemSeparator />}
                <Item size="sm">
                  <ItemMedia variant="icon">
                    <PlugIcon aria-hidden />
                  </ItemMedia>
                  <ItemContent className="min-w-0">
                    <ItemTitle className="font-mono">
                      {entry.name}
                      {entry.plugin !== undefined && (
                        <Tip label={S.agent.mcpInstalledBy(pluginTitle(entry.plugin))}>
                          <Badge variant="secondary" tabIndex={0} className="font-sans">
                            <PuzzleIcon data-icon="inline-start" aria-hidden />
                            {pluginTitle(entry.plugin)}
                            <span className="sr-only">
                              {S.agent.mcpInstalledBy(pluginTitle(entry.plugin))}
                            </span>
                          </Badge>
                        </Tip>
                      )}
                    </ItemTitle>
                    {/* The target is last: a long URL or command line is cut there, whole on hover. */}
                    <MetaLine>
                      <MetaLineItem className="font-mono">{transportOf(entry)}</MetaLineItem>
                      <MetaLineItem>{permissionNames[permissionOf(entry)]}</MetaLineItem>
                      <MetaLineItem className="font-mono" title={targetOf(entry)}>
                        {targetOf(entry)}
                      </MetaLineItem>
                    </MetaLine>
                  </ItemContent>
                  <ItemActions>
                    {waiting(entry.name) && (
                      <McpServerMarks
                        keys={status.get(entry.name)?.missingKeys ?? []}
                        where={isOwner ? S.plugins.mcpSetUpWhere : S.plugins.mcpSetUpByOwner}
                        signIn={status.get(entry.name)?.signIn ?? false}
                      />
                    )}
                    <TestBadge result={rowResults.get(entry.name)} />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => setDialog({ index })}
                    >
                      {S.common.edit}
                    </Button>
                    <DropdownMenu>
                      <Tip label={S.agent.actionsFor(entry.name)}>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={S.agent.actionsFor(entry.name)}
                            />
                          }
                        >
                          <EllipsisIcon aria-hidden />
                        </DropdownMenuTrigger>
                      </Tip>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          disabled={busy || testAllRunning || testing(entry.name)}
                          onClick={() => void testOne(entry)}
                        >
                          <PlugIcon aria-hidden />
                          {S.agent.mcpTest}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          disabled={busy}
                          onClick={() => setDeleting(index)}
                        >
                          <Trash2Icon aria-hidden />
                          {S.agent.mcpRemove}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </ItemActions>
                </Item>
              </Fragment>
            ))}
          </ItemGroup>
        )}
      </SectionContent>

      {/* Mounted only while open, and keyed by the row: every opening starts from its entry. */}
      <DialogPresence when={dialog}>
        {(dialog, presence) => (
          <McpServerDialog
            {...presence}
            key={dialog.index ?? "new"}
            entry={dialog.index === null ? null : (servers[dialog.index] ?? null)}
            takenNames={servers.filter((_, i) => i !== dialog.index).map((s) => s.name)}
            projectId={projectId}
            agentId={agentId}
            pluginTitle={pluginTitle}
            onSubmit={(server) => submitEntry(dialog.index, server)}
            onClose={() => setDialog(null)}
          />
        )}
      </DialogPresence>

      {/* Bulk-test confirm (the group speed-test idiom): explain what will run, then go. */}
      <ConfirmDialog
        open={testAllOpen}
        tone="primary"
        icon={PlugIcon}
        title={S.agent.mcpTest}
        onClose={() => setTestAllOpen(false)}
        onConfirm={() => {
          setTestAllOpen(false);
          void runTestAll();
        }}
        confirmLabel={S.agent.mcpTestAllStart}
      >
        <p>{S.agent.mcpTestAllConfirm(servers.length)}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={deleting !== null}
        title={S.agent.mcpDeleteTitle}
        busy={busy}
        onClose={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
        confirmLabel={S.common.delete}
      >
        <p>{deleting !== null ? S.agent.mcpDeleteConfirm(servers[deleting]?.name ?? "") : ""}</p>
        {deleting !== null && servers[deleting]?.plugin !== undefined && (
          <p className="mt-2">
            {S.agent.mcpRemoveFromPlugin(pluginTitle(servers[deleting]!.plugin!))}
          </p>
        )}
      </ConfirmDialog>
    </Section>
  );
}
