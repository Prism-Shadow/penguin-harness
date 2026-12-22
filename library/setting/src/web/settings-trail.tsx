/**
 * Where a sub-page is, in the pane's top bar: its category, a link back to it, and its own name.
 * The sub-page's top (settings-heroes.tsx) says its name, which only the page knows (a plugin's
 * comes with the plugin library), and it is drawn in the bar the route keeps for it; so the page's
 * own top is the same height on every page, with or without a trail.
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
import { S, settingsPath } from "@prismshadow/penguin-web/internal";
import { useSettingsNavigation } from "./settings-navigation";

/** The trail of the sub-page named `title`; nothing outside the Settings route. */
export function SettingsTrail({ title }: { title: ReactNode }) {
  const at = useSettingsNavigation()?.trail;
  if (at === undefined || at.slot === null) return null;
  return createPortal(
    <Breadcrumb>
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink render={<Link to={settingsPath({ category: at.category })} />}>
            {S.settingsPage.categories[at.category].title}
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbPage>{title}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>,
    at.slot,
  );
}
