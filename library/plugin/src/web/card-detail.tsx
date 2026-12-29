/** A market row's detail: what matters now in its header, who has the plugin, and what it ships. */
import type { ComponentProps, ComponentType, ReactNode } from "react";
import {
  AppWindowIcon,
  DownloadIcon,
  HandIcon,
  RotateCwIcon,
  WandSparklesIcon,
} from "lucide-react";
import {
  Button,
  Link,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import type { DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import {
  S,
  agentDisplayName,
  locatedAppKey,
  useAgentAvatarSrc,
  type RowActionItem,
} from "@prismshadow/penguin-web/internal";
import { heldReason } from "./install-target";
import type { PluginCardProps } from "./plugin-card-props";
import { PluginDetailModal } from "./plugin-detail";
import type { ServerStep } from "./plugin-install-flow";
import { InstalledOnSection } from "./plugin-installed-on";
import { StateBadge, type PluginStateBadge } from "./plugin-market-card";
import { PluginStatusMark } from "./plugin-marks";
import type { PackageUpdate } from "./plugin-package-update";
import { agentInstallable, libraryQuickStart, pluginMcpState } from "./plugin-status";

type Glyph = ComponentType<ComponentProps<"svg">>;

/**
 * A button that may carry a sentence on hover: the kit's `Tooltip` around it, and the sentence
 * as its accessible description too. A disabled one with a hint keeps the pointer, so the reason
 * it is held still shows.
 */
function HintButton({
  hint,
  ...props
}: ComponentProps<typeof Button> & { hint?: string | undefined }) {
  if (hint === undefined) return <Button {...props} />;
  const button = <Button {...props} focusableWhenDisabled aria-description={hint} />;
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A button of the detail's header: a glyph and its word. A `hint` says what the word does not.
 * `busy` swaps the glyph for the spinner (`aria-busy`); the button still presses, since the
 * install it speaks of can be watched.
 */
function HeadAction({
  glyph: Icon,
  label,
  name,
  variant = "secondary",
  busy = false,
  ...rest
}: Omit<ComponentProps<typeof HintButton>, "children" | "variant" | "title"> & {
  glyph: Glyph;
  label: string;
  /** The accessible name when it says more than the word ("Install charts"). */
  name: string;
  variant?: "primary" | "secondary";
  busy?: boolean;
}) {
  return (
    <HintButton
      size="sm"
      variant={variant === "primary" ? "default" : "outline"}
      aria-label={name}
      {...(busy ? { "aria-busy": true } : {})}
      {...rest}
    >
      {busy ? <Spinner /> : <Icon />}
      {label}
    </HintButton>
  );
}

export function CardDetail({
  card,
  hint,
  elsewhere,
  badge,
  opener,
  serverStep,
  agentContent,
  running,
  release,
  menu,
  onInstall,
  onUpdate,
  onSetUp,
  onUninstall,
  onClose,
  ...presence
}: DialogPresenceProps & {
  card: PluginCardProps;
  /** What the row's status says about itself. */
  hint: string;
  /** The operating system it is made for, when it is not this machine's: nothing to do here. */
  elsewhere?: string;
  badge: PluginStateBadge | null;
  /** What Open does; null while there is nothing to open. */
  opener: { hint: string; run: () => void } | null;
  serverStep: ServerStep;
  /** It has something for Agents. */
  agentContent: boolean;
  /** The step an install under way has reached; null while none runs. */
  running: string | null;
  /** The newer package this server can take. */
  release: PackageUpdate | null;
  menu: () => RowActionItem[];
  onInstall: () => void;
  onUpdate: (keys: string[]) => void;
  onSetUp: (key: string) => void;
  onUninstall: (key: string) => void;
  onClose: () => void;
}) {
  const { row, status, usage, targets, installed } = card;
  const avatarSrc = useAgentAvatarSrc();
  const plugin = row.library;
  const behind = usage?.behind ?? [];
  const cardHeld = card.busy || card.blocked;
  /**
   * What the install control says: Install, the word its row in the market has. Once an Agent
   * has the plugin, it says that this is for one more.
   */
  const installWords =
    serverStep === "ask"
      ? S.plugins.installModel.askAdmin
      : serverStep === "done" && (usage?.usedBy.length ?? 0) > 0
        ? S.plugins.installModel.installAgent
        : S.skills.install;

  /**
   * The workbenches of the plugin that open here, by name: each installed from this plugin on an
   * Agent of this server (the first such Agent in the list), opening as the caller says (the
   * market: the App Center's window). Without `onOpenApp`, none does.
   */
  const openWorkbench = new Map<string, () => void>();
  const openApp = card.onOpenApp;
  for (const workbench of openApp === undefined ? [] : (plugin?.workbenches ?? [])) {
    const on = targets.find(
      (t) =>
        t.machine?.live !== false &&
        installed.get(t.key)?.workbenches?.get(workbench.name)?.plugin === plugin!.name,
    );
    if (on === undefined) continue;
    openWorkbench.set(workbench.name, () =>
      openApp!(locatedAppKey(on.agent.agentId, workbench.name, on.machine?.machineId)),
    );
  }

  /** The one that matters now, Open or Install, and an update beside it; the rest is in the menu. */
  const actions: ReactNode[] = [];
  if (elsewhere === undefined) {
    // The one install control: the flow, on the server's step while the plugin is not there; while
    // it installs, its step, and a press brings the guide back. A member's, for a plugin of server
    // modules alone, is held, saying why. One that is there with nothing for an Agent has nothing
    // left to install: its status stands in the control's place.
    const held = !agentContent && serverStep === "held";
    const manage =
      running !== null ? (
        <HeadAction
          key="manage"
          glyph={DownloadIcon}
          label={running}
          name={`${running} · ${row.name}`}
          busy
          onClick={onInstall}
        />
      ) : !agentContent && serverStep === "done" ? (
        <PluginStatusMark key="manage" status={status} hint={hint} />
      ) : (
        <HeadAction
          key="manage"
          {...(opener === null ? { variant: "primary" as const } : {})}
          glyph={serverStep === "ask" ? HandIcon : DownloadIcon}
          label={installWords}
          name={`${installWords} ${row.name}`}
          disabled={card.blocked || held}
          {...(held ? { hint: S.plugins.installModel.adminOnly } : {})}
          onClick={onInstall}
        />
      );
    if (opener !== null && plugin !== undefined)
      actions.push(
        <HeadAction
          key="open"
          variant="primary"
          glyph={AppWindowIcon}
          label={S.plugins.openApp}
          name={`${S.plugins.openApp} ${plugin.name}`}
          hint={opener.hint}
          onClick={opener.run}
        />,
      );
    // An Agent may have the plugin's Skill while the server doesn't run its module yet.
    if (opener === null || serverStep === "enable" || serverStep === "ask") actions.push(manage);
    if (plugin !== undefined && behind.length > 0) {
      const label = S.plugins.updateOnAgents(behind.length);
      actions.push(
        <HeadAction
          key="update"
          variant="secondary"
          glyph={RotateCwIcon}
          label={label}
          name={`${label} ${plugin.name}`}
          onClick={() => onUpdate(behind)}
        />,
      );
    }
    if (release !== null) {
      const label = S.plugins.updatePackageTo(release.to);
      actions.push(
        <HeadAction
          key="package-update"
          variant="secondary"
          glyph={RotateCwIcon}
          label={label}
          name={`${label} ${row.name}`}
          disabled={cardHeld}
          onClick={() => card.onModuleApply(true, release.to)}
        />,
      );
    }
    if (card.onRepair != null && row.module?.unsatisfied !== undefined) {
      actions.push(
        <HeadAction
          key="repair"
          glyph={WandSparklesIcon}
          label={S.plugins.repair}
          name={`${S.plugins.repair} ${row.name}`}
          disabled={cardHeld}
          onClick={card.onRepair}
        />,
      );
    }
  }

  const quickStart = plugin !== undefined ? libraryQuickStart(plugin) : null;
  const installedOnRows =
    plugin === undefined
      ? []
      : targets
          .filter((t) => usage?.usedBy.includes(t.key) === true)
          .map((t) => ({
            key: t.key,
            agentId: t.agent.agentId,
            name: agentDisplayName(t.agent),
            machine: t.machine?.label ?? null,
            avatarSrc: avatarSrc(t.agent.agentId, t.machine?.machineId ?? null),
            outdated: behind.includes(t.key),
            mcp: pluginMcpState(plugin, installed.get(t.key)),
            held: heldReason(t, card.unknown, card.failed),
          }));
  return (
    <PluginDetailModal
      {...presence}
      machineId={row.origin?.machineId}
      row={row}
      head={{
        // Which Agents have it, and one more of them; else only what needs saying: that
        // it can be installed is the button's word.
        status:
          elsewhere !== undefined ? (
            <p className="text-muted-foreground">{elsewhere}</p>
          ) : installedOnRows.length > 0 ? (
            <HoldersLine
              names={installedOnRows.map((held) =>
                held.machine === null
                  ? held.name
                  : `${held.name} ${S.chat.machineTag(held.machine)}`,
              )}
              {...(!card.blocked ? { onInstall: onInstall } : {})}
            />
          ) : status === "installed" || status === "available" || badge !== null ? null : (
            <PluginStatusMark status={status} hint={hint} />
          ),
        ...(badge !== null ? { badge: <StateBadge {...badge} /> } : {}),
        categoryTitle: card.categoryTitle,
        usedBy: usage === null ? null : usage.usedBy.length,
      }}
      art={card.art ?? null}
      {...(actions.length > 0 ? { actions: <>{actions}</> } : {})}
      quickStart={
        plugin === undefined || quickStart === null
          ? null
          : {
              item: quickStart,
              onStart: () => card.onQuickStart(plugin),
              disabled: !card.canQuickStart,
            }
      }
      openWorkbench={openWorkbench}
      {...(plugin !== undefined && agentInstallable(plugin)
        ? {
            afterAbout: (
              <InstalledOnSection
                rows={installedOnRows}
                pending={card.pending === true}
                unread={
                  card.agentsUnread ??
                  targets
                    .filter((t) => t.machine === null)
                    .map((t) => card.failed?.get(t.key))
                    .find((reason) => reason !== undefined)
                }
                isOwner={card.isOwner}
                {...(!card.blocked ? { onInstall: onInstall } : {})}
                onUpdate={(key) => onUpdate([key])}
                onSetUp={onSetUp}
                onUninstall={onUninstall}
              />
            ),
          }
        : {})}
      more={menu}
      onClose={onClose}
    />
  );
}

/** How many names the line of holders spells out. */
const NAMED_HOLDERS = 3;

/** Who has the plugin, in one line under the detail's buttons, with the way to one more Agent. */
function HoldersLine({ names, onInstall }: { names: readonly string[]; onInstall?: () => void }) {
  const listed = names.slice(0, NAMED_HOLDERS).join(S.todo.listSeparator);
  return (
    <div className="flex flex-wrap items-center gap-x-3 text-muted-foreground">
      <span data-holders="">{S.plugins.market.installedOn(listed, names.length)}</span>
      {onInstall !== undefined && (
        <Link variant="standalone" render={<button type="button" onClick={onInstall} />}>
          {S.plugins.market.installOnAnother}
        </Link>
      )}
    </div>
  );
}
