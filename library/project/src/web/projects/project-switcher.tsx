/**
 * The sidebar's Project switcher: the current Project's name as the trigger, every Project the
 * user belongs to as a radio row, then "New Project" and (with a Project open) its settings. The
 * two dialogs those rows open are mounted beside the dropdown, never inside it.
 */
import { useState } from "react";
import { ICONS, SidebarSwitcherButton } from "@prismshadow/penguin-ui";
import {
  Badge,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@prismshadow/penguin-ui/primitives";
import {
  S,
  projectDisplayName,
  useProject,
  useOpenProjectSettings,
} from "@prismshadow/penguin-web/internal";
import { CreateProjectDialog } from "./project-dialogs/create-project-dialog";
export function ProjectSwitcher() {
  const { projects, currentProject, setCurrentProjectId, reloadProjects } = useProject();
  const [projectOpen, setProjectOpen] = useState(false);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const openSettings = useOpenProjectSettings();
  return (
    <>
      <DropdownMenu open={projectOpen} onOpenChange={setProjectOpen} className="min-w-0 flex-1">
        <DropdownMenuTrigger>
          <SidebarSwitcherButton
            label={currentProject ? projectDisplayName(currentProject) : S.common.loading}
            onClick={() => setProjectOpen(!projectOpen)}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent bare menuClass="left-0 right-0 top-full mt-1 origin-top">
          {/* Plain rows rather than a role="menu": the switcher's Project rows are named
              like its trigger, and both are reached as buttons. */}
          {projects.map((p) => (
            <DropdownMenuRadioItem
              key={p.projectId}
              trailing={<Badge>{p.role}</Badge>}
              checked={p.projectId === currentProject?.projectId}
              onSelect={() => {
                setCurrentProjectId(p.projectId);
                setProjectOpen(false);
              }}
            >
              <span className="font-sans">{projectDisplayName(p)}</span>
            </DropdownMenuRadioItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            glyph={ICONS.plus}
            onSelect={() => {
              setProjectOpen(false);
              setCreateProjectOpen(true);
            }}
          >
            {S.project.create}
          </DropdownMenuItem>
          {currentProject && (
            <DropdownMenuItem
              glyph={ICONS.gear}
              onSelect={() => {
                setProjectOpen(false);
                openSettings("general");
              }}
            >
              {S.project.settings}
            </DropdownMenuItem>
          )}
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
