# Qwen3.8 SFT 自动优化：技术附录

阅读概览和执行顺序见[执行计划](README.zh.md)。本附录保留实施和复核需要的版本、配置、接口、指标及预算细节。

制定日期：2026-12-13（Asia/Shanghai）。目标任务：[PenguinHarness 社区 #87](https://github.com/Prism-Shadow/penguin-harness-community/issues/87)。

本文是待执行的研究方案，不是实验结果。已核验公开模型、框架源码和 RSI 接口；尚未安装 GPU 环境、下载权重或执行训练。文中的提升幅度是建议预注册的目标，时间是条件估算。项目新增脚本、配置和协议的名称均为拟交付接口。

建议首期研究问题：**在同一个 Qwen3.8-27B checkpoint、固定训练数据与 A100 环境下，让 PenguinHarness 研究 Agent 根据实验反馈优化 LlamaFactory SFT 配方，获得通过独立测试验证的训练成本下降或能力提升。**先完成三轮受约束的搜索，区分“找到有效配方”和“RSI 搜索优于随机搜索”两项结论。

**1. 已核验事实、首期范围与启动决策**

| 项目 | 已核验事实或建议决策 |
|---|---|
| 社区任务 | 当前 Issue 为 `in_progress`，认领人为 `@zimingluo`；目标仓库是 `Prism-Shadow/penguin-harness`。首期 SFT 范围已在认领评论提出，尚不能据此声称维护者已确认验收口径。 |
| 初始模型 C0 | `Qwen/Qwen3.8-27B`，revision `37561816e66b5b9153b1b64c10968c18c1e6f4a0`。27B dense、原生多模态、混合注意力架构、已后训练模型；首期属于继续 SFT。 |
| 训练框架 | LlamaFactory commit `6f0ec85c4aca070985c00aaf9f4984f6d84bc759`；确认支持专用 `qwen3_8` 模板。依赖范围不等于已经验证的运行环境，D0 还要冻结实际安装版本。 |
| PenguinHarness | 已核验主仓版本号 `0.2.22`，正式运行锁定实际安装 commit。RSI 平台参考 commit `e7f50c2197da0d3d1581df98c36a883bcf9d551d`。 |
| 首期训练模式 | 文本 SFT、BF16 LoRA、rank 16、alpha 32；冻结视觉塔与多模态 projector，固定可训练模块清单。首期结论只覆盖这条轨道。 |
| 思考模式 | 固定 non-thinking：`enable_thinking: false`、`preserve_thinking: false`、`reasoning_effort: medium`。后者在 non-thinking 下不生效；不使用 `off` 代替 Qwen3.8 的关闭开关。 |
| 建议实验单元 | 每个 worker 使用 4×A100 80GB，同型号、同互联、独占 GPU；microbatch=1，梯度累积=8，全局每次更新 32 条样本。可并行 2–4 个 worker。卡数与显存属于计划假设，D0 用实测校准。 |
| 固定系统条件 | attention/kernel 后端、精度、量化、并行策略、序列长度、packing、LoRA rank/targets、loss mask 均不进入首期搜索。 |
| 首期搜索内容 | 学习率、调度器、warmup、AdamW beta2、weight decay、梯度裁剪；可选扩展另立协议研究数据配比或 LoRA 容量。 |

4 卡 DDP 每卡仍要放完整基座，增加卡数不会降低单卡权重显存。27B 权重约 56GB；1×80GB 的 LoRA 可行性也须实测，不能忽略激活、logits 和临时缓冲。若只有 40GB 卡，改用经过验证的参数分片方案，或另立 QLoRA 轨道并重跑所有基线；不能悄悄量化后沿用 BF16 对照。full SFT、预训练、FP8、自定义融合算子、Muon 等新优化器实现不在首期工作量中。

启动时在 `protocol/decisions.yaml` 登记硬件、数据用途与许可、主要成功声明和范围反馈。常规基线 B0 试跑完成后，由认领人根据开发集表现与实测成本补齐以下内容，交给任务发起人确认。

| 字段 | 基线试跑后填写的内容 |
|---|---|
| `primary_metric` | 主指标、评测集版本和计分规则。拟采用严格指令遵循通过率。 |
| `quality_limits` | 主指标和每个必需分项的比较基线与容许降幅 `δ`，单位为百分点。同一指标对多个基线有要求时逐项记录。数学、代码及约定纳入的中文与思考能力分别列出指标和计分规则。 |
| `gpu_hour_caps` | 项目总 GPU 小时上限，以及 RSI 和随机搜索共用的每组上限。两组按同一口径计入训练、生成评测和失败重试。 |
| `confirmation` | 确认人、日期、确认链接和已确认的协议版本。 |

发起人确认后冻结该版本，生成正式验收配置和作业预算，两组据此启动搜索。基线试跑和管线联调可先行。

**2. 可复现基线与数据协议**

保留两种基线：C0 为原始 checkpoint 零训练评测；B0 为同一 checkpoint 经过固定参考配方后的结果。B0 不能故意设置成明显欠训练或不稳定的配方。上述起点不是“官方最优 Qwen3.8 SFT 配方”，而是经 pilot 验证后冻结的合理参考。若 B0 在目标任务上退步且无任务收益，先修正数据/模板/任务定义，再冻结搜索协议。

原始数据建议使用 [`allenai/tulu-3-sft-mixture`](https://huggingface.co/datasets/allenai/tulu-3-sft-mixture/tree/b14afda60f1bbebe55d5d2fa1e4df5042f97f8be)，revision `b14afda60f1bbebe55d5d2fa1e4df5042f97f8be`。该版本约 939,344 条，包含 `id/messages/source`。它是研究起点，不能将其中每个子集的许可视为统一可商用。

数据处理按以下顺序执行并保存每一步的计数：

1. 建立 source→领域/语言/许可的白名单，排除身份硬编码、非文本、无有效 assistant 标签和明显损坏样本。首期不引入在线数据生成。
2. 规范化后做精确去重与近重复聚类；按原始对话、来源文档、题目改写簇分组切分。明确已有 benchmark 派生样本，并与本项目 dev/test 做交叉污染检查。
3. 按 source、语言、长度分层抽取固定研究池，建议 train 80k 条、loss-dev 4k 条、封存 loss-test 4k 条；数量在清洗完成后冻结，不能为凑数跨簇取样。保留完整样本 ID、簇 ID 和 split manifest。
4. 用冻结的 tokenizer、模板、思考开关和 masking 规则离线编码。去掉监督 token 为零的样本，记录截断率、截断导致答案不完整的比例及长度分布。
5. 训练预算初值设为 **B=64M 非 padding 输入 token**，到完整 optimizer update 边界停止；同一 seed 下各配方使用完全相同的数据顺序与实际 token 前缀。不得将“32 条样本/update”当作固定 token 数。

训练池至少提供 B 所需 token；不足时优先在既定许可/source 比例下扩充训练池。若选择重复采样，必须在搜索前冻结轮次、重复次数和停止方式。不能在候选之间临时增加数据量。实际 B 允许因最后一个 update 有可记录的边界偏差；预生成每个 seed 的 batch/token 计划，让成对实验偏差一致。

能力评测另设三个层次，不能用 teacher-forced loss 代替能力：

| 集合 | 建议构成 | 用途与可见性 |
|---|---|---|
| search-dev | 自建规则可验的指令遵循/结构化输出集 2k 起，按模板族、约束组合和源文本分组；固定 400 题筛选子集 | 搜索可读题目与诊断；400 与完整集使用同一冻结评分器。数学/代码另设固定开发集，不能直接用最终公开测试题调参。 |
| sealed capability test | 与训练及 dev 分组隔离的新指令任务。规划 4k–8k 起，基线试跑后、正式搜索前测算所需规模。 | 主能力指标为 prompt-level strict pass rate；生成器、约束判定器、人工抽检记录与样本 manifest 都要交付。评测账户保管，Agent 无文件读取权限。 |
| public/regression test | 完整 IFEval、GSM8K test、HumanEval+/MBPP+ 中预先选定的一套代码基准；必要的中文与 thinking 回归集 | 最终复测及分项护栏。固定数据和评测代码 revision、推理参数及代码执行镜像。按已确认的界值检查各分项的样本量是否足够。 |

自建集为本项目拟新增的评测资产，不是已经存在的公开 benchmark。样本须有独立语义内容，不能将同一个模板的数千次替换视为数千个独立测试单元。若无法及时建设可靠主集，可交付公开基准的探索性结果，但不能声称已证明细粒度不退化。中文能力若作为声明的一部分，必须增加有统计功效的中文分组；英文占主导的数据与测试不能支撑通用中文能力结论。

固定推理参数：主轨建议单次 greedy 解码、固定最大输出长度、同一聊天模板、non-thinking；数学答案提取规则和代码执行超时固定。记录截断/无效输出率。另用模型卡推荐的采样配置做可选稳健性检查，分开报告，不能与主轨分数混算。基础模型的既有预训练污染不可由项目去重排除，报告只声明检查了本项目新增训练数据的重叠。

环境锁包含模型/数据/代码 SHA、权重与 tokenizer 文件哈希、容器 digest、Python/PyTorch/Transformers/PEFT/LlamaFactory/评测库精确版本、CUDA/驱动/NCCL、GPU 型号与互联、实际 attention 后端、启动命令、CPU/内存/存储与 seed。缓存键覆盖数据哈希、模板、思考开关、mask、cutoff 和 tokenizer revision，防止读取旧 tokenized cache。

**3. B0 配置、冒烟测试与指标定义**

以下为 B0 的核心 YAML 模板。`dataset` 等是准备脚本注册的本地数据名；runner 还须生成 `max_steps`、唯一 `output_dir`、seed、日志/保存配置和执行预算。`max_steps` 始终表示完整 B 的学习率 horizon，不能直接改成筛选阶段的步数。模板未完成渲染与 preflight 前不直接提交训练。

```yaml
model_name_or_path: Qwen/Qwen3.8-27B
model_revision: 37561816e66b5b9153b1b64c10968c18c1e6f4a0
stage: sft
do_train: true
do_eval: false
eval_strategy: "no"
finetuning_type: lora
template: qwen3_8
enable_thinking: false
preserve_thinking: false
reasoning_effort: medium
lora_target: all
lora_rank: 16
lora_alpha: 32
lora_dropout: 0.0
freeze_vision_tower: true
freeze_multi_modal_projector: true
freeze_language_model: false
dataset: sft87_train
eval_dataset: sft87_loss_dev
cutoff_len: 2048
train_on_prompt: false
mask_history: false
packing: false
neat_packing: false
ignore_pad_token_for_loss: true
bf16: true
disable_gradient_checkpointing: false
per_device_train_batch_size: 1
gradient_accumulation_steps: 8
per_device_eval_batch_size: 1
optim: adamw_torch
learning_rate: 0.00005
adam_beta1: 0.9
adam_beta2: 0.999
weight_decay: 0.0
max_grad_norm: 1.0
lr_scheduler_type: cosine
warmup_ratio: 0.03
save_only_model: false
report_to: none
seed: 42
data_seed: 42
```

正式启动命令复用真实 LlamaFactory CLI：

```bash
FORCE_TORCHRUN=1 CUDA_VISIBLE_DEVICES=0,1,2,3 \
  llamafactory-cli train configs/baseline.generated.yaml
```

GPU worker 由项目 runner 在提交前绑定设备、验证 manifest、注入 token 计量与分阶段暂停逻辑；上面命令本身不实现这些功能。训练关闭内置评测，runner 在固定 token checkpoint 上单独调用受信 evaluator，加载该 checkpoint 计算全局 token 加权 NLL 和生成能力指标；仅设置 `eval_dataset` 不会自动得到这些指标。不要在 YAML 同时设置 `eval_dataset` 和正数 `val_size`。`lora_target: all` 只选中适用的 Linear 模块，不是全参数微调；保存解析后的模块全名、可训练参数数目，检查混合注意力各分支覆盖情况。

D0/D1 必做检查：

1. 单轮、多轮、system、EOS 和空思考标签的 token-id 金样：LlamaFactory 与官方 tokenizer 模板对齐；assistant 才参与 loss，非 padding 的有效标签数正确。若加入工具数据，再增加工具调用金样。
2. 单卡加载、前后向和 100–200 updates 冒烟；再验证固定 4 卡 DDP。记录峰值显存、非有限 loss/梯度、GPU 利用、不同长度的吞吐。
3. 暂停/恢复与连续训练对照，核对学习率、optimizer state、随机状态、数据游标及 token 数；容许受记录的数值非确定性，不允许样本重放或跳过。
4. 跑通一个 B0 pilot 和 C0 能力评测；校准完整训练成本、生成评测成本、eval 方差、保存开销和阈值。出现模板错误、明显遗忘或近饱和主指标时先修正协议。

指标以 `metrics.json` 的数值为准，至少包含：

| 指标 | 计算口径与用途 |
|---|---|
| 主能力 Q | 固定能力集 strict pass rate；数学 EM、代码 pass@1、中文/思考回归分别报告，不用加权平均掩盖单项退化。 |
| 验证 NLL | 固定 loss-dev 上监督位置的 NLL 总和 / 有效标签总数；考虑 causal shift、padding、prompt mask。不能平均各 batch 的均值代替全局 token 加权。 |
| response BPB | 固定验证集中 assistant 文本的条件 NLL / (`ln(2)` ×对应 UTF-8 字节数)；特殊 token 的处理规则单列，与通用预训练 BPB 区分。 |
| 输入 token/s | 全局非 padding 输入 token / 训练活跃秒；对所有 rank 正确汇总，重计算前向不重复当作新训练 token。 |
| 监督 token/s | causal shift 后 `labels != -100` 的有效 token / 同一训练活跃秒；与输入吞吐同时记录。LF 的 `effective_tokens_per_sec` 不能直接替代它。 |
| 训练/端到端 GPUh | `Σ(每张占用 GPU 的秒数)/3600`；分别记录纯训练、加载/保存/暂停、评测和总占用。队列等待另报 wall-clock，不混进算术吞吐。 |
| Time/GPUh-to-target | 冻结的 dev 质量门槛首次连续两个观测点满足时的成本；记录观测区间，不伪造精确交叉时刻。到 B 仍未达到记未达标/右删失。 |
| 稳定性 | loss/梯度异常、OOM/超时率、截断与无效生成率、峰值 allocated/reserved 显存、各 seed 波动。 |
| MFU | 使用明确涵盖混合注意力与 LoRA 前/反向的 FLOPs 模型，除以实际训练时间及所用 A100 的 BF16 dense 峰值；披露算式/覆盖率。不能直接套 full-dense 的 `6×参数量×tokens`。算子统计不全时标为估计或 unavailable，不编造百分数。 |

绘制 Q/NLL 对输入 token、监督 token、训练 GPUh、端到端时间的曲线。相同 GPUh 的比较按预注册公共预算点取“不超过该预算的最后 checkpoint”，报告预算利用率和观测间隔；禁止挑对候选最有利的时间点。若某模型提前结束，不外推其分数或补成未实际花费的训练。

**4. 搜索空间与真实的三轮 RSI**

首期允许修改字段如下；未列字段由 schema 校验拒绝。全部维度在 D0 冻结，RSI 和随机对照使用同一空间。

| 字段 | 候选取值 | B0 |
|---|---|---|
| `learning_rate` | `2e-5, 5e-5, 1e-4` | `5e-5` |
| `lr_scheduler_type` | `cosine, linear, constant_with_warmup` | `cosine` |
| `warmup_ratio` | `0, 0.03, 0.06` | `0.03` |
| `adam_beta2` | `0.95, 0.98, 0.999` | `0.999` |
| `weight_decay` | `0, 0.01, 0.1` | `0` |
| `max_grad_norm` | `0.5, 1.0` | `1.0` |

第一轮提出 6 个分散假设，以学习率和 warmup 为主；第二轮依据真实曲线和失败原因，在优良配方附近提出 6 个新候选；第三轮根据前两轮证据组合有效改动、验证反例，再生成 6 个新候选。每轮通常 4 个局部修改候选和 2 个探索候选，每个局部候选优先只改 1–2 项。生成相同配置时按规范化哈希去重，作为一次 proposal 事件记录，不冒充新实验。

例：若父候选早期 NLL 较好但梯度裁剪频繁且末期指令遵循退步，Agent 必须提出“降低 LR/改变 beta2 能缓解不稳定”的可证伪预测，并说明哪些观测会推翻它。不能只填写“预期更好”。第二、三轮新假设要引用具体父候选、run 和指标；**6→2→1 是一轮内部筛选，反馈驱动生成新配方才是下一轮进化。**

每轮多保真筛选：6 个新候选训练到 `0.15B`；选 2 个继续到 `0.40B`；选 1 个继续到 `B`。首个筛选点超过最大 6% warmup。晋级规则由程序决定：先剔除 NaN/预算违规及明显护栏失败，再按 dev 能力与损失改善、达到目标成本进行预定排序。建议两个中期席位中一个给当前最优，另一个按固定探索规则从仍可行候选中选取，以减少对晚收敛配置的偏见。

固定晋级 tie-break：主能力优先，处于 pilot 噪声带内时比较 NLL/目标成本，再用配置哈希打破完全平局。`promotion_rule` 决定各 rung 晋级，`finalist_rule` 决定完成搜索后满足质量要求的最低成本配方；两套规则及各自 tie-break 分别冻结，不能混成同一个排序器。噪声带、显著退化阈值和探索概率在搜索前写进 selector 配置；Agent 不能自行放宽。

每个新候选从 C0 启动；树边表示研究假设和配置继承，不表示接着父模型训练。只有同候选晋级可以完整恢复模型、optimizer、scheduler、RNG、数据游标；学习率 horizon 自始至终按完整 B。不能先用 0.15B 的 cosine 衰减到零，再称续训等价于完整 B 的前缀。

三轮共计划 18 个唯一候选、6 个中期晋级、3 个完整轨迹。连续续训时每轮 token 当量：

`6×0.15B + 2×(0.40−0.15)B + 1×(1−0.40)B = 2B`，三轮合计 `6B`。

这是 token 当量，实际 GPUh 可能不同。全局 GPUh 硬上限优先；到上限就停止派发/终止作业并记录未完成状态，不承诺任意慢候选都能跑满既定路径。每轮未用预算可结转，随机对照用完全相同规则。基础设施错误可有限重试一次并保留两次账单，OOM/NaN 不自动改配置重试。

**5. PenguinHarness 接入与候选树契约**

官方 Default RSI 主要改变 Agent 的提示词/Skill/Harness，没有已核验的 SFT 训练搜索器。首期复用 PenguinHarness 的研究 Agent、工具调用、会话、Trace 和展示能力；新增受约束的训练配方 Skill 与 runner，不等待社区通用 RSI Simple APIs 完成。

```mermaid
flowchart LR
  A[PenguinHarness 研究 Agent] --> B[候选配置 patch 与可证伪假设]
  B --> C[Schema 校验与预算控制器]
  C --> D[LlamaFactory GPU worker]
  D --> E[固定 dev 评测与成本统计]
  E --> F[程序化晋级与选择]
  F --> A
  B --> L[全量候选与事件账本]
  D --> L
  E --> L
  F --> L
  F --> K[锁定配方与停止规则]
  K --> T[独立账户执行封存测试]
```

项目新增工具契约建议：`propose_candidate` → `validate_candidate` → `submit_trial/poll_trial/cancel_trial` → `evaluate_dev` → `select/promote` → `archive`。它们是本项目接口，不是假设存在的 Penguin 内置 API。Agent 只能提交白名单字段和读许可日志；受信控制器负责加载数据、启动进程、计量成本和执行判定。首期不让 Agent 修改评分器、容器、依赖、测试数据或训练器源码。

Penguin 项目、Agent 和 Skill 配置好后，可使用真实入口启动研究会话：

```bash
penguin run \
  --project-id issue87 \
  --agent-id sft_researcher \
  --workspace /absolute/path/issue87 \
  -m "按冻结协议运行已安装的 SFT 配方研究 Skill" \
  --background --json
```

上述项目/Agent ID 为拟创建的示例。研究 Agent 使用的 provider/model/reasoning 参数单独锁定，它与被训练的 Qwen checkpoint 是两回事。记录 system prompt、Skill 与工具版本、温度、研究调用 token/费用。对 18 个有效候选最多允许一次结构化修复，即不超过 36 次候选提交；候选思考/总结调用也须单独设总量上限。

`penguin run --timeout` 只让 CLI 停止等待，后台任务仍可继续。GPU 硬截止、取消与进程回收由 runner/作业调度器执行；记录作业 ID、防重复提交的幂等键和 lease。控制器恢复时先核对仍在运行的作业，不能重复开同一试验。

候选树以本项目 append-only 日志为权威：

```text
search/<search_id>/
  proposals.jsonl      # 包含无效/重复 proposal
  candidates.jsonl     # 唯一配置节点和父子关系
  events.jsonl         # queued/running/paused/promoted/rejected/failed/finished
  cost_ledger.jsonl    # 所有已消耗训练/评测/API成本
runs/<run_id>/
  resolved.yaml
  manifest.json
  config.diff
  metrics.json
  token_curve.jsonl
  train.log
  predictions/        # dev可读；sealed输出保存在独立评测目录
  checkpoint_manifest.json
```

候选字段至少包括 `candidate_id`、`parent_candidate_ids`、`generation`、假设/预测/引用证据、配置 patch/hash、模型/数据/环境/协议哈希。run 字段另含 seed、rung、完整 horizon、实际 token、resume checkpoint 与状态哈希、GPU 型号与数量、作业 ID、起止时间、训练/评测 GPUh、API token、分项指标、状态、接受/拒绝原因及真实 Penguin session/trace ID。多 seed 和多 rung 是同一配置的不同 run/event，不重复创建配方节点。

通过工作台导出摘要时使用真实 `benchmark_config.toml`、`scoreboard.yaml` 格式，并用 RSI 平台解析器校验。其 `score` 是 0–100；`version` 是 Agent State 版本，不能填模型权重 SHA；`duration_ms/cost` 的均值语义不能代替总 GPU 成本。每个被测 checkpoint 使用不可变 model ID，完整候选树由本项目另行呈现。离线评测没有真实 Penguin 会话时不伪造 session 字段。

默认工具包只将采纳候选写入 scoreboard，不能作为完整实验账本；官方隔离也不等于文件权限隔离。sealed test 放在独立账户/容器挂载权限中，研究 Agent 与训练进程都无法读取；去污染由受信准备程序对两端数据操作。测试完成前只公布 manifest 哈希，不把逐题输出泄露给搜索 Agent。

**6. 对照、独立复测与成功判定**

| 对照项 | 执行方法 | 支持的结论 |
|---|---|---|
| C0 vs B0 | 原始 checkpoint 与固定 SFT 配方 | SFT 本身带来的收益和遗忘，识别弱基线。 |
| B0 vs RSI 最佳 R* | 相同数据/模式/硬件，从 C0 重训，固定 B 和配对新 seed | 找到的配方是否有效。 |
| B0 vs 随机搜索最佳 U* | 同一冻结离散空间采样并去重，使用相同多保真评估与选择政策 | 常规 HPO 能取得多大收益。 |
| R* vs U* | 相同预分配训练/评测 GPUh 上限、初始信息、worker 并发与晋级规则；披露实际花费，在共同实际预算截面比较 best-so-far；独立记录研究 API 费 | 此次搜索中 RSI 相对随机搜索的表现。 |
| 完整配方 vs 回退消融 | 逐项恢复 LR/调度器、beta2、WD/clip；必要时 2×2 交互 | 哪些改动贡献稳定收益，哪些只是偶然关联。 |

消融设置在解封前确定，首期默认使用开发集；若要将消融模型纳入封存测试，须提前锁定模型清单并增加评测预算。

随机搜索也分三批执行，但不读取结果来生成下一批配置；它可以使用与 RSI 相同的数值晋级器。RSI 的失败、被淘汰候选、修复重跑、研究推理以及额外评测不能从成本中删除。初始 baseline/pilot 信息两侧共享。两侧总 GPUh 由控制器硬限制，API 成本单列；相同上限不等于相同实耗，提前跑完的一侧不能伪记已用满预算。若主张“相同总费用”，还需事先冻结 GPUh 与 API 的价格换算，不能只靠同候选数。

建议搜索使用共同训练 seed 42 控制噪声，最终复测使用预先登记的全新 seeds `101, 202, 303`。搜索结束仅按 dev 冻结一个 R* 和一个 U*；不得看 test 选择每轮冠军或最好 seed。B0/R*/U* 各从 C0 完整重训 3 次，共 9 个完整训练；硬件作业顺序采用成对/交错安排，避免时间段和节点差异偏向某组。

同时设计两种配方检验：

- **同 token 预算**：比较 B0/R*/U* 在 B 处的能力、损失、时间和显存，是主要的控制变量对照。
- **更早达标**：B0/R*/U* 均用同一 Q*、连续两个观测点达标规则，在 dev 上分别锁定 `b0*、bR*、bU*≤B`，在打开 test 前写入 finalist lock。主要效率比较 R*@bR* 与 B0@b0*；锁定 checkpoint 仍须满足相对 B0@B 和 C0 的质量护栏。最终三个新 seed 不再自行选择停止位置。完整 B 复训保留这些早停 checkpoint，训练成本无需另加一整轮，但额外测试推理需计费。

质量门槛 `Q*` 由独立 B0 pilot 的固定 dev 结果确定后冻结，禁止随候选变化；也评估 token=0 的 C0，若其已达目标，应先提高任务目标或改为能力提升研究，不能忽略零训练基线。`finalist_rule` 为：满足所有 dev 护栏且有完整评测证据的候选中，选择达到 Q* 成本最小者；无候选达标则保留 B0。完整轨迹按固定 token 网格存 checkpoint，B0 使用同一网格；生成评测可以在其后离线完成，前提是成本入账。dev 上的 time-to-target 描述开发集收敛；独立 test 检验预锁定 checkpoint 的能力，不能把两者合写成“在 test 上搜索到了最优收敛点”。同 GPUh 的能力比较首期用于 dev 曲线分析；若追加独立 test 声明，另锁定对应 checkpoint 并增加评测预算。

基线试跑后按第 1 节确认并预注册以下验收规则。

1. **质量护栏**。在独立测试上，对主能力和必需分项分别估计候选相对常规基线 B0 的配对差值，并按已确认的指标检查相对 C0 的遗忘。用于效率声明的早停结果也须通过相对 B0@B 和 C0 的质量护栏。差值的单侧 95% CI 下界必须高于 `−δ`，所有必需护栏均通过才算达标。
2. **效率目标**：在通过护栏的锁定早停配方上，相对同规则早停的 B0，训练及端到端 GPUh 节省达到 15% 的工程目标；报告每 seed 数值与置信区间，至少证明节省方向可靠。若声称“至少节省15%”，则该节省的区间下界也须达到15%。
3. **同 token 预算能力目标**：同 B 的主指标提升建议目标为 1 个百分点，并要求配对差值区间支持正向提升，其他护栏通过。若点估计达到1pp而区间跨0，结果只能称趋势。

按社区任务「保证模型精度不降」的要求，主指标与必需分项均以 `δ=0` 提请确认。此时单侧置信下界必须高于 0，点估计持平仍属于证据不足。某项采用非零 `δ` 须经任务发起人明确确认，报告按冻结界值作该项的非劣性判断，并列明界值与比较基线。主要结论为通过质量验收且成本降低，能力提升是次要目标。若将两条路径都列为正式成功条件，预注册 Holm 等多重检验控制。

统计报告提供每 seed 原始分数、均值/标准差、配对差值及按源文/模板簇和训练 seed 分层的 bootstrap 区间。只有 3 个 seed 时对训练随机性的外推有限，按预注册精度规则可在解封前扩为 5 个，不能挑走较差 seed。三个 seed 不能将测试样本量直接乘三。

基线试跑后用开发集估计成对分歧率或方差及簇相关性，按拟确认的界值和预设效应量测算测试规模。`δ=0` 时以有意义的正向差值作为功效测算的假设，真实差为 0 在检验边界上。4k–8k 是建集起点。若小型代码或数学基准的精度预计不足，冻结协议前补充独立任务或与发起人明确可验证的范围。最终区间仍过宽时，按已确认的界值报告证据不足。

只解封一次最终测试。若测试后修改配方、阈值、数据或挑另一候选，下一轮确认性结论必须使用新的未见测试集。此次 18 个 dev 候选不要求对独立 test 机械做18重校正，但多项最终成功声明必须按预注册方案处理。

一次 RSI 与随机搜索只能给出案例结论。若要主张“RSI 搜索方法本身更有效”，追加至少 3 个独立 search seed 的完整搜索对照，比较 best-so-far 对 GPUh 曲线、成功率和最终分布；训练 seed 重复不能代替搜索过程重复。

**7. 算力预算、成本回本与排期**

设 `G_B` 为 B0 在固定 4 卡 worker 上完整训练 B 的实测训练 GPUh；`E400/E2000/Etest` 分别为一次 400 题 dev、2k dev、完整测试套件的实测 GPUh。所有值在 pilot 标定。训练和生成评测可有各自固定的 worker 配置，但两条搜索和各对照必须使用同一配置。

| 阶段 | 训练预算规划 | 说明 |
|---|---:|---|
| 环境/容量校准、B0 pilot | 约 `2G_B` | 含冒烟与完整 B0，C0 无训练成本。 |
| 三轮 RSI | 约 `6G_B` | `6B` token 当量不严格等于 `6G_B`；控制器以冻结 GPUh 上限为准。 |
| 等预算随机搜索 | 约 `6G_B` | 同上，复用数据缓存与评测服务，成本逐项记账。 |
| B0/R*/U* × 3 个新 seed | `9G_B` | 各训练至完整 B，保留已锁定早停位置 checkpoint。 |
| 3 组单项回退消融 | 约 `3G_B` | LR/调度、beta2、正则/clip；单 seed 结果只能用于消融筛选。 |
| 两组关键消融补齐至3 seed | 追加约 `4G_B` | 如果要作稳定机制解释，建议纳入首期。 |
| 核心训练合计 | 约 `26–30G_B` | 是预算规划，不是实测消耗。 |

显式加上生成评测成本：单条搜索的 rung 评测至少为 `18E400 + 9E2000`。达到完整 B 的候选按固定网格补充曲线，锁定早停位置还需完整 dev 核验；这些另计 `E_curve/search`。最终测试包含 C0、9 个完整 B checkpoint，以及 B0/R*/U* 最多9个不同的早停 checkpoint，即最多 `19Etest`（相同 checkpoint 不重复计费）。复训曲线、消融和 pilot 的评测另列。

因此总预算按下式计算，不能把评测费用简单塞进重试余量：

`G_total = (G_train_actual + 2×(18E400 + 9E2000 + E_curve/search) + N_test×Etest + E_pilot/refit/ablation) × 1.20`

其中 `N_test≤19` 对应每套配方3个seed的当前计划；若扩到5个seed，完整复训变为15次，测试上限变为31次，并同步增加预算。20% 是故障储备，不包括凭空免单的生成任务。研究 Agent 的 API 输入/输出 token、调用费用及 CPU/存储费用分别报告。每轮 dev 查询次数、曲线网格与生成 token 上限在 kickoff 固定，避免无限反复检查 dev。

吞吐校准可用 `G_B ≈ 4×64,000,000 / (r_input×3600)`。例如全局实测若为 1,000 输入 token/s，完整 B 约 17.8 小时、71.1 GPUh，核心26–30次约1,850–2,130 GPUh，尚未加评测与故障储备。**这里的1,000仅为换算示例，未测得 Qwen3.8 在你的 A100 上的速度。**若需要延长 B、增加测试功效或切换资源轨道，应在搜索前重算预算。

并行时间粗估为 `实际GPUh / (可用GPU数×实测调度利用率)`，再加三轮依赖、数据准备与分析时间。不能把无限 A100 等同于零排队/线性加速。可先用两个4卡 worker 跑 RSI/随机配对批次，另留独立评测资源；资源充足时增加并行候选 worker，不改变单个实验的硬件规格。

搜索成本回本另外计算：

`N_break_even = ceil(G_search_total / (G_B0_per_run − G_R*_per_run))`

只在分母为正、比较成本口径一致时定义；API 费用换算为货币后可再给财务版本。一次训练节省15%并不意味着包含18个候选的研究过程立即省钱。该项用于区分配方复用价值与此次研究投入。

从资源就绪算起，建议首期 **15–20 个工作日**，预留额外一周处理兼容性或统计功效问题：

| 里程碑 | 工作日 | 产物与通过条件 |
|---|---|---|
| M0：准备协议 | D1–2 | 模型、数据、硬件和范围清单，许可及评测划分，模型加载和模板金样。 |
| M1：可复跑基线 | D3–5 | 完成 C0/B0、训练和评测校准及断点恢复检查。审查测试功效，将主指标、各分项界值和 GPU 小时上限填入 `protocol/decisions.yaml`，提请任务发起人确认。 |
| M2：闭环接入 | D6–8 | Penguin Skill→schema→worker→evaluator→ledger 跑通；包含一个被拒绝候选、一次暂停晋级及预算截止验证。 |
| M3：三轮搜索 | D9–13 | 在任务发起人确认且 `protocol/decisions.yaml` 冻结后，运行 RSI 与等预算随机搜索。交付 18 个候选的计划和实际账本、候选树、失败记录及基于开发集的配方锁定记录。 |
| M4：独立验证 | D14–18 | B0/R*/U* 三 seed 复训、封存测试、主要消融、统计区间与成本报告。 |
| M5：复现交付 | D19–20 | 干净环境复跑脚本、配置 diff、报告、完整 artifact manifest；形成提交目标仓库的变更包。 |

社区认领有30天宽限期；建议 D7 左右准备首个可审查的基线/适配器阶段产物，不等所有性能实验结束才交付。若在三轮后没有稳定收益，保留 B0 并提交负结果、失败分类和下一步判断；这属于诚实的阶段性交付，不自动等于满足 社区任务的收益验收。扩展三个独立搜索重复或 full SFT 属于下一阶段，另批预算和排期。

**8. 交付清单与复现入口**

拟在目标仓库或独立复现仓库建立 `experiments/qwen3_8_sft/`。该目录尚未实现；下面是交付合同，不是现成命令清单。

| 交付项 | 建议路径/内容 | 验收方式 |
|---|---|---|
| 环境 | `Dockerfile`、依赖 lock、`environment.json`、`hardware.json` | 新环境可加载固定 checkpoint、完成冒烟和评测；模型文件不必纳入 Git。 |
| 数据 | `prepare_data.py`、`dataset_info.json`、source/license 清单、split/cluster/token manifest、去污染报告 | 由固定 revision 与样本ID重建相同数据与哈希；保留处理前后计数。 |
| 配置 | `configs/baseline.yaml`、`protocol/search_space.yaml`、`protocol/decisions.yaml`、`protocol/acceptance.yaml`、`finalist_lock.json` | 验收配置和作业预算取自已确认的决策记录。展开所有默认值，候选 diff 相对 B0 和父节点均可审计。 |
| 执行器 | `validate_candidate.py`、`train_runner.py`、token 计量/暂停回调、`evaluate.py`、`select.py` | 非法字段、错误数据哈希、无效 token 计量、超预算与恢复错误能被阻断。 |
| Penguin 适配 | `skills/sft-recipe-search/SKILL.md`、工具 schema、启动说明、scoreboard exporter | 真实 Penguin 会话能生成候选、读取dev反馈、继续一轮；无需修改评测器。 |
| 实验日志 | `search/` 与 `runs/`、Penguin Trace引用、stdout/stderr、逐题输出、成本账本 | 包含所有成功/淘汰/失败/重试；sealed产物在研究结束后按约定公开。 |
| 模型产物 | C0引用、LoRA adapter、训练/恢复状态、最佳配方、固定推理配置 | 文件哈希与训练数据/代码一致；如导出合并权重，补合并前后输出一致性验证。 |
| 报告 | `report.md`、曲线、候选树/DAG、逐seed统计、消融、失败案例和成本回本 | 主结论、探索性发现和不确定性分开；给出公开结果可以复现的边界。 |

拟交付五类编排入口：`make prepare`、`make baseline`、`make search METHOD=rsi` 或 `make search METHOD=random`、`make verify`、`make report`。实际实现时每个入口输出 manifest 和作业ID，支持 dry-run，且 verify 必须读取已锁定的 finalists。Make 命令为项目拟新增入口；真实训练内部使用前述 LlamaFactory CLI。

复现分两级：轻量验收用小数据＋短训练验证管线、计量和恢复；科学复现使用冻结完整 B、3 seeds 和封存/公开测试协议。轻量通过不能当作性能结论复现。测试只覆盖关键研究正确性：label/token 计量、scheduler恢复、字段白名单、数据隔离、预算截止和结果完整性，不为文档或配置文本本身建立无意义测试。

**9. 关键风险与决策门**

| 风险 | 决策点/应对 |
|---|---|
| 27B混合架构与依赖兼容 | M0验证精确 Transformers/PEFT/CUDA组合；模板与Linear target金样不通过就不启动搜索。 |
| 显存不足或40GB卡配置不符 | D0选资源轨道；DDP不分片。改QLoRA/分片要形成新协议和对应基线。 |
| 已后训练模型遗忘或主指标饱和 | 保留C0；任务内外指标分开，选择足够难且样本充分的主集，不用GSM8K几道题的差异当提升。 |
| non-thinking结果被扩大解释 | 锁定思考开关；必要时增加固定thinking回归；不泛化成多模态/长上下文/默认xhigh能力结论。 |
| 多保真淘汰晚收敛配方 | 首rung越过最大warmup；给探索晋级席位；做完整曲线检查。 |
| 训练 loss 改善但生成能力下降 | loss仅诊断，能力与分项护栏决定验收。 |
| 更改mask/packing制造假吞吐 | 首期固定；同时数输入与监督token。后续packing需验证混合递归层跨样本状态隔离，不只检查attention mask。 |
| 评测过拟合与泄漏 | 分簇切分、有限dev查询、OS权限隔离、finalist lock、一次解封；不将公开数据视为预训练无污染保证。 |
| 统计功效不足 | pilot后、解封前计算样本/seed规模；区间过宽则报告不确定，不事后放宽δ或追加观察直至显著。 |
| 研究成本被忽略 | 训练、生成评测、失败、API、存储分别记账；按预算硬截止，报告回本次数。 |
| 默认RSI接口/工作台语义不匹配 | 自建受约束适配器及全量ledger；版本、分数、会话、GPU成本各按真实语义记录。 |
| 没有可复现收益 | 三轮达到停止条件就交付负结果与工具；不无限搜索、不宣称完成收益验收；据证据选择下一阶段数据配方或独立训练轨道。 |

首期停止条件：完成预注册三轮、GPU/API预算耗尽，或发现影响实验有效性的协议错误。前两轮没有可靠改进时，第三轮转向预注册的探索候选；若因预算提前停止，与随机搜索在共同实际预算截面比较并披露未完成项。协议错误先冻结搜索并标记受影响run，修复后开启新protocol版本，不把两种协议的数据混为一个对照。

**10. 核验来源**

- [任务 #87 与认领评论](https://github.com/Prism-Shadow/penguin-harness-community/issues/87)。
- [Qwen3.8-27B 固定模型版本](https://huggingface.co/Qwen/Qwen3.8-27B/tree/37561816e66b5b9153b1b64c10968c18c1e6f4a0)；[模型卡与 thinking 参数](https://huggingface.co/Qwen/Qwen3.8-27B)。
- [Tulu 3 固定数据版本及许可说明](https://huggingface.co/datasets/allenai/tulu-3-sft-mixture/tree/b14afda60f1bbebe55d5d2fa1e4df5042f97f8be)。
- [LlamaFactory 固定源码](https://github.com/hiyouga/LLaMA-Factory/tree/6f0ec85c4aca070985c00aaf9f4984f6d84bc759)：`src/llamafactory/data/template.py`、`hparams/data_args.py`、`hparams/finetuning_args.py`、`model/model_utils/misc.py`、`train/sft/workflow.py`。
- [PenguinHarness 官方 LlamaFactory Skill](https://github.com/Prism-Shadow/penguin-harness/blob/main/plugins/model-development/skills/llamafactory/SKILL.md)；[CLI](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/docs/content/cli.zh.md)。
- [RSI 自进化文档](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/docs/content/self-improvement.zh.md)；[工作台格式](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/docs/content/self-evolution-workbench.zh.md)。
- [Default RSI Skill 固定版本](https://github.com/Prism-Shadow/penguin-harness-rsi-platform/blob/e7f50c2197da0d3d1581df98c36a883bcf9d551d/plugins/default-rsi-toolkit/skills/agent-optimization/SKILL.md)；[结果格式解析器](https://github.com/Prism-Shadow/penguin-harness-rsi-platform/blob/e7f50c2197da0d3d1581df98c36a883bcf9d551d/src/format/index.ts)。
- [社区 Evaluation 提交流程](https://github.com/Prism-Shadow/penguin-harness-community/blob/main/workflow/evaluation.zh.md)。其 Agent API成本格式不能直接冒充GPU训练成本；提交前明确扩展字段与交付落点。
