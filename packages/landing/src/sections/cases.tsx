/**
 * The home page's third question, an Agent app of your own: the App Center generating apps from one
 * sentence each and installing them, at the section's full width.
 */
import { AppGenerationDiagram } from "../components/application-diagrams";
import { S } from "../lib/strings";
import { Section } from "../components/section";

export function Cases() {
  const c = S.cases;

  return (
    <Section id="cases" eyebrow={c.eyebrow} title={c.os} subtitle={c.subtitle}>
      <AppGenerationDiagram />
    </Section>
  );
}
