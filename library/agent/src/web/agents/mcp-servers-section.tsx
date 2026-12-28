/**
 * Tools tab's "MCP Server" block: a table of configured servers (name / transport /
 * target) with vault-style immediate persistence — Add/Edit happens in a dialog whose
 * fields follow the chosen transport (mcp-server-dialog.tsx), deletion sits behind a
 * confirmation. Every operation is one change to the list as the server has it at that moment
 * (mcp-servers-change.ts), so what another window did stays; the server re-validates each entry
 * via the core transport resolver, so a rejected save surfaces inside the dialog instead of
 * half-applying.
 *
 * Connectivity testing mirrors the models page: the dialog carries a standalone
 * "test connection" button (result as a toast, tool count + latency — the models dialog
 * idiom), and the section header offers a bulk test that probes every configured server
 * sequentially behind a confirm dialog, writing a tone-colored badge onto each row as its
 * result lands (the group speed-test idiom). The server fills vault values only into an entry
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
 * lacks — is read from the server (GET …/mcp-servers) and shown as marks in a status column,
 * whoever added the server. A remote server's OAuth sign-in has its state and its button there
 * too (mcp-sign-in-status.tsx).
 */
import { useCallback, useEffect, useState } from "react";
import type { MCPServerConfig } from "@prismshadow/penguin-core/interfaces";
import {
  Button,
  ConfirmModal,
  GlyphIcon,
  ICONS,
  ICON_SIZE,
  InfoPopover,
  Modal,
  SettingsEmpty,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  toastSuccess,
} from "@prismshadow/penguin-ui";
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
  toneInk,
  toastFailure,
  failureOf,
} from "@prismshadow/penguin-web/internal";
import { McpServerMarks } from "@prismshadow/penguin-web/internal-hub";
import {
  definitionTokens,
  exposureOf,
  permissionOf,
  transportOf,
  type McpExposure,
} from "./mcp-servers-form";
import { McpServerDialog } from "./mcp-server-dialog";
import { saveMcpChange, type McpChangeRefusal, type McpServerChange } from "./mcp-servers-change";
import { McpSignInCell, hasSignInState, useMcpSignIns } from "./mcp-sign-in-status";
import type { Failure } from "@prismshadow/penguin-ui";

/** Table cell summary: the spawn line for stdio, the URL for http/sse. */
function targetOf(entry: MCPServerConfig): string {
  const c = entry.config;
  if (typeof c["url"] === "string") return c["url"];
  const command = typeof c["command"] === "string" ? c["command"] : "";
  const args = Array.isArray(c["args"]) ? c["args"].map((a) => String(a)).join(" ") : "";
  return args ? `${command} ${args}` : command;
}

/** Why nothing was saved or removed: somebody else was faster. */
function refusalText(refusal: McpChangeRefusal, change: McpServerChange): string {
  if (refusal === "name_taken") return S.agent.mcpNameTakenMeanwhile;
  if (change.kind === "remove") {
    return refusal === "gone" ? S.agent.mcpAlreadyRemoved : S.agent.mcpNotRemovedChanged;
  }
  return refusal === "gone" ? S.agent.mcpNotSavedRemoved : S.agent.mcpNotSavedChanged;
}

/** One row's bulk-test outcome ("pending" while its turn runs). */
type RowTestResult = McpServerTestResponse | "pending";

/** Row badge for the bulk test (the model card's speed-badge idiom: small, tone-colored, reason on hover). */
function TestBadge({
  result,
  exposure,
  signInShown,
}: {
  result: RowTestResult | undefined;
  exposure: McpExposure;
  /** The row says already how the server's sign-in stands. */
  signInShown: boolean;
}) {
  if (result === undefined) return null;
  if (result === "pending") {
    return (
      <span className="text-xs whitespace-nowrap text-gray-400">{S.agent.mcpTestPending}</span>
    );
  }
  if (result.ok) {
    return (
      <>
        <span className={`block text-xs font-medium whitespace-nowrap ${toneInk.success}`}>
          {S.agent.mcpTestBadge(result.tools?.length ?? 0, result.latencyMs)}
        </span>
        {result.definitionBytes !== undefined && result.tools?.length !== 0 && (
          <span className="block text-xs whitespace-nowrap text-fg-subtle">
            {S.agent.mcpTestTokens(definitionTokens(result.definitionBytes))}
            {/* On a line of its own: the column is as wide as its longest line. */}
            {exposure === "on-demand" && (
              <span className="block">{S.agent.mcpTestTokensIfDirect}</span>
            )}
          </span>
        )}
      </>
    );
  }
  if (result.signInRequired === true) {
    if (signInShown) return null;
    return (
      <span className={`text-xs font-medium whitespace-nowrap ${toneInk.attention}`}>
        {S.mcpAuth.needsSignIn}
      </span>
    );
  }
  // The row changed on disk since the list was read: nothing was tested, nothing failed.
  if (result.saveFirst === true) {
    return (
      <span
        data-tooltip={S.agent.mcpTestSaveFirst}
        data-tooltip-extra
        data-tooltip-content="text"
        className="text-xs whitespace-nowrap text-fg-muted"
      >
        {S.agent.mcpTestSaveFirstBadge}
      </span>
    );
  }
  return (
    <span
      data-tooltip={result.error}
      data-tooltip-extra
      className={`text-xs font-medium whitespace-nowrap ${toneInk.danger}`}
    >
      {S.agent.mcpTestBadgeFail}
    </span>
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
  // The add / edit dialog: null closed, `entry` null adding, else the entry as it was opened.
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
  const signIns = useMcpSignIns(projectId, agentId, machineId);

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

  /** Makes one change to the saved list (immediate, vault-style); returns null on success or an error message. */
  const persist = async (change: McpServerChange): Promise<Failure | null> => {
    if (!projectId || !agentId) return { text: S.common.unknownError, report: null };
    setBusy(true);
    try {
      const saved = await saveMcpChange(
        {
          read: async () =>
            (await api.getAgentConfig(projectId, agentId, machineId)).config.mcpServers,
          write: async (mcpServers, was) => {
            const body = { config: { mcpServers }, expected: { mcpServers: was } };
            try {
              const res = await api.putAgentConfig(projectId, agentId, body, machineId);
              return res.config.mcpServers;
            } catch (e) {
              if (e instanceof api.ApiError && e.code === "mcp_servers_changed") return null;
              throw e;
            }
          },
        },
        change,
      );
      if (saved === null) return { text: S.agent.mcpKeepsChanging, report: null };
      setServers(saved.servers);
      reloadStatus();
      signIns.reload();
      if (saved.refusal !== undefined) {
        return { text: refusalText(saved.refusal, change), report: null };
      }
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
      for (const entry of servers) {
        setRowResults((prev) => new Map(prev).set(entry.name, "pending"));
        let result: McpServerTestResponse;
        try {
          result = await api.testAgentMcpServer(projectId, agentId, entry, machineId);
        } catch (e) {
          result = { ok: false, error: apiErrorText(e) };
        }
        setRowResults((prev) => new Map(prev).set(entry.name, result));
      }
    } finally {
      setTestAllRunning(false);
    }
  };

  /** The dialog's write: the entry added, or put in place of the one it edits. */
  const submitEntry = (was: MCPServerConfig | null, server: MCPServerConfig) =>
    persist(was === null ? { kind: "add", server } : { kind: "replace", was, server });

  const confirmDelete = async () => {
    if (deleting === null) return;
    const failure = await persist({ kind: "remove", was: deleting });
    if (failure !== null) toastFailure(failure);
    setDeleting(null);
  };

  if (!projectId) return null;

  const waiting = (name: string) => {
    const state = status.get(name);
    return (
      (state !== undefined && state.missingKeys.length > 0) || hasSignInState(signIns.of(name))
    );
  };
  const showStatus = rowResults.size > 0 || servers.some((entry) => waiting(entry.name));

  return (
    <div className="space-y-4">
      <p className="flex items-center gap-1.5 text-xs font-medium text-gray-500">
        {S.agent.mcpServers}
        <InfoPopover label={S.agent.mcpServers}>{S.agent.mcpDesc}</InfoPopover>
      </p>

      {servers.length === 0 ? (
        <SettingsEmpty>{S.agent.mcpEmpty}</SettingsEmpty>
      ) : (
        <Table tableClassName="sm:min-w-[520px]">
          <TableHead>
            <TableHeaderCell>{S.agent.mcpName}</TableHeaderCell>
            {/* A phone shows how each server stands; its permission and address are in the edit dialog. */}
            <TableHeaderCell className="hidden sm:table-cell">
              {S.agent.mcpPermission}
            </TableHeaderCell>
            <TableHeaderCell className="hidden sm:table-cell">{S.agent.mcpTarget}</TableHeaderCell>
            {/* What a server waits for (vault keys, a sign-in) and, below it, its test result: one
                column, so that both leave room for the actions, and only while there is either (no
                headline). */}
            {showStatus && <TableHeaderCell />}
            {/* Bulk test lives in the table's own header bar, over the actions column: a
                tighter cell than a column name's, so the button does not heighten the bar. It
                tests every row, so it says so — with the plug glyph and "Test all" — rather than
                reading as the title of a column whose rows carry no test of their own (a single
                server is tested from its edit dialog). */}
            <th scope="col" className="px-3 py-1 text-right font-normal whitespace-nowrap">
              <Button
                size="sm"
                variant="ghost"
                disabled={busy || testAllRunning}
                onClick={() => setTestAllOpen(true)}
              >
                <GlyphIcon d={ICONS.plug} size={ICON_SIZE.iconButton} />
                {testAllRunning ? S.agent.mcpTestPending : S.agent.mcpTestAll}
              </Button>
            </th>
          </TableHead>
          <TableBody>
            {servers.map((entry) => (
              <TableRow key={entry.name}>
                <TableCell nowrap className="font-mono text-xs">
                  <span className="inline-flex items-center gap-1.5">
                    {entry.name}
                    {entry.plugin !== undefined && (
                      <span
                        role="img"
                        aria-label={S.agent.mcpInstalledBy(pluginTitle(entry.plugin))}
                        data-tooltip={S.agent.mcpInstalledBy(pluginTitle(entry.plugin))}
                        data-tooltip-content="text"
                        className="inline-flex text-fg-subtle"
                      >
                        <GlyphIcon d={ICONS.puzzle} size={ICON_SIZE.inlineGlyph} />
                      </span>
                    )}
                  </span>
                  <span className="block font-sans text-fg-subtle">
                    {transportOf(entry)}
                    {exposureOf(entry) === "on-demand" && (
                      <>
                        {" · "}
                        <span
                          data-tooltip={S.agent.mcpExposureOnDemandDescription}
                          data-tooltip-content="text"
                        >
                          {S.agent.mcpExposureOnDemand}
                        </span>
                      </>
                    )}
                  </span>
                </TableCell>
                <TableCell className="hidden text-xs text-gray-500 sm:table-cell dark:text-gray-400">
                  {permissionNames[permissionOf(entry)]}
                </TableCell>
                {/* The target takes the width the other columns leave and truncates in it: a
                    max-width of 0 keeps the URL's own length out of the column sizing, and the
                    100% width hands this column the remainder, so a long URL never pushes the
                    status marks or the actions out of view. */}
                <TableCell className="hidden w-full max-w-0 font-mono text-xs text-gray-500 sm:table-cell dark:text-gray-400">
                  <span
                    className="block truncate"
                    data-tooltip={targetOf(entry)}
                    data-tooltip-content="code"
                  >
                    {targetOf(entry)}
                  </span>
                </TableCell>
                {showStatus && (
                  <TableCell align="right" nowrap>
                    <McpServerMarks
                      keys={status.get(entry.name)?.missingKeys ?? []}
                      where={isOwner ? S.plugins.mcpSetUpWhere : S.plugins.mcpSetUpByOwner}
                      signIn={false}
                    />
                    {signIns.of(entry.name) !== undefined && (
                      <McpSignInCell
                        projectId={projectId}
                        agentId={agentId}
                        machineId={machineId}
                        isOwner={isOwner}
                        server={signIns.of(entry.name)!}
                        onDemand={exposureOf(entry) === "on-demand"}
                        onChanged={() => {
                          reloadStatus();
                          signIns.reload();
                        }}
                      />
                    )}
                    <TestBadge
                      result={rowResults.get(entry.name)}
                      exposure={exposureOf(entry)}
                      signInShown={hasSignInState(signIns.of(entry.name))}
                    />
                  </TableCell>
                )}
                <TableCell align="right" nowrap>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => setDialog({ entry })}
                  >
                    {S.common.edit}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => setDeleting(entry)}
                  >
                    {S.agent.mcpRemove}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Button
        size="sm"
        variant="primary"
        disabled={busy}
        onClick={() => setDialog({ entry: null })}
      >
        {S.agent.mcpAdd}
      </Button>

      {/* Mounted only while open: every opening starts from its entry. */}
      {dialog !== null && (
        <McpServerDialog
          entry={dialog.entry}
          takenNames={servers.map((s) => s.name).filter((name) => name !== dialog.entry?.name)}
          projectId={projectId}
          agentId={agentId}
          pluginTitle={pluginTitle}
          onSubmit={(server) => submitEntry(dialog.entry, server)}
          onClose={() => setDialog(null)}
        />
      )}

      {/* Bulk-test confirm (the group speed-test idiom): explain what will run, then go. */}
      <Modal
        open={testAllOpen}
        title={S.agent.mcpTest}
        onClose={() => setTestAllOpen(false)}
        footer={
          <>
            <Button size="sm" onClick={() => setTestAllOpen(false)}>
              {S.common.cancel}
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setTestAllOpen(false);
                void runTestAll();
              }}
            >
              {S.agent.mcpTestAllStart}
            </Button>
          </>
        }
      >
        <p className="text-sm text-gray-600 dark:text-gray-300">
          {S.agent.mcpTestAllConfirm(servers.length)}
        </p>
      </Modal>

      <ConfirmModal
        open={deleting !== null}
        title={S.agent.mcpDeleteTitle}
        busy={busy}
        onClose={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
        confirmLabel={S.common.delete}
        cancelLabel={S.common.cancel}
      >
        <p className="text-sm text-gray-600 dark:text-gray-300">
          {deleting !== null ? S.agent.mcpDeleteConfirm(deleting.name) : ""}
        </p>
        {deleting?.plugin !== undefined && (
          <p className="mt-2 text-xs text-fg-muted">
            {S.agent.mcpRemoveFromPlugin(pluginTitle(deleting.plugin))}
          </p>
        )}
      </ConfirmModal>
    </div>
  );
}
