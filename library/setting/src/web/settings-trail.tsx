/**
 * Where a sub-page is, in the pane's top bar: its category, a link back to it, and its own name.
 * The sub-page's top (settings-heroes.tsx) says its name, which only the page knows (a plugin's
 * comes with the plugin library), and it is drawn in the bar the route keeps for it; so the page's
 * own top is the same height on every page, with or without a trail. A plugin's options that the
 * plugin market opened lead back to the market instead, as it was left; in the new Settings every
 * plugin's do, which has no page of its own for the plugins.
 *
 * What acts on a whole page (Appearance's way back) stands at the other end of that bar.
 */
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "react-router";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@prismshadow/penguin-kit";
import { NEW_SETTINGS, S, settingsPath, useAuth } from "@prismshadow/penguin-web/internal";
import { pageTitle } from "./page-title";
import { useSettingsNavigation } from "./settings-navigation";
import { settingsVisit } from "./settings-visit";

/**
 * On a phone the page's actions take the room of its name, which its top says anyway; the mark
 * before the name goes with it.
 */
const UNDER_ACTIONS = "group-has-[[data-page-actions]:not(:empty)]/bar:@max-[28rem]/bar:hidden";

/** The history state of a plugin's options opened from the plugin market. */
export const FROM_MARKET = { fromMarket: true } as const;
const MARKET = "/plugins";

/** The market as it was left (its detail still open), for a page it opened or holds; else null. */
function useMarketPlace(category: string | undefined): string | null {
  const { state } = useLocation();
  const opened = (state as Partial<typeof FROM_MARKET> | null)?.fromMarket === true;
  if (!opened && !(NEW_SETTINGS && category === "plugins")) return null;
  const left = settingsVisit.returnPath();
  return left === MARKET || left.startsWith(`${MARKET}?`) ? left : MARKET;
}

/** The trail of the sub-page named `title`; nothing outside the Settings route. */
export function SettingsTrail({ title }: { title: ReactNode }) {
  const at = useSettingsNavigation()?.trail;
  const isAdmin = useAuth().user?.isAdmin === true;
  const market = useMarketPlace(at?.category);
  if (at === undefined || at.slot === null) return null;
  return createPortal(
    // Beside actions in the narrowest bar nothing of it fits whole: the arrows lead back.
    <Breadcrumb className="group-has-[[data-page-actions]:not(:empty)]/bar:@max-[17rem]/bar:hidden">
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink render={<Link to={market ?? settingsPath({ category: at.category })} />}>
            {market === null ? pageTitle(S, at.category, isAdmin) : S.nav.plugins}
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator className={UNDER_ACTIONS} />
        <BreadcrumbItem className={UNDER_ACTIONS}>
          <BreadcrumbPage>{title}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>,
    at.slot,
  );
}

/** Actions on the whole page, at the end of the pane's top bar; nothing outside the Settings route. */
export function SettingsActions({ children }: { children: ReactNode }) {
  const slot = useSettingsNavigation()?.actions ?? null;
  return slot === null ? null : createPortal(children, slot);
}
