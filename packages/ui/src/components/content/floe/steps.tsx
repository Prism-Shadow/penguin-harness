/**
 * A sequence. `Steps` are things to do, numbered, each marked by where it stands when the reply
 * says so; a `Timeline` is things that happened or will, each on its time. Both keep a mark column
 * and one line down it, so they read as one thread rather than a list.
 */
import type { ReactNode } from "react";
import type { FloeEventProps, FloeStatus, FloeStepProps } from "@prismshadow/floe";
import { ICON_SIZE } from "../../../icon-scale";
import { Badge } from "../../feedback/badge/badge";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import { Evidence, hasEvidence } from "./evidence";
import { useFloeStrings } from "./host";
import type { FloeStrings } from "./strings";
import { TONE_NAME } from "./tone";

const statusWord = (status: FloeStatus, t: FloeStrings) =>
  status === "done" ? t.statusDone : status === "now" ? t.statusNow : t.statusTodo;

export function Step({
  title,
  status,
  children,
}: FloeStepProps & {
  children?: ReactNode;
}) {
  const t = useFloeStrings();
  return (
    <li className="floe-thread-item" data-status={status}>
      <span className="floe-step-mark" aria-hidden="true">
        {status === "done" && <GlyphIcon d={ICONS.check} size={ICON_SIZE.rowMark} />}
      </span>
      <div className="floe-thread-body">
        {(title !== undefined || status !== undefined) && (
          <div className="floe-thread-title">
            <span className="min-w-0">{title}</span>
            {status !== undefined && <span className="sr-only">{statusWord(status, t)}</span>}
            {status === "now" && (
              <Badge tone="info">
                <span aria-hidden="true">{t.statusNow}</span>
              </Badge>
            )}
          </div>
        )}
        {children}
      </div>
    </li>
  );
}

export function TimelineEvent({
  children,
  ...props
}: FloeEventProps & {
  children?: ReactNode;
}) {
  const t = useFloeStrings();
  const { time, title, status, tone } = props;
  return (
    <li className="floe-thread-item" data-status={status} data-tone={tone && TONE_NAME[tone]}>
      <span className="floe-event-mark" aria-hidden="true" />
      <div className="floe-thread-body">
        {time !== undefined && <div className="floe-note tabular-nums">{time}</div>}
        {(title !== undefined || status !== undefined) && (
          <div className="floe-thread-title">
            <span className="min-w-0">{title}</span>
            {status !== undefined && <span className="sr-only">{statusWord(status, t)}</span>}
          </div>
        )}
        {children}
        {hasEvidence(props) && <Evidence {...props} />}
      </div>
    </li>
  );
}
