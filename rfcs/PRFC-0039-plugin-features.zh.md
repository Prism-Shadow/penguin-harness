# PRFC-0039 插件特性

[English](PRFC-0039-plugin-features.md)

- Feature Name: `plugin-features`
- Start Date: 2026-11-29
- 相关: PRFC-0001「Module」、PRFC-0003「插件」、PRFC-0005「插件的版本」、PRFC-0010「插件的机器一致性与热加载」、PRFC-0022「RFC 不变量」

## Summary

[summary]: #summary

本 RFC 为 PenguinHarness 插件定义了一套**集合论类型的特性系统（Set-Theoretic Typed Features）**与**基于门面插件（Facade Plugin）的静态条件依赖展开机制**。索引层（`index.json` / `manifest.toml`）不引入多产物矩阵，始终维持「一个 `name@version` 对应唯一一份 tarball」，与 npm 保持完全同构；插件通过 `@Component` / `@Module` 静态声明两类特性——可并集叠加的 **`AdditiveFeature`** 与强制显式命名空间的互斥划分分类器 **`PartitionFeature`**（如 `target`、`os`）——以及带可选 `depMatrix` 的 **`Deps`** 组件，经 `penguin-gen-ifaces` 投影进包自带的 `ifaces.json`。Index Server 在入库时提取并分发 `ifaces.json`（与 `icon.svg`、`README.md` 同路），使安装面在下载任何 tarball 之前就能一次性静态展开全部依赖并送入统一确认 Dock，无需两阶段安装。市场层另提供极简扁平原子 **`tags`**（如 `internal`、`target:linux-x64`）纯作展示过滤与外部市场（如 npm）轻量转换，绝不作为安装门槛。

## Motivation

[motivation]: #motivation

PenguinHarness 插件在向跨平台原生二进制（如 `@penguinharness/agent-state-git` 的 dugite、`@penguinharness/computer-use` 的 `agent-desktop`）与可选重型子能力（如 OCR、GPU 加速后端）演进时，面临四重张力：

1. **胖包膨胀 vs 索引复杂化**：把所有平台的原生二进制打进单一包会导致体积暴涨；但若在 `index.json` / `manifest.toml` 引入「同 `name@version` 多 tarball 变体矩阵」，不仅破坏与 npm（单版本单 tarball）的对称性、迫使安装链反转渠道优先级，还会在多维度下引发 $2^N$ 产物组合爆炸。
2. **静态可审计与单次确认**：若让插件脚本在运行时动态调用 `requestInstall()` 按需装包，会打破 PRFC-0003 的零代码静态检查原则与统一 Dock「零静默下载、单次全量确认」的交互底线。
3. **同一组件的多实现可预测性**：如果允许下游插件请求互斥的构建变体，或在同一个 `@Component` 里通过零散的动态 `import()` 互相覆盖实现，在单进程单副本模型下会造成严重的冲突与不可预测行为。
4. **复杂平台分类与未来未知分类的演进**：现实中存在 `os:posix`、`env:cygwin`、`os:win32 && !env:cygwin` 等复合分类，以及未来尚未预知的新环境维度，不能靠死板字符串拼接，也不能为了灵活性引入病态的图灵完备 DSL 或安装前任意脚本执行。

将 **插件特性（Plugin Features）** 独立成篇 RFC，使 **PRFC-0005（插件的版本）** 可以直接引用本规范中的特性与分类器模型（例如以 `TargetFeature` 为典型案例），而自身聚焦于版本解析、锁定（Server Lock）与升级治理。

## Guide-level explanation

[guide-level-explanation]: #guide-level-explanation

### 核心心智模型

1. **Facade 自己组织模块，没有魔法 Redirect**：
   一个需要按平台或按能力拆分的插件，对外发布为一个极轻的 **Facade 插件**（例如 `@penguinharness/agent-state-git`），把重型平台二进制或可选子能力拆成独立的普通插件/组件包（例如 `@penguinharness/agent-state-git-linux-x64`）。宿主不提供任何隐式 `redirect` 机制——宿主只负责按 `ifaces.json` 静态展开并安装对应依赖包，运行时由 Facade 自己组织使用这些模块或动态 `import` 对应包。
2. **两类集合论特性**：
   - **`AdditiveFeature`（幂集 / 并集 $\cup$）**：成员可同时启用、互不排斥，不进入 `depMatrix`，不会引发 $2^N$ 产物爆炸。细分为两类：
     - `kind: "additive"`：可加代码/能力面（如 `ocr`），允许下游插件通过类型导入隐式请求，构建期必须可证明向后兼容；
     - `kind: "config"`：用户/机器配置变体（如 `cpu` / `cuda`），只能由用户或机器配置决定，严禁下游插件代码强绑。
   - **`PartitionFeature`（互斥划分 / 环境分类器）**：必须声明显式 `namespace`（如 `target`、`os`），实现零依赖、纯只读、按机可缓存的 `check(ctx, name)`；在表达式中必须以 `ns:value` 形式引用（如 `target:linux-x64`、`os:linux`）。**Phase 1 仅支持宿主内置的 `PartitionFeature` 进入 `depMatrix`。**
3. **单次静态展开、完整性双锁与零两阶段安装**：
   开发者向索引提交插件后，Index Server 在校验 tarball 的 `sha512` 后自动提取 `icon.svg`、`README.md` 与 **`ifaces.json`**，并把 `ifaces.json` 自身的 **`ifacesIntegrity`（`sha512-...`）** 一并写入 `index.json`。用户在市场点「安装」时，客户端先拉取并校验极轻的 `ifaces.json`，结合目标机 `PartitionFeature` 与请求的 `AdditiveFeature` 静态算出完整依赖清单，一次性放进下载确认 Dock；待 tarball 解包后再次核验包内 `ifaces.json` 与前置确认摘要一致，彻底堵死镜像篡改与两阶段安装。此外，由于平台子包通过 `ifaces.json#deps` 而非 npm `optionalDependencies` 展开，门面与子包均无运行时 npm 依赖，天然兼容无 npm 桌面端直装（`direct-install`）。

---

### 典型用法示例

#### 示例 1：纯平台拆分（`TargetFeature`，PRFC-0005 引用典例）

`@penguinharness/agent-state-gix`（以及类似的原生二进制插件）将各平台编译好的 `.node` / 原生二进制拆为独立内部包，仅通过内置 `TargetFeature` 展开。Linux 动态链接的原生二进制区分 `gnu`（glibc）与 `musl`，因此 `TargetFeature` 在 Linux 上支持三段目标（`linux-x64-gnu` / `linux-x64-musl`）并与非 Linux 二段目标（`darwin-arm64` / `win32-x64`）并存：

```ts
import {
  Component,
  TargetFeature,
  definePlugin,
  type Deps,
} from "@prismshadow/penguin-core/plugin";

@Component({
  depMatrix: [TargetFeature],
  deps: [
    { package: "@penguinharness/agent-state-gix-linux-x64-gnu@0.1.0", when: "target:linux-x64-gnu" },
    { package: "@penguinharness/agent-state-gix-linux-x64-musl@0.1.0", when: "target:linux-x64-musl" },
    { package: "@penguinharness/agent-state-gix-darwin-arm64@0.1.0", when: "target:darwin-arm64" },
    { package: "@penguinharness/agent-state-gix-win32-x64@0.1.0", when: "target:win32-x64" },
  ],
})
class AgentStateGixDeps implements Deps {}

export default definePlugin({
  modules: [AgentStateGix, AgentStateGixDeps],
});
```

`Deps` 属于纯构建期元数据声明角色，不需要为了挂载它额外套一层无意义的 `RootModule`；`penguin-gen-ifaces` 会将其投影到顶层 `depMatrix` / `deps` 字段中，而不必在运行期实例化一个空组件。

该插件没有用户可选特性，因此在 `.project_config.toml` 中仍保持最简写法：

```toml
[plugins]
"@penguinharness/agent-state-gix" = "*"
```

#### 示例 2：可加能力面 + 零参数 `@Use()` 自动推导（Interface-per-Feature）

提供方 `@penguinharness/vision` 将可加能力 `ocr` 暴露为独立具名接口 `VisionOcr`（子路径 `@penguinharness/vision/ocr`）：

```ts
// 提供方：@penguinharness/vision/src/index.ts
@Component({
  features: {
    ocr: { kind: "additive", title: "OCR", ifaces: [VisionOcr] },
  },
})
class VisionCapabilities implements AdditiveFeature {}

@Component({
  depMatrix: [TargetFeature],
  features: [VisionCapabilities],
  deps: [
    { package: "@penguinharness/vision-ocr-linux-x64@1.0.0", when: "ocr && target:linux-x64" },
    {
      package: "@penguinharness/vision-ocr-darwin-arm64@1.0.0",
      when: "ocr && target:darwin-arm64",
    },
  ],
})
class VisionDeps implements Deps {}
```

消费方 `@example/doc-reader` 在代码中**不写任何 `features` 字符串**（开发期将 `@penguinharness/vision` 列入 `devDependencies`）：

```ts
// 消费方：@example/doc-reader/src/index.ts
import { Component, Use, definePlugin } from "@prismshadow/penguin-core/plugin";
import type { VisionOcr } from "@penguinharness/vision/ocr";

@Component()
export class DocReader {
  @Use() private readonly ocr!: VisionOcr;
}

export default definePlugin({ modules: [DocReader] });
```

构建时 `tsc` 校验接口拼写与存在性，`penguin-gen-ifaces` 读取上游 `ifaces.json` 自动反推出最小所需 feature 集合并写入消费方 `ifaces.json`：

```json
"deps": [{ "package": "@penguinharness/vision@1.0.0", "features": ["ocr"] }]
```

_(仅无代码的纯内容插件，如纯 Skill，在 `Deps` 组件中显式声明 `{ package: "@penguinharness/vision@1.0.0", features: ["ocr"] }`，构建期对照上游 `kind: "additive"` 白名单校验。)_

#### 示例 3：用户/机器可选加速后端 + 复杂平台分类（严禁强绑后端）

硬件/执行后端（如 `cpu` vs `cuda`）属于用户或机器配置抉择，**绝不能**作为 `kind: "additive"` 暴露给下游 `import`：

- **反例**：`import { GPUFeature } from "@example/reranker/gpu"`（通用消费方强绑硬件，破坏可移植性并剥夺机器与用户决策权）。
- **正例**：通用消费方面向统一接口在运行时声明优先级与回退列表，例如 `reranker.run({ accelerators: [GPU, CPU] })`；各后端作为可共存的 `kind: "config"` `AdditiveFeature` 注册到统一提供方插槽，由用户或机器表选择安装。若某个插件本质上就是面向特定硬件的专用工具（如 CUDA 性能分析器），则应直接通过零参数 `@Use()` 依赖该硬件后端的独立服务接口，而非滥用 `kind: "config"` 特性导入。

```ts
@Component({
  features: {
    cpu: { kind: "config", default: true, title: "CPU" },
    cuda: { kind: "config", title: "CUDA (NVIDIA GPU)" },
  },
})
class ComputeRuntimeFeature implements AdditiveFeature {}

@Component({
  depMatrix: [OsFeature, EnvFeature],
  features: [ComputeRuntimeFeature],
  deps: [
    // cpu 与 cuda 均为 AdditiveFeature，可并存，不进入 depMatrix
    { package: "@example/reranker-cpu@1.2.0", when: "cpu" },
    { package: "@example/reranker-cuda-posix@1.2.0", when: "cuda && os:posix" },
    { package: "@example/reranker-cuda-cygwin@1.2.0", when: "cuda && env:cygwin" },
    { package: "@example/reranker-cuda-win32@1.2.0", when: "cuda && os:win32 && !env:cygwin" },
  ],
})
class RerankerDeps implements Deps {}
```

配置中仅记录用户选择的非内置特征，支持共享表配置与单机覆盖：

```toml
[plugins]
"@example/reranker" = { version = "1.2.0", features = ["cpu"] }

[plugins.Xk3v9Qa_bT2mLp0z]
"@example/reranker" = { version = "1.2.0", features = ["cpu", "cuda"] }
```

#### 示例 4：市场隐藏与扁平过滤标签

`@penguinharness/agent-state-git-linux-x64` 作为普通包提交到索引仓库，并在 `manifest.toml` 中标注：

```toml
tags = ["internal", "target:linux-x64"]
```

市场默认视图滤掉 `internal` 包以及与当前查看机器不匹配的平台包；用户通过 Tag Filter 勾选 `internal` 或指定平台标签即可强制查看，且 **`tags` 仅作展示过滤，绝不阻止安装**。

---

## Reference-level explanation

[reference-level-explanation]: #reference-level-explanation

### 1. 类型与 `@Component` 声明模型

在 `@prismshadow/penguin-core/plugin` 中提供三类受控角色接口（对应的元数据均须为静态字面量或包内符号引用，供 `gen-ifaces` 无执行提取）：

#### 1.1 `AdditiveFeature`

```ts
export interface AdditiveFeatureEntry {
  readonly kind: "additive" | "config";
  readonly default?: boolean;
  readonly title?: string;
  readonly titleZh?: string;
  /** 仅 kind === "additive" 允许声明：归属该 feature 的具名接口类或可选模块类。 */
  readonly ifaces?: readonly IfaceClass[];
  readonly modules?: readonly ModuleClass[];
}
```

- **类型门禁**：`kind: "config"` 在 TypeScript 类型层面不允许携带 `ifaces` 字段，从编译期堵死后端变体被做成 `Interface-per-Feature`。
- **可加性证明**：对每个 `kind: "additive"` 特性 `F`，构建期检查器调用 `checkIfaces` 静态证明 `Base + F` 下所有原有接口结构可赋值给 `Base`（不删改、不缩窄原有契约）。

#### 1.2 `PartitionFeature`

```ts
export interface PartitionFeatureMeta {
  /** 强制显式命名空间，遵循 NS 词法规则（如 "target"、"os"、"env"）。 */
  readonly namespace: string;
  /** 可选静态白名单，供 gen-ifaces 无执行检查 value 合法性。 */
  readonly values?: readonly string[];
  /** 可选静态安全正则，仅作 parse 后的 value 合法性 check，绝不参与 FeatureExpr 解析。 */
  readonly pattern?: string;
}

export interface PartitionProbeCtx {
  /** 机器级纯只读缓存槽，避免重复系统探测。 */
  cached<T>(key: string, compute: () => T): T;
}

export interface PartitionFeature {
  /** 零外部依赖、纯只读、按机可缓存的判定函数。 */
  check(ctx: PartitionProbeCtx, name: string): boolean | Promise<boolean>;
}
```

- **内置分类器（Phase 1）**：`depMatrix` 仅允许引用核心提供的内置 `PartitionFeature`（如 `TargetFeature`（`namespace: "target"`，同时支持二段目标 `darwin-arm64` / `win32-x64` / `linux-x64` 与 Linux 三段 libc 目标 `linux-x64-gnu` / `linux-x64-musl`，并与 npm `package.json#libc` 的 `"glibc"` / `"musl"` 拼写衔接）、`OsFeature`（`namespace: "os"`）、`ArchFeature`（`namespace: "arch"`）、`LibcFeature`（`namespace: "libc"`），按需扩展 `EnvFeature` 等）。
- **双层缓存**：分类器内部通过 `ctx.cached(...)` 缓存底层探测结果（如 triple / libc，在 Node 上优先零子进程读取 `process.report.getReport()`）；宿主求值器额外按 `(ns, name)` 缓存 `check()` 布尔返回值。

#### 1.3 `Deps`

```ts
export interface DepEntry {
  /** 包名（可带精确版本 "name@version"，如同步发版的平台子包；不带版本时与 PRFC-0005 的版本基线约束衔接）。 */
  readonly package: string;
  /** 可选条件：单条 FeatureExpr 字符串，或数组（隐式 && 连接）；省略表示无条件。 */
  readonly when?: string | readonly string[];
  /** 可选：请求上游包的 additive features（纯内容插件显式使用；代码插件由 gen-ifaces 自动反推）。 */
  readonly features?: readonly string[];
}

export interface DepsMeta {
  /** 本组件允许在 when 中使用的 PartitionFeature 分类器列表；禁止重复 namespace。 */
  readonly depMatrix?: readonly ModuleClass[];
  /** 本组件在 when 中引用的本包 AdditiveFeature 类列表。 */
  readonly features?: readonly ModuleClass[];
  readonly deps: readonly DepEntry[];
}
```

无 `depMatrix` 的 `Deps` 组件表示纯可加（或无条件）依赖；含 `depMatrix` 的组件仅允许在其 `when` 中引用已声明的 `PartitionFeature` 命名空间。纯元数据角色类（仅实现 `Deps` 或 `AdditiveFeature`、自身无业务运行时行为）由 `penguin-gen-ifaces` 投影进顶层 `features` / `depMatrix` / `deps` 后即可作为构建期声明，无需在运行期强制实例化或包裹哑 `RootModule`。

---

### 2. `FeatureExpr` 语法、Parser 与防病态规范

`parseFeatureExpr` 与 `evalFeatureExpr` 实现于 `@prismshadow/penguin-core`，由 `gen-ifaces`、Index Server 与服务端安装器三端共用。

#### 2.1 两阶段职责隔离

- **Stage 1（`parseFeatureExpr` — 全局固定，插件不可干预）**：统一的词法器与手写 LL(1) 递归下降解析器，将字符串解析为 `FeatureExpr` AST。**`FeatureExpr` 的词法与语法完全不受任何 `PartitionFeature` 的 `pattern` 控制。**
- **Stage 2（语义 `check` — 事后按 `ns` 校验）**：对 AST 中的每个 `{ op: "partition", ns, value }`，先确认 `ns` 在 `depMatrix` 中声明，再把已通过词法白名单的纯字符串 `value` 交给对应 `PartitionFeature` 的 `values` / `pattern` 做静态合法性检查。

#### 2.2 词法规则（与操作符字符绝对隔离）

表达式保留操作符字符集合为 `{ &, |, !, (, ), : }` 及空白字符，严禁出现在任何标识符、值或 `pattern` 中：

| 词法单元 | 合法正则                      | 附加约束                                           |
| -------- | ----------------------------- | -------------------------------------------------- |
| `NS`     | `^[a-z][a-z0-9-]{0,31}$`      | 不可与保留词冲突                                   |
| `VALUE`  | `^[a-z0-9][a-z0-9._-]{0,63}$` | 严禁 `&`、`\|`、`!`、`(`、`)`、`:` 及空白          |
| `IDENT`  | `^[a-z][a-z0-9-]{0,63}$`      | 禁止使用保留词 `and`、`or`、`not`、`true`、`false` |

#### 2.3 正式文法（LL(1)，零回溯，$O(n)$ 时间）

```ebnf
expr     := or_expr EOF
or_expr  := and_expr ( "||" and_expr )*
and_expr := unary ( "&&" unary )*
unary    := "!" primary              (* 文法级禁止 !!x / !!!x 连续否定 *)
          | primary
primary  := "(" or_expr ")"
          | atom
atom     := NS ":" VALUE             (* PartitionFeature，强制显式 namespace *)
          | IDENT                    (* AdditiveFeature，本包裸名 *)
```

- **运算符优先级（高 → 低）**：`()` > `!` > `&&` > `||`。
- **明确拒绝的病态输入**（均返回带列号的语法错误）：
  - 单字符与畸形操作符：`&`、`|`、`&!`、`|!`、`!&`、`!|`；
  - 连续否定：`!!cuda`、`!!!os:linux`；
  - 冒号畸形：`a:b:c`、`:linux`、`target:`、`target: linux`；
  - 空结构与悬空运算符：`""`、`()`、`a &&`、`&& a`、`a || && b`、`a!`、`a b`；
  - 英文逻辑词误用：`a and b`、`not a`（命中保留词，明确报错提示改用 `&&` / `||` / `!`）；
  - 比较符与通配符：`>=`、`==`、`*`、`?`；
  - 超限防护：单条表达式长度 ≤ 256 字符、AST 节点 ≤ 32 个、括号嵌套深度 ≤ 8 层。
- **`PartitionFeature.pattern` 护栏**：声明静态 `pattern` 时，`gen-ifaces` / 核心注册表须校验其为安全正则（无灾难性回溯 ReDoS），且禁止包含或接受 `&`、`!`、`|`、`(`、`)`、`:` 与空白字符。

#### 2.4 AST 与 `ifaces.json` 投影格式

```ts
export type FeatureExpr =
  | { op: "and"; args: readonly FeatureExpr[] }
  | { op: "or"; args: readonly FeatureExpr[] }
  | { op: "not"; arg: FeatureExpr }
  | { op: "partition"; ns: string; value: string }
  | { op: "additive"; name: string };
```

`gen-ifaces` 通过校验后，将 `when`（含数组简写）序列化为唯一规范格式字符串写入 `ifaces.json`：

```json
{
  "hash": "...",
  "ifaces": {},
  "types": {},
  "modules": {},
  "plugin": { "modules": ["Reranker", "RootModule"], "replaces": [] },
  "features": {
    "cpu": { "kind": "config", "default": true, "title": "CPU" },
    "cuda": { "kind": "config", "title": "CUDA (NVIDIA GPU)" }
  },
  "depMatrix": ["os", "env"],
  "deps": [
    { "package": "@example/reranker-cpu@1.2.0", "when": "cpu" },
    { "package": "@example/reranker-cuda-posix@1.2.0", "when": "cuda && os:posix" },
    { "package": "@example/reranker-cuda-cygwin@1.2.0", "when": "cuda && env:cygwin" },
    { "package": "@example/reranker-cuda-win32@1.2.0", "when": "cuda && os:win32 && !env:cygwin" }
  ]
}
```

#### 2.5 求值语义

- **短路求值**：`&&` 与 `||` 短路执行，避免不必要的 `PartitionFeature.check()` 调用。
- **未知 `namespace` 安全降级为 `false`**：当旧版 harness 尚未内置某个新 `PartitionFeature`（例如尚不认识 `env`）时，`env:cygwin` 求值为 `false` 而非抛出异常——因此 `os:win32 && !env:cygwin` 在旧版 harness 上会安全求值为 `true && !false = true`，优雅降级到默认 Windows MSVC 实现。

---

### 3. Index Server 提取与市场 `tags`

#### 3.1 Index Server 提取 `ifaces.json` 与完整性双锁

- `penguin-harness-plugins` 的 `src/assets.ts` 将提取清单从 `["icon.svg", "README.md"]` 扩展为 `["icon.svg", "README.md", "ifaces.json"]`，资产缓存目录按 tarball 的内容 `integrity`（而非仅 `name/version`）寻址，避免缓存串用或漏提无图标/无 README 的内部子包。
- 提取完成后，Index Server 对 `ifaces.json` 字节计算 **`ifacesIntegrity`（`sha512-...`）**，并在 `index.json` 行上仅附加轻量的 `ifaces` URL 与 `ifacesIntegrity`（不把 `ifaces.json` 正文内联进 `index.json`）。
- **下载前与解包后双校验**：客户端在静态展开与展示确认 Dock 前，必须先校验所拉取 `ifaces.json` 与 `ifacesIntegrity` 一致（防止镜像/中间人在确认前伪造 `deps`）；在下载并解包 tarball 后，还必须校验包内 `package/ifaces.json` 仍与同一 `ifacesIntegrity` 一致，否则立即移除并拒绝安装。
- 独立 Index Server 可在此基础上对已提取的 `ifaces.json` 做预索引/预处理，提供加速的依赖与特性展开查询接口，实现下载前一次性解析，无需两阶段安装。

#### 3.2 市场 `tags` 与外部市场 Converter

- 在 `manifest.toml` 与 `IndexDocumentEntry` 中新增可选的扁平原子数组 `tags?: string[]`（独立于自由文本 `keywords`）：
  - 允许的项仅限两类：**封闭系统可见性标签**（`vocabulary.ts` 维护，当前为 `"internal"`）与**简单扁平 `ns:value` 原子标签**（如 `os:linux`、`arch:x64`、`libc:musl`、`target:linux-x64`）。
  - **严禁在 `tags` 中写入 `FeatureExpr` 布尔运算符**（`&&`、`||`、`!`、`()`），以保证跨市场 converter 的极简性与界面可过滤性。
- **职责边界**：`tags` 仅作**市场发现与视图过滤**，**绝不是安装门槛**——只要用户通过 Tag Filter 显式筛出、直接指定包名或经由 `ifaces.json` 依赖展开，安装器不得因 `tags` 拒绝安装。
- **默认可见性规则**：
  - 含 `internal` → 市场默认隐藏，勾选 `internal` 过滤开关后强制显示；
  - 含 `ns:value` 平台原子标 → 按当前查看机器的对应 `PartitionFeature` 求值，不匹配时默认隐藏，切换「显示全部平台」或显式过滤该标签时强制显示。
- **npm-to-penguin 及外部市场转换规则**：
  - 注意：`target:linux-x64` 因含 `:`（`encodeURIComponent(":")` 为 `"%3A"`）**不是合法 npm dist-tag**。
  - 从 npm `package.json` 转换时：`os` / `cpu` / `libc` 单值直接映射为 `os:*` / `arch:*` / `libc:*`（必要时合成 `target:*`）；`keywords` 中的 `"penguin-internal"` 映射为 `internal`。
  - 若需与 npm dist-tag 互转：利用 `NS` 不含 `.` 的词法特性，以**首个 `.` ↔ `:`** 作为 100% 无损双射（`target:linux-x64` ↔ `target.linux-x64`，满足 `encodeURIComponent(tag) === tag`）。
  - 从 GitHub `topics`（仅 `[a-z0-9-]+`）转换时：按有限已知前缀（`os-`、`arch-`、`target-`）切分即可。

---

### 4. 配置记录、多机同步、Consent 与 Server Lock（与 PRFC-0005 衔接）

1. **`.project_config.toml`（`packages/core/src/state/project-config.ts`）**：
   - `PluginRequirement` 扩展为 `{ version?: string; features?: string[] }`，仅存储用户显式选择的非内置特性（不记录 `PartitionFeature`，不记录自动展开的 backing package）。
   - 修复 `isMachineTable(key, value)` 的判别逻辑：不可仅凭 `!("version" in value)` 判定机器表（防止只含 `features` 且包名恰好为 16 字符的插件条目被误判为 `[plugins.<machineId>]`），序列化表形式时同时支持显式写出 `version = "*"` 或基于已知 `PluginRequirement` 键集合识别。
2. **多机同步（`packages/server/src/machines/plugins-sync.ts`）**：
   - `WantedPlugin` 与 `POST`/`PUT /plugins/installed` 携带用户选择的 `features` 并在 parity 对比时计入 `features` 变更；
   - 远端机收到列表后，使用本机的 `PartitionFeature` 上下文自行展开并安装适配本机的 backing package。
3. **统一 Dock 与防静默提权（`PluginBatchInstallModal`）**：
   - 保持一行一个包，不展开二级树状折叠；
   - 若安装新插件 A 导致**已安装的上游插件 B 需要开启新 feature**（无论是否伴随新增 backing package），必须将 B 的特性变更与新增包一并列出在本次 `PluginBatchInstallModal` 中（标注 `requiredBy: A`），经用户确认后方可执行，杜绝静默提权。
4. **Server Lock 与垃圾回收（与 PRFC-0005 衔接）**：
   - Server Lock（`freeze installation`）记录每台机器最终合并后的完整 `features` 集合（含本机解析的 `PartitionFeature` 命中结果）及全部实际落盘包（含 Facade 与 backing packages）的精确版本与 `sha512` `integrity`。
   - 卸载 Facade 或切换 `config` feature 时，宿主按所有 Project 的静态展开闭包自动清理不再被引用的 backing package；同版本切换 feature 时避免因版本号相同而短路跳过重装。
   - 对仅作纯库/原生负载的 backing package（`ifaces.json` 中 `plugin.modules` 为空且无库内容），`vetInstalled` 应对通过已确认 `ifaces.json#deps` 展开安装的依赖包放行（同时继续拒绝用户直接顶层安装此类裸负载包），且不将其写入 `.project_config.toml` 的 `[plugins]` 启动表。
5. **前缀同置与内置门面边界**：
   - 当 Facade 与其 backing package 均安装于用户插件前缀 `<root>/plugins/node_modules/` 下时，Facade 可直接通过标准 Node 模块解析（`createRequire` / `import`）加载同级 backing package，且两者均不含 npm 依赖，天然兼容无 npm 桌面端直装。
   - 若某个 Facade 随构建作为**内置（builtin）插件**发布在 `<installation>/plugins/` 或推送资产目录中，Node 从内置目录向上的模块解析**不会**穿过 `<root>/plugins/node_modules/`；因此内置 Facade 要么在同一内置前缀中一并随包携带当前目标的 backing package，要么经由宿主注入的前缀感知解析器定位用户前缀中的 backing package。

---

## Invariants

[invariants]: #invariants

### Index Single-Artifact Symmetry

> 插件索引中的每一个包版本条目仅对应唯一一份归档产物，不承载按特性或平台展开的多产物变体矩阵。

特征分发差异统一由门面插件通过独立包名与静态条件依赖表达，索引层仅维护包版本到单一归档及其提取资产（图标、说明文档与静态接口表）的映射。打破该不变量将摧毁与 npm 生态的同构性，迫使索引合并、渠道选择与资产缓存全面复杂化。

### Additive Feature Unification

> 凡是允许被下游插件依赖请求的可加特性，在任意非空子集并集下必须保持纯增量与结构向后兼容，且不得改写或削减既有契约。

在单进程单副本模型下，多插件对同一上游的特性需求必须通过集合并集满足，并在构建期静态证明启用特性后的接口面结构兼容基础版本。若允许下游请求互斥或破坏性特性，进程内将出现无法消除的隐式覆盖与依赖冲突。

### No Force Backend via Feature Import

> 硬件或执行后端变体（如 GPU / CUDA / CPU）只能作为用户或机器配置特性，严禁通过面向下游的可加特性导入强绑执行后端。

通用消费方应在运行时面向统一接口声明后端优先级与回退列表，而非通过静态特性导入锁死执行后端（真正只服务单一硬件的专用工具应直接依赖该硬件的独立服务接口）。打破该不变量会剥夺用户与机器的配置决策权并破坏插件跨机器可移植性。

### Static Pre-Install Resolution and Integrity-Pinned Consent

> 所有由特性触发的依赖包与特性增量必须在下载任何归档之前依据经完整性摘要钉死的静态接口表展开，连同对已安装插件的新增特性提权一并进入单次用户确认，且解包后的接口表必须与前置确认摘要一致。

依托索引服务端提取并钉死摘要的静态接口表，安装面可在无代码执行、无两阶段下载的前提下给出确定性且防篡改的清单。若允许脚本动态静默拉包、静默提权，或在确认前与解包后使用不一致的接口表，将直接破坏信任边界与透明确认模型。

### Parser Isolation from Feature Patterns

> 特性条件表达式的词法字符集与 LL(1) 语法全局唯一固定，绝对不受任何环境分类器的校验模式或值白名单控制，且操作符字符集与标识符字符集严格不相交。

全局固定解析器先行完成词法隔离与结构解析，各环境分类器的校验模式或值白名单仅在解析之后对提取出的纯值做合法性检验。打破该不变量会导致解析器行为随插件漂移，引入病态语法与正则回溯拒绝服务风险。

### Discovery Filter, Never Install Gate

> 市场索引中的扁平原子发现标签仅控制市场默认视图过滤与外部生态转换，绝不构成安装拒绝条件。

用户通过标签筛选显式查看、手动指定包名或经由静态依赖展开安装时，安装链不因发现标签拦截；硬性兼容性门槛仅由包自身的平台声明与静态接口校验承担。打破该不变量会让索引展示字段演变为第二套隐式安装真相源。

---

## Drawbacks

[drawbacks]: #drawbacks

1. **多包发布成本**：拆分成 Facade + 多个平台/能力子包后，重型插件每次发版需要打包、发布并向索引提交多条记录（尽管可通过发布脚本自动化，且小体积胖包无需拆分）。
2. **自定义分类器受限于 Phase 1**：Phase 1 仅开放内置 `PartitionFeature` 进入 `depMatrix`，遇到全新小众环境分类时，在内置分类器上线前需先依赖 `kind: "config"` 手动配置或运行时 `PluginStatusCheck` 引导。
3. **消费端推导依赖 `devDependencies`**：代码插件自动反推上游 feature 时，需要开发环境中已安装上游包（读取其 `ifaces.json`）。

---

## Rationale and alternatives

[rationale-and-alternatives]: #rationale-and-alternatives

- **替代方案 1：在 `index.json` / `manifest.toml` 引入 `[[artifacts]]` 多产物矩阵**
  - _放弃理由_：直接破坏与 npm 单版本单 tarball 的同构性，迫使 `newestPerName` / `mergeIndexes` / `selectIndexChannel` 全面围绕特性过滤重构，且多维叠加极易引发 $2^N$ 产物爆炸。
- **替代方案 2：两阶段安装（先装轻量 Facade，再二次弹窗装 backing 包）**
  - _放弃理由_：破坏单次确认体验。通过 Index Server 在入库阶段同步提取 `ifaces.json`（复用现有 `assets.ts` 通道），以极小代价实现了零两阶段安装。
- **替代方案 3：在 `loader.ts` 中实现宿主级 `mode: "redirect"`**
  - _放弃理由_：引入隐式加载魔法，增加模块树调试与心智负担；让 Facade 自身作为标准插件显式组织模块与依赖更透明可控。
- **替代方案 4：允许在市场 `tags` 中编写完整 `FeatureExpr`**
  - _放弃理由_：会导致各外部市场（npm、GitHub、第三方索引）的 converter 过度复杂；将精确逻辑留在 `ifaces.json`、将扁平原子留在 `tags` 是更清晰的边界划分。

---

## Prior art

[prior-art]: #prior-art

- **Cargo Features & `cfg(...)`**：提供了 Feature Unification（可加并集）与声明式平台条件表达式的经典范式；本 RFC 吸取了 Cargo 社区对非可加 feature 引发冲突的教训，通过 `checkIfaces` 将可加性提升为编译期门禁，并把互斥/后端偏好与可加能力面严格分层。
- **`esbuild` / `swc` / `rollup` 的 Facade + 平台子包模式**：验证了「轻量门面主包 + 按目标拆分的独立原生包」在 npm 生态中的可行性；本 RFC 在此基础上消除了对 `npm optionalDependencies` 的依赖（适配无 npm 桌面端与统一确认 Dock）。
- **VS Code Extension Pack / Manifest 静态提取**：安装前通过服务端静态元数据展示完整内容，无需提前下载完整包体。

---

## Unresolved questions

[unresolved-questions]: #unresolved-questions

1. **同版本号子包的声明简写**：像 `agent-state-git` 与其平台子包同步发版时，是否允许在 TS 源码的 `deps` 中省略 `@version`（或写 `version: "self"`），由 `gen-ifaces` 自动填充当前 `package.json#version` 写入 `ifaces.json`？
2. **自带 `plugin.modules` 的 backing package 的启动方式**：当 Facade 的 `deps` 指向另一个自带 `plugin.modules` 的标准插件时，是由宿主按展开闭包自动一并 boot 进 `ModuleTree`，还是只装入 `node_modules`、完全由 Facade 显式 `import` 后挂进自己的模块列表？
3. **非内置 `PartitionFeature` 的信任与准入机制**：未来开放社区/第三方自定义 `PartitionFeature` 分类器（执行其零依赖 `check()`）时，采用何种签名/白名单或预先确认策略？

---

## Future possibilities

[future-possibilities]: #future-possibilities

- **Index Server 预处理查询 API**：在静态提取 `ifaces.json` 之外，Index Server 可预构建依赖与 feature 索引图，供客户端在单次 HTTP 请求内拿到完整展开计划，进一步降低多跳依赖的延迟。
- **受信任的自定义 `PartitionFeature` 生态**：在不改动 `FeatureExpr` 语法与 `ifaces.json` 协议的前提下，通过独立零依赖分类器组件支持更细粒度的运行时环境分类（如特定加速卡架构、特殊容器/沙箱环境）。
- **与内置 `sandboxDefaultFor` 的潜在统一**：现有的沙箱默认后端选择本质上是按 `OsFeature` 的静态映射，未来可评估是否逐步收拢至同一套 `PartitionFeature` 词汇表。

---

## Changes

### v1.1.0

- 新增：`ifaces.json` 前置与解包后双完整性锁（`ifacesIntegrity`）及按 tarball 完整性寻址的资产缓存要求，防止确认前镜像篡改静态依赖表。
- 新增：`TargetFeature` 对 Linux 三段 libc 目标（`linux-x64-gnu` / `linux-x64-musl`）的支持及无 npm 桌面端直装（`direct-install`）兼容性说明。
- 新增：内置 Facade 与 `<root>/plugins/` 前缀同置解析边界，以及纯负载 backing package 顶层安装拒绝与展开准入边界。
- 修正：移除示例 1 中冗余的哑 `RootModule` 包装，明确纯元数据 `Deps` / `AdditiveFeature` 角色类无需运行期实例化，并在 `No Force Backend` 下补充专用硬件工具的独立服务接口边界；清理 `Invariants` 中内部实现标识符以符合 PRFC-0022。

### v1.0.0

- 初始版本（草案）。
