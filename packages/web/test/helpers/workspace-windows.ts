import { createElement as h, type ReactNode } from "react";
import * as dock from "@prismshadow/penguin-library-session/web";
import { PageWorkspace } from "../../src/lib/page-workspace";
import { addedPaletteActions } from "../../src/lib/palette-actions";
import { MainSidebarApps } from "@prismshadow/penguin-library-session/web/session-list/main-sidebar-apps";
import { AppCenterWindows } from "@prismshadow/penguin-library-workbench/web/app-center/app-center-windows";
import { SidebarProvider } from "@prismshadow/penguin-kit";
import { click, entryWords, run } from "./dom";

export function WorkspaceWindows({ children }: { children?: ReactNode }): ReactNode {
  // The Apps group is built of the kit's Sidebar menu parts, which read the sidebar's context.
  return h(
    PageWorkspace,
    { dock },
    h(SidebarProvider, null, h(MainSidebarApps)),
    h(AppCenterWindows),
    children,
  );
}

/**
 * Does what a running app's sidebar row offers under `action`: its own button by that name (the
 * close button), else the entry of that name in its menu.
 */
export async function pageAction(title: string, action: string) {
  const row = [...document.querySelectorAll<HTMLElement>("button[data-app-row]")]
    .find((element) => element.querySelector(".truncate")?.textContent === title)
    ?.closest("li");
  if (!row) throw new Error("No running app named " + title);
  const direct = row.querySelector<HTMLButtonElement>(`button[aria-label="${action}"]`);
  if (direct) {
    await click(direct);
    return;
  }
  const trigger = row.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
  if (!trigger) throw new Error("No menu on the row of " + title);
  await click(trigger);
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (el) => entryWords(el) === action,
  );
  if (!item) throw new Error("No page action named " + action);
  await click(item);
}

/** Leaves full screen with the running app's own palette command; the ball is the page area's. */
export async function leaveFullScreen() {
  const exit = addedPaletteActions().find(({ id }) => id === "exit-full-page");
  if (!exit) throw new Error("No app is in full screen");
  await run(() => exit.run());
}
