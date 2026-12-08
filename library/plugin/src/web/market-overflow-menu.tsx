/**
 * The plugin market header's one quiet overflow menu (06 「插件库页」, 2026-12-08). Everything the
 * page offers besides the search box and the category tabs lives behind it, so the main path is
 * search, pick, Install:
 *
 * - **Show plugins from** (an admin with machines): all machines, this server, or one machine —
 *   the machine picker that used to stand in the header.
 * - **Incompatible plugins**: show or hide the ones this version cannot run, while any are hidden
 *   or they are shown.
 * - **View**: the list (the default) or the cover cards, remembered per browser.
 * - An admin's **batch download**, **import** and **plugin sources** (the Settings dialog's page).
 *
 * Choices take effect on the click and close the menu, as a menu's rows do.
 */
import { useState } from "react";
import {
  Button,
  Dropdown,
  GlyphIcon,
  ICONS,
  Menu,
  MenuItem,
  MenuLabel,
  MenuRadioItem,
  MenuSeparator,
  type ShowcaseLayout,
} from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";

/** One machine the menu offers. */
export interface MarketMachineChoice {
  value: string;
  label: string;
}

export interface MarketOverflowMenuProps {
  /** The machines to show plugins from, with the one on show; null without other machines. */
  machines: {
    choices: readonly MarketMachineChoice[];
    value: string;
    onPick: (value: string) => void;
  } | null;
  /** How many plugins the compatibility filter hides now, and whether it is on. */
  incompatible: { hidden: number; on: boolean; onToggle: () => void };
  layout: ShowcaseLayout;
  onLayout: (layout: ShowcaseLayout) => void;
  /** An admin's batch download: whether it can start (or is on), and its toggle; null for none. */
  batch: { active: boolean; onToggle: () => void } | null;
  /** An admin's import and sources; absent for a member. */
  onImport?: (() => void) | undefined;
  onOpenSources?: (() => void) | undefined;
}

export function MarketOverflowMenu(props: MarketOverflowMenuProps) {
  const [open, setOpen] = useState(false);
  const words = S.plugins.market;
  const choose = (run: () => void) => () => {
    setOpen(false);
    run();
  };
  const { machines, incompatible, batch } = props;
  const showIncompatibleRow = incompatible.hidden > 0 || !incompatible.on;
  return (
    <Dropdown
      open={open}
      setOpen={setOpen}
      portal={{ direction: "down", align: "right" }}
      menuClass="w-60"
      button={
        <Button
          size="sm"
          variant="ghost"
          aria-label={words.more}
          title={words.more}
          data-market-more=""
          onClick={() => setOpen(!open)}
        >
          <GlyphIcon d={ICONS.ellipsis} />
        </Button>
      }
    >
      <Menu label={words.more} density="sm" className="py-1">
        {machines !== null && (
          <>
            <MenuLabel>{words.showFrom}</MenuLabel>
            {machines.choices.map((choice) => (
              <MenuRadioItem
                key={choice.value}
                label={choice.label}
                checked={choice.value === machines.value}
                onSelect={choose(() => machines.onPick(choice.value))}
              />
            ))}
            <MenuSeparator />
          </>
        )}
        <MenuLabel>{words.view}</MenuLabel>
        <MenuRadioItem
          label={words.listView}
          checked={props.layout === "list"}
          onSelect={choose(() => props.onLayout("list"))}
        />
        <MenuRadioItem
          label={words.cardView}
          checked={props.layout === "cards"}
          onSelect={choose(() => props.onLayout("cards"))}
        />
        {showIncompatibleRow && (
          <>
            <MenuSeparator />
            <MenuItem
              data-testid="compatibility-filter-toggle"
              label={
                incompatible.on
                  ? words.showIncompatible(incompatible.hidden)
                  : words.hideIncompatible
              }
              onSelect={choose(incompatible.onToggle)}
            />
          </>
        )}
        {(batch !== null || props.onImport !== undefined || props.onOpenSources !== undefined) && (
          <MenuSeparator />
        )}
        {batch !== null && (
          <MenuItem
            glyph={ICONS.download}
            data-testid="batch-download-toggle"
            label={
              batch.active
                ? S.plugins.installModel.batch.exitSelectMode
                : S.plugins.installModel.batch.selectMode
            }
            onSelect={choose(batch.onToggle)}
          />
        )}
        {props.onImport !== undefined && (
          <MenuItem
            glyph={ICONS.upload}
            label={S.plugins.importPlugin}
            onSelect={choose(props.onImport)}
          />
        )}
        {props.onOpenSources !== undefined && (
          <MenuItem
            glyph={ICONS.gear}
            label={S.plugins.openSettings}
            onSelect={choose(props.onOpenSources)}
          />
        )}
      </Menu>
    </Dropdown>
  );
}
