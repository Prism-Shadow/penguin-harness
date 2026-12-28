/**
 * Practice, look at what went wrong, write it into the Skill, practice again; the measured scores
 * on tasks it has never seen stand beside.
 */
import type { ReactNode } from "react";
import { Arrow, Bars, Harness, useWords } from "./parts";
import "./evolve.css";

/** As published in the post `gdpevo-self-evolution`: the mean of the six test sets, three runs. */
const SCORES = { before: 56.32, after: 70.25, gain: 13.93 };

const WORDS = {
  zh: {
    steps: ["做练习题", "看得分和过程", "改进 Skill"],
    again: "再做一遍",
    chart: "DeepSeek-V4.1-Flash 做 30 道新题，满分 100",
    before: "练习前",
    after: "练习后",
  },
  en: {
    steps: ["Practice", "See what failed", "Improve the Skill"],
    again: "Practice again",
    chart: "DeepSeek-V4.1-Flash on 30 new tasks, out\u00a0of\u00a0100",
    before: "Before",
    after: "After practice",
  },
};

const [RIGHT, WRONG] = ["M-4 0l3 3 5-6", "M-3.5-3.5l7 7M3.5-3.5l-7 7"];
/** What each step looks at, in the same frame of 84 x 64. */
const PICTURES: readonly ReactNode[] = [
  // The tasks: some right, some wrong.
  [RIGHT, WRONG, RIGHT, WRONG, WRONG, RIGHT].map((mark, index) => (
    <g
      key={index}
      transform={`translate(${18 + (index % 3) * 24} ${20 + Math.floor(index / 3) * 24})`}
    >
      <rect x="-9" y="-9" width="18" height="18" rx="5" />
      <path className={mark === WRONG ? "dg-ev-wrong" : undefined} d={mark} />
    </g>
  )),
  // One that went wrong, under the glass.
  <g key="look">
    <rect x="14" y="8" width="42" height="48" rx="6" />
    <path d="M23 20H47M23 30H39M23 40H34" />
    <circle className="dg-ev-glass" cx="54" cy="38" r="13" />
    <path d="M63.5 47.5L72 56" />
    <path className="dg-ev-wrong" transform="translate(54 38)" d={WRONG} />
  </g>,
  // The Skill with its new lines.
  <g key="skill">
    <path d="M20 14a6 6 0 0 1 6-6H50L64 22V50a6 6 0 0 1-6 6H26a6 6 0 0 1-6-6Z" />
    <path d="M50 8V22H64" />
    <path d="M29 24H42M29 33H55" />
    <path className="dg-ev-new" d="M29 42H55M29 49H46" />
  </g>,
];

export function Evolve() {
  const words = useWords(WORDS);
  const last = words.steps.length - 1;
  return (
    <>
      <Harness>
        <div className="dg-ev">
          <ol>
            {words.steps.map((step, index) => (
              <li key={step}>
                <div className="dg-box dg-side" data-tone={index === last ? "accent" : "quiet"}>
                  <svg viewBox="0 0 84 64" aria-hidden="true">
                    {PICTURES[index]}
                  </svg>
                  <b>{step}</b>
                </div>
                {index < last && <Arrow to="right" />}
              </li>
            ))}
          </ol>
          <span className="dg-ev-again">{words.again}</span>
        </div>
      </Harness>
      <Bars
        title={words.chart}
        max={100}
        bars={[
          { label: words.before, value: SCORES.before, shown: SCORES.before.toFixed(2) },
          {
            label: words.after,
            value: SCORES.after,
            shown: SCORES.after.toFixed(2),
            change: `+${SCORES.gain}`,
            accent: true,
          },
        ]}
      />
    </>
  );
}
