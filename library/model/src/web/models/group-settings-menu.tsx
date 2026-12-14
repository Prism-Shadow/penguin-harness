/**
 * A group's one action menu, the "⋯" at the end of its header (a kit `DropdownMenu`):
 *
 * - the owner's actions on the group: **Add model** (groups that take hand-added models) and the
 *   **Speed test**, which reads **Stop speed test** while this group's run is going;
 * - **Sort**, three radio rows — price low to high (the default), price high to low, name — the
 *   current one checked (model-sort.ts orders the rows). A view preference that writes nothing
 *   to the Project, so it is there for members too, and a page busy writing never blocks it;
 * - a rule, then **Group settings…**, which opens the group settings dialog
 *   (provider-settings-dialog.tsx), and **Delete group** for a user-defined group, last and
 *   destructive. Owner only, and they wait while the page is writing.
 *
 * The header shows no sort label: the checked row is the indication. The menu hands focus back
 * to its trigger when it closes, so a dialog opened from it returns focus there too.
 */
import type { ReactNode } from "react";
import {
  CircleStopIcon,
  EllipsisIcon,
  GaugeIcon,
  PlusIcon,
  StarIcon,
  Trash2Icon,
} from "lucide-react";
import type { ModelProviderInfo } from "../../model-catalog/index";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { MODEL_GROUP_SORTS, type ModelGroupSort } from "./model-sort";

/** The trigger's name: the menu and the group it acts on. */
const menuName = (provider: ModelProviderInfo): string =>
  `${S.models.moreActions} ${provider.label}`;

/** One of the owner's actions on the group, as the page wires it. */
export interface GroupMenuAction {
  onClick: () => void;
  disabled: boolean;
}

/** The owner's actions beyond the settings, each present only where the group offers it. */
export interface GroupMenuActions {
  addModel?: GroupMenuAction | undefined;
  /** `running`: this group's run is going, so the row stops it. */
  speedTest?: (GroupMenuAction & { running: boolean }) | undefined;
  deleteGroup?: GroupMenuAction | undefined;
}

/** The menu's rows: the sort section, then — when there is one — the settings entry. */
export function GroupSettingsMenu({
  sort,
  onSort,
  settings,
  pin,
  actions = {},
}: {
  /** The group's favourite state and its toggle: the header's star, for a row too narrow for it. */
  pin?: { pinned: boolean; onToggle: () => void } | undefined;
  /** The group's current sort: its row is the checked one. */
  sort: ModelGroupSort;
  onSort: (sort: ModelGroupSort) => void;
  /** The owner's way into the group settings; absent for a member, who has the sort alone. */
  settings?: { onOpen: () => void; disabled: boolean } | undefined;
  /** The owner's actions on the group; none for a member. */
  actions?: GroupMenuActions;
}) {
  const { addModel, speedTest, deleteGroup } = actions;
  const item = (action: GroupMenuAction, icon: ReactNode, label: string, slot: string) => (
    <DropdownMenuItem data-action={slot} disabled={action.disabled} onClick={action.onClick}>
      {icon}
      {label}
    </DropdownMenuItem>
  );
  return (
    <DropdownMenuContent align="end" className="w-52">
      {pin !== undefined && (
        <>
          <DropdownMenuItem data-action="pin" onClick={pin.onToggle}>
            <StarIcon className={pin.pinned ? "fill-current" : undefined} />
            {pin.pinned ? S.models.unpinGroup : S.models.pinGroup}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      )}
      {(addModel !== undefined || speedTest !== undefined) && (
        <>
          <DropdownMenuGroup>
            {addModel !== undefined &&
              item(addModel, <PlusIcon />, S.models.addToGroup, "add-model")}
            {speedTest !== undefined &&
              item(
                speedTest,
                speedTest.running ? <CircleStopIcon /> : <GaugeIcon />,
                speedTest.running ? S.models.speedTestStop : S.models.speedTest,
                "speed-test",
              )}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
        </>
      )}
      <DropdownMenuGroup>
        <DropdownMenuLabel>{S.models.sortHeading}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={sort}
          onValueChange={(next: ModelGroupSort) => {
            if (next !== sort) onSort(next);
          }}
        >
          {MODEL_GROUP_SORTS.map((mode) => (
            <DropdownMenuRadioItem key={mode} value={mode} closeOnClick>
              {S.models.sortModes[mode]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuGroup>
      {settings !== undefined && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={settings.disabled} onClick={settings.onOpen}>
            {S.models.groupSettingsEntry}
          </DropdownMenuItem>
        </>
      )}
      {deleteGroup !== undefined && (
        <DropdownMenuItem
          variant="destructive"
          data-action="delete-group"
          disabled={deleteGroup.disabled}
          onClick={deleteGroup.onClick}
        >
          <Trash2Icon />
          {S.models.deleteGroup}
        </DropdownMenuItem>
      )}
    </DropdownMenuContent>
  );
}

/** The "⋯" and its menu. */
export function GroupSettingsControl({
  provider,
  sort,
  onSort,
  onSettings,
  pin,
  actions,
  busy,
}: {
  /** The favourite toggle (GroupSettingsMenu). */
  pin?: { pinned: boolean; onToggle: () => void } | undefined;
  provider: ModelProviderInfo;
  sort: ModelGroupSort;
  onSort: (sort: ModelGroupSort) => void;
  /** Opens the group settings dialog; absent for a member. */
  onSettings?: (() => void) | undefined;
  /** The owner's actions on the group (GroupSettingsMenu). */
  actions?: GroupMenuActions;
  /** The page is writing: the settings entry waits, the sort does not. */
  busy: boolean;
}) {
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-sm" aria-label={menuName(provider)} />}
            />
          }
        >
          <EllipsisIcon />
        </TooltipTrigger>
        <TooltipContent>{S.models.moreActions}</TooltipContent>
      </Tooltip>
      <GroupSettingsMenu
        sort={sort}
        onSort={onSort}
        settings={onSettings === undefined ? undefined : { disabled: busy, onOpen: onSettings }}
        pin={pin}
        {...(actions !== undefined ? { actions } : {})}
      />
    </DropdownMenu>
  );
}
