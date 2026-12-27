/**
 * The tree as components: each element resolved against the reply's state and drawn by its block.
 * An element is keyed and memoised by its own node, which the parser keeps identical while nothing
 * in it changes, so a long reply redraws only what the last words touched.
 */
import { createContext, memo, useContext } from "react";
import type { ReactNode } from "react";
import { elementFallback, formatFigure, markdownOf, resolveProps } from "@prismshadow/floe";
import type {
  FloeElement,
  FloeMarkdown,
  FloeName,
  FloeNode,
  FloePropsMap,
} from "@prismshadow/floe";
import { Badge } from "../../feedback/badge/badge";
import { ProgressBar } from "../../feedback/progress-bar/progress-bar";
import { FloeButton, FloeForm } from "./actions";
import { Chart } from "./chart";
import { FloeCallout, FloeDetails, FloeTabs } from "./containers";
import { FloeChoice, FloeInput, FloeSelect, FloeSlider, FloeToggle } from "./controls";
import { EvolutionCard, EvolutionPending } from "./evolution/evolution-card";
import { tookBack } from "./evolution/evolution-model";
import { Evidence, hasEvidence } from "./evidence";
import { flowGroups, holdsPlates } from "./flow";
import type { FlowGroup } from "./flow";
import { useFloeHost, useFloeMarkdown, useLaterResult } from "./host";
import { useFloeLive } from "./live";
import { Plate, useFloeDepth } from "./plate";
import type { RevealArrival } from "../prose/stream-arrivals";
import { useFloeScope } from "./scope";
import { Stat } from "./stat";
import { Step, TimelineEvent } from "./steps";
import { TONE_INK, TONE_NAME } from "./tone";

/** The reply is still being written: text in a block that is not closed keeps growing. */
export const FloeStreaming = createContext(false);

/** The runs just arrived in the reply's prose, by the id of the node they fell in. */
export const FloeArrivals = createContext<ReadonlyMap<string, readonly RevealArrival[]>>(new Map());

/** Prose on the page fades in as every reply's text does; text in a block comes with the block. */
function PageProse({ node }: { node: FloeMarkdown }) {
  const arrivals = useContext(FloeArrivals).get(node.id);
  return <MarkdownNode node={node} {...(arrivals !== undefined ? { arrivals } : {})} />;
}

const MarkdownNode = memo(function MarkdownNode({
  node,
  arrivals,
}: {
  node: FloeMarkdown;
  arrivals?: readonly RevealArrival[];
}) {
  const Markdown = useFloeMarkdown();
  const streaming = useContext(FloeStreaming);
  const { scope } = useFloeScope();
  const depth = useFloeDepth();
  const body = (
    <Markdown
      text={markdownOf(node, scope)}
      streaming={streaming}
      {...(arrivals !== undefined ? { arrivals } : {})}
    />
  );
  return depth > 0 ? <div className="floe-md">{body}</div> : body;
});

/** Siblings, grouped as they are laid out. */
export function FloeFlow({ nodes }: { nodes: readonly FloeNode[] }) {
  const depth = useFloeDepth();
  return flowGroups(nodes, depth === 0).map((group) => <Group key={group.key} group={group} />);
}

function Group({ group }: { group: FlowGroup }) {
  if (group.kind === "node") {
    return group.node.kind === "markdown" ? (
      <PageProse node={group.node} />
    ) : (
      <ElementNode node={group.node} {...(group.belongs ? { belongs: group.belongs } : {})} />
    );
  }
  const items = group.nodes.map((node) => <ElementNode key={node.id} node={node} />);
  if (group.kind === "stats") return <div className="floe-stats">{items}</div>;
  if (group.kind === "inline") return <div className="floe-inline">{items}</div>;
  return (
    <Plate kind="Group">
      <FloeFlow nodes={group.nodes} />
    </Plate>
  );
}

const ElementNode = memo(function ElementNode({
  node,
  belongs,
}: {
  node: FloeElement;
  /** What follows an Evolution and is part of its card: a Details, the buttons in its foot. */
  belongs?: readonly FloeElement[];
}) {
  const Markdown = useFloeMarkdown();
  const { scope } = useFloeScope();
  const { lang } = useFloeHost();
  const resolved = resolveProps(node, scope, lang);
  if (resolved.hidden) return null;
  // A block takes its place once its tag is whole, so its head never rewrites itself; a chart may
  // draw what it has, since its plot keeps one height. A report is long to write: its plate says
  // so from the start and is filled in once.
  if (node.open && !node.tagDone && node.name !== "Chart") {
    return node.name === "Evolution" ? <EvolutionPending /> : null;
  }
  if (resolved.props === null) {
    // Nothing to draw yet: the place stays empty while the block is written, and a block that
    // never became drawable is read as text.
    if (node.open) return null;
    const text = elementFallback(node, scope, lang);
    return text === "" ? null : (
      <div className="floe-md">
        <Markdown text={text} streaming={false} />
      </div>
    );
  }
  return draw(node, resolved.props, belongs);
});

/** A block and the props of its own name, so each case below is typed by its name. */
type Drawn = { [Name in FloeName]: { name: Name; props: FloePropsMap[Name] } }[FloeName];

function draw(
  node: FloeElement,
  resolved: FloePropsMap[FloeName],
  belongs: readonly FloeElement[] | undefined,
) {
  const block = { name: node.name, props: resolved } as Drawn;
  const busy = node.open;
  const children = node.children.length > 0 ? <FloeFlow nodes={node.children} /> : null;
  switch (block.name) {
    case "Card": {
      const { title, subtitle, tone } = block.props;
      return (
        <Plate
          kind="Card"
          busy={busy}
          {...(title !== undefined
            ? { title: tone === undefined ? title : <Toned tone={tone}>{title}</Toned> }
            : {})}
          {...(subtitle !== undefined ? { subtitle } : {})}
          {...(hasEvidence(block.props) ? { foot: <Evidence {...block.props} /> } : {})}
        >
          {children}
        </Plate>
      );
    }
    case "Row":
      return (
        <Layout node={node} busy={busy}>
          <div className="floe-row" data-align={block.props.align}>
            {children}
          </div>
        </Layout>
      );
    case "Stack":
      return (
        <Layout node={node} busy={busy}>
          <div className="floe-stack">{children}</div>
        </Layout>
      );
    case "Grid":
      return (
        <Layout node={node} busy={busy}>
          <div className="floe-grid" data-columns={block.props.columns}>
            {node.children.map((child) => (
              <GridCell key={child.id} node={child} />
            ))}
          </div>
        </Layout>
      );
    case "Tabs":
      return <TabsNode node={node} />;
    case "Tab":
      return children;
    case "Details":
      return (
        <FloeDetails {...block.props} busy={busy}>
          {children}
        </FloeDetails>
      );
    case "Stat":
      return <Stat {...block.props} />;
    case "Chart":
      return <Chart {...block.props} busy={busy} />;
    case "Steps":
    case "Timeline": {
      const { title } = block.props;
      const Thread = block.name === "Steps" ? "ol" : "ul";
      return (
        <Plate kind={block.name} busy={busy} {...(title !== undefined ? { title } : {})}>
          <Thread className="floe-thread" data-kind={block.name}>
            {children}
          </Thread>
        </Plate>
      );
    }
    case "Step":
      return <Step {...block.props}>{children}</Step>;
    case "Event":
      return <TimelineEvent {...block.props}>{children}</TimelineEvent>;
    case "Callout":
      return (
        <FloeCallout {...block.props} busy={busy}>
          {children}
        </FloeCallout>
      );
    case "Progress":
      return <ProgressRow {...block.props} />;
    case "Badge":
      return <Badge tone={TONE_NAME[block.props.tone]}>{block.props.label}</Badge>;
    case "Slider":
      return <FloeSlider {...block.props} />;
    case "Select":
      return <FloeSelect {...block.props} />;
    case "Choice":
      return <FloeChoice {...block.props} />;
    case "Toggle":
      return <FloeToggle {...block.props} />;
    case "Input":
      return <FloeInput {...block.props} />;
    case "Form":
      return (
        <FloeForm {...block.props} node={node} busy={busy}>
          {children}
        </FloeForm>
      );
    case "Button":
      return <FloeButton {...block.props} />;
    case "Evolution":
      return <Report {...block.props} busy={busy} belongs={belongs ?? []} />;
    case "Sessions":
      return <Live node={node} props={block.props} />;
    case "State":
      return null;
  }
}

/** A block of live data, drawn by who has the data; where nobody does it is read as text. */
function Live({ node, props }: { node: FloeElement; props: object }) {
  const Block = useFloeLive(node.name);
  const Markdown = useFloeMarkdown();
  const { scope } = useFloeScope();
  const { lang } = useFloeHost();
  if (Block !== undefined) return <Block props={props} lang={lang} />;
  return (
    <div className="floe-md">
      <Markdown text={elementFallback(node, scope, lang)} streaming={false} />
    </div>
  );
}

/** A report and its buttons, the undo among them closed once the conversation shows it was done. */
function Report({
  belongs,
  ...props
}: FloePropsMap["Evolution"] & { busy: boolean; belongs: readonly FloeElement[] }) {
  const { scope } = useFloeScope();
  const { lang } = useFloeHost();
  const more = belongs.filter(({ name }) => name === "Details");
  const shown = belongs.flatMap((node) => {
    if (node.name !== "Button") return [];
    const { props: button, hidden } = resolveProps(node, scope, lang);
    return hidden || button === null
      ? []
      : [{ id: node.id, ...(button as FloePropsMap["Button"]) }];
  });
  // The one that names its run (`anytime`) is the undo, and only an upgrade has one.
  const undo =
    props.outcome === "improved" ? shown.find(({ anytime }) => anytime === true)?.send : undefined;
  const undone = tookBack(useLaterResult(undo));
  return (
    <EvolutionCard
      {...props}
      undone={undone}
      {...(more.length > 0 ? { more: <FloeFlow nodes={more} /> } : {})}
      {...(shown.length > 0
        ? {
            // The first is the one asked for, the ones after it are quieter.
            actions: shown.map(({ id, ...button }, i) => (
              <FloeButton
                key={id}
                {...button}
                quiet={i > 0}
                spent={undone && button.send === undo}
              />
            )),
          }
        : {})}
    />
  );
}

function Toned({ tone, children }: { tone: keyof typeof TONE_INK; children: string }) {
  return <span className={TONE_INK[tone]}>{children}</span>;
}

/** On the page a layout of loose blocks is one plate; a layout of plates only places them. */
function Layout({
  node,
  busy,
  children,
}: {
  node: FloeElement;
  busy: boolean;
  children: ReactNode;
}) {
  const depth = useFloeDepth();
  if (depth > 0) return children;
  const plates = holdsPlates(node);
  if (plates === undefined) return null;
  return plates ? (
    children
  ) : (
    <Plate kind="Group" busy={busy}>
      {children}
    </Plate>
  );
}

function GridCell({ node }: { node: FloeNode }) {
  const nodes = [node];
  if (flowGroups(nodes, false).length === 0) return null;
  return (
    <div className="floe-cell">
      <FloeFlow nodes={nodes} />
    </div>
  );
}

function TabsNode({ node }: { node: FloeElement }) {
  const { scope } = useFloeScope();
  const { lang } = useFloeHost();
  const panels = node.children.flatMap((child) => {
    if (child.kind !== "element" || child.name !== "Tab") return [];
    const { props, hidden } = resolveProps(child, scope, lang);
    if (hidden || props === null) return [];
    return [
      {
        key: child.id,
        label: (props as FloePropsMap["Tab"]).label,
        body: <FloeFlow nodes={child.children} />,
      },
    ];
  });
  return panels.length === 0 ? null : <FloeTabs panels={panels} busy={node.open} />;
}

function ProgressRow(props: FloePropsMap["Progress"]) {
  const { lang } = useFloeHost();
  const { label, value, max, tone } = props;
  const share = `${Math.round((max > 0 ? value / max : 0) * 100)}%`;
  const plain = props.format === undefined && props.unit === undefined;
  const shown = plain
    ? max === 100
      ? share
      : `${formatFigure(value, props, lang)} / ${formatFigure(max, props, lang)}`
    : formatFigure(value, props, lang);
  return (
    <div data-floe="Progress" className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0">{label}</span>
        <span className="font-medium tabular-nums">{shown}</span>
      </div>
      <ProgressBar
        size="md"
        value={value}
        max={max}
        label={label ?? shown}
        tone={tone === undefined || tone === "neutral" ? "accent" : TONE_NAME[tone]}
      />
    </div>
  );
}
