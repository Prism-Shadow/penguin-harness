import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Markdown, type MarkdownOptions } from "@prismshadow/penguin-kit";
import {
  pinArrivals,
  rehypeStreamArrivals,
  useStreamReveal,
  useStreamStyle,
} from "@prismshadow/penguin-ui";
import { documentGrammar, renderDocumentFence } from "@prismshadow/penguin-web/internal";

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
  const rehypePlugins = useMemo<MarkdownOptions["rehypePlugins"]>(
    () => (arrivals.length ? [[rehypeStreamArrivals, { arrivals }]] : undefined),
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
      rehypePlugins={rehypePlugins}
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
