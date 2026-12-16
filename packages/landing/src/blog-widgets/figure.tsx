/**
 * Modular `<figure>` adapter for blog posts (`MD_COMPONENTS.figure` in `pages/blog-post.tsx`).
 *
 * Ordinary drawn figures (`<figure class="post-figure" data-figure="…">`) pass straight through
 * untouched. When a post carries `data-widget="<id>"`, the matching interactive component mounts
 * above the figure's `<ol class="fig-steps">` and `<figcaption>`.
 */
import type { ComponentPropsWithoutRef } from "react";
import type { ExtraProps } from "react-markdown";
import { SuperAgentArchitectureWidget } from "./super-agent-architecture";
import { AgentTakeoverEvolutionWidget } from "./agent-takeover-evolution";
import { SkillAdamWidget } from "./gdpevo-skilladam";
import { GdpevoOrchestrationWidget } from "./gdpevo-orchestration";
import { RsiFigure } from "./chatbot-rsi";
import { RouterLabComparison, RouterLabFlow, RouterLabExample } from "./router-lab-intro";
import { RouterLabTestCost, RouterLabTradeoffs, RouterLabSourceSavings } from "./router-lab-charts";
import { RouterLabThreshold, RouterLabValidation } from "./router-lab-threshold";
import { RouterLabDataset } from "./router-lab-dataset";
import { RouterLabPrompt } from "./router-lab-reproduce";
import { RouterLabOutcomes } from "./router-lab-results";

type MdFigureProps = ComponentPropsWithoutRef<"figure"> &
  ExtraProps & {
    "data-widget"?: string;
  };

export function MdFigure({ node: _node, children, ...figureProps }: MdFigureProps) {
  const widget = figureProps["data-widget"];
  return (
    <figure {...figureProps}>
      {widget === "super-agent-architecture" && <SuperAgentArchitectureWidget />}
      {widget === "agent-takeover-evolution" && <AgentTakeoverEvolutionWidget />}
      {widget === "skilladam-loop" && <SkillAdamWidget />}
      {widget === "gdpevo-orchestration" && <GdpevoOrchestrationWidget />}
      {widget?.startsWith("rsi-") && <RsiFigure widget={widget} />}
      {widget === "router-lab-comparison" && <RouterLabComparison />}
      {widget === "router-lab-dataset" && <RouterLabDataset />}
      {widget === "router-lab-flow" && <RouterLabFlow />}
      {widget === "router-lab-example" && <RouterLabExample />}
      {widget === "router-lab-validation" && <RouterLabValidation />}
      {widget === "router-lab-threshold" && <RouterLabThreshold />}
      {widget === "router-lab-test-cost" && <RouterLabTestCost />}
      {widget === "router-lab-run-tradeoffs" && <RouterLabTradeoffs />}
      {widget === "router-lab-source-savings" && <RouterLabSourceSavings />}
      {widget === "router-lab-outcomes" && <RouterLabOutcomes />}
      {widget === "router-lab-prompt" && typeof children === "string" ? (
        <RouterLabPrompt label={figureProps["aria-label"] ?? ""} text={children} />
      ) : (
        children
      )}
    </figure>
  );
}
