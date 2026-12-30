/**
 * A reply written in Floe: its text parsed as it arrives and drawn as prose with solid blocks in
 * it. It draws no box of its own; the host puts it where the reply's Markdown would stand, inside
 * the reply's reading type.
 *
 * The parser lives as long as the reply is mounted, so a node keeps its identity from its first
 * character to the last, and with it everything the reader has done to it.
 */
import { useMemo, useRef } from "react";
import { createFloeParser, createScope } from "@prismshadow/floe";
import type { FloeDoc, FloeParser, Reported } from "@prismshadow/floe";
import type { RevealArrival } from "../prose/stream-arrivals";
import { FloeArrivals, FloeFlow, FloeStreaming } from "./floe-view";
import { useReaderState } from "./reader-state";
import { FloeScopeContext } from "./scope";

export interface FloeReplyProps {
  /** The reply's text received so far. */
  text: string;
  /** More of it may come. */
  streaming: boolean;
  /** The runs of `text` still fading in (StreamText). */
  arrivals?: readonly RevealArrival[];
  /**
   * What the reply's turn reported of a self-evolution run: no other card of one is drawn, and
   * nothing stands in its place. A conversation always passes it. A page that shows recorded
   * text of its own leaves it out.
   */
  reported?: Reported;
}

const SETTLED: ReadonlyMap<string, readonly RevealArrival[]> = new Map();

/**
 * The runs that fell in the reply's own prose, each cut to its node and counted from the node's
 * start. A prose node on the page is a verbatim stretch of the reply, so it is found by its text.
 */
export function proseArrivals(
  doc: FloeDoc,
  text: string,
  arrivals: readonly RevealArrival[] | undefined,
): ReadonlyMap<string, readonly RevealArrival[]> {
  if (arrivals === undefined || arrivals.length === 0) return SETTLED;
  const found = new Map<string, readonly RevealArrival[]>();
  let cursor = 0;
  for (const node of doc.nodes) {
    const part = node.kind === "markdown" ? node.parts[0] : undefined;
    if (node.kind !== "markdown" || node.parts.length !== 1 || typeof part !== "string") continue;
    const from = text.indexOf(part, cursor);
    if (from < 0) continue;
    const to = from + part.length;
    cursor = to;
    // A run lasts to the next one's start, so the one before this node may still cover its head.
    const runs = arrivals.flatMap((run, i) =>
      run.start < to && (arrivals[i + 1]?.start ?? text.length) > from
        ? [{ start: Math.max(run.start, from) - from, at: run.at }]
        : [],
    );
    if (runs.length > 0) found.set(node.id, runs);
  }
  return found;
}

function useFloeDoc(text: string, streaming: boolean): FloeDoc {
  const parser = useRef<{ parser: FloeParser; done: boolean } | null>(null);
  return useMemo(() => {
    // A finished parser takes no more text; a reply that grows again starts over.
    if (parser.current === null || parser.current.done) {
      parser.current = { parser: createFloeParser(), done: false };
    }
    const doc = parser.current.parser.update(text);
    if (streaming) return doc;
    parser.current.done = true;
    return parser.current.parser.finish();
  }, [text, streaming]);
}

/** The same declarations as long as they say the same: the blocks redraw only when one changes. */
function useStableState(doc: FloeDoc): FloeDoc {
  const kept = useRef<{ key: string; doc: FloeDoc }>({ key: "", doc });
  const key = JSON.stringify(doc.state);
  if (kept.current.key !== key) kept.current = { key, doc };
  return kept.current.doc;
}

export function FloeReply({ text, streaming, arrivals, reported }: FloeReplyProps) {
  const doc = useFloeDoc(text, streaming);
  const [changes, change] = useReaderState(doc, text);
  const declared = useStableState(doc);
  const scope = useMemo(
    () => ({ scope: createScope(declared, changes), change }),
    [declared, changes, change],
  );
  const nodes = useMemo(() => reported?.keep(doc.nodes) ?? doc.nodes, [doc, reported]);
  const runs = useMemo(() => proseArrivals(doc, text, arrivals), [doc, text, arrivals]);
  return (
    <FloeScopeContext.Provider value={scope}>
      <FloeStreaming.Provider value={streaming}>
        <FloeArrivals.Provider value={runs}>
          <FloeFlow nodes={nodes} />
        </FloeArrivals.Provider>
      </FloeStreaming.Provider>
    </FloeScopeContext.Provider>
  );
}
