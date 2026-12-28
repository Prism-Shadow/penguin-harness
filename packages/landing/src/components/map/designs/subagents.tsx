/** A big piece of work leaves the main conversation, fills a context of its own, and one answer returns. */
import { Arrow, Harness, useWords } from "./parts";
import "./subagents.css";

const WORDS = {
  zh: {
    main: "主对话",
    sub: "子 Agent",
    own: "自己的上下文",
    task: "任务",
    answer: "结论",
    meanwhile: "接着做别的",
  },
  en: {
    main: "Main chat",
    sub: "Subagent",
    own: "A context of its own",
    task: "Task",
    answer: "Answer",
    meanwhile: "Work goes on",
  },
};

/** The steps of the main conversation: the one that hands over, and the one the answer is. */
const STEPS = 10;
const [OUT, BACK] = [2, 8];

export function Subagents() {
  const words = useWords(WORDS);
  return (
    <Harness>
      <div className="dg-subs">
        <b className="dg-subs-name">{words.main}</b>
        <div className="dg-box dg-subs-main" aria-hidden="true">
          {Array.from({ length: STEPS }, (_, step) => (
            <i key={step} data-tone={step === OUT || step === BACK ? "accent" : "quiet"} />
          ))}
        </div>
        <div className="dg-subs-between">
          <Arrow to="down" tone="accent" />
          <span data-tone="accent">{words.task}</span>
          <span className="dg-subs-goes-on">{words.meanwhile}</span>
          <span data-tone="accent">{words.answer}</span>
          <Arrow to="up" tone="accent" />
        </div>
        <span className="dg-subs-name">
          <b>{words.sub}</b>
          <small>{words.own}</small>
        </span>
        <div className="dg-box dg-subs-own" data-tone="accent" aria-hidden="true">
          <i />
        </div>
      </div>
    </Harness>
  );
}
