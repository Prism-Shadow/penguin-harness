/**
 * The home page's section on what PenguinHarness is adapted to: every vendor's models on one
 * side, the chat apps people already use on the other, and one agent between them.
 */
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { Section } from "../../components/section";
import { AdaptersCanvas } from "./canvas";
import { adaptersStrings } from "./strings";

export function Adapters() {
  const { locale } = useSiteLocale();
  const s = adaptersStrings(locale);
  return (
    <Section id="adapters" title={s.title} subtitle={s.subtitle}>
      <AdaptersCanvas locale={locale} />
    </Section>
  );
}
