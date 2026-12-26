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
import { useReplyParts, type TranscriptFollowing } from "./reply-parts";
import {
  ensureSessionUiSnapshot,
  readRowDisclosure,
  readSessionUiSnapshot,
  useSessionUiContext,
  writeRowDisclosure,
} from "./session-ui-state";
import { pinArrivals, rehypeStreamArrivals } from "./stream/stream-arrivals";
import { useStreamStyle } from "./stream/stream-style";
import { useStreamReveal } from "./stream/use-stream-reveal";

type BlockPluginsCache = Map<
  number,
  { end: number; sig: string; plugins: NonNullable<MarkdownOptions["rehypePlugins"]> }
>;

/**
 * Whether the transcript around a reply has been painted since it came on screen. A reply that
 * mounts before that was there already and is drawn whole. Null outside a MessageStream.
 */
export const TranscriptPaintedContext = createContext<RefObject<boolean> | null>(null);

/** The transcript around a reply. Null outside a MessageStream. */
export const TranscriptFollowingContext = createContext<TranscriptFollowing | null>(null);

/** Keep the reading surface stable while the theme reveals deltas and the last runs fade. */
export const ReplyMarkdown = memo(function ReplyMarkdown({
  text,
  streaming,
  persistKey,
  children,
}: {
  text: string;
  streaming: boolean;
  /** The reply's own key in the conversation's kept UI state (session-ui-state.ts). */
  persistKey?: string;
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
    setSettling(!live);
  }
  // The theme's reveal (`data-reveal`) is for a reply arriving while the reader watches: set while
  // it streams, settles or still has runs fading in, and never on a finished reply, which a
  // conversation shown again (a switch, a return from `<Activity hidden>`, which restarts CSS
  // animations) renders settled. Where the block itself fades in on arrival (a theme that shows
  // the stream at once), that runs once: the attribute goes when it has played, and that is kept
  // with the conversation, whose page unmounts when it is left, so a return to one still streaming
  // does not play it again. A fading theme reveals by the run and a
  // typewriter theme by the character instead: the attribute stays, for the reader sheet
  // (packages/kit/src/styles/reader.css), which fades the block of an `instant` theme alone.
  const arriving = live || settling || arrivals.length > 0;
  const uiCtx = useSessionUiContext();
  const [opening] = useState(() => streaming && painted?.current === false);
  const [left] = useState(() =>
    uiCtx !== null && persistKey !== undefined
      ? readSessionUiSnapshot(uiCtx.scopeKey, uiCtx.sessionId)?.replies.get(persistKey)
      : undefined,
  );
  const { leftOut, blockRoots } = useReplyParts({
    host,
    text: revealed,
    opening,
    streaming,
    following: useContext(TranscriptFollowingContext),
    left,
    leave: (rooms) => {
      if (uiCtx !== null && persistKey !== undefined)
        ensureSessionUiSnapshot(uiCtx.scopeKey, uiCtx.sessionId)?.replies.set(persistKey, rooms);
    },
  });
  const [blockRevealed, setBlockRevealed] = useState(
    () => readRowDisclosure(uiCtx, persistKey) ?? false,
  );
  const revealAttr =
    arriving && !(blockRevealed && reveal !== "fade" && reveal !== "typewriter")
      ? reveal
      : undefined;
  // Pin newly added or changed `[data-arrive]` elements via `MutationObserver` before paint,
  // setting exact `animation.startTime = at` without scanning untouched elements each frame.
  // A reply shown again (`<Activity>`) has no runs left: what was there stands in full ink. Also
  // calls `pinArrivals` once when `arrivals` clears so observers/listeners disconnect (D4).
  const hadArrivalsRef = useRef(false);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    if (arrivals.length > 0) {
      hadArrivalsRef.current = true;
      pinArrivals(el);
    } else if (hadArrivalsRef.current && !live) {
      hadArrivalsRef.current = false;
      pinArrivals(el);
    }
  }, [arrivals, revealed, live]);
  // If unmounted mid-stream while arrivals are still live, disconnect observers once React
  // finishes detaching the host from the document.
  useLayoutEffect(() => {
    const el = host.current;
    return () => {
      if (el && hadArrivalsRef.current) {
        queueMicrotask(() => {
          if (!el.isConnected) pinArrivals(el);
        });
      }
    };
  }, []);
  // Hold `data-settling` until the `--pk-stream-veil` reverse transition finishes. Do NOT clear on
  // `transitioncancel`: a short reply (< 232ms) interrupts the 0->1 veil transition and starts the
  // reverse transition, firing `transitioncancel` for the old forward transition while the reverse
  // one is still running.
  useEffect(() => {
    if (!settling) return;
    const el = host.current;
    if (!el || reveal !== "fade") {
      setSettling(false);
      return;
    }
    const reduced =
      document.documentElement.getAttribute("data-motion") === "reduced" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setSettling(false);
      return;
    }
    let active = true;
    const done = () => {
      if (active) setSettling(false);
    };
    const onEnd = (event: TransitionEvent) => {
      if (event.target === el && event.propertyName === "--pk-stream-veil") done();
    };
    el.addEventListener("transitionend", onEnd);
    const timer = window.setTimeout(done, 450);
    return () => {
      active = false;
      el.removeEventListener("transitionend", onEnd);
      window.clearTimeout(timer);
    };
  }, [settling, reveal]);
  // Scope `rehypeStreamArrivals` to the 1-2 blocks that overlap active arrival offsets, keeping a
  // stable plugin-array identity per block so settled blocks bail out of React.memo every frame.
  // Keyed on block `start` (not `${start}:${end}`) and pruned as arrivals advance so the map stays
  // bounded to O(active arriving blocks) instead of growing on every stream frame.
  const blockCacheRef = useRef<BlockPluginsCache>(new Map());
  if (arrivals.length === 0) {
    if (blockCacheRef.current.size > 0) blockCacheRef.current.clear();
  } else {
    const oldestStart = arrivals[0]!.start;
    for (const [blockStart, entry] of blockCacheRef.current) {
      if (entry.end <= oldestStart) blockCacheRef.current.delete(blockStart);
    }
  }
  const blockRehypePlugins = useCallback<NonNullable<MarkdownOptions["blockRehypePlugins"]>>(
    (start, end) => {
      if (arrivals.length === 0 || arrivals[0]!.start >= end) {
        blockCacheRef.current.delete(start);
        return undefined;
      }
      const local: Array<{ start: number; at: number }> = [];
      let ownerAt: number | null = null;
      for (let i = 0; i < arrivals.length; i++) {
        const a = arrivals[i]!;
        if (a.start >= end) break;
        if (a.start <= start) {
          ownerAt = a.at;
        } else {
          if (ownerAt !== null) {
            local.push({ start: 0, at: ownerAt });
            ownerAt = null;
          }
          local.push({ start: a.start - start, at: a.at });
        }
      }
      if (ownerAt !== null) local.push({ start: 0, at: ownerAt });
      if (local.length === 0) {
        blockCacheRef.current.delete(start);
        return undefined;
      }
      let sig = "";
      for (let i = 0; i < local.length; i++) {
        sig += `${local[i]!.start}:${local[i]!.at};`;
      }
      const prev = blockCacheRef.current.get(start);
      if (prev !== undefined && prev.end === end && prev.sig === sig) return prev.plugins;
      const plugins: NonNullable<MarkdownOptions["rehypePlugins"]> = [
        [rehypeStreamArrivals, { arrivals: local }],
      ];
      blockCacheRef.current.set(start, { end, sig, plugins });
      return plugins;
    },
    [arrivals],
  );
  return (
    <Markdown
      ref={host}
      className="my-3"
      data-reveal={revealAttr}
      onAnimationEnd={(event: AnimationEvent<HTMLDivElement>) => {
        // The reply's own box has one animation, its arrival; its words' are their own elements'.
        if (event.target !== event.currentTarget) return;
        setBlockRevealed(true);
        writeRowDisclosure(uiCtx, persistKey, true);
      }}
      data-state={live ? "streaming" : "done"}
      data-settling={settling ? "" : undefined}
      streaming={live || arrivals.length > 0}
      pipeline={documentGrammar}
      renderFence={renderDocumentFence}
      leftOut={leftOut}
      blockRoots={blockRoots}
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
