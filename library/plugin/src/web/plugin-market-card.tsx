/**
 * The plugin market's card, in the kit's parts.
 *
 * - `cover`: an upright `EntityCard` — the cover as its image media, the title (the card's
 *   opener, stretched over it), a two-line description, the version and the state badge on a
 *   `MetaLine`, and the two actions, install and quick start, as the card's actions.
 * - `row`: an `Item` for the market's list (an `ItemGroup`, plugins-page.tsx `MarketResults`):
 *   the plugin's tile, its title with the version and the state badge on the same line, one line
 *   of description, the two actions at the row's end. The list is ruled, so a row has no gap.
 *
 * A card never names its machine: across machines the page puts each machine's cards under that
 * machine's heading. The actions are verbs; where the plugin stands is the badge.
 *
 * Each action is named `<label> · <title>` so several cards' "Install" are told apart; a hint
 * says on hover (and as the button's description) what the word does not. While the server
 * install the action started runs, its staged bar sits under the card's words.
 */
import type { ReactNode } from "react";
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
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";

/** Where a plugin stands, beside its name: a word, its tone, and what it means on hover. */
export interface PluginStateBadge {
  label: string;
  tone: "warning" | "secondary";
  hint?: string | undefined;
}

/** A plugin's state as a Badge (never a button), its meaning on hover when there is more to say. */
export function StateBadge({ label, tone, hint }: PluginStateBadge) {
  const badge = (
    <Badge variant={tone} data-testid="plugin-state">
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
  label: string;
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
  /** null: no install here (a machine's section, where installing is not offered). */
  install: MarketAction | null;
  quick: MarketAction;
  name?: string | undefined;
  version?: string | undefined;
  /** Where the plugin stands (incompatible, installed on N Agents…); null for nothing to say. */
  state?: PluginStateBadge | null | undefined;
}

/** One of the card's two actions: install is the outlined one, quick start the quiet one. */
function MarketActionButton({
  action,
  title,
  variant,
}: {
  action: MarketAction;
  title: string;
  variant: "outline" | "ghost";
}) {
  const hint = action.hint;
  const button = (
    <Button
      size="sm"
      variant={variant}
      // A held action with a hint keeps the pointer, so its reason still shows on hover.
      {...(hint !== undefined ? { focusableWhenDisabled: true, "aria-description": hint } : {})}
      disabled={action.disabled}
      aria-label={`${action.label} · ${title}`}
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
  install,
  quick,
  name,
  version,
  state = null,
}: MarketPluginCardProps) {
  const progress = install?.progress ?? quick.progress ?? null;
  const actions = (
    <>
      {install !== null && <MarketActionButton action={install} title={title} variant="outline" />}
      <MarketActionButton action={quick} title={title} variant="ghost" />
    </>
  );
  const titleHint = detailsLabel !== title ? { title: detailsLabel } : {};

  if (layout === "row") {
    return (
      <Item size="sm" data-plugin={name} aria-label={title} className="rounded-none py-1.5">
        <ItemMedia>{icon}</ItemMedia>
        <ItemContent className="gap-0">
          {/* One line: the name, then the version as quiet meta and the state badge beside it. */}
          <ItemTitle className="w-full items-baseline">
            <Button
              variant="link"
              className="h-auto min-h-0 min-w-0 shrink justify-start truncate p-0 text-start text-foreground"
              onClick={onOpen}
              {...titleHint}
            >
              <span className="truncate">{title}</span>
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
          {progress}
        </ItemContent>
        {/* On a phone the actions take their own line under the words. */}
        <ItemActions className="max-sm:w-full max-sm:justify-end">{actions}</ItemActions>
      </Item>
    );
  }
  return (
    <EntityCard orientation="vertical" data-plugin={name} aria-label={title}>
      <EntityCardMedia variant="image" className="aspect-video">
        {cover}
      </EntityCardMedia>
      <EntityCardContent>
        {/* kit-native: the card's opener, as the kit's EntityCard grid renders its title */}
        <EntityCardTitle render={<button type="button" onClick={onOpen} />} {...titleHint}>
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
            {state !== null && (
              <MetaLineItem>
                <StateBadge {...state} />
              </MetaLineItem>
            )}
          </MetaLine>
        </EntityCardFooter>
        {progress}
      </EntityCardContent>
      <EntityCardActions>{actions}</EntityCardActions>
    </EntityCard>
  );
}
