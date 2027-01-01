/**
 * A tool call waiting on a person's decision: what it will do, and the two buttons that decide it.
 *
 * The block is always on screen while the call waits, whatever its card's collapsed state, so the
 * reader never has to open anything to find what they are approving. What runs leads, to the
 * character and under each argument's own name (`ExactText`). The model's own account of the call
 * comes after it, named as its word: "look at the files" can stand over any command. What the
 * reader has to know about a call of any length stands next to the buttons (`warnings`).
 *
 * The buttons are words at every breakpoint: an action a person presses reads as "Allow" and
 * "Deny", never as a glyph. Both stay disabled while the decision is being submitted. A press in
 * the first 0.7 s of a question decides nothing and rings them: a question can come up right under
 * the pointer, and the second of two quick presses was not meant for it.
 *
 * The amber band names its tone as a notice does and declares itself a tone surface, so on a
 * custom background its tint thins over the image the way a notice's does (wallpaper.css).
 *
 * A call can wait although the approval mode would have answered it by itself — a Project's
 * command-policy rule sent it to a person. Then the caller hands `reason`: one line above the
 * buttons, a shield glyph leading it and the longer explanation on hover: a person who set the
 * Session to allow everything would otherwise wonder why this one call stopped.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ICON_GAP, ICON_SIZE } from "../../../icon-scale";
import { Button } from "../../actions/button/button";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import { ExactLines, ExactText } from "../../content/exact-text/exact-text";
import type { ExactField, ExactLine } from "../../content/exact-text/exact-text";

/** How long a question stands before a press answers it. */
const STOOD_MS = 700;

export type ApprovalChoice = "allow" | "deny";

export interface ApprovalLabels {
  allow: string;
  deny: string;
}

/** The two buttons of one question; another question is another element (a `key` of its own). */
export function ApprovalButtons({
  onDecide,
  labels,
}: {
  /** Submits the decision; the buttons stay disabled until it settles. */
  onDecide: (decision: ApprovalChoice) => Promise<void>;
  labels: ApprovalLabels;
}) {
  const since = useRef(0);
  useEffect(() => void (since.current = performance.now()), []);
  const [busy, setBusy] = useState(false);
  const [early, setEarly] = useState(false);

  const decide = async (decision: ApprovalChoice) => {
    if (performance.now() - since.current < STOOD_MS) {
      setEarly(true);
      setTimeout(() => setEarly(false), STOOD_MS);
      return;
    }
    setBusy(true);
    try {
      await onDecide(decision);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`flex w-fit items-center gap-2 rounded-md ${early ? "ring-2 ring-accent" : ""}`}
    >
      <Button size="sm" variant="primary" disabled={busy} onClick={() => void decide("allow")}>
        {labels.allow}
      </Button>
      <Button size="sm" disabled={busy} onClick={() => void decide("deny")}>
        {labels.deny}
      </Button>
    </div>
  );
}

/** A line next to the buttons, its glyph first. */
function ApprovalNote({
  icon = ICONS.triangleAlert,
  tooltip,
  children,
}: {
  icon?: string;
  tooltip?: string;
  children: ReactNode;
}) {
  return (
    <p data-tooltip={tooltip} className={`flex items-center ${ICON_GAP.row} text-xs text-fg`}>
      <GlyphIcon d={icon} size={ICON_SIZE.inlineGlyph} />
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </p>
  );
}

/** What a waiting call asks of the person: what it will do, and the decision to make. */
export interface ApprovalRequest {
  /** The question's id: the same call asked again is another question. */
  id?: string;
  /** Every argument of the call, whole. */
  fields: readonly ExactField[];
  /** What the model says about the call, under the words that name it as the model's. */
  said?: { label: string; lines: readonly ExactLine[] };
  /** What the reader has to know before deciding, a line each. */
  warnings?: readonly string[];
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

export function ApprovalBlock({
  name,
  toolName,
  id,
  fields,
  said,
  warnings = [],
  reason,
  onDecide,
  labels,
}: ApprovalBlockProps) {
  return (
    <div
      data-wallpaper-surface="tone"
      data-tone="warning"
      data-approval=""
      className="space-y-2 border-t border-line-muted bg-tone-attention-bg px-3 py-2"
    >
      <div className="flex flex-wrap items-center gap-2 font-mono text-xs break-all">
        <span className="rounded-md bg-surface px-1.5 py-0.5 font-semibold text-fg">{name}</span>
        {toolName !== undefined && <span className="text-fg-muted">{toolName}</span>}
      </div>
      <ExactText fields={fields} label={name} />
      {said !== undefined && (
        <div className="text-xs text-fg-muted">
          {said.label} <ExactLines lines={said.lines} />
        </div>
      )}
      {warnings.map((line) => (
        <ApprovalNote key={line}>{line}</ApprovalNote>
      ))}
      {reason !== undefined && (
        <ApprovalNote icon={ICONS.shieldAlert} tooltip={reason.hint}>
          {reason.text}
        </ApprovalNote>
      )}
      <ApprovalButtons key={id} onDecide={onDecide} labels={labels} />
    </div>
  );
}
