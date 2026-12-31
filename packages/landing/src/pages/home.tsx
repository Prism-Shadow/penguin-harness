/**
 * Home, in the order the product owner laid out: the first screen, the RSI Loop, the Harness OS,
 * deep adaptation, use cases, results, industry, user voices, installation, questions, updates,
 * community. The first two share one dark stage, the rest follows the visitor's theme in the same
 * look (look.css).
 */
import { Opening } from "../sections/stage/opening";
import { Stage } from "../sections/stage/stage";
import { TraceLoop } from "../sections/trace-loop/trace-loop";
import { HarnessOs } from "../sections/harness-os";
import { Adapters } from "../sections/adapters/adapters";
import { Cases } from "../sections/cases";
import { Results } from "../sections/results/results";
import { Scenarios } from "../sections/scenarios";
import { Voices } from "../sections/voices/voices";
import { Quickstart } from "../sections/install/quickstart";
import { Faq } from "../sections/faq/faq";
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
        <TraceLoop />
      </Stage>
      <HarnessOs />
      <Adapters />
      <Cases />
      <Results />
      <Scenarios />
      <Voices />
      <Quickstart />
      <Faq />
      <Updates />
      <Community />
      {/* On a phone it would lie on the page's own buttons and pictures. */}
      <div className="max-md:hidden">
        <SiteScrollTop label={S.backToTop} targetId="home-top" />
      </div>
    </div>
  );
}
