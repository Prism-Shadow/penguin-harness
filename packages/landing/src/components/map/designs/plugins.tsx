/**
 * One plugin becomes four pieces: the kernel checks it and puts each where it belongs. The example
 * is plugins/browser-automation; what it adds is in its `contributes`, in the server, CLI, web and
 * library half.
 */
import type { IconName } from "../../../../../ui/src/components/icons/icons";
import { Arrow, Box, Harness, useWords } from "./parts";
import "./plugins.css";

interface Place {
  name: string;
  piece: string;
}

const WORDS: Record<
  "zh" | "en",
  { plugin: string; kernel: string; checks: string; places: Place[] }
> = {
  zh: {
    plugin: "浏览器插件",
    kernel: "内核",
    checks: "检查、接上",
    places: [
      { name: "服务端", piece: "连接你的 Chrome" },
      { name: "CLI", piece: "penguin browser" },
      { name: "界面", piece: "浏览器面板" },
      { name: "Agent", piece: "使用浏览器的 Skill" },
    ],
  },
  en: {
    plugin: "Browser plugin",
    kernel: "Kernel",
    checks: "Checks, connects",
    places: [
      { name: "Server", piece: "Link to your Chrome" },
      { name: "CLI", piece: "penguin browser" },
      { name: "Page", piece: "Browser panel" },
      { name: "Agent", piece: "Skill for browsing" },
    ],
  },
};
const ICONS: readonly IconName[] = ["plug", "terminalPrompt", "panelRight", "file"];

export function Plugins() {
  const words = useWords(WORDS);
  return (
    <div className="dg-pl">
      <Box tone="accent" icon="appWindow" title={words.plugin} className="dg-side dg-pl-plugin" />
      <Arrow to="right" tone="accent" className="dg-pl-in" />
      <Arrow to="down" tone="accent" className="dg-pl-down" />
      <Harness>
        <div className="dg-pl-inside">
          <Box icon="checkCircle" title={words.kernel} note={words.checks} className="dg-side" />
          <Arrow to="down" tone="accent" className="dg-pl-down" />
          <svg
            className="dg-pl-fan"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {[12.5, 37.5, 62.5, 87.5].map((y) => (
              <path key={y} d={`M0 50C55 50 45 ${y} 100 ${y}`} />
            ))}
          </svg>
          <ul>
            {words.places.map(({ name, piece }, index) => (
              <li key={name}>
                <Box title={name}>
                  <Box
                    tone="accent"
                    icon={ICONS[index]!}
                    title={piece}
                    className={name === "CLI" ? "dg-pl-command" : ""}
                  />
                </Box>
              </li>
            ))}
          </ul>
        </div>
      </Harness>
    </div>
  );
}
