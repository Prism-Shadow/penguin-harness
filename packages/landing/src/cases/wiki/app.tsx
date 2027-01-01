/**
 * A company's files as a site one can read, search and ask: the pages on the left, the page in the
 * middle, questions on the right. An answer is made of sentences of the files, and each leads back
 * to its place on its page.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { BASES } from "./docs";
import type { Doc } from "./docs";
import { Index } from "./search";
import type { Hit, Place } from "./search";
import { STRINGS } from "./strings";

export interface CaseProps {
  lang: "zh" | "en";
  dark: boolean;
  /** On the screen: without it nothing runs. */
  active: boolean;
  /** Nothing moves until the visitor acts. */
  still: boolean;
  asset: (name: string) => string;
  keep?: string;
  onUse?: () => void;
}

/** What the site shows of itself once: the second question is asked, then the first again. */
const TYPE_MS = 70;
const READ_MS = 2600;
const LINE_MS = 380;

const FOUND = 6;

export function App({ lang, dark, active, still, onUse }: CaseProps) {
  const T = STRINGS[lang];
  const base = BASES[lang];
  const index = useMemo(() => new Index(base), [base]);
  const docs = useMemo(() => base.groups.flatMap((group) => group.docs), [base]);

  const first = base.questions[0]!;
  const [asked, setAsked] = useState(first);
  const answer = useMemo(() => index.answer(asked), [index, asked]);
  /** How much of the answer is there. */
  const [lines, setLines] = useState(answer.length);
  /** The page that is open, and the sentence marked on it: the one that fits the question best. */
  const [place, setPlace] = useState<Place>(() => index.search(first)[0]!);
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  /** On a phone the pages are a sheet over the page. */
  const [tree, setTree] = useState(false);
  const hits = useMemo(() => index.search(query).slice(0, FOUND), [index, query]);

  const ask = (question: string) => {
    const found = index.answer(question);
    setAsked(question);
    setDraft("");
    setLines(still ? found.length : 0);
    if (found.length) setPlace(index.search(question)[0]!);
  };
  useEffect(() => {
    if (!active || lines >= answer.length) return;
    const timer = window.setTimeout(() => setLines(lines + 1), LINE_MS);
    return () => window.clearTimeout(timer);
  }, [active, lines, answer]);

  // At work once, by itself: another question is typed and answered.
  const own = useRef(0);
  const question = base.questions[1]!;
  useEffect(() => {
    if (!active || still || own.current > question.length) return;
    const timer = window.setInterval(
      () => {
        // The visitor was quicker.
        if (own.current === Infinity) return window.clearInterval(timer);
        own.current += 1;
        if (own.current <= question.length) setDraft(question.slice(0, own.current));
        else {
          window.clearInterval(timer);
          ask(question);
        }
      },
      own.current === 0 ? Math.max(TYPE_MS, READ_MS / question.length) : TYPE_MS,
    );
    return () => window.clearInterval(timer);
  }, [active, still, question]);
  const use = () => {
    // What it was typing goes; what the visitor has written stays.
    if (own.current > 0 && own.current <= question.length) setDraft("");
    own.current = Infinity;
    onUse?.();
  };

  const go = (next: Place) => {
    setPlace(next);
    setTree(false);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (draft.trim()) ask(draft.trim());
  };
  const shown = answer.slice(0, lines);
  const sources = [...new Set(shown.map(({ doc }) => doc))];

  return (
    <div className="case-wiki" data-dark={dark} onPointerDownCapture={use} onKeyDownCapture={use}>
      <div className="wiki-page" data-tree={tree}>
        <nav className="wiki-tree" aria-label={T.pages}>
          <p className="wiki-name">{T.title}</p>
          <input
            type="search"
            value={query}
            placeholder={T.search}
            aria-label={T.search}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query.trim() ? (
            <div className="wiki-hits">
              <p role="status">{hits.length ? T.results(hits.length) : T.nothing}</p>
              {hits.map((hit) => (
                <button
                  key={`${hit.doc.id}-${hit.part}-${hit.line}`}
                  type="button"
                  onClick={() => go(hit)}
                >
                  <b>{hit.doc.title}</b>
                  {hit.text}
                </button>
              ))}
            </div>
          ) : (
            base.groups.map((group) => (
              <section key={group.title}>
                <h3>{group.title}</h3>
                {group.docs.map((doc) => (
                  <button
                    key={doc.id}
                    type="button"
                    aria-current={doc === place.doc ? "page" : undefined}
                    onClick={() => go({ doc, part: -1, line: -1 })}
                  >
                    {doc.title}
                  </button>
                ))}
              </section>
            ))
          )}
        </nav>
        <header className="wiki-bar">
          <button type="button" aria-expanded={tree} onClick={() => setTree(!tree)}>
            {tree ? T.close : T.pages}
          </button>
          <span>{place.doc.title}</span>
        </header>
        <Page
          key={place.doc.id}
          doc={place.doc}
          place={place}
          smooth={!still}
          from={T.from}
          next={docs[(docs.indexOf(place.doc) + 1) % docs.length]!}
          onNext={(doc) => go({ doc, part: -1, line: -1 })}
        />
        <aside className="wiki-ask" aria-label={T.ask}>
          <div className="wiki-talk">
            <p className="wiki-asked">{asked}</p>
            <div aria-live="polite">
              {answer.length === 0 && <p>{T.none}</p>}
              <p className="wiki-answer">
                {shown.map((hit, i) => (
                  <Cited
                    key={i}
                    lang={lang}
                    hit={hit}
                    // Once for what comes from one file.
                    n={shown[i + 1]?.doc === hit.doc ? 0 : sources.indexOf(hit.doc) + 1}
                    onGo={go}
                  />
                ))}
              </p>
            </div>
            {sources.length > 0 && lines >= answer.length && (
              <>
                <h4>{T.sources}</h4>
                <ol>
                  {sources.map((doc) => (
                    <li key={doc.id}>
                      <button
                        type="button"
                        onClick={() => go(answer.find((hit) => hit.doc === doc)!)}
                      >
                        {doc.file}
                      </button>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>
          <div className="wiki-next">
            {base.questions
              .filter((one) => one !== asked)
              .map((one) => (
                <button key={one} type="button" onClick={() => ask(one)}>
                  {one}
                </button>
              ))}
          </div>
          <form onSubmit={submit}>
            <input
              value={draft}
              placeholder={T.placeholder}
              aria-label={T.placeholder}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button type="submit" disabled={!draft.trim()}>
              {T.send}
            </button>
          </form>
        </aside>
      </div>
    </div>
  );
}

/** A sentence of the answer, and the way to where it stands. */
function Cited({
  hit,
  n,
  lang,
  onGo,
}: {
  hit: Hit;
  n: number;
  lang: "zh" | "en";
  onGo: (place: Place) => void;
}) {
  // A step of a list stands there without its full stop.
  const stop = /[\p{L}\p{N}]$/u.test(hit.text) ? (lang === "zh" ? "。" : ".") : "";
  return (
    <>
      {hit.text + stop}
      {n > 0 && (
        <button type="button" aria-label={`${hit.doc.title} ${n}`} onClick={() => onGo(hit)}>
          {n}
        </button>
      )}
      {lang === "en" && " "}
    </>
  );
}

function Page({
  doc,
  place,
  smooth,
  from,
  next,
  onNext,
}: {
  doc: Doc;
  place: Place;
  smooth: boolean;
  from: string;
  next: Doc;
  onNext: (doc: Doc) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);
  // The sentence that was asked for comes into view; only this box scrolls, never the page.
  useEffect(() => {
    const mark = box.current!.querySelector<HTMLElement>("mark");
    const height = box.current!.clientHeight;
    const top = mark && mark.offsetTop > height * 0.8 ? mark.offsetTop - height * 0.3 : 0;
    box.current!.scrollTo({ top, behavior: smooth && mounted.current ? "smooth" : "instant" });
    mounted.current = true;
  }, [place, smooth]);
  const marked = (part: number, line: number) => place.part === part && place.line === line;
  const sentence = (text: string, part: number, line: number) =>
    marked(part, line) ? <mark>{text}</mark> : text;
  return (
    <div ref={box} className="wiki-doc">
      <article>
        <h2>{doc.title}</h2>
        <p className="wiki-from">
          {from} <span>{doc.file}</span>
        </p>
        <p className="wiki-lead">{doc.lead}</p>
        {doc.parts.map(({ head, text, steps }, part) => (
          <section key={head}>
            <h3>{head}</h3>
            {text.map((line, i) => (
              <p key={line}>{sentence(line, part, i)}</p>
            ))}
            {steps && (
              <ol>
                {steps.map((step, i) => (
                  <li key={step}>{sentence(step, part, text.length + i)}</li>
                ))}
              </ol>
            )}
          </section>
        ))}
        <button type="button" className="wiki-on" onClick={() => onNext(next)}>
          {next.title}
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 8h10M9 4l4 4-4 4" />
          </svg>
        </button>
      </article>
    </div>
  );
}
