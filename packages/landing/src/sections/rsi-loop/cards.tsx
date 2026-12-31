/**
 * The job on its way round the loop: the support bot's first answer, the rules it is scored by,
 * the lesson, and the answer it gives a new customer after that. Every card has its place from the
 * start; `beats` says how much has happened (lib/loop-story.ts), and with all of them this is the
 * whole story at a glance.
 */
import type { ReactNode } from "react";
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import { S } from "../../lib/strings";
import { BEATS } from "../../lib/loop-story";
import { MadeAppMark } from "../../components/app-mark";

/** How the first try did on the four rules; the retest passes them all. */
const FIRST = [true, false, true, false];

/** The place of a beat's `nth` happening. */
const beat = (name: (typeof BEATS)[number], nth = 0) => BEATS.indexOf(name) + nth + 1;

/** A customer, one of two. */
function Customer({ who }: { who: "first" | "again" }) {
  return (
    <svg className="case-face" data-who={who} viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="20" className="face-back" />
      <path d="M6 34C8 27 13 25 20 25s12 2 14 9a20 20 0 0 1-28 0Z" className="face-shirt" />
      <circle cx="20" cy="17.5" r="8.5" className="face-skin" />
      {who === "first" ? (
        <path
          d="M10.5 18C9 9 15 6 20.500 6.500 27 7 31 11 29.500 18 28 13 24 12.500 20 12.500S12 13 10.500 18Z"
          className="face-hair"
        />
      ) : (
        <path
          d="M10.500 25C8 12 13 6 20 6s12 6 9.500 19c-1.500-1-2-4-2-8-3 0-6-1-8-3.500-1.500 2.500-4 3.500-7 3.500 0 4-.5 7-2 8Z"
          className="face-hair"
        />
      )}
      <path d="M16.800 18.200v1M23.200 18.200v1" className="face-line" />
      <path
        d={
          who === "first"
            ? "M17.500 22.300c1.500-.8 3.500-.8 5 0"
            : "M17.200 21.400c1.600 1.600 4 1.600 5.600 0"
        }
        className="face-line"
      />
    </svg>
  );
}

function Case({
  round,
  version,
  answered,
  children,
}: {
  round: "first" | "again";
  version: ReactNode;
  answered: boolean;
  children: ReactNode;
}) {
  const D = S.rsiLoop.demo;
  return (
    <div className="case-card">
      <p className="case-bar">
        <MadeAppMark tile="teal" size={28}>
          <SiteGlyph name="bubbleLines" width={16} height={16} />
        </MadeAppMark>
        <strong>{D.bot.name}</strong>
        {version}
      </p>
      <div className="case-ask">
        <Customer who={round} />
        <p>{D.bot[round].ask}</p>
      </div>
      <div className="case-answer" data-on={answered}>
        <p>{D.bot[round].reply}</p>
        {children}
      </div>
      <p className="case-field">
        {D.bot.field}
        <SiteGlyph name="arrowUp" width={14} height={14} strokeWidth={2.5} />
      </p>
    </div>
  );
}

function Verdict({ ok, on, children }: { ok: boolean; on: boolean; children: ReactNode }) {
  return (
    <span className="case-verdict" data-ok={ok} data-on={on}>
      <SiteGlyph name={ok ? "check" : "cross"} width={14} height={14} strokeWidth={3} />
      {children}
    </span>
  );
}

export function Cards({ beats }: { beats: number }) {
  const D = S.rsiLoop.demo;
  const has = (at: number) => beats >= at;
  const retest = has(beat("retest"));
  const better = has(beat("better"));
  const marks = FIRST.map((ok, i) => ({
    on: has(beat("score", i)),
    ok: ok || has(beat("marks", i)),
  }));
  const right = marks.filter(({ on, ok }) => on && ok).length;
  const scored = has(beat("score", 3));
  const firstSum = FIRST.filter(Boolean).length;
  return (
    <div className="cards" role="img" aria-label={`${D.label}. ${D.picture}`}>
      <div className="case" data-round="first" data-back={retest}>
        <Case
          round="first"
          answered={has(beat("try"))}
          version={
            <span className="case-version" data-scored={scored}>
              <b>v1</b>
              <i>
                {firstSum}/{FIRST.length}
              </i>
            </span>
          }
        >
          <Verdict ok={false} on={has(beat("score", 1))}>
            {D.wrong}
          </Verdict>
        </Case>
      </div>
      <div className="case" data-round="again" data-in={retest}>
        <Case
          round="again"
          answered={has(beat("marks"))}
          version={
            <span className="case-version" data-new={better}>
              <b>{D.candidate}</b>
              <b>v2</b>
            </span>
          }
        >
          <Verdict ok on={has(beat("marks", 1))}>
            {D.right}
          </Verdict>
        </Case>
      </div>
      <div className="score">
        <p className="score-head">
          <span>{D.rules}</span>
          <span
            className="score-sum"
            data-on={has(beat("score"))}
            data-state={right === FIRST.length ? "good" : scored ? "bad" : "open"}
          >
            <b>{right}</b>/{FIRST.length}
          </span>
        </p>
        <ul>
          {D.checks.map((rule, i) => {
            const { on, ok } = marks[i]!;
            return (
              <li key={rule}>
                <span>{rule}</span>
                <span className="score-mark" data-state={!on ? "open" : ok ? "good" : "bad"}>
                  <SiteGlyph name="cross" width={14} height={14} strokeWidth={3} />
                  <SiteGlyph name="check" width={14} height={14} strokeWidth={3} />
                </span>
              </li>
            );
          })}
        </ul>
        <p className="score-foot">{D.same}</p>
      </div>
      <div className="lesson" data-on={has(beat("improve"))}>
        <strong>{D.lesson.name}</strong>
        <span>{D.lesson.text}</span>
      </div>
      <span className="demo-mark">{D.label}</span>
    </div>
  );
}
