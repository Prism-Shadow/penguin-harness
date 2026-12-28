/**
 * A new version while work goes on, drawn over time: the version above is exchanged, the layer
 * beneath stays, and the lines of what runs in it pass the moment unbroken.
 */
import type { IconName } from "../../../../../ui/src/components/icons/icons";
import { MapIcon } from "../map-icon";
import { Arrow, Box, Harness, useWords } from "./parts";
import "./hot-update.css";

const WORDS = {
  zh: {
    requests: "新请求",
    swap: "正在换",
    old: "旧版本",
    new: "新版本",
    back: "失败就退回",
    layer: "一直不换的一小层",
    work: ["终端", "SSH 连接", "Task"],
  },
  en: {
    requests: "Requests",
    swap: "Switching",
    old: "Old version",
    new: "New version",
    back: "Go back if it fails",
    layer: "The small layer that stays",
    work: ["Terminals", "SSH", "Tasks"],
  },
};
const WORK_ICONS: readonly IconName[] = ["terminalPrompt", "server", "pulse"];

/** Requests that are answered at once. */
function Asks({ count }: { count: number }) {
  return Array.from({ length: count }, (_, index) => <Arrow key={index} to="down" />);
}

export function HotUpdate() {
  const words = useWords(WORDS);
  return (
    <Harness>
      <div className="dg-hu">
        <span className="dg-hu-swap">{words.swap}</span>
        <div className="dg-hu-asks">
          <span>{words.requests}</span>
          <Asks count={3} />
        </div>
        {/* Those that come in between queue up, then go down into the new version. */}
        <div className="dg-hu-queue" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <div className="dg-hu-asks" data-after="">
          <i className="dg-hu-turn" />
          <Asks count={2} />
        </div>
        <Box title={words.old} className="dg-hu-version" />
        <div className="dg-hu-back">
          <Arrow to="left" tone="gone" label={words.back} />
        </div>
        <Box title={words.new} className="dg-hu-version" />
        <div className="dg-box dg-hu-layer" data-tone="accent">
          <b>{words.layer}</b>
          <ul>
            {words.work.map((name, index) => (
              <li key={name}>
                <MapIcon name={WORK_ICONS[index]!} />
                <span>{name}</span>
                <Arrow to="right" tone="accent" />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Harness>
  );
}
