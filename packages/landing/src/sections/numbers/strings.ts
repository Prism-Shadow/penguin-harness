/** Words of the figures' band, in both languages. */
export interface NumbersStrings {
  /** What the band is, for assistive technology: it has no heading of its own. */
  region: string;
  downloads: string;
  downloadsNote: string;
  plugins: string;
  models: string;
  stars: string;
}

const zh: NumbersStrings = {
  region: "PenguinHarness 的数字",
  downloads: "累计下载",
  downloadsNote: "GitHub Releases 与 npm 合计，含更新",
  plugins: "插件和应用",
  models: "支持的模型",
  stars: "GitHub Star",
};

const en: NumbersStrings = {
  region: "PenguinHarness in numbers",
  downloads: "Total downloads",
  downloadsNote: "GitHub Releases and npm, updates included",
  plugins: "Plugins and apps",
  models: "Supported models",
  stars: "GitHub stars",
};

export const numbersStrings = (locale: "zh" | "en"): NumbersStrings => (locale === "zh" ? zh : en);
