/**
 * Workspace picker triggers: which directory, and — when machines can be chosen — which
 * MACHINE it is on. A workspace is a directory on a machine, so choosing one is choosing where
 * the path has to exist; the finder lists that machine's filesystem, over ssh when it is not
 * this one.
 *
 * Three trigger shapes open the same Finder-style modal (workspace-finder.tsx):
 * - "pill" (default): the draft page's compact toolbar pill;
 * - "form": a full-width trigger with a select's look, for dialogs — the finder is a Dialog of
 *   its own and stacks above the host dialog;
 * - `trigger`: a caller-rendered button (the sidebar's new-workspace header button).
 */
import { useState, type ReactElement, type ReactNode } from "react";

import { ChevronDownIcon, FolderIcon } from "lucide-react";
import { Button, Tooltip, TooltipContent, TooltipTrigger, cn } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { WorkspaceFinder } from "./workspace-finder";
import { baseName } from "./workspace-finder-model";

/**
 * The look of the draft page's pill triggers (a small capsule: icon, short name, collapse arrow),
 * for a host that draws its own pill button beside this one (the Agent picker): the kit's outline
 * button at its `xs` size, rounded as the composer toolbar's controls are.
 */
export const pillClass =
  "inline-flex h-6 min-w-0 max-w-[min(16rem,100%)] shrink-0 items-center gap-1.5 rounded-full border " +
  "border-input bg-background px-2 text-xs font-medium text-muted-foreground outline-none " +
  "transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring " +
  "focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none " +
  "disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0";

/**
 * Workspace selection: the trigger shows the selected directory's name (empty = a temporary
 * workspace, or the host's `emptyLabel`) and opens the finder. Callers get `onChange(path,
 * machineId)` on Choose, and `onChange("", machineId)` from the finder's no-folder button.
 */
export function WorkspaceSelect({
  projectId,
  workspace,
  onChange,
  machineId,
  chooseMachine,
  agentId,
  variant = "pill",
  trigger,
  fieldLabel,
  emptyLabel,
  clearLabel,
  clearable = true,
  disabled = false,
}: {
  projectId: string;
  workspace: string;
  /** `machineId` is null for this machine — the shape the registry stores. */
  onChange: (path: string, machineId?: string | null) => void;
  /** The machine to browse first; omitted starts on the window's current server. */
  machineId?: string | null;
  /** Offer the Machines section. Off where a machine cannot be meaningfully chosen yet. */
  chooseMachine?: boolean;
  /** The Agent a temporary Workspace would belong to, so the finder can show where it would be created. */
  agentId?: string;
  /** Trigger style: the draft page's pill (default), or a dialog form control (see the header comment). */
  variant?: "pill" | "form";
  /**
   * Caller-rendered trigger (the sidebar's new-workspace header button): replaces the pill. The
   * same finder opens from it.
   */
  trigger?: (open: boolean, toggle: () => void) => ReactNode;
  /**
   * Copy overrides for a host that browses for a directory which is not going to be a Workspace —
   * the Agent create dialog picks one to read Skills out of, where "temporary workspace" would
   * describe something this field does not do. `fieldLabel` names the field itself: it is the
   * accessible name of both triggers and the finder's title, and the label the tooltip puts in
   * front of the picked path, so a host that overrides the visible copy is not left announcing
   * itself as "Workspace".
   */
  fieldLabel?: string;
  emptyLabel?: string;
  /**
   * The finder's no-folder button, for a host whose empty value is not a temporary Workspace
   * (the organization's own directory, or no directory at all): it shows this label alone,
   * since the path it would name and the rule behind it are the temporary Workspace's.
   */
  clearLabel?: string;
  /**
   * Offer that button (the default). Off for the sidebar's new-workspace button, which adds a
   * folder and has no empty value to go back to.
   */
  clearable?: boolean;
  disabled?: boolean;
}) {
  const fieldName = fieldLabel ?? S.chat.workspace;
  const [open, setOpen] = useState(false);

  const trimmed = workspace.trim();
  // Short name: the last segment of the directory (a root keeps its own spelling); "temporary workspace" when empty.
  const label = trimmed ? baseName(trimmed) : (emptyLabel ?? S.chat.workspaceAuto);
  // The field and its value, the whole path where the label shows only its last segment.
  const title = `${fieldName}：${trimmed || label}`;
  // The label keeps only the last segment: the tooltip is where the rest of the path shows.
  const pathHidden = trimmed !== "" && trimmed !== label;

  const finder = (
    <WorkspaceFinder
      open={open}
      onClose={() => setOpen(false)}
      onChoose={(path, machine) => {
        onChange(path, machine);
        setOpen(false);
      }}
      onClear={
        clearable
          ? (machine) => {
              onChange("", machine);
              setOpen(false);
            }
          : undefined
      }
      projectId={projectId}
      workspace={workspace}
      machineId={machineId}
      chooseMachine={chooseMachine}
      agentId={agentId}
      // A host that browses for something else names its own field; a Workspace's finder says
      // what the folder becomes, in its title and on its button.
      title={fieldLabel ?? S.files.workspaceFolderTitle}
      chooseLabel={fieldLabel === undefined ? S.files.useAsWorkspace : undefined}
      clearLabel={clearLabel ?? S.chat.workspaceClear}
      clearTitle={clearLabel === undefined ? S.chat.workspaceTempRule : undefined}
    />
  );

  if (trigger) {
    return (
      <>
        {trigger(open, () => setOpen(!open))}
        {finder}
      </>
    );
  }

  /**
   * The trigger's tooltip, only while the label leaves out part of the path: the field and its
   * whole value.
   */
  const withPath = (button: ReactElement) =>
    pathHidden ? (
      <Tooltip>
        <TooltipTrigger render={button} />
        <TooltipContent className="max-w-96 font-mono wrap-anywhere">{title}</TooltipContent>
      </Tooltip>
    ) : (
      button
    );

  // Form: a full-width trigger with a select's look (its label goes mono once a real path is set):
  // the same recipe as the Select and the Model trigger beside it in a form — the select's
  // insets (pl-2.5 pr-2), the value in ink at the field type size, a muted 16px caret at the end.
  if (variant === "form") {
    return (
      <>
        {withPath(
          <Button
            variant="outline"
            size="default"
            disabled={disabled}
            aria-label={label && label !== fieldName ? `${label}, ${fieldName}` : fieldName}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="w-full justify-start gap-1.5 pr-2 pl-2.5 text-base/5 font-normal text-foreground md:text-sm"
          >
            <FolderIcon className="text-muted-foreground" />
            <span className={cn("min-w-0 flex-1 truncate text-start", trimmed && "font-mono")}>
              {label}
            </span>
            <ChevronDownIcon className="ms-auto size-4 text-muted-foreground" />
          </Button>,
        )}
        {finder}
      </>
    );
  }

  // Pill: the composer's compact toolbar trigger.
  return (
    <>
      {withPath(
        <Button
          variant="outline"
          size="xs"
          disabled={disabled}
          aria-label={label && label !== fieldName ? `${label}, ${fieldName}` : fieldName}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="max-w-64 min-w-0 font-normal"
        >
          <FolderIcon className="text-muted-foreground" />
          <span className={cn("min-w-0 truncate", trimmed && "font-mono")}>{label}</span>
          <ChevronDownIcon className="text-muted-foreground" />
        </Button>,
      )}
      {finder}
    </>
  );
}
