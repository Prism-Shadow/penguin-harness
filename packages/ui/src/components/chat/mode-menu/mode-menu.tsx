/**
 * The mode menu: the composer's button beside "+", and the list of a conversation's modes it
 * opens. A mode is a standing choice, not an action: each row is a switch with its mark, name and
 * one line, the whole row flips it, and the menu stays open so that a second one can follow. The
 * modes that are not there yet come after a rule, each with a word that adds it.
 *
 * The button carries the accent's tint while a mode is on and says which to assistive technology;
 * the caller names them in sight (the composer's chips). `note` is a line under the rows, for what
 * holds only now. Descriptions wrap rather than being cut: a phone has no hover to read the rest.
 */
import { useState } from "react";
import type { ReactNode } from "react";
import { ICONS } from "../../icons/icons";
import { Switch } from "../../forms/switch/switch";
import { Dropdown } from "../../overlays/dropdown/dropdown";
import { menuRowClass, menuRowTone } from "../../overlays/menu-panel/menu-panel";
import { MenuTitle } from "../menu-select/menu-select";
import { ToolbarTrigger } from "../composer/toolbar-trigger";

export interface ModeMenuItem {
  name: string;
  /** The mark, sized by the caller. */
  glyph: ReactNode;
  label: string;
  description: string;
}

export interface ModeMenuProps {
  /** The menu's name: the button's and the panel's title. */
  label: string;
  modes: readonly (ModeMenuItem & { on: boolean })[];
  onToggle: (name: string) => void;
  /** Modes that can be added; `adding` while one is on its way. */
  offers?: readonly (ModeMenuItem & { adding: boolean })[];
  onAdd?: (name: string) => void;
  /** The words at the end of an offer's row. */
  words: { add: string; adding: string };
  /** The modes do not count now: the switches stay as they are, and the button shows none as on. The menu still opens. */
  held?: boolean;
  note?: string;
  direction?: "up" | "down";
}

const ROW = `${menuRowClass} flex items-start gap-2.5`;

function RowText({ glyph, label, description }: ModeMenuItem) {
  return (
    <>
      <span className="mt-0.5 shrink-0 text-fg-muted">{glyph}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-fg">{label}</span>
        <span className="block text-xs leading-snug text-fg-muted">{description}</span>
      </span>
    </>
  );
}

export function ModeMenu({
  label,
  modes,
  onToggle,
  offers = [],
  onAdd,
  words,
  held = false,
  note,
  direction = "up",
}: ModeMenuProps) {
  const [open, setOpen] = useState(false);
  const on = (held ? [] : modes).filter((mode) => mode.on).map((mode) => mode.label);
  const name = on.length > 0 ? `${label}: ${on.join(", ")}` : label;
  return (
    <Dropdown
      open={open}
      setOpen={setOpen}
      menuClass="w-80"
      portal={{ direction, align: "left" }}
      button={
        <ToolbarTrigger
          glyph={ICONS.slidersHorizontal}
          ariaLabel={name}
          on={on.length > 0}
          expanded={open}
          onClick={() => setOpen(!open)}
        />
      }
    >
      <MenuTitle>{label}</MenuTitle>
      {modes.map((mode) => (
        <label
          key={mode.name}
          className={`${ROW} ${held ? "cursor-not-allowed opacity-60" : `cursor-pointer ${menuRowTone()}`}`}
        >
          <RowText {...mode} />
          <Switch
            checked={mode.on}
            disabled={held}
            aria-label={mode.label}
            onChange={() => onToggle(mode.name)}
            className="mt-0.5"
          />
        </label>
      ))}
      {offers.length > 0 && (
        <div className={modes.length > 0 ? "mt-1 border-t border-line-muted pt-1" : ""}>
          {offers.map((offer) => (
            <button
              key={offer.name}
              type="button"
              disabled={held || offer.adding}
              onClick={() => onAdd?.(offer.name)}
              className={`${ROW} ${menuRowTone()} disabled:cursor-not-allowed disabled:opacity-60`}
            >
              <RowText {...offer} />
              <span
                className={`mt-0.5 shrink-0 text-xs ${offer.adding ? "text-fg-muted" : "text-link"}`}
              >
                {offer.adding ? words.adding : words.add}
              </span>
            </button>
          ))}
        </div>
      )}
      {note !== undefined && (
        <p
          role="status"
          className="mt-1 border-t border-line-muted px-3 pb-1 pt-1.5 text-xs text-fg-muted"
        >
          {note}
        </p>
      )}
    </Dropdown>
  );
}
