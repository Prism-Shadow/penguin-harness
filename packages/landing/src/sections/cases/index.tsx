/**
 * Five things people hand to PenguinHarness, one at a time: the sentence they say, the beats of
 * the work, and what comes out, as a drawing.
 *
 * The chosen case plays once when it comes into view and each time it is chosen, then its finished
 * picture stays; nothing moves on by itself. Every case is laid out in the same grid cell, so the
 * section is as tall as its tallest case whichever is chosen. Reduced motion shows the finished
 * picture at once.
 */
import { useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import { usePlayback } from "../../components/product-window/playback";
import { UserMessage } from "../../components/product-window/product-window";
import { Section } from "../../components/section";
import { useVisibleActivity } from "../../lib/visible-activity";
import { CASES } from "./cases";
import type { CaseEntry } from "./cases";
import { beatState, tabForKey } from "./play";
import { useCasesCopy } from "./strings";
import "./cases.css";

export function Cases() {
  const copy = useCasesCopy();
  const base = useId();
  const tabs = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  // Each choice is a new run, the chosen tab clicked again included.
  const [run, setRun] = useState(0);
  // The middle of the picture decides: a case starts once a visitor can see what it does.
  const { ref: middle, active } = useVisibleActivity<HTMLSpanElement>();

  const choose = (next: number) => {
    setIndex(next);
    setRun(run + 1);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const next = tabForKey(event.key, index, CASES.length);
    if (next === null) return;
    event.preventDefault();
    choose(next);
    tabs.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };

  return (
    <Section id="cases" title={copy.title} subtitle={copy.subtitle}>
      <div className="cases pw-scope">
        <div
          ref={tabs}
          role="tablist"
          aria-label={copy.tabs}
          className="cases-tabs"
          onKeyDown={onKeyDown}
        >
          {CASES.map((entry, i) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              id={`${base}-tab-${entry.id}`}
              aria-controls={`${base}-panel-${entry.id}`}
              aria-selected={i === index}
              tabIndex={i === index ? 0 : -1}
              className="cases-tab"
              onClick={() => choose(i)}
            >
              <SiteGlyph name={entry.icon} />
              <span>{copy[entry.id].name}</span>
            </button>
          ))}
        </div>
        <div className="cases-panels">
          <span ref={middle} className="cases-middle" aria-hidden />
          {CASES.map((entry, i) => (
            <div
              key={entry.id}
              role="tabpanel"
              id={`${base}-panel-${entry.id}`}
              aria-labelledby={`${base}-tab-${entry.id}`}
              tabIndex={i === index ? 0 : -1}
              className="cases-panel"
              data-chosen={i === index}
            >
              <CaseView
                key={i === index ? run : "rest"}
                entry={entry}
                chosen={i === index}
                active={active}
              />
            </div>
          ))}
        </div>
      </div>
    </Section>
  );
}

/** One case: its sentence and beats, and its picture. */
function CaseView({
  entry,
  chosen,
  active,
}: {
  entry: CaseEntry;
  chosen: boolean;
  active: boolean;
}) {
  const copy = useCasesCopy();
  const words = copy[entry.id];
  const step = usePlayback(entry.steps, { active, still: !chosen });
  const { Picture } = entry;
  return (
    <>
      <div className="cases-words">
        <UserMessage>
          <span className="sr-only">{copy.youSay}</span>
          {words.say}
        </UserMessage>
        <ol className="cases-beats">
          {words.beats.map((beat, i) => (
            <li key={beat} data-state={beatState(entry.steps, step, i)}>
              <span className="cases-beat-mark" aria-hidden>
                <SiteGlyph name="check" strokeWidth={3} />
              </span>
              {beat}
            </li>
          ))}
        </ol>
        <p className="cases-demo">{copy.demo}</p>
      </div>
      <div className="cases-picture" role="img" aria-label={words.result}>
        <Picture step={step} />
      </div>
    </>
  );
}
