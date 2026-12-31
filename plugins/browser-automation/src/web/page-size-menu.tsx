/**
 * The toolbar's page size button and its menu (page-size.ts): Fit to panel, the common sizes, and
 * Custom size…, the one in force checked. The button reads as pressed while a fixed size is in
 * force, and the tooltip names it with the zoom it is drawn at in the panel. The same control
 * stands in the Chrome surface's toolbar, where the size is the tab's own Chrome window.
 *
 * Kit parts: a `DropdownMenu` whose `DropdownMenuRadioGroup` holds the choices.
 */
import { useState } from "react";
import { MonitorIcon } from "lucide-react";
import type { BuiltinBrowserTab } from "@prismshadow/penguin-server/api";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import type { Size } from "./geometry";
import { PageSizeDialog } from "./page-size-dialog";
import { PAGE_SIZE_PRESETS, fixedPageSize, pageSizeLabel, resizeTab, sameSize } from "./page-size";
import { S } from "./strings";

const FIT = "fit";
const CUSTOM = "custom";
const key = (size: Size) => `${size.width}x${size.height}`;

export function PageSizeMenu({
  tab,
  slot,
}: {
  /** The tab on screen; null with none open, which leaves the button disabled. */
  tab: BuiltinBrowserTab | null;
  /** The panel's page area the page is drawn in; null where it is not (the user's Chrome). */
  slot: Size | null;
}) {
  const [custom, setCustom] = useState(false);
  const size = fixedPageSize(tab);
  const label = pageSizeLabel(size, slot);
  const preset = PAGE_SIZE_PRESETS.find((choice) => sameSize(choice, size));
  const current = size === null ? FIT : preset !== undefined ? key(preset) : CUSTOM;

  const choose = (value: string) => {
    if (value === CUSTOM) {
      setCustom(true);
      return;
    }
    if (tab === null) return;
    const next = value === FIT ? null : (PAGE_SIZE_PRESETS.find((c) => key(c) === value) ?? null);
    void resizeTab(tab.id, next);
  };

  return (
    <>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                disabled={tab === null}
                render={
                  <Button
                    // A fixed size in force draws the button filled, so it reads as pressed.
                    variant={size !== null ? "secondary" : "ghost"}
                    size="icon-sm"
                    aria-label={label}
                    data-testid="builtin-browser-page-size"
                    {...(size !== null ? { "data-fixed": "" } : {})}
                  />
                }
              />
            }
          >
            <MonitorIcon />
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{S.builtinBrowser.pageSize}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={current}
              onValueChange={(value: string) => choose(value)}
            >
              <DropdownMenuRadioItem value={FIT}>{S.builtinBrowser.fitPanel}</DropdownMenuRadioItem>
              <DropdownMenuSeparator />
              {PAGE_SIZE_PRESETS.map((choice) => (
                <DropdownMenuRadioItem key={key(choice)} value={key(choice)}>
                  {S.builtinBrowser.sizeChoice(choice.width, choice.height)}
                </DropdownMenuRadioItem>
              ))}
              <DropdownMenuSeparator />
              {/* Picking it again opens the dialog, so it is an item that always fires. */}
              <DropdownMenuRadioItem value={CUSTOM} onClick={() => setCustom(true)}>
                {S.builtinBrowser.customSize}
                {size !== null && preset === undefined && (
                  <DropdownMenuShortcut>
                    {S.builtinBrowser.sizeChoice(size.width, size.height)}
                  </DropdownMenuShortcut>
                )}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {custom && tab !== null && (
        <PageSizeDialog tabId={tab.id} initial={size} onClose={() => setCustom(false)} />
      )}
    </>
  );
}
