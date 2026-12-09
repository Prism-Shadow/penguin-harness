# PRFC-0010 UI Modules

[English](PRFC-0010-ui-modules.md)

- Feature Name: `ui-modules`
- Start Date: 2026-10-13
- Category: PRFC-0001
- Related: [PRFC-0001](PRFC-0001-module.md), [PRFC-0003](PRFC-0003-plugin.md), [PRFC-0014](PRFC-0014-workflow.md), [PRFC-0022](PRFC-0022-rfc-invariant.md)

## Summary
[summary]: #summary

Web App 前端是一棵建立在与服务端相同模块机制之上的 **kernel module tree**（[PRFC-0001](PRFC-0001-module.md)）：同一套 `@Interface`、`@Component`、`@Module` 装饰器，同一份静态生成的 `ifaces.json` 签名表，以及同一个「在首个组件渲染之前校验整棵树」的启动纪律。内置业务域、随仓发布插件与运行时动态加载的外置插件，一律通过命名槽位与窄宿主接口面贡献 UI，而不直接引用宿主内部实现，也不绑定宿主的 CSS utility 编译流程。

本 PRFC 确立八项长期不变的架构边界：

1. **首次渲染前完成启动。** 唯一的组合根导入各模块定义，在挂载 React 之前完成整棵树的装配与契约校验；启动过程不发网络请求，契约不匹配时快速失败。
2. **组合模块命名为 `WebApp`。** `WebAppModule` 掌管应用壳层布局、路由与统一页面表（`WebAppModule.pages`），消除与终端 shell、宿主 shell 以及 UI 库 `AppShell` 组件的命名冲突。
3. **业务 UI 全部经命名槽位进入，基座不 import 任何业务特性。** 登录会话 provider、全局挂载层、builtin 页面渲染器、用户事件处理器、侧栏分区/模式/徽标、停靠面板与会话标签条均作为槽位贡献接入；跨模块依赖只经 `@Interface` 跨越。
4. **编译期、服务端数据与运行时插件汇聚到同一张页面表。** 单一读取入口将服务端贡献（`GET /api/contributions`）与运行时插件页面折入同一页面表，编译期宿主路由优先，冲突项跳过。
5. **恢复面常驻组合根之外。** 命令面板、安全模式（`?safe`）与启动失败兜底根挂在路由错误边界之外，坏页面或坏模块树永远不会抹掉恢复入口。
6. **基于窄宿主面与浏览器 import map 的三层插件 UI 承载。** 随仓插件经稳定宿主面随宿主编译；运行时外置插件由服务端 JIT 编译，通过 `<script type="importmap">` 原生共享宿主运行时并经真实 kernel 启动，单个插件校验失败只隔离到 `unsatisfied` 而不影响宿主或其他插件。
7. **基于 W3C `@layer` 的样式层叠隔离与零 codegen CSS Modules。** 插件不依赖宿主的 Tailwind CSS 编译器或 `@source` 扫描；插件样式写在局部 CSS Modules（`*.module.css`）中，由宿主构建管线与服务端 JIT 自动包裹进 `@layer plugin`，严格位于 `@layer ui-base..ui-font` 之下，保证 Theme Pack 与用户偏好永远胜出；`*.module.css` 环境类型直接产出到分发给插件的 `dist/types/`，插件侧零 codegen。
8. **Semantic-First HTML、封闭语义角色原语与标准机械护栏。** 插件 UI 以原生语义 HTML 组合封闭角色 UI 组件（拒绝 CSS-as-Props 样式属性汤），全部由成熟社区 Linter（`stylelint` 与 `oxlint`）执行校验，不维护自研解析器。

## Motivation
[motivation]: #motivation

在前端模块化与样式解耦之前，Web App 积累了五类结构性债务：

- **新增页面或特性必须修改宿主基座。** 路由直接 import 各特性页面组件，侧栏在基座内按 key 查表取标题和图标，全局 provider、浮层与 SSE 事件分发点名引用具体业务模块，导致业务域无法抽离为独立插件。
- **跨特性直接互引内部文件。** 特性之间直接引用内部实现，使核心页面膨胀并形成循环依赖。
- **词汇冲突。** 组合模块原名 shell，与终端页、桌面/服务端宿主 shell 以及 UI 库 `AppShell` 撞车。
- **单体 CSS 构建耦合。** 即使插件 JS 已通过 import map 实现运行时模块化，样式仍绑定在宿主单一的 Tailwind CSS `@source` 静态扫描上。第三方或运行时插件无法可靠携带独立样式，宿主升级也容易破坏插件观感或被插件样式反压主题包。
- **插件开发与 AI Skill 分发成本过高。** 自研样式检查脚本、每插件 `.d.ts` 代码生成（codegen）或 JSX 样式属性代理会显著膨胀插件脚手架，使插件开发规范与 Skill 难以独立分发。

将 [PRFC-0001](PRFC-0001-module.md) 一致延伸到前端模块树与 UI 样式契约，使插件可以把服务端逻辑与前端界面作为同一个可独立校验、独立分发的单元交付。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 组合根与命名槽位

唯一的组合根列出 `WebAppModule`、各业务域前端模块及随仓插件前端模块。启动时对照生成的 `ifaces.json` 校验所有 `@Use` 依赖与槽位贡献，全部通过后才挂载 React。

特性或插件通过向 `"WebAppModule.pages"` 声明数据半部并 `@Bind` 渲染组件来贡献一条路由页面：

```ts
@Module({
  contributes: {
    "WebAppModule.pages": [
      {
        id: "example.page",
        key: "example",
        path: "/example",
        frame: "shell",
        nav: "main",
        admin: false,
        released: true,
        order: 100,
      },
    ],
  },
})
export class ExampleWebModule {
  @Bind("example.page") page = ExamplePage;
}
```

基座只通过命名槽位与接口收集业务 UI：

- **`WebAppModule.pages`、`sessionProviders`、`layers`、`pageRenderers`**：路由页面、按 `order` 从外到内嵌套的登录态 provider、每页旁只挂载一次的单例浮层/无头运行时，以及供服务端 builtin 页面按名解析的渲染器。
- **`SessionsModule.userEvents`**：基于认领分发的事件流处理器（`/api/events`），由各处理器自行声明 `resync(source)` 语义。
- **`SidebarModule.sections`、`modes`、`navBadges`**：侧栏分区（其中 `Scope` 与 `Overlays` 在模式切换期间常驻不重置）、默认 `"dev"` 之外的工作模式与导航徽标。
- **`DockModule.panels` 与 `ChatModule.sessionTabs`**：由 `active` 门控轮询的常驻停靠面板，以及消费服务端标签数据的聊天标签条。
- **接口**：行操作、草稿等跨模块协作只通过声明的 `@Interface` 传递，绝不直接 import 内部文件。

### 统一页面表与恢复面

服务端贡献的页面（`GET /api/contributions`）与运行时插件页面合并进同一张页面表，供路由与侧栏统一读取：

- 每个登录用户拉取一次，切换用户即丢弃并重拉，登出即清空；首次请求在途期间兜底路由等待渲染，避免直达贡献页 URL 被误重定向。
- 拉取失败时不重试并回退到编译期页面——没有任何动态贡献页是承重墙。
- 若贡献项的 `key` 或路径与编译期页面或 `/login` 冲突，则跳过该项。
- `PageData.frame`（`"shell" | "bare"`）作为已发布的布局判别值保持不变（表示是否带应用壳层），与模块命名无关。

**恢复面**（命令面板、安全模式标记与启动失败兜底根）常驻路由错误边界之外。进入安全模式（`?safe`，按标签页存入 `sessionStorage`）会禁用并清空动态贡献，拒绝过期在途响应。

### 三层插件 UI 承载

插件前端一律站在同一套窄宿主面（`@prismshadow/penguin-web-plugin`）之后，支持两种承载形态：

1. **随仓插件**：导出 `./web` 入口随宿主一并编译并挂入组合根，仅允许 import 宿主面、`@prismshadow/penguin-ui`、React 与 `@prismshadow/penguin-core/kernel`。
2. **运行时外置插件**：由服务端 JIT 按需编译并在插件 manifest 中声明。浏览器通过 `<script type="importmap">` 原生解析共享运行时模块（`react`、`@prismshadow/penguin-ui`、`@prismshadow/penguin-core/kernel`、`@prismshadow/penguin-web-plugin`），再经真实 kernel 对接宿主 `WebAppModule` 桥接模块启动插件。任何未通过 kernel 校验的插件会被隔离记入 `unsatisfied`，不波及宿主或其他合法插件。

复杂无头交互组件引擎（如 Base UI 或 ARIA 交互原语）始终封装在 `@prismshadow/penguin-ui` 内部，不直接暴露到共享 import map，使宿主可以独立演进或替换底层交互引擎而不破坏插件。

### 脱离 Tailwind 绑定的 W3C `@layer` 样式隔离

插件 UI 不依赖 Tailwind CSS，也不依赖宿主 `@source` 扫描。样式归属由浏览器原生的 W3C CSS Cascade Layers 规范按唯一顺序强制约束：

```css
@layer theme, base, components, utilities, plugin, ui-base, ui-theme, ui-accent, ui-font;
```

- **`components`**：`@prismshadow/penguin-ui` 的纯 token 组件样式表，零 Tailwind 指令依赖。
- **`utilities`**：渐进迁移期间共存的宿主历史 Tailwind 工具类。
- **`plugin`**：插件局部 CSS Modules（`*.module.css`），由宿主打包器（随仓插件）与服务端 JIT（运行时插件）自动前置规范层序声明并包裹进 `@layer plugin`。前置层序声明可防止开发态 ESM 注入顺序或运行时动态挂载导致 `@layer plugin` 落到 `@layer base` preflight 之前而被清零。
- **`ui-base < ui-theme < ui-accent < ui-font`**：Theme Pack 与用户外观偏好永远高于插件样式。

### Semantic-First HTML 与封闭语义角色原语

插件 UI 遵循职责清晰的 **Semantic-First HTML** 模型：

- **原生语义 HTML 承载文档与交互语义**：`<table>`、`<thead>`、`<th scope="col" aria-sort>`、`<tbody>`、`<tfoot>`、`<dl>`/`<dt>`/`<dd>`、`<code>`、`<strong>` 与原生 `<button>`。
- **共享 UI 组件只暴露封闭语义角色，不做 CSS-as-Props 代理**：`PageFrame`、`PageHeader`、`Card`、`Table`（含排序表头与 `<tfoot>`）、`Text`（仅保留封闭字阶与语义色阶）以及极简 `Stack`/`Inline`/`VisuallyHidden` 表达设计系统语法。布局属性（`flex-shrink`、单行省略、自定义列距）与自由样式旋钮（`weight`、`mono`、`tabular`、`truncate`、`shrink`）**不**作为 React props 挂在文本组件上。
- **局部 CSS Modules 承接组件级布局**：截断、不收缩 flex 槽位、缩进与业务比例写在就近的 `*.module.css` 中，并仅消费 `--ui-*` 设计 token。
- **不在共享 UI 库中制造单用户假抽象**：单一页面专属的定制布局留在插件自身，只有跨多个业务域复用的通用原语才进入 `@prismshadow/penguin-ui`。

### 零 codegen 类型分发与标准机械护栏

为保证插件包与 AI 编写 Skill 极简、可独立分发：

- **零插件侧 CSS codegen**：插件开发不要求运行 `.d.ts` 生成器（`cmk`）、不维护 `.cache/` 目录、也不要求改动 `tsconfig` 的 `rootDirs`。环境声明 `declare module "*.module.css"` 直接产出到分发给外部插件的宿主类型包（`dist/types/`）中，仓内插件通过公共配置继承，绝不在包源码目录 `src/` 中放散落的 `.d.ts`。
- **用成熟社区 Linter 替代自研脚本**：
  - **CSS Modules（`stylelint`）**：对照 UI 库 token 样式表校验每个 `var(--*)` 是否存在；强制颜色、过渡时长与 `z-index` 使用设计 token；依托就近同名组件静态检测死类名与类名拼写错误；禁止 `!important`、`:global()`、手写 `@layer`、`@import`、裸全局标签/通配/ID 选择器以及视口宽高 `@media` 断点（同时放行 `prefers-reduced-motion`、`forced-colors` 等无障碍媒体查询）。
  - **TSX（`oxlint`）**：启用内置 `jsx-a11y` 语义与 ARIA 校验，并配合 `no-restricted-imports` 禁止插件直接导入 Tailwind、UI 内部私有路径或未暴露的无头交互引擎。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Kernel 启动与模块寻址

- `bootWeb()` 通过 `moduleDefOf` + `bootModules` 配合空操作资源注册表（前端树不驻留服务端活资源）装配组合根，并返回 `WebApp.Root`。
- 槽位键以提供方模块名寻址（例如 `"WebAppModule.pages"`），槽位类型契约随其提供的 `@Interface` 声明，与服务端 `HttpModule.routes` 保持一致。
- 同一槽位内各贡献的先后顺序由数据字段 `order: number`（升序）决定，不依赖树拓扑顺序。
- `ifaces.json` 在 typecheck、test、dev、build 前从源码生成，不提交入仓。
- 装饰器保持原生 ES 语义（`target: "es2022"`），不做降级转译。

### 页面合并、冲突与持久化语义

- 编译期页面按 `order` 优先填入页面表。
- 服务端贡献与运行时插件页面追加在其后；`key` 或规范化路径与编译期页面或 `/login` 冲突的项一律跳过。
- 服务端 builtin 页面按名从 `WebAppModule.pageRenderers` 取渲染器（无贡献者则跳过）；iframe 页面由 `WebApp` 的沙箱框架页绘制。
- 已持久化的停靠布局格式保持向后兼容：未注册贡献者的面板 `kind` 仅在内存中忽略，不改写持久化存储。

### 运行时插件编译与样式契约

- 宿主构建一并产出共享运行时 ESM chunk、import map 与物化的 `dist/types/` 目录，内含 `@prismshadow/penguin-core/kernel`、`@prismshadow/penguin-ui`、React 及 `@prismshadow/penguin-web-plugin` 的声明（包括在分发 `dist/index.d.ts` 中引用的 `css-modules.d.ts`）。
- 宿主 Vite 构建与服务端 JIT 编译器对插件 `*.module.css` 执行一致转换：类名局部作用域化、前置规范 `@layer` 层序声明、规则统一包裹进 `@layer plugin { ... }`。
- 插件 CSS Modules 禁止手写 `@layer`；层归属由构建与 JIT 管线在开发态、生产态与运行时统一接管。

### 命名与边界规则

- 组合模块内部寻址统一使用 `WebApp` 词汇（`WebAppModule`、`WebApp`、`WebAppModule.pages`），不为旧 `ShellModule` 内存地址保留别名。
- `PageData.frame`（`"shell" | "bare"`）作为已发布数据判别值保持不变。
- 模块定义文件只允许由组合根导入，基座层不导入任何业务内部文件，跨业务依赖边由静态边界测试单调棘轮收敛。
- 前端业务按传输/API、纯状态逻辑、薄 Hook 与语义展示视图分层解耦。

## Invariants
[invariants]: #invariants

### 基座不 import 任何业务特性

> 宿主组合层内的任何模块都不得导入业务特性或插件的内部实现；一切业务 UI 只能经声明的槽位或 `@Interface` 契约进入。

违背该性质会重新将宿主与具体业务耦合，阻碍业务域抽离为插件，并破坏整棵树的启动前校验。

### 恢复面常驻组合根之外

> 命令面板、安全模式控制与启动失败兜底根必须挂载在路由错误边界之外，且其渲染不依赖模块树的任何贡献。

若恢复面依赖模块树，坏页面或启动装配失败会同时抹掉用户进入安全模式和恢复应用的唯一通道。

### 插件不得遮蔽宿主路由

> 编译期宿主路由与 `/login` 永远优先于服务端贡献和运行时插件页面；冲突的 `key` 或路径必须被跳过。

若允许动态贡献覆盖核心路由，故障或恶意插件将能够劫持登录入口或主导航。

### Theme Pack 永远高于插件样式

> 每一份插件样式表都必须在 `@layer plugin` 内生效，严格低于 `@layer ui-base`、`@layer ui-theme`、`@layer ui-accent` 与 `@layer ui-font`，且规范层序声明必须在任何插件规则打开之前生效。

若插件样式脱离层包裹或在基础层序声明之前打开 `@layer plugin`，插件样式要么会被 preflight 重置清空，要么会反压用户主题与无障碍偏好。

### 插件 UI 与宿主 CSS utility 编译器解耦

> 插件的构建、类型检查与运行时加载均不得依赖宿主 Tailwind CSS 扫描或插件侧 CSS 类型 codegen。

依赖宿主 Tailwind `@source` 扫描会让独立分发的运行时插件失效；依赖每插件 CSS codegen 会破坏独立插件开发体验与 AI Skill 分发。

### UI 原语只暴露封闭语义角色，不暴露 CSS-as-Props

> `@prismshadow/penguin-ui` 共享原语只暴露封闭的语义变体与无障碍契约，不暴露任意 CSS 属性代理（`weight`、`mono`、`tabular`、`truncate`、`shrink`）或单用户专属页面布局。

将叶子组件做成啰嗦的样式属性代理会破坏排版一致性、把布局职责泄漏进内容组件，并使共享 UI 契约失控膨胀。

## Drawbacks
[drawbacks]: #drawbacks

- **入口包固定体积**：前端入口引入 kernel 与校验依赖带来约 55 kB（gzip）的不可 tree-shake 固定开销，以此换取首次渲染前的整树契约校验。
- **`tsc` 命令行不校验 CSS Module 键名拼写**：去掉每插件 `.d.css.ts` codegen 后，`tsc --noEmit` 通过环境通配声明识别 `*.module.css`；类名拼写错误转由 `stylelint` 的就近未用类名检查（`css-modules-kit/no-unused-class-names`）与测试拦截。
- **CSS Modules 1:1 就近命名约定**：静态死类名检测在 `foo.module.css` 与 `foo.tsx` 一一对应时效果最好；跨组件共享样式应沉淀进 `@prismshadow/penguin-ui` 而非散落共享 `.module.css`。
- **从 `<div>` 假表格迁回原生 `<table>` 的视觉微差**：用原生 `<table>` 替换 flex 模拟表格，会放弃按行定制的高度折展动画，换来真实的表格屏幕阅读器导航、浏览器自动列对齐以及零手写列宽样式。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **复用 PRFC-0001 而非自造前端轻量 DI**：一旦外置插件向前端贡献组件，前端就会面临与服务端完全相同的跨编译接口比对问题；直接复用 `ifaces.json` 与 `bootModules` 避免维护两套不兼容的模块系统。
- **CSS Modules + W3C `@layer plugin` 对比插件侧 Tailwind JIT**：为每个插件跑 Tailwind JIT 会把所有第三方插件锁死在 Tailwind v4，还必须在服务端 JIT 管线内嵌入 Tailwind 编译器；标准 CSS Modules 经 `lightningcss`/Vite 自动包裹 `@layer plugin`，零工具链绑定且层叠优先级确定。
- **`dist/types` 环境声明对比 `cmk` codegen**：`@css-modules-kit/codegen` 虽能给 `tsc` 提供精确键名检查，但引入根目录 codegen 配置、`.cache` 产物、`rootDirs` 映射与额外的 `gen:css-types` 步骤，对外部插件与 Skill 负担过重；在 `dist/types/` 产出 4 行 `css-modules.d.ts` 并配合 `@css-modules-kit/stylelint-plugin` 即可实现零 codegen 且仍能抓出死类名与拼写错误。
- **原生语义 HTML + 局部 CSS 对比 CSS-as-Props（`<Text weight mono truncate shrink>`）**：样式属性代理只是把 Tailwind 写成更冗长的 JSX props，并把父容器布局泄漏进文本组件；原生 HTML（`<table>`、`<th aria-sort>`、`<dl>`、`<code>`、`<strong>`、`<button>`）配合封闭角色组件与小而清的局部 CSS Modules，无障碍更真、diff 更干净、UI 库表面积更小。
- **标准社区 Linter（`stylelint`、`oxlint`）对比自研检查脚本**：手写正则/AST 脚本易漂移且重复造轮子；组合 `stylelint`（`stylelint-value-no-unknown-custom-properties`、`stylelint-declaration-strict-value`、`@css-modules-kit/stylelint-plugin`）与 `oxlint`（`jsx-a11y`、`no-restricted-imports`）零自研解析器即可覆盖 token、硬编码、隔离、死类名、无障碍与导入边界全部护栏。

## Prior art
[prior-art]: #prior-art

- **[PRFC-0001](PRFC-0001-module.zh.md)「Module」** 与 **[PRFC-0024](PRFC-0024-cli-modules.zh.md)「CLI Modules」**：在服务端与 CLI 建立了同一套两半式贡献（静态 manifest 数据 + 绑定代码）与按进程归属的边界模型。
- **[PRFC-0014](PRFC-0014-workflow.zh.md)「Workflow」**：首次通过 `/api/contributions` 将服务端槽位（`WebModule.sessionTabs`）折入 Web。
- **W3C CSS Cascading and Inheritance Level 5（`@layer`）** 与 **WAI-ARIA Authoring Practices Guide（APG）**：提供本设计采用的原生层叠隔离与语义表格/折展/地标无障碍契约。
- **CUBE CSS** 与 **Adobe Spectrum / Shopify Polaris**：印证了用语义 HTML、封闭设计系统 token 与小范围局部布局 CSS 取代无边界样式属性 API 的工程实践。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **运行时外置插件 CSS JIT 落地**：在运行时插件编译器中补齐 `.module.css` 的服务端作用域化、`@layer plugin` 包裹以及插件卸载时对应 `<style>` 标签的挂载/卸载生命周期。
- **跨浏览器命令面板默认快捷键**：`Mod+Shift+P` 在 Firefox 中可能被浏览器抢占；用户改键能力已具备，是否需要更换默认快捷键留待决策。
- **Kernel `@Use()` 依赖面膨胀的静态门禁**：针对 fat interface 与未用注入依赖的检查属于 PenguinHarness 专属规则，不在通用 CSS/TSX Linter 覆盖范围内。

## Future possibilities
[future-possibilities]: #future-possibilities

- **页面表的进一步扩展**：导航层级缩进、按页文件渲染器与服务端驱动的页面移除，沿用同一套合并与冲突规则。
- **页面之外的服务端纯数据贡献**：侧栏分区、徽标与停靠面板在无需自定义客户端代码时仅以服务端数据到达。
- **在 import map 上共享数据请求缓存上下文**：将单一宿主管理的查询缓存（如 TanStack Query 客户端上下文）与 React 一同暴露在共享 import map 上，使插件与宿主页面共享缓存失效与后台刷新。
- **存量宿主业务域渐进脱离 Tailwind**：按域逐个将内置业务与随仓插件迁到同一套 `@layer plugin` + CSS Modules + Semantic-First HTML 契约，不影响未迁移页面。

## Changes

### v1.0.0

- 初始版本：定义前端 kernel 模块树（`WebAppModule`、命名槽位、统一页面表、恢复面）、三层插件 UI 承载（随仓与运行时 import map 插件）、W3C `@layer plugin` CSS Modules 样式隔离、Semantic-First HTML 与封闭语义角色原语、零 codegen 宿主类型分发以及标准 `stylelint` / `oxlint` 机械护栏。
