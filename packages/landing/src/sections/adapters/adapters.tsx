/**
 * The home page's section on what PenguinHarness is adapted to: models and chat apps, shown as one
 * conversation from end to end; and below, the self-evolution algorithms, which reach every app
 * through one interface.
 */
import { useState } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { Section } from "../../components/section";
import { FocusHeading } from "../../lib/flight";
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
    <Section id="adapters" title={s.title} lead={s.lead}>
      <div className="adapters">
        <AdaptersCanvas locale={locale} held={below} />
        <FocusHeading
          as="h3"
          point={algorithms.title(RSI_TOOLKITS.length)}
          rest={algorithms.lead}
          className="look-subtitle adapters-algorithms-heading"
        />
        <AlgorithmsScene locale={locale} onPlaying={setBelow} />
      </div>
    </Section>
  );
}
