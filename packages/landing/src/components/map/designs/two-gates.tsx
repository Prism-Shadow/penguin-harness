/** A call passes two gates before it runs; a refusal goes back to the model. Both stand open by default. */
import { Arrow, Box, Harness, useWords } from "./parts";
import "./two-gates.css";

const WORDS = {
  zh: {
    model: "模型",
    tools: "执行",
    gates: [
      { name: "审批", state: "全部放行" },
      { name: "沙箱", state: "没有启用" },
    ],
    call: "一次调用",
    open: "默认都敞开",
    refused: "拦下来，也会告诉模型",
  },
  en: {
    model: "Model",
    tools: "Runs",
    gates: [
      { name: "Approval", state: "Allows all" },
      { name: "Sandbox", state: "Off" },
    ],
    call: "A call",
    open: "Both open by default",
    refused: "A refusal goes back to the model",
  },
};

/** A door that stands open, with the line of the call going through. */
function Door() {
  return (
    <svg viewBox="0 0 64 84" aria-hidden="true">
      <path className="dg-gates-way" d="M10 82V6q0-4 4-4h36q4 0 4 4v76" />
      <path className="dg-gates-leaf" d="M10 4v78l20-10V16z" />
      <circle cx="25" cy="36" r="1.5" />
    </svg>
  );
}

export function TwoGates() {
  const words = useWords(WORDS);
  return (
    <Harness>
      <div className="dg-loop dg-gates">
        <Box title={words.model} className="dg-side" />
        <div className="dg-gates-between">
          <Arrow to="right" className="dg-gates-call" />
          <span className="dg-gates-name">{words.call}</span>
          <p>{words.open}</p>
          {words.gates.map(({ name, state }) => (
            <div key={name} className="dg-gates-gate">
              <b>{name}</b>
              <Door />
              <span>{state}</span>
            </div>
          ))}
          <Arrow to="left" className="dg-gates-back" />
          <span className="dg-gates-refused">{words.refused}</span>
        </div>
        <Box title={words.tools} className="dg-side" />
      </div>
    </Harness>
  );
}
