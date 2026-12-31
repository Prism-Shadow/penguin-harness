/** Words of the figures, in both languages. */
export interface NumbersStrings {
  /** What the row is, for assistive technology: it has no heading of its own. */
  region: string;
  downloads: string;
  /** Said beside the label: an update is a download too. */
  downloadsNote: string;
  /** Where the downloads are counted. */
  downloadsFrom: string;
  plugins: string;
  models: string;
  stars: string;
}

const zh: NumbersStrings = {
  region: "PenguinHarness 数据概览",
  downloads: "累计下载",
  downloadsNote: "含更新",
  downloadsFrom: "GitHub Releases 与 npm 合计",
  plugins: "插件和应用",
  models: "支持模型",
  stars: "GitHub Star",
};

const en: NumbersStrings = {
  region: "PenguinHarness in numbers",
  downloads: "Total downloads",
  downloadsNote: "incl. updates",
  downloadsFrom: "GitHub Releases and npm together",
  plugins: "Plugins and apps",
  models: "Supported models",
  stars: "GitHub stars",
};

export const numbersStrings = (locale: "zh" | "en"): NumbersStrings => (locale === "zh" ? zh : en);
