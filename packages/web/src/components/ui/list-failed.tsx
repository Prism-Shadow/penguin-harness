/**
 * A list the page cannot do without could not be read: the Projects, a Project's Agents, or its
 * conversations. It says which, never that there is none, and offers to read it now; the reads that
 * go on by themselves (lib/read-until-listed.ts) take it away as soon as one succeeds.
 */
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
