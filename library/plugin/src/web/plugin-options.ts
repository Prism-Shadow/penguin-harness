/**
 * The page Settings has for a plugin, told that the market opened it, so that its trail leads back.
 */
import { useCallback } from "react";
import { useNavigate } from "react-router";
import type { MarketHoldings } from "@prismshadow/penguin-library-setting/web/plugins-pages";
import { usePluginOptionPaths } from "@prismshadow/penguin-library-setting/web/plugins-pages";
import { FROM_MARKET } from "@prismshadow/penguin-library-setting/web/settings-trail";

/**
 * What a card needs of a plugin's options: how to open them; nothing for a plugin without any.
 * `market`: what the market has read of the servers; as a plugin comes or goes, its options do too.
 */
export function useOpenPluginOptions(
  market: MarketHoldings,
): (pkg: string | undefined, machineId: string | null) => { onOpenOptions?: () => void } {
  const navigate = useNavigate();
  const pathOf = usePluginOptionPaths(market);
  return useCallback(
    (pkg, machineId) => {
      const path = pkg === undefined ? null : pathOf(pkg, machineId);
      return path === null
        ? {}
        : { onOpenOptions: () => void navigate(path, { state: FROM_MARKET }) };
    },
    [navigate, pathOf],
  );
}
