---
title: "用 PenguinHarness 训练一个会选模型的小模型"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "Router Lab 用 800 道题微调 Qwen3.5-0.8B，让它在 hy4-flash 和 hy4 之间逐题选择。300 道测试题省下 17.4% 的答题费，代价是什么？"
---

化简 3/√27 和根据焦点、距离差求双曲线参数，都需要调用更贵的模型吗？Router Lab 的记录里，第一题 `hy4-flash` 和 `hy4` 都答对了，第二题只有 `hy4` 答对。

**选模型的难处在于，做决定时手里只有题目**。我们用 PenguinHarness 和 LlamaFactory 微调 Qwen3.5-0.8B，预测 `hy4-flash` 容易答错哪些题，再用 300 道测试题的作答记录核算费用和准确率[^1]。

**TL;DR**

- 300 题中，88 道交给 `hy4-flash`，212 道交给 `hy4`。
- 相比全用 `hy4`，答题费从 14.76 元降到 12.20 元，节省 17.4%。
- 答对题数从 217 道降到 212 道，准确率下降 1.7 个百分点。

## 用答错的次数标注难度

一道题有多难，取决于谁来答。实验中，`hy4-flash` 关闭思考，`hy4` 使用默认的思考模式。我们从 MATH-500、MMLU-Pro 等题库中选取能按规则判分的题目，让 `hy4-flash` 对每道训练题独立作答 3 次[^2]。

**难度标签取 3 次作答的错误比例**。例如只答对 1 次，标签就是 0.67。800 道训练题的标签有四种取值，分别为 0.00、0.33、0.67 和 1.00。

遇到新题，我们按小模型给出的概率，对四个标签加权求平均。即便两道题最可能的标签都是 0.00，其余标签的概率也能拉开分数[^3]。

开头的根式题得了 0.074，双曲线题得了 0.319。两道题落在分界线两侧[^4]。

<figure class="post-figure" data-figure="two-routes"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 151" role="img" aria-labelledby="router-lab-two-routes-zh-title"><title id="router-lab-two-routes-zh-title">两道题在同一阈值下的分流结果</title><rect class="fig-terminal" x="7" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="106" y="27" text-anchor="middle">化简 3/√27</text><path class="fig-edge" d="M106 39v19m-4-4 4 4 4-4 M106 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="106" y="80" text-anchor="middle">0.074 ≤ 0.192046</text><rect class="fig-s2" x="27" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="106" y="135" text-anchor="middle">hy4-flash</text><rect class="fig-terminal" x="215" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="314" y="27" text-anchor="middle">求双曲线参数</text><path class="fig-edge" d="M314 39v19m-4-4 4 4 4-4 M314 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="314" y="80" text-anchor="middle">0.319 &gt; 0.192046</text><rect class="fig-s2" x="235" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="314" y="135" text-anchor="middle">hy4</text></svg><ol class="fig-steps"><li>化简 3/√27</li><li>0.074 ≤ 0.192046</li><li>hy4-flash</li><li>求双曲线参数</li><li>0.319 &gt; 0.192046</li><li>hy4</li></ol><figcaption>阈值为 0.192046 时，根式题交给 hy4-flash，双曲线题交给 hy4。</figcaption></figure>

## 在工作台微调 Qwen3.5-0.8B

用 PenguinHarness 0.2.22 在配有 NVIDIA 显卡的 Linux 主机上创建 Agent，安装 [LlamaFactory 插件 0.4.0](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.4.0)。打开「应用中心」里的 LlamaFactory[^5]。

> 从 Prism-Shadow/penguin-harness-llm-dev 的 router-lab-manual-v1.3 标签导入 router_train 和 router_val。按 s-lora16 配方对 Qwen3.5-0.8B 做 LoRA 微调，训练 3 轮，每 25 步验证并保存。先给我配置清单。

LoRA 只训练少量新增参数。核对训练集 800 题、验证集 200 题、秩 16 和学习率 `1e-4`，点「确认并开始训练」[^6]。

训练结束后，请 Agent 用 `04_evaluate.sh` 评估。脚本只保留验证 AUC 最高的检查点[^7]。

AUC 衡量模型把易错题排在前面的能力。**参考训练共 150 步，第 125 步以 0.688 的验证 AUC 入选**[^8]。

## 为什么把阈值定在 0.192046

分数高于阈值的题交给 `hy4`，其余交给 `hy4-flash`。阈值越高，后者接到的题就越多。

200 道验证题全用 `hy4` 能答对 172 道，花 8.27 元。我们允许准确率下降 1 个百分点，即少答对 2 道。**在答对至少 170 道题的方案里，选费用最低的**[^9]。

把验证题的分数和 0 到 1 之间每隔 0.05 取的值合并去重，得到 219 个阈值。取 0.192046 时，正好答对 170 道，花 6.43 元。提高到 0.20，还能再省 0.35 元，却只答对 166 道。

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 222" role="img" aria-labelledby="router-lab-validation-sweep-zh-title"><title id="router-lab-validation-sweep-zh-title">219 个阈值对应的验证集答对题数与答题费</title><text class="fig-title" x="6" y="20" text-anchor="start">答对题数</text><text class="fig-title" x="406" y="212" text-anchor="end">答题费（元）</text><text class="fig-tick" x="32" y="188" text-anchor="end">140</text><path class="fig-link" d="M40 184H400"/><text class="fig-tick" x="32" y="148" text-anchor="end">150</text><path class="fig-link" d="M40 144H400"/><text class="fig-tick" x="32" y="108" text-anchor="end">160</text><path class="fig-link" d="M40 104H400"/><text class="fig-tick" x="32" y="68" text-anchor="end">170</text><path class="fig-edge" d="M40 64H400"/><text class="fig-tick" x="40" y="199" text-anchor="middle">0</text><text class="fig-tick" x="124" y="199" text-anchor="middle">2</text><text class="fig-tick" x="208" y="199" text-anchor="middle">4</text><text class="fig-tick" x="292" y="199" text-anchor="middle">6</text><text class="fig-tick" x="376" y="199" text-anchor="middle">8</text><polyline class="fig-edge" points="387.2,56 387.11,56 387.11,56 386.96,56 386.92,56 386.92,56 385.63,56 385.27,56 380.38,60 380.23,60 379.62,60 377.0,60 376.4,60 372.9,64 372.67,64 372.6,64 372.42,64 372.26,64 372.13,64 371.16,60 370.02,60 369.64,60 368.98,60 368.98,60 368.62,60 367.95,60 367.79,60 367.02,60 365.19,60 363.78,64 363.52,64 363.34,64 363.12,64 362.99,64 356.97,64 356.8,64 356.65,64 350.44,60 347.99,60 347.48,60 347.28,60 346.55,60 345.89,60 345.6,60 340.06,60 339.46,60 333.26,56 332.32,56 327.53,56 321.32,52 321.18,52 320.65,52 320.56,52 316.83,52 315.88,52 312.96,56 312.8,56 312.35,56 312.13,60 311.94,60 310.01,64 304.71,68 304.49,68 302.63,68 302.26,72 302.0,72 301.15,76 296.73,76 296.62,80 296.55,80 296.27,80 295.33,80 295.33,80 294.98,80 291.39,76 290.22,76 289.06,76 288.71,76 287.84,76 287.69,76 287.14,76 286.3,76 284.93,76 282.55,80 276.52,84 276.39,84 276.16,84 276.05,84 275.71,88 274.03,88 273.94,88 271.47,92 269.65,92 267.84,88 265.78,88 259.56,84 259.45,84 258.71,88 258.65,88 258.4,88 257.93,88 257.69,88 257.63,88 257.47,88 254.35,92 249.47,96 249.01,96 247.34,100 243.88,96 242.88,96 236.66,92 236.04,92 231.91,96 231.73,100 230.68,100 228.1,100 227.84,100 222.67,100 217.56,104 217.11,108 217.11,108 216.83,112 213.5,108 212.83,108 212.63,108 209.74,112 209.21,112 203.33,108 199.86,112 193.66,108 187.47,108 186.96,108 180.75,104 180.03,108 179.07,108 176.13,108 171.81,104 171.67,104 167.43,108 167.15,108 166.99,108 166.48,112 166.13,116 165.87,116 165.49,120 164.71,120 161.86,124 160.19,124 159.41,124 157.66,124 157.2,124 155.98,124 149.76,120 143.54,120 137.94,116 135.7,116 135.41,116 135.41,116 134.95,116 131.72,116 131.04,120 130.49,120 126.4,124 126.19,124 125.63,124 125.52,124 125.05,128 123.8,132 122.96,132 122.58,132 119.9,128 116.61,128 110.4,128 104.18,124 104.04,124 103.89,124 102.33,128 99.84,132 98.75,136 98.28,140 96.46,140 95.61,140 95.34,140 94.75,144 94.06,144 92.97,144 92.83,144 89.38,148 87.27,152 81.85,152 80.17,156 76.62,156 76.43,156 71.89,152 71.89,152 70.7,156 64.46,156 59.91,160 53.72,156 52.55,160 46.33,156 45.54,156 44.81,160 44.81,160 44.13,164 43.31,164 43.31,164 43.31,164 41.12,168 41.12,168 41.12,168 41.12,168 41.12,168 41.12,168 41.12,168 41.12,168 41.12,168 41.12,168 41.12,168"/><path class="fig-edge" stroke-linecap="round" style="stroke-width:3" d="M387.2 56h0.01M387.11 56h0.01M387.11 56h0.01M386.96 56h0.01M386.92 56h0.01M386.92 56h0.01M385.63 56h0.01M385.27 56h0.01M380.38 60h0.01M380.23 60h0.01M379.62 60h0.01M377.0 60h0.01M376.4 60h0.01M372.9 64h0.01M372.67 64h0.01M372.6 64h0.01M372.42 64h0.01M372.26 64h0.01M372.13 64h0.01M371.16 60h0.01M370.02 60h0.01M369.64 60h0.01M368.98 60h0.01M368.98 60h0.01M368.62 60h0.01M367.95 60h0.01M367.79 60h0.01M367.02 60h0.01M365.19 60h0.01M363.78 64h0.01M363.52 64h0.01M363.34 64h0.01M363.12 64h0.01M362.99 64h0.01M356.97 64h0.01M356.8 64h0.01M356.65 64h0.01M350.44 60h0.01M347.99 60h0.01M347.48 60h0.01M347.28 60h0.01M346.55 60h0.01M345.89 60h0.01M345.6 60h0.01M340.06 60h0.01M339.46 60h0.01M333.26 56h0.01M332.32 56h0.01M327.53 56h0.01M321.32 52h0.01M321.18 52h0.01M320.65 52h0.01M320.56 52h0.01M316.83 52h0.01M315.88 52h0.01M312.96 56h0.01M312.8 56h0.01M312.35 56h0.01M312.13 60h0.01M311.94 60h0.01M310.01 64h0.01M304.71 68h0.01M304.49 68h0.01M302.63 68h0.01M302.26 72h0.01M302.0 72h0.01M301.15 76h0.01M296.73 76h0.01M296.62 80h0.01M296.55 80h0.01M296.27 80h0.01M295.33 80h0.01M295.33 80h0.01M294.98 80h0.01M291.39 76h0.01M290.22 76h0.01M289.06 76h0.01M288.71 76h0.01M287.84 76h0.01M287.69 76h0.01M287.14 76h0.01M286.3 76h0.01M284.93 76h0.01M282.55 80h0.01M276.52 84h0.01M276.39 84h0.01M276.16 84h0.01M276.05 84h0.01M275.71 88h0.01M274.03 88h0.01M273.94 88h0.01M271.47 92h0.01M269.65 92h0.01M267.84 88h0.01M265.78 88h0.01M259.56 84h0.01M259.45 84h0.01M258.71 88h0.01M258.65 88h0.01M258.4 88h0.01M257.93 88h0.01M257.69 88h0.01M257.63 88h0.01M257.47 88h0.01M254.35 92h0.01M249.47 96h0.01M249.01 96h0.01M247.34 100h0.01M243.88 96h0.01M242.88 96h0.01M236.66 92h0.01M236.04 92h0.01M231.91 96h0.01M231.73 100h0.01M230.68 100h0.01M228.1 100h0.01M227.84 100h0.01M222.67 100h0.01M217.56 104h0.01M217.11 108h0.01M217.11 108h0.01M216.83 112h0.01M213.5 108h0.01M212.83 108h0.01M212.63 108h0.01M209.74 112h0.01M209.21 112h0.01M203.33 108h0.01M199.86 112h0.01M193.66 108h0.01M187.47 108h0.01M186.96 108h0.01M180.75 104h0.01M180.03 108h0.01M179.07 108h0.01M176.13 108h0.01M171.81 104h0.01M171.67 104h0.01M167.43 108h0.01M167.15 108h0.01M166.99 108h0.01M166.48 112h0.01M166.13 116h0.01M165.87 116h0.01M165.49 120h0.01M164.71 120h0.01M161.86 124h0.01M160.19 124h0.01M159.41 124h0.01M157.66 124h0.01M157.2 124h0.01M155.98 124h0.01M149.76 120h0.01M143.54 120h0.01M137.94 116h0.01M135.7 116h0.01M135.41 116h0.01M135.41 116h0.01M134.95 116h0.01M131.72 116h0.01M131.04 120h0.01M130.49 120h0.01M126.4 124h0.01M126.19 124h0.01M125.63 124h0.01M125.52 124h0.01M125.05 128h0.01M123.8 132h0.01M122.96 132h0.01M122.58 132h0.01M119.9 128h0.01M116.61 128h0.01M110.4 128h0.01M104.18 124h0.01M104.04 124h0.01M103.89 124h0.01M102.33 128h0.01M99.84 132h0.01M98.75 136h0.01M98.28 140h0.01M96.46 140h0.01M95.61 140h0.01M95.34 140h0.01M94.75 144h0.01M94.06 144h0.01M92.97 144h0.01M92.83 144h0.01M89.38 148h0.01M87.27 152h0.01M81.85 152h0.01M80.17 156h0.01M76.62 156h0.01M76.43 156h0.01M71.89 152h0.01M71.89 152h0.01M70.7 156h0.01M64.46 156h0.01M59.91 160h0.01M53.72 156h0.01M52.55 160h0.01M46.33 156h0.01M45.54 156h0.01M44.81 160h0.01M44.81 160h0.01M44.13 164h0.01M43.31 164h0.01M43.31 164h0.01M43.31 164h0.01M41.12 168h0.01M41.12 168h0.01M41.12 168h0.01M41.12 168h0.01M41.12 168h0.01M41.12 168h0.01M41.12 168h0.01M41.12 168h0.01M41.12 168h0.01M41.12 168h0.01M41.12 168h0.01"/><circle class="fig-s2" cx="310.01" cy="64" r="6"/><circle class="fig-s1" cx="310.01" cy="64" r="3.5"/><path class="fig-bracket" d="M310.01 56v-19h-16"/><text class="fig-num" x="289.01" y="41" text-anchor="end">达标最低费用  6.43 元</text></svg><ol class="fig-steps"><li>答对题数</li><li>答题费（元）</li><li>140</li><li>150</li><li>160</li><li>170</li><li>0</li><li>2</li><li>4</li><li>6</li><li>8</li><li>达标最低费用  6.43 元</li></ol><figcaption>上方可切换 5 个阈值。图中每个点对应一个候选阈值，蓝点是答对至少 170 道题时费用最低的方案。</figcaption></figure>

## 换了模型的 88 道题

固定检查点和阈值后，我们给 300 道测试题逐题选模型，查出所选模型首次作答的对错和费用。这里只算答题模型的推理费，训练和运行路由模型的开销另计[^10]。

<figure class="post-figure" data-figure="test-cost"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 191" role="img" aria-labelledby="router-lab-test-cost-zh-title"><title id="router-lab-test-cost-zh-title">300 道测试题上三种策略的答对题数和答题费用</title><text class="fig-title" x="4" y="19" text-anchor="start">答题策略</text><text class="fig-title" x="115" y="19" text-anchor="start">答对题数 / 300</text><text class="fig-title" x="282" y="19" text-anchor="start">答题费（元）</text><path class="fig-axis" d="M4 31H416"/><text class="fig-label" x="4" y="63" text-anchor="start">hy4</text><text class="fig-num" x="115" y="53" text-anchor="start">217   (72.3%)</text><text class="fig-num" x="282" y="53" text-anchor="start">14.757</text><rect class="fig-terminal" x="115" y="61" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="61" width="96.93" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="61" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="61" width="131.83" height="9" rx="2.00"/><path class="fig-axis" d="M4 86H416"/><text class="fig-title" x="4" y="118" text-anchor="start">逐题分流</text><text class="fig-num" x="115" y="108" text-anchor="start">212   (70.7%)</text><text class="fig-num" x="282" y="108" text-anchor="start">12.197</text><rect class="fig-terminal" x="115" y="116" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="116" width="94.69" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="116" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="116" width="108.96" height="9" rx="2.00"/><path class="fig-axis" d="M4 141H416"/><text class="fig-label" x="4" y="173" text-anchor="start">hy4-flash</text><text class="fig-num" x="115" y="163" text-anchor="start">182   (60.7%)</text><text class="fig-num" x="282" y="163" text-anchor="start">0.043</text><rect class="fig-terminal" x="115" y="171" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="171" width="81.29" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="171" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="171" width="0.38" height="9" rx="0.19"/></svg><ol class="fig-steps"><li>答题策略</li><li>答对题数 / 300</li><li>答题费（元）</li><li>hy4</li><li>217   (72.3%)</li><li>14.757</li><li>逐题分流</li><li>212   (70.7%)</li><li>12.197</li><li>hy4-flash</li><li>182   (60.7%)</li><li>0.043</li></ol><figcaption>分流比全用 hy4-flash 多答对 30 道，比全用 hy4 少答对 5 道，少花 2.56 元。</figcaption></figure>

1 个百分点的限制只用于选阈值。测试集上，准确率实际降了 1.7 个百分点。212 道题仍由 `hy4` 作答。和全用 `hy4` 的差异都来自另外 88 道题。

其中 61 道两个模型都答对，10 道都答错。**剩下的 17 道题，才决定了准确率的差距**。11 道只有 `hy4` 答对，6 道只有 `hy4-flash` 答对，合计少答对 5 道[^11]。

这 88 道题占测试集的 29.3%。按 token 计费，它们原本只花了 2.574 元，换模型后花了 0.013 元。省下的 2.56 元占原账单的 17.4%。

## 复算账单和重新训练

同一配方再跑两次，服务器脚本和工作台分别把 234 道和 250 道题交给 `hy4`。准确率升至 71.7% 和 72.0%，节省率降至 10.5% 和 6.9%。**复现时，先看哪些题换了模型，再看总费用**[^12]。

安装 `uv` 后，用 CPU 复算参考结果[^13]。

```bash
git clone --depth 1 --branch router-lab-manual-v1.3 \
  https://github.com/Prism-Shadow/penguin-harness-llm-dev
cd penguin-harness-llm-dev
bash router-lab/scripts/reproduce_tables.sh
```

重新训练可参考 [Router Lab 实验手册](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/router-lab-manual-v1.3)。换成业务题时，先定好能接受的降幅，用验证集选阈值，再逐题检查测试集上的误判。

[^1]: [Router Lab v1.3](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/router-lab-manual-v1.3)
[^2]: [router-lab/data/README.md](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/README.md)
[^3]: [router-lab/tools/score.py](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/tools/score.py)
[^4]: [router-lab/results/predictions/s-lora16/s-lora16.jsonl](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/predictions/s-lora16/s-lora16.jsonl)
[^5]: [router-lab/manual/README.md](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/README.md)
[^6]: [router-lab/configs/train/sweep/s-lora16.yaml](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/configs/train/sweep/s-lora16.yaml)
[^7]: [router-lab/scripts/04_evaluate.sh](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/scripts/04_evaluate.sh)
[^8]: [router-lab/results/sweep.json](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/sweep.json)
[^9]: [router-lab/results/metrics/s-lora16.val.json](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/metrics/s-lora16.val.json)
[^10]: [router-lab/results/main.md](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/main.md)
[^11]: [router-lab/data/outcomes_test.jsonl](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/outcomes_test.jsonl)
[^12]: [router-lab/manual/src/slides/zh-CN/your-run.json](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/src/slides/zh-CN/your-run.json)
[^13]: [router-lab/scripts/reproduce_tables.sh](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/scripts/reproduce_tables.sh)
