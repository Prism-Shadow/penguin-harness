# PRFC-0027 插件特性

[English](PRFC-0027-plugin-features.md)

- Feature Name: `plugin-features`
- Start Date: 2026-11-29
- 相关: [PRFC-0001](./PRFC-0001-module.zh.md)「Module」、[PRFC-0003](./PRFC-0003-plugin.zh.md)「插件」、[PRFC-0005](./PRFC-0005-plugin-versioning.zh.md)「插件的版本」、[PRFC-0022](./PRFC-0022-rfc-invariant.zh.md)「RFC 不变量」

## Summary

[summary]: #summary

本 RFC 为 PenguinHarness 插件定义了一套**集合论类型的特性系统（Set-Theoretic Typed Features）**与**基于门面插件（Facade Plugin）的静态条件依赖展开机制**。插件索引不引入多产物矩阵，始终维持「一个 `name@version` 对应唯一一份 tarball」，与 npm 保持完全同构；插件通过模块树静态声明两类特性——可并集叠加的**可加特性（Additive Features）**与强制显式命名空间的**环境划分分类器（Partition Features，如标准 target triple）**——以及可组合的依赖声明（`Deps`），构建期零执行地投影进包自带的 `ifaces.json`。

Index Server 在校验 tarball 完整性后提取并分发 `icon.svg`、`README.md` 与 `ifaces.json`，且为**每一项提取资产**在 `index.json` 中钉死 `sha512` 完整性摘要，由服务端验签后供系统与前端使用（前端绝不直连未验签的原始链接）。安装器在下载任何 tarball 之前即可静态算完完整依赖闭包并送入单次确认，解包后再复验包内 `ifaces.json` 与前置确认摘要一致。市场另提供扁平原子 **`tags`** 纯作发现过滤与外部市场转换，绝不作为安装门槛。

## Motivation

[motivation]: #motivation

PenguinHarness 插件在向跨平台原生二进制（如内置 Git / gitoxide 引擎、桌面自动化组件）与可选重型子能力（如 OCR、GPU 加速后端）演进时，面临四重张力：

1. **胖包膨胀 vs 索引复杂化**：把所有平台的原生二进制打进单一包会导致体积暴涨；但若在插件索引中引入「同 `name@version` 多 tarball 变体矩阵」，会直接破坏与 npm（单版本单 tarball）的对称性，并在多维度下引发 $2^N$ 产物组合爆炸。
2. **静态可审计与单次确认**：若让插件脚本在运行时动态拉包，会打破 PRFC-0003 的零代码静态检查原则与「零静默下载、单次全量确认」的交互底线。
3. **单进程单副本下的多实现可预测性**：PenguinHarness 在单个安装中对每个插件包至多加载一份副本。如果允许下游插件请求互斥变体或强绑执行后端，进程内将出现无法消除的冲突。
4. **精确目标平台与未来分类的演进**：原生二进制在 Linux 上区分 `glibc` 与 `musl`，现实环境还存在复合条件（如 `os:win32 && !env:cygwin`），因此分类模型既要对齐行业标准 target triple，又要具备可演进、防病态的静态表达式文法。

将**插件特性（Plugin Features）**独立成篇，使 **PRFC-0005（插件的版本）** 可以直接引用本规范中的特性与分类模型（以 `TargetFeature` 为典型案例），而自身聚焦于版本基线、契约版本化、Server Lock 与升级治理。

## Guide-level explanation

[guide-level-explanation]: #guide-level-explanation

### 核心心智模型

1. **任意带 `package.json` 的包都是合法插件，门面自己组织依赖**：
   任何带有合法 `package.json` 的 npm 包都是合法的 PenguinHarness 插件——一个只装着 `.node` 原生二进制的平台子包也是合法插件，只不过它没有注册任何 Server Module、Skill 或 Workbench 罢了。（唯一的合法性红线是：**声明或导出了 Server Module 却没有合法 `ifaces.json` 的包属于非法包**，因为宿主无法在零执行前提下做静态契约校验。）
   需要按平台或按能力拆分的插件，对外发布为一个轻量**门面插件（Facade）**，把重型平台二进制或可选子能力拆成独立包。宿主不做隐式 `redirect` 魔法，只按 `ifaces.json` 静态展开并将所需包统一安装到数据根的插件目录（`<root>/plugins/`），由门面插件自行组织使用；同时因为平台子包不再放在 npm `optionalDependencies` 中，门面与子包均无运行时 npm 依赖，天然兼容无 npm 桌面端直装。

2. **两类集合论特性**：
   - **可加特性（`AdditiveFeature`，幂集 / 并集 $\cup$）**：成员可同时启用、互不排斥，不会引发 $2^N$ 产物爆炸。细分为两种角色：
     - `kind: "additive"`：可加能力面（如 `ocr`），允许下游插件通过类型接口隐式请求，构建期必须静态证明向后兼容；
     - `kind: "config"`：用户或机器配置变体（如 `cpu`、`cuda`），只能由用户或机器配置决定，严禁通用下游插件通过特性导入强绑。
   - **环境划分分类器（`PartitionFeature`，互斥划分）**：必须声明显式命名空间（如 `target`、`os`、`arch`、`libc`），零外部依赖、纯只读、按机可缓存；在表达式中必须以 `ns:value` 形式引用。**Phase 1 仅开放宿主内置分类器进入依赖矩阵。**

3. **标准 Target Triple 优先，短名作 Alias**：
   `target` 分类器以行业标准 **target triple** 为一等公民（如 `x86_64-unknown-linux-gnu`、`x86_64-unknown-linux-musl`、`aarch64-apple-darwin`、`x86_64-pc-windows-msvc`），直接与 Rust / LLVM / NAPI-RS 产物对齐；同时把常见短名定义为指向默认 triple 的便捷别名（alias），例如：
   - `linux-x64` → `x86_64-unknown-linux-gnu`
   - `linux-arm64` → `aarch64-unknown-linux-gnu`
   - `darwin-arm64` → `aarch64-apple-darwin`
   - `win32-x64` → `x86_64-pc-windows-msvc`

4. **全资产完整性锁定与零两阶段安装**：
   受信任分发渠道仅限 `npm` 与 `github`（其中 `github` 渠道须指向 `github.com` 上的 release 产物地址）。Index Server 校验 tarball `sha512` 后提取 `icon.svg`、`README.md` 与 `ifaces.json`，并在 `index.json` 中为**三者分别钉死 `sha512` 完整性摘要**。所有提取资产均由服务端拉取并验签，前端不得直接请求或信任索引里的未验签原始 URL。用户在市场点「安装」时，服务端先拉取并验签 `ifaces.json`，结合目标机环境分类与请求的 `AdditiveFeature` 静态算出完整依赖闭包，一次性提交用户确认；下载并解包 tarball 后，再次校验包内 `ifaces.json` 与前置确认摘要完全一致。

---

### 概念示例

#### 示例 1：纯平台拆分（`TargetFeature`，PRFC-0005 引用典例）

一个大型插件可以包含多个子模块，每个子模块可各自组合声明自己的 `Deps`；最简单情况下只需直接在插件模块树中挂接一个 `Deps` 声明，无需多余的空 `RootModule` 套娃：

```ts
@Component({
  depMatrix: [TargetFeature],
  deps: [
    {
      package: "@penguinharness/agent-state-gix-x86_64-unknown-linux-gnu@0.1.0",
      when: "target:x86_64-unknown-linux-gnu",
    },
    {
      package: "@penguinharness/agent-state-gix-x86_64-unknown-linux-musl@0.1.0",
      when: "target:x86_64-unknown-linux-musl",
    },
    {
      package: "@penguinharness/agent-state-gix-aarch64-apple-darwin@0.1.0",
      when: "target:aarch64-apple-darwin",
    },
    {
      package: "@penguinharness/agent-state-gix-x86_64-pc-windows-msvc@0.1.0",
      when: "target:x86_64-pc-windows-msvc",
    },
  ],
})
class AgentStateGixDeps implements Deps {}
```

若无需区分 `musl`，作者也可直接写别名 `when: "target:linux-x64"`（等价于 `target:x86_64-unknown-linux-gnu`）。因为该插件没有用户可选特性，Project 的 `.project_config.toml` 保持最简形式：

```toml
[plugins]
"@penguinharness/agent-state-gix" = "*"
```

#### 示例 2：可加能力面与零参数 `@Use()` 自动推导

提供方将 `ocr` 声明为 `kind: "additive"` 特性，并把归属该特性的接口 `VisionOcr` 关联到它；消费方在代码中**不写任何 `features` 字符串**，只写普通的零参数 `@Use()`：

```ts
import type { VisionOcr } from "@penguinharness/vision/ocr";

@Component()
export class DocReader {
  @Use() private readonly ocr!: VisionOcr;
}
```

构建器读取上游 `ifaces.json`，自动反推出最小所需特性集合（`features: ["ocr"]`）写入消费方 `ifaces.json`；工具函数里的纯 `import type` 不带 `@Use()` 时不会产生任何依赖副作用。无代码的纯内容插件（如纯 Skill）则在 `Deps` 中显式声明 `features: ["ocr"]`，由构建器对照上游 `kind: "additive"` 白名单校验。

#### 示例 3：用户/机器可选加速后端（严禁通用下游强绑后端）

硬件或执行后端（如 `cpu` vs `cuda`）属于用户或机器配置抉择，**绝不能**作为 `kind: "additive"` 暴露给通用下游通过特性导入强绑：

- **反例**：`import { GPUFeature } from "@example/reranker/gpu"`（通用消费方锁死硬件，破坏跨机可移植性并剥夺用户决策权）。
- **正例**：通用消费方面向统一接口在运行时声明优先级与回退列表（如 `reranker.run({ accelerators: [GPU, CPU] })`）；各后端作为可共存的 `kind: "config"` 特性由用户或机器表选择安装并注册到统一提供方插槽。若某个插件本质上就是面向单一硬件的专用工具（如 CUDA 性能分析器），则直接通过零参数 `@Use()` 依赖该硬件后端的独立服务接口，而非滥用 `kind: "config"` 特性导入。

Project 配置仅记录用户显式选择的特性，并支持按机器覆盖：

```toml
[plugins]
"@example/reranker" = { version = "1.2.0", features = ["cpu"] }

[plugins.Xk3v9Qa_bT2mLp0z]
"@example/reranker" = { version = "1.2.0", features = ["cpu", "cuda"] }
```

#### 示例 4：市场隐藏与扁平发现标签

平台二进制子包作为普通包提交到索引仓库，并在清单中标注扁平原子标签：

```toml
tags = ["internal", "target:x86_64-unknown-linux-gnu"]
```

市场默认视图滤掉 `internal` 与不匹配当前目标机的条目；用户在筛选器中显式勾选后即可查看，且 **`tags` 纯作展示过滤，绝不阻止安装**。

---

## Reference-level explanation

[reference-level-explanation]: #reference-level-explanation

### 1. 特性与依赖的声明契约

插件通过静态可分析的元数据（纯字面量或包内符号引用，零代码执行提取）声明三类信息，并由构建器投影至包根 `ifaces.json` 的顶层字段（`features`、`depMatrix`、`deps`）：

1. **可加特性（`AdditiveFeature`）**：
   - 分为 `kind: "additive"` 与 `kind: "config"`，支持 `default`、展示标题等静态元信息；
   - 仅 `kind: "additive"` 允许关联接口或可选模块，从类型层堵死把执行后端做成可加特性导入；
   - 对每个 `kind: "additive"` 特性 `F`，构建期静态检查必须证明启用 `F` 后的接口面与基础版本结构兼容（不删改、不缩窄既有契约）。
2. **环境划分分类器（`PartitionFeature`）**：
   - 必须声明显式 `namespace`（如 `target`、`os`、`arch`、`libc`），可选声明静态允许值白名单或安全校验模式（仅在解析后校验值合法性）；
   - 求值逻辑必须零外部依赖、纯只读、支持双层缓存（底层机器探测缓存 + `(ns, value)` 布尔结果缓存）；
   - Phase 1 仅核心内置分类器允许进入 `depMatrix`。
3. **组合式依赖声明（`Deps`）**：
   - 可分布在插件模块树的多个子模块中（各自声明局部依赖与条件），构建期合并投影进顶层 `depMatrix` 与 `deps`；
   - 每条依赖包含目标包标识（同步发版的平台子包可钉死精确版本 `name@version`，普通插件依赖与 PRFC-0005 的版本基线衔接）、可选条件 `when`（单条 `FeatureExpr` 字符串，或数组简写等价于 `&&`）以及可选的上游 `features` 列表；
   - 纯元数据声明角色本身不要求引入多余的包装模块，也不需要作为业务模块在运行期产生副作用。

---

### 2. `FeatureExpr` 语法、解析隔离与防病态规范

表达式解析与求值规则在构建器、Index Server 与安装器三端完全一致。

#### 2.1 两阶段职责隔离

- **阶段 1（全局固定词法与 LL(1) 语法解析）**：将输入文本解析为抽象语法树，**词法与语法完全不受任何分类器的值白名单或校验模式影响**。
- **阶段 2（解析后按命名空间语义校验）**：确认每个 `ns:value` 中的 `ns` 已在 `depMatrix` 中声明，再把已通过词法隔离的纯字符串 `value` 交给对应分类器校验合法性（并解析如 `linux-x64` 到标准 triple 的别名）。

#### 2.2 词法隔离

操作符字符集合 `{ &, |, !, (, ), : }` 与空白字符严禁出现在任何命名空间、值或标识符中：

| 词法单元 | 合法模式                      | 附加约束                                           |
| -------- | ----------------------------- | -------------------------------------------------- |
| `NS`     | `^[a-z][a-z0-9-]{0,31}$`      | 不可与保留词冲突                                   |
| `VALUE`  | `^[a-z0-9][a-z0-9._-]{0,63}$` | 严禁 `&`、`\|`、`!`、`(`、`)`、`:` 及空白          |
| `IDENT`  | `^[a-z][a-z0-9-]{0,63}$`      | 禁止使用保留词 `and`、`or`、`not`、`true`、`false` |

#### 2.3 正式文法（LL(1)，零回溯，$O(n)$ 时间）

```ebnf
expr     := or_expr EOF
or_expr  := and_expr ( "||" and_expr )*
and_expr := unary ( "&&" unary )*
unary    := "!" primary              (* 文法级禁止 !!x 连续否定 *)
          | primary
primary  := "(" or_expr ")"
          | atom
atom     := NS ":" VALUE             (* PartitionFeature，强制显式 namespace *)
          | IDENT                    (* 本包 AdditiveFeature 裸名 *)
```

- **优先级（高 → 低）**：`()` > `!` > `&&` > `||`。
- **明确拒绝的病态输入**：单字符与畸形操作符（`&`、`|`、`&!`、`!|`）、连续否定（`!!cuda`）、畸形冒号（`a:b:c`、`:linux`、`target:`、`target: linux`）、空结构与悬空运算符（`""`、`()`、`a &&`、`a b`）、英文逻辑词（`a and b`、`not a`）、比较符与通配符（`>=`、`==`、`*`、`?`）。
- **资源上限与正则护栏**：单条表达式长度 ≤ 256 字符、节点 ≤ 32 个、嵌套深度 ≤ 8 层；任何分类器声明的校验模式必须为无灾难性回溯的安全正则，且严禁匹配操作符或空白字符。

#### 2.4 规范投影与求值语义

- 构建器校验通过后，将每条 `when`（含数组简写）序列化为唯一规范格式字符串写入 `ifaces.json`。
- **短路求值**：`&&` 与 `||` 短路执行，避免不必要的环境探测。
- **未知命名空间安全降级为 `false`**：当旧版宿主不认识新增命名空间（如 `env`）时，`env:cygwin` 求值为 `false` 而非抛错，使 `os:win32 && !env:cygwin` 自然降级到默认 Windows 产物。

---

### 3. 插件索引资产提取、完整性锁定与市场 `tags`

#### 3.1 渠道信任边界与全资产完整性锁定

- 索引分发渠道严格限定为 `npm` 与 `github`，其中 `github` 渠道须为 `github.com` 上的 release 产物 HTTPS 地址（本地回环地址仅限受控开发/测试环境）。
- 索引构建在验证 tarball 的 `sha512` 后，按**内容完整性摘要**寻址缓存并提取包根资产：`icon.svg`、`README.md`、`ifaces.json`（缺失某资产时对应字段省略，不得因缺少图标或文档而漏提 `ifaces.json` 或反复重下）。
- `index.json` 行不内联资产正文，但必须为**每一项存在的提取资产同时发布 URL 与 `sha512` 完整性摘要**（`iconIntegrity`、`readmeIntegrity`、`ifacesIntegrity`）。
- **服务端统一验签原则**：所有提取资产均由服务端拉取并核对摘要后再交付给应用或前端；前端严禁直接使用索引里的未验签原始 URL。
- **`ifaces.json` 双阶段核验**：安装器在前置展开与展示确认前必须校验拉取的 `ifaces.json` 符合 `ifacesIntegrity`；下载并解包 tarball 后，还必须核验包内 `ifaces.json` 与同一 `ifacesIntegrity` 一致，不一致则立即移除并中止安装。

#### 3.2 扁平市场 `tags` 与跨市场转换

- 索引清单与 `index.json` 新增可选扁平原子数组 `tags`（独立于搜索 `keywords`），仅允许两类值：封闭系统可见性标签（如 `"internal"`）与扁平 `ns:value` 原子标签（如 `target:x86_64-unknown-linux-gnu`、`os:linux`）。**严禁在 `tags` 中写入布尔操作符**。
- `tags` 仅作默认视图过滤与外部生态映射，绝不作为安装拒绝条件。
- 跨市场转换：从 npm `package.json` 可由单值 `os` / `cpu` / `libc` 映射出对应原子标签；与 npm dist-tag 互转时，因 `NS` 不含 `.`，以首个 `.` ↔ `:` 构成无损双射；与 GitHub topics 互转时按已知命名空间前缀切分。

---

### 4. 安装统一性、配置记录、多机同步与 PRFC-0005 衔接

1. **合法插件与统一安装目录**：
   - 任何带合法 `package.json` 的包都是合法插件，纯原生/纯数据子包不被拒绝；仅「声明了运行模块却缺少合法 `ifaces.json`」的包属于非法包。
   - 所有实际运行的插件（含随软件分发的预置包在启用后）都应安装至统一的数据根插件目录（`<root>/plugins/`）后再运行，保证主包与其条件依赖子包天然位于同一模块解析前缀下，且无需 npm 即可通过直装机制完成原生插件部署。
   - 仅含纯原生/纯库负载而不含启动模块的依赖包安装入插件目录即可，不写入 `.project_config.toml` 的 `[plugins]` 启动列表。
2. **Project 配置与多机同步**：
   - `.project_config.toml` 仅记录用户显式选择的非内置特性（不记录环境分类器结果，也不记录自动展开的依赖子包），并区分插件特性表与按机器表。
   - 多机同步仅传播用户选择的特性集合；每台机器基于本机环境分类器独立展开并安装适配本机的依赖子包。
3. **单次确认与防静默提权**：
   - 确认界面保持扁平列表；若安装新插件 `A` 会导致已安装的上游插件 `B` 开启新特性，必须将 `B` 的特性提权与新增包一并纳入同一次确认并标注来源归属，禁止静默提权。
4. **与 PRFC-0005（Server Lock 与回收）衔接**：
   - Server Lock（`freeze installation`）记录每台机器最终合并的完整特性集合、命中的环境分类值，以及全部已安装主包与依赖子包的精确版本、`sha512` 包体摘要与 `ifacesIntegrity`。
   - 卸载主包或变更 `config` 特性时，按所有 Project 的静态展开闭包回收不再被引用的依赖子包；同版本切换特性时不得因版本号未变而跳过重算。

---

## Invariants

[invariants]: #invariants

### Index Single-Artifact Symmetry

> 插件索引中的每一个包版本条目仅对应唯一一份归档产物，不承载按特性或平台展开的多产物变体矩阵。

特征与平台分发差异统一由门面插件通过独立包名与静态条件依赖表达，索引层仅维护包版本到单一归档及提取资产的映射。打破该不变量将摧毁与 npm 生态的同构性，迫使索引合并、渠道选择与资产缓存全面复杂化。

### Additive Feature Unification

> 凡是允许被下游插件依赖请求的可加特性，在任意非空子集并集下必须保持纯增量与结构向后兼容，且不得改写或削减既有契约。

在单进程单副本模型下，多插件对同一上游的特性需求必须通过集合并集满足，并在构建期静态证明启用特性后的接口面结构兼容基础版本。若允许下游请求互斥或破坏性特性，进程内将出现无法消除的隐式覆盖与依赖冲突。

### No Force Backend via Feature Import

> 硬件或执行后端变体（如 GPU / CUDA / CPU）只能作为用户或机器配置特性，严禁通过面向下游的可加特性导入强绑执行后端。

通用消费方应在运行时面向统一接口声明后端优先级与回退列表，而非通过静态特性导入锁死执行后端（只服务单一硬件的专用工具应直接依赖该硬件的独立服务接口）。打破该不变量会剥夺用户与机器的配置决策权并破坏跨机可移植性。

### Integrity-Pinned Assets and Single-Consent Resolution

> 所有从归档提取的索引资产（图标、文档与静态接口表）都必须钉死完整性摘要并由服务端验签，前端不得直接使用未验签的原始链接；所有特性触发的依赖包与上游特性提权必须在下载归档前静态展开并经单次确认，且解包后的接口表必须与前置确认摘要一致。

全资产摘要与双阶段核验堵死了恶意镜像在展示层或确认前篡改元数据的通道，同时消除两阶段安装与静默提权。打破该不变量将直接破坏安装信任边界。

### Parser Isolation from Feature Patterns

> 特性条件表达式的词法字符集与 LL(1) 语法全局唯一固定，绝对不受任何环境分类器的校验模式或值白名单控制，且操作符字符集与标识符字符集严格不相交。

全局固定解析器先行完成词法隔离与结构解析，各分类器仅在解析之后对提取出的纯值做合法性检验与别名归一化。打破该不变量会导致解析器行为随插件漂移，引入病态语法与正则回溯拒绝服务风险。

### Discovery Filter, Never Install Gate

> 市场索引中的扁平原子发现标签仅控制市场默认视图过滤与外部生态转换，绝不构成安装拒绝条件。

硬性兼容性门槛仅由包自身的平台声明与静态接口校验承担。打破该不变量会让展示字段演变为第二套隐式安装真相源。

### Valid Package Admission and Static Module Contract

> 任何携带合法包清单的包都是合法的插件包，不因未注册启动模块或内容贡献而被拒绝；但凡声明运行期模块的插件包必须携带合法的静态接口表。

纯原生二进制或纯库子包无需伪造空模块即可自然融入同一安装模型，同时守住「不经静态契约校验不运行模块代码」的底线。

---

## Drawbacks

[drawbacks]: #drawbacks

1. **多包发布成本**：拆分成门面 + 多平台子包后，重型插件每次发版需要打包、签名并向索引提交多条记录（可通过发布脚本自动化，小体积包无需拆分）。
2. **Phase 1 分类器范围受限**：初期仅开放宿主内置环境分类器进入依赖矩阵，小众环境在内置分类器补齐前需依靠 `config` 配置或运行时引导。
3. **消费端自动推导依赖开发期上游**：自动反推上游 `kind: "additive"` 特性需要开发环境中可读取上游包的 `ifaces.json`。

---

## Rationale and alternatives

[rationale-and-alternatives]: #rationale-and-alternatives

- **替代方案 1：在插件索引中引入多产物变体矩阵** — 放弃，因破坏与 npm 单版本单归档的同构性并引发多维组合爆炸。
- **替代方案 2：两阶段安装（先装门面，再二次弹窗装子包）** — 放弃，破坏单次确认体验；由 Index Server 提前提取并钉死 `ifaces.json` 摘要即可一步到位。
- **替代方案 3：由宿主提供隐式 `redirect` 加载魔法** — 放弃，增加模块树调试与心智负担；让门面插件显式组织模块更透明。
- **替代方案 4：允许在市场 `tags` 中编写完整布尔表达式** — 放弃，会导致外部市场转换器过度复杂；精确逻辑留在 `ifaces.json`，扁平原子留在 `tags`。
- **替代方案 5：使用非标准平台短名作为唯一目标格式** — 放弃，Linux 原生二进制必须区分 `glibc` 与 `musl`；以标准 target triple 为一等公民、短名作别名兼顾精确与易用。

---

## Prior art

[prior-art]: #prior-art

- **Cargo Features & `cfg(...)`**：确立了特性并集统一与声明式条件表达式范式；本 RFC 通过静态结构兼容性检查强制守住可加性，并将配置变体与可加能力面分层。
- **`esbuild` / `swc` / `rollup` 的门面 + 平台子包模式**：验证了轻量门面主包配独立原生子包的可行性；本 RFC 在此基础上摆脱对 npm `optionalDependencies` 的依赖，适配无 npm 桌面端与单次确认。
- **Rust / LLVM Target Triples**：提供了跨操作系统、架构与 C 运行库的无歧义目标命名标准。

---

## Unresolved questions

[unresolved-questions]: #unresolved-questions

1. **同版本号子包的声明简写**：同步发版的平台子包是否允许在源声明中省略版本（或标记同版本），由构建器自动填充当前包版本写入 `ifaces.json`？
2. **自带运行模块的依赖子包的启动归属**：当门面的条件依赖指向另一个也声明了运行模块的标准插件时，是由宿主自动一并启动，还是仅装入插件目录由门面显式组合？
3. **未来第三方自定义 `PartitionFeature` 的信任准入**：在 Phase 1 之后若开放社区自定义环境分类器，采用何种签名、白名单或预确认策略约束其探测逻辑？

---

## Future possibilities

[future-possibilities]: #future-possibilities

- **Index Server 预处理查询接口**：在静态提取并钉死 `ifaces.json` 摘要之上，Index Server 可预构建依赖与特性展开图，单次请求返回完整依赖闭包。
- **受信任的自定义环境分类器生态**：在不改变表达式文法与 `ifaces.json` 协议的前提下，支持更细粒度的运行时环境分类（如特定加速卡架构或容器环境）。
- **与沙箱默认后端选择的统一**：现有按操作系统的默认沙箱选择未来可收拢至同一套环境分类器词汇表。

---

## Changes

### v1.0.0

- 初始版本（编号修正为 `PRFC-0027`，收敛为概念、文法、协议契约与不变量规范，确立标准 target triple + alias、全提取资产完整性锁与合法包准入边界）。
