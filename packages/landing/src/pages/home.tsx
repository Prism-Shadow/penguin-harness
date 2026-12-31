/**
 * Home, in the ten sections the product owner laid out: the first screen, the RSI Loop, the
 * Harness OS, deep adaptation, use cases, results, industry, installation, updates, community. The first
 * two share one dark stage, the rest follows the visitor's theme in the same look (look.css).
 */
import { LoopSection } from "../sections/stage/loop";
import { Opening } from "../sections/stage/opening";
import { Stage } from "../sections/stage/stage";
import { HarnessOs } from "../sections/harness-os";
import { Adapters } from "../sections/adapters/adapters";
import { Cases } from "../sections/cases";
import { Results } from "../sections/results/results";
import { Scenarios } from "../sections/scenarios";
import { Quickstart } from "../sections/install/quickstart";
import { Updates } from "../sections/updates";
import { Community } from "../sections/community";
import { FlightLayer } from "../lib/flight";
import { SiteScrollTop } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { useHashLanding } from "../lib/use-hash-landing";

export function HomePage() {
  useHashLanding();
  return (
    <div className="look">
      <FlightLayer />
      <Stage>
        <Opening />
        <LoopSection />
      </Stage>
      <HarnessOs />
      <Adapters />
      <Cases />
      <Results />
      <Scenarios />
      <Quickstart />
      <Updates />
      <Community />
      <SiteScrollTop label={S.backToTop} targetId="home-top" />
    </div>
  );
}
