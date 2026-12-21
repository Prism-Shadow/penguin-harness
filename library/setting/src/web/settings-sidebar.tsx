/**
 * The app's sidebar while Settings is open (lib/route-sidebar.tsx swaps it in): macOS System
 * Settings' list. On top, Back to where Settings was opened from and the search field; then the
 * account row (avatar, nickname, "Account"); then this viewer's categories in runs separated by
 * whitespace and no heading, each a filled pill while it is the page on screen.
 *
 * Folded to the rail it keeps the same places as icons with their names as tooltips. On a phone
 * the column is the sheet's, closing as a row is followed.
 */
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  SidebarContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  SearchInput,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { ChevronLeftIcon } from "lucide-react";
import {
  S,
  parseSettingsPath,
  settingsPath,
  useAuth,
  type SettingsCategoryKey,
  type SidebarColumnProps,
  type SidebarRailProps,
} from "@prismshadow/penguin-web/internal";
import { PageIconMark } from "./settings-kit";
import { useSettingsModel } from "./settings-model";
import { settingsReturnPath } from "./settings-runtime";
import { searchSettings } from "./settings-search";

/** A category's name, in the interface's language. */
export function categoryTitle(category: SettingsCategoryKey): string {
  return S.settingsPage.categories[category].title;
}

/** The category on screen, or null (`/settings` alone, or not Settings). */
export function useCurrentCategory(): string | null {
  const { pathname } = useLocation();
  return parseSettingsPath(pathname)?.category ?? null;
}

/** The signed-in account's picture, else the person glyph on its disc. */
export function AccountPicture({
  size,
  className,
}: {
  size: "sm" | "default" | "lg";
  className?: string;
}) {
  const { user } = useAuth();
  return (
    <Avatar size={size} aria-hidden {...(className !== undefined ? { className } : {})}>
      {user?.avatar !== undefined && <AvatarImage src={user.avatar} alt="" />}
      <AvatarFallback />
    </Avatar>
  );
}

/** Leaves Settings for the address it was opened from (Esc does the same). */
export function useLeaveSettings(): () => void {
  const navigate = useNavigate();
  return () => void navigate(settingsReturnPath());
}

/** The categories as the column lists them: the account row, then the runs. */
export function SettingsNavList({
  current,
  onNavigate,
}: {
  current: string | null;
  onNavigate?: () => void;
}) {
  const { user } = useAuth();
  const { runs } = useSettingsModel();
  const name = user?.displayName ?? user?.userId ?? "";
  const row = (category: SettingsCategoryKey, children: ReactNode, size?: "lg") => (
    <SidebarMenuItem key={category}>
      <SidebarMenuButton
        variant="filled"
        {...(size !== undefined ? { size } : {})}
        isActive={current === category}
        aria-current={current === category ? "page" : undefined}
        render={<Link to={settingsPath({ category })} onClick={onNavigate} />}
      >
        {children}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
  // One list, so the current row's pill is one fill that slides between rows; the runs are
  // separated by whitespace, with no heading.
  return (
    <nav aria-label={S.settingsPage.nav} className="px-2">
      <SidebarMenu indicator>
        {runs.flatMap((run, i) => [
          ...(i > 0 ? [<li key={`gap-${i}`} role="none" aria-hidden className="h-3" />] : []),
          ...run.map((category) =>
            category === "account" && i === 0
              ? row(
                  category,
                  <>
                    <AccountPicture size="default" />
                    <span className="grid min-w-0 flex-1 leading-tight">
                      <span className="truncate font-medium">{name}</span>
                      <span className="truncate text-xs opacity-80">{S.settingsPage.account}</span>
                    </span>
                  </>,
                  "lg",
                )
              : row(
                  category,
                  <>
                    <PageIconMark name={category} ink={current === category} />
                    <span>{categoryTitle(category)}</span>
                  </>,
                ),
          ),
        ])}
      </SidebarMenu>
    </nav>
  );
}

/**
 * What the search field names: the matching rows, best first, each with the category it is in;
 * choosing one opens its page at the row. Arrow down from the field moves into the list.
 */
function SearchResults({
  query,
  onNavigate,
  listRef,
}: {
  query: string;
  onNavigate?: () => void;
  listRef: React.RefObject<HTMLUListElement | null>;
}) {
  const model = useSettingsModel();
  const results = useMemo(
    () =>
      searchSettings(
        query,
        { viewer: model.viewer, categories: model.categories },
        undefined,
        settingsReturnPath(),
      ),
    [query, model],
  );
  if (results.length === 0) {
    return (
      <p role="status" className="px-2 py-3 text-sm text-muted-foreground break-keep">
        {S.settingsPage.noResults(query.trim())}
      </p>
    );
  }
  return (
    <nav aria-label={S.settingsPage.searchResults}>
      <SidebarMenu
        ref={listRef}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          const links = [...(listRef.current?.querySelectorAll<HTMLElement>("a") ?? [])];
          const at = links.indexOf(document.activeElement as HTMLElement);
          const next = links[at + (event.key === "ArrowDown" ? 1 : -1)];
          if (next !== undefined) {
            event.preventDefault();
            next.focus();
          }
        }}
      >
        {results.map((result) => (
          <SidebarMenuItem key={result.row.id}>
            <SidebarMenuButton size="lg" render={<Link to={result.to} onClick={onNavigate} />}>
              {result.row.outside === undefined ? (
                <PageIconMark name={result.row.category} />
              ) : (
                <PageIconMark name="appWindow" />
              )}
              <span className="grid min-w-0 flex-1 leading-tight">
                <span className="truncate">{result.label}</span>
                <span className="truncate text-xs text-muted-foreground">{result.where}</span>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </nav>
  );
}

export function SettingsSidebarColumn({ onNavigate, onCollapse }: SidebarColumnProps) {
  const current = useCurrentCategory();
  const leave = useLeaveSettings();
  const navigate = useNavigate();
  const model = useSettingsModel();
  const [query, setQuery] = useState("");
  const listRef = useRef<HTMLUListElement | null>(null);
  const searching = query.trim() !== "";
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <SidebarHeader className="gap-2">
        <div className="flex min-w-0 items-center gap-1">
          {onCollapse !== undefined && <SidebarTrigger />}
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="sm"
                  className="-ms-1 gap-1 px-2"
                  onClick={() => {
                    leave();
                    onNavigate?.();
                  }}
                />
              }
            >
              <ChevronLeftIcon aria-hidden className="rtl:-scale-x-100" />
              {S.settingsPage.exit}
            </TooltipTrigger>
            <TooltipContent side="bottom">{S.settingsPage.exitHint}</TooltipContent>
          </Tooltip>
        </div>
        <SearchInput
          size="sm"
          value={query}
          onValueChange={setQuery}
          placeholder={S.settingsPage.searchPlaceholder}
          aria-label={S.settingsPage.searchLabel}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              listRef.current?.querySelector<HTMLElement>("a")?.focus();
            } else if (event.key === "Enter" && searching) {
              // Enter opens the best result.
              const best = searchSettings(
                query,
                { viewer: model.viewer, categories: model.categories },
                undefined,
                settingsReturnPath(),
              )[0];
              if (best !== undefined) {
                event.preventDefault();
                void navigate(best.to);
                onNavigate?.();
              }
            }
          }}
        />
      </SidebarHeader>
      <SidebarContent className="px-2 pb-3">
        {searching ? (
          <SearchResults
            query={query}
            listRef={listRef}
            {...(onNavigate !== undefined ? { onNavigate } : {})}
          />
        ) : (
          <SettingsNavList
            current={current}
            {...(onNavigate !== undefined ? { onNavigate } : {})}
          />
        )}
      </SidebarContent>
    </div>
  );
}

/** Folded: Back, then each category as its icon, the account as its picture. */
export function SettingsSidebarRail({ onExpand }: SidebarRailProps) {
  const current = useCurrentCategory();
  const leave = useLeaveSettings();
  const { runs } = useSettingsModel();
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <SidebarHeader className="items-center gap-1">
        {onExpand !== undefined && <SidebarTrigger />}
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              className="justify-center"
              tooltip={S.settingsPage.exitHint}
              aria-label={S.settingsPage.exit}
              onClick={leave}
            >
              <ChevronLeftIcon aria-hidden />
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label={S.settingsPage.nav} className="px-2">
          <SidebarMenu indicator>
            {runs.flatMap((run, i) => [
              ...(i > 0 ? [<li key={`gap-${i}`} role="none" aria-hidden className="h-2" />] : []),
              ...run.map((category) => (
                <SidebarMenuItem key={category}>
                  <SidebarMenuButton
                    variant="filled"
                    className="justify-center"
                    isActive={current === category}
                    aria-current={current === category ? "page" : undefined}
                    tooltip={categoryTitle(category)}
                    aria-label={categoryTitle(category)}
                    render={<Link to={settingsPath({ category })} />}
                  >
                    {category === "account" ? (
                      <AccountPicture size="sm" />
                    ) : (
                      <PageIconMark name={category} ink={current === category} />
                    )}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )),
            ])}
          </SidebarMenu>
        </nav>
      </SidebarContent>
    </div>
  );
}
