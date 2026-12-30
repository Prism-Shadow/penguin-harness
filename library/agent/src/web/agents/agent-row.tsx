/** One Agent on the Agents page: its card, and a machine's copy of it as a line underneath. */
import { type ReactNode } from "react";

import { Link, useNavigate } from "react-router";
import {
  AgentAvatar,
  Badge,
  Button,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  cn,
} from "@prismshadow/penguin-kit";
import {
  Building2Icon,
  ChartColumnIcon,
  DownloadIcon,
  PlugIcon,
  PlusIcon,
  SettingsIcon,
  Trash2Icon,
  UnplugIcon,
} from "lucide-react";
import {
  useAgentAvatarSrc,
  S,
  cardBodyClick,
  agentDisplayName,
  useProject,
  agentSettingsPath,
  type PlacedAgent,
  employmentsOf,
  isBuiltinAgent,
  isSystemAgent,
  MENU_KEY,
  MachineTile,
  ThingMenu,
  ThingMenuButton,
  type RowActionItem,
} from "@prismshadow/penguin-web/internal";
import { Tip } from "./kit-parts";
/** The plug after the name of an Agent whose public API is on. */
export function AgentApiMark({ enabled }: { enabled: boolean }) {
  if (!enabled) return null;
  return (
    <Tip label={S.agent.apiOn}>
      <span className="inline-flex shrink-0 text-muted-foreground">
        <PlugIcon aria-hidden className="size-3.5" />
        <span className="sr-only">{S.agent.apiOn}</span>
      </span>
    </Tip>
  );
}

/** The machine an Agent lives on: its tile and its name, muted. */
function AgentMachineMark({ id, label }: { id: string; label: string }) {
  return (
    <span
      data-agent-machine={label}
      className="inline-flex min-w-0 items-center gap-1.5 text-sm font-normal text-muted-foreground"
    >
      <MachineTile id={id} />
      <span className="min-w-0 truncate">{label}</span>
    </span>
  );
}

/**
 * An Agent's card: a click anywhere on its body goes to the Agent's settings page, while each
 * control inside it acts on its own. The card itself is no control; the keyboard's way in is the
 * name's link.
 */
export function AgentCard({
  onOpen,
  dimmed = false,
  size = "default",
  getItems,
  children,
}: {
  /** Enters the Agent's settings page; null for one that cannot be reached right now. */
  onOpen: (() => void) | null;
  /** The Agent's menu, for a right-click on the card and the "…" in it. */
  getItems?: () => readonly RowActionItem[];
  /** Greyed: a machine's Agent as last seen, while that machine cannot be asked or has not answered yet. */
  dimmed?: boolean;
  /** `xs`: a machine's copy of an Agent, nested under it. */
  size?: "default" | "xs";
  children: ReactNode;
}) {
  const item = {
    size,
    "data-agent-card": "",
    "data-dimmed": dimmed || undefined,
    className: cn(
      "flex-wrap rounded-none border-0",
      // ui-allow hand-box: a click on its body opens it while its words can be selected; the kit's stretched link lies over them
      onOpen !== null && "cursor-pointer hover:bg-muted/50",
      dimmed && "opacity-60",
    ),
    ...(onOpen === null ? {} : { onClick: cardBodyClick(onOpen) }),
  };
  return getItems === undefined ? (
    <Item {...item}>{children}</Item>
  ) : (
    <ThingMenu getItems={getItems} render={<Item {...item} />}>
      {children}
    </ThingMenu>
  );
}

/** The name on a card, a link to the Agent's settings page; plain text while it can't be reached. */
export function AgentNameLink({
  agentId,
  name,
  machineId = null,
  label,
  onFollow,
}: {
  agentId: string;
  name: string;
  /** The machine the link shows instead of the name (a machine's copy); the name stays in its accessible name. */
  label?: string;
  /** The machine the Agent lives on; null for this server. */
  machineId?: string | null;
  /** What following the link also does (make it the current Agent); null for plain text. */
  onFollow: (() => void) | null;
}) {
  const shown =
    label === undefined ? name : <AgentMachineMark id={machineId ?? label} label={label} />;
  if (onFollow === null)
    return (
      <span data-agent-name={name} className="min-w-0 truncate">
        {shown}
      </span>
    );
  return (
    <Link
      to={agentSettingsPath(agentId, machineId)}
      onClick={onFollow}
      data-agent-name={name}
      {...(label === undefined ? {} : { "aria-label": `${name} ${label}` })}
      className="min-w-0 truncate rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
    >
      {shown}
    </Link>
  );
}

/**
 * `on` is the machine's list for a machine's Agent: every control then acts on that machine, and
 * while it can't be reached the row is greyed and inert, saying why. `nested` is a machine's copy
 * of an Agent already listed: a compact row under it, named by its machine.
 */
export function AgentRow({
  agent: a,
  on,
  nested = false,
  twin = false,
  onOpen,
  onNewChat,
  onExport,
  onDelete,
}: PlacedAgent & {
  nested?: boolean;
  /** Another Agent has the same name: the id tells them apart. */
  twin?: boolean;
  /** Opens its settings page, the card's body and the menu's Settings alike. */
  onOpen: (agentId: string, machineId: string | null) => void;
  onNewChat: (agentId: string, machineId: string | null) => void;
  onExport: (row: PlacedAgent) => void;
  onDelete: (row: PlacedAgent) => void;
}) {
  const navigate = useNavigate();
  const { setCurrentAgentId } = useProject();
  const avatarSrc = useAgentAvatarSrc();

  const builtin = isBuiltinAgent(a);
  // The system Agent holds no conversation and no data of its own to export: its row keeps
  // only its settings, and its words come from the dictionary.
  const system = isSystemAgent(a);
  const machineId = on?.machine.machineId ?? null;
  /** Whether the server holding the Agent can be acted on right now (this one always can). */
  const reachable = on === null || on.live;
  /** The machine's reason, or that its first answer is still being read. */
  const offReason =
    on === null || on.live ? null : (on.reason ?? S.agent.readingMachineAgents(on.machine.label));
  /** Not while the machine is still being read. */
  const outOfReach = on !== null && !on.live && on.reason !== null;
  // An organization's employee: its delete waits for it to leave (the server refuses
  // with 409 agent_employed), and the row says where it works.
  const employments = employmentsOf(a);
  const employedTitle = employments.length === 0 ? null : S.agent.employedUndeletable(employments);
  /**
   * A description rather than a sentence: the row's text does not change when the machine answers.
   */
  const offProps = offReason !== null ? { "aria-description": offReason } : {};
  const follow = () => {
    if (machineId === null) setCurrentAgentId(a.agentId);
  };
  /** The lifted plug of a machine out of reach, its reason in the hint and its name. */
  const plug =
    outOfReach && offReason !== null ? (
      <Tip label={offReason}>
        <span role="img" aria-label={offReason} className="inline-flex text-warning-mark">
          <UnplugIcon aria-hidden className="size-3.5" />
        </span>
      </Tip>
    ) : null;

  /**
   * Behind the defaults, on a machine: this server's Agents are named by the notice above the list,
   * which updates them all. Opens the overview, where the update action lives. Not on a row that
   * cannot open it.
   */
  const outdated = a.kernelOutdated && reachable && !system && machineId !== null && (
    <Badge
      variant="info"
      render={<Link to={agentSettingsPath(a.agentId, machineId, "overview")} onClick={follow} />}
    >
      {S.agent.kernelOutdatedHint}
    </Badge>
  );

  /** The Agent's one menu. New chat is the button beside it, so it is not said again here. */
  const menu = (): RowActionItem[] => {
    if (!reachable) return [];
    const items: (RowActionItem | false)[] = [
      !system && {
        id: "settings",
        label: S.common.settings,
        icon: <SettingsIcon aria-hidden />,
        group: "open",
        hotkey: MENU_KEY.settings,
        onSelect: () => onOpen(a.agentId, machineId),
      },
      // The cost center knows this server's Agents only.
      !system &&
        machineId === null && {
          id: "usage",
          label: S.nav.usage,
          icon: <ChartColumnIcon aria-hidden />,
          group: "open",
          hotkey: MENU_KEY.usage,
          onSelect: () => navigate(`/usage?agentId=${encodeURIComponent(a.agentId)}`),
        },
      !system && {
        id: "export",
        label: S.agent.exportAgent,
        icon: <DownloadIcon aria-hidden />,
        group: "open",
        hotkey: MENU_KEY.download,
        onSelect: () => onExport({ agent: a, on }),
      },
      !builtin && {
        id: "delete",
        label: S.agent.deleteAgent,
        icon: <Trash2Icon aria-hidden />,
        group: "remove",
        hotkey: MENU_KEY.remove,
        danger: true,
        // An employee must leave first.
        ...(employedTitle !== null ? { disabled: employedTitle } : {}),
        onSelect: () => onDelete({ agent: a, on }),
      },
    ];
    return items.filter((item) => item !== false);
  };

  // The built-in Agent has none: an empty box would wrap to a line of its own on a phone.
  const actions = (compact: boolean) =>
    system ? null : (
      <ItemActions className="ms-auto">
        <Tip
          label={offReason ?? (compact ? S.chat.newSessionMenu : null)}
          wrap={offReason !== null}
        >
          {compact ? (
            // A machine's copy: the icon alone, its name for assistive technology.
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={!reachable}
              {...offProps}
              onClick={() => onNewChat(a.agentId, machineId)}
            >
              <PlusIcon aria-hidden />
              <span className="sr-only">{S.chat.newSessionMenu}</span>
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              disabled={!reachable}
              {...offProps}
              onClick={() => onNewChat(a.agentId, machineId)}
            >
              <PlusIcon aria-hidden />
              {S.chat.newSessionMenu}
            </Button>
          )}
        </Tip>
        <Tip label={offReason} wrap>
          <ThingMenuButton
            label={S.agent.actionsFor(agentDisplayName(a))}
            disabled={!reachable}
            {...offProps}
          />
        </Tip>
      </ItemActions>
    );

  if (nested && on !== null) {
    // A machine's copy of the Agent above: one line named by its machine, the name kept for
    // the link's accessible name and for anything that reads the row.
    return (
      <AgentCard
        onOpen={reachable ? () => onOpen(a.agentId, machineId) : null}
        getItems={menu}
        dimmed={!reachable}
        size="xs"
      >
        {/* The avatar column, empty, so the machine sits under the Agent's name. */}
        <ItemMedia aria-hidden className="invisible ms-1 h-0">
          <AgentAvatar id={a.agentId} size="sm" />
        </ItemMedia>
        <ItemContent className="min-w-0 flex-row flex-wrap items-center gap-x-3 gap-y-1">
          <ItemTitle className="max-w-full min-w-0 flex-wrap gap-x-2 gap-y-1 font-normal">
            <AgentNameLink
              agentId={a.agentId}
              name={agentDisplayName(a)}
              machineId={machineId}
              label={on.machine.label}
              onFollow={reachable ? () => {} : null}
            />
            {plug}
            <AgentApiMark enabled={a.apiEnabled} />
            {outdated}
          </ItemTitle>
        </ItemContent>
        {actions(true)}
      </AgentCard>
    );
  }

  return (
    <AgentCard
      onOpen={reachable ? () => onOpen(a.agentId, machineId) : null}
      getItems={menu}
      dimmed={!reachable}
    >
      <ItemMedia>
        <AgentAvatar id={a.agentId} size="sm" src={avatarSrc(a.agentId, machineId)} />
      </ItemMedia>
      <ItemContent className="basis-64 gap-1">
        {/* The name comes first: what no longer fits beside it goes to a line of its own. */}
        <ItemTitle className="flex-wrap gap-x-2 gap-y-1">
          <AgentNameLink
            agentId={a.agentId}
            name={agentDisplayName(a)}
            machineId={machineId}
            onFollow={!reachable ? null : machineId === null ? follow : () => {}}
          />
          {twin && (
            <span className="font-mono text-xs font-normal text-muted-foreground">{a.agentId}</span>
          )}
          {/* The machine the Agent lives on: its tile and name. */}
          {on !== null && (
            <Tip label={S.agent.onMachineHint(on.machine.label)}>
              <AgentMachineMark id={on.machine.machineId} label={on.machine.label} />
            </Tip>
          )}
          {plug}
          <AgentApiMark enabled={a.apiEnabled} />
          {outdated}
        </ItemTitle>
        <ItemDescription className="line-clamp-2">
          {system ? S.agent.systemDescription : (a.description ?? "")}
        </ItemDescription>
        {/* An employee's organizations, one line each: `<organization> · <title>`. */}
        {employments.map((e) => (
          <p
            key={e.orgId}
            className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground"
          >
            <Building2Icon aria-hidden className="size-3.5 shrink-0" />
            <span className="min-w-0 truncate">{S.agent.employmentLine(e.orgName, e.title)}</span>
          </p>
        ))}
      </ItemContent>
      {actions(false)}
    </AgentCard>
  );
}
