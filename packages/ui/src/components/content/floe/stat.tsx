/**
 * A figure: its label, the figure itself, and when there is a value before it, that value and the
 * difference. The direction is said by an arrow and a signed amount; the colour only repeats it,
 * and only when the reply says which direction is good.
 */
import { formatChange, formatFigure } from "@prismshadow/floe";
import type { FloeStatProps } from "@prismshadow/floe";
import { ICON_SIZE } from "../../../icon-scale";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import { Evidence, hasEvidence } from "./evidence";
import { useFloeHost, useFloeStrings } from "./host";
import { TONE_INK } from "./tone";

export type ChangeDirection = "up" | "down" | "same";

/** A difference: an arrow, the signed amount, and the ink its meaning gives it. */
export function Change({
  text,
  direction,
  good,
}: {
  text: string;
  direction: ChangeDirection;
  /** Good news, bad news, or neither when unknown. */
  good?: boolean;
}) {
  const ink =
    direction === "same" || good === undefined
      ? "text-fg-muted"
      : good
        ? "text-tone-success-fg"
        : "text-tone-danger-fg";
  return (
    <span
      data-direction={direction}
      className={`inline-flex items-center gap-1 font-medium whitespace-nowrap tabular-nums ${ink}`}
    >
      {direction !== "same" && (
        <GlyphIcon
          d={direction === "up" ? ICONS.arrowUp : ICONS.arrowDown}
          size={ICON_SIZE.rowMark}
        />
      )}
      {text}
    </span>
  );
}

export function Stat(props: FloeStatProps) {
  const { lang } = useFloeHost();
  const t = useFloeStrings();
  const { label, value, from, better, note, tone } = props;
  const shown = formatFigure(value, props, lang);
  const change =
    from !== undefined && typeof value === "number"
      ? formatChange(from, value, props, lang)
      : undefined;
  return (
    <div data-floe="Stat" className="floe-stat">
      {label !== undefined && <div className="floe-stat-label">{label}</div>}
      <div
        data-figure
        className={`floe-figure ${tone === undefined ? "text-fg-emphasis" : TONE_INK[tone]}`}
      >
        {shown}
      </div>
      {change !== undefined && from !== undefined && (
        <div className="floe-stat-change">
          <Change
            text={change.text}
            direction={change.direction}
            {...(better !== undefined ? { good: change.direction === better } : {})}
          />
          <span className="text-fg-muted">{t.from(formatFigure(from, props, lang))}</span>
        </div>
      )}
      {note !== undefined && <div className="floe-note">{note}</div>}
      {hasEvidence(props) && <Evidence {...props} />}
    </div>
  );
}
