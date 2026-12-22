/**
 * The composer's stack, resting as a low bar while the reader reads history (the kit's
 * `PromptInputStack collapsed`). It alone holds what a fold depends on: where the transcript
 * stands and whether the reader has turned to the composer. So a fold's first frame renders this
 * component and the kit's card, not everything inside it.
 */
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";
import { PromptInputStack, PromptInputTextarea } from "@prismshadow/penguin-kit";

import { useFlag, type Flag } from "./flag-store";
import { useTranscriptAway } from "./transcript-away";

const RestingContext = createContext(false);

export function RestingStack({
  ref,
  restAgainst,
  engagement,
  held,
  children,
}: {
  ref: RefObject<HTMLDivElement | null>;
  /** The scroller the composer rests against; without one it never folds. */
  restAgainst: RefObject<HTMLElement | null> | undefined;
  /** Whether the reader has turned to the composer since it last folded. */
  engagement: Flag;
  /** Something in the composer or waiting on it keeps it open wherever the reader is. */
  held: boolean;
  children: ReactNode;
}) {
  const transcript = useTranscriptAway(restAgainst, () => ref.current?.offsetHeight ?? 0);
  const engaged = useFlag(engagement);
  useEffect(() => {
    if (transcript.away) engagement.set(false);
  }, [transcript.away, engagement]);
  const collapsed = transcript.away && !engaged && !held;
  // Only a change the reader makes moves (scrolling, focus, typing): a position restored when the
  // conversation opens draws the composer as it stands. `committedAway` is the position the last
  // commit drew, so a render that brings a new position knows it is the one changing.
  const committedAway = useRef(transcript.away);
  const animate = transcript.away === committedAway.current || transcript.byUser;
  useLayoutEffect(() => {
    committedAway.current = transcript.away;
  }, [transcript.away]);
  return (
    <RestingContext.Provider value={collapsed}>
      <PromptInputStack ref={ref} collapsed={collapsed} animate={animate}>
        {children}
      </PromptInputStack>
    </RestingContext.Provider>
  );
}

/** The text body: the bar keeps the model's name beside the text, so there the hint is short. */
export function RestingTextarea({
  placeholder,
  restingPlaceholder,
  ...props
}: ComponentProps<typeof PromptInputTextarea> & { restingPlaceholder: string }) {
  const resting = useContext(RestingContext);
  return (
    <PromptInputTextarea placeholder={resting ? restingPlaceholder : placeholder} {...props} />
  );
}
