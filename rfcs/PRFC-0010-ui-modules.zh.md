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

1. **首次渲染前完成启动。** 唯一的组合根导入各模块定义，在挂载 UI 运行时之前完成整棵树的装配与契约校验；启动过程不发网络请求，契约不匹配时快速失败。
2. **组合模块命名为 `WebApp`。** `WebAppModule` 掌管应用壳层布局、路由与统一页面表（`WebAppModule.pages`），消除与终端 shell、宿主 shell 以及 UI 布局原语的命名冲突。
3. **业务 UI 全部经命名槽位进入，基座不 import 任何业务特性。** 登录会话 provider、全局挂载层、builtin 页面渲染器、用户事件处理器、侧栏分区/模式/徽标、停靠面板与会话标签条均作为槽位贡献接入；跨模块依赖只经 `@Interface` 跨越。
4. **编译期、服务端数据与运行时插件汇聚到同一张页面表。** 单一读取入口将服务端贡献（`GET /api/contributions`）与运行时插件页面折入同一页面表，编译期宿主路由优先，冲突项跳过。
5. **恢复面常驻组合根之外。** 命令面板、安全模式（`?safe`）与启动失败兜底根挂在路由错误边界之外，坏页面或坏模块树永远不会抹掉恢复入口。
6. **基于窄宿主面与浏览器 import map 的三层插件 UI 承载。** 随仓插件经窄宿主面随宿主编译；运行时外置插件按需编译，通过浏览器 import map 原生共享宿主运行时并经真实模块内核启动，单个插件校验失败只隔离到 `unsatisfied`；不可信或异构框架界面运行在沙箱 `iframe` 页面中。
7. **宿主 Peer 契约（`peerDependencies`）与大版本快速拦截。** 所有宿主单例运行时（UI 框架运行时、宿主面、共享 UI 库、模块内核）必须声明为 `peerDependencies`（禁止打包进 `dependencies`，也不得只写在开发依赖中），在 JIT 编译前对照宿主发布的 peer 版本清单做 semver 校验，确保 `react@19` 升级到 `react@20` 等大版本不兼容被准确拦截，并交由插件作者发版或用户本地重新编译修复。
8. **层叠隔离样式体系：推荐统一 Tailwind 工具类，同时保留可选的局部 CSS Modules。** 锁死在宿主设计 token 上的 Tailwind 工具类是**推荐规范**，但必须由宿主/服务端合并编译进**唯一一份** `@layer utilities`（严禁按插件各自编译独立 Tailwind 样式表，否则必然触发未定义层叠行为）。Tailwind **不是强制规范**：插件依然可以完全独立地编写局部 CSS Modules 或带命名空间前缀的第三方 CSS，经 `@layer plugin` 自动隔离，严格位于 Theme Pack（`@layer ui-base..ui-font`）之下，且插件侧零 CSS 类型 codegen。
9. **Semantic-First HTML、ARIA 无障碍契约与两层主题契约（语义 token + `data-slot`）。** 插件 UI 以原生语义 HTML 组合封闭语义角色组件（按领域子路径归类，拒绝 CSS-as-Props 与薄布局包装组件），将复合 WAI-ARIA APG 控件与 Esc 层栈统一交由共享 UI 库托管，适配容器响应式、国际化与用户字号/动效偏好，并经静态与运行时机械无障碍门禁验证。
10. **明确的故障隔离、卸载清理、层叠与安全信任边界。** 每个运行时插件贡献均挂在独立错误边界内并在卸载时确定性回收资源与样式表，遵守低于恢复面的语义 `z-index` 上限，遵守宿主 CSP，不可信界面一律运行在沙箱 `iframe` 层。

## Motivation
[motivation]: #motivation

在前端模块化与样式解耦之前，Web App 积累了六类结构性债务：

- **新增页面或特性必须修改宿主基座。** 路由直接 import 各特性页面组件，侧栏在基座内按 key 查表取标题和图标，全局 provider、浮层与服务端事件分发点名引用具体业务模块，导致业务域无法抽离为独立插件。
- **跨特性直接互引内部文件。** 特性之间直接引用内部实现，使核心页面膨胀并形成循环依赖。
- **词汇冲突。** 组合模块原名 shell，与终端页、桌面/服务端宿主 shell 以及 UI 布局原语撞车。
- **单体 CSS 耦合与按插件编译 Tailwind 的未定义行为（UB）。** 即使插件 JS 已通过 import map 实现运行时模块化，样式仍绑定在宿主写死静态源码 glob 的单体样式表上；反之，如果简单地为每个插件各自编译一份独立 Tailwind 样式表并注入 `<style>` 或 `@layer plugin`，在 W3C CSS Cascade 规则下会直接触发未定义行为（跨插件/宿主简写反压长写、异步加载顺序竞态、祖先作用域打断 Portal、以及根主题变量漂移）。
- **缺少宿主大版本 ABI 拦截门禁。** 把 `react` 仅放在开发依赖而不做运行时 peer 校验，会导致宿主跨大版本升级（如 `react@19` 升 `react@20`）时，旧插件要么静默带病运行并在冷门路径崩溃，要么直接撞上晦涩的类型编译报错，缺少清晰的拦截与修复指引。
- **插件开发与 AI Skill 分发成本过高。** 自研样式检查脚本、每插件 CSS 类型 codegen、失控膨胀的组件级 CSS 变量 API 或 JSX 样式属性代理会拖慢人类和 AI 编写代码，使插件规范与 Skill 难以独立分发。

将 [PRFC-0001](PRFC-0001-module.md) 一致延伸到前端模块树、宿主 Peer ABI 契约与 UI 样式契约，使插件可以把服务端逻辑与前端界面作为同一个可独立校验、独立分发的单元交付。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 组合根与命名槽位

唯一的组合根列出 `WebAppModule`、各业务域前端模块及随仓插件前端模块。启动时对照生成的 `ifaces.json` 校验所有 `@Use` 依赖与槽位贡献，全部通过后才挂载 UI 运行时。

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

插件前端一律站在同一套窄**宿主面**之后，支持三种承载形态：

1. **随仓插件**：导出前端入口随宿主一并编译并挂入组合根，仅允许 import 宿主面、共享 UI 库、UI 框架运行时（`react`）与 `@prismshadow/penguin-core/kernel`。
2. **运行时外置插件（同树挂载）**：由服务端 JIT 按需编译并在运行时模块清单中声明。浏览器通过 `<script type="importmap">` 原生解析共享宿主单例（UI 框架运行时、共享 UI 库、`@prismshadow/penguin-core/kernel` 与宿主面），再经真实内核对接宿主 `WebAppModule` 桥接模块启动插件。任何未通过 peer 版本校验、JIT 编译或内核校验的插件都会被隔离记入 `unsatisfied`，不波及宿主或其他合法插件。
3. **沙箱 `iframe` 页面**：承载需要完整文档/执行域隔离、使用非 React 前端框架或需要跨宿主大版本长期冻结的插件。

复杂无头交互组件引擎（如 ARIA 交互原语）始终封装在共享 UI 库内部，不直接暴露到共享 import map，使宿主可以独立演进或替换底层交互引擎而不破坏插件。

### 宿主 Peer 契约与 React 大版本生命周期

所有同树挂载的 Web UI 插件通过浏览器 import map 共享宿主的同一棵 React Fiber 树、Hooks 调度器与 Context。同一棵树内不可能同时运行两个 React 大版本，因此：

- **`react`（以及所有 import map 宿主单例）必须声明在 `peerDependencies`**：插件禁止将 `react` 写入 `dependencies` 或 `bundledDependencies`，也不得省略 `peerDependencies`（仅写在开发依赖中会让已发布包失去运行时兼容契约）。
- **宿主提供的 peer 不触发包管理器下载**：插件安装器的依赖分类逻辑必须对宿主 import map 提供的 peer 做白名单豁免，既保持高速直装路径，也防止包管理器往插件目录重复下载第二份 React。
- **可选的 Tailwind peer**：选用 Tailwind 工具类的插件在 `peerDependencies` 中声明 `tailwindcss`（使未来 Tailwind 大版本升级也能对称拦截）；纯用 CSS Modules 与语义设计 token 的插件不声明 `tailwindcss`，对 Tailwind 大版本升级零影响。
- **`react@19` 升级到 `react@20`（及其他宿主大版本升级）的三道拦截与修复闭环**：
  1. **编译前 semver 拦截闸门**：宿主构建时产出 peer 版本清单，记录 import map 实际提供的精确版本。在 JIT 编译之前（以及安装、选版与静态审查阶段），宿主先校验插件 `peerDependencies` 是否满足该清单。声明 `react@^19.0.0` 的插件在 `react@20.0.0` 宿主上会被**立即拦截**进 `unsatisfied`，给出明确的结构化诊断（标明插件要求版本与宿主实际版本），绝不静默带病运行，也不会把用户直接抛进一屏晦涩的类型报错。
  2. **JIT 类型检查闸门**：当插件 `peerDependencies` 更新至匹配宿主的范围后，服务端 JIT 拿宿主分发的类型声明重新编译插件源码，在浏览器执行前以精确的源码位置捕获已移除 API 与类型变更。
  3. **两条修复路径**：要么由**插件作者发布兼容新版本**（市场选版器根据宿主 peer 版本清单自动挑出兼容版），要么由**用户或本地编码 Agent 更新插件的 `peerDependencies`、修正不兼容代码并触发本地重新编译**——全程无需重编宿主。
- **收敛升级爆炸半径**：插件应将业务逻辑抽离到零框架依赖的纯 TS 模块（MVVM 分层），并通过静态检查提前禁掉已弃用的 React API。

### 层叠隔离样式体系：推荐统一 Tailwind + 可选局部 CSS Modules

样式归属由 W3C CSS Cascade Layers 按唯一规范顺序强制约束，该声明必须在任何插件或工具类规则之前生效：

```css
@layer theme, base, components, plugin, utilities, ui-base, ui-theme, ui-accent, ui-font;
```

- **宿主样式表拆分（静态壳表 + 唯一动态工具表）**：
  - **静态宿主壳表（永不随插件重编）**：包含规范层序声明、`@layer theme`（锁死在语义设计 token 上，禁用默认原始色板）、`@layer base`（preflight）、`@layer components`（共享 UI 库基础样式表）与 `@layer ui-base..ui-font`（Theme Pack 及用户偏好）。
  - **宿主统一管理的唯一工具表（`@layer utilities`）**：使用宿主锁定的 `@theme` 与自定义变体前导，对**并集** `candidates(host) ∪ candidates(所有已启用运行时插件)` 做**单次确定性编译**。当已启用的运行时插件没有引入宿主之外的新类名时，直接复用构建期静态表，服务端零开销；仅当出现新类名时，服务端编译出一份按内容 hash 缓存的合并表，浏览器在 `onload` 后原子替换生效的工具类 `<link>`（零 FOUC）。
- **Tailwind 工具类是推荐规范，而非强制规范**：
  - 采用锁死在宿主 token 上的 Tailwind 工具类，能让宿主、共享组件库与插件保持统一写法，显著提升人类和 AI 一次写对的概率。
  - **严禁按插件各自编译独立 Tailwind 样式表**：将单个插件的 Tailwind 产物各自输出到独立 `<style>`（无论放在 `@layer utilities` 还是 `@layer plugin`）都会破坏 Tailwind 的全局简写/长写全序，导致跨插件/宿主反向覆盖与异步加载竞态 UB。
- **`@layer plugin` 独立承载局部 CSS Modules 与带前缀第三方 CSS**：
  - 不愿绑定 Tailwind，或需要复杂 grid、`@keyframes`、伪元素以及第三方组件样式的插件，完全可以独立编写局部 CSS Modules（`*.module.css`）或带命名空间前缀的 CSS。
  - 宿主打包器与服务端 JIT 均会对 `*.module.css` 做类名哈希化（选择器集合两两不交且兼容 Portal），前置规范层序声明并包裹进 `@layer plugin`。
  - 由于 `components < plugin < utilities < ui-base..ui-font`，`@layer plugin` 里的局部 CSS Modules 既能覆盖共享组件默认样式，在同元素与 utility 混用时又能被元素级 utility 自然微调，插件间零串扰，且永远让位于顶层 Theme Pack。

### Semantic-First HTML、共享 UI 边界与两层主题契约

- **原生语义 HTML 承载文档与交互语义**：`<table>`、`<thead>`、`<th scope="col" aria-sort>`、`<tbody>`、`<tfoot>`、`<dl>`/`<dt>`/`<dd>`、`<code>`、`<strong>` 与原生 `<button>`。
- **禁止 CSS-as-Props 与薄布局包装组件**：共享 UI 组件只暴露封闭语义角色与无障碍契约，不把任意 CSS 属性（`weight`、`mono`、`tabular`、`truncate`、`shrink`）挂成 React props，也不额外造 `Stack`/`Inline`/`VisuallyHidden` 这类薄布局组件——布局直接写 Tailwind 工具类或就近局部 CSS Modules。
- **共享 UI 库收录标准**：反复出现的交互模式，或具备业界通用命名（如工具调用卡片、审批、计划、模型选择器、上下文用量）的领域组件，进入共享 UI 库并放在独立领域子路径（如 `/chat`）下，与基础原语隔离，避免每个插件各造一套交互不一的轮子。真正只属于单一页面的定制排版则留在各自业务域或插件内。
- **两层主题契约（少量语义 token + 稳定 `data-slot`）**：
  - **第一层（语义 token）**：少量聚焦于颜色、圆角、字体、阴影与间距密度基数的语义 CSS 变量，不再膨胀大量组件级尺寸与内边距变量。
  - **第二层（`@layer ui-theme` 中的 `data-slot` 钩子）**：共享组件库每个部件暴露命名一致、长期稳定的 `data-slot` 属性，供风格化 Theme Pack 在 `@layer ui-theme` 中按需重塑外观。`data-slot` 名称作为公开主题契约受测试保护。

### 无障碍（ARIA）、容器响应式与国际化

- **ARIA 第一原则（原生语义优先，ARIA 只补状态）**：插件优先使用原生交互与结构 HTML（`<button>`、`<a href>`、`<table>` / `<th scope="col">` / `<caption>`、`<dl>`、`<nav>`、`<section aria-labelledby>`），禁止 `<div role="button">` 或 `<div role="table">`；ARIA 仅用于表达 HTML 无原生属性的动态状态与可访问名称：`aria-sort`（排序列）、`aria-expanded` / `aria-controls`（折展与树形行）、`aria-pressed`（切换按钮）、`aria-current="page"`（当前导航项）、`aria-busy` / `aria-live="polite"`（异步状态与播报），以及纯图标按钮的 `aria-label` 或仅读屏文本。
- **复合 WAI-ARIA APG 控件归属共享 UI 库**：插件不得自行手写对话框、气泡、下拉/右键菜单、标签页、组合框或提示框的焦点陷阱（focus trap）、焦点返回、roving `tabindex`、`aria-activedescendant`、Esc 层栈或背景 `inert` 管理；所有复合交互控件一律由共享 UI 库统一提供。
- **Landmark、标题层级与键盘连续性**：宿主 `WebApp` 拥有顶层 `<header>`、`<nav>` 与 `<main>` 地标。插件页渲染在 `<main>` 内部（禁止嵌套第二个 `<main>`），标题层级从 `<h1>` 起步且不跳级，保留清晰的 `:focus-visible` 焦点环（禁止在未提供 token 焦点样式时去掉 outline），并保证全程可纯键盘操作。
- **两级无障碍机械验收**：静态 TSX 无障碍检查在 lint 阶段拦截无效 ARIA 属性、缺少可访问名称与非语义点击事件；运行时由自动化无障碍审计与纯键盘遍历覆盖明暗主题和桌面/移动双视口。
- **容器驱动响应式、滚动自闭与用户偏好**：同一个插件界面可能渲染在桌面整页、分屏工作台、停靠面板或移动端窄屏。布局须通过内生 flex/grid 折行与 `@container` 查询适配，不使用视口宽高 `@media (min-/max-width)` 断点；内容在自身页面容器内滚动，不得导致外层文档出现滚动条；字号与间距使用 `rem` 与设计 token 以继承用户的根字号设置，并遵守减弱动效与 `forced-colors` 偏好。
- **国际化（i18n）**：插件从宿主面读取当前语言，不得私自做语言开关或直接读 `navigator.language`。共享组件文案由宿主语言 provider 提供；插件自有文案放在插件内部词典（至少保留英文兜底），数字与日期使用标准 `Intl` API，方向敏感间距优先使用逻辑 CSS 属性（`padding-inline`、`margin-inline` 与逻辑方向工具类）。

### 层叠次序、故障隔离、生命周期清理与安全信任边界

- **`z-index` 层叠与 Esc 层栈纪律**：插件禁止硬编码任意数字 `z-index`，浮层层级只允许使用宿主语义层阶，且严格低于恢复面与全局通知层。可关闭浮层统一接入共享 UI 库的 Portal 与 Esc 层栈，禁止注册原始 `window` 的 `Escape` 监听造成跨插件误关。
- **按插件独立的错误边界与确定性卸载清理**：每一个运行时插件贡献（页面、停靠面板、侧栏分区或全局层）均包裹在独立错误边界内，单个插件渲染崩溃只在局部降级展示恢复操作，绝不拖垮宿主壳层或相邻插件。禁用、卸载或销毁插件时，必须确定性回收定时器、可中止请求、事件流订阅、DOM 监听以及该插件动态挂载的 `@layer plugin` 样式表。
- **CSP 合规与同树 vs. `iframe` 安全信任模型**：通过 import map 同树挂载的插件与宿主共享同一源与 JS 执行域——它们属于**受信任的已安装代码**，并非安全沙箱，但仍必须遵守宿主 CSP（禁止动态代码求值、禁止未清洗 HTML 注入、禁止外链 CDN 脚本或字体、禁止直接读写宿主私有浏览器存储键，插件持久化须走插件作用域存储或服务端 API）。任何不可信第三方 UI 或异构框架应用都必须运行在带显式 `postMessage` 通道的**沙箱 `iframe`** 层。

### 零 codegen 类型分发与标准机械护栏

为保证插件包与 AI 编写 Skill 极简、可独立分发：

- **零插件侧 CSS 类型 codegen**：插件开发不要求运行每插件 `.d.ts` 生成器、不维护缓存目录、也不要求改动 TypeScript 的 `rootDirs`。环境 CSS Modules 类型声明直接产出到分发给外部插件的宿主类型包中，仓内插件通过公共配置继承，绝不在包源码目录中放散落的 `.d.ts`。
- **用成熟社区 Linter 替代自研脚本**：
  - **CSS 检查**：对照宿主 token 契约校验每个自定义属性引用是否存在；强制颜色、过渡时长与 `z-index` 使用设计 token；依托就近同名组件静态检测死类名与类名拼写错误；禁止 `!important`、`:global()`、手写 `@layer`、`@import`、裸全局标签/通配/ID 选择器以及视口宽高 `@media` 断点（同时放行 `prefers-reduced-motion`、`forced-colors` 等无障碍媒体查询）。
  - **TSX 检查**：启用内置语义 HTML 与 ARIA 校验，提前禁掉已弃用的 UI 框架 API 以压低大版本升级成本，并强制导入边界禁止插件导入 UI 内部私有路径、未暴露的无头交互引擎或直接引入 Tailwind CSS 入口。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Kernel 启动与模块寻址

- 前端组合根通过模块内核配合空操作资源注册表（前端树不驻留服务端活资源）装配全部编译期模块，并在挂载前暴露 `WebApp` 根组件。
- 槽位键以提供方模块名寻址（例如 `"WebAppModule.pages"`），槽位类型契约随其提供的 `@Interface` 声明，与服务端 `HttpModule.routes` 保持一致。
- 同一槽位内各贡献的先后顺序由数据字段 `order: number`（升序）决定，不依赖树拓扑顺序。
- `ifaces.json` 在 typecheck、test、dev、build 前从源码生成，不提交入仓。
- 装饰器遵循标准 ES 装饰器语义，不依赖旧版实验性降级语义。

### 页面合并、冲突与持久化语义

- 编译期页面按 `order` 优先填入页面表。
- 服务端贡献与运行时插件页面追加在其后；`key` 或规范化路径与编译期页面或 `/login` 冲突的项一律跳过。
- 服务端 builtin 页面按名从 `WebAppModule.pageRenderers` 取渲染器（无贡献者则跳过）；iframe 页面由 `WebApp` 的沙箱框架页绘制。
- 已持久化的停靠布局格式保持向后兼容：未注册贡献者的面板 `kind` 仅在内存中忽略，不改写持久化存储。

### 运行时插件编译、Peer 校验与样式生命周期

- 宿主构建一并产出：
  - 共享运行时 ESM chunk 与浏览器 import map；
  - peer 版本清单，记录每个 import map 单例（以及启用工具类编译时的宿主 Tailwind 大版本）的精确版本；
  - 物化的宿主类型声明包，内含 `@prismshadow/penguin-core/kernel`、共享 UI 库、UI 框架运行时与宿主面的声明（包括随分发产出的环境 CSS Modules 声明）；
  - 自包含的锁定主题/变体前导与宿主已编译的 utility 候选集清单。
- 在对任何运行时插件的浏览器入口执行 JIT 编译前，服务端先对照宿主 peer 版本清单校验其全部 `peerDependencies` 区间。任一不匹配即跳过编译，并在 `unsatisfied` 中记录插件要求版本与宿主实际版本。
- 在针对插件前端源码图执行 JIT 编译期间：
  - 从插件前端源码提取候选工具类 token 并按内容 hash 缓存。
  - 若并集 `candidates(host) ∪ candidates(已启用插件)` 含有超出 `candidates(host)` 的工具类，服务端对照宿主前导执行单次缓存的纯 JS 合并编译，并在运行时模块清单中宣告产出的内容哈希不可变样式表 URL。浏览器加载新表并在 `onload` 完成后原子替换当前生效的工具类 `<link>`。
  - 插件导入的 `*.module.css` 编译为哈希化并包裹进 `@layer plugin`（带规范层序前导）的样式表以及 ESM 类名映射模块，随插件激活挂载、卸载摘除。
- 插件 CSS Modules 禁止手写 `@layer`；层归属由宿主打包器与服务端 JIT 在开发态、生产态与运行时统一接管。

### 命名与边界规则

- 组合模块内部寻址统一使用 `WebApp` 词汇（`WebAppModule`、`WebApp`、`WebAppModule.pages`），不为旧 `ShellModule` 内存地址保留别名。
- `PageData.frame`（`"shell" | "bare"`）作为已发布数据判别值保持不变。
- 模块定义文件只允许由组合根导入，基座层不导入任何业务内部文件，跨业务依赖边由静态边界测试单调棘轮收敛。
- 前端业务按传输/API、纯状态逻辑、薄框架 Hook 与语义展示视图分层解耦。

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

> 所有同树挂载的 Web UI 插件都必须在 `peerDependencies` 中声明宿主 import map 提供的单例依赖（UI 框架运行时、宿主面、共享 UI 库、`@prismshadow/penguin-core/kernel`），且宿主必须在 JIT 编译与浏览器加载之前对照其发布的 peer 版本清单将任何 semver 不匹配项拦截进 `unsatisfied`。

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

手搓 `<div role="button">`、私造焦点陷阱、挂原始 `window` Esc 监听或写死数字 `z-index`，会破坏读屏器导航、造成跨插件浮层互撞，甚至遮挡或劫持恢复面。

### 插件故障与生命周期严格隔离；不可信界面运行在沙箱 iframe

> 每一个运行时插件 UI 贡献都必须挂载在独立错误边界之后并在卸载时确定性回收资源与样式表，遵守宿主 CSP 与插件作用域存储边界；需要不可信执行隔离的界面必须使用沙箱 `iframe` 承载。

缺少按插件独立的渲染错误边界与卸载清理会让单个坏插件白屏整个应用或泄漏后台轮询与残留 CSS；而将同树 import map 插件误当成安全沙箱则会制造虚假的隔离假设。

## Drawbacks
[drawbacks]: #drawbacks

- **入口包固定体积**：前端入口引入模块内核与校验依赖带来不可 tree-shake 的固定体积开销，以此换取首次渲染前的整树契约校验。
- **使用 Tailwind 工具类的插件耦合宿主 Tailwind 大版本**：采用推荐 Tailwind 工具类的插件会耦合到宿主当前的 Tailwind 大版本与锁定 `@theme` token 词汇表（与通过 import map 共享 `react` 同构）。需要彻底脱离 Tailwind 大版本升级影响的插件可选用 `@layer plugin` CSS Modules 与语义设计 token。
- **新类名触发服务端合并重编**：当安装或启用的运行时插件引入了宿主未使用的工具类时，服务端需跑一次缓存的纯 JS 合并编译并替换生效的工具类样式表。
- **TypeScript 命令行不校验 CSS Module 键名拼写**：去掉每插件 CSS `.d.ts` codegen 后，TypeScript 通过环境通配声明识别 `*.module.css`；类名拼写错误转由就近 CSS 死类名检查与测试拦截。
- **`data-slot` 名称成为公开稳定性负担**：将风格化主题从组件级 CSS 变量迁到 `data-slot` 选择器后，`data-slot` 属性名即成为受版本约束的公开 API，必须有测试防误改。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **复用 PRFC-0001 而非自造前端轻量 DI**：一旦外置插件向前端贡献组件，前端就会面临与服务端完全相同的跨编译接口比对问题；直接复用 `ifaces.json` 与模块内核启动避免维护两套不兼容的模块系统。
- **宿主单次合并 `@layer utilities` + 可选 `@layer plugin` CSS Modules 对比按插件独立编译 Tailwind**：经 Headless Chromium 实测验证，按插件各自编出独立 Tailwind 样式表（哪怕包进 `@layer plugin`）仍会破坏简写/长写顺序（`.p-4` 反压 `.px-3`）、触发异步加载竞态、在加祖先作用域时打断 Portal 并导致主题间距漂移。由服务端单次纯 JS 合并编译（不依赖原生扫描绑定）既保住了宿主/组件库/插件统一写法对 AI 的友好度，又从数学上消灭 UB，同时通过 `@layer plugin` 为 CSS Modules 保留了完全独立的非 Tailwind 通道。
- **强制 `peerDependencies` + peer 清单门禁对比放任开发依赖加载**：在 `react@19` 升 `react@20` 等大版本升级时，仅靠后续类型检查或运行时报错既容易放过隐蔽故障又难以定位根因；强制 `peerDependencies` 并做编译前 semver 拦截（同时把宿主提供的 peer 从包管理器下载判定中豁免），让大版本不兼容明确、安全、可操作。
- **两层主题契约（语义 token + `data-slot`）对比组件级 CSS 变量**：为每个组件枚举尺寸与内边距变量会导致契约组合爆炸，且依然无法表达结构性主题改造（如定制边框或异形轮廓）；少量语义 token 搭配 `@layer ui-theme` 中的稳定 `data-slot` 选择器让主题作者和 AI 只需掌握一条统一规则。
- **按业界通用模式与领域子路径收录（`/chat`）对比严格多调用方准入**：若在第二个调用方出现前拒绝收录业界通用交互模式（工具调用卡片、审批、模型选择器等），每个后续插件都会各写一套样式交互不一的副本；按领域子路径隔离收纳既保持基础原语精简，又避免生态碎片化。
- **成熟社区 Linter 对比自研检查脚本**：手写正则/AST 脚本易漂移且重复造轮子；组合标准 CSS/TSX 检查器与运行时无障碍审计即可零自研解析器覆盖 token、硬编码、隔离、死类名、无障碍、废弃 API 与导入边界全部护栏。

## Prior art
[prior-art]: #prior-art

- **[PRFC-0001](PRFC-0001-module.zh.md)「Module」** 与 **[PRFC-0024](PRFC-0024-cli-modules.zh.md)「CLI Modules」**：在服务端与 CLI 建立了同一套两半式贡献（静态 manifest 数据 + 绑定代码）、`@prismshadow/penguin-core/kernel` 模块运行时以及按进程归属的边界模型。
- **[PRFC-0014](PRFC-0014-workflow.zh.md)「Workflow」**：首次通过 `/api/contributions` 将服务端槽位（`WebModule.sessionTabs`）折入 Web。
- **W3C CSS Cascading and Inheritance Level 5（`@layer`）**、**WAI-ARIA 1.2**、**WAI-ARIA APG** 与 **WCAG 2.2**：提供本设计采用的原生层叠隔离与语义无障碍规范。
- **shadcn/ui** 与 **AI SDK Elements**：确立了业界通用且被 AI 高度熟悉的组件解剖结构、领域子路径划分与 `data-slot` 主题定制约定。

### 权威参考

| 来源 | 类别 | 在本 RFC 中的参考范围 |
| --- | --- | --- |
| [PRFC-0001：Module](PRFC-0001-module.zh.md)（`@prismshadow/penguin-core/kernel`） | 内部 PRFC | 模块内核树、装饰器（`@Module`、`@Interface`、`@Component`、`@Bind`、`@Use`）与 `ifaces.json` 校验 |
| [PRFC-0003：Plugin](PRFC-0003-plugin.zh.md) | 内部 PRFC | 插件打包、分发、安装与运行时生命周期 |
| [PRFC-0014：Workflow](PRFC-0014-workflow.zh.md) | 内部 PRFC | 经 `GET /api/contributions` 折入的服务端到前端槽位 |
| [PRFC-0022：RFC Invariant](PRFC-0022-rfc-invariant.zh.md) | 内部 PRFC | 架构不变量的编写与演进规范 |
| [PRFC-0024：CLI Modules](PRFC-0024-cli-modules.zh.md) | 内部 PRFC | CLI 侧对称的两半式模块架构 |
| [W3C CSS Cascading and Inheritance Level 5](https://www.w3.org/TR/css-cascade-5/) | W3C 标准 | `@layer` 规范层序（`theme..ui-font`）与冲突裁决 |
| [W3C CSS Properties and Values API Level 1](https://www.w3.org/TR/css-properties-values-api-1/) | W3C 标准 | `@property` 声明的全局文档作用域语义 |
| [W3C CSS Containment Module Level 3](https://www.w3.org/TR/css-contain-3/) | W3C 标准 | 面向槽位自适应布局的容器查询（`@container`） |
| [W3C CSS Logical Properties and Values Level 1](https://www.w3.org/TR/css-logical-1/) | W3C 标准 | 方向无关的逻辑间距属性（`padding-inline`、`margin-inline`） |
| [WHATWG HTML Standard: Import Maps](https://html.spec.whatwg.org/multipage/webappapis.html#import-maps) | WHATWG 标准 | 共享宿主单例的浏览器原生模块解析 |
| [W3C Content Security Policy Level 3](https://www.w3.org/TR/CSP3/) | W3C 标准 | 宿主文档内脚本、样式与资源执行安全边界 |
| [W3C WAI-ARIA 1.2](https://www.w3.org/TR/wai-aria-1.2/) | W3C 标准 | 规范 ARIA 角色、状态与属性定义 |
| [W3C WAI-ARIA Authoring Practices Guide (APG)](https://www.w3.org/WAI/ARIA/apg/) | W3C 标准 | 复合交互控件的键盘导航与焦点管理范式 |
| [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/) | W3C 标准 | 无障碍合规基线标准 |
| [ECMA-402 Internationalization API](https://tc39.es/ecma402/) | ECMA 标准 | 面向语言环境的数字与日期格式化（`Intl`） |
| [React](https://react.dev/) | 生态规范 | 同树共享 UI 运行时与 `peerDependencies` 大版本边界 |
| [Tailwind CSS](https://tailwindcss.com/docs) | 生态规范 | 推荐的 utility 样式模型（`@theme`、单一合并 `@layer utilities`） |
| [CSS Modules](https://github.com/css-modules/css-modules) | 生态规范 | 可选的局部作用域样式模块（`@layer plugin`） |
| [Stylelint](https://stylelint.io) | 生态工具 | 权威 CSS 静态检查与 token/隔离护栏 |
| [css-modules-kit](https://github.com/mizdra/css-modules-kit) | 生态工具 | 权威 CSS Modules 静态分析与未用/拼错类名检查 |
| [Oxlint](https://oxc.rs/docs/guide/usage/linter) | 生态工具 | 权威 JS/TSX 静态分析、无障碍与导入边界检查 |
| [shadcn/ui](https://ui.shadcn.com/docs) | 生态约定 | `data-slot` 主题契约与可组合组件解剖结构 |
| [AI SDK Elements](https://elements.ai-sdk.dev/) | 生态约定 | 业界通用的 AI/对话领域组件范式 |

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **开发服务器与运行时插件的候选集同步**：生产态的宿主工具类候选集清单与锁定主题前导在构建期产出；开发服务器联调运行时插件时的零漂移同步机制待定。
- **运行时插件 CSS Modules JIT、统一 utility 重编与 peer 清单门禁落地**：在运行时插件编译器与安装器中补齐 `.module.css` 作用域化与 `@layer plugin` 生命周期、纯 JS 并集 utility 编译以及编译前 `peerDependencies` 拦截。
- **跨浏览器命令面板默认快捷键**：`Mod+Shift+P` 在部分浏览器中可能被原生抢占；用户改键能力已具备，是否需要更换默认快捷键留待决策。
- **Kernel `@Use()` 依赖面膨胀的静态门禁**：针对 fat interface 与未用注入依赖的检查属于模块内核专属规则，不在通用 CSS/TSX 检查器覆盖范围内。

## Future possibilities
[future-possibilities]: #future-possibilities

- **页面表的进一步扩展**：导航层级缩进、按页文件渲染器与服务端驱动的页面移除，沿用同一套合并与冲突规则。
- **页面之外的服务端纯数据贡献**：侧栏分区、徽标与停靠面板在无需自定义客户端代码时仅以服务端数据到达。
- **在 import map 上共享数据请求缓存上下文**：将单一宿主管理的客户端查询缓存与 UI 框架运行时一同暴露在共享 import map 上——同样纳入 `peerDependencies` 契约——使插件与宿主页面共享缓存失效与后台刷新。
- **宿主大版本升级后的 Agent 辅助一键重编**：利用 `unsatisfied` 中的结构化 peer 不匹配诊断与 JIT 类型检查报错，由本地编码 Agent 一步引导升级 `peerDependencies`、迁移废弃的框架或样式用法并重新编译用户本地源码插件。

## Changes

### v1.0.0

- 初始版本：定义前端 kernel 模块树（`WebAppModule`、命名槽位、统一页面表、恢复面）、三层插件 UI 承载（随仓、运行时 import map 与沙箱 iframe）、`react` 等宿主单例的强制 `peerDependencies` 与 peer 清单大版本拦截及重编修复闭环、层叠隔离样式体系（推荐宿主单次合并 `@layer utilities` Tailwind 与可选的 `@layer plugin` 局部 CSS Modules，严禁按插件独立编译 Tailwind）、Semantic-First HTML 与 ARIA 无障碍/容器响应式/国际化及两层 `tokens` + `data-slot` 主题契约、层叠/错误边界/卸载清理/CSP 安全信任边界、零 codegen 宿主类型分发以及标准机械护栏。
