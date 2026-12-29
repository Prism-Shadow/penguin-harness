/** The default Project in the homepage frame, before the reader starts its evolution example. */
import type { AppGlyph, WorkbenchInfo } from "@prismshadow/penguin-library-workbench";
import type { BenchmarkSummary } from "./rsi-workbench-contract";
import { version } from "../../../../web/package.json";
// The pinned package's workbench files, through its `./workbenches/*` export.
import benchmark from "@penguinharness/rsi-workbench/workbenches/benchmark/package.json";
// The released Self-Evolution Workbench still names an image (the earlier form): its tile draws
// the default drawing for its id, as the App Center does for any image path.
import benchmarkIcon from "@penguinharness/rsi-workbench/workbenches/benchmark/ui/icon.svg?url";
import images from "../../../../../plugins/multimodal-tools/workbenches/images/package.json";
import imagesIcon from "../../../../../plugins/multimodal-tools/workbenches/images/ui/icon.svg?url";
import slides from "../../../../../plugins/use-bento-slides/workbenches/slides/package.json";
import slidesIcon from "../../../../../plugins/use-bento-slides/workbenches/slides/ui/icon.svg?url";
import support from "../../../../../plugins/penguin-support/workbenches/support/package.json";
import supportIcon from "../../../../../plugins/penguin-support/workbenches/support/ui/icon.svg?url";
import type { DemoFixtures } from "./fixtures";
import example from "./example-benchmark.json";
import { IDS } from "./ids";

const SUPPORT = "penguin_support";
const SYSTEM = "system_agent";

export function seedFreshProject(f: DemoFixtures, playing: boolean): void {
  const general = f.agents.find((agent) => agent.agentId === IDS.agents.general)!;
  const docs = f.agents.find((agent) => agent.agentId === IDS.agents.docs)!;
  const clean = {
    ...general,
    sessionCount: 0,
    sessionActivity: general.sessionActivity.map(() => 0),
  };
  const system = {
    ...clean,
    agentId: SYSTEM,
    name: "System",
    description: "",
    system: true as const,
    skillCount: 0,
    toolCount: 0,
  };
  f.agents = [clean, system];
  if (playing) f.agents.push(docs);
  const base = f.agentConfigs[general.agentId]!;
  f.agentConfigs[SYSTEM] = {
    ...base,
    config: { ...base.config, name: system.name, description: system.description },
  };
  f.installed[SYSTEM] = { skills: [], hooks: [] };
  f.appCenter = { shortcuts: [], layout: null };
  f.project.name = "default_project";
  f.user.displayName = f.user.userId;
  const buildDate: string | null = import.meta.env.GALLERY_RELEASE_DATE;
  f.version = { ...f.version, version, describe: `v${version}`, buildDate, commit: null };
  f.update = {
    ...f.update,
    currentVersion: version,
    latestVersion: version,
    buildDate,
    publishedAt: null,
  };
  f.chatDefaults = {
    agentId: IDS.agents.general,
    approvalMode: "allow-all",
    sandbox: { mode: "danger-full-access", network: "open", switchOn: false },
  };
  f.benchmarks = [
    structuredClone(example) as BenchmarkSummary,
    ...f.benchmarks
      .filter((b) => (playing ? b.id !== IDS.benchmarks.draft : b.origin?.kind === "builtin"))
      .map((b) => (b.origin?.kind === "builtin" ? { ...b, evaluations: [], agentIds: [] } : b)),
  ];
  // Nothing has been started from the workbench yet; the walkthrough's round starts in the chat.
  f.benchmarkTasks = [];
}

/** Seed the same Agent-owned apps in the walkthrough and in the populated gallery. */
export function seedPresetWorkbenches(f: DemoFixtures, fresh: boolean): void {
  const general = f.agents.find((agent) => agent.agentId === IDS.agents.general)!;
  const supportAgent = {
    ...general,
    sessionCount: 0,
    sessionActivity: general.sessionActivity.map(() => 0),
    agentId: SUPPORT,
    name: "PenguinHarness Support",
    description:
      "Product support with questions, follow-ups and answers grounded in the official docs and source code.",
  };
  f.agents.splice(f.agents.indexOf(general) + 1, 0, supportAgent);
  const base = f.agentConfigs[general.agentId]!;
  f.agentConfigs[SUPPORT] = {
    ...base,
    config: { ...base.config, name: supportAgent.name, description: supportAgent.description },
  };
  /** What is read of a workbench's package.json here. */
  type Pkg = {
    name: string;
    version: string;
    penguin: {
      version: string;
      appCenter: unknown;
      // The benchmark's entry names the fewest fields; the others add `titleRow`.
      modules: (typeof benchmark)["penguin"]["modules"];
    };
  };
  const apps: Array<{ agent: typeof general; id: string; pkg: Pkg; icon: string }> = [
    { agent: general, id: "benchmark", pkg: benchmark, icon: benchmarkIcon },
    ...(fresh
      ? [
          { agent: general, id: "slides", pkg: slides, icon: slidesIcon },
          { agent: general, id: "images", pkg: images, icon: imagesIcon },
        ]
      : []),
    { agent: supportAgent, id: "support", pkg: support, icon: supportIcon },
  ];
  for (const { agent, id, pkg, icon } of apps) {
    const tab = pkg.penguin.modules[0]!.contributes["WebModule.sessionTabs"][0]!;
    const base = `/api/projects/${IDS.project}/agents/${agent.agentId}/workbenches/${id}`;
    const appCenter = pkg.penguin.appCenter as NonNullable<WorkbenchInfo["appCenter"]>;
    // A Lucide id, as the server reads it (app-center.ts): not a path to an image file.
    const named = appCenter.icon;
    const lucide: AppGlyph | undefined =
      named !== undefined && !/[/.]/.test(named)
        ? { name: named, ...(appCenter.iconHue !== undefined ? { hue: appCenter.iconHue } : {}) }
        : undefined;
    const art = lucide !== undefined ? { lucide } : { icon: { url: icon, tint: false } };
    const workbench: WorkbenchInfo = {
      id,
      name: pkg.name,
      version: pkg.version,
      revision: pkg.penguin.version,
      uiRev: pkg.penguin.version,
      loadedAt: null,
      error: null,
      hints: [],
      ...art,
      appCenter,
      tabs: [{ ...tab, renderer: { iframe: { src: `${base}/${tab.renderer.iframe.src}` } } }],
    };
    (f.installed[agent.agentId]!.workbenches ??= []).push(workbench);
    f.appCenter.shortcuts.push({
      agentId: agent.agentId,
      agentName: agent.name ?? agent.agentId,
      workbenchId: id,
      ...(id === "benchmark" ? { plugin: "rsi-workbench" } : {}),
      title: appCenter.title ?? tab.title,
      titleZh: appCenter.titleZh ?? tab.titleZh,
      ...art,
      tab: tab.key,
      build: "ready",
      path: `/app/${IDS.project}/${agent.agentId}/${id}`,
    });
  }
}
