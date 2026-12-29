import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type AnimationEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { Markdown, type MarkdownOptions } from "@prismshadow/penguin-kit";
import { documentGrammar, renderDocumentFence } from "@prismshadow/penguin-web/internal";
import { pinArrival, pinArrivals, rehypeStreamArrivals } from "./stream/stream-arrivals";
import { useStreamStyle } from "./stream/stream-style";
import { useStreamReveal } from "./stream/use-stream-reveal";

type RehypePlugins = NonNullable<MarkdownOptions["rehypePlugins"]>;

/** Longer than the veil takes to clear. */
const VEIL_MS = 450;

/**
 * Whether the transcript around a reply has been painted since it came on screen. A reply that
 * mounts before that was there already and is drawn whole. Null outside a MessageStream.
 */
export const TranscriptPaintedContext = createContext<RefObject<boolean> | null>(null);

/** Keep the reading surface stable while the theme reveals deltas and the last runs fade. */
export const ReplyMarkdown = memo(function ReplyMarkdown({
  text,
  streaming,
  children,
}: {
  text: string;
  streaming: boolean;
  children?: ReactNode;
}) {
  const painted = useContext(TranscriptPaintedContext);
  const { revealed, arrivals } = useStreamReveal(text, streaming, painted?.current === false);
  const { reveal } = useStreamStyle();
  const live = streaming || revealed.length < text.length;
  const host = useRef<HTMLDivElement>(null);
  const [settling, setSettling] = useState(false);
  const [wasLive, setWasLive] = useState(live);
  if (wasLive !== live) {
    setWasLive(live);
    setSettling(!live && reveal === "fade");
  }
  // The theme's reveal is for a reply that arrives while the reader watches, never for a finished
  // one. A theme that shows the text at once fades the whole reply in, once. The others fade by the
  // run or type, and keep it.
  const arriving = live || settling || arrivals.length > 0;
  const [blockRevealed, setBlockRevealed] = useState(false);
  const revealAttr =
    arriving && !(blockRevealed && reveal !== "fade" && reveal !== "typewriter")
      ? reveal
      : undefined;
  useLayoutEffect(() => {
    if (host.current && arrivals.length > 0) pinArrivals(host.current);
  }, [arrivals, revealed]);
  // The veil over the last lines clears once the reply has ended (`--pk-stream-veil`, reader.css).
  useEffect(() => {
    if (!settling) return;
    const timer = window.setTimeout(setSettling, VEIL_MS, false);
    return () => window.clearTimeout(timer);
  }, [settling]);
  // Each block gets the runs that fall in it, and the same plugins for as long as those are the
  // same: a block without any is not drawn again.
  const blockPlugins = useRef(new Map<number, { runs: string; plugins: RehypePlugins }>());
  if (arrivals.length === 0) blockPlugins.current.clear();
  const blockRehypePlugins = useCallback(
    (start: number, end: number): RehypePlugins | undefined => {
      const local = arrivals
        .filter((run, i) => run.start < end && !((arrivals[i + 1]?.start ?? Infinity) <= start))
        .map((run) => ({ start: Math.max(0, run.start - start), at: run.at }));
      if (local.length === 0) return undefined;
      const runs = JSON.stringify(local);
      const kept = blockPlugins.current.get(start);
      if (kept?.runs === runs) return kept.plugins;
      const plugins: RehypePlugins = [[rehypeStreamArrivals, { arrivals: local }]];
      blockPlugins.current.set(start, { runs, plugins });
      return plugins;
    },
    [arrivals],
  );
  return (
    <Markdown
      ref={host}
      className="my-3"
      data-reveal={revealAttr}
      // A run whose fade begins anew goes on from where it was.
      onAnimationStart={(event: AnimationEvent) => pinArrival(event.target as Element)}
      onAnimationEnd={(event: AnimationEvent<HTMLDivElement>) => {
        // The reply's own box has one animation, its arrival; its words' are their own elements'.
        if (event.target !== event.currentTarget) return;
        setBlockRevealed(true);
      }}
      data-state={live ? "streaming" : "done"}
      data-settling={settling ? "" : undefined}
      streaming={live || arrivals.length > 0}
      pipeline={documentGrammar}
      renderFence={renderDocumentFence}
      blockRehypePlugins={arrivals.length > 0 ? blockRehypePlugins : undefined}
      after={
        // Text that fades in needs no caret, and without one the last paragraph is the last child
        // from the start: a margin that only goes with the caret would move the text at the end.
        !live ? (
          children
        ) : reveal === "fade" ? null : (
          <span data-slot="caret" aria-hidden="true" className="text-muted-foreground">
            ▌
          </span>
        )
      }
    >
      {revealed}
    </Markdown>
  );
});
