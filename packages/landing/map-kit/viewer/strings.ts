/**
 * `S` of the components, for a project of a reader: the words of every map, what differs where the
 * project has less than PenguinHarness, and what the page's data says of it. Takes the place of the
 * site's dictionaries (../build.ts), of which none goes into the page.
 */
import { mapWords } from "../../src/lib/map/words";
import type { MapWords } from "../../src/lib/map/words";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import { page } from "./page-data";

const zh = {
  canvas: (project: string) => `${project} 架构画布`,
  board: (project: string) => `${project} 架构`,
  how: "指向或点击模块，查看属于它的内容",
  /** In place of the Skills, where there are only files that are always read. */
  always: "Agent 必读文件",
  documents: "文档检查",
  mirror: "默认带镜像",
  bar: {
    language: "语言",
    zh: "中文",
    en: "English",
    theme: "主题",
    light: "浅色",
    dark: "深色",
    system: "跟随系统",
  },
  measured: (files: string, tokens: boolean, date: string, commit: string) =>
    `代码行数统计自 git 跟踪的 ${files} 个源文件，不含空行、测试、生成文件与锁文件${tokens ? "；Token 数按 o200k_base 计算" : ""}。${date} 测量${commit && `，提交 ${commit}`}。`,
  /** To the page that this one is made after. */
  madeWith: "由 Harness Map 工具生成",
};

const en: typeof zh = {
  canvas: (project) => `Architecture canvas of ${project}`,
  board: (project) => `${project} architecture`,
  how: "Point at a module, or click it, to see what belongs to it",
  always: "Agent instructions",
  documents: "Documents",
  mirror: "Mirror by default",
  bar: {
    language: "Language",
    zh: "中文",
    en: "English",
    theme: "Theme",
    light: "Light",
    dark: "Dark",
    system: "System",
  },
  measured: (files, tokens, date, commit) =>
    `Lines are counted in the ${files} source files that git tracks, without blank lines, tests, generated files and lockfiles${tokens ? "; tokens by o200k_base" : ""}. Measured on ${date}${commit && ` at commit ${commit}`}.`,
  madeWith: "Made with the Harness Map kit",
};

function wordsOf(locale: SiteLocale) {
  const all: MapWords = mapWords[locale];
  const here = { zh, en }[locale];
  const { title, lead, core, links, plugins, data } = page.words[locale];
  const { canvas, parts, project } = page;
  const { trees } = all.board;
  const hasPlugins = Object.keys(canvas.shipped).length > 0;
  const hasSkills = canvas.legends.some(
    ({ id, entries }) => id === "skills" && entries.some((entry) => entry.id !== "skills/always"),
  );
  return {
    ...all,
    title,
    lead,
    here,
    canvas: { ...all.canvas, label: here.canvas(project.name) },
    board: {
      ...all.board,
      title: here.board(project.name),
      how: hasPlugins ? all.board.how : here.how,
      engine: core,
      links,
      shipped: { ...plugins, others: "" },
      trees: {
        ...trees,
        data: { ...trees.data, of: data },
        skills: { ...trees.skills, ...(!hasSkills && { title: here.always }) },
      },
    },
    checklist: {
      ...all.checklist,
      mirror: here.mirror,
      ...(parts.downloads.length === 0 && { title: here.documents }),
    },
    scenarios: { ...all.scenarios, how: () => "" },
  };
}

export let S = { map: wordsOf("en") };

export const setLocale = (locale: SiteLocale): void => {
  S = { map: wordsOf(locale) };
};
