/**
 * A ```a2ui fence of a reply: the grammar judges it, the card of its type draws it. What can't be
 * drawn is one quiet line, with what the model wrote folded under it, so nothing is lost and
 * nobody has to read it. While the reply streams a line holds the place and nothing is parsed.
 */
import { Component, useMemo } from "react";
import type { ComponentType, ReactNode } from "react";
import { parseA2ui } from "@prismshadow/a2ui";
import type { A2uiSpec } from "@prismshadow/a2ui";
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockLine,
  Fold,
  FoldContent,
  FoldTrigger,
  Status,
} from "@prismshadow/penguin-kit";
import { CalloutCard } from "./callout-card";
import { useWords } from "./card";
import { ChartCard } from "./chart-card";
import { ChoiceCard } from "./choice-card";
import { A2uiBlockKey, blockHash } from "./draft";
import { FormCard } from "./form-card";
import { MetricsCard } from "./metrics-card";
import { ResourcesCard } from "./resources-card";
import { StepsCard } from "./steps-card";
import { ClockCard, CountdownCard } from "./time-cards";
import { WeatherCard } from "./weather-card";

const CARDS: {
  readonly [T in A2uiSpec["type"]]: ComponentType<{ spec: Extract<A2uiSpec, { type: T }> }>;
} = {
  choice: ChoiceCard,
  form: FormCard,
  steps: StepsCard,
  callout: CalloutCard,
  weather: WeatherCard,
  clock: ClockCard,
  countdown: CountdownCard,
  metrics: MetricsCard,
  chart: ChartCard,
  resources: ResourcesCard,
};

/** Shows the fallback when a card throws, so a reply never goes down with one. */
class Guard extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function NotDrawn({ source, reason }: { source: string; reason?: string }) {
  const words = useWords();
  // The checker's own words are English and for the agent: they stand under what it wrote.
  const lines = [...source.split("\n"), ...(reason === undefined ? [] : ["", reason])];
  return (
    <Fold data-a2ui="invalid" className="not-prose my-3">
      <FoldTrigger>{words.notDrawn}</FoldTrigger>
      <FoldContent className="flex flex-col gap-2 pt-1 text-sm">
        <p>{words.notDrawnWhy}</p>
        <CodeBlock size="sm">
          <CodeBlockContent wrap>
            {lines.map((line, i) => (
              <CodeBlockLine key={i}>{line}</CodeBlockLine>
            ))}
          </CodeBlockContent>
        </CodeBlock>
      </FoldContent>
    </Fold>
  );
}

function Drawn({ source }: { source: string }) {
  const { spec, issues } = useMemo(() => parseA2ui(source), [source]);
  const key = useMemo(() => blockHash(source), [source]);
  if (spec === undefined) {
    const first = issues.find((issue) => issue.level === "error") ?? issues[0];
    return <NotDrawn source={source} reason={first?.message.trim().split("\n", 1)[0]} />;
  }
  const Card = CARDS[spec.type] as ComponentType<{ spec: A2uiSpec }>;
  return (
    <Guard fallback={<NotDrawn source={source} />}>
      <div data-reveal className="not-prose">
        <A2uiBlockKey.Provider value={key}>
          <Card spec={spec} />
        </A2uiBlockKey.Provider>
      </div>
    </Guard>
  );
}

function Pending() {
  const words = useWords();
  return (
    <div aria-busy="true" className="my-3 text-sm">
      <Status status="running">{words.composing}</Status>
    </div>
  );
}

export function ReplyCardBlock({
  source,
  streaming = false,
}: {
  source: string;
  streaming?: boolean;
}) {
  return streaming ? <Pending /> : <Drawn source={source} />;
}
