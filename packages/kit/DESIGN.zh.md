# Penguin Kit 设计语言

<!-- en: "(intro)" sha256:b653f5ae001d -->

这是 PenguinHarness 的设计语言。审稿人对照它检查截图（docs/ui-rewrite/review-loop.md）。Token 位于 `src/styles/tokens.css`；组件外观位于 `src/styles/style-penguin.css`。

## 概要
<!-- en: "Brief" sha256:ab350d852036 -->

PenguinHarness 是开发者运行、观察和引导 AI Agent 的地方：一连流式输出几分钟的会话、等待审批的工具调用、机器、模型和预算。人们整天把它开在编辑器旁边，用中文，也用英文。

界面只有一项任务：**让人一眼看清自己的 Agent 在做什么，并在需要时迅速介入。** 其他一切都保持安静。

**shadcn/ui 的工艺，我们的品牌**（docs/ui-rewrite/README.md）。视觉质量的标杆是 ui.shadcn.com，并排对比来衡量：它的中性色板、字号阶梯、圆角、细线、阴影，以及对颜色的克制。属于我们自己的是品牌：PenguinHarness 标志，以及每个视图至多一处克制使用的品牌色点缀。

## 原则
<!-- en: "Principles" sha256:f00408a4ef05 -->

1. **默认安静，只在需要人时才醒目。** 运行中的工作保持安静。颜色只给待审批、失败或已完成的任务，而且只落在图标、圆点或文字上。
2. **紧凑，但不拥挤。** 桌面优先的密度（32px 控件，13–14px 界面文字），留白用于分组，绝不用于填充。
3. **用结构而非装饰表达层级。** 圆角、阴影层级和字重随表面所处的深度而定。不用渐变，不用光晕，不用装饰性边框，不用彩色线条。
4. **品牌就是标志。** 品牌色出现在 PenguinHarness 标志中。每个视图可以在一个主要行动号召上使用它（例如首页 hero 区的那个），即便如此也是可选的。它绝不以色条、条纹、下划线、标记或描边的形式出现。
5. **生来双语。** 每个布局都能容纳中文和英文。CJK 文字绝不被字距压缩，绝不设为全大写，也绝不在没有工具提示的情况下被截断。
6. **这套 UI 由 Agent 编写。** 优先选择显而易见的组合方式，而非巧妙的那种。如果一个按 shadcn/ui 训练的 Agent 会换一种方式构建，就以 Agent 的方式为准，除非它违反了这里的某条规则。

## 颜色
<!-- en: "Color" sha256:426dc73b9fd3 -->

调色板是 shadcn/ui 的中性色阶：每个中性色都是无彩色的（chroma 0）。颜色只留给状态、品牌标志和 PenguinHarness 侧边栏里各个去处的强调色。

| 角色 | 浅色 | 深色 | 用途 |
|---|---|---|---|
| `background` | 白色 `oklch(1 0 0)` | `oklch(0.145 0 0)` | 应用画布 |
| `card` / `popover` | 白色 | `oklch(0.205 0 0)` | 画布上的表面。浅色模式下卡片靠细线与画布区分，而不是靠底色 |
| `foreground` | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` | 文字 |
| `primary` | `oklch(0.205 0 0)` | `oklch(0.922 0 0)` | 主要操作。扁平：无内高光，无阴影。每个视图一个 |
| `secondary` / `muted` / `accent` | `oklch(0.97 0 0)` | `oklch(0.269 0 0)` | 安静的填充：悬停、选中行、菜单中的高亮项、次要按钮、进度条或滑块的轨道、骨架屏 |
| `muted-foreground` | `oklch(0.54 0 0)` | `oklch(0.708 0 0)` | 次要文字。比 shadcn 的 0.556 略深一点（后者在自身的 `muted` 上为 4.34:1），这样它在 `muted`、`accent` 和选中的选项卡片上，以及在白色上，都保持在 4.5:1 以上 |
| `highlight` | = `accent` | = `accent` | 作为 `accent` 的别名保留，供现有代码使用。新代码使用 `accent` |
| `border` | `oklch(0.922 0 0)` | 10% 的白色 | 细线：卡片、分隔线、表格 |
| `input` | `oklch(0.922 0 0)` | 15% 的白色 | 输入框、选择框、多行文本框和描边按钮的边缘：与 `border` 一样浅的细线，没有阴影。字段靠边缘、占位符和标签来识别；对比度由焦点（焦点环）和无效状态（destructive）承担 |
| `input-fill` | = `input` | = `input` | 由字段边缘派生的填充：禁用的字段（`/50`）、深色模式下的字段底槽（`/30`）、深色模式下激活的标签页或分段（`/30`，配 `input` 边缘）、命令面板的搜索底槽（`/30`） |
| `control-edge` | 43% 的黑色 | 35% 的白色 | 复选框、单选框和开关未选中时的边缘，以及滑块滑钮的边缘：这些控件没有其他可供识别的东西，所以这条边缘对画布、卡片和 `muted` 保持 3:1（WCAG 1.4.11；43% 和 35% 是满足这一点的最浅值，在浅色 `muted` 上为 3.10:1，在深色画布上为 3.14:1）。只作边缘，绝不作填充：未选中开关的轨道是 `input`，位于这条边缘之内。其他地方都不用 |
| `sidebar` | `oklch(0.985 0 0)` | `oklch(0.205 0 0)` | 侧边栏填充，与画布相差一级，不带色调。`sidebar-accent` 即 `accent` |
| `ring` / `info` | 冰川蓝，色相 248 | 更浅 | 焦点和信息。焦点环是屏幕上始终存在的唯一冷色，因为它必须能被找到 |
| `success` / `warning` / `destructive` | 色相 162 / 52 / 25 | 更浅 | 只表示状态，绝不用于装饰 |
| `brand` / `brand-ink` | 帝企鹅金 `oklch(0.815 0.155 82)` / `oklch(0.56 0.12 70)` | 金色 | 标志，以及每个视图至多一个主要行动号召。绝不用作线条、条纹、标记、描边或图表系列 |
| `chart-1`…`chart-5` | 一条冰川蓝色阶，色相 248：L 0.55、0.8、0.68、0.45、0.9（C 0.15…0.04） | L 0.75、0.5、0.62、0.86、0.4 | 图表系列，只用一个冷色相，正如 ui.shadcn.com 只用一种蓝色绘制图表。相邻系列强弱交替：`chart-1` 和 `chart-2` 的 L 至少相差 0.25，彼此对比至少 2.5:1，因此两个堆叠的系列绝不会被看成一个；`chart-1` 是强的那一级（在画布上至少 4.5:1），因此单个系列也能作为线条看清。绝不用品牌金，也不用成功、警告、危险色。`chart-1` 与 `info` 同色相。必须靠色相区分五个或更多系列的图表，自行传入颜色 |
| `code` / `code-foreground` / `code-highlight` / `code-number` | `oklch(0.975 0 0)` / foreground / `oklch(0.94 0 0)` / muted | `oklch(0.205 0 0)` / foreground / `oklch(0.269 0 0)` / muted | 代码块的底槽、其文字、高亮行、行号 |
| 语法 `code-keyword` `code-string` `code-comment` `code-tag` `code-constant` `code-inserted` `code-deleted` `code-warning` | 墨色、冰川蓝 248、muted、青色 200、紫色 292、绿色 162、destructive、橙色 60 | 相同的角色，更浅（`code-string` 为 `info`，`code-inserted` 为 `success`） | 语法颜色。每种在 `code` 和 `code-highlight` 上都至少为 4.5:1；红色只出现在 diff 的删除行上 |
| `overlay` | 10% 的黑色 | 10% 的黑色 | 模态遮罩，带轻微的背景模糊 |

规则：

- 语法颜色通过 `penguinCodeTheme` 作用到代码上，它是一个 Shiki `ThemeRegistration`，颜色就是这些变量，因此一个主题同时服务浅色和深色，并会跟随重新定义了 Token 的主题。CodeBlock（通过 `highlightCode` / `useHighlightedCode`）使用它；把它传给你自己的 Shiki 高亮器（`themes: [penguinCodeTheme]`），就能在别处用同样的颜色高亮代码。要给代码换色，覆盖 `--code-*` 变量，而不是改主题。
- 中性色是无彩色的（chroma 0 到 0.005）。中性色带上蓝色或藏青色的偏色就是 bug。
- 主要操作使用 `primary`。每个视图只有一个主要操作。如果该视图确实需要品牌色点缀，这一个操作可以改用品牌色。文档页上的一个示例（演示区、推荐/避免框）自成一个视图：这条规则在每个示例内部成立，而不是跨整个页面。
- 状态色只出现在承载含义的地方：图标、圆点或文字。绝不用作条纹、卡片四周的彩色描边、下划线或大面积着色面板（警示框同样保持卡片表面）。
- CodeBlock 是 AI Elements 的底槽：`code` 填充，无边框，一圈 5% `foreground` 的 1px ring，16px 内边距。其他代码底槽（Diff、LogView、CodeEditor、HtmlPreview）使用细线 `border`。破坏性或等待中的代码块保持这条中性边缘；只有它的图标采用状态色相。
- 组件和设计页的预览留在画布（`background`）上，加细线，与 ui.shadcn.com 一致。模式页的主图和推荐/避免框是页面自身的内嵌区域，而不是卡片：40% 的 `muted` 加细线，让示例里的卡片在上面显出来：浅色模式下靠白色填充，深色模式下（`card` 与框的颜色接近）靠外环。`surface`（`code` 是它的别名）是组件内代码底槽和其他凹陷区域的填充。
- 状态警示框保持卡片表面和墨色文字；只有图标采用状态色相。横幅（AlertBanner）把同一规则用在整行上：每种变体都用 muted 表面和墨色文字，色相只在图标上。默认警示框的图标是墨色，而非状态色。状态徽标是 12% 的着色底，文字向墨色混合 30%，从而在两种模式下都保持在 4.5:1 以上。
- **状态色向墨色混合时用 oklab，绝不用 oklch。** `color-mix(in oklch, …)` 沿色轮的短弧插值色相，而墨色的色相（或中性色未定义的色相）离状态色相很远，所以混合结果会偏转：warning 在 oklch 中向墨色混合得到了粉色（色相 5.8），destructive 则成了品红。在 oklab 中，混合结果始终落在两种颜色之间的连线上。套件中的任何 `color-mix` 都同理。
- 状态文字直接放在自身 10% 的着色底上（`bg-success/10` 上的 `text-success`）时，浅色模式下 success、info、brand-ink 和 warning 都低于 4.5:1；要像徽标那样把文字向墨色混合。破坏性控件悬停时填充会加深，因此其文字向墨色移 20%。
- Warning（橙色，色相 52）和品牌金（色相 82）不得以相同尺寸并排出现。

## 字体排印
<!-- en: "Typography" sha256:e398fdde71b3 -->

| 角色 | 字体 | 字号 / 行高 | 字重 |
|---|---|---|---|
| 展示标题 | Geist，字距 −0.025em（48px 起为 −0.05em） | 36–48 / 1.1 | 600 |
| 标题 | Geist，字距 −0.025em | 20–30 / 1.25 | 600 |
| 组件标题：卡片 | Geist | 16 / 1.375 | 500 |
| 组件标题：对话框 | Geist | 16 / 1 | 500 |
| 组件标题：警示对话框、Sheet | Geist | 16 / 1.5 | 500 |
| 组件标题：空状态 | Geist，`tracking-tight` | 14 / 1.43 | 500 |
| 正文 | Geist | 15–16 / 1.65 | 400 |
| UI | Geist | 14 / 1.45 | 400 / 500 |
| 紧凑 UI（列表、菜单、表格） | Geist | 13 / 1.4 | 400 / 500 |
| 说明文字 | Geist | 12 / 1.35 | 400 |
| 代码 | Geist Mono | 12.5–13 / 1.6 | 400 |

- 界面文字里的命令、路径或规则（工具标题、提示、状态行）用代码字体：Run `npm test`，而不是 Run npm test。
- 字体为 Geist 与 Geist Mono，即 ui.shadcn.com 使用的组合，这样套件读起来就像它所替代的 shadcn/ui。页面标题靠字重、字号和字距区分，与 shadcn/ui 一致：semibold，20px 及以上用 `tracking-tight`（48px 的展示标题行用 `tracking-tighter`）。组件标题（卡片、对话框、Sheet、空状态、警示框）用 medium（500），而不是 semibold，与 shadcn/ui 一致。正文从不调整字距。
- 中文回退到平台 UI 字体（PingFang SC、HarmonyOS Sans、MiSans、Microsoft YaHei UI）。中文与拉丁字母、数字之间手动输入一个半角空格（见术语表）；`text-autospace` 只补运行时传入、没带空格的文字。在中文页面上，省略号、破折号和弯引号也取自该字体（一个在 `:lang(zh)` 下排在字体栈最前面的 `unicode-range` 别名）：Geist 会把「……」画成六个小小的拉丁句点。在 `:lang(zh)` 下，`--tracking-tight`/`--tracking-tighter` 的值为 0，因此带字距的标题类永远不会挤压中文；中文页面里标记了 `lang="en"` 的元素会重新用上拉丁字体栈和拉丁字距。
- 字体只在一处设置：`--font-sans-latin` 存放拉丁字体栈（CJK 字体排在其后），`--font-sans` 在英文页面上就是这个栈，在中文页面上是 `"PK CJK Punctuation", var(--font-sans-latin)`，`--font-mono` 是代码字体。应用要更换字体就覆盖 `--font-sans-latin`，它会同时作用于两种语言；只覆盖 `--font-sans` 影响不到中文页面（`:root:lang(zh)` 的优先级高于 `:root`）。
- Geist 的等宽数字保留了朴素的 0（没有代码感），但 1 会多出旗形和底脚，且每个数字占同样的宽度，因此静态数字会显得松散（「1,110」）。在数字原地变化或需要对齐的地方用 `tabular-nums`：表格的数字列、跳动的计时器或计数器、在阅读过程中更新的数值（滑块读数、实时百分比）。静态的计数、页码或价格保持比例数字。
- 中文展示行（30px 及以上的 hero 或页面标题）在词组边界换行，绝不在词中断开（「看/得见」）：`text-wrap: balance` 不认识中文词。用 `<wbr>` 标出边界，并在标题上设 `break-keep wrap-break-word`，这样它只在边界处换行，词组长到一行放不下时仍会拆开。
- 不用全大写标签，不用拉宽字距的眉标，除代码、路径或 ID 外一律不用等宽字体。

## 形状
<!-- en: "Shape" sha256:e50ae876b3e7 -->

`--radius` 为 `0.625rem`（10px），采用 shadcn/ui 的阶梯：`radius-sm` 6、`radius-md` 8、`radius-lg` 10、`radius-xl` 14、`radius-2xl` 18、`radius-4xl` 26。

| 表面 | 圆角 |
|---|---|
| 控件：按钮、输入框、多行文本框、选择器触发器、输入组、切换按钮、列表项、警示框 | `radius-lg`（10px） |
| 小号控件（按钮 `sm`/`xs`、图标 `sm`/`xs`）、菜单项、标签页触发器、工具提示 | `radius-md`（8px） |
| Kbd、行内代码、命令面板条目（与 shadcn/ui 一致） | `radius-sm`（6px） |
| 弹出层、菜单、选择列表、组合框列表 | `radius-lg`（10px） |
| 卡片、对话框、警示对话框 | `radius-xl`（14px） |
| Toast | `radius-2xl`（18px，与 shadcn/ui 一致） |
| 侧边抽屉，距边缘 8px 悬浮 | 24px（`--radius` × 2.4，与 shadcn/ui 一致） |
| 文档演示区（主视觉、预览） | `radius-2xl` |
| 文档页上的推荐/避免框 | `radius-xl` |
| 代码底槽（CodeBlock；文档站的代码） | `radius-2xl`（18px）；嵌在工具调用或审批中时用 `radius-xl` |
| 徽标、头像、开关、滑块滑钮 | 全圆（胶囊） |
| 对话中的胶囊与操作：建议、审批、重放、提问的「跳过」和「继续」；输入框工具栏的控件 | 全圆（胶囊），14px/500，内边距 0 12px |

一组相连的控件（ButtonGroup、间距为 0 的 ToggleGroup）两端使用同一个圆角，即其中控件的圆角。

## 层级
<!-- en: "Elevation" sha256:9aa2a7e4f50d -->

层级采用 Tailwind 默认的阴影阶梯（5–10% 的黑色），浮动表面另加一圈 1px、10% `foreground` 的描边环。不用带色调的阴影。

| 级别 | Token | 用途 |
|---|---|---|
| 0 | 无 | 画布、行内内容、输入框和描边按钮（任何控件都没有阴影） |
| 1 | `ring-1 ring-foreground/10` | 卡片：描边环就是它的边缘，没有边框也没有阴影 |
| 2 | `shadow-sm` | 标签页的激活胶囊、开关滑钮 |
| 3 | `shadow-md` + `ring-1 ring-foreground/10` | 弹出层、菜单、选择与组合框列表、悬停卡片 |
| 4 | `ring-1 ring-foreground/10` | 对话框和警示对话框（shadcn/ui 只给它们描边环，由遮罩负责分隔） |
| 4 | `shadow-lg` | Sheet、抽屉、Toast |

深色模式下，层级主要靠描边环体现；阴影只负责分隔。

子菜单比它所属的菜单高一级，所以在深色模式下，它的表面比打开它的菜单再向白色靠近 5%。

模态遮罩（对话框、警示对话框、Sheet、抽屉）使用 `overlay` Token，两种模式下都是 10% 的黑色，并在浏览器支持时加上 `backdrop-blur-xs`：背后的页面仍然可读但已失焦，与 ui.shadcn.com 一致。文档页或模式页上缩小绘制的模态框图示（没有模糊，只有几百像素宽）要把遮罩加深：浅色模式下 25% 的黑色，深色模式下 65%（侧边面板的图示重点在旁边的页面，浅色模式下保留 Token，深色模式下加深到 45%），否则遮罩就看不出来，图示也就表现不出页面被挡住了；实时演示保留 Token。这类图示保留其他所有 Token 角色（代码底槽有 `code` 填充和外环，侧边面板从边缘浮入，控件保留其圆角角色），只按比例缩小尺寸、圆角和字号。菜单和弹出层不透明，不使用毛玻璃。

## 密度与间距
<!-- en: "Density and spacing" sha256:235dc8a6b422 -->

- 间距刻度采用 Tailwind 的 4px 网格。Card 内边距为 16px（`size="sm"` 时为 12px）；对话框内边距为 16px；相关控件之间的间距为 8px。
- 控件高度为 24（`xs`）、28（`sm`）、32（默认）和 36（`lg`）。
- 列表行高 32–40px。菜单项高 28px。侧边栏菜单行之间相隔 4px。Item 的内边距为上下 10px、左右 12px，间距 10px。
- 带状态切换器的文档演示区保持最高那个状态的高度，并把当前状态居中放在其中，与 shadcn/ui 的预览一致。切换器位于演示区顶部，所以切换时页面上什么都不会移动。

## 长内容
<!-- en: "Long content" sha256:c8da4837c571 -->

每个部件都能容纳中英文、无法断行的路径和邮箱、单字母名称和超大数字，且不会撑宽页面（`/stress` 页面会检查这一点）。为此与 shadcn/ui 外观不同的地方，只改 class；部件名称、props 和默认值仍沿用 shadcn。

- **可能换行的文本会拆开长单词。** Card、Dialog、AlertDialog、Sheet、Alert、Toast 和 Empty 的标题与描述，以及 FieldDescription 和 FieldError，使用 `overflow-wrap: break-word`（`wrap-break-word`），只有当一个单词单独占一行也放不下时才拆开它。不用 `anywhere`：它还会把元素的 min-content 宽度降到一个字符，于是 flex 行或 grid `auto` 轨道里的标题会塌成一条细缝，而不是占据应有的宽度。
- **按钮换行，不截断。** Button 最宽到容器宽度为止，标签在那里换行；各尺寸设定的是最小高度（24/28/32/36），所以单行按钮不受影响。按钮保持 `shrink-0`，因此 `w-full` 输入框旁的按钮不会被挤压。要让按钮更小，用 `size`，不要用 `h-*`。
- 换行的按钮标签、Card、Dialog、AlertDialog 和 Sheet 的标题、每一段描述（Card、Dialog、Sheet、Drawer、Empty、Field、Item、Popover、Toast、FloatingPanel、Questionnaire 的选项，以及各 Agent 部件的描述）和 Reasoning 正文使用 `text-pretty`，因此段落不会以单个字（「状/态。」）或孤零零的短词结尾。
- **按钮行会换行。** CardFooter 会换行（shadcn 的不会）；DialogFooter 和 AlertDialogFooter 在宽屏上换行、在窄屏上纵向堆叠（即 shadcn 的 `flex-col-reverse sm:flex-row`，再加 `sm:flex-wrap`）。换行用的是普通的 `flex-wrap`：放不下的操作移到下一行，仍靠尾部边缘。不做反向，因为 `flex-wrap-reverse` 会对调交叉轴，调用方的 `flex-col items-start` 就会变成右对齐。其他任何一行 Button 也都用 `flex-wrap`：Button 是 `shrink-0` 且 `max-w-full`，不能换行的一行会溢出其容器。在 EmptyContent 中，换行后的各个操作宽度一致。
- **弹出项会换行。** 下拉菜单、右键菜单、菜单栏、select、combobox 和 command 的条目，在标签放不进弹出层时换行；快捷键和勾选标记保留各自的空间。条目使用 `overflow-wrap: anywhere`（`wrap-anywhere`），而不是 `break-word`：标签是一个匿名 flex 项，在 `break-word` 下它的 min-content 仍是一整段不可断开的路径（`a/b/c.tsx` 没有断行机会），会超出弹出层。在有固定最大宽度的弹出层里，更小的 min-content 并无害处，文本仍会优先在空格和连字符处断开。放得下的菜单仍按其最宽条目定宽。
- **单行标签以省略号结尾并带 title**（原则 5，api-spec 7.2）：ItemTitle（ItemDescription 则在两行之后）、Badge、ComboboxChip、SidebarGroupLabel、SidebarMenuBadge、面包屑的各级，以及 select 触发器中的值。
- **徽标不会收缩**（`shrink-0`，最宽到 `max-w-full`，再往后用省略号），所以在同一行里，长徽标旁边的 `flex-1 truncate` 标签需要一个下限：`min-w-16 flex-1 truncate`，否则标签会被挤到什么都不剩。给徽标设百分比上限做不到这一点：在按内容收缩的父元素（ItemActions、按钮）里，连短徽标也会被截断。空的 Badge 仍会渲染，和 shadcn/ui 一样：状态圆点 `<Badge className="size-2 rounded-full p-0" />` 没有文本。徽标文本可能缺失的地方，只在有文本时才渲染 Badge。如果 kit 再次隐藏空徽标，`test/badge.test.tsx` 会失败。
- **角落操作有自己的空间。** AlertAction 在 alert 标题旁占一列，最多占 alert 的一半，而不是像 shadcn 那样绝对定位在角落；当 alert 窄于 28rem 时，它移到描述下方单独一行。CardAction 最多占卡片头部的一半；对话框或 Sheet 的头部会为关闭按钮留出位置。
- **对话框内容是 flex 列。** DialogContent 和 AlertDialogContent 是带 `gap-4` 的 `flex flex-col`，而 shadcn 的是 grid：滚动提示的负外边距（`scroll-hint-b`）需要 flex 容器。子元素仍会拉伸到满宽，默认布局看起来一样；不能沿用的是写在 content 本身上的 grid class（`grid-cols-2`，子元素上的 `col-span-2`），所以网格布局要把子元素包在 `<div className="grid grid-cols-2 gap-4">` 里。
- **浮层滚动，而不是裁切。** SheetContent、DialogContent 和 AlertDialogContent 在内容高于视口时滚动（对话框距每条边留 1rem），因此底栏始终可达。主体在固定头部和底栏之间滚动的对话框（shadcn 的 `-mx-4 max-h-[50vh] overflow-y-auto px-4` 写法；shadcn 和这里都没有 DialogBody 部件）要让这个滚动容器可用键盘到达：`tabIndex={0}`、带 `aria-label` 的 `role="region"`、内嵌的焦点轮廓，以及边缘 32px 的遮罩渐隐（`scroll-fade-y [--scroll-fade-size:--spacing(8)]`；这个区域既不做动画也不投阴影，所以遮罩是安全的，被边缘截断的那一行会淡出，而不是被硬边切开）（Safari 从不会自行聚焦滚动容器，Base UI 的焦点陷阱也会跳过它）。每个可滚动的弹出层（上述三者、菜单与子菜单、command 列表、combobox 列表）在下方还有内容时，会在底边显示提示：一段短渐隐融入表面，沿边缘带一道柔和阴影（`scroll-hint-b`），因此即使裁切处正好落在分隔线或空白内边距上，也仍能看出「下面还有」。阴影使用层级阴影色（`--shadow-soft`），深色模式下接近黑色，所以看起来是纵深而不是一条亮带。静止时无论隐藏的内容多少，提示都是满强度，并在滚动的最后 3rem 内渐隐。select 列表则改用箭头滚动（Base UI 的滚动按钮）。
- **Toast 是摘要。** 标题最多三行，描述最多四行，以省略号结尾，完整文本放在 title 中（屏幕阅读器会读出全部）。值得细读的详情放在 Toast 的操作后面，而不是做成可滚动的 Toast。图标、文本、操作和关闭按钮位于同一行，和 shadcn/ui 一样：操作保持内联在尾部边缘，与标题第一行对齐。只有在手机宽度的 Toast（窄于 20rem）上，它才移到文本下方。长标题被裁掉的部分在其 `title` 属性中，屏幕阅读器会读出；使用键盘或触屏的明眼用户则通过操作看到它，所以带详情的错误 Toast 应带一个操作（“Details”）。
- **导航保持单行。** 水平 TabsList 横向滚动且不显示滚动条，并在可滚动方向的边缘渐隐。Breadcrumb 保持单行：空间足够时每一级保持完整宽度，最长的几级先缩短（shadcn 的列表会换行，导致分隔符孤零零地留在行尾）。
- **放得下的标签没有工具提示。** 省略号对应的 title 只在文本确实被截断时出现，调用方自己的 `title` 始终优先。
- **计数保持紧凑。** SidebarMenuBadge 最多容纳三个字符；传入 `99+` 或 `1.2k`。PaginationLink 和 AvatarGroupCount 会随长数字变宽。
- **表格保持单行单元格**（shadcn），并在容器内横向滚动。自由文本列通过 `whitespace-normal` 加最小宽度来启用换行；标识符列使用 `max-w-* truncate` 并带 `title`。
- 带 ItemSeparator 的 ItemGroup 是一个带分隔线的列表：没有间距，分隔线也没有外边距，由行的内边距把各行隔开。
- 简短的中文状态、错误或描述行（FieldError、被阻止或被允许的结果、确认描述）不能在行尾把一个词拆开（未询/问你）。给它加 `break-keep`，让它只在空格和标点处换行，或者改写句子，让换行落在逗号处。

## 焦点与状态
<!-- en: "Focus and state" sha256:3b14d4dff1a9 -->

- 焦点是一个 2px 的冰川蓝色环，偏移 2px，仅在键盘聚焦时可见（`:focus-visible`）。
  所有可聚焦控件都使用同一套写法（`ring-2 ring-ring ring-offset-2 ring-offset-background`），文本输入框除外。
- 文本输入框（input、textarea、input group、combobox chips、tag input、数字输入框、OTP 格、选择器搜索框）在鼠标点击和自动聚焦时也会匹配 `:focus-visible`，所以它采用更安静的写法：边框变为 glacier，一条 1px 的 glacier 线紧贴边框，外侧再加一圈 30% 的 3px glacier 光晕（`border-ring ring-3 ring-ring/30 ring-offset-1 ring-offset-ring`），中间没有白色间隙。边框和那条线才是焦点指示：一条 2px 的带，与未聚焦状态相比对比度变化至少 3:1（浅色模式下对 `input` 边为 3.12:1，对画布为 3.93:1；深色模式为 3.52:1 或更高），符合 WCAG 2.2 对焦点外观的要求。光晕本身只有 1.4:1，只起柔化作用。无效的输入框在这三处都把 glacier 换成 destructive。
  当偏移环会被裁切或会碰到相邻元素时（TabsList 里的标签页、NavigationMenu 面板里的链接），改为向内绘制同样的 2px 环。路径中的文本链接（BreadcrumbLink）同样没有偏移：它带 4px 的内边距，并用负外边距抵消，环画在这层内边距上，不会碰到相邻字形。正文中的链接（prose、段落、排版示例）完全不加环：偏移环会盖住上下行的字形，而方框环在链接换行处会断开。它的焦点表现是下划线变为 glacier、粗 2px（`focus-visible:decoration-ring focus-visible:decoration-2`），并叠加 15% 的 glacier 底色（`focus-visible:bg-ring/15`、`rounded-xs`）；下划线承担 3:1 的对比度，底色让它一眼就能找到。独立的链接（导航项、按钮式链接、卡片链接）保留焦点环。在溢出时成为 Tab 停靠点的滚动容器（表格、附件行、滚动区域）把焦点环画成向内的 2px 轮廓，其内容的填充色无法遮住它。它的边缘渐隐（`scroll-fade-x`/`-y`）也会让这条轮廓变淡，所以在聚焦时，渐隐遮罩会让最外侧 2px 的带保持不透明（`--scroll-fade-ring`），焦点环在可滚动方向的边缘也保持完整。
- 对话框或 Sheet 打开时，焦点落在底栏之外、且不在其自身导航（如设置对话框的分区列表）之内的第一个控件上，跳过为键盘而设为可 Tab 的滚动区域；没有的话落在关闭按钮上；再没有的话（所有控件都在底栏里的警示对话框）落在弹出层本身上，它不画焦点环；绝不落在底栏操作上，因为打开后立刻按 Enter 就会确认。默认就打开显示的对话框（区块、预览）把自己的弹出层传给 `initialFocus`，这样在有人碰页面之前不会出现焦点环。
- 包含 Calendar 的弹出层（日期选择器）打开时，焦点落在日历中已选的日期上，没有则落在今天，这样方向键能立刻在网格中移动（APG 日期选择器）。其他弹出层沿用 Base UI 的默认行为，即第一个可 Tab 的元素。两种情况下，调用方的 `initialFocus` 都优先。
- 无效状态在静止时是 destructive 边框，没有光晕。在 Field 中，控件的边缘和 FieldError 文字承载状态；标签和已输入的值保持墨色（shadcn/ui 也会把标签变红；我们不这样做，因为状态色只放在一个词上，而不是它附近的所有东西上）。只有当无效控件获得焦点时，焦点环才变为 destructive。
- 悬停让填充色变化一级。它从不移动任何东西。
- 控件（按钮、标签页、菜单项、选项、行）保持箭头光标；只有跳转页面的链接才用手形。悬停填充就是信号，所以不给控件加 `cursor-pointer`。
- 按下状态的 Toggle 或 ToggleGroup 条目使用 `accent` 填充和墨色文字；悬停在未按下的条目上时使用 `muted` 填充和 `muted-foreground` 文字，因此在两种模式下，「开启」与「悬停」都靠文字区分。滑块的拇指在两种模式下都是白色（shadcn/ui），静止时带 `control-edge` 边；glacier 只以焦点环的形式出现在它上面。
- 按压时控件在 100ms 内缩放到 0.98，仅限指针按压。键盘激活不做动画。
- 选中的导航项（侧边栏和文档的行、树形行、设置分区）使用 `accent` 填充和中等字重（500）。不加任何颜色的前置竖条、色条、下划线或标记。目录用 `foreground` 文字和中等字重标出当前链接，其他链接用 `muted-foreground`，没有导轨。页头导航只用 `foreground` 文字标出当前页面。标签栏用 `foreground` 图标和标签标出活动项。
- 菜单、select、combobox 或 command 列表中高亮的条目使用 `accent` 填充，与选中行相同。
- 禁用状态为 50% 不透明度，且不响应指针事件。
- 状态文本不是控件，因此永远不会像禁用那样变暗。禁用的 InputGroup 会逐个让其控件和附加件变暗，但报告状态的附加件（内含 Spinner 或其他 `role="status"` 元素，如“Validating…”）保持完整对比度。

## 动效
<!-- en: "Motion" sha256:0bc83659c7cd -->

产品界面里的动效是**生产型**的（Carbon 的说法）：快、安静，作用是让人不迷失方向，从不为了表演。**表现型**动效（看得见的回弹、更长的位移）只用于落地页和首次启动的那一刻，绝不用于每天都会用到的控件。

### 弹簧

凡是会位移、改变尺寸，或可能在半途被打断并改变方向的东西，都用弹簧驱动。本套件的弹簧原样沿用 Material 3 的动效物理 Token：M3 的*标准*方案就是我们的生产型动效，它的*表现型*空间弹簧留给表现型界面。刚度以质量 1 为准；M3 用阻尼比（ζ）表示阻尼，`motion` 接收的是阻尼系数，c = 2ζ√k。

| 弹簧 | 刚度 | ζ | `motion` 阻尼 | 稳定时间 | 用途 |
|---|---|---|---|---|---|
| `spatial.fast` | 1400 | 0.9 | 67.35 | 223ms | 小幅移动：指示条滑到对应标签页，一行被相邻行挤开 |
| `spatial.default` | 700 | 0.9 | 47.62 | 315ms | 行的插入、离开和重排；新消息进入 |
| `spatial.slow` | 300 | 0.9 | 31.18 | 483ms | 跨越大半个屏幕的移动 |
| `effects.fast` | 3800 | 1 | 123.29 | 153ms | 伴随按下或离开的淡变 |
| `effects.default` | 1600 | 1 | 80 | 232ms | 淡变和颜色变化；数字滚动到目标值 |
| `effects.slow` | 800 | 1 | 56.57 | 328ms | 大面积界面的淡变 |
| `expressive.fast` / `.default` / `.slow` | 800 / 380 / 200 | 0.6 / 0.8 / 0.8 | | 375 / 435 / 600ms | 仅限落地页：会过冲（9%、1.5%、1.5%） |

- **空间**弹簧负责位移和尺寸变化。ζ 0.9 的过冲为 0.1%，在任何界面距离上都不到 1 像素：落位有分量感，但从不晃动。**效果**弹簧（不透明度、颜色）是临界阻尼的：淡变一旦超过 1，看起来就像闪了一下。
- 一个来源，两份产物。`scripts/gen-motion-tokens.mjs` 存放这张表，模拟每个弹簧，并输出 `tokens.css` 中的 CSS Token（`--ease-spring-<family>-<speed>` 是一条 CSS `linear()` 缓动，`--duration-spring-<family>-<speed>` 是弹簧稳定到 0.1% 以内所需的时间），以及 `src/lib/spring.ts` 中的 `motion` 预设（`spring.spatial.default`，由套件导出）。要改弹簧就在那里改，然后重新运行脚本；两份产物过期时 `test` 会失败。
- 基于 `linear()` 弹簧的 CSS 过渡被打断时，和其他过渡一样会从当前位置重新指向新目标，但新的一段从零速度开始。在需要延续速度的场景（拖拽、每秒被重新设定多次目标的数值），弹簧在 JS 中运行：用 `motion`，或 AnimatedNumber 自带的积分器。

### 曲线加时长

贝塞尔 Token 保留给响应点击的场景：`--ease-out` `cubic-bezier(0.23, 1, 0.32, 1)` 和四个时长。

| Token | 值 | 用途 |
|---|---|---|
| `--duration-state` | 150ms | 悬停、勾选、选中、颜色和焦点环变化；也是所有不带参数的 `transition-*` 工具类的默认时长，它们的默认曲线同样是 `--ease-out` |
| `--duration-press` | 100ms | 按下时缩放到 0.98 |
| `--duration-enter` | 200ms | 只用关键帧进入一次的元素 |
| `--duration-exit` | 150ms | 同一个元素离开：关闭是系统的响应，所以比打开更快 |

为什么两者都要：从静止释放的弹簧起步速度为零（用掉 3% 的时间只走了 2.5% 的路程），而 `--ease-out` 在同一时刻已走完 14%。按下和状态变化是在回应对屏幕上已有元素的一次点击，用户盯着看的正是最初那几帧，所以它们保留 `--ease-out`。这条曲线就是临界阻尼弹簧的形状压缩进固定时长。需要位移或改变尺寸的东西，或因为别处发生变化而移动的东西（展开的面板、开关的滑块、被挤下去的一行、跟随选中项的指示条），用弹簧。

浮层同样用弹簧。浮层在点击后的下一帧才挂载，而在慢机器上这一帧很长。关键帧在这一帧之前就开始计时，所以进入动画会丢失；过渡在这一帧之后才开始，所以完整的进入动画都能播出来。

其他固定时长，各自是一个 Token：`--duration-drawer-exit`，配合 `--ease-drawer`（被滑动手势甩开的抽屉），以及循环动画 `--duration-caret-blink`（1s）和 `--duration-loading-dots`（1.2s）。

### CSS 还是 `motion`

默认用 CSS（过渡、`@starting-style`、Base UI 的 `data-starting-style`/`data-ending-style`、关键帧），除非动效需要以下之一，这时用 `motion`：

1. 元素要离开 React 树，且必须先播完退出动画（presence）；
2. 布局变化（插入、移除、重排）应该滑动过去而不是跳变（`layout`）；
3. 手势要把松手时的速度交给弹簧。

CSS 在合成器线程上运行，不消耗 JavaScript。Base UI 已经为每个弹出层提供了退出动画，所以浮层永远不需要 `motion`。

`motion` 的规则：只能经由 `LazyMotion` 加载，并使用能满足需求的最小功能集：presence 用 `domAnimation`，用到 `layout` 的地方用 `domLayout`，只有拖拽和 `layout` 同时出现时才用 `domMax`。它渲染 `m.*` 组件（`LazyMotion strict` 遇到完整的 `motion.*` 会抛错），并且只存在于下面列出的组件中。基础原语（Button、Input、各类浮层）保持纯 CSS，所以只引入它们的应用完全不会打包这部分代码。`motion` 属性里的过渡要指定预设（`spring.spatial.default`），绝不写数字。

| 位置 | 内容 | 实现 |
|---|---|---|
| `MotionList` / `MotionItem` | 行会离开、插入和重排的列表 | `motion`：`AnimatePresence`（`popLayout`）加 `layout`，用 `spatial.default`；离开的行以 `effects.fast` 淡出 |
| `AttachmentGroup`、`Suggestions`、`PlanSteps` | 同上，作用于带 key 的子元素 | 同上，已内置 |
| `MessageScrollerItem` | 对话绘制完成后新增的消息上移 8px 并淡入 | CSS 关键帧，用 `spatial.default`；加载时已有的消息不做动画 |
| 线条标签页 | 指示条滑到当前激活的标签页 | CSS 过渡，用 `spatial.fast`（共享 `layoutId` 会跑在主线程上，切换标签页时要和下一页的渲染抢资源） |
| `AnimatedNumber` | 滚动到新值；滚动途中来了新值会延续当前速度 | JS 弹簧，用 `effects.default` |
| 抽屉 | 跟随手指；打开、稳定和关闭都用弹簧 | Base UI 的滑动手势加 CSS（见下文） |
| Accordion、Collapsible、Reasoning、Tool、Plan、Changes 折叠区 | 面板长到自身高度，同时内容淡入 | `motion-panel`：高度用 `spatial.default`，不透明度用 `effects.default`；收起时用 `fast` 这一对 |
| 展开/收起的 V 形箭头 | 随面板一起转动 | `motion-chevron`：`rotate` 用 `spatial.fast` |
| Switch | 滑块滑动 | `translate` 用 `spatial.fast` |
| Checkbox、radio | 勾号画出来；单选圆点从一半大小长大 | `spatial.fast`；勾号以 `effects.fast` 淡出，旧的单选项立即清空 |
| Slider | 点击轨道时滑块滑到该处 | `spatial.fast`，只用于点击：拖拽时跟随指针，方向键立即步进 |
| Progress、StagedProgress、上下文圆环 | 填充移动到新值 | `spatial.default` |
| 侧边栏、Dock | 打开和关闭 | 宽度（Dock 为高度）用 `spatial.default`；拖动边缘不做动画 |

### 规则

- **退出比进入快。** 浮层的每个属性都以各自的快速弹簧离开（`effects.fast`、`spatial.fast`）；离开的列表行以 `effects.fast`（153ms）淡出，同时周围的行以 `spatial.default` 合拢空位。
- **可打断。** 浮层在退出途中被重新打开，会从当前状态反向播放（CSS 过渡，加上 Base UI 让弹出层保持挂载）。离开途中又回来的行从当前不透明度恢复（`AnimatePresence`）。凡是用户可以反复触发的动效都不用关键帧；消息进入之所以用关键帧，只是因为一条消息只会进入一次。
- **高频键盘操作不加动效。** 命令面板（以及模型选择器对话框，它就是一个命令面板）的出现和离开都是瞬间完成的。从键盘打开的菜单、弹出层或悬停卡片立即出现，按 Escape 也立即关闭（Base UI 的 `data-instant`）。上下文菜单打开时仍有动画：Base UI 把右键点击报告为键盘点击。用方向键在分段控件或菜单中移动时，选中状态直接切换，没有位移。方向键让滑块立即步进，树的行立即显示其子项；只有它的 V 形箭头会转动。
- **过渡要写明属性。** 不使用 `transition-all`：它会给所有变化的属性加动画，包括布局。
- **只对 `transform` 和 `opacity` 做动画。** 例外都是有意为之：手风琴、可折叠面板和 Toast 堆叠高度用测得的高度；侧边栏收起为图标时的宽度（旁边的页面必须跟着移动）；点击轨道后滑块的滑钮和填充（Base UI 用 `inset-inline-start` 和 `width` 定位它们）；Dock 打开和关闭时的高度（底部）或宽度（右侧），理由相同，其内部按完整尺寸布局，因此不会重排（拖动它的边缘不做动画）；导航菜单在不同触发器之间切换时弹出层的尺寸和位置（面板之间尺寸跳变观感更差）；线条标签页的指示条在宽度不同的标签页之间滑动时的宽度（Base UI 只以 px 给出标签页尺寸，无法用无单位的缩放，而且指示条只有 2px 高）。`layout` 动画本质是 transform：`motion` 先测量，再缩放和平移。侧边栏收起为图标时，分组标签淡出；它占的空间立即收拢，所以图标不会滑动。进度条的填充用 `translate` 滑动，而不是改宽度。
- **组件里不写字面量时长。** `src/components` 或 `style-penguin.css` 中的时长或曲线必须是 Token（`duration-(--duration-enter)`、`ease-(--ease-spring-spatial-fast)`）或预设（`spring.effects.fast`）。`scripts/check-motion-literals.mjs` 是 `test` 的一部分，会拒绝 `duration-[…ms]`、`duration-200`、`ease-[cubic-bezier…]`、`transition`/`animation` 值里的 `ms`/`s` 时间，以及 `motion` `transition` 属性里的数字。
- **浮层**使用 `tokens.css` 中的四个工具类。每个都是过渡到 Base UI 的 `data-starting-style` / `data-ending-style` 的 CSS 过渡，所以被打断的浮层会从当前状态反向播放。没有任何浮层使用关键帧。

  | 工具类 | 使用者 | 进入 | 退出 |
  |---|---|---|---|
  | `motion-popup` | 弹出层，下拉菜单、上下文菜单和菜单栏菜单及其子菜单，选择器和组合框列表，悬停卡片，工具提示，导航菜单弹出层，浮动面板 | 从触发器处（`--transform-origin`）由 0.96 放大，用 `spatial.fast`，不透明度用 `effects.fast` | 两者都用 `effects.fast` |
  | `motion-modal` | 对话框、警示对话框、图片灯箱 | 从中心由 0.96 放大，用 `spatial.default`，不透明度用 `effects.default` | 缩放用 `spatial.fast`，不透明度用 `effects.fast` |
  | `motion-scrim` | 每个模态框、Sheet 和抽屉的背景遮罩 | 不透明度用 `effects.default` | `effects.fast` |
  | `motion-sheet` | Sheet，各个方向 | 从所在边缘以完整宽度或高度滑入，用 `spatial.default`；不做淡变 | `spatial.fast` |

  弹出式浮层不滑动：它们从触发器处长出来。导航菜单移到另一个触发器时，位置和尺寸以 `spatial.default` 跟随，各面板一边交叉淡变，一边滑动自身宽度的四分之一。
- 按下缩放只在指针按下时生效（`:active:not(:focus-visible)`），所以键盘激活永远不会触发动画。已知代价：已经获得键盘焦点的按钮，之后再用鼠标点击时不会缩放（它仍处于 `:focus-visible`）。混合使用的情况很少，而且按下本身仍然有效，所以本套件保留纯 CSS 的规则，而不是在 JS 里追踪输入方式。会打开弹出层的触发器（`aria-haspopup`）不缩放。
- 工具提示在第一个打开前等待 500ms（shadcn 默认是 0；一排图标会让每个图标都弹出一个工具提示）。一旦有一个打开，相邻的工具提示会立即打开，没有动画（Base UI 的 `data-instant`）。
- 对齐覆盖在触发器上的选择器列表只做淡变：缩放或滑动会让选中项偏离触发器。它的进入和离开都用 `effects.fast` 淡变，因为淡变过程中触发器的值会透出来。popper 变体则是普通的 `motion-popup`。
- 分段控件没有滑动的滑块：选中的选项在 `--duration-state` 内切换填充。它是 2–5 选 1 的选择，用方向键切换和用点击一样频繁，每按一次方向键滑块就移动一次，属于在高频键盘操作上加动效。
- Toast 进入以及在堆叠中移动都用 `spatial.default`，离开用 `spatial.fast`。被拖动时，它跟随手指。
- 抽屉跟随手指。它打开和回弹稳定用 `spatial.default`，关闭用 `spatial.fast`。被滑动手势关闭时，它以 `--ease-drawer` 在 `--duration-drawer-exit` 内离开，时长按滑动力度缩短：这条曲线起步就快，所以抽屉能延续手指的速度。CSS 弹簧从静止起步，会出现停顿。
- 流式输出的消息在固定于末尾的对话底部增长：滚动容器在消息增长时保持末尾可见，上方内容都不移动。新消息只进入一次，从下方 8px 处进入，用 `spatial.default`；流式写入其中的回复不对高度做动画。
- 会变化的数字（`AnimatedNumber`）以 `effects.default` 滚动到新值。滚动途中来了新值，会带着当前速度重新指向新目标，所以在计数器里连续输入不会让它从头开始。
- 页面加载时除了唯一一个有意设计的时刻，什么都不做动画；除了实时指示器，什么都不循环。列表首次渲染时各行直接处于稳定状态（`AnimatePresence initial={false}`）。
- 图表渲染即为稳定状态：每个 Recharts 系列（`<Area>`、`<Bar>`、`<Line>`、`<Pie>`、`<Radar>`、`<RadialBar>`）都设置 `isAnimationActive={false}`，否则 Recharts 会在挂载时以及每次数据变化时，用 1.5s 把每个系列重新画一遍。如果某次数据更新确实需要补间，只在那个系列上设置 `animationDuration={200}` 和 `animationEasing="ease-out"`，挂载时绝不动画。
- **减弱动效**（`prefers-reduced-motion: reduce`）把动效变为瞬间变化：每个 CSS 动画和过渡都直接跳到终态，只跳一次，浮层除外：它们去掉缩放或滑动，只以 `effects.fast` 淡变；`motion` 组件使用零时长过渡，所以一行离开后其余各行立即合拢。循环动画在一次迭代后停止（骨架屏是静态的）；加载指示器是唯一表示「仍在处理」的循环，它改为在 2s 内以不透明度呼吸，而不是旋转。

## 图标
<!-- en: "Iconography" sha256:59436a133b4e -->

- 控件中使用 16px 的 Lucide 图标，密集行中使用 14px，尺寸允许时描边为 1.75。
- 图标与标签相伴。仅有图标的控件要有工具提示和可访问名称。
- **一个组件只用一套图标。** 一个完整组件里的所有图标（侧边栏连同它的头部、底部和折叠按钮；一条工具栏；一个菜单）来自同一套图标库，不在一个组件里混用。
- **PenguinHarness 自己的侧边栏用 [Kubai Icons](https://icons.kubai.design/icons/)**（`kubai-icons-react`，MIT），用它的两种风格。去处（会话、Agent、机器、设置……）用 Kubai 的分层彩色风格，各有自己的强调色，一眼就能分开。控件（箭头、更多、添加、侧边栏开关、加载）用 Kubai 的线性风格，跟随文字颜色，尺寸和描边与 Lucide 相同：单色的分层图标会糊成一团。`NavIcon` 负责选风格和强调色。按上一条，这个侧边栏里的所有图标都是 Kubai。
- **厂商和品牌标志来自 [Simple Icons](https://simpleicons.org)**（`simple-icons`，CC0）：模型厂商、GitHub、操作系统。不要手绘品牌标志，也不要从别的图标库取。Simple Icons 没有的品牌（比如 OpenAI）显示首字母，和 `ModelSelectorLogo` 没有标志时一样。标志用 Simple Icons 给的品牌色；品牌色接近纯黑或纯白的（Anthropic、GitHub、Apple、Ollama）改用文字颜色，两种主题下都看得见。品牌标志是内容，像头像一样，不算界面图标，所以不受「一套图标」的限制。

## 语气
<!-- en: "Voice" sha256:6cae21aa40bf -->

- 英文界面文案和正文使用印刷引号和撇号（“Refactor auth”、don’t）；直引号只用在代码里。文档站会在 MDX 正文和提供给 Agent 的 Markdown 里自动替换；TSX 字符串里要自己写：示例、区块或站点文件的英文字符串里出现直引号，`check-copy.mjs` 会报错。
- 用朴素的动词和句首大写：“Allow once”、「仅本次允许」（术语表：allow）。范围选择下方的确认按钮只写“Allow”/「允许」，范围由选项来说明。站点界面也一样：“Copy page”、“On this page”。
- 操作名称在整个流程中保持不变：点了“Archive”按钮，随后的 Toast 写“Archived”。
- 错误信息说明发生了什么、该怎么做，不道歉。
- 中文使用全角标点，标点前后不加空格，数字用半角。

### 次要文字要挣得自己的位置

次要文字指每一个副标题、描述、导语、提示、信息弹出层、工具提示和空状态正文。逐行检验：**删掉它，只有当读者会因此丢失标题、标签、数值或控件没有给出的事实时才保留。**能通过的是范围、状态、单位、约束、后果或决定。给标题下定义、旁白屏幕内容、讲解机制都不行。

| 规则 | 不要 | 要 |
|---|---|---|
| **R1** 描述绝不给标题下定义。 | **机器** /「会话在哪里运行。」 | **机器** /「2 台离线」 |
| **R2** 页面副标题只在承载状态或决定时才出现。绝不以“This page…”“Here you can…”“Manage your…”或“Welcome…”（「本页……」「在这里你可以……」「管理你的……」「欢迎……」）开头。 | **设置** /「管理你的个人资料、应用外观以及 Agent 的行为。」 | **系统检查** /「5 项中有 2 项需要你处理，Agent 才能使用这台 Mac。」 |
| **R3** 字段提示写约束或后果（格式、范围、单位、留空时的默认值、不可撤销、谁能看到），绝不复述标签。 | **用户名** /「为你的账号选择一个唯一的用户名。」 | **Agent id** /「2–64 位，小写字母开头；创建后不可修改」 |
| **R4** 信息弹出层回答控件引出的问题，否则就不要有。 | **字号** ⓘ「界面整体字号。」 | **币种** ⓘ「只影响显示；金额始终按美元存储。」 |
| **R5** 工具提示绝不重复可见文字。它为纯图标控件命名（并与其可访问名称一致），给出被截断标签的全文，或补充快捷键或禁用原因。 | 「上传图片」配 tooltip「为本条消息附加图片」 | 图标按钮，tooltip「上传图片 ⌘U」 |
| **R6** 空状态是一句话加上能填满它的操作。概念放进文档。 | **应用中心是空的** /「Workbench 是由 Agent 托管、嵌在对话旁的页面……」 | **还没有应用** [构建应用] |
| **R7** 错误或未找到页面的正文给出标题没说的原因或该怎么做，绝不复述标题。 | **找不到这个会话** /「这个链接指向的会话已经不在了。」 | **找不到这个会话** /「它已被删除，或你不再有访问权限。」 |
| **R8** 原理放在文档里，用链接指过去。超过两句就是一篇文档；折叠展开是最后手段，不是存放它的地方。 | 一段 660 字的 ⓘ，讲 DNS、TCP、TLS 和测速按钮为何在保存下方 | 「保存即生效，无需重启。[测速原理]」 |
| **R9** 一屏只说一次。标题、徽标、列或控件里已有的事实不在正文里重复，导语也不罗列紧接在下方的内容。 | **区块** /「完整界面：设置、检查、清理确认、文件浏览……」 | **区块** /「把整个界面复制到你的应用里。」 |
| **R10** 开关的描述写后果，不写开关已经显示的状态。 | **读取项目内文件** [开] /「始终允许。」 | **安装依赖** [关] /「关闭时每次都会询问。」 |
| **R11** 如果标题需要描述才能看懂，就改标题。 | **权限** /「Agent 不用问就能做的事。」 | **无需询问即可执行**，不加描述 |
| **R12** 演示和区块是产品文案，因为 Agent 会照抄。从上游移植来的占位文案要替换或删掉。 | **设置** /「管理账户偏好和选项，按需定制你的使用体验。」 | **通知** /「9:00 前静音」 |
| **R13** 给人看的页面不是规范。文档页或模式页先展示东西本身，页面上最多保留五条规则（每条一句，且都能在示例中看到），任何段落不超过三句。完整规则列表、文案对照表和事件表放进 Agent 读的 `.md`；中文页面只显示中文，组件名除外：组件名是 API，保留英文（与页面使用的中文词配对：弹出层 Popover）。页面标题是一个能在侧边栏一行放下的名称（12 个汉字、28 个英文字符），它涵盖的内容列表移到描述里。 | 页面上放 15 条编号的行为规则和一张 时刻 / en / zh 对照表；**选择承载界面：内联、弹出层、侧边面板、对话框、页面** | 模式的主视觉，下面三条单行规则，完整列表放在 `.md` 里；**承载界面** /「在遮挡页面最少的地方打开内容。」 |

长度预算：卡片或区块描述和导语，一句、90 个字符（中文 45 字）；字段提示，80（40）；空状态正文，一句、90（45）；工具提示，一句、60（30）；信息弹出层，两句、160（80）。一屏里大多数卡片都有描述，或兄弟卡片描述相同，说明这些描述是凑数的；索引页的每张卡片列出对应页面涵盖的内容（R13），属于例外。`packages/kit-site/scripts/check-copy.mjs` 按这些规则检查组件库和站点。与可见文字相同的工具提示、`title` 或 `aria-label` 会让它失败，以 R2 禁止的方式开头的描述也会，违反 R13 的页面（超过五项的列表、超过三句的段落、文案对照表、超出侧边栏宽度的标题）同样会；其余是警告。

## 这里不该出现的东西
<!-- en: "Things that are wrong here" sha256:d0b6c7eed68c -->

- 渐变、光晕、内容上的毛玻璃效果、噪点纹理。
- 装饰性彩色线条：激活状态的标记条、当前导航项下的下划线、卡片边缘的彩色条纹、围绕整张卡片或整个区块的状态色描边。
- 品牌色出现在标志和每个视图至多一个主要行动号召之外的任何地方；金色作为文字背后的填充，或白底上的金色文字。
- 带色调的中性色（偏蓝或偏藏青）、带色调的阴影、扁平按钮或字段上的内高光或阴影。
- `color-mix(in oklch, …)`：应在 oklab 中混合。
- 所有东西用同一个圆角，或在矩形控件上用胶囊形（徽标和对话中的胶囊与操作除外）。
- 全大写标签、由三段或更多部分组成的中点分隔元信息串、按钮后追加的“→”。
- 没有含义的彩色圆点。
- 每张卡片下都有描述、复述标签的提示、重复可见文字的工具提示、说明这是什么页面的副标题。
- 读起来像规范的文档页或模式页：一大串编号规则、文案对照表、超过三句的段落、在侧边栏里换行的标题。
