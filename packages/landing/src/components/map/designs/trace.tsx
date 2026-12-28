/** Every step is written to a file as it happens; after a restart the file is read and the next step follows. */
import { Arrow, Harness, useWords } from "./parts";
import { MapIcon } from "../map-icon";
import "./trace.css";

const WORDS = {
  zh: {
    chat: "对话",
    // Breaks before the verb where the gap is narrow.
    restart: "服务器\u200b重启",
    read: "读一遍",
    file: "Trace 文件",
  },
  en: {
    chat: "Chat",
    restart: "Server restarts",
    read: "Read back",
    file: "Trace file",
  },
};

const [BEFORE, AFTER] = [
  [1, 2, 3, 4, 5],
  [6, 7, 8],
];

function Steps({ steps, written = false }: { steps: readonly number[]; written?: boolean }) {
  return steps.map((step) =>
    written ? (
      <span key={step} className="dg-trace-written" aria-hidden="true">
        <Arrow to="down" tone="accent" />
        <i>{step}</i>
      </span>
    ) : (
      <b key={step}>{step}</b>
    ),
  );
}

export function Trace() {
  const words = useWords(WORDS);
  return (
    <Harness>
      <div className="dg-trace">
        <strong>{words.chat}</strong>
        <Steps steps={BEFORE} />
        <span className="dg-trace-gap">
          <MapIcon name="rotateCw" />
          {words.restart}
        </span>
        <Steps steps={AFTER} />
        <strong className="dg-trace-name">
          <MapIcon name="file" />
          {words.file}
        </strong>
        <Steps steps={BEFORE} written />
        <span className="dg-trace-read">
          <span>{words.read}</span>
          <Arrow to="up" tone="accent" />
        </span>
        <Steps steps={AFTER} written />
      </div>
    </Harness>
  );
}
