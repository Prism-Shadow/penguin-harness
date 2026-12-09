/**
 * The plugin market's card, for a reader who picks the card view over the default list
 * (plugins-page.tsx): the UI package's `CoverCard` with its version chip and one text action in
 * its bar — the same one action the list's row has (market-action.ts), Install or Open. This
 * module only maps a plugin's facts onto the card; the look is the showcase family's
 * (showcase.css), the same card the public catalog draws.
 */
import type { ReactNode } from "react";
import { CoverCard } from "@prismshadow/penguin-ui";

interface MarketAction {
  label: string;
  disabled: boolean;
  onClick: () => void;
  hint?: string | undefined;
  /** The bar of the server install the action started, while it runs. */
  progress?: ReactNode | undefined;
}

interface MarketPluginCardProps {
  title: string;
  description: string;
  cover: ReactNode;
  onOpen: () => void;
  detailsLabel: string;
  action: MarketAction;
  name?: string | undefined;
  version?: string | undefined;
  /** The machine the card came from, in the market across machines; absent for this server's. */
  origin?: string | undefined;
}

export function MarketPluginCard({
  title,
  description,
  cover,
  onOpen,
  detailsLabel,
  action,
  name,
  version,
  origin,
}: MarketPluginCardProps) {
  return (
    <CoverCard
      data-plugin={name}
      aria-label={title}
      cover={cover}
      title={title}
      titleHint={detailsLabel}
      {...(origin !== undefined ? { origin } : {})}
      description={description}
      onOpen={onOpen}
      {...(version ? { version: `v${version}` } : {})}
      bar={[{ key: "main", ...action }]}
    />
  );
}
