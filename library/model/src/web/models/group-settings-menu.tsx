/**
 * The "…" at the end of a provider's header. The sort is a view of this browser, so members have it
 * too and a busy page doesn't hold it; the rest is the owner's.
 */
import { EllipsisIcon } from "lucide-react";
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
import { S, MENU_KEY } from "@prismshadow/penguin-web/internal";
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
  /** Asks for the balance, while there is none beside the menu. */
  balance?: GroupMenuAction | undefined;
  /** Starts the speed test. */
  speedTest?: GroupMenuAction | undefined;
  deleteGroup?: GroupMenuAction | undefined;
}

/** The menu's rows: the sort section, then — when there is one — the settings entry. */
export function GroupSettingsMenu({
  sort,
  onSort,
  settings,
  actions = {},
}: {
  /** The group's current sort: its row is the checked one. */
  sort: ModelGroupSort;
  onSort: (sort: ModelGroupSort) => void;
  /** The owner's way into the group settings; absent for a member, who has the sort alone. */
  settings?: { onOpen: () => void; disabled: boolean } | undefined;
  /** The owner's actions on the group; none for a member. */
  actions?: GroupMenuActions;
}) {
  const { addModel, balance, speedTest, deleteGroup } = actions;
  const item = (action: GroupMenuAction, hotkey: string, label: string, slot: string) => (
    <DropdownMenuItem
      data-action={slot}
      hotkey={hotkey}
      disabled={action.disabled}
      onClick={action.onClick}
    >
      {label}
    </DropdownMenuItem>
  );
  return (
    <DropdownMenuContent align="end" className="w-52">
      {(addModel ?? balance ?? speedTest) !== undefined && (
        <>
          <DropdownMenuGroup>
            {addModel !== undefined &&
              item(addModel, MENU_KEY.new, S.models.addToGroup, "add-model")}
            {balance !== undefined && item(balance, MENU_KEY.usage, S.models.balanceAsk, "balance")}
            {speedTest !== undefined &&
              item(speedTest, MENU_KEY.test, S.models.speedTest, "speed-test")}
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
          <DropdownMenuItem
            hotkey={MENU_KEY.settings}
            disabled={settings.disabled}
            onClick={settings.onOpen}
          >
            {S.models.groupSettingsEntry}
          </DropdownMenuItem>
        </>
      )}
      {deleteGroup !== undefined && (
        <DropdownMenuItem
          variant="destructive"
          data-action="delete-group"
          hotkey={MENU_KEY.remove}
          disabled={deleteGroup.disabled}
          onClick={deleteGroup.onClick}
        >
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
  actions,
  busy,
}: {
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
        {...(actions !== undefined ? { actions } : {})}
      />
    </DropdownMenu>
  );
}
