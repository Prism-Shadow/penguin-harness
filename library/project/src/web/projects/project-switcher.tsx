/**
 * The sidebar's Project switcher, the column's first row (its `header` place): the current
 * Project's name, opening a menu of every Project the user belongs to as a radio row with the
 * user's role in it, then "New Project" and, with a Project open, its settings, and last the work
 * mode the frame hands in. On the rail it is the same menu behind the row's mark.
 *
 * Both dialogs open by URL (the create layer, `?newProject=1`, and the Project settings layer),
 * mounted beside every page, so they outlive the menu that closes as they open.
 */
import { useState, type ReactNode } from "react";
import {
  Badge,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  SidebarMenuButton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import {
  BriefcaseIcon,
  ChevronsUpDownIcon,
  FolderPlusIcon,
  SettingsIcon,
} from "kubai-icons-react/line";
import {
  ControlIcon,
  LineIcon,
  S,
  projectDisplayName,
  useOpenCreateProject,
  useOpenProjectSettings,
  useProject,
} from "@prismshadow/penguin-web/internal";

export function ProjectSwitcher({ modes, rail = false }: { modes?: ReactNode; rail?: boolean }) {
  const { projects, noProjects, currentProject, setCurrentProjectId } = useProject();
  const openCreate = useOpenCreateProject();
  const openSettings = useOpenProjectSettings();
  const [open, setOpen] = useState(false);
  // No Project at all is a state of its own, not a load that never ends.
  const name = currentProject
    ? projectDisplayName(currentProject)
    : noProjects
      ? S.project.none
      : S.common.loading;
  const label = `${S.project.switcher} · ${name}`;
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <SidebarMenuButton
                  isActive={open}
                  aria-label={label}
                  {...(rail ? { className: "justify-center" } : { size: "compact" as const })}
                />
              }
            />
          }
        >
          <ControlIcon icon={BriefcaseIcon} />
          {!rail && (
            <>
              <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
              <ControlIcon
                icon={ChevronsUpDownIcon}
                box={14}
                style={{ color: "var(--muted-foreground)" }}
              />
            </>
          )}
        </TooltipTrigger>
        <TooltipContent side="right" hidden={open}>
          {label}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        {...(rail ? { side: "right" as const } : {})}
        align="start"
        // Closer to the window's edge than the kit's own margin: the menu lines up with its row.
        collisionPadding={4}
        className="w-(--anchor-width) min-w-64"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel>{S.project.switcher}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={currentProject?.projectId ?? ""}
            onValueChange={(projectId: string) => setCurrentProjectId(projectId)}
          >
            {projects.map((p) => (
              <DropdownMenuRadioItem key={p.projectId} value={p.projectId} closeOnClick>
                <span className="min-w-0 flex-1 truncate">{projectDisplayName(p)}</span>
                <Badge variant="secondary" className="ms-2">
                  {S.project.roleName(p.role)}
                </Badge>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuItem onClick={openCreate}>
            <LineIcon icon={FolderPlusIcon} />
            {S.project.create}
          </DropdownMenuItem>
          {currentProject && (
            <DropdownMenuItem onClick={() => openSettings("general")}>
              <LineIcon icon={SettingsIcon} />
              {S.project.settings}
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        {modes !== undefined && (
          <>
            <DropdownMenuSeparator />
            {modes}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The rail's first entry: the switcher's mark, its menu opening off the rail's edge. */
export function ProjectSwitcherRail() {
  return <ProjectSwitcher rail />;
}
