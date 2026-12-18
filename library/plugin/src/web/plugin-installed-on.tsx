/**
 * The detail's 「已安装到」 section (06 「插件库页」, 2026-12-08): the Agents that carry a library
 * plugin, one row each — its avatar and name (a machine's Agent named with its machine), the marks
 * of what its copy's MCP servers wait for, and the row's own actions: Update while its copy is
 * behind, Set up for the Project owner while a server waits for vault values, and Uninstall for
 * the Project owner (the caller confirms first). What the market's list no longer carries lives
 * here. With no Agent carrying it, one line says so and offers Install (the guide).
 *
 * A row whose machine is out of reach keeps its place, greyed, its buttons held with the reason.
 */
import { AgentAvatar, Button, ProductSection } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import { PluginActionButton } from "./plugin-action-button";
import { McpServerMarks } from "./plugin-mcp";

/** One Agent that carries the plugin. */
export interface InstalledOnRow {
  key: string;
  agentId: string;
  name: string;
  /** Its machine's alias; null for this server. */
  machine: string | null;
  avatarSrc?: string | undefined;
  outdated: boolean;
  /** What its copy's MCP servers wait for; null when the plugin carries none. */
  mcp: { missingKeys: string[]; signIn: boolean } | null;
  /** Why its buttons cannot act right now; null when they can. */
  held: string | null;
}

export function InstalledOnSection({
  rows,
  isOwner,
  onInstall,
  onUpdate,
  onSetUp,
  onUninstall,
}: {
  rows: readonly InstalledOnRow[];
  isOwner: boolean;
  /** Opens the install guide; absent, the empty line offers nothing. */
  onInstall?: (() => void) | undefined;
  onUpdate: (key: string) => void;
  onSetUp: (key: string) => void;
  onUninstall: (key: string) => void;
}) {
  const words = S.plugins.installedOn;
  return (
    <ProductSection title={words.title}>
      {rows.length === 0 ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg-muted">
          <span>{words.empty}</span>
          {onInstall !== undefined && (
            <PluginActionButton
              action="install"
              label={S.plugins.installModel.installAgent}
              title={S.skills.install}
              onClick={onInstall}
            />
          )}
        </p>
      ) : (
        <ul
          className="divide-y divide-line-muted rounded-lg border border-line"
          data-installed-on=""
        >
          {rows.map((row) => {
            const who =
              row.machine === null ? row.name : `${row.name} ${S.chat.machineTag(row.machine)}`;
            const hold =
              row.held === null
                ? {}
                : { disabled: true, title: row.held, "data-tooltip-extra": true as const };
            return (
              <li
                key={row.key}
                className={`flex flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-2 text-sm ${
                  row.held !== null && row.machine !== null ? "opacity-60" : ""
                }`}
              >
                <AgentAvatar
                  id={row.agentId}
                  size={22}
                  className="shrink-0 rounded"
                  src={row.avatarSrc}
                />
                <span className="min-w-0 flex-1 truncate text-fg">{row.name}</span>
                {row.machine !== null && (
                  <span className="max-w-[35%] truncate text-xs text-fg-muted">
                    {S.chat.machineTag(row.machine)}
                  </span>
                )}
                {row.mcp !== null && (
                  <McpServerMarks
                    keys={row.mcp.missingKeys}
                    where={isOwner ? S.plugins.mcpSetUpWhere : S.plugins.mcpSetUpByOwner}
                    signIn={row.mcp.signIn}
                  />
                )}
                <span className="flex shrink-0 items-center gap-1.5">
                  {row.outdated && (
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`${S.skills.updateAction} ${who}`}
                      onClick={() => onUpdate(row.key)}
                      {...hold}
                    >
                      {S.skills.updateAction}
                    </Button>
                  )}
                  {isOwner && row.mcp !== null && row.mcp.missingKeys.length > 0 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`${S.plugins.setUp} ${who}`}
                      onClick={() => onSetUp(row.key)}
                      {...hold}
                    >
                      {S.plugins.setUp}
                    </Button>
                  )}
                  {isOwner && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`${S.skills.uninstall} ${who}`}
                      onClick={() => onUninstall(row.key)}
                      {...hold}
                    >
                      {S.skills.uninstall}
                    </Button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </ProductSection>
  );
}
