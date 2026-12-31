/** Words of the opening's facts and of its model row, in both languages. */
export interface HeroFactsStrings {
  platforms: { value: string; label: string };
  license: { value: string; label: string };
  first: { value: string; label: string };
  models: string;
  more: string;
}

const zh: HeroFactsStrings = {
  platforms: { value: "跨平台部署", label: "Linux、Windows、macOS" },
  license: { value: "100% 开源", label: "Apache 2.0 协议" },
  first: { value: "首个自进化 Harness", label: "原生 Agent 自进化引擎" },
  models: "支持的模型来源",
  more: "以及更多",
};

const en: HeroFactsStrings = {
  platforms: { value: "Cross-platform", label: "Linux, Windows, macOS" },
  license: { value: "100% open source", label: "Apache 2.0" },
  first: { value: "First self-improving harness", label: "Native evolution engine" },
  models: "Supported model providers",
  more: "and more",
};

export const heroFactsStrings = (locale: "zh" | "en"): HeroFactsStrings =>
  locale === "zh" ? zh : en;
