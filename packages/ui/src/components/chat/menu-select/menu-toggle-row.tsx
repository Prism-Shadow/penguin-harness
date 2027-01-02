/**
 * An on/off setting inside a menu panel: the settings rows a `MenuSelect` footer holds under its
 * rule (the composer's "+" menu). One line in the menu's small rung, laid out like the menu's
 * rows: the leading glyph, the name with its "?" beside it, and the switch at the end.
 *
 * What the setting means and what it changes sit behind the "?", never on screen under the name:
 * a menu is opened many times and read once, and a paragraph under one row pushes every row
 * below it down on each visit. There is no description slot to put one in. A touch screen opens
 * the "?" with a tap, so nothing here depends on hover, and the open text keeps clear of the row,
 * so the switch it explains stays in sight.
 *
 * The name is a `<label>` for the switch, so a tap on the words flips it as the switch does; the
 * "?" stands outside that label, because a label names its first labelable descendant and would
 * otherwise retarget onto the disclosure button. A flip keeps the menu open (a setting, not an
 * action) and commits at once.
 *
 * `size="row"` is the same row where the switches are the menu itself, not settings under its
 * rule (the composer's mode menu): the name in the body size and full ink, on a menu row's
 * padding, with the caller's own mark.
 */
import { useId, useRef } from "react";
import type { ReactNode } from "react";
import { ICON_GAP } from "../../../icon-scale";
import { Switch } from "../../forms/switch/switch";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { InfoPopover } from "../../overlays/info-popover/info-popover";

const SIZE = {
  footer: { row: "py-1 text-xs", name: "text-fg-muted" },
  row: { row: "py-1.5 text-sm", name: "text-fg" },
} as const;

export function MenuToggleRow({
  glyph,
  label,
  info,
  checked,
  onChange,
  disabled,
  size = "footer",
}: {
  /** The leading mark: a registry path, drawn muted like a menu row's glyph, or a mark the caller sized. */
  glyph?: string | ReactNode;
  label: string;
  /** What the setting means and changes, disclosed by the "?" beside the name. */
  info?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  size?: keyof typeof SIZE;
}) {
  const switchId = useId();
  const rowRef = useRef<HTMLDivElement>(null);
  return (
    <div ref={rowRef} className={`flex w-full items-center gap-2 px-3 ${SIZE[size].row}`}>
      {/* Not marked decorative: the footer's other rows keep their glyphs in every theme, and
          this one must stay in their column. */}
      {typeof glyph === "string" ? (
        <GlyphIcon d={glyph} className="text-fg-subtle" />
      ) : (
        glyph !== undefined && <span className="shrink-0 text-fg-muted">{glyph}</span>
      )}
      <span className={`flex min-w-0 flex-1 items-center ${ICON_GAP.row}`}>
        <label
          htmlFor={switchId}
          className={`min-w-0 truncate ${SIZE[size].name} ${disabled ? "opacity-60" : "cursor-pointer"}`}
        >
          {label}
        </label>
        {info !== undefined && (
          <InfoPopover label={label} rowRef={rowRef}>
            {info}
          </InfoPopover>
        )}
      </span>
      <Switch
        id={switchId}
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        aria-label={label}
      />
    </div>
  );
}
