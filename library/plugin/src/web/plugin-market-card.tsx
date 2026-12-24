/**
 * The plugin market's card, in the kit's parts, with exactly one action — the same one in both
 * layouts (market-action.ts): Install while it is installed nowhere, Open once an Agent carries it,
 * the step words while it installs, its status as a mark where there is nothing to open (a running
 * server module, an Agent out of reach), a placeholder while this server has not said yet.
 *
 * - `cover`: an upright `EntityCard` — the cover as its image media, the title (the card's
 *   opener, stretched over it), a two-line description, the version and the state badge on a
 *   `MetaLine`, and the action as the card's action.
 * - `row`: an `Item` for the market's list (the default view, plugins-page.tsx): the plugin's
 *   tile, its title with the version and the state badge on the same line, one line of
 *   description, the quiet meta line (who uses it, an update, where it comes from), the action at
 *   the row's end. The list is ruled, so a row has no gap.
 *
 * The action is named `<verb> <title>` so several cards' "Install" are told apart; a hint says on
 * hover (and as the button's description) what the word does not. While the server install the
 * action started runs, its staged bar sits under the action.
 *
 * A right-click on the card opens its menu: its details, and the plugin's own options when it has
 * any for this viewer; only then is there a "…" as well, for what the card does not show.
 */
import { useRef, type ReactNode } from "react";
import {
  Badge,
  Button,
  EntityCard,
  EntityCardActions,
  EntityCardContent,
  EntityCardDescription,
  EntityCardFooter,
  EntityCardMedia,
  EntityCardTitle,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  MetaLine,
  MetaLineItem,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import {
  MENU_KEY,
  S,
  ThingMenu,
  ThingMenuButton,
  type RowActionItem,
} from "@prismshadow/penguin-web/internal";

/** Where a plugin stands, beside its name: a word, its tone, and what it means on hover. */
export interface PluginStateBadge {
  label: string;
  tone: "warning" | "secondary";
  hint?: string | undefined;
}

/** What lifts a word with a hover note over a card's stretched title (see `noted` below). */
interface Noted {
  className: string;
  onClick: () => void;
}

/** A plugin's state as a Badge (never a button), its meaning on hover when there is more to say. */
export function StateBadge({ label, tone, hint, ...noted }: PluginStateBadge & Partial<Noted>) {
  const badge = (
    <Badge variant={tone} data-testid="plugin-state">
      {label}
    </Badge>
  );
  if (hint === undefined || hint === "") return badge;
  return (
    <Tooltip>
      <TooltipTrigger {...noted} render={badge} />
      <TooltipContent className="max-w-72">{hint}</TooltipContent>
    </Tooltip>
  );
}

interface MarketAction {
  /** What the action does (`data-market-action`): install, open, busy, batch. */
  kind?: string | undefined;
  label: string;
  /** The accessible name, when it says more than the word ("Install Charts"). */
  ariaLabel?: string | undefined;
  /** Its own server install is running: it reopens the guide to watch. */
  busy?: boolean | undefined;
  disabled: boolean;
  onClick: () => void;
  hint?: string | undefined;
  /** The bar of the server install the action started, while it runs. */
  progress?: ReactNode | undefined;
}

interface MarketPluginCardProps {
  layout: "row" | "cover";
  title: string;
  description: string;
  cover: ReactNode;
  icon: ReactNode;
  onOpen: () => void;
  /** The id behind the title, on its hover when it differs from the title. */
  detailsLabel: string;
  /**
   * The one action: a button, its status in the button's place (`mark`), or a placeholder
   * (`"pending"`) while the row's state is not known yet.
   */
  action: MarketAction | { mark: ReactNode } | "pending";
  /** The quiet line under the description: who uses it, an update, the machine. */
  meta?: string | undefined;
  /** Why this build cannot run all of it, on the meta line's hover. */
  metaHint?: string | undefined;
  name?: string | undefined;
  version?: string | undefined;
  /** Where the plugin stands (incompatible, installed on N Agents…); null for nothing to say. */
  state?: PluginStateBadge | null | undefined;
  /** Opens the plugin's own options; absent for one that has none. */
  onOptions?: (() => void) | undefined;
}

/** The card's one action: the outlined button, its reason on hover when it is held. */
function MarketActionButton({ action, title }: { action: MarketAction; title: string }) {
  const hint = action.hint;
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
  cover,
  icon,
  onOpen,
  detailsLabel,
  action,
  meta,
  metaHint,
  name,
  version,
  state = null,
  onOptions,
}: MarketPluginCardProps) {
  const progress =
    typeof action === "object" && "label" in action ? (action.progress ?? null) : null;
  // For a word with a hover note: under a cover card's stretched title the pointer never reaches it
  // and the note never shows. Positioned, and after the title in the card, it lies over it; a press
  // there still opens the card, from the title, where the focus is again once the card closes.
  const titleRef = useRef<HTMLButtonElement>(null);
  const openFromTitle = () => {
    titleRef.current?.focus({ preventScroll: true });
    onOpen();
  };
  const noted: Partial<Noted> =
    layout === "cover" ? { className: "relative cursor-default", onClick: openFromTitle } : {};
  const menu = (): RowActionItem[] => [
    {
      id: "details",
      label: S.plugins.details,
      icon: null,
      group: "open",
      hotkey: MENU_KEY.open,
      onSelect: onOpen,
    },
    ...(onOptions === undefined
      ? []
      : [
          {
            id: "options",
            label: S.plugins.options,
            icon: null,
            group: "change" as const,
            hotkey: MENU_KEY.settings,
            onSelect: onOptions,
          },
        ]),
  ];
  const main =
    action === "pending" ? (
      <Skeleton className="h-7 w-16 shrink-0 rounded-md" />
    ) : "mark" in action ? (
      <span className="text-sm text-muted-foreground" data-market-action="installed">
        {action.mark}
      </span>
    ) : (
      <MarketActionButton action={action} title={title} />
    );
  // Before the action, so the actions of all rows stay in one line down the list.
  const actions = (
    <>
      {onOptions !== undefined && <ThingMenuButton label={S.plugins.cardMenu(title)} />}
      {main}
    </>
  );
  const metaLine =
    meta === undefined ? null : metaHint === undefined ? (
      <span data-store-meta="" className="text-xs text-muted-foreground">
        {meta}
      </span>
    ) : (
      <Tooltip>
        <TooltipTrigger
          {...noted}
          render={
            <span
              data-store-meta=""
              className="text-xs text-muted-foreground"
              aria-description={metaHint}
            />
          }
        >
          {meta}
        </TooltipTrigger>
        <TooltipContent className="max-w-72">{metaHint}</TooltipContent>
      </Tooltip>
    );
  const titleHint = detailsLabel !== title ? { title: detailsLabel } : {};

  if (layout === "row") {
    return (
      <ThingMenu
        getItems={menu}
        render={
          <Item
            size="sm"
            data-plugin={name}
            aria-label={title}
            className="@container/plugin rounded-none py-1.5"
          />
        }
      >
        <ItemMedia>{icon}</ItemMedia>
        <ItemContent className="gap-0">
          {/* One line: the name, then the version as quiet meta and the state badge beside it. Too
              narrow for the three, what follows the name goes under it, and a name longer than the
              line takes two. */}
          <ItemTitle className="w-full flex-wrap items-baseline gap-y-1">
            <Button
              variant="link"
              data-store-open=""
              className="relative h-auto min-h-0 max-w-full min-w-0 shrink justify-start p-0 text-start whitespace-normal text-foreground after:absolute after:inset-x-0 after:-inset-y-1"
              onClick={onOpen}
              {...titleHint}
            >
              <span className="min-w-0 wrap-anywhere">{title}</span>
            </Button>
            {version ? (
              <span
                data-testid="plugin-version"
                className="shrink-0 font-mono text-xs font-normal text-muted-foreground"
              >
                {`v${version}`}
              </span>
            ) : null}
            {state !== null && <StateBadge {...state} />}
          </ItemTitle>
          <ItemDescription className="line-clamp-1">{description}</ItemDescription>
          {metaLine}
          {progress}
        </ItemContent>
        {/* In a narrow row (a phone, a large text beside the sidebar) the actions take their own
            line under the words. */}
        <ItemActions className="@max-lg/plugin:w-full @max-lg/plugin:justify-end">
          {actions}
        </ItemActions>
      </ThingMenu>
    );
  }
  return (
    <ThingMenu
      getItems={menu}
      render={<EntityCard orientation="vertical" data-plugin={name} aria-label={title} />}
    >
      <EntityCardMedia variant="image" className="aspect-video">
        {cover}
      </EntityCardMedia>
      <EntityCardContent>
        <EntityCardTitle
          render={<button ref={titleRef} type="button" data-store-open="" onClick={onOpen} />}
          {...titleHint}
        >
          {title}
        </EntityCardTitle>
        <EntityCardDescription className="min-h-10">{description}</EntityCardDescription>
        {/* Always drawn, a badge tall at least: a card with no version or state keeps the meta
            row, so the cards of one grid row line up. */}
        <EntityCardFooter className="min-h-5">
          <MetaLine className="text-xs text-muted-foreground">
            {version ? (
              <MetaLineItem data-testid="plugin-version" className="font-mono">
                {`v${version}`}
              </MetaLineItem>
            ) : null}
            {metaLine !== null && (
              <MetaLineItem className="min-w-0 truncate">{metaLine}</MetaLineItem>
            )}
            {state !== null && (
              <MetaLineItem>
                <StateBadge {...state} {...noted} />
              </MetaLineItem>
            )}
          </MetaLine>
        </EntityCardFooter>
        {progress}
      </EntityCardContent>
      <EntityCardActions>{actions}</EntityCardActions>
    </ThingMenu>
  );
}
