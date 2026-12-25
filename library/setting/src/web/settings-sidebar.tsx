/**
 * The app's sidebar while Settings is open (lib/route-sidebar.tsx swaps it in). On top, "Back to
 * app" (to where Settings was opened from) and the search field; then this viewer's categories in
 * groups under small muted headings (Account, App, Administration, Extensions & developer; About's
 * one row has none), each a compact row of a line icon and its name. The page on screen takes the
 * soft fill, one pill that slides between rows; its label and icon keep the row's ink.
 *
 * It is one column open and folded, as the app's own is (fold-row.tsx): folded, every row is its icon
 * in the same place with its name as the hint, a group's heading keeps its room, and the search
 * field is its icon, which opens the sidebar with the field focused. On a phone the column is the
 * sheet's, closing as a row is followed.
 */
import { useRef, type ComponentProps } from "react";
import { flushSync } from "react-dom";
import { Link, useLocation, useNavigate } from "react-router";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  SidebarContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuIcon,
  SidebarMenuItem,
  SidebarOpenOnly,
  SearchInput,
  useSidebar,
} from "@prismshadow/penguin-kit";
import { ArrowLeftIcon, SearchIcon } from "kubai-icons-react/line";
import {
  ControlIcon,
  S,
  parseSettingsPath,
  settingsPath,
  useAuth,
  useSidebarFolded,
  type SettingsCategoryKey,
  type SidebarColumnProps,
} from "@prismshadow/penguin-web/internal";
import { PageIconMark } from "./settings-kit";
import { pageTitle } from "./page-title";
import { useSettingsModel } from "./settings-model";
import { settingsReturnPath } from "./settings-runtime";
import { useSettingsSearchField } from "./settings-search-field";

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

/** The categories as the column lists them: the groups, each under its heading. */
export function SettingsNavList({
  current,
  onNavigate,
  touch = false,
}: {
  current: string | null;
  onNavigate?: () => void;
  /** The list is a page of its own on a phone: rows a finger can hit. */
  touch?: boolean;
}) {
  const { groups, viewer } = useSettingsModel();
  const headings: Partial<Record<string, string>> = S.settingsPage.groups;
  const titleOf = (category: SettingsCategoryKey) => pageTitle(S, category, viewer.isAdmin);
  // One list, so the current row's fill is one pill that slides between rows, groups included.
  // Rows are the app column's own, so the density is the reference's: about 30px from row to row.
  return (
    <nav aria-label={S.settingsPage.nav}>
      <SidebarMenu indicator>
        {groups.flatMap((group, i) => [
          headings[group.key] === undefined ? (
            <li key={`gap-${group.key}`} role="none" aria-hidden className="h-3" />
          ) : (
            <li key={`group-${group.key}`} className={i > 0 ? "pt-3" : undefined}>
              {/* The heading's ink keeps 4.5:1 on every pack's sidebar, Frost's material included:
                  the kit's 70% falls short in Doodle and over a dark wallpaper. */}
              <SidebarOpenOnly
                render={
                  <SidebarGroupLabel
                    id={`settings-group-${group.key}`}
                    render={<h2 />}
                    className="h-7 text-sidebar-foreground/85"
                  />
                }
              >
                {headings[group.key]}
              </SidebarOpenOnly>
            </li>
          ),
          ...group.categories.map((category) => (
            <SidebarMenuItem key={category}>
              <SidebarMenuButton
                icon={<PageIconMark name={category} line />}
                variant="filled"
                size="compact"
                className={touch ? "h-11 text-base" : undefined}
                tooltip={titleOf(category)}
                isActive={current === category}
                aria-current={current === category ? "page" : undefined}
                {...(headings[group.key] === undefined
                  ? {}
                  : { "aria-describedby": `settings-group-${group.key}` })}
                render={<Link to={settingsPath({ category })} onClick={onNavigate} />}
              >
                <span>{titleOf(category)}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )),
        ])}
      </SidebarMenu>
    </nav>
  );
}

/**
 * The search field in its row. Folded, the row is the field's icon and nothing of the field can be
 * reached; the icon unfolds the sidebar and puts the caret in the field.
 */
function SearchRow(props: Omit<ComponentProps<typeof SearchInput>, "ref">) {
  const folded = useSidebarFolded();
  const { setOpen } = useSidebar();
  const field = useRef<HTMLInputElement | null>(null);
  return (
    <div className="sidebar-search relative">
      <SidebarOpenOnly>
        <SearchInput ref={field} size="sm" {...props} />
      </SidebarOpenOnly>
      {folded && (
        <SidebarMenuButton
          size="compact"
          className="absolute inset-0"
          aria-label={S.settingsPage.searchLabel}
          tooltip={S.settingsPage.searchLabel}
          onClick={() => {
            flushSync(() => setOpen(true));
            field.current?.focus();
          }}
        />
      )}
      <SidebarMenuIcon className="pointer-events-none absolute start-0 top-0 text-muted-foreground peer-hover/menu-button:text-inherit">
        <ControlIcon icon={SearchIcon} />
      </SidebarMenuIcon>
    </div>
  );
}

export function SettingsSidebarColumn({ onNavigate }: SidebarColumnProps) {
  const current = useCurrentCategory();
  const leave = useLeaveSettings();
  const search = useSettingsSearchField(onNavigate);
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <SidebarHeader className="min-h-0! gap-2 md:pt-0">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              icon={
                <span className="flex rtl:-scale-x-100">
                  <ControlIcon icon={ArrowLeftIcon} />
                </span>
              }
              size="compact"
              tooltip={{ hidden: false, children: S.settingsPage.exitHint }}
              onClick={() => {
                leave();
                onNavigate?.();
              }}
            >
              <span>{S.settingsPage.exit}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <SearchRow {...search.field} />
      </SidebarHeader>
      <SidebarContent className="px-2 pb-3">
        {search.results ?? (
          <SettingsNavList
            current={current}
            {...(onNavigate !== undefined ? { onNavigate } : {})}
          />
        )}
      </SidebarContent>
    </div>
  );
}
