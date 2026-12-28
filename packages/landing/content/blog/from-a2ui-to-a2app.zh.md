---
title: "从 A2UI 到 A2APP：用 Agent 工作台构建可演进的 AI 应用"
date: 2026-10-19
category: perspectives
excerpt: "从纯文本对话与消息流里的 A2UI 控件，到随使用不断定制的活应用，A2APP 与 PenguinHarness 的 Agent 工作台以平台为底座，将专用界面、后台任务与持续演进融为一体。"
---

人与 AI 协作的深度，既取决于交互形态，也取决于承载任务的应用界面。在交互一侧，A2UI 把结构化控件带进了消息流，能够直接渲染 Agent 的回复，但受限于对话框，表现形式依然单薄；在应用一侧，vibe coding 能生成形式多样的独立软件，却往往是一次性交付、后续修改成本高，本身也不是为了持续承接 Agent 输出而设计。**我们相信，AI 时代的交互应当取两者之长，走向在使用中不断生长的活应用，从而为每个人定制专属的工作流。**

试想使用 Claude Code 这类编程助手时，原本无论审代码还是跑测试，面对的都是同一个终端框；而现在，界面可以随你的习惯长出变更清单或测试面板。**A2APP** 正是沿着这一方向的探索与实践。它依托 Agent 平台运行环境，将任务执行与界面演进融为一体——既让专用界面承接日常操作、由后台 Agent 推进任务，也支持在聊天中随时调整功能。下文将先对比这几种方式的差异，再以 PenguinHarness 中法务场景的 **合同工作台** 为例展示这一模式如何在实际工作中运转。

## 人与 AI 交互形态的演进

过去人与 AI 交互，输出形态大多停留在 **Markdown 渲染**。无论是网页对话框还是 Claude Code 这类终端工具，Agent 返回的内容最终都被画成由文字、代码块和静态表格组成的文档，所有人每天面对的都是同一套固定写死的界面。我们希望让 AI 能融入日常的实际工作，它的交互形态就需要从静态文档走向可交互界面，最终成为能在使用中持续调整的专属应用。

```markdown
### 金丝雀发布前准备

1. 确认镜像版本与回滚标签已就绪
2. 检查监控告警阈值配置

| 金丝雀比例 | 适用说明 |
| --- | --- |
| 5%（推荐） | 先覆盖小部分流量观察指标 |
| 25% | 更快验证，适合变更较小时 |
| 跳过 | 直接全量发布 |

请直接回复你想采用的流量比例（如 `5%` 或 `跳过`）。
```

<span class="post-image-caption">传统 Markdown 渲染下，步骤与选项停留在静态文字和表格里，用户仍需回到输入框手动打字回复</span>

### A2UI：在消息流里渲染结构化控件

A2UI 组件块迈出了从「纯文本」到「结构化界面」的第一步。它参考 Google 于 2025 年末公布的 A2UI 项目，将界面描述与实现分离：Agent 只需按约定格式输出组件字段，客户端就能将其渲染成流程图、步骤指引、选项与表单等可信控件[^1]。

在交互上，用户的选择或表单输入会转为文本填入输入框，点击「发送」后作为新消息交给 Agent，且仅主对话的最新回复支持交互、历史组件块保持只读[^2]。也就是说，A2UI 改善的是单条消息里的可读性与交互性，但它的渲染边界依然停留在聊天流内部——既难以沉淀长期数据与并行任务，也无法把整个对话窗口改造成贴合个人习惯的工作界面。

![PenguinHarness 聊天回复界面，包含带「查看源码」按钮的发布流程 Mermaid 流程图、带提示与说明的三步准备步骤块，以及金丝雀流量比例选择题，选项为 5%「推荐」、25%、跳过金丝雀、「其他…」](/blog-assets/penguinharness-0-2-14-a2ui-blocks-zh.png)
<span class="post-image-caption">流程图、步骤指引和选项出现在同一条回复中，用户可以直接通过组件查看信息、作出选择</span>

### vibe coding：脱离平台的定型应用

另一条常见的路径是借助 vibe coding[^3]，用自然语言直接生成展现形式多样的独立应用。它的长处在于界面丰富完整，摆脱了聊天框对表现力的限制；然而，AI 往往在写完代码后便退出了运行，这套方式本身也并非为持续承接 Agent 输出而设计，不仅把后续运转所需的配套工作都留给了开发者，也让应用在交付后随即「定型」。

### A2APP：随使用不断定制的活应用

就像前面提到的编程助手，在 **A2APP** 的模式下，渲染给你的不再是一个固定不变的框架，而是一块会随着你的使用习惯不断定制、持续生长的应用界面。今天觉得缺少风险提示，就在对话里加一列风险标记；明天需要一键导出报告，顺手补充一个导出按钮——**同一个 Agent 在不同人手里，会逐渐「养」出只属于各自工作流的专属界面。**

**A2APP** 模式取 A2UI 与 vibe coding 两者之长：它既有独立应用丰富灵活的界面表现，又依托 Agent 平台持续承接输出，把专用界面、任务执行与持续演进放在同一个闭环里。与写完代码便退场的 vibe coding 不同，A2APP 让应用和 Agent 始终共生——界面负责呈现操作与保存数据，Agent 在后台异步处理具体任务并实时同步进度；每当用户通过对话提出新需求，界面代码随之更新，并由平台自动校验加载与留存历史版本，让应用在使用中不断贴合个人习惯。

<figure class="post-figure a2app-comparison-figure" data-figure="a2app-three-ways"> <p class="a2app-comparison-title">A2UI、vibe coding 生成应用与 A2APP</p> <p class="a2app-scroll-hint" aria-hidden="true">左右滑动查看完整对比</p> <div class="a2app-comparison-scroll" role="region" aria-label="A2UI、vibe coding 生成应用与 A2APP 对比表，可横向滚动" tabindex="0"> <svg class="fig-svg" viewBox="0 0 740 348" role="img" aria-labelledby="from-a2ui-to-a2app-a2app-three-ways-zh-title"> <title id="from-a2ui-to-a2app-a2app-three-ways-zh-title">A2UI、vibe coding 生成应用与 A2APP：渲染形态、AI 与任务的关系以及使用中的定制演进对比。</title> <defs><clipPath id="from-a2ui-to-a2app-a2app-three-ways-zh-clip"><rect x="1" y="64" width="738" height="346" rx="8"/></clipPath></defs> <g transform="translate(0 -63)"> <g clip-path="url(#from-a2ui-to-a2app-a2app-three-ways-zh-clip)"> <rect x="1" y="64" width="738" height="346" class="a2app-table-paper"/> <rect x="1" y="64" width="738" height="60" class="a2app-table-heading"/> <rect x="1" y="64" width="134" height="346" class="a2app-table-dimension"/> <rect x="535" y="64" width="204" height="346" class="a2app-table-focus"/> <rect x="535" y="64" width="204" height="60" class="a2app-table-focus-heading"/> </g> <rect x="1" y="64" width="738" height="346" rx="8" class="a2app-table-rule"/> <path d="M135 64V410M335 64V410M535 64V410M1 124H739M1 206H739M1 306H739" class="a2app-table-rule"/> <text x="17" y="100" class="a2app-table-header">比较维度</text> <text x="151" y="100" class="a2app-table-header">A2UI 组件块</text> <text class="a2app-table-header"><tspan x="351" y="89">vibe coding</tspan><tspan x="351" y="111">生成应用</tspan></text> <text x="551" y="100" class="a2app-table-header a2app-table-accent">A2APP 应用</text> <text class="a2app-table-label"><tspan x="17" y="171">渲染形态</tspan></text> <text><tspan x="151" y="158.5">消息流里的</tspan><tspan x="151" y="183.5">局部控件</tspan></text> <text><tspan x="351" y="158.5">脱离平台的</tspan><tspan x="351" y="183.5">定型应用</tspan></text> <text><tspan x="551" y="158.5">依托平台的</tspan><tspan x="551" y="183.5">可定制活应用</tspan></text> <text class="a2app-table-label"><tspan x="17" y="249.5">AI 与任务的</tspan><tspan x="17" y="274.5">关系</tspan></text> <text><tspan x="151" y="249.5">选择转为消息，</tspan><tspan x="151" y="274.5">继续对话</tspan></text> <text><tspan x="351" y="249.5">写完即退出运行，</tspan><tspan x="351" y="274.5">配套需自行解决</tspan></text> <text><tspan x="551" y="237">Agent 在后台</tspan><tspan x="551" y="262">异步执行，进度</tspan><tspan x="551" y="287"><tspan class="a2app-table-accent">实时同步到页面</tspan></tspan></text> <text class="a2app-table-label"><tspan x="17" y="349.5">使用中的</tspan><tspan x="17" y="374.5">定制演进</tspan></text> <text><tspan x="151" y="349.5">在后续回复中</tspan><tspan x="151" y="374.5">重新输出组件</tspan></text> <text><tspan x="351" y="349.5">需回到开发流程</tspan><tspan x="351" y="374.5">改代码并重新发布</tspan></text> <text><tspan x="551" y="339">对话直接定制界面，</tspan><tspan x="551" y="364"><tspan class="a2app-table-accent">自动校验并加载</tspan></tspan><tspan x="551" y="389"><tspan class="a2app-table-accent">且支持随时回退</tspan></tspan></text> </g></svg></div> <ol class="fig-steps"> <li>A2UI 组件块。渲染形态：消息流里的局部控件。AI 与任务的关系：选择转为消息，继续对话。使用中的定制演进：在后续回复中重新输出组件。</li> <li>vibe coding 生成应用。渲染形态：脱离平台的定型应用。AI 与任务的关系：写完即退出运行，配套需自行解决。使用中的定制演进：需回到开发流程改代码并重新发布。</li> <li>A2APP 应用。渲染形态：依托平台的可定制活应用。AI 与任务的关系：Agent 在后台异步执行，进度实时同步到页面。使用中的定制演进：对话直接定制界面，自动校验并加载且支持随时回退。</li> </ol> </figure>

## A2APP 实战示例：合同工作台

在 PenguinHarness 中，A2APP 模式以 **Agent 工作台** 落地。工作台既能贴在聊天旁协同操作，也能切换为整页应用独立运行；它负责界面渲染与数据保存，具体任务则交给当前 Agent 或同一项目下的其他 Agent 异步处理，并把执行进度实时同步到页面；同时，平台会自动校验并加载每次代码修改，保留可随时恢复的历史版本，让「边用边定制」成为安全可靠的日常体验。

以法务 Agent 的 **合同工作台** 为例，用户可以上传合同，并在表格中查看处理状态和审核结果[^4]。合同审核由工作台与 Agent 配合完成：工作台管理合同文件、展示审核状态和结果，Agent 负责合同分析。Agent 接收的是任务文本，不会直接看到页面或用户的点击，因此工作台需要将界面操作整理为具体的审核要求，再交给 Agent 处理。

![「合同工作台」在「聊天」旁的标签页打开，界面展示合同审核场景的上传提示与文件状态表格](/blog-assets/workflow-page-zh.png)
<span class="post-image-caption">法务 Agent 的「合同工作台」：文件上传入口与审核状态表格</span>

在这个示例中，用户在工作台上传合同后，应用后端通过平台接口创建独立会话，在后台异步启动审核任务；审核任务与旁边的「聊天」互不干扰。Agent 既可以按约定将报告写回工作台[^5]，也可以由后端直接读取其最终回复并保存为应用数据，同时页面可以实时同步审核进度与结果入口。

在处理合同的过程中，用户也可以根据实际需要调整工作台。例如，为了在列表中直接查看每份合同的风险程度，用户可以回到旁边的「聊天」标签页，提出增加「风险等级」列的要求。随后由 Agent 读取现有代码，修改合同列表的展示逻辑。文件变化触发 PenguinHarness 的检查和加载流程[^6]，成功加载的修订进入版本历史。用户可以在更新后的工作台中继续审核合同，根据新增功能的使用效果，通过聊天提出进一步调整，让实际使用中的反馈持续推动应用完善。

<figure class="post-figure a2app-loops-figure" data-figure="a2app-two-loops"> <div class="a2app-loops-scroll" role="region" aria-label="A2APP 任务与编辑双循环流程图，可横向滚动" tabindex="0"><svg class="fig-svg" viewBox="0 0 1008 684" role="img" aria-labelledby="from-a2ui-to-a2app-shared-loops-zh-title from-a2ui-to-a2app-shared-loops-zh-desc"><title id="from-a2ui-to-a2app-shared-loops-zh-title">A2APP 工作台：同一环境内的任务循环与编辑循环</title><desc id="from-a2ui-to-a2app-shared-loops-zh-desc">蓝色实线表示任务循环，蓝色虚线表示编辑循环。两个循环在同一环境内协同工作（本例中由同一 Agent 承担，实际也可由不同 Agent 分工）；任务处理与应用修改通过不同会话进行。</desc><defs><marker id="from-a2ui-to-a2app-shared-loops-zh-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto"><path d="M0 0L10 5L0 10Z" class="loop-arrow" /></marker></defs><g data-loop-node="workbench-ui"><rect x="16" y="90" width="210" height="100" rx="12" class="loop-node" /><g class="loop-icon" transform="translate(34 107)" aria-hidden="true"><rect x="1" y="2" width="28" height="20" rx="2" /><path d="M15 22V28M8 28H22" /></g><text x="78" y="132" class="loop-node-title" text-anchor="start">工作台界面</text><text x="121.0" y="167" class="loop-detail" text-anchor="middle">合同列表与审核结果</text></g><g data-loop-node="app-backend"><rect x="392" y="90" width="224" height="100" rx="12" class="loop-node" /><g class="loop-icon" transform="translate(410 107)" aria-hidden="true"><rect x="1" y="1" width="28" height="8" rx="2" /><rect x="1" y="12" width="28" height="8" rx="2" /><rect x="1" y="23" width="28" height="8" rx="2" /><path d="M20 5H21M25 5H26M20 16H21M25 16H26M20 27H21M25 27H26" /></g><text x="454" y="132" class="loop-node-title" text-anchor="start">应用后端</text><text x="504" y="167" class="loop-detail" text-anchor="middle">组织任务，保存结果</text></g><g data-loop-node="platform-loader"><rect x="698" y="90" width="226" height="100" rx="12" class="loop-node" /><g class="loop-icon" transform="translate(716 107)" aria-hidden="true"><path d="M12 1H19L20 6L24 8L29 6L32 12L28 15V20L32 23L29 29L24 27L20 29L19 34H12L11 29L7 27L2 29L-1 23L3 20V15L-1 12L2 6L7 8L11 6Z" /><circle cx="15.5" cy="17.5" r="7" /></g><text x="760" y="132" class="loop-node-title" text-anchor="start">平台加载管理</text><text x="811.0" y="167" class="loop-detail" text-anchor="middle">检查代码，加载实例</text></g><g data-loop-node="user"><rect x="32" y="340" width="210" height="100" rx="12" class="loop-node" /><g class="loop-icon" transform="translate(56 370) scale(1.2)" aria-hidden="true"><circle cx="15" cy="8" r="7" /><path d="M2 31C2 14 28 14 28 31Z" /></g><text x="114" y="401" class="loop-user-title" text-anchor="start">用户</text></g><g data-loop-node="agent"><rect x="350" y="330" width="250" height="116" rx="12" class="loop-node loop-node-focus" /><g class="loop-icon" transform="translate(368 347)" aria-hidden="true"><rect x="3" y="10" width="26" height="21" rx="7" /><path d="M16 10V5M0 17V24M32 17V24M10 19V21M22 19V21M12 26H20" /><circle cx="16" cy="3" r="2" /></g><text x="412" y="372" class="loop-agent-title" text-anchor="start">Agent</text><text x="475.0" y="423" class="loop-detail" text-anchor="middle">处理任务 · 修改代码</text></g><g data-loop-node="source-files"><rect x="706" y="340" width="218" height="100" rx="12" class="loop-node" /><g class="loop-icon" transform="translate(724 357)" aria-hidden="true"><path d="M4 1H20L29 10V32H4ZM20 1V10H29M12 17L8 21L12 25M21 17L25 21L21 25M18 16L15 26" /></g><text x="768" y="382" class="loop-node-title" text-anchor="start">工作台文件</text><text x="815.0" y="417" class="loop-detail" text-anchor="middle">界面与后端代码</text></g><g data-loop-node="chat"><rect x="32" y="550" width="210" height="100" rx="12" class="loop-node" /><g class="loop-icon" transform="translate(50 567)" aria-hidden="true"><path d="M5 2H26A4 4 0 0 1 30 6V22A4 4 0 0 1 26 26H12L4 32V26A4 4 0 0 1 0 22V6A4 4 0 0 1 5 2Z" /><path d="M7 14H8M14.5 14H15.5M22 14H23" /></g><text x="94" y="592" class="loop-node-title" text-anchor="start">聊天</text><text x="137.0" y="627" class="loop-detail" text-anchor="middle">描述修改需求</text></g><g data-loop-node="version-history"><rect x="698" y="550" width="226" height="100" rx="12" class="loop-node" /><g class="loop-icon" transform="translate(716 567)" aria-hidden="true"><path d="M0 9L15 1L30 9L15 17ZM0 17L15 25L30 17M0 25L15 33L30 25" /></g><text x="760" y="592" class="loop-node-title" text-anchor="start">版本历史</text><text x="811.0" y="627" class="loop-detail" text-anchor="middle">保存可恢复的修订</text></g><g class="loop-task"><path data-loop-edge="use-workbench" data-from="user" data-to="workbench-ui" d="M116 340V190" class="loop-edge" marker-end="url(#from-a2ui-to-a2app-shared-loops-zh-arrow)" /><text x="104" y="269" class="loop-label" text-anchor="end">点击 / 上传</text><path data-loop-edge="view-workbench" data-from="workbench-ui" data-to="user" d="M180 190V340" class="loop-edge" marker-end="url(#from-a2ui-to-a2app-shared-loops-zh-arrow)" /><text x="194" y="255" class="loop-label" text-anchor="start">查看结果</text><text x="194" y="281" class="loop-label" text-anchor="start">与界面</text><path data-loop-edge="request-files" data-from="workbench-ui" data-to="app-backend" d="M226 121H392" class="loop-edge" marker-end="url(#from-a2ui-to-a2app-shared-loops-zh-arrow)" /><text x="309" y="78" class="loop-label" text-anchor="middle">提交合同 /</text><text x="309" y="104" class="loop-label" text-anchor="middle">获取列表</text><path data-loop-edge="return-files" data-from="app-backend" data-to="workbench-ui" d="M392 159H226" class="loop-edge" marker-end="url(#from-a2ui-to-a2app-shared-loops-zh-arrow)" /><text x="309" y="192" class="loop-label" text-anchor="middle">返回状态与</text><text x="309" y="218" class="loop-label" text-anchor="middle">报告入口</text><path data-loop-edge="run-task" data-from="app-backend" data-to="agent" d="M470 190V330" class="loop-edge" marker-end="url(#from-a2ui-to-a2app-shared-loops-zh-arrow)" /><text x="456" y="255" class="loop-label" text-anchor="end">提交审核要求</text><text x="456" y="282" class="loop-detail" text-anchor="end">host API</text><path data-loop-edge="submit-report" data-from="agent" data-to="app-backend" d="M552 330V190" class="loop-edge" marker-end="url(#from-a2ui-to-a2app-shared-loops-zh-arrow)" /><text x="566" y="255" class="loop-label" text-anchor="start">返回审核结果</text><text x="566" y="282" class="loop-detail" text-anchor="start">回复或接口回传</text></g><g class="loop-edit"><path data-loop-edge="request-change" data-from="user" data-to="chat" d="M105 440V550" class="loop-edge" marker-end="url(#from-a2ui-to-a2app-shared-loops-zh-arrow)" /><text x="121" y="503" class="loop-label" text-anchor="start">提出修改需求</text><path data-loop-edge="request-edit" data-from="chat" data-to="agent" d="M242 600H458Q470 600 470 588V446" class="loop-edge" marker-end="url(#from-a2ui-to-a2app-shared-loops-zh-arrow)" /><text x="347" y="584" class="loop-label" text-anchor="middle">修改要求</text><path data-loop-edge="edit-source" data-from="agent" data-to="source-files" d="M600 390H706" class="loop-edge" marker-end="url(#from-a2ui-to-a2app-shared-loops-zh-arrow)" /><text x="653" y="375" class="loop-label" text-anchor="middle">编辑代码</text><path data-loop-edge="watch-source" data-from="source-files" data-to="platform-loader" d="M812 340V190" class="loop-edge" marker-end="url(#from-a2ui-to-a2app-shared-loops-zh-arrow)" /><text x="828" y="271" class="loop-label" text-anchor="start">文件变化</text><path data-loop-edge="refresh-on-ui-change" data-from="platform-loader" data-to="workbench-ui" d="M812 90V54Q812 42 800 42H133Q121 42 121 54V90" class="loop-edge" marker-end="url(#from-a2ui-to-a2app-shared-loops-zh-arrow)" /><text x="466" y="25" class="loop-label" text-anchor="middle">UI 文件变化时刷新</text><path data-loop-edge="record-on-success" data-from="platform-loader" data-to="version-history" d="M924 140H970Q982 140 982 152V588Q982 600 970 600H924" class="loop-edge" marker-end="url(#from-a2ui-to-a2app-shared-loops-zh-arrow)" /><text x="960" y="488" class="loop-label" text-anchor="end">加载成功</text><text x="960" y="514" class="loop-label" text-anchor="end">后记录</text></g><g aria-hidden="true"><g class="loop-task"><path d="M428 634H486" class="loop-edge" /><text x="502" y="640" class="loop-legend" text-anchor="start">任务循环</text></g><g class="loop-edit"><path d="M428 666H486" class="loop-edge" /><text x="502" y="672" class="loop-legend" text-anchor="start">编辑循环</text></g></g></svg></div> <ol class="fig-steps"><li>任务循环与编辑循环在同一环境内协同工作（本例中由同一 Agent 承担，实际也可由不同 Agent 分工），分别通过独立的任务会话与聊天会话运行。</li><li>任务循环：用户在工作台提交合同，应用后端通过平台接口创建独立会话并异步启动 Agent。Agent 可将报告写回工作台，也可由后端直接读取其最终回复并保存；界面实时同步审核进度与结果入口。</li><li>编辑循环：用户通过聊天提出修改需求，由 Agent 编辑工作台文件。平台监听文件变化，检查代码并加载实例；UI 文件变化时刷新工作台页面，用户可继续使用并提出下一轮修改。</li><li>加载成功后，平台记录可恢复的版本。版本历史来自平台加载管理，不由工作台文件直接生成。</li></ol> </figure>

为了让用户能够根据使用效果保留或撤回修改，PenguinHarness 为工作台提供了版本历史，在 0.2.16 中保留最近 20 个成功加载的代码版本[^7]。如果新增「风险等级」列后的展示不符合预期，用户可以在「历史」面板中选择此前的版本并点击「恢复」。工作台代码会恢复到所选版本，工作台状态中已保存的审核数据则继续保留。

![打开的工作台「历史」面板列出两条已保存版本，下方是更新后的「合同工作台」，表格已新增风险列](/blog-assets/workflow-history-zh.png)
<span class="post-image-caption">新增「风险等级」列后的合同工作台及其版本历史</span>

## 上手你的第一个工作台

如果希望快速上手自己的应用，可以借助预设模板构建工作台，再根据实际使用逐步调整。PenguinHarness 0.2.16 在起始页的「一句话生成 AI 应用」中提供 RAG 文档专家、投资分析助理和法务智能体三个模板，每个模板都会创建一个带专属工作台的独立 Agent[^8]。新建项目的默认 Agent 也已预装构建所需的技能[^9]。

![PenguinHarness 起始页的「一句话生成 AI 应用」分类，列出「一句话生成 RAG 文档专家」「一句话生成投资分析助理」和「一句话构建法务智能体应用」三个模板](/blog-assets/a2app-starter-templates-zh.png)
<span class="post-image-caption">起始页的三个 AI 应用模板：点击后将构建要求填入输入框，可按需修改后发送。</span>

以前文的合同审核场景为例，在该版本中新建项目后，可以选择法务智能体模板，确认或调整填入输入框的构建要求后发送。创建完成后，打开生成的 Agent 并发起「新建对话」，即可切换到工作台标签页或整页独立视图上传合同、查看审核结果。使用中发现新的需求时，用户可以随时回到「聊天」提出调整，让 Agent 继续修改工作台的界面或功能。

## 总结

A2UI 把结构化交互带进了消息流，vibe coding 提供了丰富的独立应用形态，而 **A2APP** 取两者之长，让人与 AI 的交互走向与平台共生的活应用。在 PenguinHarness 的 **合同工作台** 实践中，应用之所以能随着需求越用越顺手，并非依赖某一次代码生成，而是来自平台底座把界面展示、后台任务、数据保存与版本历史串联在同一个环境里，使每次改动都能直接衔接既有状态，而不是从零开始。

合同审核只是这一模式的起点，同样的工作方式也可以延伸到文档研究、投资分析等更多日常场景。通过这些探索，我们的目标是让每个人都能在日常协作中拥有随使用不断生长的活应用，定制出专属的工作流。

[^1]: <https://developers.googleblog.com/introducing-a2ui-an-open-project-for-agent-driven-interfaces/>
[^2]: <https://github.com/Prism-Shadow/penguin-harness/blob/v0.2.16/changelog/0.2.15/2026-10-03-a2ui-blocks.zh.md>
[^3]: <https://x.com/karpathy/status/1886192184808149383>
[^4]: <https://penguin.ooo/blog/build-agent-apps-with-workflows>
[^5]: <https://github.com/Prism-Shadow/penguin-harness/blob/v0.2.16/packages/landing/scripts/capture-0214-workbench.mjs>
[^6]: <https://github.com/Prism-Shadow/penguin-harness/blob/v0.2.16/packages/server/src/workbenches/service.ts>
[^7]: <https://github.com/Prism-Shadow/penguin-harness/blob/v0.2.16/packages/server/src/workbenches/store.ts>
[^8]: <https://github.com/Prism-Shadow/penguin-harness/blob/v0.2.16/packages/web/src/lib/strings.ts#L3554-L3577>
[^9]: <https://github.com/Prism-Shadow/penguin-harness/blob/v0.2.16/packages/core/src/state/builtin-agents.ts#L35-L51>
