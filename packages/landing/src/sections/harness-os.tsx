/**
 * Why a Harness has to be an operating system, as the film's before and after. Before: four
 * standalone Harnesses side by side, each stopped by its own failure (the rate limit, the Token
 * quota, the CPU, a port another one holds). After: one app in PenguinHarness, a Harness of its
 * own — its agent, Skills, workbench and Traces — on the core SDK every app shares, growing from a
 * shed into a skyscraper version by version. In view the four versions rise one after another and
 * the finished skyline rests before the next replay; reduced motion shows the skyline.
 */
import { SiteGlyph, type SiteGlyphName } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { Section } from "../components/section";
import { AppMark, appName } from "../components/application-diagrams";
import { useStoryScene } from "../components/story-scene";

/** The npm package every app is built on: an identifier, the same in every language. */
const SDK_PACKAGE = "@prismshadow/penguin-core";

/** What one Harness is made of; product terms, the same in every language. */
const HARNESS_PARTS: ReadonlyArray<{ glyph: SiteGlyphName; name: string }> = [
  { glyph: "robot", name: "Agent" },
  { glyph: "puzzle", name: "Skill" },
  { glyph: "appWindow", name: "Workbench" },
  { glyph: "history", name: "Trace" },
];

/** One version a step: a version rises on each tick, then the skyline rests. */
const VERSIONS = 4;
const TICK_MS = 700;
const REST_TICKS = 9;

/** The four versions, from a shed to a skyscraper, each drawn at its own size in the brand blues. */
function Building({ version }: { version: number }) {
  switch (version) {
    case 0:
      return (
        <svg viewBox="0 0 60 44" width="60" height="44" aria-hidden="true">
          <path d="M4 21 L30 3 L56 21 Z" className="why-roof" />
          <rect x="10" y="20" width="40" height="24" rx="2" className="why-wall-pale" />
          <rect x="25" y="28" width="10" height="16" rx="1.5" className="why-door" />
        </svg>
      );
    case 1:
      return (
        <svg viewBox="0 0 56 60" width="56" height="60" aria-hidden="true">
          <path d="M2 18 L28 2 L54 18 Z" className="why-door" />
          <rect x="6" y="17" width="44" height="43" rx="2" className="why-wall-soft" />
          {[0, 1].map((r) =>
            [0, 1, 2].map((c) => (
              <rect
                key={`${r}${c}`}
                x={12 + c * 12}
                y={23 + r * 15}
                width="8"
                height="10"
                rx="1"
                className="why-window"
              />
            )),
          )}
        </svg>
      );
    case 2:
      return (
        <svg viewBox="0 0 48 80" width="48" height="80" aria-hidden="true">
          <rect x="2" y="2" width="44" height="78" rx="2" className="why-wall-mid" />
          {Array.from({ length: 6 }, (_, r) =>
            [0, 1, 2].map((c) => (
              <rect
                key={`${r}${c}`}
                x={8 + c * 12}
                y={8 + r * 12}
                width="8"
                height="7"
                rx="1"
                className="why-window"
              />
            )),
          )}
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 40 104" width="40" height="104" aria-hidden="true">
          <rect x="18" y="0" width="3" height="11" className="why-spire" />
          <path d="M6 16 L20 9 L34 16 V104 H6 Z" className="why-wall-deep" />
          {Array.from({ length: 10 }, (_, r) =>
            [0, 1, 2].map((c) => (
              <rect
                key={`${r}${c}`}
                x={10 + c * 8}
                y={20 + r * 8}
                width="5"
                height="5"
                rx="1"
                className="why-window"
              />
            )),
          )}
        </svg>
      );
  }
}

/** One standalone Harness, stopped by its failure: the window's title bar and the alert in it. */
function FailingHarness({
  index,
  glyph,
  title,
  detail,
  meter = false,
}: {
  index: number;
  glyph: SiteGlyphName;
  title: string;
  detail?: string;
  meter?: boolean;
}) {
  return (
    <li className="why-window-card">
      <span className="why-window-bar" aria-hidden="true">
        <i />
        <i />
        <i />
        <span>{`harness-0${index + 1}`}</span>
      </span>
      <span className="why-alert">
        <SiteGlyph name={glyph} width={16} height={16} aria-hidden="true" />
        <span className="why-alert-text">
          <strong>{title}</strong>
          {detail && <small>{detail}</small>}
          {meter && <span className="why-meter" aria-hidden="true" />}
        </span>
      </span>
    </li>
  );
}

export function HarnessOs() {
  const c = S.harnessOs;
  const { ref, running, step } = useStoryScene<HTMLDivElement>(VERSIONS, TICK_MS, REST_TICKS);
  return (
    <Section id="harness-os" title={c.title} subtitle={c.subtitle}>
      <div
        ref={ref}
        className="story-stage story-why"
        data-story-diagram=""
        data-active={running}
        role="group"
        aria-label={c.title}
      >
        <div className="why-before">
          <p className="story-pane-label story-pane-label-danger">{c.before}</p>
          <p className="why-before-note">{c.beforeNote}</p>
          <ul className="why-pile">
            <FailingHarness
              index={0}
              glyph="triangleAlert"
              title="429 Too Many Requests"
              detail={c.rateDetail}
            />
            <FailingHarness index={1} glyph="coin" title={c.quota} detail={c.quotaDetail} />
            <FailingHarness index={2} glyph="chip" title="CPU 100%" meter />
            <FailingHarness index={3} glyph="alertCircle" title={c.env} detail={c.envDetail} />
          </ul>
        </div>
        <span className="story-arrow" aria-hidden="true">
          <SiteGlyph name="arrowRightCentered" className="story-arrow-wide" />
          <SiteGlyph name="arrowDown" className="story-arrow-narrow" />
        </span>
        <div className="why-after">
          <p className="story-pane-label">PenguinHarness</p>
          <div className="product-scene why-harness">
            <div className="why-harness-head">
              <AppMark app="competitor" size={48} />
              <span>
                <strong>{appName("competitor")}</strong>
                <span className="story-chip story-chip-blue">{c.ownHarness}</span>
              </span>
            </div>
            <ul className="why-parts">
              {HARNESS_PARTS.map((part) => (
                <li key={part.name}>
                  <SiteGlyph name={part.glyph} width={16} height={16} aria-hidden="true" />
                  {part.name}
                </li>
              ))}
            </ul>
            <ol className="why-growth">
              {Array.from({ length: VERSIONS }, (_, version) => (
                <li key={version} data-built={step > version || undefined}>
                  <Building version={version} />
                  <span>{`v${version + 1}`}</span>
                </li>
              ))}
            </ol>
            <div className="why-sdk">
              <SiteGlyph name="anvil" width={20} height={20} aria-hidden="true" />
              <strong>Penguin SDK</strong>
              <code>{SDK_PACKAGE}</code>
              <span>{c.sdkNote}</span>
            </div>
          </div>
        </div>
      </div>
    </Section>
  );
}
