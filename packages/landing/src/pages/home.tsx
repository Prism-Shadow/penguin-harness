/**
 * Home, in the order the product owner laid out: the first screen, the RSI Loop, the Harness OS,
 * deep adaptation, use cases, results, industry, user voices, installation, questions, updates,
 * community. All of it in one look (look.css).
 */
import { Hero } from "../sections/hero";
import { RsiLoop } from "../sections/rsi-loop";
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
      <Hero />
      <RsiLoop />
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
      <SiteScrollTop label={S.backToTop} targetId="home-top" />
    </div>
  );
}
