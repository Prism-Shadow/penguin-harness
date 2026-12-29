/**
 * A list the page cannot do without could not be read: the Projects, a Project's Agents, or its
 * conversations. It says which, never that there is none, and offers to read it now; the reads that
 * go on by themselves (lib/read-until-listed.ts) take it away as soon as one succeeds.
 */
import { useEffect, useRef, useState } from "react";
import { Button, Spinner } from "@prismshadow/penguin-kit";
import { LoadFailed, TextAction } from "@prismshadow/penguin-ui";
import { apiErrorText } from "../../lib/api-error";
import { S } from "../../lib/strings";
import { toneInk } from "../../lib/tone";
import type { SessionListFailure } from "../../state/sessions";

/** In the page's place. */
export function ListFailedState({ failure }: { failure: SessionListFailure }) {
  return (
    <LoadFailed
      title={S.listFailed[failure.of]}
      description={apiErrorText(failure.cause)}
      action={{ label: S.common.retry, onClick: () => void failure.retry() }}
    />
  );
}

/** In the list's place. */
export function ListFailedLine({ failure }: { failure: SessionListFailure }) {
  return (
    <p role="alert" className={`px-2.5 pt-3 text-xs ${toneInk.danger}`}>
      {S.listFailed[failure.of]}{" "}
      <TextAction onClick={() => void failure.retry()}>{S.common.retry}</TextAction>
    </p>
  );
}

/** How long a press is seen to ask, at least: the same refusal is back within a frame or two. */
const ASKING_MS = 400;

/** "Retry" beside what could not be read: it keeps its place and the keyboard's focus while it asks. */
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
