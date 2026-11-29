# PRFC-0005 插件的版本

[English](PRFC-0005-plugin-versioning.md)

> **来源**：设计仓 [penguin-harness-design](https://github.com/Prism-Shadow/penguin-harness-design) 的 `rfcs/PRFC-0005-plugin-versioning.md`——草案，见设计 PR [#106](https://github.com/Prism-Shadow/penguin-harness-design/pull/106)（draft），并于主仓 PR [#1242](https://github.com/Prism-Shadow/penguin-harness/pull/1242) 中修订。
> **修订**：v2.0.0；本面的约定见 [README.zh.md](README.zh.md)，逐版本改动记在文末 `## Changes`。

- Feature Name: `plugin-versioning`
- Start Date: 2026-09-02
- PRFC PR: [Prism-Shadow/penguin-harness#1242](https://github.com/Prism-Shadow/penguin-harness/pull/1242)（承接草案 [Prism-Shadow/penguin-harness-design#106](https://github.com/Prism-Shadow/penguin-harness-design/pull/106)）
- Implementation PR: 未开始
- 依赖：[PRFC-0001](./PRFC-0001-module.zh.md)「模块架构」、[PRFC-0003](./PRFC-0003-plugin.zh.md)「插件架构」、PRFC-0004「插件的作用域」
- 相关：[PRFC-0027](./PRFC-0027-plugin-features.zh.md)「插件特性」（[Prism-Shadow/penguin-harness#1957](https://github.com/Prism-Shadow/penguin-harness/pull/1957)）

## Summary
[summary]: #summary

一个安装在其单一模块树中对任意插件包至多只加载一份副本——没有嵌套多版本共存，也不引入回溯式版本求解器。插件的版本、跨插件兼容性与生产复刻被拆成四个彼此正交的层次：`plugin.version` 用于向人与注册表标示该库当前所处的状态；`plugin.dep.<pkg>.version` 用于标示消费方构建时所针对的依赖基线；`plugin.dep.iface` 承载静态结构化接口契约（`ifaces.json`），并引入契约版本号（沿袭 COM 与 GLIBC 的思路），让重要底座库可以在单份已装副本内兼顾类型变更与语义漂移下的旧版兼容；`freeze installation` 则把各 Project 的松散声明表与服务端的精确 lock 拆开，用于生产环境确定性复刻。消费方保持零参数 `@Use()`——契约版本号在构建期由实际被 `@Use()` 绑定的接口自动盖章（绝不由裸 `import type` 触发）；特性分类、`FeatureExpr` 与条件依赖展开（如 `TargetFeature`）交由 [PRFC-0027](./PRFC-0027-plugin-features.zh.md) 规范，本篇仅在版本与 lock 衔接面引用。一套三阶段静态检查器（本地构建、索引 CI、安装前与启动期）负责机械化守住全部边界。

## Motivation
[motivation]: #motivation

### 背景

插件是给这套 harness 扩展能力的 npm 包，安装在服务端的数据根插件前缀（`<root>/plugins/`，以及随构建内置的插件）中，并接入平台的单一模块树（见 [PRFC-0003](./PRFC-0003-plugin.zh.md#reference-level-explanation)）。插件索引中每个 `name@version` 对应唯一一份 tarball，Index Server 在入库时一并提取 `ifaces.json`（与 `icon.svg`、`README.md` 同路），使依赖与契约元数据在下载前即可静态读取。Project 在 `.project_config.toml`（`[plugins]` 与 `[plugins.<machineId>]`）里声明自己想用哪些插件，服务端则读取所有 Project 的并集，装进同一棵模块树，并通过 `ifaces.json` 做整树结构化类型检查。

一台服务器同时承载多个 Project。PRFC-0004 已经定下插件配置的作用域：加载是进程级的，分级的是配置——machine 一级放机器事实，project 一级放 Project 的意愿。紧接着要回答两个彼此相连的问题：版本落在哪一级，以及服务端如何治理插件间依赖上的破坏性更新（breaking update）。

### 问题一：一台服务器，两个 Project，两个版本

设想一台服务器上开着两个 Project。沙盒插件发了 v2，把遮蔽路径的默认语义改了——v1 里没列出的路径默认可见，v2 改成默认隐藏。A 团队的配置是照 v1 的语义写的，跟着升上去会把他们构建脚本要读的东西全挡掉；B 团队则需要 v2 才有的一个新隔离维度。运维手上只有这一台服务器。

如果允许在 Project 配置里任意钉死版本，并指望运行时“把同一个包的两份副本并排装进一棵模块树”，系统就造出了一个模块树根本承载不了的表达——谁写下冲突的版本，运行时唯一能做的就是失败。

### 问题二：破坏性更新、插件间依赖与可复刻性

再把插件间依赖加进来：插件 A 依赖插件 B，而 B 从 `0.1 -> 0.2` 甚至 `v1 -> v2` 发生了破坏性更新。

- **普通情况是接口类型变化**：方法改名、参数结构收紧、返回值形状改变。
- **极端情况是类型不变但语义漂移**（GLIBC 式的兼容难题）：接口签名看上去完全一致，但底层契约语义已经变了，按旧版编译的调用方会在运行时悄然出错。

四条硬约束排除了传统包管理器的做法：

1. **不做多版本嵌套副本，不做 SAT 求解器**：一个安装只有一棵扁平模块树和一份 `<root>/plugins/node_modules/<name>`。
2. **不能把插件间依赖塞进 npm 的 `package.json#dependencies`**：无 npm 的桌面端安装路径（`direct-install`）会直接拒绝携带 npm 运行时依赖的包；而且交由 `npm install` 在后台静默拉取插件依赖，会破坏前置用户同意原则，也会绕过索引通道的校验。
3. **生产环境需要确定性复刻（`freeze installation`）**：Project 里的松散表表达的是意愿（包括依赖 `TargetFeature` 等特性按平台展开的门面插件），运维还需要一份规范化的服务端 lock——钉死全部实际落盘包的确切版本、合并后的 features 与 `sha512` 完整性摘要——以便在不发生漂移的前提下复刻线上环境。
4. **插件越来越多地由 AI Agent 与人类共同编写**：任何把真相拆在 TypeScript 类型注解和自由格式装饰器版本选项两处的接口形状，都会诱发模型幻觉出错误版本号并制造静默漂移。好的设计应让错误写法根本表达不出来，并靠静态检查器把规范兜住，而不是指望人或 Agent 自觉。

### 为什么现在就得回答

边界划在什么时候，决定了后续治理、测试与安全的复杂度。在第一批插件间依赖落地之前，把单副本原则、四层拆分、构建期静态契约绑定、三阶段静态检查器以及松散表与 lock 的分离定下来，就能让整个平台既不背版本求解器的包袱，也不给静默安装留后门。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 四个正交层次

插件版本与可复刻性的每一项职责只落在一个地方：

| 层次 | 作用 | 落在哪里 |
|---|---|---|
| `plugin.version` | 向人、目录与更新检查标示该库自身所处的状态 | 插件的 `package.json` 与索引条目 |
| `plugin.dep.<pkg>.version` | 标示消费方构建时所针对的依赖版本基线 | 消费方的依赖声明 / `ifaces.json` |
| `plugin.dep.iface` | 不执行插件代码即完成结构化形状检查，并记录契约版本 | 构建生成的 `ifaces.json`（由 Index Server 提取分发） |
| `freeze installation` | 将 Project 级松散意愿与服务端精确现状分开，用于生产复刻 | `.project_config.toml` 的松散表 → 服务端的 lock |

一个安装对每个插件包依然只保留**一份一致的已装副本**。Project 的 `[plugins]` 表用松散方式说清“需要什么”；服务端的 lock 说清“这台机器上此刻实际装着并跑着什么”。

### 绑定依赖：零参数 `@Use()`，裸 `import type` 不触发依赖

插件作者（无论是人还是 AI）**不需要**在 `@Use()` 里手填版本号或 feature 选项，只需写最普通的 TypeScript 与零参数 `@Use()`：

```ts
import type { BrowserService } from "@penguinharness/browser";

@Component()
export class MyPlugin {
  @Use() private readonly browser!: BrowserService;
}
```

构建期，`gen-ifaces` 读取上游包的 `ifaces.json`，自动把 `BrowserService` 当前对应的精确契约版本盖章写入 `MyPlugin` 的 `ifaces.json`（就像 C 链接器自动打上 `memcpy@GLIBC_2.14`）。工具函数或类型守卫里的纯 `import type`（例如在 `function isVulkan(...)` 中引用 `CPUTrait`、`GPUTrait`）在编译后会被擦除，**不会**产生任何运行时依赖——只有启动模块上的 `@Use()` 字段与显式 `Deps` 组件才表达安装期需求。若确实需要显式绑定旧契约，消费方直接导入提供方导出的具名旧类型或子路径（如 `@penguinharness/browser/v1`），让 TypeScript 直接拿旧形状约束每一处调用。

### 与插件特性 RFC 的衔接（`PRFC-0027`，以 `TargetFeature` 为例）

特性的集合论分类（`AdditiveFeature` 与 `PartitionFeature`）、`FeatureExpr` 文法以及基于门面插件的条件展开机制，详见 [PRFC-0027](./PRFC-0027-plugin-features.zh.md)「插件特性」。从版本治理视角看，最典型的场景是 `TargetFeature`：

- 门面插件（如 `@penguinharness/agent-state-git@0.1.0`）在其 `Deps` 组件中通过内置 `TargetFeature` 声明各平台支撑包（例如 `target:linux-x64` 时展开 `@penguinharness/agent-state-git-linux-x64@0.1.0`，`target:darwin-arm64` 时展开 `@penguinharness/agent-state-git-darwin-arm64@0.1.0`）。
- 在 `.project_config.toml` 里，Project 只记顶层门面插件的松散需求（`"@penguinharness/agent-state-git" = "*"`），不记 `target:*`，也不记自动展开的支撑包。
- 在一台 Linux x64 服务端上，安装面在下载任何字节前静态展开 `ifaces.json`，在一次前置确认视图中同时列出门面与命中的平台支撑包，并将两者的精确版本、本机命中的 `target:linux-x64` 以及 `sha512` 摘要一并记入该服务端的 lock。

同理，可加能力特性（`kind: "additive"`）在单份已装副本上按集合并集满足所有消费方，而硬件/执行后端变体（`kind: "config"`，如 CPU 与 CUDA）属于用户或机器配置抉择，不可由下游代码静态强绑（推荐在运行时用 `run({ accelerators: [GPU, CPU] })` 声明优先级与回退列表）。完整特性规范见 [PRFC-0027](./PRFC-0027-plugin-features.zh.md#reference-level-explanation)。

### 不装两份副本，怎么处理破坏性更新

当破坏性更新到来、消费方又无法统一步调升级时，有四条路，按适用范围排列：

1. **把破坏性版本当作新插件发布。** 换个包名和模块名，两代并存，各占各的命名空间与接口键。对绝大多数普通插件而言，这依然是最干净的默认路。
2. **把行为差异表达成配置而不是版本。** 当「A 要旧行为、B 要新行为」只是同一接口上的配置开关时，保留单一版本，配置 schema 的演进交给 Module 已有的 `migrations`。
3. **在单份已装副本内提供旧版契约兼容（COM / GLIBC 模型）。** 对于下游众多、难以同步升级的重要底座库，安装面依然只装**一份**（解析出的新版），由该库按自身重要程度决定是否同时兼容一个或多个旧契约版本。普通插件无需背历史债，只暴露当前最新契约，零额外开销。
4. **拆成两个安装。** Machine 本来就是「一份供给集」的单位，各有自己的数据根与 lock。若两个 Project 确实需要同一普通插件互不兼容的两份安装版本，拆到两台安装上是正规的隔离办法，不是绕路。

### 前置同意、冲突拦截与 freeze

在下载任何字节之前，安装面从 Index Server 拉取极轻的 `ifaces.json`，静态算出完整的依赖闭包与 feature 并集。所有待装包、连带升级的依赖以及 feature 提升都会在同一次前置确认面板中全部列出；无法调和的冲突当场具名拒绝，不必等到重启后才炸。

正常模式下，安装与更新会按松散表重新解析并刷新服务端 lock；**freeze 模式**下则严格照 lock 安装、不重新解析、逐一校验 `sha512` 完整性，任何漂移一律拒绝。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 树里为什么只装一份副本

平台与插件之间的每个接口都登记在同一张全局表里，启动前的整树校验会逐条核对谁要什么、谁给什么（见 [PRFC-0001](./PRFC-0001-module.zh.md#reference-level-explanation)）。三道独立关卡保证了同一棵树里不会装入同一个包的两份副本：模块名在树内唯一、贡献 id 在树内唯一、单个包名在 `<root>/plugins/node_modules/` 下只对应一个目录。

给接口键增加契约版本维（`<包名>#<导出名>@<契约号>`）**并不会**打破单副本规则。它表达的是：**同一份**已装提供方实例可以并排暴露多个具名契约，同时树里所有消费方仍然在同一张全局表下接受完整的类型检查。

### 与 npm `package.json#dependencies` 分层

插件间依赖**绝不**写进 npm 的 `package.json#dependencies`。

- npm 的 `dependencies` 只保留给纯第三方运行时库（构建期纯 JS 依赖打包进 `dist/`，仅白名单内的原生扩展保留为 npm 运行时依赖）。
- 插件间依赖记录在 Penguin 自己的元数据中（`ifaces.json`，由 `@Use()` 字段与 `Deps` 组件静态投影），由 Penguin 自己的安装器作为顶层包逐一安装。

这样分层保住了三件事：没有 npm 的桌面端（`direct-install`）依然可以安装带插件间依赖的包；每个依赖都能走统一的 `sha512` 校验与字节级下载进度；绝不会有依赖藏在 `npm install` 子进程里静默下载。

### 消费方绑定：零参数 `@Use()` 与契约版本自动盖章

在现有内核里，`@Bind("slot.entry.id")` 用于绑定向外输出的代码贡献，而 `@Use()`（或 `@Use(Module)`）用于声明向内消费的依赖需求，接口身份直接取自字段的 TypeScript 类型注解。

**`@Use()` 上的 TypeScript 类型面始终是契约绑定的唯一真相源：**

- **契约版本由构建期自动盖章（`gen-ifaces`）**：契约版本标示接口的语义/ABI 代际——类比 `GLIBC_2.14` 或 `IFoo2`，只在发生破坏性类型或语义变化时递增，而不是每次修 bug 升 patch 就变。构建期 `gen-ifaces` 扫描启动模块上的 `@Use()` 字段，读取上游包的 `ifaces.json` 查得每个引用接口的契约号，将其连同消费方所见的接口形状快照一并静态写入消费方的 `ifaces.json`。
- **显式绑定旧契约**：若消费方确实要定向绑定旧契约，只需导入提供方导出的具名旧类型或子路径（如 `@x/b/v1`）并用 `@Use()` 绑定，让 `tsc` 直接拿旧形状校验每一处调用。
- **`import type` 保持零副作用**：未被 `@Use()` 绑定的裸 `import type`（例如类型守卫或工具函数）从不登记为运行时依赖或契约要求。
- **特性请求与条件依赖**：`@Use()` 如何推导 `kind: "additive"` 特性、纯内容插件如何在 `Deps` 中显式声明依赖，以及 `TargetFeature` 等 `PartitionFeature` 分类器如何展开平台支撑包，均由 [PRFC-0027](./PRFC-0027-plugin-features.zh.md#reference-level-explanation) 定义。在单副本模型下，凡是经由依赖请求的 feature 必须按集合并集可加合并。

### 提供方兼容：静态契约声明与运行时分发

当上游插件发布破坏性更新（`v1 -> v2`）时，它既可以选择不保留旧契约（普通插件的默认做法），也可以按自身重要程度主动声明兼容一个或多个旧契约。

- **在 `ifaces.json` 中静态声明是类型安全的前提。** 普通破坏性更新会改变 TypeScript 类型。如果提供方不在 `ifaces.json` 里静态声明每个承诺支持的旧契约形状（例如 `@x/b#Foo@2` 用新类型，`@x/b#Foo@1` 用旧类型 `FooV1`），`checkIfaces` 就拿不到比对目标，最需要类型检查的“变类型升级”反而会退化成无类型检查的运行时黑盒。在极端情况（类型不变、仅语义漂移的 GLIBC 场景）下，`Foo@1` 与 `Foo@2` 复用同一份接口形状，只靠契约版本号区分。
- **实践中不会导致膨胀。**
  1. 结构上向后兼容的改动（新增方法、新增可选参数、放宽入参、收窄返回值）本身就能通过 `checkIfaces`，无需新开契约号。
  2. 保留旧契约完全按库的重要程度自愿开启：普通插件永远只有当前 1 份契约（零开销）；核心库也只维护很小的滑动窗口，过了过渡期即可下线旧契约。
  3. 完整类型签名只留在包内的 `ifaces.json` 里（由 Index Server 与 `icon.svg`、`README.md` 同路按需分发），`index.json` 自身保持轻量。
- **运行时实现保持灵活。** 只要*声明*是静态的，运行时实现既可以写成薄 facade 类，也可以采用 Stripe API 式的链式转换（`v1 -> v2 -> v3`），或者由单个自定义 resolver 工厂按请求的契约版本分发；树里没有消费方绑定旧契约时，旧版 facade 惰性不实例化。
- **无匹配旧契约时的策略。** 同一兼容大版本内（`0.x` 为同一 minor 内）自动解析到当前已装的兼容契约。跨大版本且提供方未声明兼容旧契约时，若默认静默取最新容易引入语义或类型漂移；更稳妥的默认方向是把未匹配的消费方判为 `unsatisfied` 并在安装前提示，具体的拒绝与放行尺度留待实践中权衡。

### Project 松散表与服务端安装 lock（`freeze installation`）

松散意愿与精确落盘状态刻意分成两层：

- **Project 松散表（`.project_config.toml`）**：`[plugins]` 与 `[plugins.<machineId>]` 仅记录每个 Project 显式请求的顶层插件与可选松散提示（版本基线或用户勾选的非内置 features）。内置 `PartitionFeature` 命中结果（如 `target:linux-x64`）以及自动展开的支撑包**不写入** `.project_config.toml`。Project 表不代表各自隔离的副本，服务端始终对所有 Project 求并集形成安装闭包。
- **服务端安装 lock**：每台服务端安装维护一份规范化的 lock，准确刻画 `<root>/plugins/` 当前实际落盘的完整包集合（物理上 `node_modules` 已经承担了单副本现状，缺的正是这份可校验、可复刻的规范）。每条记录包含：
  - `name` 与精确解析的 `version`（覆盖所有实际落盘包：门面插件、普通依赖以及经 `TargetFeature` 等特性展开的支撑包），
  - 最终合并的 `features` 集合（Project/用户选择、依赖请求的可加性 features 与本机求值命中的 `PartitionFeature` 如 `target:linux-x64` 之并集），
  - `integrity`（已装产物的 `sha512-<base64>` 摘要——npm 路径与 release channel、离线归档一视同仁，均记录在案），
  - `source`（`registry`、`channel`、`offline`、`archive` 或 `builtin`），以及
  - 来源归因（由哪条松散表或哪个依赖方引入）。
- **正常模式与 freeze 模式**：
  - *正常模式*：从 Index Server 拉取 `ifaces.json`，结合本机状态解析松散表、传递依赖与特性（含针对安装机求值的 `TargetFeature`），将完整方案送入前置确认面板，按拓扑序安装并更新 lock（卸载门面或切换特性时自动清理不再被引用的支撑包）。
  - *freeze 模式*：严格按 lock 安装，不再向注册表或索引重新解析，解包前逐个核对 `sha512` `integrity`，任何缺失或摘要不符一律 fail-closed 拒绝，从而实现确定性的生产复刻。

### 静态检查器、治理、测试与安全

因为契约版本与接口形状全部落成了静态语义化符号，规范不再依赖人或 AI 的自觉。三阶段确定性、零代码执行的静态检查器串起完整生命周期：

1. **阶段 1 —— 本地开发与构建期（`tsc` + `gen-ifaces` + `penguin plugin check`）**：
   - *符号与类型合法性（`tsc`）*：直接拦住瞎编接口、缺失导出以及与旧契约真实形状不符的调用。
   - *禁止污染 npm 依赖边界*：检测到 npm `package.json#dependencies` 中混入其他 Penguin 插件（通过 `ifaces.json` 或索引归属识别）即拒绝构建，防止人或 AI 破坏无 npm 桌面端或绕过前置同意。
   - *提供方 Breaking Change 守卫*：拿新构建的 `ifaces.json` 与索引中上一已发布版本比对；若仍沿用旧契约号（如 `Foo@1`）却不再兼容上一版形状，直接报错拦截，要求恢复兼容、递增契约号或换包名发布。
   - *可加性证明与依赖图卫生*：执行 [PRFC-0027](./PRFC-0027-plugin-features.zh.md#reference-level-explanation) 规定的编译期 `checkIfaces` 可加性证明（`Base + F` 结构可赋值给 `Base`），拒绝循环依赖，并拦截未知或未使用的显式依赖声明。
2. **阶段 2 —— 插件索引 CI（`penguin-harness-plugins`）**：
   - *全生态静态反向依赖检查（Crater 模式）*：提供方发布新版本入库时，CI 不执行任何插件代码，直接对所有反向依赖方记录的契约版本批量运行 `checkIfaces`。
   - *旧契约行为测试门禁（兜住语义漂移）*：静态类型检查无法捕获类型不变但语义漂移的极端情况（GLIBC 场景），因此提供方每声明一个旧契约（如 `Foo@1`），都必须附带对应的自动化契约测试并由 CI 针对新实现跑通。
   - *依赖闭合、可信源优先级与产物审计*：校验依赖图在可信源内完全闭合（内置索引优先，先到先得，防依赖混淆攻击），提取并核验 `ifaces.json` 与确定性 `sha512` 摘要，并拦截违规安装脚本。
3. **阶段 3 —— 安装前确认与运行期启动（服务端 + 下载 Dock + loader）**：
   - *零静默下载与单次前置确认*：下载任何 tarball 前读取 Index Server 提取的 `ifaces.json`，静态算完完整闭包、契约匹配与特性展开（含 `TargetFeature`），在单一确认视图中一次列出所有新增包、依赖升级与特性提升（「被 A、B 依赖」），不可解冲突在下载前直接拦截。
   - *禁止静默特性 / 权限提升*：若新装插件 A 导致已安装的插件 B 需要开启新 feature，安装面必须显式披露对 B 的提升并经用户同意后才允许生效。
   - *加载期跨插件 `checkIfaces` 与 `freeze` 校验*：loader 将所有已加载插件的 `ifaces`（不再局限于平台自身表）并入 `checkIfaces` 对比，确保手工篡改或漂移的磁盘状态在启动前被精准拦截；`freeze` 模式强制校验精确的 `sha512` 锁摘要。

## Invariants
[invariants]: #invariants

### 单安装单副本

> 无论 Project 的插件表或插件间依赖如何演进，同一个安装在其模块树中对任意插件包仍至多加载一份副本。

每个插件包在一次安装中只占一个身份，与 [PRFC-0001](./PRFC-0001-module.zh.md#reference-level-explanation) 和 [PRFC-0003](./PRFC-0003-plugin.zh.md#reference-level-explanation) 确立的全局模块与接口命名空间保持一致。跨越破坏性更新的向后兼容只能通过单份副本上的版本化契约、拆分为新包或拆分为独立安装来实现，绝不允许在同一进程内嵌套加载同一个包的两份副本。打破这一性质会分裂全局类型与单例命名空间，使整树签名级校验失效。

### 契约静态可检

> 无论提供方在运行时如何实现跨破坏性更新的向后兼容，其对外提供的契约与消费方绑定的需求仍必须在不执行插件代码的前提下可静态检查。

消费方所需的接口形状与契约版本、提供方承诺支持的契约版本与形状，都以静态元数据声明。运行时适配器或分发器可以在声明背后复用或动态构造实现，但依赖解析、类型检查、反向依赖 CI 与安装前冲突判定绝不需要执行不受信任的插件代码。打破这一性质会让类型破坏退化为运行时崩溃，也使安装前兼容性预警无法成立。

### 依赖特性可加

> 无论插件 feature 如何分类或分发，凡是通过插件依赖请求的 feature 仍必须满足可加性，使单份已装副本能够满足所有消费方的并集需求。

既然一个安装只保留一份依赖副本，多个消费方对同一依赖提出的 feature 要求就必须能通过集合并集无冲突地合并，并与 [PRFC-0027](./PRFC-0027-plugin-features.zh.md#invariants) 保持一致。互斥变体与执行后端属于用户、机器或宿主配置，而非依赖声明。打破这一性质会在单副本模型下重新引入无法调和的菱形冲突与后端锁死。

### 先同意后下载与锁完整性

> 无论依赖或 feature 如何解析，每一个被拉取、升级或提升 feature 的包仍必须在下载前经用户同意，并在安装 lock 中以内容完整性摘要钉死。

任何依赖或 feature 提升都不能作为安装另一包的副作用而静默下载；服务端 lock 记录的每一份已解析产物都必须带有经校验的内容摘要，确保 freeze 安装复刻出完全一致的字节。打破这一性质会同时破坏操作者的可见性与供应链完整性。

## Drawbacks
[drawbacks]: #drawbacks

升级插件仍是整个安装一起升。一个 Project 需要新版，同一台安装上的其他 Project 跟着一起换；回滚也一样，整台安装一起回退。PRFC-0004 的分级配置与底座库的旧契约兼容可以缓解这一问题，但两者都依赖插件作者主动维护，平台无法凭空合成向后兼容。

维护旧契约会给重要底座库带来额外的适配层与测试成本。将其设计为按重要性自愿开启可以收住这份开销，代价则是普通插件跨大版本时仍会打断未跟进的下游，直到下游升级或上游换名发布。

引入正式的服务端 lock 增加了一份需要与插件前缀保持一致的状态，在升级、卸载、切换特性与回滚路径上都必须妥善维护。

最后，本提案对于「两个 Project 想要同一普通插件互不兼容的两份已装版本」依然不给进程内直接答案，只给间接出路，其中最彻底的拆安装方案成本不低。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

模块树的价值在于整棵一起做签名级校验。把包身份钉死在「一个安装一份」上，是唯一保住单一全局命名空间与可靠单例身份的位置。

**零参数 `@Use()` + 构建期自动盖章 vs. `@Use(Module, { version?, features? })`。** 在 `@Use()` 上放选项对象会制造两处真相源——TypeScript 类型注解一处、装饰器选项一处。在 AI Agent 参与编写与维护插件的生态里，自由填写的 `version` 与 `features` 字段容易引发幻觉字符串与类型/版本脱节。由构建器从上游 `ifaces.json` 自动盖章契约号（类比 `ld`），保持 TypeScript 类型面为唯一真相源，同时让裸 `import type` 保持完全无副作用。

**单副本上的版本化契约 vs. 树内多副本命名空间（同时安装 `foo@1` 与 `foo@2`）。** v1.0.0 拒绝了在树内按版本后缀并排安装同一个包的两份副本，v2.0.0 保留这一拒绝：进程里依然只有一份 `foo`、一个模块实例，也没有回溯式版本求解器。给接口声明加上契约版本号解决的是另一个更聚焦的问题——让重要底座库能从自己的单份副本里按需暴露旧契约 facade，同时完好保留整树结构化类型检查。

**静态契约声明 vs. 纯运行时动态 resolver。** 没有 `ifaces.json` 静态声明、只有运行时 `resolve(version)` 函数的方案，在接口变类型时无法通过 `checkIfaces` 验证，无法让索引 CI 做静态反向依赖检查，也无法在下载前给出冲突警告。把声明做成静态、把实现分发留给运行时，同时拿到安全性与低实现成本。

**独立插件依赖元数据 vs. 复用 npm `package.json#dependencies`。** 复用 npm `dependencies` 会破坏无 npm 的桌面端安装，把传递依赖藏进 `npm install`（破坏前置同意），绕过发布通道的 `sha512` 校验，还会让 `.project_config.toml` 与模块树实际加载的列表脱节。

**单副本解析 vs. SAT / PubGrub 多版本求解器。** 多版本求解器是为了在历史版本图里搜索并嵌套共存。在单副本安装配合滚动兼容与自愿旧契约的前提下，解析退化为核对当前已装集合、契约版本与可加性 feature 并集——线性、可预测，且报错信息一眼能看懂。

**每个版本一个进程（worker 或子进程隔离）。** 引入进程边界会让每个槽与接口退化成序列化协议，新增一套生命周期管理，并且跨边界之后就丢掉了签名级校验。

**什么都不做。** 冲突依然发生，只是推迟到启动期变成晦涩的模块名重复或类型报错，线上环境也因为缺少 lock 而无法复刻。

## Prior art
[prior-art]: #prior-art

已有生态的分界线在于宿主有没有一张全局按名索引的表，以及在共享单份副本后如何处理向后兼容。

**npm** 走的是没有表的那条路：嵌套 `node_modules` 允许同一个包的多份副本按路径共存，代价是 `instanceof` 失效、单例分裂。值得注意的是 npm 自己也知道这条路在插件场景下走不通，因此专门设计了 `peerDependencies`，要求宿主提供唯一共享副本。

**Cargo** 在同一个 semver 兼容区间内强制统一，只在跨不兼容大版本时允许共存，并在文档中单列 *version-incompatibility hazards* 警告两份 crate 的类型碰面时会出现「expected X, found X」。更直接的对应是 Cargo 的 `links` 键：每个原生库名在整个依赖图里至多一个包，冲突在解析期具名拒绝——与我们的全局命名空间拒绝形状一致。Cargo 同时确立了**可加性 feature 合并**（feature unification）：多个依赖方请求的 feature 取并集编入同一份构建，其生态经验也印证了非可加 feature 会破坏合并这一铁律。

**VS Code** 站在有全局表的一边，与我们的包身份模型最贴近：一个安装里同一个扩展 id（`publisher.name`）只有一份，没有多版本共存，无法兼容的破坏性代际换 id 发布。

**GLIBC 符号版本化**（`memcpy@GLIBC_2.14`）解决了单份共享库的进程内向后兼容：一份 `libc.so` 用符号最后一次改变语义的版本号打标，由链接器在构建期自动记录，应用作者从不手写，使旧二进制不必另装一份 libc 就能跨越语义漂移。

**COM**（`IFoo` / `IFoo2`）提供了接口类型变化时的静态对照：同一个组件实例并排暴露不可变、带静态类型的旧接口与新接口，按旧形状编译的调用方无需加载第二份库就能保持类型安全。

**Stripe API 版本演进**展示了如何控制多版本兼容代码规模：不为每个旧版本复制完整实现，而是用薄薄的链式转换（`v1 -> v2 -> v3`）叠在最新实现之上。

**Helix** 把 tree-sitter grammar 作为纯数据钉死在确切 commit 上——没有链接也没有签名对齐，印证了纯数据贡献不受代码模块版本约束。

**OSGi** 是反面教训：在全局注册表之上靠 per-bundle ClassLoader 强行做多版本共存，换来「同一个类在另一个 bundle 里不是同一个类」的顽疾。

综合起来，本提案取 VS Code 的单副本身份、Cargo `links` 的具名冲突拒绝、COM 与 GLIBC 由链接器自动绑定的静态版本化契约（必要时辅以 Stripe 式薄适配层），以及 Cargo 的可加性 feature 合并，并通过保持 TypeScript 类型面为唯一真相源与三阶段静态检查器，使其对 AI 编写的插件同样稳健。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

1. **无匹配破坏性契约时的默认策略。** 上游发生破坏性更新且未声明兼容某消费方记录的契约版本时，是否一律将其判为 `unsatisfied` 拒绝，还是允许按策略回退到最新版本？默认拒绝更能防静默漂移，具体尺度留待实践中权衡。
2. **freeze 的复刻粒度。** `freeze installation` 是按机器锁死（单份 lock 钉死 `target` 等 `PartitionFeature` 命中结果与 `integrity`，做同机精确复刻），还是拆成 Project 级逻辑 lock（`name@version` + 合并后的可加性 features）加机器级物化 lock（`target` + `integrity`），以支持把冻结的 Project 复刻到不同操作系统或架构的机器上？
3. **原地升级、卸载与 feature 收缩。** 正在使用中的插件原地换版的粒度，以及最后一个请求某依赖或某可加性 feature 的消费方卸载后，服务端是保持现状还是在卸载时提示清理，尚待敲定。
4. **拆安装的长期成本。** 如果「一个不兼容版本集拆一个安装」从逃生口变成常态，Machine 侧的数据根与推送成本需要结合实际重新评估。

## Future possibilities
[future-possibilities]: #future-possibilities

- 在插件页直接展示每个插件已安装的确切版本、生效的 features、来源与 lock 状态。
- 多台 Machine 各有一份供给集时，提供一张「哪台机器跑着哪个版本与 lock」的对照表，让跨机复刻与拆安装更容易操作。
- 若「破坏性版本即新插件」成为常态，目录层可提供谱系约定，把同一作者的 `foo` 与 `foo2` 展示为一条线上的两代。
- 由插件索引 CI 基于静态反向依赖 `checkIfaces` 自动产出兼容性矩阵报告。

## Changes

### v2.0.0

- 新增：四层正交模型，拆分 `plugin.version`、`plugin.dep.<pkg>.version`、`plugin.dep.iface` 与 `freeze installation`（Project 松散表收敛为覆盖所有实际落盘包、带 `sha512` 完整性的正式服务端 lock）。
- 新增：面向 AI 与人类作者的零参数 `@Use()` 契约绑定模型（`gen-ifaces` 从上游 `ifaces.json` 自动盖章契约版本，保持裸 `import type` 零副作用），明确与 npm `package.json#dependencies` 分层，并与 [PRFC-0027](./PRFC-0027-plugin-features.zh.md)（[PR #1957](https://github.com/Prism-Shadow/penguin-harness/pull/1957)）对齐（以 `TargetFeature` 为典型案例）。
- 新增：COM / GLIBC 风格的静态契约版本化（`<包名>#<导出名>@<契约号>`），让重要底座库可在单份已装副本内自愿提供跨越类型变更与语义漂移的旧版兼容，同时保持 `checkIfaces` 静态类型校验。
- 新增：三阶段静态检查器架构（本地构建/检查含提供方 breaking-change 守卫与 npm 边界检查；索引 CI 静态反向依赖 Crater 检查与旧契约行为测试门禁；安装前零下载确认与运行期跨插件 `checkIfaces` / `freeze` 锁完整性校验）。
- 新增：遵循 PRFC-0022 的 `## Invariants` 节，以及 GLIBC / COM / Stripe / Cargo feature 合并的既有实践对照。
- 更新：将背景与配置术语对齐至 PRFC-0003（`.project_config.toml` 松散表、`<root>/plugins/` 前缀与 Index Server `ifaces.json` 提取），并将未决问题聚焦于版本策略与 lock 复刻边界。

### v1.0.0

- 新增：迁入主仓；正文取设计仓的同一版本，与英文版逐节对应。
