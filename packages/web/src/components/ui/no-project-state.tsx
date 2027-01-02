/**
 * What a page that works inside a Project shows when the user has none: the user owns no Project
 * and was granted none. Says so and offers the one action that fills it, creating a Project —
 * the dialog the Project switcher opens. Never a skeleton: nothing is loading.
 */
import { Button, EmptyState } from "@prismshadow/penguin-ui";
import { useOpenCreateProject } from "@prismshadow/penguin-library-project/web/projects/project-create-location";
import { S } from "../../lib/strings";

export function NoProjectState() {
  const openCreate = useOpenCreateProject();
  return (
    <div className="flex h-full items-center justify-center p-6">
      <EmptyState
        title={S.project.none}
        description={S.project.noneDesc}
        action={<Button onClick={openCreate}>{S.project.create}</Button>}
      />
    </div>
  );
}
