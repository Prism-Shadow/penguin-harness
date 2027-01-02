import { Workflow } from "./replay";
import { Curves } from "./curves";
import { Dataset, Equipment, Cases, Interceptions, Skills, Contributions } from "./examples";
import { Prompts } from "./prompts";
import "./widget.css";

const views: Record<string, () => React.JSX.Element> = {
  "rsi-equipment": Equipment,
  "rsi-workflow": Workflow,
  "rsi-dataset": Dataset,
  "rsi-scores": () => <Curves />,
  "rsi-fit": () => <Curves compare />,
  "rsi-skills": Skills,
  "rsi-contributions": Contributions,
  "rsi-cases": Cases,
  "rsi-interceptions": Interceptions,
  "rsi-prompts": Prompts,
};
export function RsiFigure({ widget }: { widget: string }) {
  const View = views[widget];
  return View ? (
    <div className="rs-widget">
      <View />
    </div>
  ) : null;
}
