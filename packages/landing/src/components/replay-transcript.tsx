/**
 * The conversation of a replay, drawn the way the app draws it: the person's message in a bubble
 * with the mode it was sent in, then the Agent's messages at full width, each under the time it
 * arrived, their Floe blocks by the app's own renderer. It holds the renderer, so it is a chunk of
 * its own.
 *
 * The app's blocks read the app's theme tokens. The site has no theme on its root, so Primer's
 * token sheet is served here with its selector pointed at this conversation instead.
 *
 * The newest line stays in view until the card with the run's outcome reaches the top; then that card
 * stays put and grows downward. A reader who scrolls takes over.
 */
import { useLayoutEffect, useMemo, useRef } from "react";
import { SiteMarkdown } from "@prismshadow/penguin-ui/site";
import { A2uiActionsProvider, FloeMarkdownProvider, FloeReply } from "@prismshadow/penguin-ui/floe";
import type { FloeMarkdownProps } from "@prismshadow/penguin-ui/floe";
import themeTokens from "@prismshadow/penguin-ui/themes/github/tokens.css?inline";
import { clockText } from "../lib/replay";
import type { ReplayFrame } from "../lib/replay";

const TOKENS = themeTokens
  .replace(/:root\[data-theme="?github"?\]\.dark/g, ".dark .replay-ui")
  .replace(/:root\[data-theme="?github"?\]/g, ".replay-ui");

function Text({ text }: FloeMarkdownProps) {
  return <SiteMarkdown variant="post">{text}</SiteMarkdown>;
}

/** The card that says how the run ended; the ones on the way there are still "running". */
const RESULT = '[data-floe="Evolution"]:has([data-outcome]:not([data-outcome="running"]))';
/** Space kept above the card when it is held at the top, px. */
const CARD_TOP = 16;

export default function ReplayTranscript({
  lang,
  label,
  mode,
  frame,
}: {
  lang: "zh" | "en";
  label: string;
  mode: string;
  frame: ReplayFrame;
}) {
  const actions = useMemo(() => ({ interactive: false, fill: () => {}, lang }), [lang]);
  const view = useRef<HTMLDivElement>(null);
  const taken = useRef(false);

  const started = frame.messages.length > 1;
  useLayoutEffect(() => {
    if (!started) taken.current = false;
  }, [started]);
  useLayoutEffect(() => {
    const box = view.current;
    if (!box || taken.current) return;
    const card = box.querySelector(RESULT);
    const bottom = box.scrollHeight - box.clientHeight;
    const cardTop = card
      ? card.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
      : Infinity;
    box.scrollTop = Math.min(bottom, cardTop - CARD_TOP);
  });

  const takeOver = () => {
    taken.current = true;
  };
  return (
    <div
      ref={view}
      role="region"
      aria-label={label}
      tabIndex={0}
      onWheel={takeOver}
      onTouchMove={takeOver}
      onPointerDown={takeOver}
      onKeyDown={takeOver}
      className="replay-ui site-ui min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-6"
    >
      <style>{TOKENS}</style>
      {frame.messages.map((message, i) =>
        message.from === "user" ? (
          <div key={i} className="ml-auto w-fit max-w-[85%] sm:max-w-[75%]">
            <p className="rounded-lg bg-gray-100 px-4 py-3 text-sm leading-6 whitespace-pre-line dark:bg-gray-800">
              {message.text}
            </p>
            {i === 0 && (
              <p className="mt-1.5 text-right text-xs font-medium text-brand-700 dark:text-brand-300">
                {mode}
              </p>
            )}
          </div>
        ) : (
          <div key={i}>
            <time className="mb-1 hidden text-xs text-gray-500 tabular-nums sm:block dark:text-gray-400">
              {clockText(message.at)}
            </time>
            <div className="md-body">
              <A2uiActionsProvider value={actions}>
                <FloeMarkdownProvider component={Text}>
                  <FloeReply text={message.text} streaming={message.streaming} />
                </FloeMarkdownProvider>
              </A2uiActionsProvider>
            </div>
          </div>
        ),
      )}
    </div>
  );
}
