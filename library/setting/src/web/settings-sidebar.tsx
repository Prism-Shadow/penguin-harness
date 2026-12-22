/**
 * The app's sidebar while Settings is open (lib/route-sidebar.tsx swaps it in). On top, "Back to
 * app" (to where Settings was opened from) and the search field; then this viewer's categories in
 * groups under small muted headings (Account, App, Administration, Extensions & developer; About's
 * one row has none), each a compact row of a line icon and its name. The page on screen takes the
 * soft fill, one pill that slides between rows; its label and icon keep the row's ink.
 *
 * Folded to the rail it keeps the same places as icons with their names as tooltips. On a phone
 * the column is the sheet's, closing as a row is followed.
 */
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
  SidebarMenuItem,
  SidebarTrigger,
  SearchInput,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { ArrowLeftIcon } from "kubai-icons-react/line";
import {
  ControlIcon,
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
import { useSettingsSearchField } from "./settings-search-field";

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
  const { groups } = useSettingsModel();
  // One list, so the current row's fill is one pill that slides between rows, groups included.
  // Rows are the reference's density: about 30px a row, no gap between them.
  return (
    <nav aria-label={S.settingsPage.nav}>
      <SidebarMenu indicator className="gap-0">
        {groups.flatMap((group, i) => [
          group.key === "about" ? (
            <li key="gap-about" role="none" aria-hidden className="h-3" />
          ) : (
            <li key={`group-${group.key}`} role="none" className={i > 0 ? "pt-3" : undefined}>
              {/* The heading's ink keeps 4.5:1 on every pack's sidebar, Frost's material included:
                  the kit's 70% falls short in Doodle and over a dark wallpaper. */}
              <SidebarGroupLabel
                id={`settings-group-${group.key}`}
                render={<h2 />}
                className="h-7 text-sidebar-foreground/85"
              >
                {S.settingsPage.groups[group.key]}
              </SidebarGroupLabel>
            </li>
          ),
          ...group.categories.map((category) => (
            <SidebarMenuItem key={category}>
              <SidebarMenuButton
                variant="filled"
                className={touch ? "h-11 text-base" : "h-7"}
                isActive={current === category}
                aria-current={current === category ? "page" : undefined}
                {...(group.key === "about"
                  ? {}
                  : { "aria-describedby": `settings-group-${group.key}` })}
                render={<Link to={settingsPath({ category })} onClick={onNavigate} />}
              >
                <PageIconMark name={category} line />
                <span>{categoryTitle(category)}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )),
        ])}
      </SidebarMenu>
    </nav>
  );
}

export function SettingsSidebarColumn({ onNavigate, onCollapse }: SidebarColumnProps) {
  const current = useCurrentCategory();
  const leave = useLeaveSettings();
  const search = useSettingsSearchField(onNavigate);
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <SidebarHeader className="gap-2">
        <div className="flex min-w-0 items-center gap-1">
          {onCollapse !== undefined && <SidebarTrigger />}
          <SidebarMenu className="min-w-0 flex-1">
            <SidebarMenuItem>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <SidebarMenuButton
                      onClick={() => {
                        leave();
                        onNavigate?.();
                      }}
                    />
                  }
                >
                  <span className="flex rtl:-scale-x-100">
                    <ControlIcon icon={ArrowLeftIcon} />
                  </span>
                  <span>{S.settingsPage.exit}</span>
                </TooltipTrigger>
                {/* Beside the sidebar: under the button it would stand on the search field. */}
                <TooltipContent side="right">{S.settingsPage.exitHint}</TooltipContent>
              </Tooltip>
            </SidebarMenuItem>
          </SidebarMenu>
        </div>
        <SearchInput size="sm" {...search.field} />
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

/** Folded: Back, then each category as its icon, the account as its picture. */
export function SettingsSidebarRail({ onExpand }: SidebarRailProps) {
  const current = useCurrentCategory();
  const leave = useLeaveSettings();
  const { groups } = useSettingsModel();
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
              <span className="flex rtl:-scale-x-100">
                <ControlIcon icon={ArrowLeftIcon} />
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label={S.settingsPage.nav} className="px-2">
          <SidebarMenu indicator>
            {groups.flatMap((group, i) => [
              ...(i > 0 ? [<li key={`gap-${i}`} role="none" aria-hidden className="h-2" />] : []),
              ...group.categories.map((category) => (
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
                    <PageIconMark name={category} line />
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
