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
 * idiom), each row's menu tests that server alone, and the card's last row offers a bulk test that
 * probes every configured server sequentially behind a confirm dialog, writing a toned badge onto
 * each row as its result lands (the group speed-test idiom). A row's menu holds the test, Edit,
 * which opens the dialog, and Remove. The server fills vault values only into an entry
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
import { useCallback, useEffect, useState } from "react";
import { commandLine } from "@prismshadow/penguin-core/interfaces";
import type { MCPServerConfig } from "@prismshadow/penguin-core/interfaces";
import {
  Badge,
  Button,
  Item,
  ItemActions,
  ItemContent,
  ItemTitle,
  MetaLine,
  MetaLineItem,
  Spinner,
} from "@prismshadow/penguin-kit";
import { PlugIcon } from "lucide-react";
import { CableIcon } from "kubai-icons-react/line";
import type { Failure } from "@prismshadow/penguin-web/internal";
import { toastSuccess } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import type { McpServerTestResponse } from "@prismshadow/penguin-server/api";
import type { AgentConfigResponse } from "@prismshadow/penguin-library-agent/types";
import type { AgentMcpServerItem, PluginItem } from "@prismshadow/penguin-library-plugin/types";
import {
  PluginIcon,
  S,
  apiErrorText,
  useLocale,
  useProject,
  useAgentLocation,
  localizedText,
  toastFailure,
  failureOf,
  MENU_KEY,
  ThingMenu,
  ThingMenuButton,
  deleteEntry,
  editEntry,
} from "@prismshadow/penguin-web/internal";
import { McpServerMarks } from "@prismshadow/penguin-web/internal-hub";
import {
  RowMedia,
  SettingsBlock,
  SettingsCard,
  SettingsRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import { permissionOf, transportOf } from "./mcp-servers-form";
import { McpServerDialog } from "./mcp-server-dialog";
import { ConfirmDialog, Tip } from "./kit-parts";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** The row's target: the spawn line for stdio, the URL for http/sse. */
function targetOf(entry: MCPServerConfig): string {
  const c = entry.config;
  if (typeof c["url"] === "string") return c["url"];
  if (typeof c["command"] !== "string") return "";
  return commandLine(c["command"], Array.isArray(c["args"]) ? c["args"].map(String) : []);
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
  servers,
  onStored,
}: {
  agentId: string;
  /** The page's list, never a copy: a write sends all of it, so a copy from before would drop a server that came since. */
  servers: MCPServerConfig[];
  /** After every write, with what is stored now. */
  onStored: (stored: AgentConfigResponse) => void;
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

  /** What keeps each server from connecting, by name, as the server reads it. */
  const [status, setStatus] = useState<ReadonlyMap<string, AgentMcpServerItem>>(new Map());
  /** The library's plugins by name, for the provenance marks; a plugin not in it shows its name. */
  const [library, setLibrary] = useState<ReadonlyMap<string, PluginItem>>(new Map());
  const [busy, setBusy] = useState(false);
  // The add / edit dialog: null closed, `entry` null adding, else the row as it was opened.
  const [dialog, setDialog] = useState<{ entry: MCPServerConfig | null } | null>(null);
  const [deleting, setDeleting] = useState<MCPServerConfig | null>(null);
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

  // The library, once, for the titles and icons of the plugins that installed servers here.
  const hasPluginEntries = servers.some((entry) => entry.plugin !== undefined);
  useEffect(() => {
    if (!hasPluginEntries) return;
    let cancelled = false;
    api.getPluginLibrary(machineId).then(
      (res) => {
        if (cancelled) return;
        const plugins = res.groups.flatMap((group) => group.plugins);
        setLibrary(new Map(plugins.map((plugin) => [plugin.name, plugin])));
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [hasPluginEntries, machineId]);
  const pluginTitle = (name: string) => {
    const plugin = library.get(name);
    return plugin ? localizedText(locale, plugin.title || name, plugin.titleZh) : name;
  };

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
      onStored(res);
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
  const submitEntry = (opened: MCPServerConfig | null, server: MCPServerConfig) =>
    persist(
      opened !== null && servers.some((s) => s.name === opened.name)
        ? servers.map((s) => (s.name === opened.name ? server : s))
        : [...servers, server],
    );

  const confirmDelete = async () => {
    if (deleting === null) return;
    const failure = await persist(servers.filter((s) => s.name !== deleting.name));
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
    <>
      <SettingsCard title={S.agent.mcpServers} footnote={S.agent.mcpDesc}>
        {servers.length === 0 && <SettingsRow label={S.agent.mcpEmpty} />}
        {servers.map((entry) => (
          <ThingMenu
            key={entry.name}
            getItems={() =>
              busy
                ? []
                : [
                    {
                      id: "test",
                      label: S.agent.mcpTest,
                      icon: <PlugIcon aria-hidden />,
                      group: "open",
                      hotkey: MENU_KEY.test,
                      ...(testAllRunning || testing(entry.name)
                        ? { disabled: S.agent.mcpTesting }
                        : {}),
                      onSelect: () => void testOne(entry),
                    },
                    editEntry(() => setDialog({ entry })),
                    deleteEntry(() => setDeleting(entry), S.agent.mcpRemove),
                  ]
            }
            render={<Item size="sm" />}
          >
            <RowMedia icon={CableIcon} />
            <ItemContent className="min-w-0">
              <ItemTitle className="font-normal">
                {entry.name}
                {entry.plugin !== undefined && (
                  <Tip label={S.agent.mcpInstalledBy(pluginTitle(entry.plugin))}>
                    <Badge variant="secondary" tabIndex={0}>
                      <PluginIcon
                        plugin={library.get(entry.plugin) ?? { package: entry.plugin }}
                        size={14}
                      />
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
              <ThingMenuButton label={S.agent.actionsFor(entry.name)} disabled={busy} />
            </ItemActions>
          </ThingMenu>
        ))}
        <SettingsBlock className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => setDialog({ entry: null })}
          >
            {S.agent.mcpAdd}
          </Button>
          {/* Tests every row, so it says so; one server is tested from its row's menu. */}
          {servers.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || testAllRunning}
              onClick={() => setTestAllOpen(true)}
            >
              {testAllRunning && <Spinner data-icon="inline-start" />}
              {testAllRunning ? S.agent.mcpTestPending : S.agent.mcpTestAll}
            </Button>
          )}
        </SettingsBlock>
      </SettingsCard>

      {/* Mounted only while open, and keyed by the row: every opening starts from its entry. */}
      <DialogPresence when={dialog}>
        {(dialog, presence) => (
          <McpServerDialog
            {...presence}
            key={dialog.entry?.name ?? "new"}
            entry={dialog.entry}
            // As it closes its own name is in the list already: that is no clash to report.
            takenNames={
              presence.open
                ? servers.map((s) => s.name).filter((name) => name !== dialog.entry?.name)
                : []
            }
            projectId={projectId}
            agentId={agentId}
            pluginTitle={pluginTitle}
            onSubmit={(server) => submitEntry(dialog.entry, server)}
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
        <p>{deleting !== null ? S.agent.mcpDeleteConfirm(deleting.name) : ""}</p>
        {deleting?.plugin !== undefined && (
          <p className="mt-2">{S.agent.mcpRemoveFromPlugin(pluginTitle(deleting.plugin))}</p>
        )}
      </ConfirmDialog>
    </>
  );
}
