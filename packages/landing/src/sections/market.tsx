/**
 * The official app market, the film's shelf: an App Market window whose first card is the reader's
 * own Contract Ledger, published in one click, followed by plugins from the market with their
 * covers, each opening its page on this site. In view the reader's app is published once, then the
 * shelf rests; reduced motion shows it published. A link under the window opens the full market.
 */
import { Link } from "react-router";
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { Section } from "../components/section";
import { ArrowRightIcon } from "../components/icons";
import { AppMark, appName } from "../components/application-diagrams";
import { useStoryScene } from "../components/story-scene";
import slidesCover from "../../../server/src/plugin/market-covers/use-bento-slides/cover-640.webp";
import dataCover from "../../../server/src/plugin/market-covers/data-analysis/cover-640.webp";
import supportCover from "../../../server/src/plugin/market-covers/penguin-support/cover-640.webp";
import evaluationCover from "../../../server/src/plugin/market-covers/agent-evaluation/cover-640.webp";
import browserCover from "../../../server/src/plugin/market-covers/browser-automation/cover-640.webp";
import companyCover from "../../../server/src/plugin/market-covers/agent-company/cover-640.webp";
import goalCover from "../../../server/src/plugin/market-covers/goal/cover-640.webp";

/** The market's plugins on the shelf, index-aligned with S.market.plugins: page id and cover. */
const MARKET_PLUGINS = [
  { id: "use-bento-slides", cover: slidesCover },
  { id: "data-analysis", cover: dataCover },
  { id: "penguin-support", cover: supportCover },
  { id: "agent-evaluation", cover: evaluationCover },
  { id: "browser-automation", cover: browserCover },
  { id: "agent-company", cover: companyCover },
  { id: "goal", cover: goalCover },
];

/** Who publishes these plugins: the organisation's name, the same in every language. */
const PUBLISHER = "Prism-Shadow";

const LAST_STEP = 2;
const TICK_MS = 1100;
/** Publishing plays once a visit: it rests far longer than it runs. */
const REST_TICKS = 40;

export function Market() {
  const c = S.market;
  const { ref, running, step } = useStoryScene<HTMLDivElement>(LAST_STEP, TICK_MS, REST_TICKS);
  const published = step >= LAST_STEP;
  return (
    <Section id="market" title={c.title} subtitle={c.subtitle}>
      <div
        ref={ref}
        className="story-stage story-market"
        data-story-diagram=""
        data-active={running}
      >
        <div className="product-scene market-window">
          <p className="market-head">
            <strong>{c.window}</strong>
            <span className="market-search" aria-hidden="true">
              <SiteGlyph name="search" width={14} height={14} />
              {c.search}
            </span>
          </p>
          <ul className="market-grid">
            <li className="market-card market-card-mine" data-published={published || undefined}>
              <span className="market-cover market-cover-mine" aria-hidden="true">
                <AppMark app="contracts" size={56} />
              </span>
              <span className="market-name">{appName("contracts")}</span>
              <span className="market-by">{c.mine}</span>
              <span className="market-action" data-pressed={step === 1 || undefined}>
                {published ? (
                  <>
                    <SiteGlyph name="check" width={13} height={13} aria-hidden="true" />
                    {c.published}
                  </>
                ) : (
                  c.publish
                )}
              </span>
            </li>
            {MARKET_PLUGINS.map((plugin, i) => (
              <li key={plugin.id} className="market-card">
                <Link to={`/plugins/${plugin.id}`} className="market-open">
                  <span className="market-cover">
                    <img src={plugin.cover} alt="" loading="lazy" />
                  </span>
                  <span className="market-name">{c.plugins[i]}</span>
                  <span className="market-by">{PUBLISHER}</span>
                  <span className="market-action market-action-install">{c.install}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <Link to="/plugins" className="story-more">
          {c.window}
          <ArrowRightIcon className="h-4 w-4" />
        </Link>
      </div>
    </Section>
  );
}
