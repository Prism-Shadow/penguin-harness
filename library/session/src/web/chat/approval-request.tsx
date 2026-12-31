/**
 * What a waiting call will do. First what a person must know: a path out of the Workspace, an
 * argument named twice, characters nobody would have seen. Then the call itself, whole and to the
 * character; a long one scrolls in its box, which says how much is below. Last and small what the
 * model says of it, as its word: a sentence like "look at the files" can stand over any command. A
 * conversation stands at its end, so of a tall card the buttons are in sight first: their row says
 * that the call starts further up (`RequestStart`).
 */
import { useEffect, useMemo, useState, type RefObject } from "react";
import {
  Button,
  ConfirmationDescription,
  ConfirmationRequest,
  ConfirmationTitle,
  ConfirmationWarning,
} from "@prismshadow/penguin-kit";
import { ArrowUpIcon, TriangleAlertIcon } from "lucide-react";
import type { OutsidePath } from "@prismshadow/penguin-core/interfaces";
import {
  ExactDiff,
  ExactInline,
  ExactText,
  S,
  shownRequest,
} from "@prismshadow/penguin-web/internal";
import type { RequestPart, ShownRequest } from "@prismshadow/penguin-web/internal";

/** One argument: a box under its name, or beside its name when it is short. What leads needs none. */
function Part({ label, lines, boxed, rows, lead, code, sample }: RequestPart) {
  const empty = lines.length === 1 && lines[0]!.length === 0;
  return (
    <div className={boxed ? "flex flex-col gap-1" : "flex flex-wrap gap-x-3 gap-y-1"}>
      <dt className={lead ? "sr-only" : "min-w-0 text-xs wrap-anywhere text-muted-foreground"}>
        {label}
      </dt>
      <dd className={boxed ? "min-w-0" : "min-w-0 flex-1 basis-40 text-xs"}>
        {empty ? (
          <span className="text-muted-foreground">{S.chat.approvalEmpty}</span>
        ) : boxed ? (
          <ExactText
            lines={lines}
            label={label}
            code={code}
            sample={sample}
            rows={rows}
            size={lead ? "default" : "sm"}
          />
        ) : (
          <ExactInline lines={lines} code={code} className="font-mono" />
        )}
      </dd>
    </div>
  );
}

/** What a person has to know before they decide, one sentence each. */
function warningsOf({ outside, repeated, hidden }: ShownRequest): string[] {
  return [
    ...outside.map(({ path, moved, named }) =>
      moved
        ? S.chat.approvalMoved(path)
        : named
          ? S.chat.approvalOutsideNamed
          : S.chat.approvalOutside(path),
    ),
    ...(repeated === "" ? [] : [S.chat.approvalRepeated(repeated)]),
    ...(hidden === 0 ? [] : [S.chat.approvalHidden(hidden)]),
  ];
}

export function ApprovalRequest({
  tool,
  argsJson,
  outside,
  rule,
}: {
  tool: string;
  /** The call's arguments as sent: whole, never a history window's folded copy. */
  argsJson: string;
  /** The paths the server says lead outside the workspace. */
  outside?: readonly OutsidePath[];
  /** The command-policy rule that asked, where it was not the approval mode. */
  rule?: string | undefined;
}) {
  const request = useMemo(() => shownRequest(tool, argsJson, outside), [tool, argsJson, outside]);
  const { question, parts, edit, said, saidBoxed } = request;
  const leads = parts.filter((part) => part.lead);
  const rest = parts.filter((part) => !part.lead);
  return (
    <>
      <ConfirmationTitle>
        {question.before}
        {question.name !== null && <ExactInline lines={[question.name]} code />}
        {question.after}
      </ConfirmationTitle>
      {rule !== undefined && (
        <ConfirmationDescription title={S.chat.approvalPolicyReasonHint}>
          {S.chat.approvalPolicyReason[0]}
          <code className="font-mono">{rule}</code>
          {S.chat.approvalPolicyReason[1]}
        </ConfirmationDescription>
      )}
      {warningsOf(request).map((words) => (
        <ConfirmationWarning key={words}>{words}</ConfirmationWarning>
      ))}
      <ConfirmationRequest>
        {parts.length === 0 && edit === null ? (
          <p className="text-xs text-muted-foreground">{S.chat.approvalNoArguments}</p>
        ) : (
          <div className="flex flex-col gap-3">
            {leads.length > 0 && <Parts parts={leads} />}
            {edit !== null && <ExactDiff {...edit} label={S.chat.toolParamChange} />}
            {rest.length > 0 && <Parts parts={rest} />}
          </div>
        )}
      </ConfirmationRequest>
      {said !== null &&
        (saidBoxed ? (
          <div className="flex flex-col gap-1 text-xs text-muted-foreground">
            {S.chat.approvalSaid}
            <ExactText lines={said} label={S.chat.approvalSaid} sample rows={3} size="sm" />
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {S.chat.approvalSaid}
            <ExactInline lines={said} />
          </p>
        ))}
    </>
  );
}

function Parts({ parts }: { parts: readonly RequestPart[] }) {
  return (
    <dl className="flex flex-col gap-2">
      {parts.map((part, i) => (
        <Part key={i} {...part} />
      ))}
    </dl>
  );
}

/** What lies over a conversation's top edge: the head of a work group that stays while it scrolls. */
export const HEAD = 56;

/** The box `el` scrolls in; null for the window. */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  let box = el.parentElement;
  while (box !== null && !/auto|scroll/.test(getComputedStyle(box).overflowY)) {
    box = box.parentElement;
  }
  return box;
}

/**
 * In the row of the buttons while the start of `card` is out of sight: says so, or that a warning
 * stands there, and brings it. It keeps its room, so no button moves.
 */
export function RequestStart({ card }: { card: RefObject<HTMLElement | null> }) {
  const [above, setAbove] = useState(false);
  const [warns, setWarns] = useState(false);
  useEffect(() => {
    const el = card.current;
    // The call begins under the title: with that in sight nothing of it is missing.
    const title = el?.querySelector("[data-slot=confirmation-title]");
    setWarns(el?.querySelector("[data-slot=confirmation-warning]") != null);
    if (!el || !title || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        // The newest: a quick scroll reports a title twice at once.
        const entry = entries.at(-1);
        if (!entry) return;
        const { isIntersecting, boundingClientRect: at, rootBounds } = entry;
        setAbove(!isIntersecting && at.top < (rootBounds?.top ?? 0));
      },
      { root: scrollerOf(el), rootMargin: `-${HEAD}px 0px 0px` },
    );
    observer.observe(title);
    return () => observer.disconnect();
  }, [card]);
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className={above ? "me-auto" : "invisible me-auto"}
      onClick={() => {
        const el = card.current;
        if (el === null) return;
        // The button goes once the start is in sight; the focus goes there with the eye.
        el.focus({ preventScroll: true });
        const by = el.getBoundingClientRect().top - HEAD;
        const box = scrollerOf(el);
        (box ?? window).scrollBy({ top: by - (box?.getBoundingClientRect().top ?? 0) });
      }}
    >
      {warns ? <TriangleAlertIcon className="text-warning-mark" /> : <ArrowUpIcon />}
      {/* A phone's card has room for the mark alone: the two answers stay in one row. */}
      <span className="@max-sm:sr-only">
        {warns ? S.chat.approvalStartWarns : S.chat.approvalStart}
      </span>
    </Button>
  );
}
