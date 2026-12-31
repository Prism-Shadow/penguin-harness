/**
 * Something could not be read: said in its own place, never as if there were none, and never beside
 * grey blocks that wait for nothing, with Retry. It is asked for again by itself as well
 * (lib/ask-again.ts), and the answer takes this away.
 *
 * Who shows it keeps the failure until a read succeeds: cleared at the start of a try, the alert
 * would blink and drop the focus of the button that was just pressed.
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";
import { CircleAlertIcon, CircleXIcon } from "lucide-react";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Spinner,
} from "@prismshadow/penguin-kit";
import { mayPass, useAskAgain } from "../../lib/ask-again";
import { failureNode, type FailureContext } from "../../lib/failure";
import { S } from "../../lib/strings";
import type { SessionListFailure } from "../../state/sessions";

/** How long a press is seen to ask, at least: the same refusal is back within a frame or two. */
const ASKING_MS = 400;

/** Keeps its place and the keyboard's focus while it asks. */
function Retry({
  onRetry,
  size = "default",
}: {
  onRetry: () => Promise<unknown>;
  size?: "default" | "sm" | "xs";
}) {
  const [asking, setAsking] = useState(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const ask = async () => {
    setAsking(true);
    await Promise.all([onRetry(), new Promise((done) => setTimeout(done, ASKING_MS))]);
    if (here.current) setAsking(false);
  };
  return (
    <Button
      size={size}
      variant="outline"
      disabled={asking}
      focusableWhenDisabled
      onClick={() => void ask()}
    >
      {/* The spinner stands over the word, so the button keeps its width. */}
      <span className={asking ? "opacity-0" : undefined}>{S.common.retry}</span>
      {asking && <Spinner className="absolute" />}
    </Button>
  );
}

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

/** A page or a pane that is empty without what could not be read: said in its middle. */
function FailedPage({
  icon,
  title,
  reason,
  retry,
  ...props
}: Omit<ComponentProps<typeof Empty>, "title" | "children"> & {
  icon: ReactNode;
  title: string;
  reason: ReactNode;
  retry: ReactNode;
}) {
  return (
    <Empty {...props}>
      <EmptyHeader>
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{reason}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>{retry}</EmptyContent>
    </Empty>
  );
}

export interface ReadFailedProps {
  /** What could not be read, in the reader's words: "Couldn't load the machines". */
  title: string;
  cause: unknown;
  /** The same in English for the report, and what to keep out of it. */
  context: FailureContext & { what: string };
  /** Reads it again; settles once it is answered. */
  onRetry: () => Promise<unknown>;
  /** The whole page or pane stands empty without it. */
  whole?: boolean;
  className?: string;
}

/** A part of a page. */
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
  const reason = failureNode(cause, context);
  const retry = <Retry size="sm" onRetry={onRetry} />;
  const place = { ref: box, className, "data-read-failed": "" };
  if (whole)
    return (
      <FailedPage
        {...place}
        {...{ title, reason, retry }}
        role="alert"
        icon={<CircleAlertIcon />}
      />
    );
  return (
    <Alert {...place} variant="destructive">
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
        <Retry size="xs" onRetry={onRetry} />
      </AlertAction>
    </Alert>
  );
}

/** The same for a whole page. */
export function ListFailedState({
  failure: { of, cause, retry },
}: {
  failure: SessionListFailure;
}) {
  return (
    <FailedPage
      className="h-full"
      data-list-failed={of}
      icon={<CircleXIcon />}
      title={S.listFailed[of]}
      reason={failureNode(cause, { what: LIST[of] })}
      retry={<Retry onRetry={retry} />}
    />
  );
}
