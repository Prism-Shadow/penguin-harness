/** Two requests in a row: the start is the same and comes from the cache, only the end is new. */
import { Arrow, Bars, Box, Harness, useWords } from "./parts";
import "./stable-start.css";

const WORDS = {
  zh: {
    model: "模型",
    last: "上次请求",
    next: "这次请求",
    parts: ["工具", "系统提示词", "对话"],
    added: "新内容",
    cached: "和上次一样，从缓存读",
    setting: "改了设置",
    waits: "等下一段上下文",
    chart: "10 次请求的输入费用（模拟缓存）",
    clock: "每次刷新开头的时间",
    times: "4.96 倍",
  },
  en: {
    model: "Model",
    last: "Last request",
    next: "This request",
    parts: ["Tools", "System prompt", "Chat"],
    added: "New",
    cached: "Same as before, from the cache",
    setting: "A changed setting",
    waits: "Waits for the next context",
    chart: "Input cost of 10 requests (simulated cache)",
    clock: "Clock updated each time",
    times: "4.96 times",
  },
};

export function StableStart() {
  const words = useWords(WORDS);
  return (
    <>
      <Harness>
        <div className="dg-loop dg-stable-loop">
          <Box title={words.model} className="dg-side" />
          <div className="dg-stable">
            <small>{words.last}</small>
            <Arrow to="left" />
            {words.parts.map((part) => (
              <b key={part}>{part}</b>
            ))}
            <small>{words.next}</small>
            <Arrow to="left" tone="accent" />
            {words.parts.map((part) => (
              <b key={part} data-tone="accent">
                {part}
              </b>
            ))}
            <b className="dg-stable-new">{words.added}</b>
            <i className="dg-stable-same" />
            <span>{words.cached}</span>
            <Box tone="gone" icon="gear" title={words.setting} note={words.waits} />
          </div>
        </div>
      </Harness>
      <Bars
        title={words.chart}
        bars={[
          { label: words.clock, value: 0.3891, shown: "$0.3891", change: words.times },
          { label: "PenguinHarness", value: 0.0784, shown: "$0.0784", accent: true },
        ]}
      />
    </>
  );
}
