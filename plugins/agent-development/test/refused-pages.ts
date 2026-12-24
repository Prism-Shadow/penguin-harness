/**
 * Pages the owner refused on 2026-12-24 and 25, built after what stood on them: each as it was, with
 * the fault its rule has to find, and repaired. They hold what the short examples of the rules leave
 * out: names for a screen reader that differ, a main button in a rail of its own, a page several
 * windows high whose cards mostly lie below the first.
 */
const style = `<style>
*{box-sizing:border-box} body{margin:0;font:14px/1.5 sans-serif;color:#1c1d1f;background:#fafafa}
main{max-width:1100px;margin:0 auto;padding:24px} h1{font-size:22px} h3{margin:0;font-size:15px} p{margin:4px 0;color:#55585e}
button{height:30px;padding:0 14px;border:1px solid #8d9096;border-radius:15px;background:#fff;color:#1c1d1f;font:inherit}
.main{background:#1c1d1f;border-color:#1c1d1f;color:#fff} button:disabled{opacity:.5} :focus-visible{outline:2px solid #06c;outline-offset:2px}
.two{display:grid;grid-template-columns:minmax(0,1fr) 260px;gap:24px;align-items:start} .rail{position:sticky;top:16px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:14px;list-style:none;margin:0;padding:0}
.card{padding:14px;border:1px solid #e3e4e7;border-radius:12px;background:#fff} .foot{display:flex;justify-content:space-between;align-items:center;margin-top:18px}
.lift{box-shadow:0 1px 2px rgb(0 0 0/.12),0 2px 4px rgb(0 0 0/.1)} .row{display:flex;justify-content:space-between;align-items:center;height:48px;border-bottom:1px solid #e3e4e7}
@media (max-width:700px){.two{display:block}.rail{position:static;margin-top:16px}}
</style>`;
const names = (count: number, of: string) =>
  Array.from({ length: count }, (_, i) => `${of} ${String.fromCharCode(65 + (i % 26))}${i + 1}`);

const quote = (add: string) =>
  `${style}<main><h1>新建报价</h1><div class="two"><ul class="grid">${names(8, "品牌设计")
    .map(
      (name, i) =>
        `<li class="card"><h3>${name}</h3><p>说明第 ${i + 1} 项服务的范围</p><div class="foot"><b>¥${9800 + i * 700}</b><button class="${add}" aria-label="添加：${name}">添加</button></div></li>`,
    )
    .join(
      "",
    )}</ul><aside class="rail card"><h3>报价合计</h3><p>¥31,800</p><button class="main">生成报价单</button></aside></div></main>`;

const benchmark = (use: string) =>
  `${style}<main><div class="foot"><h1>Benchmark</h1><button class="main">用 AI 创建</button></div>${names(
    18,
    "题集",
  )
    .map(
      (name, i) =>
        `<div class="row"><span>${name}，${12 + i} 题</span><button class="${use}">使用</button></div>`,
    )
    .join("")}</main>`;

const models = (card: string) =>
  `${style}<main><h1>模型库</h1><ul class="grid">${names(76, "模型")
    .map(
      (name, i) =>
        `<li class="card ${card}"><h3>${name}</h3><p>上下文 ${32 + i}K，每百万词 ¥${1 + i}</p><p>适合第 ${i + 1} 类任务</p></li>`,
    )
    .join("")}</ul></main>`;

const settings = (inner: string) =>
  `${style}<main><h1>设置</h1><section class="card"><h3>外观</h3><p>界面的颜色和字号</p>${[
    "主题",
    "字号",
    "背景",
  ]
    .map(
      (name) =>
        `<div class="${inner}" style="margin-top:12px;min-height:60px"><h3>${name}</h3><p>${name}怎样显示</p></div>`,
    )
    .join("")}</section></main>`;

const sheet = (outer: string) =>
  `${style}<main><h1>新建报价</h1><section class="${outer}"><h3>选择产品</h3><ul class="grid">${names(
    24,
    "产品",
  )
    .map(
      (name, i) =>
        `<li class="card"><h3>${name}</h3><p>说明第 ${i + 1} 项</p><div style="height:90px"></div><b>¥${900 + i}</b></li>`,
    )
    .join("")}</ul></section></main>`;

const plugins = (fact: (i: number) => string) =>
  `${style}<main><h1>插件</h1><ul class="grid">${[
    "幻灯片",
    "目标",
    "存储",
    "浏览器",
    "搜索",
    "图片",
  ]
    .map(
      (name, i) =>
        `<li class="card"><h3>${name}</h3><p>用来处理${name}的插件</p><div style="margin-top:24px"><p>${fact(i)}</p></div></li>`,
    )
    .join("")}</ul></main>`;

const start = (button: string) =>
  `${style}<main><h1>新建对话</h1><p>还没有连接机器，先到设置里添加一台。</p><div style="height:220px"></div>${button}</main>`;

export const REFUSED: { rule: string; page: string; bad: string; good: string }[] = [
  {
    rule: "main-action-repeated",
    page: "a black Add on every card",
    bad: quote("main"),
    good: quote(""),
  },
  {
    rule: "main-action-repeated",
    page: "a black Use in eighteen rows",
    bad: benchmark("main"),
    good: benchmark(""),
  },
  {
    rule: "edge-and-shadow",
    page: "a wall of raised cards, 3,000 px high",
    bad: models("lift"),
    good: models(""),
  },
  { rule: "box-in-box", page: "cards within a card", bad: settings("card"), good: settings("") },
  {
    rule: "box-in-box",
    page: "cards within a sheet taller than the window",
    bad: sheet("card"),
    good: sheet(""),
  },
  {
    rule: "same-on-every-card",
    page: "the same state on every plugin",
    bad: plugins(() => "尚未设置"),
    good: plugins((i) => (i === 2 ? "尚未设置" : `已用于 ${i + 1} 个 Agent`)),
  },
  {
    rule: "dead-main-button",
    page: "a grey Start whose reason stands far above it",
    bad: start('<button class="main" disabled>开始对话</button>'),
    good: start(
      '<button class="main" disabled aria-describedby="why">开始对话</button><p id="why">先添加一台机器。</p>',
    ),
  },
];

/** Not drawn yet: nothing may be said of it, least of all that it is in order. */
export const LOADING = `${style}<main><h1>模型库</h1><p>正在读取所有模型和它们的价格</p>${'<div class="skeleton card" style="height:120px;margin-top:12px"></div>'.repeat(6)}</main>`;
