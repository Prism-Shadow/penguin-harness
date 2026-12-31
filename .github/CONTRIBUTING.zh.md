# 参与 PenguinHarness 开发

[English](CONTRIBUTING.md)

感谢你参与建设 PenguinHarness！本指南涵盖工作区搭建、日常命令、质量门禁，以及仓库的工作规则。

参与本项目受 [行为准则](CODE_OF_CONDUCT.zh.md) 约束。安全问题不要开公开 issue——
[安全策略](SECURITY.zh.md) 说明了应该发往何处。

## 前置条件

- Node >= 24
- pnpm 11（`corepack enable` 或 `npm install -g pnpm`）

## 搭建与日常命令

```bash
pnpm install
pnpm build       # 先构建：core 的导出指向 dist/

pnpm dev         # 服务端 + Web 一起启动（带前缀日志，依赖只构建一次）
pnpm dev:server  # 服务端，127.0.0.1:7368（不是已安装 server 的 7364）
pnpm dev:web     # Web App（Vite），127.0.0.1:7365，/api 代理到 7368
pnpm dev:docs    # 文档站（Vite），127.0.0.1:7367
pnpm dev:landing # 落地页（Vite），127.0.0.1:7366
pnpm penguin ... # 从源码运行 CLI；`penguin web` 服务在 127.0.0.1:7369
pnpm desktop     # 从源码运行桌面应用（先全量构建，再启动 Electron）

BASE_PATH=/ pnpm build:site   # 完全按 Pages 部署的方式组装落地页 + 文档 + 画廊
```

每条 dev 命令都会先执行 `scripts/dev-prebuild.mjs`。它在一把用于串行化并发调用的锁之后，
**自动保持 `pnpm install` 处于最新状态**——全新 clone 或拉到的 lockfile 变更会在启动前先安装，
而已经最新的工作树不付出任何代价（lockfile 的哈希会被打戳记录）——随后预构建工作区依赖
（skills、core），并对背靠背的构建去重：同时启动 `dev:server` 与 `dev:web`（或直接 `pnpm dev`），
安装与构建各只发生一次。当这次构建改变了 skills/core 的产物时，预处理步骤还会清掉 Web App 的
Vite 依赖缓存（`packages/web/node_modules/.vite`）——该缓存仅以 lockfile/配置为键，否则会继续把
上一版 core 喂给浏览器。`dev:docs` / `dev:landing` 只跑安装检查（`--install-only`）。

预处理步骤会构建 `packages/cli`：构建会生成 CLI 读取的命令表，也留下一份备用的 CLI 构建产物。
dev server 会在数据根目录的 `bin/` 下写入启动脚本，并把该目录放在 Agent 和终端的 PATH 最前面。
server 从 TypeScript 源码运行，所以启动脚本优先通过当前检出的 `tsx` 加载器运行
`packages/cli/src/penguin.ts`：改动 `packages/cli/src` 后，下次调用 CLI 就会读到新源码，无需重启
server；CLI 从 `packages/server`、`packages/core` 引入的代码仍来自它们的构建产物。
新增命令或修改命令的 `contributes` 条目后，先运行 `pnpm --filter @prismshadow/penguin-cli gen:ifaces`
更新生成的命令表，再调用 CLI。无法从源码运行时，启动脚本改用 `packages/cli/dist/penguin.js`；
从构建产物启动的 server 也优先用它，这时改完 CLI 要运行 `pnpm --filter @prismshadow/penguin-cli build`
重新构建。

绕开 dev 命令时有一条规则：**通过 pnpm 重新构建 skills/core，并按此顺序**（`pnpm build`，或重启
`pnpm dev`）——工作区使用注入式依赖（pnpm-workspace.yaml 中的 `injectWorkspacePackages`），因此
web/server 消费的是快照副本，只有当该包的 `build` 脚本经由 pnpm 运行时才会重新同步
（`syncInjectedDepsAfterScripts`）。在 packages/core 里直接跑 `npx tsup` 会更新
`packages/core/dist`，却把那些快照——以及任何已经填充的 Vite 依赖缓存——留在旧构建上；如果手工重建
之后，正在运行的开发 Web App 仍在提供陈旧的 core，删掉 `packages/web/node_modules/.vite` 再重启。

插件不受快照规则约束：在工作区检出里，插件库的 loader 直接读取仓库的 `plugins/<name>/` 目录，而非
pnpm 注入的副本，因此插件文件的改动——改过的 SKILL.md、改过的钩子脚本——在 `pnpm dev` 与测试中立即
生效。插件声明的内容（卡片、Skill、钩子命令、MCP Server）写在它的 `src/index.ts` 里，经插件 `build`
写出的 `ifaces.json` 到达 loader：`pnpm -r build` 构建全部插件，`pnpm dev` 会先构建内容插件；改了声明
就要重新运行该插件的 `build`。插件自身的版本就是它的 npm 版本（`package.json`，随发行递增）；日期版本
（`YYYY.MM.DD.N`）属于安装时写进 Agent 的部件：改了 `skills/<name>/` 下的任何文件，就要递增该 Skill 的
SKILL.md frontmatter 中的 `version`；改了钩子脚本或 `src/index.ts` 中 hooks 贡献的命令，就要递增该贡献的
`version`。已装副本正是靠这些版本得知自己落后，部件改动而版本未递增的 PR 会被 CI 拒绝
（`scripts/check-plugin-versions.mjs`）。

会触及数据的开发入口默认使用各自独立的数据根目录，与已安装 CLI/server 的 `~/.penguin/data`
分开——在仓库上折腾永远不会把状态与你真实的 Agent 混在一起。`pnpm dev`、`pnpm dev:server` 与
`pnpm desktop` 共用 `~/.penguin/dev-data`；`pnpm penguin` 独占 `~/.penguin/dev-data-cli`，因为一个
数据根目录同时只接纳一个 server（`<root>/server.lock`），而开发版 CLI 的 `penguin web` 恰恰就是那个
随后会让 Agent 去执行 `pnpm dev` 的 harness——共用根目录时，那个 Agent 的 `dev:server` 会被 harness
自己的锁挡住而拒绝启动（正是这种共存关系也已经为它分配了 7369 端口，见
`packages/core/src/internal/ports.ts`）。若仍要让某条开发 CLI 命令对准 `pnpm dev` 的数据集，就为该条
命令单独声明——`PENGUIN_HOME=~/.penguin/dev-data pnpm penguin ...`，或在支持的子命令上使用
`--root`。需要另一个根目录？只为需要它的那一条命令内联传入 `PENGUIN_HOME`
（`PENGUIN_HOME=~/.penguin/dev-data-<topic> pnpm dev`）——绝不要把它 export 进 shell：上述默认值仅在
该变量未设置或为空时才生效（`scripts/run-with-env.mjs`），因此一个已导出的值会静默盖过全部默认值；
而导出 `PENGUIN_HOME=~/.penguin/data` 会把 `pnpm dev:server` 放到发行版/CLI 的根目录上，那里已经有
一个运行中的桌面应用持有锁。桌面开发外壳还多隔离一层：未打包的运行会取一个带 dev 后缀的应用标识
（`PenguinHarness-Dev`），拥有自己的 userData 目录、单实例锁与固定端口，并且即使在没有该环境变量的
情况下启动（`pnpm --dir packages/desktop start`）也默认使用 `~/.penguin/dev-data`——因此它可以与已
安装的发行版并排运行，两个实例互不可见。每次未打包启动都会打印它选中的这一对：
`[shell] dev instance '<name>' on data root <root>`。

这次拆分带来了两处一次性变化。此前直接执行 `pnpm --dir packages/desktop start` 跑在
`~/.penguin/data`（发行版/CLI 根目录）上，现在跑在 `~/.penguin/dev-data`，因此那样创建的会话不再出现
在窗口里——若要刻意对着发行版根目录工作，用 `PENGUIN_HOME=~/.penguin/data` 启动。另外开发外壳的
userData 目录随其名称一并搬家，Chromium 配置文件也跟着走，因此窗口按 origin 存储的偏好（主题、语言、
布局）与记住的端口会重置一次。注意该标识是一个固定名称，而非每个工作副本一个：两份工作副本同时运行
桌面外壳仍会共用它，第二次启动会聚焦到第一个窗口而不是自己开一个——换一个 `PENGUIN_HOME` 也改变不了
这一点，因为它移动的是数据根目录，不是标识。

开发环境下的模型凭据：把 `.env.example` 复制为 `.env`。

## 仓库结构

一个 pnpm monorepo（TypeScript，Node >= 24）。一次安装交付四个层次，它们共享同一个数据目录
（`~/.penguin/data`）与同一种消息格式（AMSP 记录）：

| 包                                        | 名称                          | 职责                                                                        |
| ----------------------------------------- | ----------------------------- | --------------------------------------------------------------------------- |
| [`packages/core`](../packages/core)       | `@prismshadow/penguin-core`   | SDK 与引擎：ReAct 循环、LLM/Environment 接口契约、Agent State、Trace |
| [`packages/cli`](../packages/cli)         | `@prismshadow/penguin-cli`    | `penguin` 命令：REPL、单次运行、模型与 vault 配置、服务启动器               |
| [`packages/server`](../packages/server)   | `@prismshadow/penguin-server` | Web 后端：HTTP API + SSE 流式传输、多用户认证、Project 鉴权、用量统计       |
| [`packages/amsp`](../packages/amsp) | `@prismshadow/amsp` | AMSP 记录（类型、判别函数、构造函数与标记，core 再导出）、Agent API 的传输类型，以及零依赖的客户端，适用于 Node 与浏览器 |
| [`packages/web`](../packages/web)         | `@prismshadow/penguin-web`    | Web App：多会话聊天，Agent/Skill/模型管理，Trace 可观测性，评测中心         |
| [`plugins/*`](../plugins) | `@penguinharness/<name>` | 内置插件，一插件一 npm 包：Skill（软件开发、模型开发、Agent 开发/调优……）与会话钩子（目标模式、技能沉淀）；loader 在 `packages/core` |
| [`packages/landing`](../packages/landing) | —                             | 产品落地页（本仓库的官网）                                                 |
| [`packages/docs`](../packages/docs)       | —                             | 文档站（双语，部署在 `/docs/` 下）                                          |

职责按事实来源划分：**SDK** 拥有协议与执行（消息解析、Agent 循环、工具），**Server** 拥有多用户运行时
（认证、SSE 流式传输、定时任务），而 `~/.penguin/data` 下的**文件层**拥有一切可编辑与被记录的东西
（Prompt、Skill、密钥、Trace）。完整对照见
[架构 → 职责划分](https://penguin.ooo/docs/architecture)。

## 质量门禁

PR 和 `main` 推送通过 pnpm 的依赖图选择变更包及其下游，先构建所需依赖，再执行类型检查和测试，只在 Linux 运行。
macOS 和 Windows 在每晚的定时工作流（三个平台上的全量检查）和每次发布前运行，浏览器与站点测试只在这次全量检查中才会在这两个平台运行。
PR 若改动了与操作系统相关的输入（plan 任务的摘要会注明），可在合并前用
`gh workflow run ci.yml --ref <分支> -f platforms=all` 或 `ci:full` 标签跑一遍 macOS 和 Windows。
标签只在添加的那一刻对 PR 当时的 head 运行一次；之后有新提交时，先移除再重新添加标签（或执行上面的 `gh workflow run` 命令），才会检查新的 head。
定时的每晚检查一旦失败，会自动开一个 `nightly-failure` issue，列出失败的任务、所在操作系统和最先出现的错误行；之后再失败只在该 issue 下追加评论，下一次全部通过时自动关闭。始终没有分到托管 Runner 的任务单列为 Runner 容量不足，不算测试失败。
公共构建脚本、lockfile 或无法归类的输入变更会触发全量检查。plan 任务会列出选择结果及原因。

Linux 测试任务共用一次构建：`build` 任务按“构建所读取的全部内容”的哈希存放每个包的产物，再交给其他任务。
PR 从最近一次 `main` 推送留下的产物开始，只构建改动影响到的包；`main`、每晚检查和发布会完整构建所测的全部内容。
如果构建脚本要读取本包及其依赖以外的文件，请在 `scripts/ci-build-cache.mjs` 的 `READS` 或 `READS_BESIDE` 中登记；
否则只改动该文件的 PR 会用旧产物来测试。

core、server 和 web 在已有的 Linux 测试运行中统计分支与行覆盖率，各分片上传 LCOV 和 JSON 摘要。
没有设置任意的覆盖率门槛；修改分支时应添加行为回归测试，包括失败路径和禁止发生的副作用。

应用变更会运行真实 server 与本地 mock LLM 驱动的浏览器 smoke，fork PR 也能运行。
场景覆盖登录、批准前禁止执行命令、刷新恢复和后续消息。打包检查保留了版本注入、插件索引、
安装器和内置 CLI 的历史回归兜底；未压缩的 Electron 运行包仅在手动 CI 中上传。

新版本发布前，完整的三平台 CI 会检查实际发布 ref，全部通过后才允许发布。
已存在的不可变版本仍可重试发布器和镜像同步。手动 CI 默认全量检查。
分支保护应将聚合任务 `ci` 设为必需项；它会拒绝失败、缺失或意外跳过的任务。

开发时优先运行相关包的检查；以下命令运行完整本地测试集：

```bash
pnpm format:check   # prettier
pnpm typecheck
pnpm test           # 每个包的单元测试
```

用编码 Agent 在本仓库上开发：[`.agents/skills/penguin-harness-dev/`](../.agents/skills/penguin-harness-dev/SKILL.md)
收集了那些从外部看最容易搞错的约定——双仓库软链接布局、CI 同链路验证、record-and-ship 契约、模型目录的
定价规则，以及那些有意为之的接缝。撰写设计 RFC 与变更日志时，请务必配合内置的
[ArtificialSpectrum（`artspec`）](https://github.com/Prism-Shadow/artspec) 技能
[`.agents/skills/artspec-rfcs/`](../.agents/skills/artspec-rfcs/SKILL.md) 与
[`.agents/skills/artspec-changelog/`](../.agents/skills/artspec-changelog/SKILL.md)。`.claude` 是指向
`.agents` 的软链接，因此 Claude Code 会话与其他任何 Agent 读到的是同一个目录。

端到端测试（本地可选，较慢）：

```bash
npx playwright install chromium webkit                      # 一次即可
pnpm --filter @prismshadow/penguin-web test:e2e      # 针对 mock LLM 的浏览器 e2e
pnpm --filter @prismshadow/penguin-web test:e2e smoke.spec.mjs project-switch.spec.mjs sticky-rows.spec.mjs  # CI 所跑的部分
pnpm test:e2e                                        # core 的真实模型 e2e，需要 DEEPSEEK_API_KEY
```

## 工作规则

- **英文是本仓库的工作语言**——代码、注释、错误与日志信息、测试名与 fixture、包元数据，以及面向开发者
  的文档。中文只出现在它本身就是内容的地方：zh 的 i18n 词条与字段（`strings.ts` 词典、CLI 的
  `i18n.ts`、`titleZh`、`short_description_zh`）、`*.zh.md` 文档，以及断言 zh i18n 输出或验证 CJK
  特有行为的测试字面量。
- **每次改动都随附一条 changelog 条目，中英各一份**：新增
  `changelog/unreleased/YYYY-MM-DD-<semantic-id>.md` 及其 `.zh.md` 对应文件（已发布版本的目录已冻结）
  ——一个 H1 标题、`Date` / `Type` / `Scope` / `PR` / `Issue` / `Breaking` 元数据块、对应文件的链接，
  然后是引导段与按内容命名的小节。没有索引文件需要更新。格式见
  [`changelog/README.zh.md`](../changelog/README.zh.md)。相关联的改动可以共用一个条目文件（扩展它的
  小节），不必为每个小改动都新开一个文件。
- **每次发布随附自己的公告**：`changelog/<version>/RELEASE.md` 会被原样发布为 GitHub Release 正文。
  在发布准备期间撰写，并**在打 tag 之前提交**——发布工作流是从 tag 的 checkout 里读它的，事后添加的
  文件永远到不了 Release 页面。缺少它时，工作流退回到 GitHub 自动生成的说明。
- **官方镜像从源码构建**：`.github/workflows/docker.yml` 将 `linux/amd64` 与 `linux/arm64`
  镜像推送到 Docker Hub 的 `hiyouga/penguinharness`。`main` 上影响镜像运行代码或构建输入的推送
  会更新 `latest`；仅修改文档、站点或桌面端源码时不更新。发布工作流从 tag 自身的源码构建
  `X.Y.Z` 版本镜像。修改 `Dockerfile`、`.dockerignore`、`docker/` 或该工作流的 PR 会运行
  amd64 镜像冒烟测试。
- **发布准备要提升仓库版本号**：那个把 `changelog/unreleased/` 改名的 `release: X.Y.Z` PR，同时也要把
  根目录、每个 `packages/*/package.json` 与每个 `plugins/*/package.json` 的 `version`、以及 core 的
  `VERSION` 常量（`packages/core/src/index.ts`）提升到发布版本。发布工作流会拒绝版本号与仓库不一致的 tag 推送，
  因此漏掉提升会在发布任何东西之前就失败（v0.2.1 曾在仓库还是 0.2.0 时被打了 tag，此后每个开发构建
  都在提示有更新，直到仓库追上为止）。
- **发布分支要在打 tag 之前证明安装包能出来。** 分支命名为 `release/<version>`：每次推送到
  `release/**` 分支都会运行 `desktop-build.yml`，并要求 macOS 与 Windows 签名，与发布工作流的调用方式
  一致；CI 从不演练签名。等分支最终 commit 上的这次运行通过后再合并、打 tag；tag 不会被移动，打完才发现
  的问题要用掉一个版本号（0.2.10 在 CI 全绿时打了 tag，因运行器镜像变化丢了 macOS 安装包，只得以 0.2.11
  重新发布）。在发布分支之外想补验一次：
  `gh workflow run desktop-build.yml --ref <分支> -f require_macos_signing=true -f require_windows_signing=true`。
- **候选版是发布分支上的一个 tag**：`v<version>-rc.<N>`，仓库里的所有版本号在 `release/<version>` 分支的
  一个 commit 中提升到 `<version>-rc.<N>`，绝不进 `main`。同一条发布工作流把它发布为 GitHub 预发布版，
  npm 上用 `rc` 标签；正在使用正式版的人不会收到它。它不冻结 changelog 目录，也没有 `RELEASE.md`。步骤见
  [`penguin-harness-dev`](../.agents/skills/penguin-harness-dev/reference/release.md) Skill 的发布指南。
- `assets/readme/` 下的 README 素材是生成物——基准测试图表由落地页的基准数据生成，演示截图由
  `node packages/landing/scripts/capture-readme-demo.mjs` 生成（需先构建；需要 Playwright chromium）。
  请重新生成，而不要手工编辑。

## 报告缺陷或提出功能建议

从 [issue 表单](https://github.com/Prism-Shadow/penguin-harness/issues/new/choose) 提交。一份缺陷报告
附上版本（`penguin version`）、PenguinHarness 的安装方式、操作系统，以及问题是否在全新的数据根目录上
依然出现（`PENGUIN_HOME=/tmp/penguin-check penguin ...`），价值会高得多——最后这一条能把代码缺陷与
旧版本遗留的状态区分开。永远不要把 API Key、机器人 Token、`system_config.yaml` 或 `.env` 贴进
issue：数据根目录以明文保存 Provider 凭据，而 issue 是公开且永久的。

提问与使用求助请去 [Discord](https://discord.gg/eFHKqqcU3D) 或微信群，不要发到 issue 区。

## Pull Request

- 从 `main` 拉分支；一个 PR 只聚焦一个主题。
- 初次参与本仓库？修复 issue 之前先在 issue 下留言，说明你要接手以及打算怎么修。我们不接受没有人工
  监督的自动化 PR。若一个在本仓库没有贡献记录的账号修复了别人提交的 issue、从未在该 issue 下留言，
  并且同一周在许多其他仓库开了 PR，工作流会给这个 PR 打上 `AI generated` 标签并关闭它。如果确有真人
  对它负责，维护者可以加上 `human-verified` 标签予以豁免。
- 确保 CI 全绿（build、format、typecheck、test），并在 PR 正文中描述对用户可见的变化。
- 新增的用户可见行为应当带上测试；当它改变了已被文档记录的行为时（README、文档站），还要更新文档。
- 标题与正文用英文撰写，并在 `## Verification` 小节下列出你实际运行过的内容。开 PR 时
  [Pull Request 模板](PULL_REQUEST_TEMPLATE.md) 会自动填入。
- PR 采用 squash 合并，一个 PR 在 `main` 上落成一次提交。合并需要一位审阅者批准，并且所有评审
  讨论串都已解决。
