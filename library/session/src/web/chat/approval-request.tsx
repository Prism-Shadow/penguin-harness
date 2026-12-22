/**
 * What a waiting tool call will do, in the middle of its approval card.
 *
 * What runs leads and is there to the character: every argument the call carries, whole, the
 * command first and in the largest type. A long one scrolls in its box, which says how many lines
 * are below and opens whole. A path that leads out of the workspace says so in words under it. The
 * model's own account of the call comes after all of that, small, and named as its word: a sentence
 * like “look at the files” can stand over any command. Characters nobody would have seen are drawn
 * as marks, and one line over the buttons counts them.
 *
 * The approval keys answer once all of this has been in view (approval-keys.ts), so nothing here
 * hides a part of the call behind a press without saying so.
 */
import { useMemo, type ReactNode } from "react";
import { ConfirmationDescription, ConfirmationRequest } from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import type { OutsidePath } from "@prismshadow/penguin-core/interfaces";
import { ExactInline, ExactText, S, shownRequest } from "@prismshadow/penguin-web/internal";
import type { RequestPart } from "@prismshadow/penguin-web/internal";

/** What the reader has to know before deciding: in ink, its mark in the waiting hue. */
function Warning({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-xs font-medium">
      <TriangleAlertIcon aria-hidden className="mt-px size-3.5 shrink-0 text-warning" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  );
}

/** One argument: a box under its name, or beside its name when it is short. The command has no name over it. */
function Part({ label, lines, boxed, command, code, sample, outside }: RequestPart) {
  const empty = lines.length === 1 && lines[0]!.length === 0;
  return (
    <div className={boxed ? "flex flex-col gap-1" : "flex flex-wrap gap-x-3 gap-y-0.5"}>
      <dt className={command ? "sr-only" : "min-w-0 text-xs wrap-anywhere text-muted-foreground"}>
        {label}
      </dt>
      <dd className={boxed ? "min-w-0" : "flex min-w-0 flex-1 basis-40 flex-col gap-0.5 text-xs"}>
        {empty ? (
          <span className="text-muted-foreground">{S.chat.approvalEmpty}</span>
        ) : boxed ? (
          <ExactText
            lines={lines}
            label={label}
            code={code}
            sample={sample}
            size={command ? "default" : "sm"}
          />
        ) : (
          <ExactInline lines={lines} code={code} className="font-mono" />
        )}
        {outside !== undefined && <Warning>{S.chat.approvalOutside(outside)}</Warning>}
      </dd>
    </div>
  );
}

export function ApprovalRequest({
  tool,
  argsJson,
  outside,
}: {
  tool: string;
  /** The call's arguments as sent: whole, never a history window's folded copy. */
  argsJson: string;
  /** The paths the server says lead outside the workspace. */
  outside?: readonly OutsidePath[];
}) {
  const { parts, said, hidden } = useMemo(
    () => shownRequest(tool, argsJson, outside),
    [tool, argsJson, outside],
  );
  return (
    <>
      <ConfirmationRequest>
        {parts.length === 0 ? (
          <p className="text-xs text-muted-foreground">{S.chat.approvalNoArguments}</p>
        ) : (
          <dl className="flex flex-col gap-2">
            {parts.map((part, i) => (
              <Part key={i} {...part} />
            ))}
          </dl>
        )}
      </ConfirmationRequest>
      {said !== null && (
        <ConfirmationDescription className="text-xs">
          {S.chat.approvalSaid} <ExactInline lines={said} />
        </ConfirmationDescription>
      )}
      {hidden > 0 && <Warning>{S.chat.approvalHidden(hidden)}</Warning>}
    </>
  );
}
