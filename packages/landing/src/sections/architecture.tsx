/**
 * The architecture underneath, as the film's three columns: each a classic OS idea over what
 * PenguinHarness makes of it, one sentence, a drawn illustration and its docs page. Everything is
 * a file: an app's folder and its Git history. One system call: the CLI and Skills where other
 * stacks carry a list of tool schemas. No hand tuning: a Teacher Agent improving three agents
 * version by version on a Benchmark. In view the schemas are struck out and the agents' versions
 * climb once, then rest; reduced motion shows the versions reached.
 */
import type { ReactNode } from "react";
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import { DOCS_URL } from "../lib/links";
import { Section } from "../components/section";
import { ArrowRightIcon } from "../components/icons";
import { useStoryScene } from "../components/story-scene";

/** Docs page per column, in the order of `S.architecture.columns`. */
const DOCS_PAGES = ["configuration", "cli", "self-improvement"];

/** What the drawings show that is code or a name: the same in every language. */
const TREE = ["AGENTS.md", "skills/", "workbench/", "context/"];
const COMMITS = ["c45d0e", "7be210", "a1f3c9"];
const TOOL_SCHEMAS = `"tools": [
  { "name": "search_web",
    "parameters": { … } },
  { "name": "read_file", … }, …
]`;
const SHELL = `penguin run --message "…"`;
const STUDENTS = ["Agent A", "Agent B", "Agent C"];
const LAST_VERSION = 4;

const LAST_STEP = LAST_VERSION;
const TICK_MS = 800;
/** The climb plays once a visit: it rests far longer than it runs. */
const REST_TICKS = 40;

function FilesArt() {
  const c = S.architecture;
  return (
    <div className="arch-art arch-files">
      <pre className="arch-tree">
        <strong>{c.filesRoot}</strong>
        {TREE.map((entry, i) => `\n${i === TREE.length - 1 ? "└─" : "├─"} ${entry}`).join("")}
      </pre>
      <ol className="arch-commits">
        {COMMITS.map((hash, i) => (
          <li key={hash}>
            <SiteGlyph name="gitBranch" width={13} height={13} aria-hidden="true" />
            <code>{hash}</code>
            <span>{c.commits[i]}</span>
          </li>
        ))}
      </ol>
      <p className="arch-pills">
        <span className="story-chip story-chip-blue">{c.decoupled}</span>
      </p>
    </div>
  );
}

function CallsArt() {
  const c = S.architecture;
  return (
    <div className="arch-art arch-calls">
      <pre className="arch-schemas" aria-hidden="true">
        {TOOL_SCHEMAS}
        <svg viewBox="0 0 100 20" preserveAspectRatio="none" className="arch-strike">
          <path d="M2 16 L98 4" pathLength={1} />
        </svg>
      </pre>
      <pre className="arch-shell">
        <span aria-hidden="true">$ </span>
        {SHELL}
      </pre>
      <p className="arch-pills">
        <span className="story-chip story-chip-blue">SKILL.md</span>
        <span className="story-chip">{c.anything}</span>
      </p>
    </div>
  );
}

function TuningArt({ version }: { version: number }) {
  const c = S.architecture;
  return (
    <div className="arch-art arch-tuning">
      <div className="arch-tree-graph">
        <span className="arch-teacher">Teacher Agent</span>
        <svg viewBox="0 0 300 36" preserveAspectRatio="none" aria-hidden="true">
          <path d="M150 0 V12 Q150 18 144 18 H56 Q50 18 50 24 V36 M150 12 V36 M150 12 Q150 18 156 18 H244 Q250 18 250 24 V36" />
        </svg>
        <ol>
          {STUDENTS.map((name) => (
            <li key={name}>
              {name}
              <span className="arch-version" key={version}>{`v${version}`}</span>
            </li>
          ))}
        </ol>
      </div>
      <p className="arch-pills">
        <span className="story-chip story-chip-blue">Benchmark</span>
        <span className="story-chip">{c.llamaFactory}</span>
      </p>
    </div>
  );
}

function Column({
  index,
  art,
}: {
  index: number;
  art: ReactNode;
}) {
  const c = S.architecture;
  const col = c.columns[index]!;
  return (
    <article className="arch-col">
      <p className="arch-kicker">{c.classic}</p>
      <p className="arch-concept">{col.concept}</p>
      <SiteGlyph name="arrowDown" width={18} height={18} className="arch-arrow" aria-hidden="true" />
      <p className="arch-kicker">Super Harness</p>
      <h3 className="arch-impl">{col.impl}</h3>
      <p className="arch-desc">{col.desc}</p>
      {art}
      <a href={`${DOCS_URL}${DOCS_PAGES[index] ?? ""}`} className="arch-link">
        {col.link}
        <ArrowRightIcon className="h-4 w-4" />
      </a>
    </article>
  );
}

export function Architecture() {
  const c = S.architecture;
  const { ref, running, step } = useStoryScene<HTMLDivElement>(LAST_STEP, TICK_MS, REST_TICKS);
  return (
    <Section id="architecture" title={c.title} subtitle={c.subtitle}>
      <div
        ref={ref}
        className="story-stage story-arch"
        data-story-diagram=""
        data-active={running}
        data-struck={step > 0 || undefined}
      >
        <Column index={0} art={<FilesArt />} />
        <Column index={1} art={<CallsArt />} />
        <Column index={2} art={<TuningArt version={Math.max(1, step)} />} />
      </div>
    </Section>
  );
}
