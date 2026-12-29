/**
 * A part of a page could not be read: an alert in the part's own place, never beside grey blocks
 * that wait for nothing, with Retry. While it stands, what the server's trouble may have refused is
 * asked for again by itself (lib/ask-again.ts), and the answer takes it away.
 *
 * The one who shows it keeps the failure until a read succeeds: cleared at the start of a try, the
 * alert would blink and drop the focus of the button that was just pressed.
 */
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { CircleAlertIcon } from "lucide-react";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@prismshadow/penguin-kit";
import { mayPass, useAskAgain } from "../../lib/ask-again";
import { failureNode, type FailureContext } from "../../lib/failure";
import { S } from "../../lib/strings";
import type { SessionListFailure } from "../../state/sessions";
import { ListRetry } from "./list-failed";

/** What takes the focus of a Retry that went with the failure: the part of the page around it. */
const AROUND = '[role="tabpanel"], [role="dialog"], [tabindex="-1"]';

/** Gives the focus to the part of the page around `box` when `box` goes with the focus in it. */
export function useFocusAround(box: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null) return;
    return () => {
      if (!el.contains(document.activeElement)) return;
      const place = el.parentElement?.closest<HTMLElement>(AROUND);
      queueMicrotask(() => {
        if (!el.isConnected && document.activeElement === document.body)
          place?.focus({ preventScroll: true });
      });
    };
  }, [box]);
}

export interface ReadFailedProps {
  /** What could not be read, in the reader's words: "Couldn't load the machines". */
  title: string;
  cause: unknown;
  /** The same in English for the report, and what to keep out of it. */
  context: FailureContext & { what: string };
  /** Reads it again; settles once it is answered. */
  onRetry: () => Promise<unknown>;
  /** The whole page or pane stands empty without it: said in its middle, not in a line. */
  whole?: boolean;
  className?: string;
}

export function ReadFailed({
  title,
  cause,
  context,
  onRetry,
  whole = false,
  className,
}: ReadFailedProps) {
  const box = useRef<HTMLDivElement>(null);
  useAskAgain(mayPass(cause) ? title : null, () => void onRetry());
  useFocusAround(box);
  const reason: ReactNode = failureNode(cause, context);
  const retry = <ListRetry size="sm" onRetry={async () => void (await onRetry())} />;
  if (whole) {
    return (
      <Empty ref={box} role="alert" data-read-failed="" className={className}>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CircleAlertIcon />
          </EmptyMedia>
          <EmptyTitle>{title}</EmptyTitle>
          <EmptyDescription>{reason}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>{retry}</EmptyContent>
      </Empty>
    );
  }
  return (
    <Alert ref={box} variant="destructive" data-read-failed="" className={className}>
      <CircleAlertIcon />
      <AlertTitle>{title}</AlertTitle>
      {/* Not balanced: beside a link, two halves of a short sentence leave a phone's card half empty. */}
      <AlertDescription className="text-wrap">{reason}</AlertDescription>
      <AlertAction>{retry}</AlertAction>
    </Alert>
  );
}

const LIST = {
  projects: "the list of Projects could not be loaded",
  agents: "the list of Agents could not be loaded",
  chats: "the list of conversations could not be loaded",
} as const;

/** A list no page can do without, in its place in the sidebar; the state reads it again itself. */
export function ListFailedAlert({
  failure: { of, cause, retry },
}: {
  failure: SessionListFailure;
}) {
  return (
    <ListFailedNotice of={of} onRetry={retry}>
      {failureNode(cause, { text: S.listFailed[of], what: LIST[of] })}
    </ListFailedNotice>
  );
}

/** The same where the reason is in words already: a machine's list, a dialog that needs one. */
export function ListFailedNotice({
  of,
  onRetry,
  children,
}: {
  of: SessionListFailure["of"];
  onRetry: () => Promise<void>;
  children: ReactNode;
}) {
  return (
    <Alert variant="destructive" data-list-failed={of}>
      <CircleAlertIcon />
      <AlertDescription>{children}</AlertDescription>
      <AlertAction>
        <ListRetry size="xs" onRetry={onRetry} />
      </AlertAction>
    </Alert>
  );
}
