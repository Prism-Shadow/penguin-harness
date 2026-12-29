/** Where the palette searches: the button in its meta row, and its menu. */
import { useMemo, useRef, useState, type ReactNode } from "react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from "@prismshadow/penguin-kit";
import { ChevronDownIcon, FolderIcon } from "kubai-icons-react/line";
import type { PalettePlacePicker } from "../../components/palette/palette-dialog";
import { LineIcon } from "../../components/ui/group-list";
import type { PalettePlace } from "../../lib/palette/palette-types";
import { formatChord } from "../../lib/shortcuts/format";
import { currentPlatform } from "../../lib/shortcuts/platform";
import { S } from "../../lib/strings";
import { projectDisplayName, useProject } from "../../state/project";
import { useSessions } from "../../state/sessions";

/**
 * The picker's button, and its menu while open. The menu (Base UI's floating, focus and portal
 * machinery) mounts only while it is open, anchored to the button, which itself never changes:
 * the panel opens many times a day, this menu rarely.
 */
function PlaceMenu({
  open,
  onOpenChange,
  triggerProps,
  face,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerProps: Record<string, unknown>;
  face: ReactNode;
  /** The menu's content, anchored to the button. */
  children: (anchor: React.RefObject<HTMLButtonElement | null>) => ReactNode;
}) {
  const button = useRef<HTMLButtonElement | null>(null);
  /** A press that began while the menu was open closes it (as an outside press): not again open. */
  const pressedOpen = useRef(false);
  /** Mounted from its opening until its close has finished (its exit and its focus handling). */
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  return (
    <>
      <Button
        {...triggerProps}
        ref={button}
        aria-expanded={open}
        onPointerDown={() => {
          pressedOpen.current = open;
        }}
        onClick={() => {
          if (!open && !pressedOpen.current) onOpenChange(true);
          pressedOpen.current = false;
        }}
      >
        {face}
      </Button>
      {shown && (
        <DropdownMenu
          open={open}
          onOpenChange={onOpenChange}
          // Once closed (its own focus handling done), the caret goes back to the panel's field.
          onOpenChangeComplete={(isOpen: boolean) => {
            if (isOpen) return;
            setShown(false);
            button.current
              ?.closest("[cmdk-root]")
              ?.querySelector<HTMLInputElement>("[cmdk-input]")
              ?.focus();
          }}
        >
          {children(button)}
        </DropdownMenu>
      )}
    </>
  );
}

/** The place chosen, as far as it still stands: a Project deleted since, or a machine gone, is any. */
export function useStandingPlace({ projectId, machine }: PalettePlace): PalettePlace {
  const { projects } = useProject();
  const { machineIds } = useSessions();
  const project = projects.some((p) => p.projectId === projectId) ? projectId : null;
  const on = machine === null || machineIds.includes(machine) ? machine : "all";
  const alone = projects.length < 2 && machineIds.length === 0;
  return useMemo(
    () => ({ projectId: alone ? null : project, machine: alone ? "all" : on }),
    [project, on, alone],
  );
}

/** The radio value standing for "this computer" (a machine id is never empty). */
const HERE = "";
/** The radio value standing for every Project (a Project id is never empty). */
const EVERY = "";

/**
 * Where the search looks: every Project or one, every machine, this computer or one machine. It
 * narrows the search and nothing else; the app's current Project stays as it is.
 */
export function usePlacePicker(
  place: PalettePlace,
  setPlace: (place: PalettePlace) => void,
): PalettePlacePicker | undefined {
  const { projects } = useProject();
  const { machineIds, machineLabels } = useSessions();
  const machineName = (id: string) => machineLabels.get(id) ?? id;
  const projectName = (id: string) => {
    const p = projects.find((x) => x.projectId === id);
    return p === undefined ? id : projectDisplayName(p);
  };
  const parts = [
    place.projectId === null ? null : projectName(place.projectId),
    place.machine === "all"
      ? null
      : place.machine === null
        ? S.commandPalette.thisComputer
        : machineName(place.machine),
  ].filter((x): x is string => x !== null);
  const label = parts.length === 0 ? S.commandPalette.allPlaces : parts.join(" / ");
  const chord = formatChord(
    { code: "ArrowDown", mod: false, ctrl: false, alt: true, shift: false },
    currentPlatform(),
  );
  const choices = projects.length > 1 || machineIds.length > 0;
  const triggerProps = {
    variant: "ghost",
    size: "xs",
    touch: true,
    className: "min-w-11 shrink-999 font-normal text-foreground",
    "aria-label": `${S.commandPalette.placeLabel}: ${label}`,
    "aria-haspopup": "menu",
    "aria-keyshortcuts": "Alt+ArrowDown",
    "data-tooltip": S.commandPalette.placeShortcut(chord),
    "data-tooltip-extra": "",
  } as const;
  const face = (
    <>
      <LineIcon icon={FolderIcon} box={14} />
      {/* One line of a wrapping box, whose first item never wraps: a name with no room for a few
          letters goes to the next line, out of sight. */}
      <span className="flex h-4 min-w-0 flex-wrap overflow-hidden leading-4">
        <span className="h-4 w-0" />
        <span className="max-w-full min-w-6 flex-1 basis-auto truncate">{label}</span>
      </span>
      <LineIcon icon={ChevronDownIcon} box={12} />
    </>
  );
  // With one Project and no machine there is one place, and no word about it.
  if (!choices) return undefined;
  return {
    render: ({ open, onOpenChange }) => (
      <PlaceMenu open={open} onOpenChange={onOpenChange} triggerProps={triggerProps} face={face}>
        {(anchor) => (
          <DropdownMenuContent anchor={anchor} align="end" className="min-w-52">
            {projects.length > 1 && (
              <DropdownMenuGroup>
                <DropdownMenuLabel>{S.commandPalette.placeProjects}</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={place.projectId ?? EVERY}
                  onValueChange={(id: string) =>
                    setPlace({ ...place, projectId: id === EVERY ? null : id })
                  }
                >
                  <DropdownMenuRadioItem closeOnClick value={EVERY}>
                    {S.commandPalette.allProjects}
                  </DropdownMenuRadioItem>
                  {projects.map((p) => (
                    <DropdownMenuRadioItem closeOnClick key={p.projectId} value={p.projectId}>
                      {projectDisplayName(p)}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
            )}
            {projects.length > 1 && machineIds.length > 0 && <DropdownMenuSeparator />}
            {machineIds.length > 0 && (
              <DropdownMenuGroup>
                <DropdownMenuLabel>{S.commandPalette.placeMachines}</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={place.machine === null ? HERE : place.machine}
                  onValueChange={(value: string) =>
                    setPlace({ ...place, machine: value === HERE ? null : value })
                  }
                >
                  <DropdownMenuRadioItem closeOnClick value="all">
                    {S.commandPalette.allMachines}
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem closeOnClick value={HERE}>
                    {S.commandPalette.thisComputer}
                  </DropdownMenuRadioItem>
                  {machineIds.map((id) => (
                    <DropdownMenuRadioItem closeOnClick key={id} value={id}>
                      {machineName(id)}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
            )}
          </DropdownMenuContent>
        )}
      </PlaceMenu>
    ),
  };
}
