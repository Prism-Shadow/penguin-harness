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
 * - Esc leaves Settings for the address it was opened from (escape-leaves.ts).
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
  SearchInput,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useSidebar,
} from "@prismshadow/penguin-kit";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import {
  NEW_SETTINGS,
  S,
  categoryVisible,
  hasMoved,
  isSettingsCategory,
  newPlace,
  pageOfPart,
  parseSettingsPath,
  resolveSettingsCategory,
  settingsPath,
  settingsRequestPath,
  settingsTargetFor,
  useAuth,
  useEscapeLeaves,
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
import { useSettingsSearchField } from "./settings-search-field";
import { CategoryBody, fillsPane } from "./settings-pages";
import { useSettingsPlace } from "./settings-scroll";
import { useContributionsSettled } from "./contributions-settled";

/**
 * The page's scroller, between the bar and what a page keeps under it: rows dissolve at both edges
 * rather than being cut there, and one the keyboard moves to stops clear of the fade.
 */
const PAGE_EDGES = "scroll-fade-y scroll-py-10 [--scroll-fade-size:--spacing(8)]";

/** Whether a contribution could still bring `raw` to this viewer (Backup & move, a member's Plugins). */
function broughtByContribution(raw: string, model: SettingsModel): boolean {
  return (
    isSettingsCategory(raw) &&
    categoryVisible(raw, model.viewer, { categories: new Set([raw]), personalPluginParts: true })
  );
}

/** Where a contributed page stands on the page it joins: `category`, or the one that has its parts now. */
function partPath(category: SettingsCategoryKey, key: string): string {
  const page = NEW_SETTINGS ? (pageOfPart(category, key) as SettingsCategoryKey) : category;
  return settingsPath({ category: page, anchor: key });
}

/**
 * Where an address of the old pages leads now; null for one that has not moved, and "wait" where
 * its row may be a contributed page's and those are not known yet: such a row stays in Settings
 * when its old page has left.
 */
function movedOn(
  { category, sub }: { category: string | null; sub: readonly string[] },
  hash: string,
  query: URLSearchParams,
  model: SettingsModel,
  settled: boolean,
): string | null {
  if (!NEW_SETTINGS || !isSettingsCategory(category)) return null;
  const anchor = hash.slice(1);
  const at = { category, sub, ...(anchor === "" ? {} : { anchor }) };
  if (!hasMoved(at)) return null;
  const leaves = anchor !== "" && sub.length === 0 && "outside" in newPlace(at);
  const part =
    leaves &&
    model.contributed.some(({ data }) => data.key === anchor && data.category === category);
  if (leaves && !part && !settled) return "wait";
  const to = new URL(part ? partPath(category, anchor) : settingsPath(at), location.origin);
  for (const [name, value] of query) to.searchParams.append(name, value);
  return `${to.pathname}${to.search}${to.hash}`;
}

/** Where a contributed page's key lands, once the contributions are known; null for none. */
function contributedPlace(key: string, model: SettingsModel): string | null {
  const section = model.contributed.find((s) => s.data.key === key);
  if (section === undefined) return null;
  const { category, group, plugin } = section.data;
  if (category !== undefined && isSettingsCategory(category)) {
    return partPath(category, key);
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
  const moved = parsed === null ? null : movedOn(parsed, location.hash, query, model, settled);
  const category =
    parsed?.category === null || parsed === null || moved !== null
      ? null
      : NEW_SETTINGS && parsed.category === "plugins"
        ? "plugins"
        : resolveSettingsCategory(parsed.category, model.categories);

  useEffect(() => {
    // A plugin's own page has no row in the sidebar: Settings does not open on it by itself.
    if (category !== null && model.categories.includes(category)) {
      rememberSettingsCategory(category);
    }
  }, [category, model.categories]);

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
  // An address of the old pages (a link, a bookmark, the history): where its setting is now.
  if (moved === "wait") return null;
  if (moved !== null) return <Navigate replace to={moved} />;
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
  useEscapeLeaves(useLeaveSettings());
  const search = useSettingsSearchField();
  return (
    <PageFrame
      className="bg-surface/40"
      contentClassName="max-w-2xl gap-3"
      data-settings-page="index"
    >
      <h1 className="px-4 text-xl font-semibold">{S.settingsPage.title}</h1>
      <SearchInput {...search.field} />
      <div className="px-2">{search.results ?? <SettingsNavList current={null} touch />}</div>
    </PageFrame>
  );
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
  const { canBack, canForward } = useSettingsHistory();
  const root = useSettingsPlace();
  /** The bar's room for a sub-page's trail, which the page fills (settings-trail.tsx). */
  const [trail, setTrail] = useState<HTMLElement | null>(null);
  /** The bar's other end, for what acts on the whole page. */
  const [actions, setActions] = useState<HTMLElement | null>(null);
  /** The room under the page's scroller (`SettingsPageProps.foot`). */
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  useEscapeLeaves(useLeaveSettings());

  // A page's link to another Settings page (a sandbox backend's line to its plugin's page) goes
  // through the router like any other, so it is guarded and has a history entry.
  const navigation = useMemo<SettingsNavigation>(
    () => ({
      open: (key) => void navigate(settingsRequestPath(key)),
      has: (key) => {
        const target = settingsTargetFor(key);
        if (target === null) return model.contributed.some((s) => s.data.key === key);
        if (!NEW_SETTINGS) return model.categories.includes(target.category);
        const place = newPlace(target);
        return (
          "outside" in place ||
          place.category === "plugins" ||
          model.categories.includes(place.category)
        );
      },
      trail: { category, slot: trail },
      actions,
      foot,
    }),
    [navigate, model, category, trail, actions, foot],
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
          card carries the tone (module.ts, `recessed`), over a wallpaper too; this one is for a
          phone, which has no card. */}
      <div
        data-page-top=""
        className="flex h-full min-h-0 flex-col max-md:bg-surface/40"
        data-settings-page={category}
      >
        {/* The window's top row over the page: back and forward through the history. In the
            desktop window the row has its own (WindowNav) from a tablet's width up, and this end
            of it only drags. */}
        <div
          data-top-row="blank"
          className="group/bar @container/bar flex h-(--pane-header-height) shrink-0 items-center gap-2 px-3 md:px-4"
        >
          <ButtonGroup
            aria-label={S.settingsPage.title}
            className="md:[[data-window-controls]_&]:hidden"
          >
            {historyButton("back")}
            {historyButton("forward")}
          </ButtonGroup>
          <div ref={setTrail} data-fold-title="" className="min-w-0 empty:hidden" />
          <div ref={setActions} data-page-actions="" className="ms-auto shrink-0 empty:hidden" />
        </div>
        {fillsPane(category, sub) ? (
          <PageFrame
            ref={root}
            className="overflow-y-hidden"
            contentClassName="h-full max-w-[768px] gap-4 pt-2 pb-4 md:pt-6"
          >
            <CategoryBody category={category} sub={sub} machine={machine} model={model} />
          </PageFrame>
        ) : (
          <PageFrame
            ref={root}
            className={PAGE_EDGES}
            contentClassName="max-w-[768px] gap-6 pt-2 pb-10 md:pt-6"
          >
            <CategoryBody category={category} sub={sub} machine={machine} model={model} />
          </PageFrame>
        )}
        {/* A frame too, so what is in it keeps the page's column, its scrollbar's room included. */}
        <PageFrame
          data-slot="settings-foot"
          className="h-auto flex-none has-[>*>:empty]:hidden"
          contentClassName="max-w-[768px] pt-0 pb-4"
        >
          <div ref={setFoot} />
        </PageFrame>
      </div>
    </SettingsNavigationProvider>
  );
}
