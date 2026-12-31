/**
 * Home. The first screen and the RSI Loop share one dark stage; the sections under it follow the
 * visitor's theme in the same look (look.css).
 */
import { LoopSection } from "../sections/stage/loop";
import { Opening } from "../sections/stage/opening";
import { Stage } from "../sections/stage/stage";
import { HarnessOs } from "../sections/harness-os";
import { Adapters } from "../sections/adapters/adapters";
import { Cases } from "../sections/cases";
import { Open } from "../sections/open";
import { Close } from "../sections/close";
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
      <Open />
      <Close />
      <SiteScrollTop label={S.backToTop} targetId="home-top" />
    </div>
  );
}
