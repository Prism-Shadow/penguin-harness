/**
 * Settings as a page of the app (`/settings/<category>[/<sub-page>…][#<row>]`), drawn in the
 * window's content area while the sidebar lists the categories (settings-sidebar.tsx). The address
 * is the whole state: back and forward walk it, a link opens it, and a search result or an old
 * page key lands on a row by its hash, which scrolls into view and is lit for a moment.
 *
 * - `/settings` alone opens the last category of this visit, else the first; on a phone, where
 *   the sidebar is a sheet, it is the category list itself.
 * - `?section=<key>` is a page only the contributions can place (a plugin's page): it is resolved
 *   here, where they are known, and replaced by its place.
 * - A category this viewer does not have resolves like an unknown one, to their first.
 * - Esc leaves Settings for the address it was opened from, unless something above the page
 *   (a dialog, a menu, a field) takes the key.
 *
 * Every way off a page with unsaved edits — a category, a search result, back and forward,
 * leaving — is a route change, which the app's NavigationGuard asks about first.
 */
import { useEffect, useMemo, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import {
  Button,
  ButtonGroup,
  PageFrame,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useSidebar,
} from "@prismshadow/penguin-kit";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { hasEscLayers } from "@prismshadow/penguin-ui";
import {
  S,
  categoryVisible,
  isSettingsCategory,
  parseSettingsPath,
  resolveSettingsCategory,
  runningModulesKnown,
  settingsPath,
  settingsRequestPath,
  settingsTargetFor,
  useAuth,
  type SettingsCategoryKey,
} from "@prismshadow/penguin-web/internal";
import { SettingsNavigationProvider, type SettingsNavigation } from "./settings-navigation";
import { useSettingsModel, type SettingsModel } from "./settings-model";
import {
  lastSettingsCategory,
  rememberSettingsCategory,
  useSettingsHistory,
} from "./settings-runtime";
import { SettingsNavList, useLeaveSettings } from "./settings-sidebar";
import { CategoryBody, fillsPane } from "./settings-pages";
import { useSettingsAnchor } from "./settings-anchor";

/** How long a category a contribution brings (Backup & move) waits for the running list. */
const CONTRIBUTIONS_WAIT_MS = 4000;

/**
 * Whether the contributions are known: the server's running list (or the last one seen) is in,
 * or it has been long enough that an answer without one (an older server) is not coming.
 */
function useContributionsSettled(): boolean {
  const [waited, setWaited] = useState(false);
  const known = runningModulesKnown();
  useEffect(() => {
    if (known) return;
    const timer = window.setTimeout(() => setWaited(true), CONTRIBUTIONS_WAIT_MS);
    return () => clearTimeout(timer);
  }, [known]);
  return known || waited;
}

/** Whether a contribution could still bring `raw` to this viewer (Backup & move, a member's Plugins). */
function broughtByContribution(raw: string, model: SettingsModel): boolean {
  return (
    isSettingsCategory(raw) &&
    categoryVisible(raw, model.viewer, { categories: new Set([raw]), personalPluginParts: true })
  );
}

/** Where a contributed page's key lands, once the contributions are known; null for none. */
function contributedPlace(key: string, model: SettingsModel): string | null {
  const section = model.contributed.find((s) => s.data.key === key);
  if (section === undefined) return null;
  const { category, group, plugin } = section.data;
  if (category !== undefined && isSettingsCategory(category)) {
    return settingsPath({ category, anchor: key });
  }
  if (group === "plugin" && plugin !== undefined) {
    return settingsPath({ category: "plugins", sub: [plugin], anchor: key });
  }
  return settingsPath({ category: "plugins", sub: [key] });
}

export function SettingsRoutePage() {
  const location = useLocation();
  const { user } = useAuth();
  const model = useSettingsModel();
  const settled = useContributionsSettled();
  const { isMobile } = useSidebar();
  const parsed = parseSettingsPath(location.pathname);
  const query = new URLSearchParams(location.search);
  const section = query.get("section");
  const machine = query.get("machine");
  const category =
    parsed?.category === null || parsed === null
      ? null
      : resolveSettingsCategory(parsed.category, model.categories);

  useEffect(() => {
    if (category !== null) rememberSettingsCategory(category);
  }, [category]);

  // Who is looking decides which categories exist: resolve nothing until that is known, or a deep
  // link to an admin's page would be sent to a member's first while the session loads.
  if (parsed === null || user === undefined || user === null) return null;
  if (section !== null) {
    query.delete("section");
    const rest = query.toString();
    const place =
      contributedPlace(section, model) ?? settingsPath({ category: model.categories[0]! });
    const [path, hash = ""] = place.split("#");
    const to = `${path}${rest === "" ? "" : `?${rest}`}${hash !== "" ? `#${hash}` : location.hash}`;
    return <Navigate replace to={to} />;
  }
  if (category === null) {
    if (isMobile) return <SettingsIndex />;
    const last = lastSettingsCategory();
    const first = resolveSettingsCategory(last, model.categories);
    return <Navigate replace to={`${settingsPath({ category: first })}${location.search}`} />;
  }
  // An unknown or forbidden category: the viewer's first, as if they had asked for nothing. A
  // category a contribution brings (Backup & move) is not known to be missing until the running
  // list is in: a direct visit or a reload waits for it rather than landing on Account.
  if (category !== parsed.category) {
    if (!settled && broughtByContribution(parsed.category ?? "", model)) return null;
    return <Navigate replace to={settingsPath({ category })} />;
  }
  return <SettingsFrame model={model} category={category} sub={parsed.sub} machine={machine} />;
}

/** The category list as a page of its own: a phone's `/settings`. */
function SettingsIndex() {
  useEscapeLeaves();
  return (
    <PageFrame contentClassName="max-w-2xl" data-settings-page="index">
      <h1 className="sr-only">{S.settingsPage.title}</h1>
      <div className="px-2">
        <SettingsNavList current={null} />
      </div>
    </PageFrame>
  );
}

/** Whether a key press belongs to something above the page: a dialog, a menu, a field. */
function takenAbove(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || hasEscLayers()) return true;
  const target = event.target;
  if (!(target instanceof Element)) return false;
  return (
    target.closest(
      'input, textarea, select, [contenteditable="true"], [role=dialog], [role=alertdialog], [role=menu], [role=listbox], [data-slot$="-content"]',
    ) !== null
  );
}

/** Esc leaves Settings, on the category list and on every page, unless something above takes it. */
function useEscapeLeaves(): void {
  const leave = useLeaveSettings();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || takenAbove(event)) return;
      event.preventDefault();
      leave();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [leave]);
}

function SettingsFrame({
  model,
  category,
  sub,
  machine,
}: {
  model: SettingsModel;
  category: SettingsCategoryKey;
  sub: readonly string[];
  machine: string | null;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const { canBack, canForward } = useSettingsHistory();
  const root = useSettingsAnchor(location.hash.slice(1), location.key);
  useEscapeLeaves();

  // A page's link to another Settings page (a sandbox backend's line to its plugin's page) goes
  // through the router like any other, so it is guarded and has a history entry.
  const navigation = useMemo<SettingsNavigation>(
    () => ({
      open: (key) => void navigate(settingsRequestPath(key)),
      has: (key) => {
        const target = settingsTargetFor(key);
        return target === null
          ? model.contributed.some((s) => s.data.key === key)
          : model.categories.includes(target.category);
      },
    }),
    [navigate, model],
  );

  const historyButton = (direction: "back" | "forward") => {
    const back = direction === "back";
    const label = back ? S.settingsPage.back : S.settingsPage.forward;
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={label}
              disabled={back ? !canBack : !canForward}
              onClick={() => void navigate(back ? -1 : 1)}
            />
          }
        >
          {back ? (
            <ChevronLeftIcon className="rtl:-scale-x-100" />
          ) : (
            <ChevronRightIcon className="rtl:-scale-x-100" />
          )}
        </TooltipTrigger>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
    );
  };

  return (
    <SettingsNavigationProvider value={navigation}>
      {/* The page leans 40% toward the recessed plane (surface), about 251 under 255 cards in
          light, as the reference, so a card lifts off it by more than its ring; in dark the
          recessed plane is darker still, so the cards stand further above it. The shell's content
          card carries the tone (module.ts, `recessed`); this one is for a phone and a wallpaper,
          which have no card. */}
      <div
        data-page-top=""
        className="flex h-full min-h-0 flex-col max-md:bg-surface/40 [[data-wallpaper]_&]:bg-surface/40"
        data-settings-page={category}
      >
        {/* The window's top row over the page: back and forward through the history. In the
            desktop window the row has its own (WindowNav) from a tablet's width up, and this end
            of it only drags. */}
        <div
          data-top-row="blank"
          className="flex h-(--pane-header-height) shrink-0 items-center gap-2 px-3 md:px-4"
        >
          <ButtonGroup
            aria-label={S.settingsPage.title}
            className="md:[[data-window-controls]_&]:hidden"
          >
            {historyButton("back")}
            {historyButton("forward")}
          </ButtonGroup>
        </div>
        {fillsPane(category, sub) ? (
          <div
            ref={root}
            data-fold-column=""
            className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-4 px-4 pb-4 md:px-6 md:pt-6"
          >
            <CategoryBody category={category} sub={sub} machine={machine} model={model} />
          </div>
        ) : (
          <PageFrame ref={root} contentClassName="max-w-3xl gap-6 pt-2 pb-10 md:pt-6">
            <CategoryBody category={category} sub={sub} machine={machine} model={model} />
          </PageFrame>
        )}
      </div>
    </SettingsNavigationProvider>
  );
}
