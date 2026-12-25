const en = {
  title: "Image Studio",
  history: "History",
  showHistory: "Show history",
  hideHistory: "Hide history",
  new: "New image",
  ask: "What should the image show?",
  prompt: "Describe the image",
  placeholder: "Subject, setting, style and any details to keep.",
  ratio: "Aspect ratio",
  ratios: {
    "1:1": "Square",
    "16:9": "Wide",
    "9:16": "Tall",
    "4:3": "Landscape",
    "3:4": "Portrait",
  },
  referenceUnsupported: "This Project’s image model does not take reference images.",
  addReference: "Add reference images (up to 8 PNG, JPEG, GIF or WebP)",
  reference: (n: number) => `Reference image ${n}`,
  referenceType: "Choose PNG, JPEG, GIF or WebP images.",
  referenceCount: "Add at most 8 reference images.",
  referenceSize:
    "Each reference image must be at most 20 MB, and all of them together at most 36 MB.",
  referenceMissing: "A reference image of this brief is no longer available. Add it again.",
  model: "Image model",
  generate: "Generate image",
  stop: "Cancel generation",
  running: "Generating the image…",
  more: "Still working…",
  elapsed: (time: string) => `${time} so far`,
  stopping: "Cancelling…",
  cancelled: "Generation cancelled",
  failed: "No image was made",
  retry: "Try again",
  noModel: "This Project has no image model yet",
  chooseModel: "Choose an image model",
  disabled: "The multimodal tools plugin is off in this Project",
  openPlugins: "Open Plugins",
  unavailable: "Cannot load this Project’s image settings",
  requestFailed: "The request failed. Try again.",
  download: "Download",
  goOn: "Use as reference",
  historyUnreadable: "Cannot load what was made here",
  retrieval: "Cannot load this image",
  retrievalText: "Trying again by itself.",
  noImage: "No image",
  ideas: [
    {
      name: "Product photo",
      prompt:
        "A studio photograph of a blue ceramic mug on warm linen, soft side light, uncluttered background.",
    },
    {
      name: "Nature illustration",
      prompt:
        "A field-guide illustration of a puffin carrying fish, fine ink outlines and muted watercolors.",
    },
    {
      name: "Poster background",
      prompt:
        "An abstract screen-printed poster background with overlapping circles, navy ink and terracotta paper. Leave space for a title.",
    },
  ],
};
const zh: typeof en = {
  title: "图像工作室",
  history: "历史记录",
  showHistory: "显示历史记录",
  hideHistory: "收起历史记录",
  new: "新建创作",
  ask: "想画什么？",
  prompt: "描述想要的图像",
  placeholder: "可以写主体、环境、风格和需要保留的细节。",
  ratio: "画幅比例",
  ratios: { "1:1": "方形", "16:9": "宽幅", "9:16": "长幅", "4:3": "横幅", "3:4": "竖幅" },
  referenceUnsupported: "本 Project 的图像模型不接受参考图。",
  addReference: "添加参考图（至多 8 张 PNG、JPEG、GIF 或 WebP）",
  reference: (n) => `第 ${n} 张参考图`,
  referenceType: "请选择 PNG、JPEG、GIF 或 WebP 图片。",
  referenceCount: "参考图至多 8 张。",
  referenceSize: "每张参考图不超过 20 MB，合计不超过 36 MB。",
  referenceMissing: "这次创作的一张参考图已不可用，请重新添加。",
  model: "图像模型",
  generate: "生成图像",
  stop: "取消生成",
  running: "正在生成图像…",
  more: "还在生成…",
  elapsed: (time) => `已用 ${time}`,
  stopping: "正在取消…",
  cancelled: "已取消生成",
  failed: "没有生成图像",
  retry: "重试",
  noModel: "本 Project 还没有图像模型",
  chooseModel: "选择图像模型",
  disabled: "多模态工具插件在本 Project 里没有启用",
  openPlugins: "打开插件",
  unavailable: "无法读取本 Project 的图像设置",
  requestFailed: "请求失败，请重试。",
  download: "下载",
  goOn: "用作参考图",
  historyUnreadable: "无法读取历史记录",
  retrieval: "无法读取这张图像",
  retrievalText: "正在自动重试。",
  noImage: "没有图像",
  ideas: [
    {
      name: "产品摄影",
      prompt: "一只蓝釉陶瓷杯放在暖色亚麻布上，柔和侧光，背景简洁，产品摄影。",
    },
    {
      name: "自然插画",
      prompt: "一只嘴里叼着小鱼的海鹦，自然图鉴插画，细致墨线，柔和水彩。",
    },
    {
      name: "海报背景",
      prompt: "丝网印刷风格的海报背景，用海军蓝墨和陶土色纸张叠印圆形，为标题留白。",
    },
  ],
};
let parentLang = "";
try {
  if (window.parent !== window) parentLang = window.parent.document.documentElement.lang;
} catch {
  // A parent of another origin says nothing.
}
export const lang = (parentLang || navigator.language).toLowerCase().startsWith("zh") ? "zh" : "en";
export const S = lang === "zh" ? zh : en;
