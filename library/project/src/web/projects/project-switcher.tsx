/**
 * The sidebar's Project switcher: the current Project's name as the trigger, every Project the
 * user belongs to as a radio row (with the user's role in it), then "New Project" and (with a
 * Project open) its settings. The dialog "New Project" opens is mounted beside the menu, never
 * inside it, so it outlives the menu that opened it.
 */
import { useState } from "react";
import {
  Badge,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  SidebarMenuButton,
} from "@prismshadow/penguin-kit";
import { ChevronsUpDownIcon, PlusIcon, SettingsIcon } from "lucide-react";
import {
  S,
  projectDisplayName,
  useProject,
  useOpenProjectSettings,
} from "@prismshadow/penguin-web/internal";
import { CreateProjectDialog } from "./project-dialogs/create-project-dialog";
export function ProjectSwitcher() {
  const { projects, noProjects, currentProject, setCurrentProjectId, reloadProjects } =
    useProject();
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const openSettings = useOpenProjectSettings();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<SidebarMenuButton className="font-medium" />}>
          <span className="min-w-0 flex-1 truncate">
            {/* No Project at all is a state of its own, not a load that never ends. */}
            {currentProject
              ? projectDisplayName(currentProject)
              : noProjects
                ? S.project.none
                : S.common.loading}
          </span>
          <ChevronsUpDownIcon aria-hidden className="ms-auto text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-(--anchor-width) min-w-56">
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
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => setCreateProjectOpen(true)}>
              <PlusIcon />
              {S.project.create}
            </DropdownMenuItem>
            {currentProject && (
              <DropdownMenuItem onClick={() => openSettings("general")}>
                <SettingsIcon />
                {S.project.settings}
              </DropdownMenuItem>
            )}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <CreateProjectDialog
        open={createProjectOpen}
        onClose={() => setCreateProjectOpen(false)}
        onCreated={(projectId) => {
          setCreateProjectOpen(false);
          void reloadProjects().then(() => setCurrentProjectId(projectId));
        }}
      />
    </>
  );
}
