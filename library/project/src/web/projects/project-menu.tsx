/**
 * The Projects in the account menu the sidebar's foot opens (its `menu` place): every Project the
 * user belongs to as a radio row with the user's role in it, then "New Project" and, with a
 * Project open, its settings. Switching Projects is rare beside everything the column does, so it
 * lives in the menu of the row that names the current Project rather than at the column's head.
 *
 * Both dialogs open by URL (the create layer, `?newProject=1`, and the Project settings layer),
 * mounted beside every page, so they outlive the menu that closes as they open.
 */
import {
  Badge,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@prismshadow/penguin-kit";
import { FolderPlusIcon, SettingsIcon } from "kubai-icons-react/line";
import {
  LineIcon,
  S,
  projectDisplayName,
  useOpenCreateProject,
  useOpenProjectSettings,
  useProject,
} from "@prismshadow/penguin-web/internal";

export function ProjectMenu() {
  const { projects, currentProject, setCurrentProjectId } = useProject();
  const openCreate = useOpenCreateProject();
  const openSettings = useOpenProjectSettings();
  return (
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
  );
}
