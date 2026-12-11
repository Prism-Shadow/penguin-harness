/**
 * The plugin market's card, on the kit's `EntityCard`: the cover over the title and a two-line
 * description, the version in a chip at the cover's top end, and a bar of two one-line text
 * actions across the card's foot, install and quick start. The title is the card's opener and
 * stretches over it; the bar's actions sit above that, each named `<label> · <title>` so several
 * cards' "Install" are told apart.
 *
 * The card reads its grid (plugins-page.tsx `MarketGrid`, the `market` container): in a narrow
 * grid it lays the cover beside the words, so a list of thirty is a few screens long rather than
 * thirty covers tall; in the list layout it is one compact row, led by the plugin's icon, the two
 * actions at the row's end and no version chip.
 */
import type { ReactNode } from "react";
import {
  Button,
  EntityCard,
  EntityCardContent,
  EntityCardDescription,
  EntityCardTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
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

/** One of the bar's actions: a line of words, its bar under them while its job runs. */
function BarAction({ action, title }: { action: MarketAction; title: string }) {
  const hinted = action.hint !== undefined;
  const button = (
    <Button
      variant="ghost"
      // A disabled action with a hint keeps the pointer, so its reason shows on hover.
      {...(hinted ? { focusableWhenDisabled: true, "aria-description": action.hint } : {})}
      disabled={action.disabled}
      aria-label={`${action.label} · ${title}`}
      onClick={action.onClick}
      className={cn(
        "h-auto min-h-10 min-w-0 rounded-none px-1.5 py-2 text-[0.8125rem] font-medium",
        "not-first:border-s not-first:border-border",
        // The words alone are one line, cut with an ellipsis rather than wrapped.
        action.progress != null ? "grid content-center justify-items-center gap-1" : "block truncate",
      )}
    >
      {action.progress != null ? (
        <>
          <span className="max-w-full truncate">{action.label}</span>
          <span className="block w-full max-w-32">{action.progress}</span>
        </>
      ) : (
        action.label
      )}
    </Button>
  );
  if (!hinted) return button;
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent>{action.hint}</TooltipContent>
    </Tooltip>
  );
}

/** The narrow grid's container query, and the list's row: the class sets each layout adds. */
const NARROW = "@max-[29rem]/market:";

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
  const row = layout === "row";
  const bar = (
    <div
      data-slot="market-card-bar"
      className={cn(
        "relative z-10 grid auto-cols-[minmax(0,auto)] grid-flow-col",
        row ? "shrink-0" : "mt-auto border-t border-border",
      )}
    >
      <BarAction action={install} title={title} />
      <BarAction action={quick} title={title} />
    </div>
  );
  const words = (
    <EntityCardContent className={cn(row ? "gap-0.5" : `gap-1 px-4 pt-3.5 pb-4 ${NARROW}p-0`)}>
      <EntityCardTitle
        render={<button type="button" onClick={onOpen} />}
        {...(detailsLabel !== title ? { title: detailsLabel } : {})}
        className={cn("text-start", row ? "text-sm" : "text-base")}
      >
        {title}
      </EntityCardTitle>
      {origin !== undefined && (
        <span className="truncate text-xs text-muted-foreground">{origin}</span>
      )}
      <EntityCardDescription
        className={cn(row ? "line-clamp-1" : `min-h-[2.9em] ${NARROW}min-h-0`)}
      >
        {description}
      </EntityCardDescription>
    </EntityCardContent>
  );
  if (row) {
    return (
      <EntityCard
        orientation="horizontal"
        data-plugin={name}
        aria-label={title}
        className="flex-wrap items-center gap-x-3 gap-y-0 rounded-none bg-transparent p-0 py-2 ring-0 border-b border-border"
      >
        <div className="flex min-w-0 flex-[999_1_12rem] items-center gap-3">
          <span className="shrink-0">{icon}</span>
          {words}
        </div>
        {bar}
      </EntityCard>
    );
  }
  return (
    <EntityCard
      orientation="vertical"
      data-plugin={name}
      aria-label={title}
      className="gap-0 overflow-hidden p-0 hover:ring-foreground/20"
    >
      <div
        className={`flex flex-1 flex-col ${NARROW}flex-row ${NARROW}items-start ${NARROW}gap-3 ${NARROW}p-3 ${NARROW}pt-3 ${NARROW}pb-1 ${NARROW}[&>*:last-child]:pt-4`}
      >
        <div className={`shrink-0 overflow-hidden ${NARROW}w-30 ${NARROW}rounded-lg`}>{cover}</div>
        {words}
      </div>
      {bar}
      {version ? (
        <span
          data-slot="market-card-version"
          className="pointer-events-none absolute end-2 top-1.5 z-10 max-w-[calc(100%-1rem)] truncate rounded-md border border-border bg-card px-1.5 py-px font-mono text-xs">
          {`v${version}`}
        </span>
      ) : null}
    </EntityCard>
  );
}
