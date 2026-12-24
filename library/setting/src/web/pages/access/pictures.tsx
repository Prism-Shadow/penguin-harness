/**
 * What an Agent may touch, drawn: one tint and one mark for how open a thing is, the same on the
 * four areas and in the small picture of a default permission, so a card shows beforehand what the
 * areas will turn to.
 */
import type { ReactNode } from "react";
import {
  BanIcon,
  CheckIcon,
  EyeIcon,
  FolderIcon,
  GlobeIcon,
  LaptopIcon,
  MessageCircleQuestionIcon,
  SquareTerminalIcon,
  TriangleAlertIcon,
} from "kubai-icons-react/line";
import { cn } from "@prismshadow/penguin-kit";
import type { RowIcon } from "../../settings-kit";
import type { Area, AreaKey, Openness } from "./areas";

export const AREA_ICON: Readonly<Record<AreaKey, RowIcon>> = {
  workspace: FolderIcon,
  computer: LaptopIcon,
  network: GlobeIcon,
  run: SquareTerminalIcon,
};

const MARK: Readonly<Record<Openness, RowIcon>> = {
  wide: TriangleAlertIcon,
  free: CheckIcon,
  look: EyeIcon,
  asks: MessageCircleQuestionIcon,
  closed: BanIcon,
};

/**
 * The ground each openness lies on: attention for what reaches past the workspace, green for what
 * stays in it, blue for what is held to looking or asking.
 */
export const TINT: Readonly<Record<Openness, string>> = {
  wide: "bg-warning/15",
  free: "bg-success/12",
  look: "bg-info/12",
  asks: "bg-info/12",
  closed: "bg-muted",
};

const INK: Readonly<Record<Openness, string>> = {
  wide: "text-warning-ink",
  free: "text-success",
  look: "text-info",
  asks: "text-info",
  closed: "text-muted-foreground",
};

/** How open a thing is, as a mark: a triangle, a check, an eye, a question, a bar across. */
export function OpenMark({ open, size = 16 }: { open: Openness; size?: number }) {
  const Icon = MARK[open];
  return (
    <Icon
      aria-hidden
      size={size}
      strokeWidth={2}
      trigger="none"
      className={cn("shrink-0", INK[open])}
    />
  );
}

function Plain({ icon: Icon, size }: { icon: RowIcon; size: number }): ReactNode {
  return <Icon aria-hidden size={size} strokeWidth={1.75} trigger="none" className="shrink-0" />;
}

/**
 * A default permission: the computer as the ground, the workspace as the folder in it, the network
 * and the commands at its foot. It says nothing the areas don't.
 */
export function LevelPicture({ areas }: { areas: readonly Area[] }) {
  const open = (key: AreaKey): Openness => areas.find((a) => a.key === key)!.open;
  return (
    <span className="flex h-full flex-col text-muted-foreground">
      <span
        className={cn(
          "flex min-h-0 flex-1 items-center justify-center p-2 motion-reduce:transition-none",
          TINT[open("computer")],
        )}
      >
        <span className="flex items-center gap-1.5 rounded-md bg-background p-1 shadow-xs">
          <span
            className={cn(
              "flex items-center gap-1 rounded-sm px-2 py-1.5",
              TINT[open("workspace")],
            )}
          >
            <Plain icon={FolderIcon} size={16} />
            <OpenMark open={open("workspace")} size={16} />
          </span>
        </span>
      </span>
      <span className="flex items-center justify-center gap-4 border-t py-1.5">
        {(["network", "run"] as const).map((key) => (
          <span key={key} className="flex items-center gap-1">
            <Plain icon={AREA_ICON[key]} size={16} />
            <OpenMark open={open(key)} size={16} />
          </span>
        ))}
      </span>
    </span>
  );
}
