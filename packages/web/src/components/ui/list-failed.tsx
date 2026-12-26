/**
 * A list the page cannot do without could not be read: the Projects, a Project's Agents, or its
 * conversations. It says which, never that there is none, and offers to read it now; the reads that
 * go on by themselves (lib/read-until-listed.ts) take it away as soon as one succeeds.
 *
 * `ProjectsFailedState` takes the page: nothing that works inside a Project can stand without the
 * list. `ListFailedAlert` stands in the list's own place in the sidebar. `ListRetry` keeps its place
 * and the keyboard's focus while it asks.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircleAlertIcon, CircleXIcon } from "lucide-react";
import {
  Alert,
  AlertAction,
  AlertDescription,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Spinner,
} from "@prismshadow/penguin-kit";
import { failureNode } from "../../lib/failure";
import { S } from "../../lib/strings";
import type { SessionListFailure } from "../../state/sessions";

/** How long a press is seen to ask, at least: the same refusal is back within a frame or two. */
const ASKING_MS = 400;

const WHAT = {
  projects: "the list of Projects could not be loaded",
  agents: "the list of Agents could not be loaded",
  chats: "the list of conversations could not be loaded",
} as const;

export function ListRetry({
  onRetry,
  size = "default",
}: {
  onRetry: () => Promise<void>;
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

export function ListFailedAlert({ failure }: { failure: SessionListFailure }) {
  return (
    <ListFailedNotice of={failure.of} onRetry={failure.retry}>
      {failureNode(failure.cause, { text: S.listFailed[failure.of], what: WHAT[failure.of] })}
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

/** The same for a whole page. */
export function ListFailedState({ failure }: { failure: SessionListFailure }) {
  return (
    <Empty className="h-full" data-list-failed={failure.of}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <CircleXIcon />
        </EmptyMedia>
        <EmptyTitle>{S.listFailed[failure.of]}</EmptyTitle>
        <EmptyDescription>
          {failureNode(failure.cause, { what: WHAT[failure.of] })}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <ListRetry onRetry={failure.retry} />
      </EmptyContent>
    </Empty>
  );
}
