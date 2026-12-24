# PRFC-0010 UI Modules

[English](PRFC-0010-ui-modules.md)

- Feature Name: `ui-modules`
- Start Date: 2026-10-13
- Category: PRFC-0001
- Related: [PRFC-0001](PRFC-0001-module.md), [PRFC-0003](PRFC-0003-plugin.md), [PRFC-0014](PRFC-0014-workflow.md), [PRFC-0022](PRFC-0022-rfc-invariant.md)

## Summary
[summary]: #summary

Web App 前端是一棵建立在与服务端相同模块机制之上的 **kernel module tree**（[PRFC-0001](PRFC-0001-module.zh.md)）：同一套 `@Interface`、`@Component`、`@Module` 装饰器，同一份静态生成的 `ifaces.json` 签名表，以及同一个「在组件挂载前校验整棵树」的启动纪律。遵循 **everything is a plugin** 原则，内置业务域、随仓发布插件与运行时外置插件一律对等地通过命名槽位与窄宿主面贡献 UI，而不直接引用宿主内部实现，也不破坏样式表隔离。

本 PRFC 确立十项长期不变的架构边界：

1. **两阶段内核启动。** 静态组合根在首次 UI 渲染前无网络 I/O 完成校验与启动；运行时插件模块在任何运行时贡献挂载前，针对窄运行时桥接模块独立完成校验与启动。
2. **组合模块命名为 `WebApp`。** `WebAppModule` 掌管应用壳层布局、路由与统一页面表（`WebAppModule.pages`），消除与终端 shell、宿主 shell 以及 UI 布局原语的命名冲突。
3. **业务 UI 全部经命名槽位进入，基座不 import 任何业务特性。** 登录会话 provider、全局挂载层、builtin 页面渲染器、用户事件处理器、侧栏分区/模式/徽标、停靠面板与会话标签条均作为槽位贡献接入；跨模块依赖只经 `@Interface` 跨越。
4. **对等插件页面表与模式重叠防护。** 仅内核鉴权与恢复入口（`/login`、`?safe`）永久保留；其余全部页面都是平等的插件贡献，由 `WebApp` 路由壳层统一强制鉴权门禁，并以路由模式重叠检测防止无意或恶意的子路径劫持。
5. **恢复面常驻组合根之外。** 安全模式（`?safe`）在任何运行时插件模块导入求值之前生效，命令面板与启动失败兜底根挂在路由错误边界之外，坏页面或坏模块树永远不会抹掉恢复入口。
6. **三层插件 UI 承载与预编译 ESM 分发格式。** 随仓插件随宿主编译；运行时外置插件分发**预编译浏览器 ESM**（打包私有依赖、保持宿主单例为裸 import map specifier、随包携带静态 `ifaces.json` 与 peer/样式元数据）以实现服务端热路径零 JIT 加载，本地/开发源码构建产出同一产物格式；不可信或异构框架界面运行在沙箱 `iframe` 页面中。
7. **宿主 Peer 契约（`peerDependencies`）与大版本快速拦截。** 所有宿主单例运行时（从 import map 子路径映射回所属 npm 包名）必须声明在 `peerDependencies`（禁止打包，也不得仅放开发依赖），在加载前对照宿主完整 SemVer peer 清单做双向校验，确保 `react@19` 升级到 `react@20` 等大版本不兼容被准确拦截，并交由插件作者发版或本地重新构建修复。
8. **层叠隔离样式体系：推荐统一 Tailwind 工具类，同时保留可选的局部 CSS Modules。** 锁死在宿主设计 token 上的 Tailwind 工具类是**推荐规范**，由宿主与活跃插件候选集并集做**单次确定性编译**（严禁按插件各自编译独立 Tailwind 样式表）。Tailwind **不是强制规范**：插件依然可以完全独立地编写局部 CSS Modules 或带命名空间前缀的第三方 CSS，经 `@layer plugin` 自动隔离，在同文档正常声明中严格低于 Theme Pack，且插件侧零 CSS 类型 codegen。
9. **Semantic-First HTML、按承载面界定的 ARIA 无障碍契约与两层主题契约（语义 token + `data-slot`）。** 插件 UI 以原生语义 HTML 组合封闭语义角色组件（按领域子路径归类，拒绝 CSS-as-Props 与薄布局包装组件），将复合 WAI-ARIA APG 控件与 Esc 层栈委托给共享 UI 库，适配槽位容器、语言与用户字号/动效偏好，并通过静态与人工/自动化无障碍验收。
10. **原子代次快照激活、诚实的故障隔离与可强制执行的 `iframe` 沙箱。** 运行时代码、路由、插件 CSS 与合并工具表绑定同一代次快照发布（过期完成一律丢弃）；渲染故障由按插件独立错误边界隔离，加载故障按单模块归因；不可信界面运行在最小权限、opaque-origin 沙箱 `iframe` 中并按帧校验 `postMessage`。

## Motivation
[motivation]: #motivation

在前端模块化与样式解耦之前，Web App 积累了六类结构性债务：

- **新增页面或特性必须修改宿主基座。** 路由直接 import 各特性页面组件，侧栏在基座内按 key 查表取标题和图标，全局 provider、浮层与服务端事件分发点名引用具体业务模块，导致业务域无法抽离为独立插件。
- **跨特性直接互引内部文件。** 特性之间直接引用内部实现，使核心页面膨胀并形成循环依赖。
- **词汇冲突。** 组合模块原名 shell，与终端页、桌面/服务端宿主 shell 以及 UI 布局原语撞车。
- **单体 CSS 耦合与按插件编译 Tailwind 的层叠破坏。** 即使插件 JS 已通过 import map 实现运行时模块化，样式仍绑定在宿主写死静态源码 glob 的单体样式表上；反之，如果简单地为每个插件各自编译一份独立 Tailwind 样式表并注入 `<style>` 或 `@layer plugin`，在 W3C CSS Cascade 规则下会直接破坏 Tailwind 全局简写/长写全序（导致跨插件/宿主反向覆盖、加载顺序竞态、祖先作用域打断 Portal 以及根主题变量漂移）。
- **缺少宿主大版本 ABI 拦截门禁与沉重的服务端 JIT 开销。** 把 `react` 仅放在开发依赖而不做运行时 peer 校验，会导致宿主跨大版本升级（如 `react@19` 升 `react@20`）时旧插件静默暴露；而对每一个已安装的发布版插件都在服务端热路径跑完整 TypeScript 编译，又会在低配宿主上带来显著的 CPU 与内存开销。
- **插件开发与 AI Skill 分发成本过高。** 自研样式检查脚本、每插件 CSS 类型 codegen、失控膨胀的组件级 CSS 变量 API 或 JSX 样式属性代理会拖慢人类和 AI 编写代码，使插件规范与 Skill 难以独立分发。

将 [PRFC-0001](PRFC-0001-module.zh.md) 一致延伸到前端模块树、分发包格式、宿主 Peer ABI 契约与 UI 样式契约，使插件可以把服务端逻辑与前端界面作为同一个可独立校验、独立分发的单元交付。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 两阶段内核启动与命名槽位

前端模块在 [PRFC-0001](PRFC-0001-module.zh.md) 下分两阶段启动：

1. **静态启动（首次渲染前）**：唯一的组合根列出 `WebAppModule`、内置业务域模块及随仓插件模块，在不发网络请求的前提下对照 `ifaces.json` 校验所有 `@Use` 依赖与槽位贡献，全部通过后才挂载 UI 运行时。
2. **运行时启动（运行时贡献挂载前）**：动态加载的外置插件模块针对窄运行时 `WebAppModule` 桥接模块独立完成校验与启动——桥接模块仅公开显式声明的运行时槽位（路由页面、全局层与模块门控）和宿主面接口，绝不允许运行时贡献者反向依赖真实的 `WebApp` 根从而构造代码-槽位环。将插件包发布的 `ifaces.json` 折入宿主签名表时，若发生冲突以宿主签名为准（与 [PRFC-0024](PRFC-0024-cli-modules.zh.md) 对齐）。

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
- **`DockModule.panels` 与 `ChatModule.sessionTabs`**：后台轮询由 `active` prop 门控的常驻停靠面板，以及将当前活跃 Agent 的 `WebModule.sessionTabs` 纯数据（[PRFC-0014](PRFC-0014-workflow.zh.md)）投影到聊天会话标签条的渲染消费方。
- **接口**：行操作、草稿等跨模块协作只通过声明的 `@Interface` 传递，绝不直接 import 内部文件。

### 对等插件页面表与恢复面

遵循 **everything is a plugin**，内置业务页面与外置插件页面对等地进入同一张统一页面表：

- **内核保留核心路由**：只有极小的内核鉴权与恢复入口（`/login` 与 `?safe`）永久保留，任何插件均不得遮蔽。
- **路由壳层统一鉴权**：`WebApp` 对每一个非公开页面统一套用其声明的 `auth` / `admin` 门禁（并由后端 API 鉴权兜底）；路由匹配优先级绝不充当安全边界。
- **模式重叠冲突裁决（而非简单字符串相等）**：路由注册除检测 `key` 冲突外，还检测**路由模式与前缀重叠**（例如 `/sessions/:id` 与 `/sessions/admin`）。只有显式配置启用了替换关系（`replaces`）的插件才能接管原插件的路由；其余情况按确定性顺序保留先注册的拥有者、跳过冲突路由并输出结构化诊断。宿主兜底路由仅在全部已解析路由均未命中时生效。
- **动态贡献生命周期**：服务端贡献（`GET /api/contributions`）与运行时插件快照按登录用户加载，在贡献变更或 resync 事件时刷新，切换用户即丢弃过期在途结果，登出即清空。首次请求在途期间兜底路由等待，避免直达贡献页 URL 被误重定向。拉取失败时保留上一有效快照（或静态基线），不阻塞主应用——没有任何动态贡献是承重墙。
- `PageData.frame`（`"shell" | "bare"`）作为已发布的布局判别值保持不变（表示是否带应用壳层），与模块命名无关。

**恢复面**（安全模式触发、命令面板与启动失败兜底根）常驻组合根与路由错误边界之外。经 `?safe` 进入安全模式（按标签页存入 `sessionStorage`）会**在任何运行时插件模块导入求值之前生效**，禁用并清空动态贡献、拒绝过期在途响应——即使插件在模块顶层求值阶段崩溃，或顶层模态框/`iframe` 抢占键盘焦点，用户依然可通过 URL 或键盘可靠恢复。

### 三层插件 UI 承载与预编译 ESM 分发格式

插件前端一律站在同一套窄**宿主面**之后，支持三种承载形态：

1. **随仓插件**：导出前端入口随宿主一并编译并挂入静态组合根，仅允许 import 宿主面、共享 UI 库、`react` 与 `@prismshadow/penguin-core/kernel`。
2. **运行时外置插件（同树挂载）**：采用**规范预编译浏览器 ESM 包格式**（借鉴 Angular Package Format），使生产服务端热路径彻底免除全量 TypeScript JIT 编译开销：
   - **预编译浏览器可执行 ESM**：JSX 与标准 ES 装饰器在发布/构建期已降级完成；插件私有第三方依赖打包进插件自身 ESM；所有宿主单例（`react`、`react/jsx-runtime`、`react-dom`、`@prismshadow/penguin-core/kernel`、宿主面、共享 UI 库）严格保持外部裸 specifier，由浏览器 `<script type="importmap">` 原生解析。
   - **随包静态元数据**：发布包随附 `peerDependencies`、`ifaces.json`（[PRFC-0003](PRFC-0003-plugin.zh.md)）、可选的已哈希化待包 `@layer plugin` CSS Modules，以及可选的发布期预提取 Tailwind 候选类清单。
   - **毫秒级服务端准入**：加载时服务端零 TypeScript 编译开销，仅校验 `peerDependencies`、`ifaces.json` 以及裸 import specifier 是否落入 import map 白名单，通过后 O(1) 静态托管 ESM 资产。
   - **本地源码 / 开发态构建**：本地开发或宿主大版本升级后用户/Agent 现场修复本地源码插件时，构建工具链（或可选的开发态编译路径）将 TS/TSX 源码编译成完全相同的规范预编译 ESM + 元数据产物。
   - **单插件独立隔离**：任何未通过 peer 校验、导入校验、模块求值或内核校验的插件均独立归因并隔离进 `unsatisfied`，不波及同批合法插件或宿主。拒载或卸载插件的前端 UI **只隔离前端半部**，不会自动停用其服务端能力。
3. **沙箱 `iframe` 页面**：承载不可信第三方 UI、非 React 框架应用，或需要跨宿主大版本长期冻结的插件。

复杂无头交互组件引擎（如 ARIA 交互原语）始终封装在共享 UI 库内部，不直接暴露到共享 import map，使宿主可以独立演进或替换底层交互引擎而不破坏插件。

### 宿主 Peer 契约与 React 大版本生命周期

所有同树挂载的 Web UI 插件通过浏览器 import map 共享宿主的同一棵 React Fiber 树、Hooks 调度器、渲染器（`react` + `react-dom`）与 Context。同一棵树内不可能同时运行两个 React 大版本，因此：

- **显式包名与子路径映射**：宿主维护从允许的 import map 裸 specifier——包括编译器注入的子路径如 `react/jsx-runtime`（归属 `react`）与 `@prismshadow/penguin-core/kernel`（归属 `@prismshadow/penguin-core`）——到所属 npm 包名的固定映射。`react` 与其渲染器 `react-dom` 共享同一套宿主解析。
- **双向 `peerDependencies` 门禁**：
  - 每个同树 Web UI 插件必须在 `peerDependencies` 中声明全部必需的宿主单例包（禁止打包进 `dependencies` 或 `bundledDependencies`，也不得仅写在 `devDependencies` 中而漏报）。**缺失必需的浏览器 peer 声明与版本不匹配同等拦截**。
  - 浏览器 peer 门禁**仅校验宿主浏览器 peer 清单涵盖的包**（忽略非宿主的服务端 peer，避免误杀服务端依赖）。
  - 插件安装器的依赖分类逻辑仅豁免**宿主提供的浏览器 peer** 触发包管理器下载，既保持高速直装路径，也防止包管理器往插件目录重复下载第二份 React。
- **完整 SemVer 清单与独立的样式契约版本**：
  - 宿主发布的 peer 清单记录每个 import map 单例的**完整 SemVer** 版本；启用工具类合并编译时，同时发布 Tailwind 编译器的完整 SemVer 以及独立于编译器版本的宿主设计 token/变体契约版本。
  - 选用 Tailwind 工具类的插件在 `peerDependencies` 中声明 `tailwindcss`（并面向宿主 token 契约）；纯用 CSS Modules 与语义设计 token 的插件不声明 `tailwindcss`，对 Tailwind 大版本升级零影响。
- **`react@19` 升级到 `react@20`（及其他宿主大版本升级）的拦截与修复闭环**：
  1. **加载前 semver 门禁**：在加载或编译插件前端入口之前（以及安装、选版与静态审查阶段），宿主按标准 npm semver 语义对照完整 SemVer peer 清单校验必需的 `peerDependencies`。要求 `react@^19.0.0` 的插件在 `react@20.0.0` 宿主上会被**立即拦截**进 `unsatisfied`，并输出包含要求版本与宿主实际版本的结构化诊断，绝不静默带病加载。
  2. **两条修复路径**：要么由**插件作者发布兼容的预编译新版**（版本选择在 [PRFC-0003](PRFC-0003-plugin.zh.md) 的包版本钉选与服务端兼容约束内自动挑出兼容版），要么由**用户或本地编码 Agent 更新本地源码的 `peerDependencies`、修正不兼容 API 并对照宿主分发类型包重新构建规范 ESM 产物**（已打开的浏览器标签页在宿主代次变化时通过刷新切换）。
- **收敛升级爆炸半径**：插件应将业务逻辑抽离到零框架依赖的纯 TS 模块（MVVM 分层），并通过静态检查提前禁掉已弃用的 React API。

### 层叠隔离样式体系：推荐统一 Tailwind + 可选局部 CSS Modules

样式归属由 W3C CSS Cascade Layers 按唯一规范顺序强制约束，且该声明必须**出现在任何 `@import` 或规则打开参与层之前**：

```css
@layer theme, base, components, plugin, utilities, ui-base, ui-theme, ui-accent, ui-font;
```

- **宿主样式表拆分（静态壳表 + 唯一动态工具表）**：
  - **静态宿主壳表（永不随插件重编）**：在一切 `@import` 之前声明规范 `@layer` 顺序，再加载 `@layer theme`（锁死在语义设计 token 上，禁用默认原始色板）、`@layer base`（preflight）、`@layer components`（共享 UI 库基础样式表）与 `@layer ui-base..ui-font`（Theme Pack 及用户偏好）。
  - **宿主统一管理的唯一工具表（`@layer utilities` 及候选相关的全局声明）**：使用宿主实际生效的锁定 `@theme` 与自定义变体（含基于选择器的 `dark`），对宿主源码、共享 UI、随仓插件及活跃运行时插件候选集清单（含显式声明的动态类名）的完整变体限定候选集并集做**单次确定性编译**。该单一编译产物一并拥有 `@layer utilities` 以及随候选集按需生成的 `@keyframes`、`@property` 注册与按需主题变量声明，确保动静两表严丝合缝。当活跃运行时插件未引入宿主之外的新类名时，直接复用构建期静态表，服务端零计算。
- **Tailwind 工具类是推荐规范，而非强制规范**：
  - 采用锁死在宿主 token 上的 Tailwind 工具类，能让宿主、共享组件库与插件保持统一写法，显著提升人类和 AI 一次写对的概率。
  - **严禁按插件各自编译独立 Tailwind 样式表**：将单个插件的 Tailwind 产物各自输出到独立 `<style>`（无论放在 `@layer utilities` 还是 `@layer plugin`）都会破坏 Tailwind 的全局简写/长写全序，导致跨插件/宿主反向覆盖与加载顺序竞态。
- **`@layer plugin` 独立承载局部 CSS Modules 与带前缀第三方 CSS**：
  - 不愿绑定 Tailwind，或需要复杂 grid、`@keyframes`、伪元素以及第三方组件样式的插件，完全可以独立编写局部 CSS Modules（`*.module.css`）或带命名空间前缀的 CSS。
  - 构建期打包与运行时准入均保证 CSS Modules 类名哈希化（选择器集合两两不交且兼容 Portal）并前置规范层序声明包裹进 `@layer plugin`。
  - 由于 `components < plugin < utilities < ui-base..ui-font`，`@layer plugin` 里的局部 CSS Modules 既能覆盖共享组件默认样式，在同元素与 utility 混用时又能被元素级 utility 自然微调，插件间零串扰，且让位于顶层 Theme Pack。
- **统一的 CSS 准入策略（守护 Theme Pack 优先级）**：
  - Theme Pack 最高优先级适用于**宿主文档内相互竞争的正常声明（competing normal declarations）**。由于 `!important` 会反转层叠顺序，inline 与 unlayered 规则会绕过 `@layer`，因此插件 CSS Modules、第三方 CSS 与 utility 候选集须遵守统一准入禁令：禁止 `!important`（含 Tailwind important 修饰符）、禁止 unlayered 规则、禁止 inline 覆写宿主主题 token、禁止用任意属性 utility 覆写 `--ui-*` token、禁止插件侧注册全局 `@property`。

### 原子代次快照激活与一致性

运行时插件代码、路由、插件 `@layer plugin` 样式表与合并工具表必须作为**同一代次快照（generation）**原子激活：

- **先就绪再发布**：新代次的插件样式表与合并工具表必须加载完成后，才向路由器和 DOM 暴露该代次的路由与组件，避免无样式闪烁与跨代次混染。
- **丢弃过期完成**：在登出、安全模式切换、切换用户或更新代次到达之后才完成的旧样式加载或清单响应一律丢弃。
- **失败回退**：若工具类编译或样式表加载失败，浏览器保持上一健康快照（或静态宿主基线）并输出诊断，不半残挂载无样式插件。
- **重载边界**：若服务端通告宿主代次变更（包括 React、主题契约或编译器契约升级导致与当前打开页面不兼容），不兼容的运行时激活延后至页面刷新，不在同一标签页内混跑跨代次宿主与插件。

### Semantic-First HTML、共享 UI 边界与两层主题契约

- **原生语义 HTML 承载文档与交互语义**：`<table>`、`<thead>`、`<th scope="col" aria-sort>`、`<tbody>`、`<tfoot>`、`<dl>`/`<dt>`/`<dd>`、`<code>`、`<strong>` 与原生 `<button>`。
- **禁止 CSS-as-Props 与薄布局包装组件**：共享 UI 组件只暴露封闭语义角色与无障碍契约，不把任意 CSS 属性（`weight`、`mono`、`tabular`、`truncate`、`shrink`）挂成 React props，也不额外造 `Stack`/`Inline`/`VisuallyHidden` 这类薄布局组件——布局直接写 Tailwind 工具类或就近局部 CSS Modules。
- **共享 UI 库收录标准**：反复出现的交互模式，或具备业界通用命名（如工具调用卡片、审批、计划、模型选择器、上下文用量）的领域组件，进入共享 UI 库并放在独立领域子路径（如 `/chat`）下，与基础原语隔离，避免每个插件各造一套交互不一的轮子。真正只属于单一页面的定制排版则留在各自业务域或插件内。
- **两层主题契约（少量语义 token + 稳定 `data-slot`）**：
  - **第一层（语义 token）**：少量聚焦于颜色、圆角、字体、阴影与间距密度基数的语义 CSS 变量，不再膨胀大量组件级尺寸与内边距变量。
  - **第二层（`@layer ui-theme` 中的 `data-slot` 钩子）**：共享组件库每个部件暴露命名一致、长期稳定的 `data-slot` 属性，供风格化 Theme Pack 在 `@layer ui-theme` 中按需重塑外观。`data-slot` 名称作为公开主题契约受测试保护。

### 无障碍（ARIA）、容器响应式与国际化

- **ARIA 第一原则（原生语义优先，ARIA 只补状态）**：插件优先使用原生交互与结构 HTML（`<button>`、`<a href>`、`<table>` / `<th scope="col">` / `<caption>`、`<dl>`、`<nav>`、`<section aria-labelledby>`），禁止 `<div role="button">` 或 `<div role="table">`；ARIA 仅用于表达 HTML 无原生属性的动态状态与可访问名称：`aria-sort`、`aria-expanded` / `aria-controls`、`aria-pressed`、`aria-current="page"`、`aria-busy` / `aria-live="polite"`，以及纯图标按钮的 `aria-label` 或仅读屏文本。
- **复合 WAI-ARIA APG 控件归属共享 UI 库**：插件不得自行手写对话框、气泡、下拉/右键菜单、标签页、组合框或提示框的焦点陷阱（focus trap）、焦点返回、roving `tabindex`、`aria-activedescendant`、Esc 层栈或背景 `inert` 管理；所有复合交互控件一律由共享 UI 库统一提供。
- **按承载面界定的地标、标题层级与键盘连续性**：
  - `frame: "shell"` 页面渲染在宿主 `WebApp` 唯一的 `<main>` 地标内（禁止嵌套第二个 `<main>`），标题层级从 `<h1>` 起步且不跳级；
  - `frame: "bare"` 页面自行拥有其 `<main>` 与 `<h1>`；
  - 停靠面板、侧栏分区与 Portal 遵循各自的 region/complementary/dialog 语义，不引入重复的 `<main>` 或 `<h1>`。
  - 所有交互控件保留清晰的 `:focus-visible` 焦点环（禁止在未提供 token 焦点样式时去掉 outline），并保证全程可纯键盘操作。
- **分层无障碍验证**：静态 TSX 检查在 lint 阶段拦截无效 ARIA 属性、缺少可访问名称与非语义点击事件；自动化运行时审计捕捉结构退化；人工键盘与读屏遍历验证明暗主题与各视口下的焦点流转与地标语义。
- **容器驱动响应式、滚动自闭与用户偏好**：宿主槽位框架建立 CSS 容器查询上下文（同时要求内生 flex/grid 折行作为兜底），使插件 UI 无需视口宽高 `@media (min-/max-width)` 断点即可无缝适配桌面整页、分屏工作台、停靠面板与移动端窄屏。内容在自身页面容器内滚动，不触发外层文档滚动条；字号与间距使用 `rem` 与设计 token 以继承用户根字号偏好，并遵守减弱动效与 `forced-colors` 偏好。
- **国际化（i18n）**：插件从宿主面读取当前语言，不得私自做语言开关或直接读 `navigator.language`。共享组件文案由宿主语言 provider 提供；插件自有文案放在插件内部词典（至少保留英文兜底），数字与日期使用标准 `Intl` API，方向敏感间距优先使用逻辑 CSS 属性（`padding-inline`、`margin-inline` 与逻辑方向工具类）。

### 层叠次序、诚实的故障隔离、生命周期清理与 `iframe` 安全信任边界

- **`z-index` 层叠与 Esc 层栈纪律**：插件禁止硬编码任意数字 `z-index`，浮层层级只允许使用宿主语义层阶，且严格低于恢复面与全局通知层。可关闭浮层统一接入共享 UI 库的 Portal 与 Esc 层栈，禁止注册原始 `window` 的 `Escape` 监听造成跨插件误关。
- **诚实的故障隔离与托管资源清理**：
  - 每一个运行时插件贡献均包裹在独立错误边界内，将**渲染期故障**隔离在局部降级恢复，不拖垮宿主壳层或相邻插件。
  - 模块求值、初始化与内核校验失败在加载阶段**按单模块独立捕获归因**，绝不因一个坏模块把同批健康兄弟插件连坐为 `unsatisfied`。
  - 禁用、卸载或销毁插件时，确定性回收**宿主托管资源**（内核订阅、已注册槽位贡献、事件流处理器以及动态挂载的 `@layer plugin` 样式表）。鉴于浏览器无法从活跃 JS 执行域中反加载已求值的 ESM 模块或任意非托管副作用，彻底回收执行域内存需要刷新页面。
- **同域协作纪律 vs. 可强制执行的 `iframe` 沙箱**：
  - 通过 import map 同树挂载的插件以宿主权限运行在同源同域——它们属于**受信任的已安装代码**，并非安全沙箱。宿主 CSP（禁止动态代码求值、禁止未清洗 HTML 注入、禁止外链 CDN 脚本或字体）与插件作用域存储约定属于受信任代码的协作纪律，而非抵御恶意代码的隔离壁垒。
  - 不可信第三方 UI 与异构框架应用必须运行在**沙箱 `iframe`** 层：配置最小权限 `sandbox` 属性（默认 opaque origin，除非显式授权），通过绑定到帧实例的 `postMessage` 能力校验通道通信，并与宿主文档 CSS 和地标隔离（宿主主题 token 与语言经显式跨帧桥接传递，iframe 自行承担帧内文档无障碍）。

### 零 codegen 类型分发与标准机械护栏

为保证插件包与 AI 编写 Skill 极简、可独立分发：

- **零插件侧 CSS 类型 codegen**：插件开发不要求运行每插件 `.d.ts` 生成器、不维护缓存目录、也不要求改动 TypeScript 的 `rootDirs`。环境 CSS Modules 类型声明直接产出到分发给外部插件的宿主类型包中，仓内插件通过公共配置继承，绝不在包源码目录中放散落的 `.d.ts`。
- **用成熟社区 Linter 替代自研脚本**：
  - **CSS 检查**：对照宿主 token 契约校验自定义属性引用是否存在；强制颜色、过渡时长与 `z-index` 使用设计 token；依托就近同名组件静态检测死类名与类名拼写错误；执行统一 CSS 准入禁令（禁止 `!important`、`:global()`、手写 `@layer`、`@import`、`@property`、裸全局选择器以及视口宽高 `@media` 断点，同时放行 `prefers-reduced-motion`、`forced-colors` 等无障碍媒体查询）。
  - **TSX 检查**：启用语义 HTML 与 ARIA 校验，提前禁掉已弃用的 UI 框架 API 以压低大版本升级成本，并强制导入边界禁止插件导入 UI 内部私有路径、未暴露的无头交互引擎或直接引入 Tailwind CSS 入口。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Kernel 启动与模块寻址

- 静态前端组合根通过 `@prismshadow/penguin-core/kernel` 配合空操作资源注册表（前端树不驻留服务端活资源）装配全部编译期模块，并在首次渲染前暴露 `WebApp` 根组件。
- 运行时外置插件模块针对专用运行时 `WebAppModule` 桥接模块完成校验与启动，桥接模块仅暴露已发布的运行时槽位（`pages`、`layers` 与模块门控）和宿主面接口；宿主 `ifaces.json` 定义在冲突时优先于插件包发布的定义。
- 槽位键以提供方模块名寻址（例如 `"WebAppModule.pages"`），槽位类型契约随其提供的 `@Interface` 声明，与服务端 `HttpModule.routes` 保持一致。
- 同一槽位内各贡献的先后顺序由数据字段 `order: number`（升序）决定，不依赖树拓扑顺序。
- `ifaces.json` 在 typecheck、test、dev、build 前从源码生成，并随发布插件包一并分发（[PRFC-0003](PRFC-0003-plugin.zh.md)）。
- 源码中的装饰器遵循标准 ES 装饰器语义，并在预编译浏览器 ESM 产物中完成降级。

### 页面合并、冲突与持久化语义

- `/login` 与 `?safe` 由内核保留，任何插件贡献均被跳过。
- 全部插件页面（内置、服务端贡献与运行时外置）按 `order` 折入同一张页面表。
- 路由注册同时检测 `key` 冲突与**模式/前缀重叠**；经配置启用的显式 `replaces` 接管被替换插件的路由归属，未经配置的重叠项跳过并记录结构化诊断。
- 所有非公开路由无论来源如何，均在 `WebApp` 统一的 `auth` / `admin` 包装层内执行。
- 服务端 builtin 页面按名从 `WebAppModule.pageRenderers` 取渲染器（无贡献者则跳过）；iframe 页面由 `WebApp` 的沙箱框架页绘制；Agent 作用域的 `WebModule.sessionTabs` 贡献（[PRFC-0014](PRFC-0014-workflow.zh.md)）投影到当前活跃 Agent 的聊天会话标签条。
- 已持久化的停靠布局格式保持向后兼容：未注册贡献者的面板 `kind` 仅在内存中忽略，不改写持久化存储。

### 运行时包准入、Peer 校验与样式生命周期

- 宿主构建一并产出：
  - 共享运行时 ESM chunk 与浏览器 import map（附带从允许的裸 specifier/子路径到所属 npm 包名的规范映射）；
  - 完整 SemVer peer 清单，记录每个 import map 单例的精确版本，以及启用工具类编译时的 Tailwind 编译器完整 SemVer 与宿主 token/变体契约版本；
  - 物化的宿主类型声明包，内含 `@prismshadow/penguin-core/kernel`、共享 UI 库、UI 框架运行时与宿主面的声明（包括随分发产出的环境 CSS Modules 声明）；
  - 自包含的锁定主题/变体前导与宿主完整的 utility 候选集清单。
- 准入任何运行时插件的浏览器包之前，服务端依次校验：
  1. 全部必需的浏览器宿主单例均声明在 `peerDependencies` 中且满足宿主完整 SemVer peer 清单（忽略非宿主的服务端 peer）；
  2. `ifaces.json` 与裸 import specifier 不含任何未映射的裸导入；
  3. 可选的 CSS Modules 与 Tailwind 候选类遵守统一准入策略（无 `!important`、无 `@property`、无手写 `@layer`、无覆写宿主 token 的任意属性）。
  任一失败插件均独立隔离进 `unsatisfied` 并输出结构化诊断，不影响其服务端半部或兄弟插件。
- 统一工具类样式：
  - 发布插件随预编译 ESM 一并交付预提取的 utility 候选集清单（本地/开发源码构建产出同一清单）；
  - 若并集 `candidates(host) ∪ candidates(已启用插件)` 含有超出 `candidates(host)` 的工具类，服务端对照宿主前导执行单次缓存的纯 JS 合并编译（统一产出 `@layer utilities` 及候选相关的 `@keyframes`/`@property`/主题变量声明），并在当前激活代次快照中宣告产出的内容哈希不可变样式表 URL。
- 插件 `*.module.css` 产物经哈希化并包裹进 `@layer plugin`（带规范层序前导），随插件激活代次原子发布；卸载时摘除挂载的 `<link>` 样式表。

### 命名与边界规则

- 组合模块内部寻址统一使用 `WebApp` 词汇（`WebAppModule`、`WebApp`、`WebAppModule.pages`），不为旧 `ShellModule` 内存地址保留别名。
- `PageData.frame`（`"shell" | "bare"`）作为已发布数据判别值保持不变。
- 模块定义文件只允许由组合根导入，基座层不导入任何业务内部文件，跨业务依赖边由静态边界检查单调棘轮收敛。
- 前端业务按传输/API、纯状态逻辑、薄框架 Hook 与语义展示视图分层解耦。

**纯状态逻辑。** 对同一版本的模块，给定相同的初始状态和相同的有序输入，每一步可观察到的业务状态都应等价。状态逻辑可以决定何时请求数据，由适配层执行 I/O，并将结果作为输入交回。例如，用户登出后，即使上一用户的贡献清单才到达，也不能让旧路由重新出现。模块可以原地更新私有数据，但后续更新不得改变已经发布的快照。

## Invariants
[invariants]: #invariants

### 基座不 import 任何业务特性

> 宿主组合层内的任何模块都不得导入业务特性或插件的内部实现；一切业务 UI 只能经声明的槽位或 `@Interface` 契约进入。

违背该性质会重新将宿主与具体业务耦合，阻碍业务域抽离为插件，并破坏整棵树的启动前校验。

### 恢复面先于运行时插件生效且常驻组合根之外

> 安全模式（`?safe`）必须在任何运行时插件模块导入求值之前生效，恢复面必须挂载在路由错误边界之外且不依赖模块树的任何贡献。

若安全模式晚于插件导入或依赖模块树，模块顶层求值失败、坏路由或抢焦浮层都将彻底阻断用户恢复通道。

### 内核鉴权路由不可触碰；插件路由对等裁决模式重叠

> 任何插件均不得遮蔽内核鉴权与恢复路由（`/login`、`?safe`）；所有插件页面统一执行 `WebApp` 的鉴权门禁，并以确定性模式重叠规则而非简单字符串相等裁决路由冲突。

仅靠字符串相等会让字面量路由反压参数路由、劫持其他插件子路径或绕过单路由鉴权包装，而按编译层级赋予内置路由特权则违背「everything is a plugin」。

### 宿主单例必须声明为 Peer 依赖，缺失或不匹配在加载前拦截

> 所有同树挂载的 Web UI 插件都必须在 `peerDependencies` 中声明全部必需的宿主 import map 单例包（`react`、`react-dom`、`@prismshadow/penguin-core`、宿主面、共享 UI 库），且宿主必须在加载前对照完整 SemVer peer 清单将缺失声明或 semver 不匹配项拦截进 `unsatisfied`。

若允许插件打包 React、漏报必需 `peerDependencies` 或跳过 semver 校验，宿主跨大版本升级（如 `react@19` 到 `react@20`）会引发双实例崩溃或静默 ABI 破坏，无法清晰引导作者发版或用户本地重编。

### Theme Pack 在正常声明中永远高于插件样式与工具类

> 规范 `@layer` 顺序必须在任何 `@import` 打开参与层之前声明；插件 CSS Modules 在 `@layer plugin` 生效，合并工具类在 `@layer utilities` 生效，两者均严格低于 `@layer ui-base..ui-font`，且统一准入策略禁止 `!important`、unlayered 规则以及插件侧 `@property` 或 token 覆写。

若未先声明层序或未同时在 CSS 与工具类中禁用 `!important` 与任意属性 token 覆写，插件即可反转层叠优先级、污染全局 `@property` 注册，或反压用户主题与无障碍偏好。

### 禁止按插件独立编译 Tailwind；Tailwind 对插件非强制

> `@layer utilities` 及其候选相关全局声明永远由宿主与所有已启用插件候选集的并集按宿主锁定 `@theme` 单次合并编译产出；严禁为单个插件输出独立 Tailwind 样式表，同时插件可以完全不使用 Tailwind，独立在 `@layer plugin` 中编写局部 CSS Modules。

按插件各自编译 Tailwind 样式表会破坏 Tailwind 全局简写/长写全序，导致跨插件/宿主反向覆盖、加载顺序竞态、Portal 失效与主题变量漂移；将 Tailwind 定为推荐而非强制，则保留了纯 CSS Modules 与第三方带前缀 CSS 的零耦合独立路径。

### 运行时代码、路由与样式表作为同一代次快照原子激活

> 运行时插件代次的路由与组件仅在其样式表与合并工具表加载完成后才发布，来自过期代次或安全模式切换后的晚到完成一律丢弃，且前端 UI 拒载绝不静默停用插件的服务端能力。

代码与样式脱节发布会导致无样式闪烁，并使登出、安全模式或插件升级后的晚到样式表反过来污染当前状态。

### UI 原语只暴露封闭语义角色与稳定 `data-slot` 钩子

> 共享 UI 组件只暴露封闭语义变体、无障碍契约与稳定的 `data-slot` 主题钩子，不暴露 CSS-as-Props 属性代理（`weight`、`mono`、`tabular`、`truncate`、`shrink`）、薄布局包装组件（`Stack`、`Inline`）或单页面专属定制排版。

将叶子组件做成样式属性代理或堆砌大量组件级 CSS 变量，会让 UI 与主题契约失控膨胀，并降低视觉一致性与 AI 一次写对率。

### 原生语义优先；复合 ARIA 与 Esc 层栈归属共享 UI 库

> 插件按承载面地标与标题规则编写原生语义 HTML 及状态型 ARIA 属性，将全部复合 WAI-ARIA APG 控件、Portal 与 Esc 层栈委托给共享 UI 库，并在语义 `z-index` 标尺上严格低于恢复面。

手搓 `<div role="button">`、私造焦点陷阱、挂原始 `window` Esc 监听或写死数字 `z-index`，会破坏读屏器导航、造成跨插件浮层互撞，甚至遮挡或劫持恢复面。

### 故障隔离边界明确；不可信界面运行在沙箱 iframe

> 同树运行时插件经按插件独立错误边界隔离渲染期故障、按单模块隔离加载故障并在卸载时回收宿主托管资源（彻底回收 ESM 执行域需刷新页面）；不可信第三方界面必须运行在最小权限沙箱 `iframe` 中并通过按帧校验的 `postMessage` 通道通信。

夸大同域错误边界或 CSP 为安全沙箱会制造虚假安全假设，而缺少单模块加载归因与可强制执行的 `iframe` 沙箱会让单个坏插件或不可信插件危及宿主。

## Drawbacks
[drawbacks]: #drawbacks

- **入口包固定体积**：前端入口引入 `@prismshadow/penguin-core/kernel` 与校验依赖带来不可 tree-shake 的固定体积开销，以此换取首次渲染前的整树契约校验。
- **预编译 ESM 的发布期构建步骤**：为免除服务端热路径的 TypeScript JIT，发布版外置插件须在发包前构建预编译浏览器 ESM（打包私有依赖、外置宿主单例并产出静态元数据）。
- **使用 Tailwind 工具类的插件耦合宿主 Tailwind 大版本**：采用推荐 Tailwind 工具类的插件会耦合到宿主当前的 Tailwind SemVer 与锁定 `@theme` token 契约（与通过 import map 共享 `react` 同构）。需要彻底脱离 Tailwind 大版本升级影响的插件可选用 `@layer plugin` CSS Modules 与语义设计 token。
- **新类名触发服务端合并重编**：当启用的运行时插件引入了宿主未使用的工具类时，服务端需跑一次缓存的纯 JS 合并编译并替换生效的工具类样式表。
- **TypeScript 命令行不校验 CSS Module 键名拼写**：去掉每插件 CSS `.d.ts` codegen 后，TypeScript 通过环境通配声明识别 `*.module.css`；类名拼写错误转由就近 CSS 死类名检查与测试拦截。
- **`data-slot` 名称成为公开稳定性负担**：将风格化主题从组件级 CSS 变量迁到 `data-slot` 选择器后，`data-slot` 属性名即成为受版本约束的公开 API，必须有测试防误改。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **复用 PRFC-0001 而非自造前端轻量 DI**：一旦外置插件向前端贡献组件，前端就会面临与服务端完全相同的跨编译接口比对问题；直接复用 `ifaces.json` 与模块内核启动避免维护两套不兼容的模块系统。
- **借鉴 APF 的预编译浏览器 ESM 对比每次加载跑服务端 TypeScript JIT**：对每个已安装发布插件都在服务端跑 TypeScript JIT 会消耗大量 CPU 与内存；发布预编译 ESM（降级 JSX/装饰器、打包私有依赖、外置宿主单例并随附 `ifaces.json` 与可选候选类清单）既实现 O(1) 静态托管与毫秒级准入，又保留本地/开发态源码构建以支持开发与 Agent 辅助升级。
- **对等「everything is a plugin」路由与模式重叠检测对比宿主优先字符串匹配**：赋予编译期路由绝对优先权违背「everything is a plugin」并破坏 `replaces`，而简单字符串相等拦不住重叠模式（`/a/:id` vs. `/a/literal`）；仅保留内核鉴权/恢复入口、由 `WebApp` 统一执行鉴权并检测模式重叠同时解决两类问题。
- **宿主单次合并 `@layer utilities` + 可选 `@layer plugin` CSS Modules 对比按插件独立编译 Tailwind**：经 Headless Chromium 实测验证，按插件各自编出独立 Tailwind 样式表（哪怕包进 `@layer plugin`）仍会破坏简写/长写顺序（`.p-4` 反压 `.px-3`）、触发加载顺序竞态、在加祖先作用域时打断 Portal 并导致主题间距漂移。由服务端单次纯 JS 合并编译既保住了宿主/组件库/插件统一写法对 AI 的友好度，又从数学上消灭层叠 UB，同时通过 `@layer plugin` 为 CSS Modules 保留了完全独立的非 Tailwind 通道。
- **强制双向 `peerDependencies` + 完整 SemVer 清单门禁对比放任开发依赖加载**：在 `react@19` 升 `react@20` 等大版本升级时，仅靠后续类型检查或运行时报错既容易放过隐蔽故障又难以定位根因；强制 `peerDependencies` 并做从 import map 子路径到 npm 包名的规范映射（同时仅豁免浏览器宿主 peer 的包管理器下载），让大版本不兼容明确、安全、可操作。
- **两层主题契约（语义 token + `data-slot`）对比组件级 CSS 变量**：为每个组件枚举尺寸与内边距变量会导致契约组合爆炸，且依然无法表达结构性主题改造；少量语义 token 搭配 `@layer ui-theme` 中的稳定 `data-slot` 选择器让主题作者和 AI 只需掌握一条统一规则。
- **成熟社区 Linter 对比自研检查脚本**：手写正则/AST 脚本易漂移且重复造轮子；组合标准 CSS/TSX 检查器与运行时/人工无障碍验证即可零自研解析器覆盖 token、隔离、死类名、无障碍、废弃 API 与导入边界全部护栏。

## Prior art
[prior-art]: #prior-art

- **[PRFC-0001](PRFC-0001-module.zh.md)「Module」** 与 **[PRFC-0024](PRFC-0024-cli-modules.zh.md)「CLI Modules」**：在服务端与 CLI 建立了同一套两半式贡献（静态 manifest 数据 + 绑定代码）、`@prismshadow/penguin-core/kernel` 模块运行时、宿主优先的 `ifaces.json` 折叠以及按进程归属的边界模型。
- **[PRFC-0014](PRFC-0014-workflow.zh.md)「Workflow」**：定义了 Agent 作用域的 `WebModule.sessionTabs` 纯数据贡献以及跨文档 iframe 主题边界。
- **Angular Package Format（APF）**：印证了用预编译 Flat ESM + 外置框架 peer + 静态元数据分发库/插件的工程范式，使消费端无需在运行热路径跑 TypeScript 编译器即可完成链接。
- **W3C CSS Cascading and Inheritance Level 5（`@layer`）**、**WAI-ARIA 1.2**、**WAI-ARIA APG** 与 **WCAG 2.2**：提供本设计采用的原生层叠隔离与语义无障碍规范及指南。
- **shadcn/ui** 与 **AI SDK Elements**：确立了业界通用且被 AI 高度熟悉的组件解剖结构、领域子路径划分与 `data-slot` 主题定制约定。

### 权威参考

| 来源 | 类别 | 在本 RFC 中的参考范围 |
| --- | --- | --- |
| [PRFC-0001：Module](PRFC-0001-module.zh.md)（`@prismshadow/penguin-core/kernel`） | 内部 PRFC | 模块内核树、装饰器（`@Module`、`@Interface`、`@Component`、`@Bind`、`@Use`）与 `ifaces.json` 校验 |
| [PRFC-0003：Plugin](PRFC-0003-plugin.zh.md) | 内部 PRFC | 插件打包、分发、安装、版本钉选与运行时生命周期 |
| [PRFC-0014：Workflow](PRFC-0014-workflow.zh.md) | 内部 PRFC | Agent 作用域 `WebModule.sessionTabs` 数据槽与跨文档 iframe 主题边界 |
| [PRFC-0022：RFC Invariant](PRFC-0022-rfc-invariant.zh.md) | 内部 PRFC | 架构不变量的编写与演进规范 |
| [PRFC-0024：CLI Modules](PRFC-0024-cli-modules.zh.md) | 内部 PRFC | CLI 侧对称的两半式模块架构与宿主优先表折叠 |
| [W3C CSS Cascading and Inheritance Level 5](https://www.w3.org/TR/css-cascade-5/) | W3C 标准 | `@layer` 规范层序（`theme..ui-font`）、`!important` 层反转与正常声明优先级 |
| [W3C CSS Properties and Values API Level 1](https://www.w3.org/TR/css-properties-values-api-1/) | W3C 标准 | `@property` 声明的全局文档作用域语义 |
| [W3C CSS Containment Module Level 3](https://www.w3.org/TR/css-contain-3/) | W3C 标准 | 面向槽位自适应布局的容器查询（`@container`） |
| [W3C CSS Logical Properties and Values Level 1](https://www.w3.org/TR/css-logical-1/) | W3C 标准 | 方向无关的逻辑间距属性（`padding-inline`、`margin-inline`） |
| [WHATWG HTML Standard: Import Maps](https://html.spec.whatwg.org/multipage/webappapis.html#import-maps) | WHATWG 标准 | 共享宿主单例的浏览器原生模块解析 |
| [W3C Content Security Policy Level 3](https://www.w3.org/TR/CSP3/) | W3C 标准 | 宿主文档内脚本、样式与资源执行安全边界 |
| [W3C WAI-ARIA 1.2](https://www.w3.org/TR/wai-aria-1.2/) | W3C 标准 | 规范 ARIA 角色、状态与属性定义 |
| [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/) | W3C 标准 | 无障碍合规基线标准 |
| [W3C WAI-ARIA Authoring Practices Guide (APG)](https://www.w3.org/WAI/ARIA/apg/) | W3C 指南 | 复合交互控件的键盘导航与焦点管理参考范式 |
| [ECMA-402 Internationalization API](https://tc39.es/ecma402/) | ECMA 标准 | 面向语言环境的数字与日期格式化（`Intl`） |
| [Angular Package Format (APF)](https://angular.dev/tools/libraries/angular-package-format) | 生态规范 | 预编译 ESM 分发、外置 peer 与静态元数据范式 |
| [React](https://react.dev/) | 生态规范 | 同树共享 UI 运行时与 `peerDependencies` 大版本边界 |
| [Tailwind CSS](https://tailwindcss.com/docs) | 生态规范 | 推荐的 utility 样式模型（`@theme`、单一合并 `@layer utilities`） |
| [CSS Modules](https://github.com/css-modules/css-modules) | 生态规范 | 可选的局部作用域样式模块（`@layer plugin`） |
| [Stylelint](https://stylelint.io) | 参考生态工具 | 权威 CSS 静态检查与 token/隔离护栏 |
| [css-modules-kit](https://github.com/mizdra/css-modules-kit) | 参考生态工具 | 权威 CSS Modules 静态分析与未用/拼错类名检查 |
| [Oxlint](https://oxc.rs/docs/guide/usage/linter) | 参考生态工具 | 权威 JS/TSX 静态分析、无障碍与导入边界检查 |
| [shadcn/ui](https://ui.shadcn.com/docs) | 生态约定 | `data-slot` 主题契约与可组合组件解剖结构 |
| [AI SDK Elements](https://elements.ai-sdk.dev/) | 生态约定 | 业界通用的 AI/对话领域组件范式 |

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **开发服务器候选集同步与本地源码构建**：本地开发服务器如何与生产宿主候选集清单保持零漂移同步，并将本地工作区源码插件实时编为规范预编译 ESM 格式。
- **运行时桥接槽位的后续扩展**：后续修订是否将运行时桥接从 `pages`、`layers` 与模块门控进一步扩展到运行时停靠面板与侧栏分区。
- **跨浏览器命令面板默认快捷键**：`Mod+Shift+P` 在部分浏览器中可能被原生抢占；用户改键能力已具备，是否需要更换默认快捷键留待决策。
- **Kernel `@Use()` 依赖面膨胀的静态门禁**：针对 fat interface 与未用注入依赖的检查属于模块内核专属规则，不在通用 CSS/TSX 检查器覆盖范围内。

## Future possibilities
[future-possibilities]: #future-possibilities

- **页面表的进一步扩展**：导航层级缩进、按页文件渲染器与服务端驱动的页面移除，沿用同一套合并与模式重叠规则。
- **页面之外的服务端纯数据贡献**：侧栏分区、徽标与停靠面板在无需自定义客户端代码时仅以服务端数据到达。
- **在 import map 上共享数据请求缓存上下文**：将单一宿主管理的客户端查询缓存与 UI 框架运行时一同暴露在共享 import map 上——同样纳入 `peerDependencies` 契约——使插件与宿主页面共享缓存失效与后台刷新。
- **宿主大版本升级后的 Agent 辅助一键重编**：利用 `unsatisfied` 中的结构化 peer 不匹配诊断，由本地编码 Agent 一步引导升级本地源码的 `peerDependencies`、迁移废弃的框架或样式用法并重新构建规范预编译 ESM 产物。

## Changes

### v1.0.0

- 初始版本：定义两阶段前端 kernel 模块树（`WebAppModule`、命名槽位、遵循「everything is a plugin」且带模式重叠检测的对称页面表、先于插件导入生效的 `?safe` 恢复面）、借鉴 APF 预编译浏览器 ESM 的三层插件 UI 承载、双向 `peerDependencies` + 完整 SemVer peer 清单的大版本拦截闭环、层叠隔离样式体系（推荐宿主单次合并工具类编译与可选的 `@layer plugin` 局部 CSS Modules 及统一准入禁令）、原子代次快照激活、按承载面界定的 ARIA 无障碍/容器响应式/国际化及两层 `tokens` + `data-slot` 主题契约、诚实故障隔离与可强制执行的 `iframe` 沙箱、零 codegen 宿主类型分发以及权威参考表。
- 明确状态转换与 I/O 的职责边界。
