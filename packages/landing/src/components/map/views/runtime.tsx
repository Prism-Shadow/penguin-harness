/**
 * What runs where, and who talks to whom, in the shape of Docker's own architecture picture: the
 * clients on the left, the host in the middle with the server as a tall bar, what lies outside on
 * the right, and one coloured line per command. A button over the picture picks one of them.
 */
import { useMemo } from "react";
import {
  AREAS,
  CLIENTS,
  DISK,
  FLOWS,
  INSIDE,
  MACHINES,
  MODELS,
  PLATFORMS,
  REGISTRY,
  SERVER,
  SOURCES,
  TOOLS,
  runtime,
} from "../../../lib/map/views/runtime";
import type { Flow, Line, Part } from "../../../lib/map/views/runtime";
import type { ViewProps } from "../../../lib/map/views/types";
import { Arrows, Box, Diagram, Layer, useDiagram } from "./kit";
import type { Arrow } from "./kit";
import "./runtime.css";

const flowId = (flow: Flow): string => `runtime:${flow.id}`;

/** Solid, dotted, dashed and long-dashed, so that the lines differ without their colours too. */
const DASHES: Record<Flow["id"], string | undefined> = {
  send: undefined,
  install: "2 4",
  remote: "7 5",
  platform: "12 4 2 4",
};

/** How a line runs where the straight way between two middles would not do. */
function route({ from, to }: Line): Partial<Arrow> {
  // Low on its side, under the data folder and the way back.
  if (to === REGISTRY.id) return { level: "to", arriveAt: 0.8 };
  if (to === SERVER.id) return { level: "from" };
  if (to === PLATFORMS.id) return { leave: "bottom", arrive: "bottom", around: 28 };
  if (to === "engine/disk/traces") return { leave: "bottom", arrive: "top", level: "from" };
  return { level: "to" };
}

const sameWay = (a: Line) => (b: Line) => a.from === b.from && a.to === b.to;

/** Two flows share the way into a chat: it is drawn once, for the chosen one or for the first. */
function linesOf(chosen: Flow | undefined): Arrow[] {
  const inOrder = chosen ? [chosen, ...FLOWS.filter((flow) => flow !== chosen)] : FLOWS;
  const shown = ({ quiet }: Line, flow: Flow) => !quiet || flow === chosen;
  return inOrder.flatMap((flow, index) =>
    flow.lines
      .filter((line) => shown(line, flow))
      .filter((line) => !inOrder.slice(0, index).some(({ lines }) => lines.some(sameWay(line))))
      .map((line, at, all) => ({
        from: line.from,
        to: line.to,
        both: line.both,
        tone: flow.tone,
        dash: DASHES[flow.id],
        flow: flowId(flow),
        // A step of two lines is numbered once.
        step: all[at - 1]?.step === line.step ? undefined : String(line.step),
        ...route(line),
      })),
  );
}

function Piece({ part, className = "", chosen }: PieceProps & { part: Part }) {
  const { locale } = useDiagram();
  // On a phone the lines are gone, and the boxes themselves carry the numbers.
  const step = chosen?.lines.find(({ to }) => to === part.id)?.step;
  return (
    <Box id={part.id} title={part.title} className={`rt-piece ${className}`}>
      {part.note && <span className="rt-note">{part.note[locale]}</span>}
      {step !== undefined && <span className="rt-step">{step}</span>}
    </Box>
  );
}

interface PieceProps {
  chosen: Flow | undefined;
  className?: string;
}

function Pieces({ parts, ...rest }: PieceProps & { parts: readonly Part[] }) {
  return (
    <ul className="rt-pieces">
      {parts.map((part) => (
        <li key={part.id}>
          <Piece part={part} {...rest} />
        </li>
      ))}
    </ul>
  );
}

/** The commands, each with a sample of its line: choosing one lights its way and fades the rest. */
function Flows() {
  const { locale, stateOf, toggle } = useDiagram();
  return (
    <ul className="rt-flows">
      {FLOWS.map((flow) => (
        <li key={flow.id}>
          <button
            type="button"
            data-tone={flow.tone}
            data-line={flow.line[locale]}
            aria-pressed={stateOf(flowId(flow)) === "on"}
            onClick={() => toggle(flowId(flow))}
          >
            <svg viewBox="0 0 34 10" aria-hidden="true">
              <path d="M0 5H27" strokeDasharray={DASHES[flow.id]} />
              <path className="mv-arrow-head" d="M34 5l-7 -3.5v7z" />
            </svg>
            {flow.title[locale]}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function RuntimeView(props: ViewProps) {
  const chosen = FLOWS.find((flow) => flowId(flow) === props.selected);
  const links = useMemo(() => linesOf(chosen), [chosen]);
  return (
    <Diagram id="runtime" data={runtime} view={props}>
      <Flows />
      <div className="rt">
        <Layer
          id={AREAS.clients}
          title={{ zh: "入口", en: "Clients" }}
          tone="entrance"
          className="rt-column rt-clients"
        >
          <Pieces parts={CLIENTS} chosen={chosen} />
        </Layer>
        <Layer
          title={{ zh: "你的电脑（或自己的服务器）", en: "Your computer (or a server of yours)" }}
          tone="engine"
          className="rt-column rt-host"
        >
          <Piece part={SERVER} chosen={chosen} className="rt-server" />
          <Layer id={AREAS.project} tone="engine" className="rt-project">
            <Pieces parts={INSIDE} chosen={chosen} />
          </Layer>
          <Layer
            id={AREAS.tools}
            title={{ zh: "工具", en: "Tools" }}
            tone="capability"
            className="rt-tools"
          >
            <Pieces parts={TOOLS} chosen={chosen} />
          </Layer>
          <Layer
            id={AREAS.disk}
            title={{ zh: "数据目录", en: "Data folder" }}
            count={<code>~/.penguin/data</code>}
            tone="storage"
            className="rt-disk"
          >
            <Pieces parts={DISK} chosen={chosen} />
          </Layer>
        </Layer>
        <Layer
          title={{ zh: "外部", en: "Outside" }}
          tone="outside"
          className="rt-column rt-outside"
        >
          <Piece part={MODELS} chosen={chosen} className="rt-models" />
          <Layer
            id={AREAS.sources}
            title={{ zh: "插件来源", en: "Plugin sources" }}
            tone="extension"
            className="rt-sources"
          >
            <Pieces parts={SOURCES} chosen={chosen} />
          </Layer>
          <Piece part={MACHINES} chosen={chosen} className="rt-machines" />
          <Piece part={PLATFORMS} chosen={chosen} className="rt-platforms" />
        </Layer>
      </div>
      <Arrows links={links} />
    </Diagram>
  );
}
