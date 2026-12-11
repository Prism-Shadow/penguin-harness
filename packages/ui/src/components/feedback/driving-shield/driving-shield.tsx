/**
 * The shield over a page an agent is driving, while the user's input to it is blocked: it lies
 * over the whole box the page is drawn in (the owner places that box) and takes every press,
 * scroll and context menu before the page gets it.
 *
 * Nothing on it covers the page while the user only watches. Once the pointer is over the page,
 * or the keyboard focus moves into the shield, a notice comes up at the top centre: what is going
 * on ("An agent is operating this page") and the one way to change it ("Take control"). It goes
 * again when the pointer leaves. Over the page the pointer is a "not allowed" cursor, and a press
 * there brings the notice back in with the theme's entrance, pointing the user at the button. The
 * notice's button stays in the Tab order while it is hidden, and focusing it shows it.
 */
import { useState } from "react";
import type { PointerEvent } from "react";
import { Button } from "../../actions/button/button";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import { ICON_SIZE } from "../../../icon-scale";

export interface DrivingShieldProps {
  /** What is going on, one line: "An agent is operating this page". */
  notice: string;
  /** The button that takes the page from the agent: "Take control". */
  actionLabel: string;
  /** The button's tooltip: what pressing it does. */
  actionHint?: string;
  onAction: () => void;
  /** Shows the notice without the pointer over the page: a preview (the component library). */
  showNotice?: boolean;
}

export function DrivingShield({
  notice,
  actionLabel,
  actionHint,
  onAction,
  showNotice = false,
}: DrivingShieldProps) {
  // Each press on the page counts once: the notice is keyed on it and enters again.
  const [presses, setPresses] = useState(0);
  const pressed = (event: PointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    setPresses((n) => n + 1);
  };
  return (
    <div
      data-testid="driving-shield"
      {...(showNotice ? { "data-notice": "shown" } : {})}
      className="ui-driving-shield absolute inset-0"
      onPointerDown={pressed}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center px-3">
        <div
          key={presses}
          data-testid="driving-shield-notice"
          data-presses={presses}
          {...(presses > 0 ? { "data-presence": "enter", "data-side": "top" } : {})}
          className="ui-driving-notice ui-glass pointer-events-auto flex max-w-full items-center gap-2 rounded-md border border-line bg-overlay py-1 pl-3 pr-1 text-sm text-fg shadow-lg"
        >
          <GlyphIcon
            d={ICONS.robot}
            size={ICON_SIZE.rowLead}
            className="shrink-0 text-tone-success-fg"
          />
          <span className="min-w-0 leading-snug">{notice}</span>
          <Button
            size="sm"
            variant="primary"
            {...(actionHint !== undefined ? { title: actionHint } : {})}
            leading={<GlyphIcon d={ICONS.hand} size={ICON_SIZE.rowLead} />}
            data-testid="driving-shield-take-control"
            className="shrink-0"
            onClick={onAction}
          >
            {actionLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
