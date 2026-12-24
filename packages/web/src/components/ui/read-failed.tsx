/**
 * A part of a page could not be read: an alert in the part's own place, never beside grey blocks
 * that wait for nothing, with Retry. While it stands, what the server's trouble may have refused is
 * asked for again by itself (lib/use-ask-again.ts), and the answer takes it away.
 *
 * The one who shows it keeps the failure until a read succeeds: cleared at the start of a try, the
 * alert would blink and drop the focus of the button that was just pressed.
 */
import { useLayoutEffect, useRef, type ReactNode } from "react";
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
import { failureNode, type FailureContext } from "../../lib/failure";
import { mayPass, useAskAgain } from "../../lib/use-ask-again";
import { ListRetry } from "./list-failed";

/** What takes the focus of a Retry that went with the failure: the part of the page around it. */
const AROUND = '[role="tabpanel"], [role="dialog"], [tabindex="-1"]';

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
  useLayoutEffect(() => {
    const el = box.current!;
    return () => {
      if (!el.contains(document.activeElement)) return;
      const place = el.parentElement?.closest<HTMLElement>(AROUND);
      queueMicrotask(() => {
        if (!el.isConnected && document.activeElement === document.body)
          place?.focus({ preventScroll: true });
      });
    };
  }, []);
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
      <AlertDescription>{reason}</AlertDescription>
      <AlertAction>{retry}</AlertAction>
    </Alert>
  );
}
