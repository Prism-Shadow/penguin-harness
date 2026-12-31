/**
 * The product under the headline, already at work: one sentence, the app it became standing beside
 * the chat and being used, and the first turn of the loop, v1 to v2. The window is the app's own
 * layout (navigation, conversation, composer, app pane) drawn at reading size, on a scene of ice
 * and sea that runs into the page at its foot.
 *
 * Size contract. The stage fills the width it is given and is meant for the whole screen's; put it
 * straight in a full-width section. Its height never changes: 680px from 768px of width up, 700px
 * below. The window's top edge is 40px under the stage's own, and all that happens in the story
 * happens in the window's first 400px.
 *
 * The penguin stands on the scene at the window's upper right, where its flight begins.
 *
 * It plays once while it is in view and rests on the finished picture; "Replay" starts it again.
 * Reduced motion shows the finished picture.
 */
import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { SiteGlyph, useSiteLocale, useSiteTheme } from "@prismshadow/penguin-ui/site";
import type { SiteGlyphName } from "@prismshadow/penguin-ui/site";
import { MadeAppMark } from "../../components/app-mark";
import { usePlayback } from "../../components/product-window/playback";
import {
  after,
  Composer,
  ProductWindow,
  Reveal,
  UserMessage,
  WindowDots,
  WorkLine,
} from "../../components/product-window/product-window";
import { FlyingPenguin, useFlightAnchor } from "../../lib/flight";
import { gallerySurfaceUrl } from "../../lib/live-frame";
import { useVisibleActivity } from "../../lib/visible-activity";
import { Scene } from "./scene";
import { useHeroStageCopy } from "./strings";
import "./hero-stage.css";

/** The story, by what each step brings. */
const STORY = [
  { ms: 1500 }, // 1: the first version answers
  { ms: 1600 }, // 2: scored: that answer is wrong, and so are some of the test questions
  { ms: 1900 }, // 3: improved: the lesson
  { ms: 1900 }, // 4: retested: the same questions, now right
  { ms: 1700 }, // 5: upgraded: v2, asked the same question again
  { ms: 900 }, // 6: it answers by the new rules
];
const ANSWERED = 1;
const SCORED = 2;
const IMPROVED = 3;
const RETESTED = 4;
const UPGRADED = 5;
const ANSWERED_AGAIN = 6;

/** Which test questions the first version got right. */
const FIRST_PASSED = [true, false, false];

export function HeroStage() {
  const T = useHeroStageCopy();
  const { locale } = useSiteLocale();
  const { dark } = useSiteTheme();
  const { ref, active } = useVisibleActivity<HTMLDivElement>();
  const perch = useFlightAnchor<HTMLSpanElement>("hero");
  const [run, setRun] = useState(0);
  return (
    <div className="hero-stage">
      <Scene />
      <div className="hero-stage-window">
        <span ref={perch} className="hero-stage-penguin">
          <FlyingPenguin />
        </span>
        <span ref={ref} className="hero-stage-view" aria-hidden="true" />
        <div role="img" aria-label={T.picture}>
          <Story key={run} active={active} />
        </div>
      </div>
      <p className="hero-stage-foot">
        <span>{T.demo}</span>
        <button type="button" onClick={() => setRun(run + 1)}>
          <SiteGlyph name="rotateCcw" />
          {T.replay}
        </button>
        <a href={gallerySurfaceUrl("chat-new", locale, dark, false)}>
          {T.live}
          <SiteGlyph name="arrowUpRight" />
        </a>
      </p>
    </div>
  );
}

function Story({ active }: { active: boolean }) {
  const T = useHeroStageCopy();
  const step = usePlayback(STORY, { active });
  const done = step > ANSWERED_AGAIN;
  return (
    <ProductWindow className="stage-app">
      <Navigation done={done} />
      <section className="stage-chat">
        <header>
          <strong>{T.chats[0]}</strong>
          <span className="stage-state" data-done={done}>
            {done ? T.done : T.running}
          </span>
          <SiteGlyph name="panelBottom" data-glyph="panelBottom" />
          <SiteGlyph name="panelRight" data-glyph="panelRight" />
        </header>
        <div className="stage-talk">
          <UserMessage>{T.say}</UserMessage>
          <WorkLine tool={T.work.tool}>{T.work.did}</WorkLine>
          <p className="stage-built">{T.built}</p>
          <Loop step={step} />
        </div>
        <Composer placeholder={T.placeholder} model={T.model} />
      </section>
      <Bot step={step} />
    </ProductWindow>
  );
}

function Navigation({ done }: { done: boolean }) {
  const T = useHeroStageCopy();
  const items: readonly [SiteGlyphName, string][] = [
    ["pencil", T.nav.chat],
    ["robot", T.nav.agents],
    ["dashboard", T.nav.apps],
  ];
  return (
    <div className="stage-nav">
      <WindowDots />
      <p className="stage-project">
        <SiteGlyph name="panelLeft" />
        {T.project}
        <SiteGlyph name="chevronDown" />
      </p>
      <ul>
        {items.map(([icon, name]) => (
          <li key={name}>
            <SiteGlyph name={icon} data-glyph={icon} />
            {name}
          </li>
        ))}
      </ul>
      <p className="stage-group">{T.workspaces}</p>
      <p className="stage-folder">
        <SiteGlyph name="folderOpen" />
        {T.folder}
      </p>
      <ul className="stage-chats">
        {T.chats.map((chat, i) => (
          <li key={chat} data-current={i === 0}>
            <span>{chat}</span>
            {i === 0 && <i data-done={done} />}
          </li>
        ))}
      </ul>
      <p className="stage-user">
        <span>
          <SiteGlyph name="user" />
        </span>
        {T.user}
      </p>
    </div>
  );
}

/** The loop as the conversation shows it: how far it is, the lesson, the outcome. */
function Loop({ step }: { step: number }) {
  const T = useHeroStageCopy().loop;
  // The first try is made; the others are reached as the story gets there.
  const reached = [0, SCORED, IMPROVED, RETESTED];
  return (
    <div className="stage-loop">
      <p>
        <SiteGlyph name="refresh" />
        {T.name}
      </p>
      <ol>
        {T.steps.map((name, i) => (
          <li
            key={name}
            data-state={
              step < reached[i]! ? "ahead" : step < (reached[i + 1] ?? UPGRADED) ? "now" : "done"
            }
          >
            <i>
              <SiteGlyph name="check" strokeWidth={3} />
            </i>
            {name}
          </li>
        ))}
      </ol>
      <div className="stage-lesson">
        <span data-on={step < IMPROVED}>{T.testing}</span>
        <Reveal on={step >= IMPROVED} delay={300}>
          <SiteGlyph name="lightbulb" />
          {T.lesson}
        </Reveal>
      </div>
      <Reveal on={step >= UPGRADED} className="stage-better">
        <SiteGlyph name="arrowUp" strokeWidth={2.5} />
        {T.better}
      </Reveal>
    </div>
  );
}

/** The app beside the chat: the bot, a customer's question put to it, and how it does on others. */
function Bot({ step }: { step: number }) {
  const T = useHeroStageCopy();
  const second = step >= UPGRADED;
  const box = useRef<HTMLElement>(null);
  // The customer's hand is on the question it sends, wherever the language puts it.
  const [hand, setHand] = useState({ x: 0, y: 0 });
  useLayoutEffect(() => {
    const chip = box.current?.querySelector<HTMLElement>(".bot-chips span");
    if (chip) {
      setHand({
        x: chip.offsetLeft + chip.offsetWidth - 18,
        y: chip.offsetTop + chip.offsetHeight - 10,
      });
    }
  }, []);
  return (
    <section className="stage-bot" ref={box}>
      <header>
        <MadeAppMark tile="teal" size={18}>
          <SiteGlyph name="bubbleLines" width={11} height={11} />
        </MadeAppMark>
        <strong>{T.app}</strong>
        <span className="bot-version" data-second={second}>
          <b>v1</b>
          <SiteGlyph name="arrowRightCentered" />
          <b>v2</b>
        </span>
        <SiteGlyph name="cornersOut" />
      </header>
      <div className="bot-chips">
        {T.shortcuts.map((text, i) => (
          <span key={text} data-sent={i === 0}>
            {text}
          </span>
        ))}
      </div>
      <p className="bot-ask">{T.ask}</p>
      <div className="bot-answers">
        <Typing on={step === 0 || step === UPGRADED} />
        <Answer
          on={step >= ANSWERED && !second}
          marked={step >= SCORED}
          ok={false}
          note={T.firstNote}
        >
          {T.first}
        </Answer>
        <Answer on={step >= ANSWERED_AGAIN} marked={step > ANSWERED_AGAIN} ok note={T.secondNote}>
          {T.second}
        </Answer>
      </div>
      <div className="bot-exam">
        <p>
          <strong>{T.exam}</strong>
          <span>v1</span>
          <span>v2</span>
        </p>
        <ul>
          {T.cases.map((question, i) => (
            <li key={question}>
              <span>{question}</span>
              <Mark on={step >= SCORED} delay={150 + i * 180} ok={FIRST_PASSED[i]!} />
              <Mark on={step >= RETESTED} delay={250 + i * 260} ok />
            </li>
          ))}
        </ul>
      </div>
      <p className="bot-field">
        {T.field}
        <span>
          <SiteGlyph name="arrowUp" />
        </span>
      </p>
      <svg
        viewBox="0 0 24 24"
        className="bot-hand"
        style={{ left: hand.x, top: hand.y }}
        data-press={step === 0 || step === UPGRADED}
      >
        <path d="M5.5 3.21V20.8c0 .45.54.67.85.35l4.86-4.86a.5.5 0 0 1 .35-.15h6.87a.5.5 0 0 0 .35-.85L6.35 2.86a.5.5 0 0 0-.85.35Z" />
      </svg>
    </section>
  );
}

function Typing({ on }: { on: boolean }) {
  return (
    <p className="bot-typing" data-on={on}>
      <i />
      <i />
      <i />
    </p>
  );
}

function Answer({
  on,
  marked,
  ok,
  note,
  children,
}: {
  on: boolean;
  marked: boolean;
  ok: boolean;
  note: string;
  children: ReactNode;
}) {
  return (
    <Reveal on={on} className="bot-answer">
      <p>{children}</p>
      <span className="bot-note" data-on={marked} data-ok={ok}>
        <SiteGlyph name={ok ? "check" : "cross"} strokeWidth={3} />
        {note}
      </span>
    </Reveal>
  );
}

function Mark({ on, delay, ok }: { on: boolean; delay: number; ok: boolean }) {
  return (
    <span className="bot-mark" data-on={on} data-ok={ok} style={after(delay)}>
      <SiteGlyph name={ok ? "check" : "cross"} strokeWidth={3} />
    </span>
  );
}
