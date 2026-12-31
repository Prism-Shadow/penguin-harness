/**
 * The home page's section on what PenguinHarness is adapted to: models and chat apps, shown as one
 * conversation from end to end; and below, the self-evolution algorithms, which reach every app
 * through one interface.
 */
import { useState } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { Phrases } from "../../components/phrases";
import { HomeSection } from "../../components/section";
import { RSI_TOOLKITS } from "./algorithms";
import { AlgorithmsScene } from "./algorithms-scene";
import { AdaptersCanvas } from "./canvas";
import { adaptersStrings, algorithmsStrings } from "./strings";

export function Adapters() {
  const { locale } = useSiteLocale();
  const s = adaptersStrings(locale);
  const algorithms = algorithmsStrings(locale);
  // One picture plays at a time: the conversation waits while the scene below has the eye.
  const [below, setBelow] = useState(false);
  return (
    <HomeSection id="adapters" title={s.title}>
      <div className="adapters">
        <AdaptersCanvas locale={locale} held={below} />
        <h3 className="look-subtitle adapters-algorithms-heading">
          <Phrases>{algorithms.title(RSI_TOOLKITS.length)}</Phrases>
        </h3>
        <AlgorithmsScene locale={locale} onPlaying={setBelow} />
      </div>
    </HomeSection>
  );
}
