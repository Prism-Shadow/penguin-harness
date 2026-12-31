/**
 * Home, seven sections: the headline over the live app; the RSI Loop with the two modes that lead
 * into it; the Harness OS and its apps made by a sentence; the models and messaging apps it is
 * adapted to; five cases; what "open" means; and the close, with one install call.
 */
import { Hero } from "../sections/hero";
import { TraceLoop } from "../sections/trace-loop/trace-loop";
import { HarnessOs } from "../sections/harness-os";
import { Adapters } from "../sections/adapters/adapters";
import { Cases } from "../sections/cases";
import { Open } from "../sections/open";
import { Close } from "../sections/close";
import { SiteScrollTop } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { useHashLanding } from "../lib/use-hash-landing";

export function HomePage() {
  useHashLanding();
  return (
    <>
      <Hero />
      <TraceLoop />
      <HarnessOs />
      <Adapters />
      <Cases />
      <Open />
      <Close />
      <SiteScrollTop label={S.backToTop} targetId="home-top" />
    </>
  );
}
