/**
 * Where a sub-page is, in the pane's top bar: its category, a link back to it, and its own name.
 * The sub-page's top (settings-heroes.tsx) says its name, which only the page knows (a plugin's
 * comes with the plugin library), and it is drawn in the bar the route keeps for it; so the page's
 * own top is the same height on every page, with or without a trail.
 *
 * What acts on a whole page (Appearance's way back) stands at the other end of that bar.
 */
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@prismshadow/penguin-kit";
import { S, settingsPath, useAuth } from "@prismshadow/penguin-web/internal";
import { pageTitle } from "./page-title";
import { useSettingsNavigation } from "./settings-navigation";

/**
 * On a phone the page's actions take the room of its name, which its top says anyway; the mark
 * before the name goes with it.
 */
const UNDER_ACTIONS = "group-has-[[data-page-actions]:not(:empty)]/bar:@max-[28rem]/bar:hidden";

/** The trail of the sub-page named `title`; nothing outside the Settings route. */
export function SettingsTrail({ title }: { title: ReactNode }) {
  const at = useSettingsNavigation()?.trail;
  const isAdmin = useAuth().user?.isAdmin === true;
  if (at === undefined || at.slot === null) return null;
  return createPortal(
    // Beside actions in the narrowest bar nothing of it fits whole: the arrows lead back.
    <Breadcrumb className="group-has-[[data-page-actions]:not(:empty)]/bar:@max-[17rem]/bar:hidden">
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink render={<Link to={settingsPath({ category: at.category })} />}>
            {pageTitle(S, at.category, isAdmin)}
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
