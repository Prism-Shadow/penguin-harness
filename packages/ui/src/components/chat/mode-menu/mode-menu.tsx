/**
 * The mode menu: the composer's button beside "+", and the list of a conversation's modes it
 * opens. A mode is a standing choice, not an action: each row is a switch with its mark and name,
 * what it does behind the "?" as at every switch, and the menu stays open so that a second one can
 * follow. The modes that are not there yet come after a rule. Those rows are actions, read once
 * before the press that adds the mode, so each says what the mode does in sight.
 *
 * The button carries the accent's tint while a mode is on and says which to assistive technology;
 * the caller names them in sight (the composer's chips). A mode's `notice` stands under its row
 * while it is on. `note` is a line under the rows, for what
 * holds only now. The words come from plugins, in any length and language: they wrap rather than
 * being cut, in lines of even length, so none leaves a lone character on the last one. Chinese
 * breaks after punctuation or between two words, never inside a word.
 */
import { Fragment, useState } from "react";
import type { ReactNode } from "react";
import { ICONS } from "../../icons/icons";
import { Dropdown } from "../../overlays/dropdown/dropdown";
import { menuRowClass, menuRowTone } from "../../overlays/menu-panel/menu-panel";
import { phrasePieces } from "../../shell/launch-grid/phrase-breaks";
import { MenuTitle } from "../menu-select/menu-select";
import { MenuToggleRow } from "../menu-select/menu-toggle-row";
import { ToolbarTrigger } from "../composer/toolbar-trigger";

export interface ModeMenuItem {
  name: string;
  /** The mark, sized by the caller. */
  glyph: ReactNode;
  label: string;
  description: string;
  /** What it does not go with, on a line of its own under the description behind the "?". */
  limit?: string | undefined;
  /** What a person has to know while it is on, such as what it reads: in sight under its row then. */
  notice?: string | undefined;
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

/** How the menu's words wrap: see the note on them above. */
const WRAP = "text-balance break-keep break-words";

/** Words the platform breaks at spaces and punctuation, and between two Chinese ones. */
function Words({ text }: { text: string }) {
  return phrasePieces(text).map((piece, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {piece}
    </Fragment>
  ));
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
        <Fragment key={mode.name}>
          <MenuToggleRow
            size="row"
            glyph={mode.glyph}
            label={mode.label}
            info={
              <>
                <span className={`block ${WRAP}`}>
                  <Words text={mode.description} />
                </span>
                {mode.limit !== undefined && (
                  <span className={`block ${WRAP} mt-1`}>
                    <Words text={mode.limit} />
                  </span>
                )}
              </>
            }
            checked={mode.on}
            onChange={() => onToggle(mode.name)}
            disabled={held}
          />
          {mode.on && !held && mode.notice !== undefined && (
            <p role="status" className={`pb-1 pl-9 pr-3 text-xs ${WRAP} text-fg-muted`}>
              <Words text={mode.notice} />
            </p>
          )}
        </Fragment>
      ))}
      {offers.length > 0 && (
        <div className={modes.length > 0 ? "mt-1 border-t border-line-muted pt-1" : ""}>
          {offers.map((offer) => (
            <button
              key={offer.name}
              type="button"
              disabled={held || offer.adding}
              onClick={() => onAdd?.(offer.name)}
              className={`${menuRowClass} flex items-start gap-2 ${menuRowTone()} disabled:cursor-not-allowed disabled:opacity-60`}
            >
              <span className="mt-0.5 shrink-0 text-fg-muted">{offer.glyph}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-fg">{offer.label}</span>
                <span className={`block ${WRAP} text-xs leading-snug text-fg-muted`}>
                  <Words text={offer.description} />
                </span>
              </span>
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
          className={`mt-1 border-t border-line-muted px-3 pb-1 pt-1.5 text-xs ${WRAP} text-fg-muted`}
        >
          <Words text={note} />
        </p>
      )}
    </Dropdown>
  );
}
