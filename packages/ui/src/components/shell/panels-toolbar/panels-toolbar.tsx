/**
 * The toolbar's dock switcher: one icon toggle per dock edge, each pulling its dock open or
 * putting it away. A toggle is `aria-expanded` while its dock is on screen, and may carry an
 * attention dot for something waiting inside that dock. Everything a dock holds — its tabs, its
 * add menu, its picker — lives on the dock itself, so this stays a row of toggles.
 *
 * A toggle with nothing to open yet (`unavailable`) stays in its place, muted, and its tooltip
 * says why; it is `aria-disabled` rather than `disabled`, since a disabled button hears no
 * pointer and could never show that reason.
 */
import type { HTMLAttributes } from "react";
import { ICON_SIZE } from "../../../icon-scale";
import { Dot } from "../../icons/dot/dot";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";

export interface PanelsToolbarToggle {
  /** Stable id: the toggle's test id is `dock-toggle-<key>`. */
  key: string;
  /** The accessible name, and the tooltip when `tooltip` is absent. */
  label: string;
  /** The tooltip, when it says more than the name (the name with its shortcut). */
  tooltip?: string;
  /** The glyph's path, from the icon registry. */
  glyph: string;
  /** The dock is on screen. */
  active: boolean;
  /** An attention dot beside the glyph (a pending approval inside that dock). */
  badge?: boolean;
  /**
   * How many things inside wait for the reader, on the toggle's corner; none for 0. It takes no
   * room of its own, so a changing number moves nothing.
   */
  count?: number;
  /** Nothing to open yet: the toggle does nothing, and `tooltip` should say why. */
  unavailable?: boolean;
  onToggle: () => void;
}

export interface PanelsToolbarProps extends HTMLAttributes<HTMLDivElement> {
  toggles: readonly PanelsToolbarToggle[];
}

export function PanelsToolbar({ toggles, className = "", ...rest }: PanelsToolbarProps) {
  return (
    <div
      data-testid="panels-toolbar"
      {...rest}
      className={`flex shrink-0 items-center gap-1 ${className}`}
    >
      {toggles.map((toggle) => (
        <button
          key={toggle.key}
          type="button"
          aria-expanded={toggle.active}
          aria-disabled={toggle.unavailable === true ? true : undefined}
          onClick={toggle.unavailable === true ? undefined : toggle.onToggle}
          data-tooltip={toggle.tooltip ?? toggle.label}
          aria-label={toggle.count ? `${toggle.label} (${toggle.count})` : toggle.label}
          data-testid={`dock-toggle-${toggle.key}`}
          className={`relative flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors duration-150 ${
            toggle.unavailable === true
              ? "cursor-not-allowed text-fg-subtle opacity-60"
              : toggle.active
                ? "bg-control-selected text-fg"
                : "text-fg-muted hover:bg-control-hover hover:text-fg"
          }`}
        >
          <GlyphIcon d={toggle.glyph} size={ICON_SIZE.iconButton} />
          {toggle.badge === true && <Dot tone="attention" />}
          {toggle.count !== undefined && toggle.count > 0 && (
            <span className="absolute -right-0.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-tone-attention-emphasis px-1 text-[10px] font-medium leading-none tabular-nums text-tone-attention-emphasis-fg">
              {toggle.count > 99 ? "99+" : toggle.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
