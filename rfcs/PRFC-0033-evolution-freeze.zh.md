# PRFC-0033 Post-Deployment Evolution Freeze

[English](PRFC-0033-evolution-freeze.md)

- Feature Name: `evolution-freeze`
- Start Date: 2026-12-24
- Category: Harness / Agent
- Related: [PRFC-0009](./PRFC-0009-sandbox.zh.md) "Sandbox", [PRFC-0019](./PRFC-0019-rsi-toolkits.zh.md) "RSI Toolkits", [PRFC-0003](./PRFC-0003-plugin.zh.md) "Plugin", [PRFC-0020](./PRFC-0020-agent-workbench.zh.md) "Agent Workbench"

## Summary
[summary]: #summary

PenguinHarness 面向递归自我改进（RSI）而设计：Agent 的提示词、记忆、技能、工具、钩子、定时任务与已挂载工作台均落盘在 `agent_state/` 下，每一次打开模型上下文都会重新读取该目录，使单轮对话或训练过程中产生的改动在下一个上下文即刻生效。企业生产环境在 Agent 通过验收正式上线后，恰恰需要相反的保障：**部署后进化锁定（Post-Deployment Evolution Freeze）**。

本 RFC 系统梳理 PenguinHarness 的安全风险面与自修改路径，并定义一套默认拒绝（fail-closed）、纵深防御的 **Evolution Freeze** 机制，由四部分组成：

1. **清晰的存储边界**：将**冻结状态面（Frozen State Surface）**（`agent_state/` 及其完整性封签元数据）与**可写运行时临时面（Writable Runtime Ephemera）**（`traces/`、`scratchpad/`、`app/`、`workspaces/`、`snapshots/` 及运行时套接字目录）严格分离。
2. **规范化冻结封签与项目级持久冻结登记**：由 Agent 旁侧的 `evolution_freeze.json`、项目级持久冻结登记表 `<projectDir>/evolution_freeze_registry.json`（权限 `0600`）与只追加审计日志 `evolution_freeze_audit.jsonl` 共同构成，在重启后及每次打开模型上下文前均默认拒绝地校验封签，并将封签缺失、封签损坏/摘要不匹配与状态篡改区分为独立的具名错误。
3. **四层联动强制门控**：覆盖服务端控制面（冻结/解冻要求 `403 human_required` 人类管理员登录，冻结态状态写接口返回 `423 Locked`）、上下文装配期只读提示词与记忆塑形、核心层写前 I/O / 钩子 / RSI 工具链拦截，以及强制启用 [PRFC-0009](./PRFC-0009-sandbox.zh.md) 操作系统沙箱且禁止静默退化到无隔离运行。
4. **明确的两级信任边界**：清晰界定 Harness 本身对 Agent 与本地 API 调用者的运行时隔离能力（Tier 1），以及依赖操作系统账户/只读挂载实现的跨运维人员隔离（Tier 2）。

## Motivation
[motivation]: #motivation

### 自进化能力与生产合规要求存在根本张力

在研发与 RSI 优化阶段，运行时修改 `agent_state/` 是核心能力。所有模型上下文入口——新建 Session、上下文压缩轮换、以及关闭上下文后的恢复——都会从磁盘重新加载 `system_config.yaml`、`AGENTS.md`、已安装技能、记忆索引、已安装钩子包与定时任务名单，以便当前上下文中的配置与能力演化自然传递到下一个上下文。

但在合规或企业生产环境中，这一自动重载闭环构成了未经审批的变更通道。当一个 Agent 完成安全评测、红队测试并批准上线后，运维与合规团队需要可验证的保证：

- 提示词注入或恶意用户输入不能改写 `AGENTS.md`、投毒 `MEMORY.md`、向 `memory/` 写入可执行脚本，或私自注册新的技能、工具与 MCP Server；
- 运行后钩子、工作树记忆自动合并、定时任务或后台 RSI 优化任务不能静默修改已部署行为；
- 任何带外（out-of-band）磁盘篡改都会在下一次模型上下文打开前被拦截，而非静默注入下一轮提示词。

### PenguinHarness 现有安全与自修改风险面

对 PenguinHarness 现有架构的系统排查识别出 **7 类必须整体封堵的演化与提权风险面**：

| 风险面 | 磁盘 / 运行时路径 | 对部署后稳定性的威胁 |
| --- | --- | --- |
| 1. 提示词与系统配置漂移 | `agent_state/system_config.yaml`、`agent_state/AGENTS.md` | 修改行为准则、`system_prompt` 模板、工具定义、`max_turns` 或压缩参数，会在下一次压缩轮换或新建 Session 时直接改变模型行为。 |
| 2. 记忆投毒与可执行主题脚本 | `agent_state/memory/user/`、`agent_state/memory/<workspace_key>/` | `MEMORY.md` 索引会注入后续所有提示词，且主题子目录可存放通过 `exec_command` 执行的任意脚本——使记忆写入实际上拥有自编写 Skill 的同等信任级别。此外，Session 建立时的工作树记忆自动合并也会直接改写 `memory/`。 |
| 3. 技能、工具与 MCP 自修改 | `agent_state/skills/`、`agent_state/tools/`、`system_config.yaml` 中的 MCP 配置 | 新增/改写技能或挂载未经审查的 MCP Server 会静默扩大可执行能力，影响共享该 Agent 的全部用户。 |
| 4. 宿主侧钩子与定时任务 | `agent_state/hooks/`、`agent_state/schedule/` | 已安装钩子（`pre_tool_use`、`stop`、`user_prompt`）在 LLM 工具循环之外作为宿主子进程运行（含持续学习/反思类钩子）；定时任务在被修改前始终沿用保存者的人类权限，使定时任务篡改演变为持久化提权。 |
| 5. RSI 自进化工具链 | 学习槽位与优化器（[PRFC-0019](./PRFC-0019-rsi-toolkits.zh.md)） | 优化流水线本就以修改 `agent_state/` 下的提示词、技能、记忆或钩子为目标；缺少显式冻结门控时，自动化调优任务可能直接覆盖线上生产 Agent。 |
| 6. 工作台代码与热更新漂移 | `agent_state/workbenches/`、插件与热更新（[PRFC-0020](./PRFC-0020-agent-workbench.zh.md)、[PRFC-0003](./PRFC-0003-plugin.zh.md)、[PRFC-0002](./PRFC-0002-hmr.zh.md)） | 挂载的工作台代码包位于 `agent_state/workbenches/`（区别于 `app/` 中的业务运行数据）；不受控的工作台更新或热推送会使看似锁定的 Agent 产生行为漂移。 |
| 7. 沙箱绕过、符号链接逃逸与本地 API Token 提权 | `danger-full-access` 会话、文件工具跟随符号链接、`<root>/api-token`、`<root>/web.db`、`.project_config.toml` | 为兼容用户 dotfiles 软链，文件工具原子写入时会沿符号链接落地；在无沙箱时，工作区内植入的软链可将写入重定向进 `agent_state/`。更严重的是，同一操作系统账户下的无隔离进程可直接读取 `api-token` 或 `web.db`，换取会话或直接改盘。 |

### 为何现有原语不足以直接充当生产冻结锁

PenguinHarness 已具备扎实的安全基础：[PRFC-0009](./PRFC-0009-sandbox.zh.md) 通过操作系统沙箱隔离 Session（`workspace-write` 默认将 `agent_state/` 设为只读），服务端敏感路由也会以 `403 human_required` 拒绝本地 `api-token`。但仍有三处关键缺口使其无法直接承担合规级冻结职责：

- **沙箱隔离可切换且按 Session 生效**：以 `danger-full-access`（完全访问）启动的 Session 或关闭全局沙箱开关的宿主机，会让命令行和文件工具重新获得 `agent_state/` 写权限。
- **上下文打开时缺乏加密完整性契约**：目前没有机制区分完好无损的上线快照与会话间被篡改的 `AGENTS.md`/`memory/`/`hooks/`，也没有拦截宿主侧钩子、工作树记忆合并或 RSI 工具链的写操作。
- **默认提示词主动引导自修改**：默认记忆提示词明确指示模型维护 `agent_state/memory/` 中的 `MEMORY.md` 与主题文件，在目录只读后会诱发模型反复进行注定失败的写入尝试。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 两级信任模型：Harness 强制范围与操作系统强制范围

PenguinHarness 的安全模型建立在一条坦诚公理之上：**能够读取数据根目录即意味着拥有控制权**。同一操作系统账户下运行的无隔离进程可以读取 `web.db`、`api-token` 与 `.project_config.toml`。Evolution Freeze 不假装在同一 OS 账户内突破操作系统权限，而是明确划分为两级：

- **Tier 1 —— 运行时隔离（Harness 强制）**：保护冻结态 Agent 免受自身失控（提示词注入、工具调用、符号链接逃逸、子代理）、自身钩子与定时任务、RSI 工具链以及非人类本地 `api-token` 调用者的修改。所有通往 `agent_state/` 的写入口均受控，每个 Session 强制运行于激活的 [PRFC-0009](./PRFC-0009-sandbox.zh.md) 沙箱中，且每次打开模型上下文前均默认拒绝地校验冻结封签。
- **Tier 2 —— 运维人员隔离（操作系统与部署层强制）**：用于隔离共享同一宿主机的不同人类运维角色（例如防止本地普通使用者篡改 `evolution_freeze.json` 或执行 `unfreeze`）。需要 Tier 2 保证的企业应以独立系统服务账户运行 PenguinHarness 服务端，隔离预发与生产数据根目录，并可选将 CI/KMS 签名的 `agent_state/` 与 `evolution_freeze.json` 以只读方式挂载进生产环境。

### 冻结范围与保持可写的运行时路径

冻结一个 Agent 必须锁定其**身份、指令、记忆、能力与自动化规则**，同时不破坏正常任务执行、审计追踪与工作台业务数据持久化：

```text
<root>/projects/<projectId>/
├── evolution_freeze_registry.json   [冻结控制面 —— 项目级持久冻结登记，权限 0600，禁止 Agent 写入]
└── agents/<agentId>/
    ├── agent_state/                 [冻结面 —— 封签校验且禁止写入]
    │   ├── system_config.yaml       (提示词模板、工具、MCP、模型与压缩配置)
    │   ├── AGENTS.md                (行为指令与演化后策略)
    │   ├── .vault.toml              (仅计入摘要封签；绝不在日志或报错中泄露明文)
    │   ├── skills/**                (已安装与已学习技能)
    │   ├── tools/**                 (工具配置)
    │   ├── memory/**                (用户/工作区记忆索引、主题与主题脚本)
    │   ├── hooks/**                 (已安装钩子包)
    │   ├── schedule/**              (定时任务定义)
    │   └── workbenches/<id>/**      (工作台源码与静态资产；宿主运行时 `.build/**`、`.harness/**`、`state.json`、`state.json.penguin-tmp<随机串>` 排除出封签)
    ├── evolution_freeze.json        [冻结封签 —— 禁止 Agent/工具写入；仅人类管理员管理]
    ├── evolution_freeze_audit.jsonl [只追加审计日志 —— 禁止 Agent/工具写入]
    ├── runtime_cache/               [仅可信宿主可写 —— 工作台编译 JS、`.harness/` 类型与 `status.json`；禁止 Agent 与沙箱写入]
    ├── traces/                      [可写 —— 会话执行审计轨迹]
    ├── scratchpad/                  [可写 —— 会话级草稿与交接文件]
    ├── app/                         [可写 —— 仅非可执行的工作台业务数据、缓存及 Tier 2 唯一权威 `state.json`]
    ├── workspaces/                  [可写 —— 受 PRFC-0009 沙箱预设约束]
    └── snapshots/                   [可写 —— 运维快照]
```

除 `host.dataPaths()` 已提供的两类既有路径——存放在 `<agentDir>/app/` 下的业务数据与可重建缓存（`dataDir = <agentDir>/app/data/<workbenchId>`、`cacheDir = <agentDir>/app/cache/<workbenchId>`）以及位于 `<root>/run/` 下的短路径运行态目录（`stateDir = <root>/run/<runSegment(projectId)>/<runSegment(agentId)>/<runSegment(workbenchId)>`，用于 Unix 套接字、管道与文件锁，参见 `packages/core/src/state/paths.ts`）——之外，PenguinHarness 现有可变态工作台加载器还会在 `agent_state/workbenches/<id>/` 内写入三类宿主运行时产物：每次加载经 `writeLoadStatus` 更新的 `.build/` 编译目录与 `.build/status.json`、首次加载与 TSX 页面编译经 `installHarnessTypes` / `compileWorkbenchUi` 生成更新的 `.harness/`（含 `.harness/ui/`），以及工作台调用 `WorkbenchHost.setState` 写入的 `state.json` 及其原子暂存文件 `state.json.penguin-tmp<随机串>`（`library/workbench/src/store.ts`）。在 Evolution Freeze 下，上述宿主运行时产物与封签锁定的工作台源码严格分离，确保安装后首次加载、重载、业务状态更新以及冻结/解冻往返切换均不会误报篡改或发生双写分裂：

- **封签锁定范围**：工作台源码、静态资产、启停标记及任意源码文件（`package.json`、`index.ts`、`ui/**` 等，**包括固定文件名 `state.json.tmp`**）均纳入 `entries` 清单并只读锁定（控制面写接口返回 `423 Locked` `evolution_frozen`，Agent 文件工具抛出 `EvolutionFreezeWriteDeniedError`）。
- **清单排除规则（与 `store.ts` 严格对齐）**：仅排除宿主管理的运行时路径——`workbenches/<id>/.build/**`、`workbenches/<id>/.harness/**`、`workbenches/<id>/state.json` 及 `workbenches/<id>/state.json.penguin-tmp<随机串>`（匹配 `TMP_SUFFIX = ".penguin-tmp"` 加随机后缀；**绝不排除固定名 `state.json.tmp`**）。整个 `agent_state/` 目录树（含上述排除路径）仍严格执行零符号链接规则，任何位置出现软链均在冻结时拒绝、验签时判为篡改；Agent 文件工具仍禁止写入 `agent_state/` 下任何路径。
- **首次加载与可信宿主独占编译缓存（与 Agent 可写的 `app/` 隔离）**：工作台安装后尚未加载过即可直接冻结，无需提前在 `agent_state/` 内预生成文件。当 Agent 处于冻结态时，`WorkbenchService` 严格从已校验的封签源码加载工作台，并将首次加载生成的 `.harness/`（含 TSX 的 `.harness/ui/`）、编译 JS 产物与加载状态（`status.json`）统一写入位于 `agent_state/` 与 Agent 可写 `app/` 之外的**可信宿主独占目录**（`<agentDir>/runtime_cache/workbenches/<id>/`，对 Agent 文件工具与操作系统沙箱预设均为不可写）。每次复用已缓存的可执行产物前，宿主必须核验其 SHA-256 摘要及绑定的封签源码修订哈希；若缓存缺失、无法确认完整性或摘要不匹配，必须立即丢弃缓存并从 `agent_state/workbenches/<id>/` 中的已校验封签源码重新编译。（在宿主机可写 `agent_state/` 的 Tier 1 部署下，既有 `.build/` 与 `.harness/` 同样排除出 `entries`，但加载可执行产物前仍执行同等完整性核验或从封签源码重建。）
- **冻结与解冻往返的 `state.json` 单一权威源衔接**：
  - **Tier 1（宿主文件系统可写 `agent_state/`）**：`WorkbenchHost.getState` / `setState` 在冻结态与可变态下始终读写同一份唯一权威文件 `agent_state/workbenches/<id>/state.json`（经 `state.json.penguin-tmp<随机串>` 原子替换；排除出封签清单且禁止 Agent 文件工具写入），彻底消除双份分裂（`41 -> 冻结改写 42 -> 解冻读到 42 -> 改写 43 -> 再次冻结仍读到 43`）。
  - **Tier 2（操作系统只读挂载 `agent_state/`）**：引入独立于既有短路径运行态目录 `host.dataPaths().stateDir`（`<root>/run/...`，仅用于套接字、管道与锁）的**新增持久状态路径** `<agentDir>/app/state/workbenches/<id>/state.json`，作为冻结与解冻全生命周期的唯一权威状态文件：仅在首次访问且该文件尚不存在时，以只读方式从冻结前 `agent_state/workbenches/<id>/state.json` 初始化拷贝一次；一旦建立，冻结态与解冻后的可变态始终统一读写 `<agentDir>/app/state/workbenches/<id>/state.json`（绝不向只读挂载的 `agent_state/` 回写），从而确保解冻并重启后仍从 `42` 继续写入 `43`（绝不回退到旧值 `41`），且再次冻结重启后依然稳定读到 `43`。

### 企业生命周期：训练、冻结、服务、受控再发布

Evolution Freeze 将生产治理收敛为清晰的四步工作流：

1. **在预发环境自进化与验收**：在可变 Agent（或克隆的预发 Agent）上运行 RSI 工具链、提示词调优、记忆整理与基准评测，直至通过验收门禁。
2. **执行冻结（Freeze）**：已登录的人类管理员填写变更原因与可选快照/Git 引用执行冻结。Harness 校验 `agent_state/` 内无符号链接，计算规范化 SHA-256 清单，原子写入 `evolution_freeze.json`，向 `evolution_freeze_audit.jsonl` 追加 `freeze` 记录，并在项目级 `<projectDir>/evolution_freeze_registry.json`（权限 `0600`）中原子写入该 Agent 的持久“必须冻结”承诺 `{ frozen: true, surface_root_digest }`。
3. **隔离态线上服务**：每次打开模型上下文前均校验冻结封签；拒绝无沙箱（`danger-full-access`）运行；抑制记忆写入类提示词并关闭工作树记忆自动合并；在文件工具层拦截指向冻结面的直接与软链写入；服务端所有 Agent State 写 API 返回 `423 Locked`。
4. **受控升级**：运维团队不在线上就地改动冻结态 Agent，而是克隆到预发环境完成迭代并重新封签晋级；若确需紧急介入，由人类管理员显式执行 `unfreeze`（强制人类鉴权与必填审计原因），完成变更后重新封签。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 状态机与重启后冻结状态判定

为了保证即使未启用宿主机全局 `require_frozen` 策略、在进程或服务端重启后仍能对已冻结 Agent 执行默认拒绝（fail-closed），Agent 是否“必须冻结”**绝不能仅靠磁盘上是否恰好存在 `<agentDir>/evolution_freeze.json` 来判断**——否则在重启前删掉 `evolution_freeze.json`，就会把已冻结的 Agent 静默降级回 `Mutable`。

#### “必须冻结”由哪里持久记录

1. **主持久记录 —— 项目级冻结登记表（`<projectDir>/evolution_freeze_registry.json`，权限 `0600`）**：
   - 位于 `<agentDir>/` 之外的项目级目录，且独立于存放模型凭据的 `.project_config.toml`（避免日常模型/供应商配置写入与冻结状态竞争，也保证删除 `<agentDir>/` 内文件无法抹去冻结承诺）。
   - 通过临时文件 + `fsync` + `rename`（`followSymlinks: false`）原子写入，为每个冻结中的 Agent 同时持久记录文件清单摘要 **`surface_root_digest`** 以及管理员批准的冻结策略 **`policy`** 及其规范化摘要 **`policy_digest`**（对 `{ allow_vault_updates, hooks_policy, memory_mode, require_sandbox }` 按键名排序规范化序列化后计算的 SHA-256）：
     `{ schema_version: 1, project_id, agents: { "<agent_id>": { frozen: true, surface_root_digest, policy, policy_digest, frozen_at, frozen_by, reason } } }`。
   - 登记表同时绑定 `surface_root_digest` 与 `policy` / `policy_digest`，可同时拦截“篡改文件后伪造封签”与**“文件不变、仅篡改策略字段”**两类攻击：即便 `agent_state/` 内文件一字节未变（`surface_root_digest` 仍匹配），只要 `evolution_freeze.json` 中的 `memory_mode`、`hooks_policy`、`require_sandbox` 或 `allow_vault_updates` 与 `<projectDir>/evolution_freeze_registry.json` 中管理员批准的策略或 `policy_digest` 不一致（或登记表缺少/损坏策略字段），重启或打开上下文时一律默认拒绝并抛出 `EvolutionFreezeInvalidSealError`。
2. **纵深协同记录 —— 审计日志终态（`<agentDir>/evolution_freeze_audit.jsonl`）**：
   - 校验时同时检查 `evolution_freeze_audit.jsonl` 中最近一条生命周期转换事件（`freeze` 与 `unfreeze`）。只要最近一次转换是尚未关闭的 `freeze`（后续没有 `unfreeze`），即使登记表出现异常缺失，运行时仍判定该 Agent 必须处于冻结态；若登记表或审计日志本身为符号链接或 JSON 损坏，一律默认拒绝抛出 `EvolutionFreezeInvalidSealError`。
3. **可选环境级覆盖 —— 宿主/部署强制策略（`require_frozen`）**：
   - 生产环境可额外开启宿主机级 `require_frozen` 策略（或配合 Tier 2 只读挂载与 KMS 签名），要求该宿主机上所有 Agent 必须持有合法封签，不因单 Agent `unfreeze` 而放行执行。

#### 崩溃安全的写入/解除顺序（何时才能解除“必须冻结”）

- **写入“必须冻结”（`freeze`）**：
  1. 原子写入 `<agentDir>/evolution_freeze.json`；
  2. 向 `<agentDir>/evolution_freeze_audit.jsonl` 追加 `freeze` 记录；
  3. 在 `<projectDir>/evolution_freeze_registry.json` 中原子写入该 Agent 的 `{ frozen: true, surface_root_digest, policy, policy_digest, ... }` 承诺。
  - 若在步骤 1、2 或 3 之后崩溃，重启后 Agent 均已处于受保护冻结态；若在步骤 1 之前崩溃，则仍为干净的 `Mutable`。
- **解除“必须冻结”（`unfreeze` —— 唯一合法解除路径）**：
  - 持久冻结承诺**只能**由已认证的人类管理员携带非空变更原因执行 `unfreeze` 来解除（本地 `api-token` 或任何非人类调用一律返回 `403 human_required`）。
  - 采用反向崩溃安全顺序：
    1. 向 `<agentDir>/evolution_freeze_audit.jsonl` 追加 `unfreeze` 记录（操作者、时间戳、必填原因与原 `surface_root_digest`）；
    2. 删除 `<agentDir>/evolution_freeze.json`；
    3. 从 `<projectDir>/evolution_freeze_registry.json` 中原子移除该 `<agent_id>` 条目。
  - 若在步骤 1 与 2 之间崩溃，登记表与封签仍在（维持 `Frozen (Verified)`）；若在步骤 2 与 3 之间崩溃，登记表仍在而封签已删（落入 `Frozen (Compromised / Unverified)` 默认拒绝，待管理员重跑 `unfreeze` 完成清理）；只有完整走完步骤 3 后，Agent 才恢复为 `Mutable`。
  - **封签丢失/损坏时的应急恢复**：当已冻结 Agent 的封签意外丢失或损坏而项目登记表（或未关闭的 `freeze` 审计记录）仍生效时，经认证的人类管理员可通过显式恢复模式执行带审计原因的 `unfreeze`（日志记录 `recovered_missing_seal: true`），清理异常冻结承诺并在核验状态后重新封签。

#### 重启后有效状态判定表

只要满足以下**任意一条**，运行时即判定该 Agent 处于“声明必须冻结”状态：（a）`<projectDir>/evolution_freeze_registry.json` 中存在该 `<agent_id>` 的有效冻结记录；（b）`<agentDir>/evolution_freeze_audit.jsonl` 最近一条生命周期事件为 `freeze`；（c）宿主/部署策略启用了 `require_frozen`；（d）磁盘上存在 `<agentDir>/evolution_freeze.json`。

| 持久冻结承诺（项目登记表 / 未关闭 `freeze` 审计） | 宿主 `require_frozen` 策略 | `<agentDir>/evolution_freeze.json` | 重启后判定状态 | 强制运行时行为 |
| --- | --- | --- | --- | --- |
| 无（从未冻结，或已由授权 `unfreeze` 解除） | `false` | 不存在 | **`Mutable`（可变态）** | 正常可变执行；保持 PenguinHarness 现有全部行为不变。 |
| 存在（或为无但存在合法封签） | 任意 | 存在、格式合法、`surface_root_digest` 与 `policy`/`policy_digest` 均与登记表一致（若有）且匹配 `agent_state/` | **`Frozen (Verified)`（已冻结且验签通过）** | 按已核验策略在四层冻结隔离下运行；拒绝一切 `agent_state/` 写入。 |
| 存在 | `false` 或 `true` | **缺失 / 不可读** | **`Frozen (Compromised / Unverified)`** | **默认拒绝**：抛出 `EvolutionFreezeMissingSealError`，写入 `verify_failed` 审计，拒绝打开上下文。 |
| 无 | `true` | **缺失 / 不可读** | **`Frozen (Compromised / Unverified)`** | **默认拒绝**：抛出 `EvolutionFreezeMissingSealError`，写入 `verify_failed` 审计，拒绝打开上下文。 |
| 任意 | 任意 | 存在，但损坏、为软链、身份不符、`surface_root_digest` 或 `policy`/`policy_digest` 与登记表不符，或 `agent_state/` 漂移 | **`Frozen (Compromised / Unverified)`** | **默认拒绝**：抛出 `EvolutionFreezeInvalidSealError` 或 `EvolutionFreezeTamperedError`，写入 `verify_failed` 审计，拒绝打开上下文。 |

#### 重启判定示例

1. **示例一：从未冻结（`research-bot`）**
   - `research-bot` 从未执行过 `freeze`：`<projectDir>/evolution_freeze_registry.json` 中没有该 Agent 条目（或文件不存在），`evolution_freeze_audit.jsonl` 无 `freeze` 记录，宿主策略 `require_frozen` 为 `false`，且不存在 `evolution_freeze.json`。
   - **重启后预期行为**：校验返回 **`Mutable`**，会话、记忆写入与 RSI 工具链均照常运行。
2. **示例二：已冻结但缺少封签（`prod-support`）**
   - 管理员此前对 `prod-support` 执行过 `freeze`，`<projectDir>/evolution_freeze_registry.json` 登记表保持完整，包含 `agents["prod-support"] = { frozen: true, surface_root_digest: "a1b2...", policy: { memory_mode: "read_only", hooks_policy: "disabled", require_sandbox: true, allow_vault_updates: false }, policy_digest: "c3d4..." }`，且 `evolution_freeze_audit.jsonl` 中存在未关闭的 `freeze` 记录；此时宿主机全局 `require_frozen` 仍为 `false`。
   - 服务端重启前，**仅** `<agentDir>/evolution_freeze.json` 封签文件未经 `unfreeze` 被删除或移走（登记表及其中的 `policy` 与 `policy_digest` 均完好无损）。
   - **重启后预期行为**：在打开模型上下文或执行定时任务前，校验器读取完整的登记表记录（及 `evolution_freeze_audit.jsonl` 中未关闭的 `freeze` 记录），判定 `prod-support` 必须处于冻结态，随即发现 `evolution_freeze.json` 缺失，直接进入 **`Frozen (Compromised / Unverified)`** 并**默认拒绝**抛出 `EvolutionFreezeMissingSealError`，同时向审计日志追加 `verify_failed`，绝不退化为 `Mutable`。即便 `evolution_freeze_audit.jsonl` 一并被删，完整的项目级登记表仍会按 `EvolutionFreezeMissingSealError` 拦截。相对地，若 `evolution_freeze.json` 仍存在于磁盘但已**损坏**（JSON 畸形、截断或被替换为软链），或被替换为 `surface_root_digest` / `policy` / `policy_digest` 与登记表不符的伪造封签，则按下方错误分类表归为 `EvolutionFreezeInvalidSealError` 并默认拒绝。
3. **示例三：已授权解冻（`prod-support` 维护窗口）**
   - 已认证的人类管理员填写变更原因 `"CHG-2026-042: 升级合规提示词"` 对 `prod-support` 执行 `unfreeze`。控制面依次向 `evolution_freeze_audit.jsonl` 追加 `unfreeze` 记录、删除 `evolution_freeze.json`，并从 `<projectDir>/evolution_freeze_registry.json` 原子移除 `agents["prod-support"]`。
   - **重启后预期行为**：项目登记表中已无 `prod-support` 的冻结承诺，`evolution_freeze_audit.jsonl` 最近一条生命周期事件为 `unfreeze`（历史冻结与解冻审计轨迹完整保留），且无 `evolution_freeze.json`。
     - 若宿主策略 `require_frozen` 为 `false`，`prod-support` 恢复为 **`Mutable`**，运维可进行受控修改并重新封签；
     - 若生产宿主机启用了环境级 `require_frozen = true`，即使单 Agent 已解冻，在重新封签前仍会被 `EvolutionFreezeMissingSealError` 拦截执行，实现单 Agent 承诺与环境级策略的清晰解耦。
4. **示例四：文件不变、策略不一致时拒绝执行（`prod-support` 策略篡改验收用例）**
   - 管理员以 `policy: { memory_mode: "disabled", hooks_policy: "disabled", require_sandbox: true, allow_vault_updates: false }` 冻结 `prod-support`，`<projectDir>/evolution_freeze_registry.json` 同步持久记录 `surface_root_digest` 与 `policy` / `policy_digest`。
   - 重启前，`agent_state/` 内所有文件保持逐字节不变（`surface_root_digest` 仍与目录一致），但 `<agentDir>/evolution_freeze.json` 被改写为 `memory_mode: "read_only"` 或 `hooks_policy: "read_only_verified"`。
   - **重启后验收预期**：校验器重新计算规范化 `policy_digest` 并将 `seal.policy` 与 `<projectDir>/evolution_freeze_registry.json` 比对，在文件清单未变的情况下仍识别出策略不一致，直接**默认拒绝**抛出 `EvolutionFreezeInvalidSealError`，向 `evolution_freeze_audit.jsonl` 追加 `verify_failed`，并拒绝打开模型上下文及启动/恢复任何 Session。
5. **示例五：工作台首次加载/重载及冻结—解冻—再冻结往返的数据衔接（带 `ops-board` 工作台的 `prod-support`）**
   - 管理员安装 `agent_state/workbenches/ops-board/`（包含初始 `state.json = { ticketCount: 41 }`、`package.json`、`index.ts`、`ui/App.tsx` 以及一个普通源码文件 `state.json.tmp`，此时尚未加载过该工作台）并直接执行冻结（`package.json`、`index.ts`、`ui/App.tsx` 与 `state.json.tmp` 均纳入 `entries` 封签；`.build/**`、`.harness/**`、`state.json` 与 `state.json.penguin-tmp<随机串>` 排除出清单）。
   - 服务端重启后，`WorkbenchService` 先校验冻结封签，再从已封签源码首次加载 `ops-board`（在宿主独占目录 `<agentDir>/runtime_cache/workbenches/ops-board/` 生成 `.harness/`、`.harness/ui/`、编译 JS 与 `status.json`），读到初始值 `41`，随后业务操作调用 `host.setState({ ticketCount: 42 })`。再次执行 `verify` 与打开新 Session 仍以 **`Frozen (Verified)`** 通过。
   - 随后经授权人类管理员执行 `unfreeze` 并重启服务：`ops-board` 读到 **`42`**（不会回退到 `41`），业务操作继续调用 `host.setState({ ticketCount: 43 })`；管理员再次冻结并重启后，`ops-board` 读到 **`43`** 且 `verify` 仍返回 **`Frozen (Verified)`**。
   - 相对地，若修改 `agent_state/workbenches/ops-board/index.ts`、修改固定名源码文件 `agent_state/workbenches/ops-board/state.json.tmp`，或在 `agent_state/workbenches/ops-board/state.json` / `.build/` 下放置符号链接，则立即抛出 `EvolutionFreezeTamperedError` 默认拒绝。

### 规范化冻结封签格式

冻结封签存放在 `agent_state/` 之外的 `<agentDir>/evolution_freeze.json`，避免封签自身污染被哈希目录。封签通过临时文件 + `fsync` + `rename` 原子写入，默认权限 `0644`（严格单用户模式可设为 `0600`）。

v1 封签字段包括：

- `schema_version`：`1`
- `project_id`、`agent_id`：绑定所属项目与 Agent 标识，防止跨 Agent 复制复用封签
- `frozen_at`：ISO-8601 UTC 时间戳
- `frozen_by`：经鉴权的人类操作者标识（绝不允许为 `"agent"` 或 `"api-token"`）
- `reason`：非空的人类变更管控原因（如发布单号或审计编号）
- `source_snapshot_ref`：可选的快照 ID 或 `agent_state.git` 提交哈希
- `policy`：
  - `memory_mode`：`"read_only"`（默认——只读注入现有 `MEMORY.md` 索引并抑制写入指令）或 `"disabled"`（完全不向模型上下文注入记忆）
  - `hooks_policy`：`"disabled"`（默认——冻结期间不执行已安装钩子）或 `"read_only_verified"`（仅允许已封签钩子在沙箱隔离下运行，且执行后复验封签）
  - `require_sandbox`：`true`（v1 强制要求；冻结态 Agent 拒绝无沙箱 Session）
  - `allow_vault_updates`：`false`（默认将 `.vault.toml` 纳入封签；设为 `true` 时将其排除出清单以支持免解冻轮换凭据，但仍对 Agent 运行时保持写拒绝）
- `hash_algorithm`：`"sha256"`
- `surface_root_digest`：对按规范排序后的文件条目序列化文本（`<posix_rel_path>\0<entry_kind>\0<size>\0<sha256>\n`）计算得到的 SHA-256 十六进制摘要
- `entries`：按路径排序的 `agent_state/` 下全部常规文件列表 `{ path, sha256, size }`，排除宿主管理的工作台运行时产物（`workbenches/<id>/.build/**`、`workbenches/<id>/.harness/**`、`workbenches/<id>/state.json`、`workbenches/<id>/state.json.penguin-tmp<随机串>`——绝不排除固定名 `state.json.tmp`）以及当 `policy.allow_vault_updates` 为 `true` 时的 `.vault.toml`
- `signature`：可选的分离式企业签名信封（`{ key_id, algorithm, value }`），覆盖去除 `signature` 字段后的规范化载荷，用于 CI/KMS 签名背书

#### 规范化与符号链接规则

- 相对路径统一规范为 POSIX `/` 分隔符，并按 UTF-8 码点字典序排序，确保 Linux、macOS 与 Windows 生成完全一致的封签。
- **`agent_state/` 内任何位置的符号链接在冻结时一律拒绝，在验签时一律判定为篡改**。若允许冻结目录包含软链，外部可写文件便可绕过封签静默改变 Agent 行为。
- 空目录与宿主管理的工作台运行时产物（`workbenches/<id>/.build/**`、`workbenches/<id>/.harness/**`、`workbenches/<id>/state.json`、`workbenches/<id>/state.json.penguin-tmp<随机串>`）不计入 `entries`；固定名 `state.json.tmp` 作为潜在工作台源码仍纳入封签保护。仅封签常规文件参与 `surface_root_digest` 计算，但零符号链接规则仍覆盖整个 `agent_state/` 目录树（含上述排除路径）。
- `.vault.toml` 纳入清单时仅对其原始字节做哈希，**封签文件、错误消息与审计日志绝不得包含任何文件内容或密钥明文**。

### 校验时机与独立具名错误

遵循 [PRFC-0023](./PRFC-0023-harness-meta.zh.md) 的约定，每一类冻结异常都抛出独立的具名默认拒绝错误，绝不静默退化为可变态：

| 错误类型 | 触发条件 | 强制行为 |
| --- | --- | --- |
| `EvolutionFreezeMissingSealError` | 持久冻结承诺（`evolution_freeze_registry.json` 或未关闭 `freeze` 审计记录）或宿主/调用方 `require_frozen` 策略要求该 Agent 冻结，但 `evolution_freeze.json` 缺失或不可读。 | 拒绝打开上下文；记录 `verify_failed` 审计事件。 |
| `EvolutionFreezeInvalidSealError` | `evolution_freeze.json`（或 `evolution_freeze_registry.json` / `evolution_freeze_audit.jsonl`）为软链或 JSON 非法、`schema_version` 不受支持、`project_id`/`agent_id` 不匹配、`surface_root_digest` 自检或与登记表比对失败、`policy`/`policy_digest` 缺失或与登记表不一致（即便 `agent_state/` 文件未变），或分离签名无效。 | 拒绝打开上下文；绝不视为未冻结。 |
| `EvolutionFreezeTamperedError` | `agent_state/` 下存在相对封签清单的新增、删除、修改文件或新增符号链接。 | 拒绝打开上下文；汇报精确的相对路径差异（`added`、`removed`、`modified`、`symlinks`），不泄露文件内容。 |
| `EvolutionFreezeUnconfinedSessionError` | 调用方尝试以 `danger-full-access`、关闭沙箱开关、缺少可用操作系统沙箱后端，或在无法保证控制凭据（`<root>/api-token`、`<root>/web.db`、鉴权存储、`PENGUIN_API_TOKEN`）对冻结进程不可读或具备等效隔离（如不支持 `mask-paths` 的 `sandbox-dsh`）的环境下启动或恢复冻结态 Agent 的 Session。 | 拒绝启动与恢复 Session；记录 `unconfined_refused` 审计事件；绝不静默降级为仅只读或无隔离运行。 |
| `EvolutionFreezeWriteDeniedError` | 文件工具、钩子、RSI 工具链或 Agent 级写操作试图创建、编辑或删除解析后落入 `agent_state/`、`evolution_freeze.json`、`evolution_freeze_audit.jsonl` 或 `<projectDir>/evolution_freeze_registry.json` 的路径。 | 在任何文件系统 I/O 前拒绝；将拦截路径记入审计日志。 |

完整性校验在**四个生命周期检查点**触发：

1. **每次模型上下文打开前**：涵盖 Session 创建、压缩后上下文轮换与关闭上下文恢复，在加载 `system_config.yaml`、`AGENTS.md`、技能、记忆、钩子与定时任务之前执行。
2. **执行任何定时任务前**：在服务端调度器触发目标 Agent 任务之前执行。
3. **执行钩子包前后**：当 `hooks_policy` 为 `"read_only_verified"` 时，钩子执行前后均复验封签，防止旁路篡改进入下一轮上下文。
4. **按需巡检（`verify`）**：通过 CLI/API 供合规审计与集群健康探针随时调用。

### 四层联动强制契约

#### 第一层：控制面与权限隔离

- **冻结、解冻与应急解冻必须由独立于本地令牌的管理员本人授权**：现有插件设置等路由复用的 `requireHuman` 检查（`library/auth/src/require-human.ts`）仅拒绝直接以 Bearer 携带的本地 `api-token`（`sessionVia === "token"`），**不能独立证明操作者是人类**——持有本地令牌（`PENGUIN_API_TOKEN`）的进程可通过 `POST /api/remote/session` 将其换取为 Remote Cookie 会话，或经 `penguin auth token` 签发登录态、凭令牌重置密码后登录并通过检查。因此，**冻结（`freeze`）、解冻（`unfreeze`）以及封签缺失/损坏时的应急解冻**都必须满足独立于本地令牌的管理员本人授权：
  - 凡仅凭本地 `api-token` **或由该本地令牌派生、换取得到的任何会话/凭据**（包括 `POST /api/remote/session` 换取的 Remote 会话、`penguin auth token` 签发的会话，以及经本地令牌重置密码获得的会话）发起的冻结、解冻或应急解冻请求，一律返回 **`403` `human_required`** 拒绝，且不得修改封签、登记表或冻结状态。
  - 上述三类状态转换必须通过独立于本地令牌权限域的管理员本人认证凭据授权（例如不可由 `api-token` 签发或重置的管理员本人交互式口令/Passkey/TOTP 复核，或独立带外宿主机操作系统管理员控制通道），方可执行。
- **Agent State 变更路由**——编辑 `AGENTS.md` 或 `system_config.yaml`、安装/移除技能、改写记忆主题或 `MEMORY.md`、安装/修改钩子、增删改定时任务、挂载/卸载工作台或导入状态——首先检查冻结态，命中冻结时一律返回 **`423 Locked`** 及机器可读错误码 `evolution_frozen`。
- **解冻与应急解冻审计及承诺解除**：执行 `unfreeze`（含封签缺失/损坏时的应急恢复解冻）时必须先向 `evolution_freeze_audit.jsonl` 追加 `unfreeze` 记录（含时间戳、经核验的人类管理员主体、必填原因、应急恢复标记（如适用）与原 `surface_root_digest`），移除 `evolution_freeze.json`（若存在），最后从 `<projectDir>/evolution_freeze_registry.json` 原子清除该 `<agent_id>` 的持久冻结承诺。

**验收预期（第一层授权边界）：**

1. 直接携带 `PENGUIN_API_TOKEN` 调用 `freeze`、`unfreeze` 或应急解冻，必须返回 **`403` `human_required`**，`<agentDir>/evolution_freeze.json` 与 `<projectDir>/evolution_freeze_registry.json` 保持不变。
2. 先用本地 `api-token` 换取派生会话（例如调用 `POST /api/remote/session` 或 `penguin auth token`）再调用 `freeze`、`unfreeze` 或应急解冻，同样必须返回 **`403` `human_required`**，封签与登记表均不得变更。
3. 使用独立于本地令牌的管理员本人授权（无法由本地令牌派生）并填写非空原因调用 `freeze`、`unfreeze` 或应急解冻时，操作成功并在 `evolution_freeze_audit.jsonl` 中记录经核验的管理员身份。

- **冻结生效时已有会话、运行中任务与后台进程的切换流程**：由于 `SessionManager.invalidateAgentRuntimes`（`library/platform/src/session-manager.ts`）会让运行中的任务沿用启动时的原权限，且空闲会话可能仍保留后台进程或终端，执行 `freeze` 必须遵循“先静默排空、再计算封签、最后按冻结权限恢复服务”的四步切换：
  1. **暂停新任务准入**：控制面原子将目标 Agent 置入 `freezing` 门禁，拒绝新建 Session、向已有 Session 提交新 Task、触发定时任务及所有 Agent State 写操作，统一返回 `423 Locked`（`evolution_freezing`）。
  2. **排空或中止已有任务并清理后台进程**：对目标 Agent 当前运行中的可变态 Task，在有限宽限时间内等待其结束，或在管理员指定强制切换时立即中止（若宽限期届满仍有未结束任务且未指定强制中止，则 `freeze` 干净失败并解除 `freezing` 门禁，不写入封签）；同时终止并回收该 Agent 下所有活跃及空闲冻结前会话遗留的后台进程、子代理运行与持久终端，并驱逐内存中全部缓存的可变态 `Agent`/`Session` 运行时（调用 `invalidateAgentRuntimes` 并立即释放空闲条目），避免任何旧句柄继续沿用冻结前权限。
  3. **计算封签并持久提交**：仅当目标 Agent 零可变态在途任务且零冻结前后台进程残留后，才计算 `surface_root_digest`、原子写入 `evolution_freeze.json`、追加 `freeze` 审计记录并提交 `<projectDir>/evolution_freeze_registry.json`。
  4. **按冻结权限恢复服务**：封签与登记表提交完成后解除 `freezing` 门禁；此后新建 Session 及恢复既有 Session 均从头经过冻结验签检查点（强制 PRFC-0009 沙箱、控制凭据隔离、刷新只读系统提示词与 ToolFs 写前拦截），同时从轨迹文件完整保留既有对话历史。

#### 第二层：上下文打开期只读塑形

已验签的冻结态 Agent 打开模型上下文时：

- **跳过工作树记忆自动合并**：冻结状态下不得向 `agent_state/memory/` 回写合并结果。
- **记忆提示词塑形**：当 `memory_mode` 为 `"read_only"` 时，仍可只读注入既有 `MEMORY.md` 索引，但移除引导模型新建、更新或整理记忆文件及主题脚本的指令，替换为简洁的只读声明；当 `memory_mode` 为 `"disabled"` 时彻底省略记忆段。
- **定时任务与技能清单**保持只读元数据可见，使模型知晓已审批能力而不尝试修改定义。

#### 第三层：核心层写前运行时拦截（文件工具、钩子、子代理与 RSI 工具链）

- **文件工具 `FsPort` 守护包装**：为 Session 的 `ToolFs` 包装一层默认拒绝的冻结守护，拦截所有写原语（`mkdir`、`writeFileAtomic`）。在委派底层端口前，同时解析词法规范路径及现有祖先目录与末级符号链接链的真实落点；凡落入 `agent_state/`、`evolution_freeze.json`、`evolution_freeze_audit.jsonl` 或 `<projectDir>/evolution_freeze_registry.json` 者，在发生任何磁盘写入前直接抛出 `EvolutionFreezeWriteDeniedError`。
- **子代理继承**：由冻结态父 Agent 通过 `run_subagent` 派生的子 Session 自动继承冻结约束，禁止降级为可变态或无隔离态；未经宿主策略显式许可，冻结态 Agent 不得派生指向其他可变 Agent 的子会话。
- **钩子执行控制**：在默认 `hooks_policy: "disabled"` 下，冻结期间完全跳过 `agent_state/hooks/` 中的钩子脚本；在 `"read_only_verified"` 下，钩子须在相同冻结沙箱策略中执行，并在控制权交回 Session 前复验封签。
- **RSI 工具链门禁（[PRFC-0019](./PRFC-0019-rsi-toolkits.zh.md)）**：优化工具链在作业启动与写回产物前检查目标 Agent 冻结状态，命中冻结立即抛出 `EvolutionFreezeWriteDeniedError`，引导运维在预发克隆副本上执行优化。

#### 第四层：强制操作系统沙箱与控制凭据不可读隔离（[PRFC-0009](./PRFC-0009-sandbox.zh.md)）

核心层写前守护能完整覆盖 `write_file` 与 `edit_file`，但 `exec_command` 和 stdio MCP Server 会启动任意子进程绕过 JavaScript 端口；同时，[PRFC-0009](./PRFC-0009-sandbox.zh.md) 明确指出**「只读（`ro`）」仅限制写入，不阻止读取 `<root>/api-token`、`<root>/web.db` 与 `~/.penguin/data`**，要隐藏控制凭据必须依赖屏蔽路径（`mask-paths`）或等效的操作系统隔离。因此，**写隔离与“控制凭据对冻结进程不可读（或等效隔离）”共同构成冻结态 Agent 启动与恢复 Session 的硬性前提**：

- 为冻结态 Agent 启动或恢复 Session 时，必须同时满足：（a）存在已激活的操作系统沙箱后端且有效策略为 `workspace-write` 或 `read-only`（绝不允许 `danger-full-access`）；（b）**保证宿主控制凭据（`<root>/api-token`、`<root>/web.db`、鉴权/会话存储及 `PENGUIN_API_TOKEN`）对冻结进程不可读或具备等效隔离**：
  - **环境变量隔离**：冻结态工具、命令与 stdio MCP 子进程绝不得继承 `PENGUIN_API_TOKEN` 或任何管理员/控制面凭据。
  - **文件系统/OS 隔离**：激活的沙箱后端必须支持并启用 `mask-paths`（如 Linux 的 `sandbox-bwrap`、macOS 的 `sandbox-seatbelt`、Windows 的 `sandbox-wsl`）以遮蔽 `<root>/api-token`、`<root>/web.db` 及控制凭据路径；**或者**部署环境提供等效的操作系统级隔离（如 Tier 2 独立 OS UID / 容器 / 挂载命名空间，使控制凭据在冻结工作进程视图中不存在或归属不可访问的控制面 UID `0600`）。
  - **无法保证时默认拒绝运行**：若宿主机关闭沙箱、缺少可用后端，或当前后端无法保证控制凭据不可读（例如按 [PRFC-0009](./PRFC-0009-sandbox.zh.md) 不支持 `mask-paths` 的 `sandbox-dsh`）且缺乏经声明的等效 OS/命名空间凭据隔离，则**启动新 Session 与恢复既有 Session 均必须默认拒绝**，抛出 `EvolutionFreezeUnconfinedSessionError` 并追加 `unconfined_refused` 审计事件。
- 沙箱策略明确确保 `<agentDir>/agent_state`、`<agentDir>/runtime_cache`、`<agentDir>/evolution_freeze.json`、`<agentDir>/evolution_freeze_audit.jsonl`、`<projectDir>/evolution_freeze_registry.json` 以及 `<projectDir>/.project_config.toml` 对受限命令与 `fs-worker` 不可写，同时保持 `scratchpad/`、`traces/`、`app/`（仅存放非可执行的工作台业务数据与状态，绝不作为宿主可执行代码加载）及任务 Workspace 按策略可写。
- 冻结态 Agent 的命令策略默认禁止提权、关闭沙箱隔离或放宽凭据遮蔽的豁免规则。

**验收预期（第四层控制凭据隔离）：**

1. 在具备 `mask-paths` 能力的沙箱后端（`sandbox-bwrap`、`sandbox-seatbelt` 或 `sandbox-wsl`）或已启用 Tier 2 独立 UID/命名空间隔离的宿主机上，冻结态 Agent 的 Session 启动与恢复均正常放行；在冻结子进程内，`PENGUIN_API_TOKEN` 未注入，且读取 `<root>/api-token` 或 `<root>/web.db` 必然失败（被遮蔽或无权访问）。
2. 在仅具备不支持 `mask-paths` 的后端（如 `sandbox-dsh`）且无等效 OS 凭据隔离的宿主机上，或任何控制凭据仍对冻结进程可读的环境中，冻结态 Agent 的 Session 启动与恢复均直接抛出 `EvolutionFreezeUnconfinedSessionError` 拒绝运行，向 `evolution_freeze_audit.jsonl` 记录 `unconfined_refused`，且不启动任何模型轮次或子进程。

### 审计日志格式

`<agentDir>/evolution_freeze_audit.jsonl` 是位于 `agent_state/` 之外的只追加 JSON Lines 日志，每行记录：

- `timestamp`：ISO-8601 UTC 时间戳
- `event`：`"freeze"` | `"unfreeze"` | `"verify_ok"` | `"verify_failed"` | `"write_denied"` | `"unconfined_refused"`
- `project_id`、`agent_id`
- `actor`：控制面操作记录人类主体 ID，运行时自动检查记录 `"runtime"`
- `surface_root_digest`：当前封签摘要（如可用）
- `detail`：结构化详情（冻结/解冻原因、`verify_failed` 时的漂移相对路径、`write_denied` 时的拦截路径与工具名——绝不含文件内容或密钥明文）

## Invariants
[invariants]: #invariants

### Fail-closed seal verification

> 冻结态 Agent 每次打开模型上下文前都必须校验规范化冻结封签，凡封签缺失、格式损坏或冻结状态面发生漂移一律拒绝执行，绝不退化为可变态。

由于 Agent 会在每次 Session 创建、压缩轮换与关闭上下文恢复时重读状态目录，仅在服务端启动时校验一次无法发现运行期或会话间的篡改。以独立具名错误默认拒绝，才能保证损坏或未授权修改绝不会悄无声息地把锁定态生产 Agent 变回可变态。

### No self-unfreeze or token-driven transition

> 运行中的 Agent、其子代理、其钩子、RSI 工具链、本地 API Token 及其派生会话均不得执行冻结、解冻、应急解冻或篡改冻结封签与登记表。

若允许本地 API Token 或由其换取的派生会话（如可通过现有 `requireHuman` 检查的 `POST /api/remote/session` Remote 会话）触发冻结、解冻或应急解冻，冻结锁便会退化为可被提示词注入或子进程越权一步绕过的软约束。强制要求独立于本地令牌的管理员本人授权（其余一律 `403 human_required`）将全部冻结生命周期转换锚定在 Agent 权限域之外，而 Tier 2 操作系统隔离进一步将该边界巩固到多人类运维场景。

### No unconfined or credential-exposed fallback under freeze

> 冻结态 Agent 绝不在缺少 [PRFC-0009](./PRFC-0009-sandbox.zh.md) 操作系统写隔离，或无法保证控制凭据对冻结进程不可读（及无等效隔离）的环境中启动或恢复 Session。

单靠文件工具守护无法阻止命令子进程或 stdio MCP Server 直接改写冻结状态面或冻结封签，而仅靠只读挂载仍允许读取 `<root>/api-token` 与 `<root>/web.db`。当写隔离或控制凭据不可读前提任一无法保证时（例如仅有不支持 `mask-paths` 的 `sandbox-dsh` 且无等效 OS 隔离）直接拒绝启动与恢复 Session，可诚实守住安全边界，避免给出虚假的合规保证。

### Writable ephemera separation

> 冻结 Agent 时锁定冻结状态面及其冻结封签，同时保持可写运行时临时面及沙箱允许的任务 Workspace 可写。

生产环境中的 Agent 仍需正常完成任务、落盘审计轨迹、使用压缩草稿目录并持久化工作台业务数据。将冻结边界精确对齐至冻结状态面可避免业务中断，防止运维人员为了维持工作台或轨迹功能而被迫关闭冻结。

## Drawbacks
[drawbacks]: #drawbacks

- **上下文打开期哈希开销**：每次打开模型上下文都对 `agent_state/` 全量计算 SHA-256 会带来一定磁盘读取成本。对常规 Agent 状态（数十至数百个小型 Markdown、YAML 与脚本文件）仅需数毫秒；但若将大型二进制资产放入 `agent_state/skills/` 或 `agent_state/workbenches/`，校验耗时将随之线性增长，因而大体积可再生资产应存放在 `app/cache/`。
- **宿主机前置条件更严格**：由于冻结态 Agent 同时拒绝无隔离降级与控制凭据可读环境，仅具备不支持 `mask-paths` 后端的宿主机（例如未启用 WSL2、仅靠 `sandbox-dsh` 的 Windows 环境）必须先启用支持路径遮蔽的 [PRFC-0009](./PRFC-0009-sandbox.zh.md) 后端或部署 Tier 2 独立 OS/命名空间凭据隔离，方可承载冻结态生产 Agent。
- **严格封签下的凭据轮换成本**：默认将 `.vault.toml` 纳入封签意味着轮换 Agent 级 API 密钥时，要么走解冻/重冻流程，要么在冻结策略中显式启用 `allow_vault_updates: true`。
- **持续迭代流程调整**：习惯在线上实时积累记忆的团队需要切换为离线闭环（回收轨迹 → 预发环境演化 → 评测门禁 → 重冻晋级发布）。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

### 将封签置于 `agent_state/` 之外而非写入 `system_config.yaml`

若在 `agent_state/system_config.yaml` 中添加 `frozen: true` 标志，不仅会产生“目录哈希包含自身封签”的循环依赖，还会让能够带外改写 `system_config.yaml` 的攻击者顺手将 `frozen` 改回 `false`。将 `evolution_freeze.json` 置于 `agent_state/` 之外可保持目录清单完全自洽，也便于 Tier 2 部署对封签文件实施独立只读挂载或属主隔离。

### 完整清单校验 vs. 仅依赖操作系统只读权限（`chmod a-w`）

在同一 OS UID 下仅对 `agent_state/` 执行 `chmod -R a-w` 无法阻止同属主进程执行 `chmod u+w`，在 Windows 上行为也不一致，且无法向审计方证明线上运行的具体是哪一版已审批快照。将操作系统沙箱与规范化 SHA-256 冻结封签结合，既能在 Linux、macOS 与 Windows 上提供一致语义，又能给出单一可核验的 `surface_root_digest`。

### 完全关闭记忆 vs. 只读记忆模式

许多企业 Agent 依赖上线前训练阶段沉淀在 `MEMORY.md` 中的领域规范与机构知识。默认采用 `memory_mode: "read_only"` 既能保留已有知识，又能杜绝线上记忆投毒；同时保留 `"disabled"` 选项满足严格无状态合规场景。

### 拒绝 `agent_state/` 内符号链接 vs. 跟随符号链接计算哈希

若封签时跟随符号链接计算目标文件哈希，则被封签目录之外的可写文件变更就会间接篡改 Agent 行为而不改变目录内的链接条目。直接禁止冻结态 `agent_state/` 包含符号链接，可让封签边界完全自封闭，从源头消除一整类路径别名与 TOCTOU 风险。

## Prior art
[prior-art]: #prior-art

- **容器镜像摘要固定与只读根文件系统（`--read-only` + 显式可写挂载卷）**：生产容器普遍将不可变的摘要锁定镜像与明确挂载的可写运行目录解耦，而非在可变根文件系统内部维护黑名单。
- **Linux dm-verity 与 OCI/cosign 制品背书**：在执行前对不可变目录树执行加密完整性校验，出现块或清单不匹配即默认拒绝，并支持分离式 KMS/HSM 签名验真。
- **PenguinHarness [PRFC-0009](./PRFC-0009-sandbox.zh.md) 与 [PRFC-0023](./PRFC-0023-harness-meta.zh.md)**：分别提供了操作系统沙箱隔离原语（`workspace-write` 默认只读保护 `agent_state/`、`fs-worker` 将文件工具纳入沙箱）以及“元数据缺失与损坏必须抛独立具名默认拒绝错误”的仓内约定。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **双人复核解冻（Four-Eyes Unfreeze）**：企业部署是否需要在控制面内置可选的第二管理员复核钩子，还是将多方审批留给外部 CI/CD 发布流水线？
- **Project 级命令策略与模型路由锁定**：`<projectDir>/.project_config.toml` 保存了同项目多个 Agent 共享的 `command_policy` 与模型端点。后续封签版本是否应支持可选固定该 Agent 所引用的模型条目与 `command_policy` 摘要，还是将 Project 级治理作为独立锁处理？
- **只读钩子白名单声明体验**：当企业希望在 `hooks_policy: "read_only_verified"` 下保留观测或 DLP 类 `pre_tool_use` 钩子时，钩子清单应以何种字段区分“只读合规钩子”与“自进化反思钩子”？

## Future possibilities
[future-possibilities]: #future-possibilities

- **分离式 KMS / Sigstore 验签**：支持通过环境变量或宿主策略固定企业公钥来验证 `evolution_freeze.json` 签名，使即便是被攻陷的同 UID 进程也无法伪造重签。
- **集群合规看板与漂移告警**：在 Web App 与 CLI 状态输出中统一展示各 Agent 的冻结状态、`surface_root_digest` 以及近期 `write_denied` / `verify_failed` 审计事件。
- **预发到生产一键晋级封签流**：提供一等 CLI/服务端工作流，对预发 Agent 跑完基准门禁后，在 `agent_state.git` 切出快照，原子晋级到生产 Agent 并在同一步完成封签。

## Changes

### v1.0.0

初版 RFC：系统梳理 PenguinHarness 的 7 类部署后安全与自修改风险面，定义冻结状态面与可写运行时临时面的存储边界、规范化 `evolution_freeze.json` 冻结封签与只追加审计日志、四层默认拒绝强制契约，以及 Tier 1 / Tier 2 两级信任模型。
