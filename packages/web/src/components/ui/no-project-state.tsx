/**
 * What a page that works inside a Project shows when the user has none: the user owns no Project
 * and was granted none. Says so and offers the one action that fills it, creating a Project —
 * the dialog the Project switcher opens. Never a skeleton: nothing is loading.
 */
import { FolderIcon } from "lucide-react";
import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@prismshadow/penguin-kit";
import { useOpenCreateProject } from "../../lib/project-create-location";
import { S } from "../../lib/strings";

export function NoProjectState() {
  const openCreate = useOpenCreateProject();
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FolderIcon />
        </EmptyMedia>
        <EmptyTitle>{S.project.none}</EmptyTitle>
        <EmptyDescription>{S.project.noneDesc}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button onClick={openCreate}>{S.project.create}</Button>
      </EmptyContent>
    </Empty>
  );
}
