/**
 * The detail's 「已安装到」 section (06 「插件库页」, 2026-12-08): the Agents that carry a library
 * plugin, one row each — its avatar and name (a machine's Agent named with its machine), the marks
 * of what its copy's MCP servers wait for, and the row's own actions: Update while its copy is
 * behind, Set up for the Project owner while a server waits for vault values, and Remove for
 * the Project owner (the caller confirms first). What the market's list no longer carries lives
 * here. With no Agent carrying it, one line says so and offers Install (the guide).
 *
 * A row whose machine is out of reach keeps its place, greyed, its buttons held with the reason
 * (still focusable, so the reason shows on hover and is the button's description).
 *
 * Drawn as the detail's other sections are: a kit `Section` with its title, the Agents as an
 * outlined `ItemGroup` of `Item` rows (avatar, name, machine, marks, actions).
 */
import { Fragment, type ReactNode } from "react";
import {
  AgentAvatar,
  Button,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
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

/** A row's action: the button, held with its reason (on hover and as its description) when held. */
function RowAction({
  label,
  name,
  variant,
  held,
  onClick,
}: {
  label: string;
  /** The accessible name: the action and the Agent it acts on. */
  name: string;
  variant: "outline" | "ghost";
  held: string | null;
  onClick: () => void;
}): ReactNode {
  const button = (
    <Button
      size="sm"
      variant={variant}
      aria-label={name}
      disabled={held !== null}
      {...(held !== null ? { focusableWhenDisabled: true, "aria-description": held } : {})}
      onClick={onClick}
    >
      {label}
    </Button>
  );
  if (held === null) return button;
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent className="max-w-72">{held}</TooltipContent>
    </Tooltip>
  );
}

export function InstalledOnSection({
  rows,
  pending = false,
  unread,
  isOwner,
  onInstall,
  onUpdate,
  onSetUp,
  onUninstall,
}: {
  rows: readonly InstalledOnRow[];
  /** This server's Agents have not all answered: with no row yet, that none has it is not known. */
  pending?: boolean;
  /** Why an Agent of this server could not be asked, said in place of "none has it". */
  unread?: string | undefined;
  isOwner: boolean;
  /** Opens the install guide; absent, the empty line offers nothing. */
  onInstall?: (() => void) | undefined;
  onUpdate: (key: string) => void;
  onSetUp: (key: string) => void;
  onUninstall: (key: string) => void;
}) {
  const words = S.plugins.installedOn;
  return (
    <Section>
      <SectionHeader>
        <SectionTitle render={<h3 />}>{words.title}</SectionTitle>
      </SectionHeader>
      <SectionContent>
        {rows.length === 0 && pending ? (
          <div role="status" aria-label={S.common.loading}>
            <Skeleton className="h-5 w-40" />
          </div>
        ) : rows.length === 0 && unread !== undefined ? (
          <p className="text-sm break-words text-muted-foreground">{unread}</p>
        ) : rows.length === 0 ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span>{words.empty}</span>
            {onInstall !== undefined && (
              <Button size="sm" variant="link" onClick={onInstall}>
                {S.skills.install}
              </Button>
            )}
          </p>
        ) : (
          <ItemGroup variant="outline" data-installed-on="">
            {rows.map((row, i) => {
              const who =
                row.machine === null ? row.name : `${row.name} ${S.chat.machineTag(row.machine)}`;
              return (
                <Fragment key={row.key}>
                  {i > 0 && <ItemSeparator />}
                  <Item
                    size="sm"
                    className={cn(row.held !== null && row.machine !== null && "opacity-60")}
                  >
                    <ItemMedia>
                      <AgentAvatar id={row.agentId} size={22} src={row.avatarSrc} />
                    </ItemMedia>
                    <ItemContent className="gap-0">
                      <ItemTitle className="w-full flex-wrap">
                        <span className="truncate">{row.name}</span>
                        {row.mcp !== null && (
                          <McpServerMarks
                            keys={row.mcp.missingKeys}
                            where={isOwner ? S.plugins.mcpSetUpWhere : S.plugins.mcpSetUpByOwner}
                            signIn={row.mcp.signIn}
                          />
                        )}
                      </ItemTitle>
                      {row.machine !== null && (
                        <ItemDescription className="truncate">
                          {S.chat.machineTag(row.machine)}
                        </ItemDescription>
                      )}
                    </ItemContent>
                    <ItemActions>
                      {row.outdated && (
                        <RowAction
                          label={S.skills.updateAction}
                          name={`${S.skills.updateAction} ${who}`}
                          variant="outline"
                          held={row.held}
                          onClick={() => onUpdate(row.key)}
                        />
                      )}
                      {isOwner && row.mcp !== null && row.mcp.missingKeys.length > 0 && (
                        <RowAction
                          label={S.plugins.setUp}
                          name={`${S.plugins.setUp} ${who}`}
                          variant="ghost"
                          held={row.held}
                          onClick={() => onSetUp(row.key)}
                        />
                      )}
                      {isOwner && (
                        <RowAction
                          label={S.plugins.uninstallRun.fromAgent}
                          name={`${S.plugins.uninstallRun.fromAgent} · ${who}`}
                          variant="ghost"
                          held={row.held}
                          onClick={() => onUninstall(row.key)}
                        />
                      )}
                    </ItemActions>
                  </Item>
                </Fragment>
              );
            })}
          </ItemGroup>
        )}
      </SectionContent>
    </Section>
  );
}
