/**
 * The gear at the end of every group header, and the menu it opens (a kit `DropdownMenu`):
 *
 * - **Sort**, three radio rows — price low to high (the default), price high to low, name — the
 *   current one checked (model-sort.ts orders the rows). A view preference that writes nothing
 *   to the Project, so it is there for members too, and a page busy writing never blocks it.
 * - a rule, then **Group settings…**, which opens the group settings dialog
 *   (provider-settings-dialog.tsx). Owner only, and it waits while the page is writing.
 *
 * The header shows no sort label: the checked row is the indication, and the gear's tooltip
 * names the current sort. The menu hands focus back to the gear when it closes, so the settings
 * dialog returns focus there too.
 */
import { SettingsIcon } from "lucide-react";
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

/** What the gear's name is: the action and the group, the same words the gear always carried. */
const gearName = (provider: ModelProviderInfo): string =>
  `${S.models.groupSettings} ${provider.label}`;

/** The menu's rows: the sort section, then — when there is one — the settings entry. */
export function GroupSettingsMenu({
  sort,
  onSort,
  settings,
}: {
  /** The group's current sort: its row is the checked one. */
  sort: ModelGroupSort;
  onSort: (sort: ModelGroupSort) => void;
  /** The owner's way into the group settings; absent for a member, who has the sort alone. */
  settings?: { onOpen: () => void; disabled: boolean } | undefined;
}) {
  return (
    <DropdownMenuContent align="end" className="w-48">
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
    </DropdownMenuContent>
  );
}

/** The gear and its menu. */
export function GroupSettingsControl({
  provider,
  sort,
  onSort,
  onSettings,
  busy,
}: {
  provider: ModelProviderInfo;
  sort: ModelGroupSort;
  onSort: (sort: ModelGroupSort) => void;
  /** Opens the group settings dialog; absent for a member. */
  onSettings?: (() => void) | undefined;
  /** The page is writing: the settings entry waits, the sort does not. */
  busy: boolean;
}) {
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-sm" aria-label={gearName(provider)} />}
            />
          }
        >
          <SettingsIcon />
        </TooltipTrigger>
        <TooltipContent>{S.models.groupMenuTitle(S.models.sortModes[sort])}</TooltipContent>
      </Tooltip>
      <GroupSettingsMenu
        sort={sort}
        onSort={onSort}
        settings={onSettings === undefined ? undefined : { disabled: busy, onOpen: onSettings }}
      />
    </DropdownMenu>
  );
}
