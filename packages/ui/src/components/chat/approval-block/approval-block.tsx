/**
 * A tool call waiting on a person's decision: what it will do, and the two buttons that decide it.
 *
 * The block is always on screen while the call waits, whatever its card's collapsed state, so the
 * reader never has to open anything to find what they are approving. What runs leads and is
 * there to the character: every argument the call carries, under its own name, drawn by
 * `ExactText` (nothing joined, shortened or unseen; a long one scrolls in its box and says how many
 * lines are below). A path that leads somewhere the reader would not expect says so in words under
 * it. The model's own account of the call comes after all of that, small, and named as its word:
 * a sentence like "look at the files" can stand over any command.
 *
 * Characters nobody would have seen are drawn as marks, and one line over the buttons counts them.
 *
 * The buttons are words at every breakpoint: an action a person presses reads as "Allow" and
 * "Deny", never as a glyph. Both stay disabled while the decision is being submitted.
 *
 * The amber band names its tone as a notice does and declares itself a tone surface, so on a
 * custom background its tint thins over the image the way a notice's does (wallpaper.css).
 *
 * A call that waits for a reason the person did not choose — a rule of the Project's command
 * policy asks for confirmation whatever the approval mode — says so in one muted line above the
 * buttons, a shield glyph leading it and the longer explanation on hover: a person who set the
 * Session to allow everything would otherwise wonder why this one call stopped.
 */
import { useState } from "react";
import type { ReactNode } from "react";
import { ICON_GAP, ICON_SIZE } from "../../../icon-scale";
import { Button } from "../../actions/button/button";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import { ExactInline, ExactText } from "../../content/exact-text/exact-text";
import type { ExactLine } from "../../content/exact-text/exact-text";

export type ApprovalChoice = "allow" | "deny";

/** The two buttons' words. */
export interface ApprovalLabels {
  allow: string;
  deny: string;
}

export function ApprovalButtons({
  onDecide,
  labels,
}: {
  /** Submits the decision; the buttons stay disabled until it settles. */
  onDecide: (decision: ApprovalChoice) => Promise<void>;
  labels: ApprovalLabels;
}) {
  const [busy, setBusy] = useState(false);

  const decide = async (decision: ApprovalChoice) => {
    setBusy(true);
    try {
      await onDecide(decision);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <Button size="sm" variant="primary" disabled={busy} onClick={() => void decide("allow")}>
        {labels.allow}
      </Button>
      <Button size="sm" disabled={busy} onClick={() => void decide("deny")}>
        {labels.deny}
      </Button>
    </div>
  );
}

/** One argument of the call, whole. */
export interface ApprovalField {
  /** The argument's own name. */
  label: string;
  lines: readonly ExactLine[];
  /** Drawn in a box under its name (a command, a text of several lines), not beside it. */
  boxed?: boolean;
  /** A command or a path: laid out left to right, character by character. */
  code?: boolean;
  /** What the reader has to know about the value: that a path leads outside the workspace. */
  note?: string;
  /** What stands for a value with nothing in it. */
  empty?: string;
}

/** What a waiting call asks of the person: what it will do, and the decision to make. */
export interface ApprovalRequest {
  /** Every argument of the call, what matters most first. */
  fields: readonly ApprovalField[];
  /** What stands in their place when the call carries none. */
  noFields?: string;
  /** What the model says about the call, under the words that name it as the model's. */
  said?: { label: string; lines: readonly ExactLine[] };
  /** How many characters are drawn as marks because they cannot be seen; absent for none. */
  hidden?: string;
  /** Why the call asks when the person's approval mode would not have: the line, and its hover explanation. */
  reason?: { text: string; hint?: string };
  onDecide: (decision: ApprovalChoice) => Promise<void>;
  labels: ApprovalLabels;
}

export interface ApprovalBlockProps extends ApprovalRequest {
  /** The call's name as shown on its row (an alias, when the caller resolves one). */
  name: string;
  /** The tool's own name when `name` is an alias: it stands beside it, for an alias can say anything. */
  toolName?: string;
}

/** A muted line of the block's, its glyph first. */
function NoteLine({
  icon,
  tooltip,
  strong = false,
  children,
}: {
  icon: string;
  tooltip?: string;
  /** Set in the body ink: the reader has to see it before deciding. */
  strong?: boolean;
  children: ReactNode;
}) {
  return (
    <p
      data-tooltip={tooltip}
      className={`flex items-start ${ICON_GAP.row} text-xs ${strong ? "font-medium text-fg" : "text-fg-muted"}`}
    >
      <span className="flex h-4 shrink-0 items-center">
        <GlyphIcon d={icon} size={ICON_SIZE.inlineGlyph} />
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </p>
  );
}

function Field({ label, lines, boxed, code, note, empty }: ApprovalField) {
  const nothing = lines.every((line) => line.length === 0) && lines.length <= 1;
  const name = <dt className="shrink-0 font-mono text-xs leading-5 text-fg-muted">{label}</dt>;
  return (
    <div className={boxed && !nothing ? "" : "flex flex-wrap gap-x-3"}>
      {name}
      <dd
        className={`min-w-0 text-xs leading-5 text-fg ${boxed && !nothing ? "" : "flex-1 basis-40"}`}
      >
        {nothing ? (
          <span className="text-fg-muted">{empty}</span>
        ) : boxed ? (
          <ExactText lines={lines} label={label} code={code} />
        ) : (
          <ExactInline lines={lines} code={code} className="font-mono" />
        )}
        {note !== undefined && (
          <NoteLine icon={ICONS.triangleAlert} strong>
            {note}
          </NoteLine>
        )}
      </dd>
    </div>
  );
}

export function ApprovalBlock({
  name,
  toolName,
  fields,
  noFields,
  said,
  hidden,
  reason,
  onDecide,
  labels,
}: ApprovalBlockProps) {
  return (
    <div
      data-wallpaper-surface="tone"
      data-tone="warning"
      className="space-y-2 border-t border-line-muted bg-tone-attention-bg px-3 py-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 break-all rounded-md bg-surface px-1.5 py-0.5 font-mono text-xs font-semibold text-fg">
          {name}
        </span>
        {toolName !== undefined && (
          <span className="min-w-0 break-all font-mono text-xs text-fg-muted">{toolName}</span>
        )}
      </div>
      {fields.length > 0 ? (
        <dl className="space-y-1">
          {fields.map((field, i) => (
            <Field key={i} {...field} />
          ))}
        </dl>
      ) : (
        noFields !== undefined && <p className="text-xs text-fg-muted">{noFields}</p>
      )}
      {said !== undefined && (
        <p className="text-xs text-fg-muted">
          {said.label} <ExactInline lines={said.lines} />
        </p>
      )}
      {hidden !== undefined && (
        <NoteLine icon={ICONS.eyeOff} strong>
          {hidden}
        </NoteLine>
      )}
      {reason !== undefined && (
        <NoteLine icon={ICONS.shieldAlert} tooltip={reason.hint}>
          {reason.text}
        </NoteLine>
      )}
      <ApprovalButtons onDecide={onDecide} labels={labels} />
    </div>
  );
}
