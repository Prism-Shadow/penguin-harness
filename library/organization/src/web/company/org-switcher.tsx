/**
 * The organization switcher that stands where the Project switcher stands in development
 * mode. The trigger names the open organization with its status as a text capsule to the right
 * of the name (the name truncates, the capsule never does) and, muted after them, the Project it
 * belongs to; the menu lists every organization the user can reach, grouped by
 * Project with a check mark on the open one (picking one opens its overview), then the two
 * entries that make and shape one — "New organization" (success makes the new organization
 * the shell's current one and lands in its CEO's desk session) and "Organization settings".
 * A kit DropdownMenu whose trigger is the sidebar's first row, as the Project switcher's is, so the
 * two modes read as one shell.
 *
 * Beside it lives what the sidebar shows in place of a channel list while the user has no
 * organization at all — the same create dialog, reached from the slot where the list would be.
 */
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  AppIcon,
  SidebarMenuButton,
  SidebarMenuSkeleton,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { PlusIcon, SettingsIcon } from "lucide-react";
import { BuildingIcon, ChevronsUpDownIcon } from "kubai-icons-react/line";
import {
  S,
  markHueOf,
  projectDisplayName,
  useProject,
  groupOrganizationsByProject,
  orgKey,
  orgPagePath,
  parseOrgKey,
  useSidebarFolded,
} from "@prismshadow/penguin-web/internal";
import { useCompany } from "./company-state";

import {
  CreateOrganizationDialog,
  OrganizationSettingsDialog,
  useOrganizationCreated,
} from "./org-dialogs";
import { OrgStatusPill, orgStatusText } from "./shared";
import { SidebarGlyph } from "./sidebar-glyph";

/** The organization's glyph on its mark: Kubai's building, the sidebar's one icon set. */
const OrgGlyph = () => <SidebarGlyph icon={BuildingIcon} box={14} />;

/**
 * The organization's mark: a building in white on a saturated tile its key picks (the kit's
 * `AppIcon` mark, the tile a third party's app wears), never a letter of its name (an
 * organization has no picture of its own). With no organization open the tile is graphite.
 */
export function OrgMark({ orgKey: key }: { orgKey: string | null }) {
  return (
    <AppIcon
      mark={OrgGlyph}
      hue={key === null ? "graphite" : markHueOf(key)}
      size={20}
      data-org-mark={key ?? undefined}
    />
  );
}

export function OrgSwitcher({
  onNavigate,
  modes,
}: {
  onNavigate?: () => void;
  /** The work mode's choice (the frame's), which the menu ends with. */
  modes?: ReactNode;
}) {
  const folded = useSidebarFolded();
  const navigate = useNavigate();
  const company = useCompany();
  const onOrgCreated = useOrganizationCreated();
  const { projects } = useProject();
  const [open, setOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const current = company.currentOrgNamed;
  const currentKey = company.currentOrgKey ?? company.lastOrgKey;
  const projectName = (projectId: string) => {
    const p = projects.find((x) => x.projectId === projectId);
    return p ? projectDisplayName(p) : projectId;
  };
  const groups = groupOrganizationsByProject(
    company.organizations,
    projects.map((p) => p.projectId),
  );
  const settingsTarget = parseOrgKey(currentKey);

  const go = (to: string) => {
    navigate(to);
    onNavigate?.();
  };

  // The company is named before the Projects have come: until then its Project isn't said, for an id
  // would stand there and turn into the name.
  const inProject =
    current !== null && projects.some((p) => p.projectId === current.projectId)
      ? projectName(current.projectId)
      : null;
  const triggerTitle =
    current !== null
      ? `${inProject === null ? current.name : S.company.inProject(inProject, current.name)} · ${orgStatusText(current)}`
      : S.company.switcher;
  /**
   * What is waiting in this organization's channels, summed over the ones the user belongs
   * to: mentions first, since they are addressed to it. The list below carries the same
   * numbers per channel — this is the copy that survives the list being scrolled away, and
   * the only one on a phone before the drawer is opened.
   */
  const channelNote =
    company.channelMentions > 0
      ? S.company.channels.badgeMentions(company.channelMentions)
      : company.channelUnread > 0
        ? S.company.channels.badgeUnread(company.channelUnread)
        : null;
  const triggerLabel = channelNote !== null ? `${triggerTitle} · ${channelNote}` : triggerTitle;

  const trigger = (
    <SidebarMenuButton
      icon={<OrgMark orgKey={currentKey ?? null} />}
      size="compact"
      title=""
      isActive={open}
      // The count beside the name is aria-hidden — it is a bare `@3` — so the accessible name
      // carries the same fact in words.
      aria-label={triggerLabel}
    />
  );
  const row = (
    <>
      {/* The Project stands beside the name where at least some four letters of it fit (all of a
          shorter one). Where they do not, it wraps onto a second line, which the row cuts away,
          and the name takes the room: a letter and an ellipsis name nothing, and the hint and the
          menu say it in full. */}
      <span className="flex h-full min-w-0 flex-1 flex-wrap content-start overflow-clip">
        {/* Its own space at the end: the state stands clear of the count without the Project too. */}
        <span className="flex h-full min-w-0 items-center gap-1.5 pe-1.5">
          <span className="min-w-0 truncate font-medium">
            {current !== null ? (
              current.name
            ) : company.orgsLoaded ? (
              S.company.noOrganizations
            ) : (
              <Skeleton className="h-4 w-20" />
            )}
          </span>
          {/* Never shrinks and never wraps: a CJK label would otherwise break per
              character before the name gave up a single letter. */}
          {current !== null && <OrgStatusPill org={current} />}
        </span>
        {inProject !== null && (
          <span className="flex h-full max-w-max min-w-0 grow basis-12 items-center">
            <span className="min-w-0 truncate text-xs text-muted-foreground">{inProject}</span>
          </span>
        )}
      </span>
      {channelNote !== null && (
        <span aria-hidden className="flex shrink-0">
          {company.channelMentions > 0 ? (
            <Badge variant="secondary">{`@${company.channelMentions}`}</Badge>
          ) : (
            <Badge variant="secondary" className="tabular-nums">
              {company.channelUnread > 99 ? "99+" : company.channelUnread}
            </Badge>
          )}
        </span>
      )}
      <SidebarGlyph icon={ChevronsUpDownIcon} box={14} className="text-muted-foreground" />
    </>
  );
  return (
    <>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <Tooltip>
          <TooltipTrigger render={<DropdownMenuTrigger render={trigger} />}>{row}</TooltipTrigger>
          {/* The name may be cut, and the Project and the counts are words only here. */}
          {!open && <TooltipContent side="right">{triggerLabel}</TooltipContent>}
        </Tooltip>
        <DropdownMenuContent
          {...(folded ? { side: "right" as const } : {})}
          align="start"
          // Closer to the window's edge than the kit's own margin: the menu lines up with its row.
          collisionPadding={4}
          className="w-(--anchor-width) min-w-56"
        >
          <DropdownMenuRadioGroup value={currentKey ?? ""}>
            {groups.map((group) => (
              <DropdownMenuGroup key={group.projectId}>
                <DropdownMenuLabel>{projectName(group.projectId)}</DropdownMenuLabel>
                {group.organizations.map((o) => {
                  const key = orgKey(o.projectId, o.orgId);
                  const active = key === currentKey;
                  return (
                    <DropdownMenuRadioItem
                      key={key}
                      value={key}
                      aria-current={active ? "true" : undefined}
                      onSelect={() => {
                        setOpen(false);
                        go(orgPagePath(o.projectId, o.orgId, "overview"));
                      }}
                      className="gap-2"
                    >
                      <span className="min-w-0 flex-1">
                        {o.name}
                        {active && <span className="sr-only">{S.company.switcherCurrent}</span>}
                      </span>
                      {o.invalid !== undefined ? (
                        <Badge variant="destructive">{S.company.orgInvalid}</Badge>
                      ) : o.status === "paused" ? (
                        <Badge variant="warning">{S.company.orgPaused}</Badge>
                      ) : null}
                    </DropdownMenuRadioItem>
                  );
                })}
              </DropdownMenuGroup>
            ))}
          </DropdownMenuRadioGroup>
          {(groups.length === 0 || !company.orgsLoaded) && (
            <p className="px-2 py-1.5 text-sm text-muted-foreground">
              {company.orgsLoaded ? S.company.noOrganizations : S.common.loading}
            </p>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => {
              setOpen(false);
              setCreateOpen(true);
            }}
          >
            <PlusIcon />
            {S.company.createOrg}
          </DropdownMenuItem>
          {settingsTarget !== null && (
            <DropdownMenuItem
              onSelect={() => {
                setOpen(false);
                setSettingsOpen(true);
              }}
            >
              <SettingsIcon />
              {S.company.orgSettings}
            </DropdownMenuItem>
          )}
          {modes !== undefined && (
            <>
              <DropdownMenuSeparator />
              {modes}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <CreateOrganizationDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(detail, away) => {
          if (!away) setCreateOpen(false);
          // Creation opens the CEO's desk: land in it so the mission conversation starts now,
          // with the shell already inside the organization that desk belongs to.
          void onOrgCreated(detail, away).then(() => {
            if (!away) onNavigate?.();
          });
        }}
      />
      {settingsTarget !== null && (
        <OrganizationSettingsDialog
          open={settingsOpen}
          projectId={settingsTarget.projectId}
          orgId={settingsTarget.orgId}
          onClose={() => setSettingsOpen(false)}
          onChanged={() => void company.reloadOrganizations()}
          // The list drops it, and the shell then moves off its pages by itself (the settled
          // listing no longer holds the current organization).
          onDeleted={() => void company.reloadOrganizations()}
        />
      )}
    </>
  );
}

/**
 * The sidebar's list slot while the user has no organization anywhere: one quiet line and
 * the button that fixes it, in place of a channel list that would have nothing to list (and
 * of the load failure a listing for a deleted organization used to leave there). The six
 * page rows above stay put, disabled — the shell keeps its shape rather than collapsing into
 * something that reads as broken.
 */
export function NoOrganizationsSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const company = useCompany();
  const onOrgCreated = useOrganizationCreated();
  const [createOpen, setCreateOpen] = useState(false);
  // "No organization" is only true once the list has settled; before that it is a guess, and
  // a guess that flashes a call to action is worse than a placeholder.
  if (!company.orgsLoaded) {
    return (
      <div className="space-y-1 pt-2" aria-busy="true">
        <SidebarMenuSkeleton />
        <SidebarMenuSkeleton />
        <SidebarMenuSkeleton />
      </div>
    );
  }
  return (
    <div className="mt-3 space-y-2 px-2 pt-2">
      <p className="text-xs text-muted-foreground">{S.company.noOrganizations}</p>
      {/* A quiet secondary button: every empty page beside this list (the landing, the
          organization-gone page) carries the primary "New organization" itself, so this one
          only covers the pages that do not. */}
      <Button size="sm" variant="outline" onClick={() => setCreateOpen(true)}>
        {S.company.createOrg}
      </Button>
      <CreateOrganizationDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(detail, away) => {
          if (!away) setCreateOpen(false);
          void onOrgCreated(detail, away).then(() => {
            if (!away) onNavigate?.();
          });
        }}
      />
    </div>
  );
}
