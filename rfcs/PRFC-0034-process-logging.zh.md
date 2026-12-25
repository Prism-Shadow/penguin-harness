# PRFC-0034 Process Logging

[English](PRFC-0034-process-logging.md)

- Feature Name: `process-logging`
- Start Date: 2026-12-25
- Category: Harness / Observability

## Summary
[summary]: #summary

本 RFC 定义 PenguinHarness 的**进程日志（process logging）**模型：一个位于 L1 叶子层、通过依赖注入提供的纯文本行契约（`Log`），包含四个级别（`debug`、`info`、`warn`、`error`）、在模块接线期自动完成的**消费方归属绑定**（[PRFC-0001](./PRFC-0001-module.zh.md#guide-level-explanation)）、对齐的格式化行输出，以及细到单个插件、模块组或组件的过滤与静默（`off`）。业务模块和插件注入 `Log` 时不需要手动调用 `scope()` 或管理子 logger：内核在 boot 阶段把每个消费方的运行时身份（组件名、继承的所属插件名、祖先模块路径）交给日志提供方，既防伪造又不向静态 manifest 写入冗余插件字段。进程日志与结构化错误遥测严格分界，同时拒绝为热路径引入惰性闭包参数——高频循环应通过计数、采样或聚合上报，而不是逐行打日志。

## Motivation
[motivation]: #motivation

### 单一 stdout 行接口接不住警告与错误

当进程日志只提供一个落到 stdout 的单方法行接口时，业务库为了保留 stderr 流向和失败语义，仍会绕开它直接调用 `console.warn` 和 `console.error`。这导致进程输出分裂在注入日志和裸 console 调用之间：宿主无法统一格式，单测无法通过一次替换收齐所有诊断输出，运维也无法按域过滤或静默嘈杂模块。

### 手写前缀与裸回调打散了归属权

在框架层没有归属机制时，模块要么在每条消息里手写 `[domain]` 前缀，要么往下层透传裸 `(line: string) => void` 回调。手写前缀在文件间容易漂移，外部插件（[PRFC-0003](./PRFC-0003-plugin.zh.md#guide-level-explanation)）也可以随意伪造别的插件名，日志层更无法可靠识别并静默某个插件或模块子树。

### 过度膨胀的日志框架会与可观测性和热路径冲突

叶子日志契约容易滑向两个误区：

- **向结构化遥测膨胀。** 如果把 `Log` 扩成携带域来源、租户 ID、错误对象的结构化 logger，它会与结构化错误记录和用量统计高度重叠，混淆“现场诊断堆栈”与“需不需要人工介入（`expected` / `unexpected`）”的分类标准，还容易让调用方误以为打了 `log.error` 就已经完成错误上报。
- **为热路径做惰性求值。** 为高频循环增加 `debug(() => ...)` 闭包参数只是假优化：一旦运维打开该级别，逐迭代写日志照样会把 stdout/stderr 打爆并拖垮进程。热路径应使用计数、采样或聚合，而不是行式进程日志。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 四个级别，一份纯文本契约

每个领域模块和插件通过 `@Use()` 注入 `Log`，按四个级别输出纯文本行：

- `debug`：排障用的细粒度诊断信息，默认关闭。
- `info`：正常生命周期里程碑与状态变化，输出到 stdout。
- `warn`：降级路径、跳过项、自动回退或可重试故障，输出到 stderr。
- `error`：未处理异常、关键操作失败或不可自动恢复的步骤，输出到 stderr。

消费方只负责写消息正文，不拼接级别标签，不创建子 logger，也不调用 `scope()`：

```ts
@Component()
export class BackupWorker {
  @Use() private readonly log!: Log;

  run(): void {
    this.log.info("packed archive");
    this.log.warn("skipped symlink");
  }
}
```

### 在接线期自动完成归属

模块树启动时，内核天然知道是谁在注入 `Log`、它的外层祖先模块是谁、以及它是否位于某个插件子树之下。内核不再把同一个无差别的单例直接发给所有消费方，而是允许日志提供方在接线时按消费方身份派生专属句柄。

对消费方而言，声明和调用方式零样板；对运维和开发者而言，每行输出自动携带对齐的级别标签与归属目标：

```text
DEBUG [WorkbenchService] trace enabled for one component
INFO  [backup] packed archive
WARN  [backup] skipped symlink
ERROR [WorkbenchService] reload failed
INFO  ready
```

外部插件显示其所属插件名（`[backup]`），插件内部所有嵌套子模块自动继承；非插件的宿主或内置组件显示其 manifest 组件名（`[WorkbenchService]`）；脱离模块树的直接调用省略目标方括号（`INFO  ready`）。

### 按目标过滤与静默

一行紧凑的过滤规则即可同时控制默认最低级别和局部例外：

```text
info,backup=off,WorkbenchesModule=off,WorkbenchService=debug
```

- `backup=off` 关闭插件 `backup` 内所有组件的日志输出。
- `WorkbenchesModule=off` 关闭该模块组子树下所有组件的日志输出。
- `WorkbenchService=debug` 覆盖外层模块组的限制，单独为该组件打开 `debug`。

被静默的目标会直接拿到共享的空实现句柄，不执行格式化和控制台 I/O。

### 与结构化错误记录的分界

进程日志和结构化错误记录服务不同读者、彼此互补：

- **进程日志**承载实时运行过程与完整异常堆栈，供人眼排障与宿主日志文件采集。
- **结构化错误记录**承载经过 `expected` / `unexpected` 分类、去重、按租户归属截断后的摘要记录，供诊断面板和统计查询使用。

同一个未捕获的请求异常可以同时把完整堆栈写入 `log.error(...)`，并把受控摘要交给错误记录器，两边互不依赖、互不替代。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 叶子层契约

`Log` 接口位于仅依赖模块内核的 L1 叶子包中。契约仅包含四个同步方法——`debug`、`info`、`warn`、`error`——均接收单个字符串参数并返回 `void`。

契约明确不包含：

- `scope()` / `child()` 工厂方法（归属由启动接线决定，不由消费方手工声明）。
- 惰性闭包参数（热路径不应逐条打日志）。
- 结构化上下文或属性对象（结构化错误与用量遥测归属可观测性模块）。
- 墙钟时间戳（时间戳由桌面日志文件、容器运行时或 systemd 等宿主 sink 统一负责；L1 日志不依赖时钟原语，既保持零向上依赖，也保证控制台单测确定性）。

### 内核中的消费方感知接线

为了在不把 `Log` 硬编码进核心内核、也不向静态 manifest（`ifaces.json`）注入冗余字段的前提下实现自动归属，模块内核（[PRFC-0001](./PRFC-0001-module.zh.md#reference-level-explanation)）引入两个最小运行时原语：

1. **运行时子树归属标签（`plugin`）**：插件加载器在构建插件根模块定义时附加运行时 `plugin` 名称；启动扁平化遍历模块树时，后代节点自动继承最近的 `plugin` 标签。该标签仅存在于运行时模块定义中，绝不序列化进静态 manifest。
2. **按消费方派生的提供方钩子（`resolveFor`）**：模块或组件实例可选择实现生命周期钩子 `resolveFor(alias, consumer)`，供启动器在为每个 `@Use()` 依赖接线时调用。`consumer` 描述包含：
   - `name`：消费节点的 manifest 名称。
   - `plugin`：所属插件名（当消费方位于已加载的插件子树内时）。
   - `path`：从根到消费节点的模块路径（由模块树祖先链推导）。

接线语义：

- 未实现 `resolveFor` 或钩子返回 `undefined` 的提供方保持原有共享实例行为不变。
- 当模块通过 `exports` 转发子组件接口（如 `LogModule` 导出 `ConsoleLog` 的 `Log`）时，接线沿导出链穿透到底层提供组件并调用其 `resolveFor`。
- 测试替身替换日志组件时无需实现 `resolveFor`，启动器直接回退到替身实例本身。
- 静态接口生成器将 `resolveFor` 视为内核生命周期钩子（与 `setup`、`park`、`migrations` 同级），不将其投射进接口契约表。

### 目标选择、格式化与流分流

默认控制台提供方按以下规则派生绑定句柄：

- **目标标签**：优先使用 `consumer.plugin`，缺失时使用 `consumer.name`；脱离接线的直接调用省略目标方括号。
- **行格式**：固定 5 字符宽的大写级别标签（`DEBUG`、`INFO `、`WARN `、`ERROR`），存在绑定目标时接 `[target]`，最后接消息正文。
- **流分流**：`debug` 走控制台调试流（stdout），`info` 走 stdout（`console.log`），`warn` 与 `error` 走 stderr（`console.warn` 与 `console.error`）。

### 过滤规则与边界情况

过滤规则为逗号分隔的表达式，可来自提供方显式选项或环境变量 `PENGUIN_LOG`（默认 `info`）：

- 裸级别词（`debug`、`info`、`warn`、`error`、`off`）设置默认最低级别。
- `target=level` 为精确目标名设置最低级别。
- 消费方的匹配优先级从最具体到最宽泛依次为：
  1. `consumer.name`（组件自身）
  2. `consumer.plugin`（所属插件，若存在）
  3. `consumer.path` 中的祖先模块，从最近父级向上至根
  4. 默认最低级别（未指定时为 `info`）
- **非法输入容错**：空片段、未知级别词或畸形键值对会被静默忽略，环境变量拼错绝不会阻断进程启动。
- **禁用级别**：目标解析为 `off` 时，`resolveFor` 直接返回共享空句柄；低于生效阈值的调用立即返回，不拼接字符串也不写控制台。
- **非 DI 辅助函数**：模块树外的纯工具函数通过接收外层组件传入的 `Log` 句柄继承归属，而不是直接调用全局 `console.*`。

## Invariants
[invariants]: #invariants

### Attribution follows wiring, not caller strings

> 已接线模块发出的每一行日志都由启动期模块树的运行时归属与路径决定，而不是由调用方手写的 scope 字符串或静态 manifest 标注决定。

归属属于内核在启动期已经掌握的模块身份视图。把它留在接线层而不是调用点，可以防止外部插件伪造其他插件标签、避免业务代码反复手写 `[domain]` 前缀，并保持静态 `ifaces.json` 不被运行时归属元数据污染。破坏该不变量会退回不可过滤的自由文本，或把运行时归属塞进静态契约表。

### Text stream stays distinct from structured error telemetry

> 进程日志只承载纯文本行与完整堆栈，不负责持久化、去重或分类结构化错误记录；结构化错误遥测也不替代进程日志保存诊断堆栈。

进程文本流与结构化错误记录面向不同消费场景：人眼和宿主日志文件需要连续文本与完整堆栈，诊断看板和统计需要有界、分租户、按 `expected`/`unexpected` 归类的结构化事实。把二者混为一谈会导致上下文协议重复、级别与人工介入分类冲突，还会迫使 L1 叶子包向上耦合可观测性层。

### Zero upward dependencies in the logging leaf

> 进程日志契约仅依赖模块内核，不导入任何领域包、时钟原语或宿主文件 sink。

日志位于依赖 DAG 最底层，所有 L1+ 领域库和插件都可以安全注入 `Log` 而不产生循环依赖。一旦在叶子契约里引入时钟、配置存储或轮转文件写入，就会破坏分层隔离并让单测耦合宿主状态。

### Hot paths are not logged line-by-line

> 高频执行循环通过计数、采样或聚合摘要报告状态，而不是逐迭代输出进程日志行，因此日志契约保持即时求值与纯字符串参数。

热循环里逐条写日志只要打开级别就会瞬间打爆 stdout/stderr，惰性闭包无法改变这一事实。坚持纯字符串契约可以避免误导性的惰性日志逃生口，促使热路径诊断走正确的指标或采样原语。

## Drawbacks
[drawbacks]: #drawbacks

- **单组件内部粒度较粗。** 没有 `log.scope(...)` 时，同一个 `@Component` 内部的两个辅助逻辑共享该组件的归属，除非拆成独立组件或在消息文案中自行区分。
- **内核接线模型略有扩展。** 在模块启动期增加 `resolveFor` 使内核略微超出纯共享单例模型，增加了一条需要内核维护者理解并测试的生命周期约定。
- **过滤规则在启动期求值。** 在 `resolveFor` 阶段一次性解析阈值保持了稳态调用极轻，但若要在不重启或不经 HMR 重装配的情况下在线切换级别，还需后续引入动态查询层。
- **非 DI 工具函数仍需显式透传。** 游离在 DI 树外的纯函数仍需调用方把 `Log` 传进去，才能保持归属与可测性。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **维持单一 `line(text)` 方法。** 否决原因：无法保留 stdout/stderr 语义，也接不住 `console.warn` 与 `console.error`，警告和错误会长期散落在裸 console 调用里。
- **提供显式 `log.scope(name)` / 子 logger 接口。** 否决原因：每个消费方都要手写一遍派生样板，外部插件可能伪造他人 scope 名，且接口被迫携带子 logger 状态。
- **在 `ifaces.json` 的每个模块条目里写入 `plugin` 字段。** 否决原因：插件归属在启动期已由加载器和模块树完整掌握，在数百个静态 manifest 条目里重复抄写只是冗余膨胀。
- **加入结构化字段（`log.error(msg, ctx)`）或惰性闭包（`log.debug(() => ...)`）。** 否决原因：结构化错误归属应留在可观测性模块；惰性闭包掩盖不了热路径开启后打爆 stdout 的根本问题。
- **维持现状不做改动。** 放任 `Log` 停留在单方法 stdout 壳子，大部分领域库将继续混用 `console.warn`/`console.error` 与零散的 `(line) => void` 回调，无法按插件静默或统一格式。

## Prior art
[prior-art]: #prior-art

- **VS Code（`ILogger` / `ILoggerService`）** 为每个内置子系统和外部扩展分配独立 logger，支持各自调节日志级别直至 `Off`，而把文件轮转留在宿主实现层。本 RFC 借鉴了这种由框架分配隔离句柄与 `off` 静默的思路，并直接借助 PenguinHarness 的模块树完成绑定，无需额外维护 logger 工厂注册表。
- **Rust `tracing` 与 `RUST_LOG`** 将极薄的前端 facade 与可插拔宿主订阅器分离，并以 `default,target=level` 紧凑过滤语法（`info,module=off,other=debug`）广受认可。本 RFC 采用了同一过滤语法，同时在 L1 保持纯字符串契约。
- **Go `log/slog`** 将面向调用方的 logger 方法与可替换后端 handler 彻底解耦，使业务库只依赖轻量前端。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **内置域模块组的展示目标名。** 静态挂载在平台树下的内置域组件目前显示组件名（如 `[WorkbenchService]`），动态加载的插件显示插件名（如 `[backup]`）。在所有内置库全部转为独立插件加载前，是否需要为静态域组同时显示组/插件前缀，还是保持组件名？
- **运行时热切换过滤级别。** 默认控制台提供方是否需要支持不重启、不经 HMR 重装配的在线调级（如经管理设置页或 CLI 命令），还是保持在启动与 HMR 重装配时生效？
- **历史手写前缀的清理方式。** 现有领域库里仍残留不少手写 `[domain]` 前缀，在过渡期会出现双重标签（`[WorkbenchService] [workbenches] ...`）。应直接在各调用点逐步删掉，还是在格式化阶段做过渡去重？
- **明确非目标。** 日志文件轮转与落盘（归属桌面壳等宿主层）、结构化 JSON 导出、分布式 trace/span 上下文传播以及浏览器端 UI 日志均不在本 RFC 范围内。

## Future possibilities
[future-possibilities]: #future-possibilities

- **运行时日志级别控制面。** 管理设置页或 CLI 命令可以复用同一套目标词汇（`backup=debug`、`WorkbenchesModule=off`），动态调整单个插件或组件的日志级别。
- **可插拔宿主 sink。** 容器部署或本地开发环境可以在 `Log` 背后替换为 NDJSON 格式化器、TTY 着色器或直接写入桌面日志文件的实现，而无需改动任何领域库或插件。
- **内置域与外部插件归属完全统一。** 随着剩余领域库逐步转为独立插件装载，所有内置域将通过同一加载器自动获得插件级归属，无需额外配置。

---

## Changes

### v1.0.0

- 初始版本
