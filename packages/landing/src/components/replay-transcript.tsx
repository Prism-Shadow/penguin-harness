/**
 * The conversation of a replay, drawn the way the app draws it: the person's message in a bubble
 * with the mode it was sent in, then the Agent's messages at full width, each under the time it
 * arrived, their Floe blocks by the app's own renderer. It holds the renderer, so it is a chunk of
 * its own.
 *
 * One thing is not the app's. The answer in force, first the first one and then the better one, stays
 * pinned to the top while what follows goes by below it, and is folded to its beginning. So the
 * reader sees what is being improved, and at the end the answer and the card of the run together. Its
 * line also says how many points it has, against the first one's, and the Agent's version.
 *
 * The app's blocks read the app's theme tokens. The site has no theme on its root, so Primer's
 * token sheet is served here with its selector pointed at this conversation instead.
 *
 * The newest line stays in view until the last message's card reaches the top; then that card stays
 * put and grows downward. A reader who scrolls takes over.
 */
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { SiteMarkdown } from "@prismshadow/penguin-ui/site";
import { A2uiActionsProvider, FloeMarkdownProvider, FloeReply } from "@prismshadow/penguin-ui/floe";
import type { FloeMarkdownProps } from "@prismshadow/penguin-ui/floe";
import themeTokens from "@prismshadow/penguin-ui/themes/github/tokens.css?inline";
import { clockText } from "../lib/replay";
import type { ReplayFrame, ReplayMessage, Standing } from "../lib/replay";
import type { S } from "../lib/strings";

const TOKENS = themeTokens
  .replace(/:root\[data-theme="?github"?\]\.dark/g, ".dark .replay-ui")
  .replace(/:root\[data-theme="?github"?\]/g, ".replay-ui");

function Text({ text }: FloeMarkdownProps) {
  return <SiteMarkdown variant="post">{text}</SiteMarkdown>;
}

type Words = Pick<
  typeof S.evolution,
  "replayLabel" | "mode" | "firstAnswer" | "finalAnswer" | "points" | "showAll" | "showLess"
>;

/** Space kept above a card when it is held at the top, px. */
const CARD_TOP = 16;

export default function ReplayTranscript({
  lang,
  words,
  frame,
}: {
  lang: "zh" | "en";
  words: Words;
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
    box.style.paddingBottom = "";
    const top = (element: Element) =>
      element.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    const message = [...box.querySelectorAll("[data-message]")].at(-1);
    const card = message?.querySelector('[data-floe="Evolution"]');
    const pinned = [...box.querySelectorAll<HTMLElement>("[data-pinned]")].at(-1);
    const hidden = pinned?.offsetHeight ?? 0;
    const bottom = box.scrollHeight - box.clientHeight;
    const held = card ? top(card) - CARD_TOP - hidden : Infinity;
    // It does not come to rest on a line cut in half by the answer: then a short card goes up too.
    if (
      message &&
      pinned &&
      frame.done &&
      card &&
      held > bottom &&
      top(message) - hidden < bottom
    ) {
      const padding = parseFloat(getComputedStyle(box).paddingBottom);
      box.style.paddingBottom = `${padding + Math.ceil(held - bottom)}px`;
    }
    box.scrollTop = Math.min(box.scrollHeight - box.clientHeight, held);
  });

  const takeOver = () => {
    taken.current = true;
  };
  // Every answer opens a part of its own: it stays pinned until the next one comes.
  const parts: ReplayMessage[][] = [[]];
  for (const message of frame.messages) {
    if (message.answer) parts.push([]);
    parts.at(-1)!.push(message);
  }
  return (
    <div
      ref={view}
      role="region"
      aria-label={words.replayLabel}
      tabIndex={0}
      onWheel={takeOver}
      onTouchMove={takeOver}
      onPointerDown={takeOver}
      onKeyDown={takeOver}
      className="replay-ui site-ui min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-5 sm:px-6"
    >
      <style>{TOKENS}</style>
      <A2uiActionsProvider value={actions}>
        <FloeMarkdownProvider component={Text}>
          {parts.map((part, p) => (
            <div key={p} className="space-y-5 first-of-type:pt-5">
              {part.map((message, i) =>
                message.from === "user" ? (
                  <Asked key={i} text={message.text} mode={p + i === 0 ? words.mode : undefined} />
                ) : (
                  <Said
                    key={i}
                    message={message}
                    label={p === 1 ? words.firstAnswer : words.finalAnswer}
                    words={words}
                    standing={part.findLast((m) => m.standing && !m.streaming)?.standing}
                  />
                ),
              )}
            </div>
          ))}
        </FloeMarkdownProvider>
      </A2uiActionsProvider>
    </div>
  );
}

function Asked({ text, mode }: { text: string; mode: string | undefined }) {
  return (
    <div className="ml-auto w-fit max-w-[85%] sm:max-w-[75%]">
      <p className="rounded-lg bg-gray-100 px-4 py-3 text-sm leading-6 whitespace-pre-line dark:bg-gray-800">
        {text}
      </p>
      {mode !== undefined && (
        <p className="mt-1.5 text-right text-xs font-medium text-brand-700 dark:text-brand-300">
          {mode}
        </p>
      )}
    </div>
  );
}

const Time = ({ at }: { at: number }) => (
  <time className="hidden text-xs text-gray-500 tabular-nums sm:block dark:text-gray-400">
    {clockText(at)}
  </time>
);

function Reply({ text, streaming }: { text: string; streaming: boolean }) {
  return text.trim() === "" ? null : (
    <div className="md-body">
      <FloeReply text={text} streaming={streaming} />
    </div>
  );
}

function Said({
  message: { at, text, streaming, answer },
  label,
  words,
  standing,
}: {
  message: ReplayMessage;
  label: string;
  words: Words;
  /** Of the answer in this message, as far as it is known by now. */
  standing: Standing | undefined;
}) {
  if (!answer) {
    return (
      <div data-message className="space-y-1">
        <Time at={at} />
        <Reply text={text} streaming={streaming} />
      </div>
    );
  }
  const [start, end] = answer;
  return (
    <>
      <Pinned at={at} label={label} words={words} standing={standing}>
        <Reply text={text.slice(start, end)} streaming={streaming && text.length < end} />
      </Pinned>
      <div data-message>
        <Reply text={text.slice(end)} streaming={streaming} />
      </div>
    </>
  );
}

/** One value, or two with the later one strong; a score that rose is green, as on the card. */
function Steps({ values }: { values: readonly (number | string)[] }) {
  const [was, now = was] = values;
  const rose = typeof was === "number" && typeof now === "number" && now > was;
  return (
    <>
      {values.length > 1 && `${was} → `}
      <strong
        className={`text-sm font-semibold ${rose ? "text-emerald-700 dark:text-emerald-400" : "text-gray-900 dark:text-white"}`}
      >
        {now}
      </strong>
    </>
  );
}

/** An answer, held at the top and folded to its beginning, unless the reader opens it. */
function Pinned({
  at,
  label,
  words,
  standing,
  children,
}: {
  at: number;
  label: string;
  words: Words;
  standing: Standing | undefined;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = body.current;
    if (box && !open) setLong(box.scrollHeight > box.clientHeight);
  });
  return (
    <div
      {...(open ? {} : { "data-pinned": true })}
      className={`-mx-4 border-b border-gray-200 bg-white px-4 py-3 sm:-mx-6 sm:px-6 dark:border-gray-800 dark:bg-gray-900 ${open ? "" : "sticky top-0 z-10"}`}
    >
      <div className="mb-1 flex h-5 items-center gap-2 text-xs sm:gap-3">
        <span className="font-semibold whitespace-nowrap text-gray-900 dark:text-white">
          {label}
        </span>
        <Time at={at} />
        {standing && (
          <span className="flex h-5 min-w-0 flex-wrap items-baseline gap-x-2 overflow-hidden whitespace-nowrap sm:gap-x-3 text-gray-600 tabular-nums dark:text-gray-400">
            <span data-points>
              <Steps values={standing.score} />{" "}
              <span className="max-[380px]:sr-only">{words.points}</span>
            </span>
            <span>
              <Steps values={standing.version.map((version) => `v${version}`)} />
            </span>
          </span>
        )}
        {long && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="ml-auto shrink-0 font-medium whitespace-nowrap text-brand-700 hover:underline dark:text-brand-300"
          >
            {open ? words.showLess : words.showAll}
          </button>
        )}
      </div>
      <div ref={body} className={open ? "" : "relative max-h-32 overflow-hidden sm:max-h-36"}>
        {children}
        {long && !open && (
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-7 bg-linear-to-t from-white dark:from-gray-900"
          />
        )}
      </div>
    </div>
  );
}
