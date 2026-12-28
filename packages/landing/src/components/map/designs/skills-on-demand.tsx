/** The model holds a list of the Skills, one line each, and opens the one it needs. The two sizes beside. */
import { Bars, Box, Harness, Lane, useWords } from "./parts";
import "./skills-on-demand.css";

const WORDS = {
  zh: {
    model: "模型",
    index: "目录",
    skills: "Skill",
    open: "打开要用的",
    one: "只读这一份",
    rest: "其余不占上下文",
    chart: "35 个内置 Skill，占多少 Token",
    all: "开头全部读进来",
    some: "目录加一个 Skill",
  },
  en: {
    model: "Model",
    index: "Index",
    skills: "Skills",
    open: "Open what it needs",
    one: "Only this is read",
    rest: "The rest takes no room",
    chart: "Tokens taken by 35 built-in Skills",
    all: "All read at the start",
    some: "Index and one Skill",
  },
};

/** Lengths of the index's lines, and which of them is opened. */
const LINES = [46, 60, 38, 54, 44, 58, 40];
const OPENED = 3;

function Index() {
  return (
    <svg viewBox="0 0 64 60" aria-hidden="true">
      {LINES.map((length, line) => (
        <path
          key={line}
          data-tone={line === OPENED ? "accent" : "quiet"}
          d={`M2 ${4 + line * 8.6}H${length}`}
        />
      ))}
    </svg>
  );
}

/** Every Skill of the measurement as a closed file; the opened one is written on. */
const FILES = Array.from({ length: 35 }, (_, file) => ({
  x: (file % 5) * 16 + 1,
  y: Math.floor(file / 5) * 20 + 1,
  opened: file === 15,
}));

function Files() {
  return (
    <svg viewBox="0 0 78 138" aria-hidden="true">
      {FILES.map(({ x, y, opened }) => (
        <path
          key={`${x} ${y}`}
          data-tone={opened ? "accent" : "quiet"}
          d={`M${x} ${y + 1.5}q0-1.5 1.5-1.5h6.5l4 4v10q0 1.5-1.5 1.5h-9q-1.5 0-1.5-1.5z`}
        />
      ))}
    </svg>
  );
}

export function SkillsOnDemand() {
  const words = useWords(WORDS);
  return (
    <>
      <Harness>
        <div className="dg-loop dg-skills">
          <Box title={words.model} className="dg-side">
            <div className="dg-skills-index">
              <b>{words.index}</b>
              <Index />
            </div>
          </Box>
          <div className="dg-lanes">
            <Lane to="right" label={words.open} />
            <Lane to="left" tone="accent">
              <Box tone="accent" icon="file" title={words.one} note={words.rest} />
            </Lane>
          </div>
          <Box title={words.skills} className="dg-side dg-skills-files">
            <Files />
          </Box>
        </div>
      </Harness>
      <Bars
        title={words.chart}
        bars={[
          { label: words.all, value: 183_403, shown: "183,403" },
          { label: words.some, value: 8_083, shown: "8,083", change: "−95.6%", accent: true },
        ]}
      />
    </>
  );
}
