/** A long tool result goes to a file; what the model gets stays short. The measured two runs beside. */
import { Box, Lane, Loop, Panel, useWords } from "./parts";

const WORDS = {
  zh: {
    call: "读一份日志",
    file: "全文存成文件",
    fileNote: "要用再读",
    head: "只带回开头和结尾",
    headNote: "最多 16,000 字符",
    chart: "读 16 份日志时，上下文有多长",
    limit: "满了，要压缩",
    without: "不设上限",
    with: "PenguinHarness",
    steps: "第几次请求",
    summary:
      "读 16 份日志：不设上限时，第 13 次请求就满了；PenguinHarness 全部读完只用 69,571 个 Token。",
  },
  en: {
    call: "Read a log",
    file: "The whole text, a file",
    fileNote: "Read when needed",
    head: "Only head and tail",
    headNote: "16,000 characters at most",
    chart: "Length of the context while 16 logs are read",
    limit: "Full, must compact",
    without: "No limit",
    with: "PenguinHarness",
    steps: "Request",
    summary:
      "Reading 16 logs: without a limit the context is full at request 13; PenguinHarness reads them all with 69,571 tokens.",
  },
};

/** Tokens, as published in the post `context-slope`: where each run starts and what a step adds. */
const START = 2_963;
const RUNS = { without: { step: 16_297, last: 13 }, with: { step: 4_163, last: 17 } };
const FULL = 197_952;

const [WIDTH, HEIGHT, LEFT, BOTTOM, TOP] = [320, 226, 34, 198, 24];
const x = (request: number) => LEFT + ((request - 1) / 16) * (WIDTH - LEFT - 8);
const y = (tokens: number) => BOTTOM - (tokens / 200_000) * (BOTTOM - TOP);
const end = ({ step, last }: { step: number; last: number }) => ({
  x: x(last),
  y: y(START + step * (last - 1)),
});

function Growth() {
  const words = useWords(WORDS);
  const [steep, flat] = [end(RUNS.without), end(RUNS.with)];
  return (
    <Panel title={words.chart}>
      <svg className="dg-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img">
        <title>{words.summary}</title>
        {[0, 100_000, 200_000].map((tokens) => (
          <g key={tokens}>
            <path className="dg-grid" d={`M${LEFT} ${y(tokens)}H${WIDTH}`} />
            <text x={LEFT - 6} y={y(tokens) + 4} textAnchor="end">
              {tokens === 0 ? 0 : `${tokens / 1000}K`}
            </text>
          </g>
        ))}
        <path className="dg-limit" d={`M${LEFT} ${y(FULL)}H${WIDTH}`} />
        <path className="dg-line" d={`M${x(1)} ${y(START)}L${steep.x} ${steep.y}`} />
        <path
          className="dg-line"
          data-tone="accent"
          d={`M${x(1)} ${y(START)}L${flat.x} ${flat.y}`}
        />
        <circle className="dg-dot" cx={steep.x} cy={steep.y} r="4.5" />
        <circle className="dg-dot" data-tone="accent" cx={flat.x} cy={flat.y} r="4.5" />
        <text className="dg-name" x={x(8.4)} y={y(142_000)} textAnchor="end">
          {words.without}
        </text>
        <text className="dg-name" x={LEFT} y={y(FULL) - 8}>
          {words.limit}
        </text>
        <text className="dg-name" data-tone="accent" x={WIDTH} y={flat.y - 13} textAnchor="end">
          {words.with}
        </text>
        {[1, 13, 17].map((request) => (
          <text key={request} x={x(request)} y={HEIGHT - 10} textAnchor="middle">
            {request}
          </text>
        ))}
        <text x={x(7)} y={HEIGHT - 10} textAnchor="middle">
          {words.steps}
        </text>
      </svg>
    </Panel>
  );
}

export function OutputToDisk() {
  const words = useWords(WORDS);
  return (
    <>
      <Loop>
        <Lane to="right" label={words.call} />
        <Lane to="left" tone="accent">
          <Box tone="accent" title={words.head} note={words.headNote} />
        </Lane>
        <div className="dg-lane" data-end="right">
          <Box tone="accent" icon="file" title={words.file} note={words.fileNote} />
          <i className="dg-from" data-tone="accent" />
        </div>
      </Loop>
      <Growth />
    </>
  );
}
