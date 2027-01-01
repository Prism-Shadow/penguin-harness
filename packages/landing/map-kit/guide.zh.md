# 为一个项目制作 Harness Map

你将为当前目录中的项目制作一个页面：`harness-map/index.html`。它回答三个问题：

- **开销**：代码规模、数据占用的磁盘空间，以及 CLI 帮助、Skill 和 Agent 必读文件的 Token 数。
- **北极星指标**：少数关键场景，每个场景按版本给出质量、成本和速度。
- **检查项**：每个模块的文档，以及外部下载内容的镜像。

成品示例见 https://penguin.ooo/map/ 。能数出来的都由脚本统计，你只写读过代码才能判断的内容。

## 规则

- **不编造数字。** 数量来自脚本，结果来自真实运行。没有测过的留空，页面会显示「未测」。
- **缺口也是结果。** 不存在的文档或镜像写 `null`，不要为了补齐而新建文档。
- **先询问，再测量。** 模块、场景和指标先由用户确认；任何产生费用或调用外部服务的运行，都要先得到用户同意。
- **不要提交代码**，也不要改动 `harness-map/` 以外的文件。

## 步骤

1. 把 `map-kit.mjs`（与本指南位于同一地址）下载到临时目录。它需要 Node 22 及以上版本和 git，不会向任何地方发送数据。
2. 在项目根目录运行 `node <目录>/map-kit.mjs init`。它会生成 `harness-map/map.json`，并填入找到的名称、地址、CLI、Skill 和 Agent 文件。
3. 阅读 README、面向 Agent 的说明文件和代码入口。修正 `cli`、`skills`、`always` 和 `data`，再运行 `measure`，查看代码分布和未计入的文件；判断有误的，写入 `leaveOut` 或 `count`。
4. 写出核心、分层和模块。运行 `check`，按提示修正。
5. 向用户展示模块，以及三到五个场景和对应的指标。询问需要修改的地方，等待答复。
6. 测量用户同意的场景，填入每次运行的结果。
7. 运行 `build`。打开 `harness-map/index.html`，指向几个模块，再查看场景和检查项。
8. 告诉用户页面的路径和三条结论：最大的开销、需要持续关注的指标、最重要的缺口。

## 选择核心与模块

**核心**是其他部分都依赖的那一块，例如引擎、解析器或存储。只写一个。

**模块**是用户或维护者叫得出名字、并且有自己代码的部分。一般写 10 到 25 个，小项目可以更少。按项目的功能划分（「同步」「权限」），不要按文件种类划分（「工具函数」「类型」）。公用的辅助代码可以不归入任何模块。如果多个功能都写在核心所在的文件里，就留在核心中，因为同一份代码只属于一处，并告诉用户是哪些功能。

模块最多分成五**层**，每层有一个位置：

| `place` | 适合放什么 | 空间 |
| --- | --- | --- |
| `top` | 扩展核心或向核心提供内容的部分 | 约 9 个模块 |
| `left` | 用户或程序的使用入口 | 7 个 |
| `inside` | 核心自带的部分 | 约 6 个 |
| `right` | 核心调用的部分 | 7 个 |
| `bottom` | 核心读取、写入或管理的部分 | 约 9 个 |

没有内容的层直接省略。

## `map.json`

可以写注释和行尾逗号。只有一种语言时，文字写成字符串；有两种语言时（`"languages": ["zh", "en"]`），读者看到的每处文字都写成 `{ "zh": "…", "en": "…" }`；名称和路径（例如 `documents` 中的路径）仍写成字符串。使用用户的语言；项目的读者涵盖中英文时，两种都写。

文字需要放得下。长度按字母计，一个汉字算两个：

| 位置 | 最长 |
| --- | --- |
| 项目 | `name` 24，`lead` 90 |
| 核心 | `title` 24，`loop` 每步 14 |
| 层 | `title` 24，`link` 20；`left` 和 `right` 的 `link` 7 |
| 模块 | `line` 60，`title` 40；`left` 和 `right` 的 `title` 26，单个英文词 13 |
| 场景 | `title` 34，`line` 60，指标 `name` 20，`unit` 10 |
| 其他 | 插件 `title` 28，插件分组 20，`label` 14，`when` 16，下载项 26 |

```jsonc
{
  "languages": ["zh"],
  "project": { "name": "linkcheck", "lead": "查找网站中的失效链接", "url": "https://github.com/example/linkcheck" },
  "core": { "title": "爬取引擎", "loop": ["取出页面", "读取链接", "加入队列"], "code": ["src/crawler/"] },
  "layers": [
    {
      "place": "left", "title": "入口", "link": "提交",      // 与核心连线上的一个词
      "modules": [
        {
          "id": "command-line",                 // 不重复，小写
          "title": "CLI",
          "line": "在终端中检查一个网站",
          "icon": "terminalWindow",             // 名称见 `map-kit.mjs icons`
          "code": ["src/cli.ts"],               // 文件或目录；同一路径只属于一个模块
          "data": [],                           // 数据目录中的位置
          "commands": ["check", "config set"],  // 不含 CLI 名称
          "skills": ["skills/linkcheck/SKILL.md"],
          "documents": {
            "person": "docs/usage.md#options",  // 给使用它的人
            "developer": "AGENTS.md#cli",       // 给修改它的 Agent
            "agent": null                       // 给使用它的 Agent
          }
        }
      ]
    }
  ],
  "leaveOut": ["demo/"],                        // 不属于项目本身的代码：演示、副本
  "count": ["types/index.d.ts"],                // `measure` 没有计入、但属于项目的代码
  "data": { "folder": "~/.linkcheck", "when": "运行一次后" },
  "cli": [{ "name": "linkcheck", "run": ["node", "dist/cli.js"], "commands": ["check", "config", "config set"] }],
  "skills": ["skills/linkcheck/SKILL.md"],
  "always": ["AGENTS.md"],
  "plugins": { "title": "报告格式", "groups": [{ "title": "内置", "plugins": [{ "title": "HTML", "code": ["src/reporters/html.ts"] }] }] },
  "repositories": [
    { "name": "linkcheck-action", "url": "https://github.com/example/linkcheck-action", "icon": "refresh",
      "relation": { "from": "linkcheck-action", "to": "linkcheck", "label": "运行" } }
  ],
  "scenarios": [
    {
      "id": "large-site",
      "title": "检查一个 1,000 页的网站",
      "line": "找出全部失效链接，且没有误报",
      "needs": "已在本地启动 bench/site 中的网站",
      "steps": [{ "do": "运行 `linkcheck check http://localhost:8000`", "see": "列出预先设置的 40 个失效链接" }],
      "cleanUp": "停止本地服务",
      "metrics": {
        "quality": { "name": "链接检出率", "unit": "%", "better": "higher" },
        "cost": { "name": "内存峰值", "unit": "MB", "better": "lower" },
        "speed": { "name": "耗时", "unit": "秒", "better": "lower" }
      },
      "measured": [
        { "version": "v1.2.0", "date": "2026-05-04", "runs": [{ "quality": 95, "cost": 210, "speed": 41.2 }] }
      ],
      "how": "在同一台机器上对 bench/site 运行三次，取中位数"
    }
  ],
  "downloads": [
    { "title": "浏览器", "origin": "example.com/browser", "mirror": "src/browser.ts#L12", "fallback": null }
  ]
}
```

- **`core`** 也可以像模块一样写 `data`、`commands` 和 `skills`。
- **`documents`**：填写路径或网址。如果文件只有一部分与该模块有关，在路径后加 `#章节`，写法与 GitHub 为该标题生成的锚点一致。仅仅提到该模块的页面不算。
- **`data`**：项目存放数据的目录。请使用一次典型运行生成的全新目录，不要使用用户自己的数据目录，因为其中的文件名会出现在页面上。属于 ID 的名称写成 `<id>`。没有数据目录时写 `null`。
- **`cli`**：只会运行这里列出的命令，不经过 shell，并在末尾加上 `--help`。只重复上级命令帮助的命令按 0 计。如果用其他参数输出帮助，写 `"help": ["-h"]`。CLI 需要构建时，先完成构建。
- **`plugins`**：项目自带的插件、适配器或集成。没有时写 `null`。
- **`steps`**：命令和要输入的内容放在反引号中，按钮上的文字放在「」中。
- **`downloads`**：项目自己的代码或安装脚本从外部获取的内容。由包管理器安装的不算，例如从 npm 或 PyPI 安装的包本身。`mirror` 指向默认使用镜像的代码行，`fallback` 指向源站失败时切换镜像的代码行。

## 选择场景

北极星场景是用户愿意付费的完整过程，从第一步到得到结果。选择三到五个彼此不同的场景，不要因为容易测量而入选。

- **质量**：结果中正确的比例。优先选择无需主观判断的指标，例如测试通过率、检出率、成功的步骤数。
- **成本**：一次运行的消耗，例如费用、Token、内存、请求数或包体积。
- **速度**：用户等待的时间，或每秒完成的工作量。

每个指标都有 `unit`，并用 `better` 说明越高越好还是越低越好。比例用 `%`，填写 0 到 100；费用用 `$`。

## 如实测量

- 在 `how` 中写明运行了什么、在什么条件下运行、运行了几次，使他人能够复现。
- 每次运行的方式保持一致。每个版本运行三次，才能区分真实变化与偶然波动。每次结果都要填入，失败的也不例外；页面取中位数。
- 项目已公布的数字，只有测量方式相同时才能使用，并在 `how` 中注明来源。
- 某次运行只有部分数字时，填写已有的部分。没有运行过，就省略 `measured`。

## 后续更新

发布新版本后，用同样的方式测量同样的场景，在 `measured` 末尾追加一项，再运行 `build`。尚未发布的版本写 `"next"`。不要修改以前的记录；指标需要变化时，新建一个场景。每次 `build` 都会重新统计数量。
