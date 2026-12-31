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
  { ms: 1300 }, // 1: the first version answers, and fills in the refund
  { ms: 1500 }, // 2: scored: the fee is wrong
  { ms: 1600 }, // 3: improved: the rule it missed
  { ms: 1500 }, // 4: retested and upgraded: v2 gets the same question
  { ms: 1700 }, // 5: it answers by the rule
  { ms: 700 }, // 6: the customer submits the refund
];
const ANSWERED = 1;
const SCORED = 2;
const IMPROVED = 3;
const UPGRADED = 4;
const ANSWERED_AGAIN = 5;
const PRESSED = 6;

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
  const done = step > PRESSED;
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

/** The loop as the conversation tells it: three lines, each written when its work is done. */
function Loop({ step }: { step: number }) {
  const T = useHeroStageCopy().loop;
  return (
    <div className="stage-loop">
      <p>
        <SiteGlyph name="refresh" />
        {T.name}
      </p>
      <ol>
        {T.steps.map(([name, found], i) => {
          const written = step >= [SCORED, IMPROVED, UPGRADED][i]!;
          const now = step >= [0, SCORED, IMPROVED][i]!;
          return (
            <li key={name} data-state={written ? "done" : now ? "now" : "ahead"}>
              <i>
                <SiteGlyph name="check" strokeWidth={3} />
              </i>
              <b>{name}</b>
              <span>{found}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Where the customer's pointer goes: the question, then the button. */
const targets = ["question", "submit"] as const;

/** The app beside the chat, in use: a question, the bot's answer and the refund it fills in. */
function Bot({ step }: { step: number }) {
  const T = useHeroStageCopy();
  const second = step >= UPGRADED;
  const answered = second ? step >= ANSWERED_AGAIN : step >= ANSWERED;
  const submitted = step > PRESSED;
  const box = useRef<HTMLElement>(null);
  // The pointer stands on the things themselves, wherever the language and the width put them.
  const [places, setPlaces] = useState([
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ]);
  useLayoutEffect(() => {
    const pane = box.current;
    if (!pane) return;
    const measure = () => {
      const from = pane.getBoundingClientRect();
      setPlaces(
        targets.map((name) => {
          const at = pane.querySelector(`[data-target="${name}"]`)!.getBoundingClientRect();
          return { x: at.right - from.left - 18, y: at.bottom - from.top - 11 };
        }),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    return () => observer.disconnect();
  }, []);
  const away = step >= ANSWERED_AGAIN;
  const hand = places[away ? 1 : 0]!;
  const pressing = step === 0 || step === UPGRADED || step === PRESSED;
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
          <span key={text} data-target={i === 0 ? "question" : undefined}>
            {text}
          </span>
        ))}
      </div>
      <p className="bot-ask">{T.ask}</p>
      <div className="bot-answers">
        <p className="bot-typing" data-on={!answered}>
          <i />
          <i />
          <i />
        </p>
        <Reveal on={answered && !second}>
          <p className="bot-answer">{T.first}</p>
        </Reveal>
        <Reveal on={answered && second}>
          <p className="bot-answer">{T.second}</p>
        </Reveal>
      </div>
      <Reveal on={answered} delay={200} className="bot-slip">
        <p>{T.slip.title}</p>
        <dl>
          <dt>{T.slip.show[0]}</dt>
          <dd>{T.slip.show[1]}</dd>
          <dt>{T.slip.fee}</dt>
          <dd className="bot-fee" data-state={second ? "right" : step >= SCORED ? "wrong" : ""}>
            <SiteGlyph name={second ? "check" : "cross"} strokeWidth={3} />
            {second ? T.slip.withFee : T.slip.without}
          </dd>
        </dl>
        <span className="bot-submit" data-target="submit" data-ready={second} data-done={submitted}>
          <span>{T.slip.submit}</span>
          <span>
            <SiteGlyph name="check" strokeWidth={3} />
            {T.slip.submitted}
          </span>
        </span>
      </Reveal>
      <p className="bot-field">
        {T.field}
        <span>
          <SiteGlyph name="arrowUp" />
        </span>
      </p>
      <span
        className="bot-hand"
        data-away={away}
        style={{ transform: `translate(${hand.x}px, ${hand.y}px)` }}
      >
        <svg viewBox="0 0 24 24" data-press={pressing}>
          <path d="M5.5 3.21V20.8c0 .45.54.67.85.35l4.86-4.86a.5.5 0 0 1 .35-.15h6.87a.5.5 0 0 0 .35-.85L6.35 2.86a.5.5 0 0 0-.85.35Z" />
        </svg>
      </span>
    </section>
  );
}
