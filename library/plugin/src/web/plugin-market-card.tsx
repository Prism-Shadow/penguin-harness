/**
 * A plugin in the market, in the kit's parts, with exactly one action, the same one wherever it
 * stands (market-action.ts): Install while it is installed nowhere, Update while a newer copy
 * waits, Open once an Agent carries it, the step words while it installs, its status as a mark
 * where there is nothing to open (a running server module, an Agent out of reach), a placeholder
 * while this server has not said yet.
 *
 * - `row`: an `Item` of a group (plugins-page.tsx): the tile, the title, one line of what it does.
 * - `featured`: an upright `EntityCard`: the tile, the title, two lines, the action.
 *
 * Neither says what is true of every plugin (a version, who has it): the detail does. What differs
 * stands under the line (`meta`: an update's versions, its machine) or beside the action (`state`: a
 * build that cannot run it, or not all of it).
 *
 * The action is named `<verb> <title>` so several rows' "Install" are told apart; a hint says on
 * hover (and as the button's description) what the word does not. While the server install the
 * action started runs, its staged bar sits under the line.
 *
 * A right-click opens the plugin's menu: its details and what else can be done with it.
 */
import type { ReactNode } from "react";
import {
  Badge,
  Button,
  EntityCard,
  EntityCardActions,
  EntityCardContent,
  EntityCardDescription,
  EntityCardTitle,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Skeleton,
  Toggle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { MENU_KEY, S, ThingMenu, type RowActionItem } from "@prismshadow/penguin-web/internal";

/** Where a plugin stands, beside its name: a word, its tone, and what it means on hover. */
export interface PluginStateBadge {
  label: string;
  tone: "warning" | "secondary";
  hint?: string | undefined;
}

/** A plugin's state as a Badge (never a button), its meaning on hover when there is more to say. */
export function StateBadge({ label, tone, hint }: PluginStateBadge) {
  const badge = (
    <Badge
      variant={tone}
      data-testid="plugin-state"
      {...(hint !== undefined && hint !== "" ? { "aria-description": hint } : {})}
    >
      {label}
    </Badge>
  );
  if (hint === undefined || hint === "") return badge;
  return (
    <Tooltip>
      <TooltipTrigger render={badge} />
      <TooltipContent className="max-w-72">{hint}</TooltipContent>
    </Tooltip>
  );
}

interface MarketAction {
  /** What the action does (`data-market-action`): install, update, open, busy, batch. */
  kind?: string | undefined;
  label: string;
  /** The accessible name, when it says more than the word ("Install Charts"). */
  ariaLabel?: string | undefined;
  /** Its own server install is running: it reopens the guide to watch. */
  busy?: boolean | undefined;
  disabled: boolean;
  /** Whether a choice is on: the action then is a toggle, named the same in both states. */
  pressed?: boolean | undefined;
  onClick: () => void;
  hint?: string | undefined;
  /** The bar of the server install the action started, while it runs. */
  progress?: ReactNode | undefined;
}

interface MarketPluginCardProps {
  layout: "row" | "featured";
  title: string;
  description: string;
  icon: ReactNode;
  onOpen: () => void;
  /**
   * The one action: a button, its status in the button's place (`mark`), or a placeholder
   * (`"pending"`) while the row's state is not known yet; null where nothing can be done here.
   */
  action: MarketAction | { mark: ReactNode } | "pending" | null;
  /** What differs from the other plugins: an update's versions, the machine. */
  meta?: string | undefined;
  name?: string | undefined;
  /** What needs saying about it (it cannot run here); null for nothing. */
  state?: PluginStateBadge | null | undefined;
  /** What the right-click menu holds after Details. */
  menu?: (() => RowActionItem[]) | undefined;
}

/** The card's one action: the outlined button, its reason on hover when it is held; a toggle for a choice. */
function MarketActionButton({ action, title }: { action: MarketAction; title: string }) {
  const hint = action.hint;
  if (action.pressed !== undefined)
    return (
      <Toggle
        size="sm"
        variant="outline"
        data-market-action={action.kind}
        pressed={action.pressed}
        disabled={action.disabled}
        aria-label={action.ariaLabel}
        onPressedChange={action.onClick}
      >
        {action.label}
      </Toggle>
    );
  const button = (
    <Button
      size="sm"
      variant="outline"
      data-market-action={action.kind}
      // A held action with a hint keeps the pointer, so its reason still shows on hover.
      {...(hint !== undefined ? { focusableWhenDisabled: true, "aria-description": hint } : {})}
      {...(action.busy === true ? { "aria-busy": true } : {})}
      disabled={action.disabled}
      aria-label={action.ariaLabel ?? `${action.label} · ${title}`}
      onClick={action.onClick}
    >
      {action.label}
    </Button>
  );
  if (hint === undefined) return button;
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

export function MarketPluginCard({
  layout,
  title,
  description,
  icon,
  onOpen,
  action,
  meta,
  name,
  state = null,
  menu,
}: MarketPluginCardProps) {
  const progress =
    action !== null && typeof action === "object" && "label" in action
      ? (action.progress ?? null)
      : null;
  const items = (): RowActionItem[] => [
    {
      id: "details",
      label: S.plugins.details,
      icon: null,
      group: "open",
      hotkey: MENU_KEY.open,
      onSelect: onOpen,
    },
    ...(menu?.() ?? []),
  ];
  const main =
    action === null ? null : action === "pending" ? (
      <Skeleton className="h-7 w-16 shrink-0 rounded-md" />
    ) : "mark" in action ? (
      <span className="text-sm text-muted-foreground" data-market-action="installed">
        {action.mark}
      </span>
    ) : (
      <MarketActionButton action={action} title={title} />
    );
  const metaLine =
    meta === undefined ? null : (
      <ItemDescription>
        <span data-store-meta="">{meta}</span>
      </ItemDescription>
    );

  if (layout === "featured") {
    return (
      <ThingMenu
        getItems={items}
        render={<EntityCard orientation="vertical" data-plugin={name} aria-label={title} />}
      >
        {/* The drawing stands by itself, as in a row: no tile behind it. */}
        <div className="flex">{icon}</div>
        <EntityCardContent>
          <EntityCardTitle render={<button type="button" data-store-open="" onClick={onOpen} />}>
            {title}
          </EntityCardTitle>
          <EntityCardDescription>{description}</EntityCardDescription>
          {progress}
        </EntityCardContent>
        <EntityCardActions>{main}</EntityCardActions>
      </ThingMenu>
    );
  }
  return (
    <ThingMenu getItems={items} render={<Item data-plugin={name} aria-label={title} />}>
      <ItemMedia>{icon}</ItemMedia>
      <ItemContent>
        {/* In a narrow row a long name takes a second line: its end says which plugin it is. */}
        <ItemTitle lines={2} render={<button type="button" data-store-open="" onClick={onOpen} />}>
          {title}
        </ItemTitle>
        <ItemDescription>{description}</ItemDescription>
        {metaLine}
        {progress}
      </ItemContent>
      <ItemActions beside={state === null}>
        {state !== null && <StateBadge {...state} />}
        {main}
      </ItemActions>
    </ThingMenu>
  );
}
