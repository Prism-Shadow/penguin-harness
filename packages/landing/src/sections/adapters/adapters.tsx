/**
 * The home page's section on what PenguinHarness is adapted to: every vendor's models on one side
 * and the chat apps people already use on the other, with one agent between them; and below, the
 * self-evolution algorithms, which reach every app through one interface.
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
  // One picture plays at a time: the canvas ends its exchange, then waits for the scene below.
  const [below, setBelow] = useState(false);
  return (
    <Section id="adapters" title={s.title} lead={s.lead}>
      <AdaptersCanvas locale={locale} held={below} />
      <FocusHeading
        as="h3"
        point={algorithms.title}
        rest={algorithms.lead(RSI_TOOLKITS.length)}
        className="adapters-algorithms-heading"
      />
      <AlgorithmsScene locale={locale} onPlaying={setBelow} />
    </Section>
  );
}
