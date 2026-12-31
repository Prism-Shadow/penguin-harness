/**
 * Home, in the ten sections the product owner laid out: the first screen, the RSI Loop, the
 * Harness OS, deep adaptation, use cases, results, industry, installation, updates, community.
 */
import { Hero } from "../sections/hero";
import { RsiLoop } from "../sections/rsi-loop";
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
    <>
      <FlightLayer />
      <Hero />
      <RsiLoop />
      <HarnessOs />
      <Adapters />
      <Cases />
      <Results />
      <Scenarios />
      <Quickstart />
      <Updates />
      <Community />
      <SiteScrollTop label={S.backToTop} targetId="home-top" />
    </>
  );
}
