/**
 * The sidebar's Project switcher: the current Project's name as the trigger, every Project the
 * user belongs to as a radio row, then "New Project" and (with a Project open) its settings. The
 * two dialogs those rows open are mounted beside the dropdown, never inside it.
 */
import { useState } from "react";
import {
  Badge,
  Dropdown,
  ICONS,
  MenuItem,
  MenuRadioItem,
  MenuSeparator,
  SidebarSwitcherButton,
} from "@prismshadow/penguin-ui";
import {
  S,
  leaveRunningPages,
  projectDisplayName,
  useProject,
  useOpenProjectSettings,
} from "@prismshadow/penguin-web/internal";
import { CreateProjectDialog } from "./project-dialogs/create-project-dialog";
export function ProjectSwitcher() {
  const {
    projects,
    projectsFailure,
    noProjects,
    currentProject,
    setCurrentProjectId,
    reloadProjects,
  } = useProject();
  const [projectOpen, setProjectOpen] = useState(false);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const openSettings = useOpenProjectSettings();
  return (
    <>
      <Dropdown
        open={projectOpen}
        setOpen={setProjectOpen}
        className="min-w-0 flex-1"
        menuClass="left-0 right-0 top-full mt-1 origin-top"
        button={
          <SidebarSwitcherButton
            label={
              currentProject
                ? projectDisplayName(currentProject)
                : noProjects
                  ? S.project.none
                  : projectsFailure !== null
                    ? S.project.switcher
                    : S.common.loading
            }
            onClick={() => setProjectOpen(!projectOpen)}
          />
        }
      >
        {/* Plain rows rather than a role="menu": the switcher's Project rows are named
            like its trigger, and both are reached as buttons. */}
        {projects.map((p) => (
          <MenuRadioItem
            key={p.projectId}
            label={<span className="font-sans">{projectDisplayName(p)}</span>}
            trailing={<Badge>{p.role}</Badge>}
            checked={p.projectId === currentProject?.projectId}
            onSelect={() => {
              void leaveRunningPages(() => setCurrentProjectId(p.projectId), p.projectId);
              setProjectOpen(false);
            }}
          />
        ))}
        <MenuSeparator />
        <MenuItem
          glyph={ICONS.plus}
          label={S.project.create}
          onSelect={() => {
            setProjectOpen(false);
            setCreateProjectOpen(true);
          }}
        />
        {currentProject && (
          <MenuItem
            glyph={ICONS.gear}
            label={S.project.settings}
            onSelect={() => {
              setProjectOpen(false);
              openSettings("general");
            }}
          />
        )}
      </Dropdown>
      {createProjectOpen && (
        <CreateProjectDialog
          onClose={() => setCreateProjectOpen(false)}
          onCreated={(projectId, away) => {
            if (away) {
              void reloadProjects();
              return;
            }
            setCreateProjectOpen(false);
            void reloadProjects().then(() =>
              leaveRunningPages(() => setCurrentProjectId(projectId), projectId),
            );
          }}
        />
      )}
    </>
  );
}
