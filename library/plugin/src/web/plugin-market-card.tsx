/**
 * The plugin market's card, in the kit's parts.
 *
 * - `cover`: an upright `EntityCard` — the cover as its image media, the title (the card's
 *   opener, stretched over it), a two-line description, the version (and the machine it came
 *   from) on a `MetaLine`, and the two actions, install and quick start, as the card's actions.
 * - `row`: an `Item` for the market's list (an `ItemGroup`, plugins-page.tsx `MarketResults`):
 *   the plugin's tile, its title and one line of description, the version as a `Badge`, the two
 *   actions at the row's end.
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
  install: MarketAction;
  quick: MarketAction;
  name?: string | undefined;
  version?: string | undefined;
  /** The machine the card came from, in the market across machines; absent for this server's. */
  origin?: string | undefined;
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
  origin,
}: MarketPluginCardProps) {
  const progress = install.progress ?? quick.progress ?? null;
  const actions = (
    <>
      <MarketActionButton action={install} title={title} variant="outline" />
      <MarketActionButton action={quick} title={title} variant="ghost" />
    </>
  );
  const titleHint = detailsLabel !== title ? { title: detailsLabel } : {};

  if (layout === "row") {
    return (
      <Item data-plugin={name} aria-label={title}>
        <ItemMedia>{icon}</ItemMedia>
        <ItemContent>
          <ItemTitle className="flex-wrap">
            <Button
              variant="link"
              className="h-auto min-w-0 shrink justify-start p-0 text-start whitespace-normal text-foreground"
              onClick={onOpen}
              {...titleHint}
            >
              {title}
            </Button>
            {version ? (
              <Badge variant="outline" data-testid="plugin-version" className="font-mono">
                {`v${version}`}
              </Badge>
            ) : null}
            {origin !== undefined && <Badge variant="secondary">{origin}</Badge>}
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
        {(version || origin !== undefined) && (
          <EntityCardFooter>
            <MetaLine className="text-xs text-muted-foreground">
              {version ? (
                <MetaLineItem data-testid="plugin-version" className="font-mono">
                  {`v${version}`}
                </MetaLineItem>
              ) : null}
              {origin !== undefined && <MetaLineItem>{origin}</MetaLineItem>}
            </MetaLine>
          </EntityCardFooter>
        )}
        {progress}
      </EntityCardContent>
      <EntityCardActions>{actions}</EntityCardActions>
    </EntityCard>
  );
}
