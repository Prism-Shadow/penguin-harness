/**
 * What a waiting tool call will do, in the middle of its approval card.
 *
 * What runs leads and is there to the character: every argument the call carries, whole, the
 * command first and in the largest type. A long one scrolls in its box, which says how many lines
 * are below and opens whole. The model's own account of the call comes after all of that, small,
 * and named as its word: a sentence like “look at the files” can stand over any command. A long
 * one scrolls in three rows, so that it never takes the call's place beside the buttons.
 *
 * A conversation stands at its end, so of a tall card the buttons are in sight first. What a person
 * has to know about a call of any length therefore stands next to them: that a path leads out of
 * the workspace and where to, that an argument is named twice, how many characters nobody would have
 * seen are drawn as marks, and,
 * in the buttons' own row (`RequestStart`), that the call starts further up.
 *
 * The approval keys answer once all of this has been in view (approval-keys.ts), so nothing here
 * hides a part of the call behind a press without saying so.
 */
import { useEffect, useMemo, useState, type ReactNode, type RefObject } from "react";
import { Button, ConfirmationDescription, ConfirmationRequest, cn } from "@prismshadow/penguin-kit";
import { ArrowUpIcon, TriangleAlertIcon } from "lucide-react";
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
function Part({ label, lines, boxed, rows, command, code, sample }: RequestPart) {
  const empty = lines.length === 1 && lines[0]!.length === 0;
  return (
    <div className={boxed ? "flex flex-col gap-1" : "flex flex-wrap gap-x-3 gap-y-1"}>
      <dt className={command ? "sr-only" : "min-w-0 text-xs wrap-anywhere text-muted-foreground"}>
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
            size={command ? "default" : "sm"}
          />
        ) : (
          <ExactInline lines={lines} code={code} className="font-mono" />
        )}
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
  const request = useMemo(() => shownRequest(tool, argsJson, outside), [tool, argsJson, outside]);
  const { parts, said, saidBoxed, repeated, hidden } = request;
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
      {said !== null &&
        (saidBoxed ? (
          <div className="flex flex-col gap-1 text-xs text-muted-foreground">
            {S.chat.approvalSaid}
            <ExactText lines={said} label={S.chat.approvalSaid} sample rows={3} size="sm" />
          </div>
        ) : (
          <ConfirmationDescription className="text-xs">
            {S.chat.approvalSaid} <ExactInline lines={said} />
          </ConfirmationDescription>
        ))}
      {request.outside.map(({ path, moved }, i) => (
        <Warning key={i}>{(moved ? S.chat.approvalMoved : S.chat.approvalOutside)(path)}</Warning>
      ))}
      {repeated !== "" && <Warning>{S.chat.approvalRepeated(repeated)}</Warning>}
      {hidden > 0 && <Warning>{S.chat.approvalHidden(hidden)}</Warning>}
    </>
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
 * The buttons' row: too narrow for the start's arrow beside them, they show no keys. Its widths, here
 * and below, are in `em`, as the words grow with the text's size.
 */
export const ANSWERS =
  "@container/answers @max-[28em]/answers:[&_[data-slot=confirmation-action-key]]:hidden";

/**
 * In the buttons' row while the start of `card` is above what is in sight: says so, and brings it.
 * It stands beside the buttons and moves none of them as it comes and goes: where its words would
 * wrap the row it is its arrow alone, and where even that would, it keeps its place all the time.
 */
export function RequestStart({ card }: { card: RefObject<HTMLElement | null> }) {
  const [above, setAbove] = useState(false);
  useEffect(() => {
    const el = card.current;
    // The call begins under the title: with that in sight nothing of it is missing.
    const title = el?.querySelector("[data-slot=confirmation-title]");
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
      variant="outline"
      className={cn(
        "me-auto rounded-full px-2.5 @min-[33em]/answers:px-3",
        !above && "invisible @min-[16em]/answers:hidden",
      )}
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
      <ArrowUpIcon />
      <span className="sr-only @min-[33em]/answers:not-sr-only">{S.chat.approvalStart}</span>
    </Button>
  );
}
