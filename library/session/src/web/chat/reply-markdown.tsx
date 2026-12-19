import { memo, useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Markdown, type MarkdownOptions } from "@prismshadow/penguin-kit";
import {
  pinArrivals,
  rehypeStreamArrivals,
  useStreamReveal,
  useStreamStyle,
} from "@prismshadow/penguin-ui";
import { documentGrammar, renderDocumentFence } from "@prismshadow/penguin-web/internal";

type BlockPluginsCache = Map<
  number,
  { end: number; sig: string; plugins: NonNullable<MarkdownOptions["rehypePlugins"]> }
>;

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
  const { revealed, arrivals } = useStreamReveal(text, streaming);
  const { reveal } = useStreamStyle();
  const live = streaming || revealed.length < text.length;
  const host = useRef<HTMLDivElement>(null);
  const [settling, setSettling] = useState(false);
  const [wasLive, setWasLive] = useState(live);
  if (wasLive !== live) {
    setWasLive(live);
    setSettling(!live);
  }
  useLayoutEffect(() => {
    if (host.current && arrivals.length) pinArrivals(host.current);
  }, [arrivals, revealed]);
  useLayoutEffect(() => {
    if (!settling) return;
    const veil = host.current
      ?.getAnimations?.()
      .find(
        (animation) =>
          "transitionProperty" in animation && animation.transitionProperty === "--pk-stream-veil",
      );
    if (!veil) {
      setSettling(false);
      return;
    }
    let watching = true;
    const finish = () => {
      if (watching) setSettling(false);
    };
    void veil.finished.then(finish, finish);
    return () => {
      watching = false;
    };
  }, [settling]);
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
      data-reveal={reveal}
      data-state={live ? "streaming" : "done"}
      data-settling={settling ? "" : undefined}
      streaming={live || arrivals.length > 0}
      pipeline={documentGrammar}
      renderFence={renderDocumentFence}
      blockRehypePlugins={arrivals.length > 0 ? blockRehypePlugins : undefined}
      after={
        live ? (
          <span data-slot="caret" aria-hidden="true" className="text-muted-foreground">
            ▌
          </span>
        ) : (
          children
        )
      }
    >
      {revealed}
    </Markdown>
  );
});
