# PRFC-0010 UI Modules

[English](PRFC-0010-ui-modules.md)

- Feature Name: `ui-modules`
- Start Date: 2026-10-13
- Category: PRFC-0001
- Related: [PRFC-0001](PRFC-0001-module.md), [PRFC-0003](PRFC-0003-plugin.md), [PRFC-0014](PRFC-0014-workflow.md), [PRFC-0022](PRFC-0022-rfc-invariant.md)

## Summary
[summary]: #summary

Web App 前端是一棵建立在与服务端相同模块机制之上的 **kernel module tree**（[PRFC-0001](PRFC-0001-module.md)）：同一套 `@Interface`、`@Component`、`@Module` 装饰器，同一份静态生成的 `ifaces.json` 签名表，以及同一个「在首个组件渲染之前校验整棵树」的启动纪律。内置业务域、随仓发布插件与运行时动态加载的外置插件，一律通过命名槽位与窄宿主接口面贡献 UI，而不直接引用宿主内部实现，也不破坏样式表隔离。

本 PRFC 确立十项长期不变的架构边界：

1. **首次渲染前完成启动。** 唯一的组合根导入各模块定义，在挂载 React 之前完成整棵树的装配与契约校验；启动过程不发网络请求，契约不匹配时快速失败。
2. **组合模块命名为 `WebApp`。** `WebAppModule` 掌管应用壳层布局、路由与统一页面表（`WebAppModule.pages`），消除与终端 shell、宿主 shell 以及 UI 库 `AppShell` 组件的命名冲突。
3. **业务 UI 全部经命名槽位进入，基座不 import 任何业务特性。** 登录会话 provider、全局挂载层、builtin 页面渲染器、用户事件处理器、侧栏分区/模式/徽标、停靠面板与会话标签条均作为槽位贡献接入；跨模块依赖只经 `@Interface` 跨越。
4. **编译期、服务端数据与运行时插件汇聚到同一张页面表。** 单一读取入口将服务端贡献（`GET /api/contributions`）与运行时插件页面折入同一页面表，编译期宿主路由优先，冲突项跳过。
5. **恢复面常驻组合根之外。** 命令面板、安全模式（`?safe`）与启动失败兜底根挂在路由错误边界之外，坏页面或坏模块树永远不会抹掉恢复入口。
6. **基于窄宿主面与浏览器 import map 的三层插件 UI 承载。** 随仓插件经稳定宿主面随宿主编译；运行时外置插件由服务端 JIT 编译，通过 `<script type="importmap">` 原生共享宿主运行时并经真实 kernel 启动，单个插件校验失败只隔离到 `unsatisfied` 而不影响宿主或其他插件。
7. **宿主 Peer 契约（`peerDependencies`）与大版本快速拦截。** 所有宿主单例运行时（`react`、`react-dom`、宿主面、UI 库、kernel）必须声明为 `peerDependencies`（禁止打包进 `dependencies`，也不得只写在 `devDependencies`），在 JIT 编译前对照宿主产出的 `host-peers.json` 做 semver 校验，确保 `react@19` 升级到 `react@20` 等大版本不兼容被准确拦截，并交由插件作者发版或用户本地重新编译修复。
8. **层叠隔离样式体系：推荐统一 Tailwind 工具类，同时保留可选的局部 CSS Modules。** 锁死在宿主设计 token 上的 Tailwind 工具类是**推荐规范**，但必须由宿主/服务端合并编译进**唯一一份** `@layer utilities`（严禁按插件各自编译独立 Tailwind 样式表，否则必然触发未定义层叠行为）。Tailwind **不是强制规范**：插件依然可以完全独立地编写局部 CSS Modules（`*.module.css`）或带命名空间前缀的第三方 CSS，经 `@layer plugin` 自动隔离，严格位于 Theme Pack（`@layer ui-base..ui-font`）之下，且插件侧零 CSS codegen。
9. **Semantic-First HTML、ARIA 无障碍契约与两层主题契约（语义 token + `data-slot`）。** 插件 UI 以原生语义 HTML 组合封闭语义角色组件（按领域子路径归类，拒绝 CSS-as-Props 与薄布局包装组件），将复合 WAI-ARIA APG 控件与 Esc 层栈统一交由共享 UI 库托管，适配容器响应式、国际化与用户字号/动效偏好，并经 `stylelint`、`oxlint`（`jsx-a11y`）、`axe` 与键盘遍历验证。
10. **明确的故障隔离、卸载清理、层叠与安全信任边界。** 每个运行时插件贡献均挂在独立 ErrorBoundary 内并在卸载时确定性回收资源与样式表，遵守低于恢复面的语义 `z-index` 上限，遵守宿主 CSP，不可信界面一律运行在沙箱 `iframe` 层。

## Motivation
[motivation]: #motivation

在前端模块化与样式解耦之前，Web App 积累了六类结构性债务：

- **新增页面或特性必须修改宿主基座。** 路由直接 import 各特性页面组件，侧栏在基座内按 key 查表取标题和图标，全局 provider、浮层与 SSE 事件分发点名引用具体业务模块，导致业务域无法抽离为独立插件。
- **跨特性直接互引内部文件。** 特性之间直接引用内部实现，使核心页面膨胀并形成循环依赖。
- **词汇冲突。** 组合模块原名 shell，与终端页、桌面/服务端宿主 shell 以及 UI 库 `AppShell` 撞车。
- **单体 CSS 耦合与按插件编译 Tailwind 的未定义行为（UB）。** 即使插件 JS 已通过 import map 实现运行时模块化，样式仍绑定在宿主写死 `@source` glob 的单体样式表上；反之，如果简单地为每个插件各自编译一份独立 Tailwind 样式表并注入 `<style>` 或 `@layer plugin`，在 W3C CSS Cascade 规则下会直接触发未定义行为（跨插件/宿主简写反压长写、异步加载顺序竞态、`[data-plugin]` 作用域打断 Portal、以及 `:root` 主题变量漂移）。
- **缺少宿主大版本 ABI 拦截门禁。** 把 `react` 仅放在 `devDependencies` 而不做运行时 peer 校验，会导致宿主跨大版本升级（如 `react@19` 升 `react@20`）时，旧插件要么静默带病运行并在冷门路径崩溃，要么直接撞上晦涩的 `@types/react` 编译报错，缺少清晰的拦截与修复指引。
- **插件开发与 AI Skill 分发成本过高。** 自研样式检查脚本、每插件 `.d.ts` codegen、失控膨胀的组件级 CSS 变量 API 或 JSX 样式属性代理会拖慢人类和 AI 编写代码，使插件规范与 Skill 难以独立分发。

将 [PRFC-0001](PRFC-0001-module.md) 一致延伸到前端模块树、宿主 Peer ABI 契约与 UI 样式契约，使插件可以把服务端逻辑与前端界面作为同一个可独立校验、独立分发的单元交付。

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

插件前端一律站在同一套窄宿主面（`@prismshadow/penguin-web-plugin`）之后，支持三种承载形态：

1. **随仓插件**：导出 `./web` 入口随宿主一并编译并挂入组合根，仅允许 import 宿主面、共享 UI 库、React 与 `@prismshadow/penguin-core/kernel`。
2. **运行时外置插件（同树挂载）**：由服务端 JIT 按需编译并在插件 manifest 中声明。浏览器通过 `<script type="importmap">` 原生解析共享宿主单例（`react`、`react-dom`、`@prismshadow/penguin-ui` / `@prismshadow/penguin-kit`、`@prismshadow/penguin-core/kernel`、`@prismshadow/penguin-web-plugin`），再经真实 kernel 对接宿主 `WebAppModule` 桥接模块启动插件。任何未通过 peer 版本校验、JIT 编译或 kernel 校验的插件都会被隔离记入 `unsatisfied`，不波及宿主或其他合法插件。
3. **沙箱 `iframe` 页面**：承载需要完整文档/执行域隔离、使用非 React 前端框架或需要跨宿主大版本长期冻结的插件。

复杂无头交互组件引擎（如 Base UI 或 ARIA 交互原语）始终封装在共享 UI 库内部，不直接暴露到共享 import map，使宿主可以独立演进或替换底层交互引擎而不破坏插件。

### 宿主 Peer 契约与 React 大版本生命周期

所有同树挂载的 Web UI 插件通过 `<script type="importmap">` 共享宿主的同一棵 React Fiber 树、Hooks 调度器与 Context。同一棵树内不可能同时运行两个 React 大版本，因此：

- **`react`（以及所有 import map 宿主单例）必须声明在 `peerDependencies`**：插件禁止将 `react` 写入 `dependencies` 或 `bundledDependencies`，也不得只在 `devDependencies` 中声明（发包后 `devDependencies` 无法表达运行时兼容契约）。
- **宿主提供的 peer 不触发 `npm install`**：插件安装器的依赖分类逻辑必须对宿主 import map 提供的 peer 做白名单豁免，既保持零 npm 的 `direct-install` 秒装路径，也防止 npm 7+ 往插件目录重复下载第二份 React。
- **可选的 `tailwindcss` peer**：选用 Tailwind 工具类的插件在 `peerDependencies` 中声明 `"tailwindcss": "^4.0.0"`（使未来 Tailwind 大版本升级也能对称拦截）；纯用 CSS Modules + 语义 `--ui-*` token 的插件不声明 `tailwindcss`，对 Tailwind 大版本升级零影响。
- **`react@19` 升级到 `react@20`（及其他宿主大版本升级）的三道拦截与修复闭环**：
  1. **编译前 semver 拦截闸门**：宿主构建时在分发目录产出 `host-peers.json`，记录 import map 实际提供的精确版本。在 JIT 编译之前（以及安装、选版、`vet` 阶段），宿主先校验插件 `peerDependencies` 是否满足 `host-peers.json`。声明 `react@^19.0.0` 的插件在 `react@20.0.0` 宿主上会被**立即拦截**进 `unsatisfied`，给出明确的结构化诊断（`Peer dependency mismatch: plugin requires react@^19.0.0, host provides react@20.0.0`），绝不静默带病运行，也不会把用户直接抛进一屏晦涩的 `@types/react` 类型报错。
  2. **JIT TypeScript 编译闸门**：当插件 `peerDependencies` 更新至匹配宿主的范围后，服务端 JIT 会拿宿主分发的 `dist/types/`（如 `@types/react@20`）重新编译插件源码，在浏览器执行前以精确的文件和行号捕获已移除 API 与类型变更。
  3. **两条修复路径**：要么由**插件作者发布兼容新版本**（市场选版器可根据 `host-peers.json` 自动挑出兼容版），要么由**用户或本地 AI Agent 更新插件的 `peerDependencies`、修正不兼容代码并触发本地重新编译**——全程无需重编宿主。
- **收敛升级爆炸半径**：插件应将业务逻辑抽离到零 React 依赖的纯 TS 模块（MVVM 分层），并通过 `oxlint` 提前禁掉已弃用的 React API（如禁用 `forwardRef`，统一使用 `ref` prop）。

### 层叠隔离样式体系：推荐统一 Tailwind + 可选局部 CSS Modules

样式归属由 W3C CSS Cascade Layers 按唯一规范顺序强制约束，该声明必须在任何插件或工具类规则之前生效：

```css
@layer theme, base, components, plugin, utilities, ui-base, ui-theme, ui-accent, ui-font;
```

- **宿主样式表拆分（静态壳表 + 唯一动态工具表）**：
  - **`app-shell.css`（静表，永不随插件重编）**：包含规范层序声明、`@layer theme`（锁死在语义设计 token 上，禁用默认原始色板，使 `bg-red-500` 这类硬编码色无法生成）、`@layer base`（preflight）、`@layer components`（共享 UI 库基础样式表）与 `@layer ui-base..ui-font`（Theme Pack 及用户偏好）。
  - **`utilities.css`（宿主统一管理的唯一 `@layer utilities`）**：使用宿主锁定的 `@theme` 与 `@custom-variant` 前导，对**并集** `candidates(host) ∪ candidates(所有已启用运行时插件)` 做**单次确定性编译**。当已启用的运行时插件没有引入宿主之外的新类名时，直接复用构建期静态表，服务端零开销；仅当出现新类名时，服务端编译出一份按候选集 hash 缓存的合并表，浏览器在 `onload` 后原子替换 `<link id="penguin-tw-utilities">`（零 FOUC）。
- **Tailwind 工具类是推荐规范，而非强制规范**：
  - 采用锁死在宿主 token 上的 Tailwind 工具类，能让宿主、共享组件库与插件保持统一写法，显著提升人类和 AI 一次写对的概率。
  - **严禁按插件各自编译独立 Tailwind 样式表**：将单个插件的 Tailwind 产物各自输出到独立 `<style>`（无论放在 `@layer utilities` 还是 `@layer plugin`）都会破坏 Tailwind 的全局简写/长写全序，导致跨插件/宿主反向覆盖与异步加载竞态 UB。
- **`@layer plugin` 独立承载局部 CSS Modules 与带前缀第三方 CSS**：
  - 不愿绑定 Tailwind，或需要复杂 grid、`@keyframes`、伪元素以及第三方组件样式（如 `xterm.js`、`CodeMirror`、`KaTeX`）的插件，完全可以独立编写局部 CSS Modules（`*.module.css`）或带命名空间前缀的 CSS。
  - 宿主打包器与服务端 JIT 均会对 `*.module.css` 做类名哈希化（选择器集合两两不交且兼容 Portal），前置规范层序声明并包裹进 `@layer plugin`。
  - 由于 `components < plugin < utilities < ui-base..ui-font`，`@layer plugin` 里的局部 CSS Modules 既能覆盖共享组件默认样式，在同元素与 utility 混用时又能被元素级 utility 自然微调，插件间零串扰，且永远让位于顶层 Theme Pack。

### Semantic-First HTML、共享 UI 边界与两层主题契约

- **原生语义 HTML 承载文档与交互语义**：`<table>`、`<thead>`、`<th scope="col" aria-sort>`、`<tbody>`、`<tfoot>`、`<dl>`/`<dt>`/`<dd>`、`<code>`、`<strong>` 与原生 `<button>`。
- **禁止 CSS-as-Props 与薄布局包装组件**：共享 UI 组件只暴露封闭语义角色与无障碍契约，不把任意 CSS 属性（`weight`、`mono`、`tabular`、`truncate`、`shrink`）挂成 React props，也不额外造 `Stack`/`Inline`/`VisuallyHidden` 这类薄布局组件——布局直接写 Tailwind 工具类（`flex gap-2`、`sr-only`）或就近 `*.module.css`。
- **共享 UI 库收录标准**：反复出现的交互模式，或具备业界通用命名（如 shadcn/ui、AI SDK Elements——工具调用卡片、审批、计划、模型选择器、上下文用量）的领域组件，进入共享 UI 库并放在独立领域子路径（如 `/chat`）下，与基础原语隔离，避免每个插件各造一套交互不一的轮子。真正只属于单一页面的定制排版则留在各自业务域或插件内。
- **两层主题契约（少量语义 token + 稳定 `data-slot`）**：
  - **第一层（语义 token）**：少量聚焦于颜色、圆角、字体、阴影与间距密度基数的语义 CSS 变量，不再膨胀大量组件级尺寸变量（如 `--ui-badge-pad-md`）。
  - **第二层（`@layer ui-theme` 中的 `data-slot` 钩子）**：共享组件库每个部件暴露命名一致、长期稳定的 `data-slot` 属性，供 `doodle`、`geek` 等风格化 Theme Pack 在 `@layer ui-theme` 中按需重塑外观。`data-slot` 名称作为公开主题契约受测试保护。

### 无障碍（ARIA）、容器响应式与国际化

- **ARIA 第一原则（原生语义优先，ARIA 只补状态）**：插件优先使用原生交互与结构 HTML（`<button>`、`<a href>`、`<table>` / `<th scope="col">` / `<caption>`、`<dl>`、`<nav>`、`<section aria-labelledby>`），禁止 `<div role="button">` 或 `<div role="table">`；ARIA 仅用于表达 HTML 无原生属性的动态状态与可访问名称：`aria-sort`（排序列）、`aria-expanded` / `aria-controls`（折展与树形行）、`aria-pressed`（切换按钮）、`aria-current="page"`（当前导航项）、`aria-busy` / `aria-live="polite"`（异步状态与播报），以及纯图标按钮的 `aria-label` 或 `sr-only` 文本。
- **复合 WAI-ARIA APG 控件归属共享 UI 库**：插件不得自行手写对话框、气泡、下拉/右键菜单、标签页、组合框或提示框的焦点陷阱（focus trap）、焦点返回、roving `tabindex`、`aria-activedescendant`、Esc 层栈或背景 `inert` 管理；所有复合交互控件一律由共享 UI 库（内部基于 Base UI）统一提供。
- **Landmark、标题层级与键盘连续性**：宿主 `WebApp` 拥有顶层 `<header>`、`<nav>` 与 `<main>` 地标。插件页渲染在 `<main>` 内部（禁止嵌套第二个 `<main>`），标题层级经 `PageHeader` 从 `<h1>` 起步且不跳级，保留清晰的 `:focus-visible` 焦点环（禁止在未提供 token 焦点样式时去掉 outline），并保证全程可纯键盘操作。
- **两级无障碍机械验收**：静态层由 `oxlint`（`jsx-a11y`）在 lint 阶段拦截无效 ARIA 属性、缺少可访问名称与非语义点击事件；运行时由自动化 `axe` 扫描与纯键盘遍历覆盖明暗主题和桌面/移动双视口。
- **容器驱动响应式、滚动自闭与用户偏好**：同一个插件界面可能渲染在桌面整页（`1440px`）、分屏 Workbench、Dock 面板或移动端窄屏（`390px`）。布局须通过内生 flex/grid 折行与 `@container` 查询适配，不使用视口宽高 `@media (min-/max-width)` 断点；内容在自身 `PageFrame` 容器内滚动，不得导致外层文档出现滚动条；字号与间距使用 `rem` 与设计 token 以继承用户的根字号设置（`xs`–`xl`），并遵守 `prefers-reduced-motion` / `data-motion="reduced"` 与 `forced-colors`。
- **国际化（i18n）**：插件从宿主面（`@prismshadow/penguin-web-plugin`）读取当前语言，不得私自做语言开关或直接读 `navigator.language`。共享组件文案由宿主统一 provider 提供；插件自有文案放在插件内部词典（至少保留英文兜底），数字与日期使用 `Intl.NumberFormat` / `Intl.DateTimeFormat`，方向敏感间距优先使用逻辑 CSS 属性（`padding-inline`、`margin-inline`、`ps-*`/`pe-*`）。

### 层叠次序、故障隔离、生命周期清理与安全信任边界

- **`z-index` 层叠与 Esc 层栈纪律**：插件禁止硬编码任意数字 `z-index`（如 `z-index: 9999`），浮层层级只允许使用宿主语义层阶（`--layer-*` / `z-<layer>`），且严格低于恢复面（命令面板、安全模式横幅）与全局通知层。可关闭浮层统一接入共享 UI 库的 Portal 与 Esc 层栈，禁止注册原始 `window` 的 `Escape` 监听造成跨插件误关。
- **按插件独立的 ErrorBoundary 与确定性卸载清理**：每一个运行时插件贡献（页面、停靠面板、侧栏分区或全局层）均包裹在独立 ErrorBoundary 内，单个插件渲染崩溃只在局部降级展示恢复操作，绝不拖垮宿主壳层或相邻插件。禁用、卸载或销毁插件时，必须确定性回收定时器、`AbortController` 请求、事件流订阅、DOM 监听以及该插件动态挂载的 `@layer plugin` `<link>` 样式表。
- **CSP 合规与同树 vs. `iframe` 安全信任模型**：通过 `importmap` 同树挂载的插件与宿主共享同一源与 JS 执行域——它们属于**受信任的已安装代码**，并非安全沙箱，但仍必须遵守宿主 CSP（禁止 `eval`/`new Function`、禁止未清洗 HTML 注入、禁止外链 CDN 脚本或字体、禁止直接读写宿主私有 `penguin.*` `localStorage` 键，插件持久化须走插件作用域存储或服务端 API）。任何不可信第三方 UI 或异构框架应用都必须运行在带显式 `postMessage` 通道的**沙箱 `iframe`** 层。

### 零 codegen 类型分发与标准机械护栏

为保证插件包与 AI 编写 Skill 极简、可独立分发：

- **零插件侧 CSS codegen**：插件开发不要求运行 `.d.ts` 生成器（`cmk`）、不维护 `.cache/` 目录、也不要求改动 `tsconfig` 的 `rootDirs`。环境声明 `declare module "*.module.css"` 直接产出到分发给外部插件的宿主类型包（`dist/types/`）中，仓内插件通过公共配置继承，绝不在包源码目录 `src/` 中放散落的 `.d.ts`。
- **用成熟社区 Linter 替代自研脚本**：
  - **CSS Modules（`stylelint`）**：对照 UI 库 token 样式表校验每个 `var(--*)` 是否存在；强制颜色、过渡时长与 `z-index` 使用设计 token；依托就近同名组件静态检测死类名与类名拼写错误；禁止 `!important`、`:global()`、手写 `@layer`、`@import`、裸全局标签/通配/ID 选择器以及视口宽高 `@media` 断点（同时放行 `prefers-reduced-motion`、`forced-colors` 等无障碍媒体查询）。
  - **TSX（`oxlint`）**：启用内置 `jsx-a11y` 语义与 ARIA 校验，提前禁掉已弃用的 React API（如 `forwardRef`）以压低大版本升级成本，并配合 `no-restricted-imports` 禁止插件导入 UI 内部私有路径、未暴露的无头交互引擎或直接引入 Tailwind CSS 入口。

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

### 运行时插件编译、Peer 校验与样式生命周期

- 宿主构建一并产出：
  - 共享运行时 ESM chunk 与 `<script type="importmap">`；
  - `host-peers.json`，记录每个 import map 单例（以及启用时的宿主 Tailwind）的精确版本；
  - 物化的 `dist/types/` 目录，内含 `@prismshadow/penguin-core/kernel`、共享 UI 库、React 及 `@prismshadow/penguin-web-plugin` 的声明（包括在分发 `dist/index.d.ts` 中引用的 `css-modules.d.ts`）；
  - `tw-prelude.css`（自包含的锁定 `@theme`、`@custom-variant` 与自定义 `@utility` 声明）与 `tw-candidates.json`（宿主已编译的 utility 候选集）。
- 在对任何运行时插件的 `browser` 入口执行 JIT 编译前，服务端先对照 `host-peers.json` 校验其全部 `peerDependencies` 区间。任一不匹配即跳过编译，并在 `unsatisfied` 中记录插件要求版本与宿主实际版本。
- 在 JIT 编译期间（已针对插件前端源码图建立 `ts.Program`）：
  - 从插件前端源码提取候选 token，按内容 hash 产出 `tw-candidates.json`。
  - 若并集 `candidates(host) ∪ candidates(已启用插件)` 含有超出 `candidates(host)` 的工具类，服务端调用纯 JS Tailwind v4 `compile(tw-prelude.css).build(union)` 做单次缓存编译，并在 `/assets/modules.json` 返回 `utilitiesUrl`（`/assets/modules/_tw/<union-hash>.css`，`immutable`）。浏览器加载新表并在 `onload` 完成后原子替换 `<link id="penguin-tw-utilities">`。
  - 插件导入的 `*.module.css` 编译为哈希化并包裹进 `@layer plugin`（带规范层序前导）的 `.css` 文件以及 ESM 键名映射模块（`*.module.css.js`），随插件激活挂载、卸载摘除。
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

### 宿主单例必须声明为 Peer 依赖，大版本不匹配在加载前拦截

> 所有同树挂载的 Web UI 插件都必须在 `peerDependencies` 中声明宿主 import map 提供的单例依赖（`react`、`react-dom`、宿主面、UI 库、kernel），且宿主必须在 JIT 编译与浏览器加载之前对照 `host-peers.json` 将任何 semver 不匹配项拦截进 `unsatisfied`。

若允许插件自行打包 React 或省略 `peerDependencies`，宿主跨大版本升级（如 `react@19` 到 `react@20`）会引发双实例崩溃或静默 ABI 破坏，把真正原因掩盖在晦涩的类型或运行时报错后面，无法清晰引导作者或用户更新并重编。

### Theme Pack 永远高于插件样式与工具类

> 每一份插件 CSS Module 都必须在 `@layer plugin` 内生效，所有 Tailwind 工具类都必须在宿主统一管理的单一 `@layer utilities` 内生效，两者均严格低于 `@layer ui-base`、`@layer ui-theme`、`@layer ui-accent` 与 `@layer ui-font`，且规范层序声明必须在任何规则打开之前生效。

若插件样式脱离层包裹或在规范层序声明之前打开 `@layer plugin`，插件样式要么会被 preflight 重置清空，要么会反压用户主题与无障碍偏好。

### 禁止按插件独立编译 Tailwind；Tailwind 对插件非强制

> `@layer utilities` 中的工具类永远由宿主与所有已启用插件候选集的并集按宿主锁定 `@theme` 单次合并编译产出；严禁为单个插件输出独立 Tailwind 样式表，同时插件可以完全不使用 Tailwind，独立在 `@layer plugin` 中编写局部 CSS Modules。

按插件各自编译 Tailwind 样式表会破坏 Tailwind 全局简写/长写全序，导致跨插件/宿主反向覆盖、异步加载竞态、Portal 失效与主题变量漂移；将 Tailwind 定为推荐而非强制，则保留了纯 CSS Modules 与第三方带前缀 CSS 的零耦合独立路径。

### UI 原语只暴露封闭语义角色与稳定 `data-slot` 钩子

> 共享 UI 组件只暴露封闭语义变体、无障碍契约与稳定的 `data-slot` 主题钩子，不暴露 CSS-as-Props 属性代理（`weight`、`mono`、`tabular`、`truncate`、`shrink`）、薄布局包装组件（`Stack`、`Inline`）或单页面专属定制排版。

将叶子组件做成样式属性代理或堆砌大量组件级 CSS 变量，会让 UI 与主题契约失控膨胀，并降低视觉一致性与 AI 一次写对率。

### 原生语义优先；复合 ARIA 与 Esc 层栈归属共享 UI 库

> 插件在 `WebApp` 唯一的 `<main>` 地标内编写原生语义 HTML 与状态型 ARIA 属性，将全部复合 WAI-ARIA APG 控件、Portal 与 Esc 层栈委托给共享 UI 库，并在语义 `z-index` 标尺上严格低于恢复面。

手搓 `<div role="button">`、私造焦点陷阱、挂原始 `window` Esc 监听或写死 `z-index: 9999`，会破坏读屏器导航、造成跨插件浮层互撞，甚至遮挡或劫持恢复面。

### 插件故障与生命周期严格隔离；不可信界面运行在沙箱 iframe

> 每一个运行时插件 UI 贡献都必须挂载在独立 ErrorBoundary 之后并在卸载时确定性回收资源与样式表，遵守宿主 CSP 与插件作用域存储边界；需要不可信执行隔离的界面必须使用沙箱 `iframe` 承载。

缺少按插件独立的渲染错误边界与卸载清理会让单个坏插件白屏整个应用或泄漏后台轮询与残留 CSS；而将同树 `importmap` 插件误当成安全沙箱则会制造虚假的隔离假设。

## Drawbacks
[drawbacks]: #drawbacks

- **入口包固定体积**：前端入口引入 kernel 与校验依赖带来约 55 kB（gzip）的不可 tree-shake 固定开销，以此换取首次渲染前的整树契约校验。
- **使用 Tailwind 工具类的插件耦合宿主 Tailwind 大版本**：采用推荐 Tailwind 工具类的插件会耦合到宿主当前的 Tailwind 大版本与锁定 `@theme` token 词汇表（与通过 import map 共享 `react` 同构）。需要彻底脱离 Tailwind 大版本升级影响的插件可选用 `@layer plugin` CSS Modules 与 `--ui-*` token。
- **新类名触发服务端合并重编**：当安装或启用的运行时插件引入了宿主未使用的工具类时，服务端需跑一次纯 JS Tailwind 合并编译（数十毫秒，按候选集 hash 缓存）并替换 `<link id="penguin-tw-utilities">`。
- **`tsc` 命令行不校验 CSS Module 键名拼写**：去掉每插件 `.d.css.ts` codegen 后，`tsc --noEmit` 通过环境通配声明识别 `*.module.css`；类名拼写错误转由 `stylelint` 的就近未用类名检查（`css-modules-kit/no-unused-class-names`）与测试拦截。
- **`data-slot` 名称成为公开稳定性负担**：将风格化主题从组件级 CSS 变量迁到 `data-slot` 选择器后，`data-slot` 属性名即成为受版本约束的公开 API，必须有测试防误改。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **复用 PRFC-0001 而非自造前端轻量 DI**：一旦外置插件向前端贡献组件，前端就会面临与服务端完全相同的跨编译接口比对问题；直接复用 `ifaces.json` 与 `bootModules` 避免维护两套不兼容的模块系统。
- **宿主单次合并 `@layer utilities` + 可选 `@layer plugin` CSS Modules 对比按插件独立编译 Tailwind**：经真实 `tailwindcss@4.3.2` + Headless Chromium 实测验证，按插件各自编出独立 Tailwind 样式表（哪怕包进 `@layer plugin`）仍会破坏简写/长写顺序（`.p-4` 反压 `.px-3`）、触发异步加载竞态、在加 `[data-plugin]` 作用域时打断 Portal 并导致主题间距漂移。由服务端单次纯 JS 合并编译（241 KB、零 `@tailwindcss/oxide` 原生绑定）既保住了宿主/组件库/插件统一写法对 AI 的友好度，又从数学上消灭 UB，同时通过 `@layer plugin` 为 CSS Modules 保留了完全独立的非 Tailwind 通道。
- **强制 `peerDependencies` + `host-peers.json` 门禁对比放任 `devDependencies` 加载**：在 `react@19` 升 `react@20` 等大版本升级时，仅靠后续 `tsc` 或运行时报错既容易放过隐蔽故障又难以定位根因；强制 `peerDependencies` 并做编译前 semver 拦截（同时把宿主提供的 peer 从 `npm install` 判定中豁免），让大版本不兼容明确、安全、可操作。
- **两层主题契约（语义 token + `data-slot`）对比组件级 CSS 变量**：为每个组件枚举 `--ui-<component>-<part>-<size>` 变量会导致契约组合爆炸，且依然无法表达结构性主题改造（如手绘边框或异形轮廓）；少量语义 token 搭配 `@layer ui-theme` 中的稳定 `data-slot` 选择器让主题作者和 AI 只需掌握一条统一规则。
- **按业界通用模式与领域子路径收录（`/chat`）对比严格多调用方准入**：若在第二个调用方出现前拒绝收录业界通用交互模式（工具调用卡片、审批、模型选择器等），每个后续插件都会各写一套样式交互不一的副本；按领域子路径隔离收纳既保持基础原语精简，又避免生态碎片化。
- **标准社区 Linter（`stylelint`、`oxlint`）对比自研检查脚本**：手写正则/AST 脚本易漂移且重复造轮子；组合 `stylelint` 与 `oxlint` 零自研解析器即可覆盖 token、硬编码、隔离、死类名、无障碍、废弃 API 与导入边界全部护栏。

## Prior art
[prior-art]: #prior-art

- **[PRFC-0001](PRFC-0001-module.zh.md)「Module」** 与 **[PRFC-0024](PRFC-0024-cli-modules.zh.md)「CLI Modules」**：在服务端与 CLI 建立了同一套两半式贡献（静态 manifest 数据 + 绑定代码）与按进程归属的边界模型。
- **[PRFC-0014](PRFC-0014-workflow.zh.md)「Workflow」**：首次通过 `/api/contributions` 将服务端槽位（`WebModule.sessionTabs`）折入 Web。
- **W3C CSS Cascading and Inheritance Level 5（`@layer`）** 与 **WAI-ARIA Authoring Practices Guide（APG）**：提供本设计采用的原生层叠隔离与语义表格/折展/地标无障碍契约。
- **shadcn/ui（Base UI + `data-slot`）** 与 **AI SDK Elements**：确立了业界通用且被 AI 高度熟悉的组件解剖结构、领域子路径划分与 `data-slot` 主题定制约定。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **开发态（`vite dev`）与运行时插件的候选集同步**：生产态的 `tw-candidates.json` 与 `tw-prelude.css` 由宿主构建产出；本地 `vite dev` 联调运行时插件时的零漂移中间件方案待定。
- **运行时插件 `.module.css` JIT、统一 utility 重编与 `host-peers.json` 门禁落地**：在运行时插件编译器与安装器中补齐 `.module.css` 作用域化与 `@layer plugin` 生命周期、纯 JS 并集 utility 编译以及编译前 `peerDependencies` 拦截。
- **跨浏览器命令面板默认快捷键**：`Mod+Shift+P` 在 Firefox 中可能被浏览器抢占；用户改键能力已具备，是否需要更换默认快捷键留待决策。
- **Kernel `@Use()` 依赖面膨胀的静态门禁**：针对 fat interface 与未用注入依赖的检查属于 PenguinHarness 专属规则，不在通用 CSS/TSX Linter 覆盖范围内。

## Future possibilities
[future-possibilities]: #future-possibilities

- **页面表的进一步扩展**：导航层级缩进、按页文件渲染器与服务端驱动的页面移除，沿用同一套合并与冲突规则。
- **页面之外的服务端纯数据贡献**：侧栏分区、徽标与停靠面板在无需自定义客户端代码时仅以服务端数据到达。
- **在 import map 上共享数据请求缓存上下文**：将单一宿主管理的查询缓存（如 TanStack Query 客户端上下文）与 React 一同暴露在共享 import map 上——同样纳入 `peerDependencies` / `host-peers.json` 契约——使插件与宿主页面共享缓存失效与后台刷新。
- **宿主大版本升级后的 Agent 辅助一键重编**：利用 `unsatisfied` 中的结构化 peer 不匹配诊断与 JIT `tsc` 报错，由本地编码 Agent 一步引导升级 `peerDependencies`、迁移废弃的 React/Tailwind 用法并重新编译用户本地源码插件。

## Changes

### v1.0.0

- 初始版本：定义前端 kernel 模块树（`WebAppModule`、命名槽位、统一页面表、恢复面）、三层插件 UI 承载（随仓、运行时 import map 与沙箱 iframe）、`react` 等宿主单例的强制 `peerDependencies` 与 `host-peers.json` 大版本拦截及重编修复闭环、层叠隔离样式体系（推荐宿主单次合并 `@layer utilities` Tailwind 与可选的 `@layer plugin` 局部 CSS Modules，严禁按插件独立编译 Tailwind）、Semantic-First HTML 与 ARIA 无障碍/容器响应式/国际化及两层 `tokens` + `data-slot` 主题契约、层叠/ErrorBoundary/卸载清理/CSP 安全信任边界、零 codegen 宿主类型分发以及标准 `stylelint` / `oxlint` 机械护栏。
