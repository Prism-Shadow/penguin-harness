/**
 * Home, seven sections: the headline over the live app; the RSI Loop with the two modes that lead
 * into it; the Harness OS and its apps made by a sentence; the models and messaging apps it is
 * adapted to; five cases; what "open" means; and the close, with one install call.
 */
import { Hero } from "../sections/hero";
import { RsiLoop } from "../sections/rsi-loop";
import { HarnessOs } from "../sections/harness-os";
import { Adapters } from "../sections/adapters/adapters";
import { Cases } from "../sections/cases";
import { Open } from "../sections/open";
import { Close } from "../sections/close";
import { FlightLayer } from "../lib/flight";
import { Numbers } from "../sections/numbers/numbers";
import { SiteScrollTop } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { useHashLanding } from "../lib/use-hash-landing";

export function HomePage() {
  useHashLanding();
  return (
    <>
      <FlightLayer />
      <Hero />
      <Numbers />
      <RsiLoop />
      <HarnessOs />
      <Adapters />
      <Cases />
      <Open />
      <Close />
      <SiteScrollTop label={S.backToTop} targetId="home-top" />
    </>
  );
}
