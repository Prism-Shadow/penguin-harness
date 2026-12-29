/**
 * The files of a Skill, a hook package or a workbench, read-only: a removed SKILL.md or hooks.json
 * would break the part, and an edit reloads a workbench and records a version.
 */
import type { ReactNode } from "react";
import type { WorkspaceFileEntry } from "@prismshadow/penguin-library-workspace/types";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@prismshadow/penguin-kit";
import { DirBrowser } from "@prismshadow/penguin-web/internal-hub";
import { PART_LEAD, partDir, type PartRef } from "./plugins-subpages";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** Not listed: dot entries (the server's own `.build`, `.harness`, `.disabled`) and installed dependencies. */
const hidden = (entry: WorkspaceFileEntry): boolean =>
  entry.name.startsWith(".") || entry.name === "node_modules";

export function PartFilesDialog({
  open = true,
  onOpenChangeComplete,
  projectId,
  machineId,
  stateDir,
  part,
  actions,
  onClose,
}: {
  projectId: string;
  /** The machine the Agent lives on; null for this server. */
  machineId: string | null;
  /** The Agent State's absolute path on that server, as the Agent's config read answered it. */
  stateDir: string;
  part: PartRef;
  actions?: ReactNode;
  onClose: () => void;
} & DialogPresenceProps) {
  return (
    <Dialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{part.title}</DialogTitle>
        </DialogHeader>
        <DirBrowser
          scope={{ kind: "workspace", projectId, workspace: partDir(stateDir, part), machineId }}
          headerFallback={part.name}
          lead={PART_LEAD[part.kind]}
          skip={hidden}
          // A SKILL.md's frontmatter is what the row already says (name, description, version):
          // the preview reads its body, as the plugin detail's Files section does.
          stripFrontmatter
        />
        {actions !== undefined && actions !== null && actions !== false && (
          <DialogFooter>{actions}</DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
