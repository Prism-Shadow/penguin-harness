import * as React from "react"
import { spring } from "@prismshadow/penguin-kit"

import { ComponentPreview } from "../site/component-preview"
import { usePrefs } from "../site/prefs"

type L = { en: React.ReactNode; zh: React.ReactNode }

/** The springs, in the order of DESIGN.md §Motion, with M3's damping ratio beside motion's coefficient. */
const SPRINGS = [
  ["spatial", "fast", 0.9, { en: "Small moves: a tab indicator, a row nudged by its neighbour", zh: "小位移：标签指示条、被相邻行推开的行" }],
  ["spatial", "default", 0.9, { en: "Rows inserting, leaving, reordering; a new message", zh: "行的插入、离开与重排；新消息" }],
  ["spatial", "slow", 0.9, { en: "Moves across most of the screen", zh: "跨越大半个屏幕的移动" }],
  ["effects", "fast", 1, { en: "A fade that goes with a press or a leave", zh: "随按下或离开发生的淡入淡出" }],
  ["effects", "default", 1, { en: "Fades and colour; a number counting", zh: "淡入淡出与颜色；滚动的数字" }],
  ["effects", "slow", 1, { en: "A large surface fading", zh: "大面积表面的淡入淡出" }],
  ["expressive", "fast", 0.6, { en: "Landing pages only: overshoots 9%", zh: "仅用于落地页：回弹 9%" }],
  ["expressive", "default", 0.8, { en: "Landing pages only: overshoots 1.5%", zh: "仅用于落地页：回弹 1.5%" }],
  ["expressive", "slow", 0.8, { en: "Landing pages only: overshoots 1.5%", zh: "仅用于落地页：回弹 1.5%" }],
] as const

const DURATIONS = [
  ["--duration-state", { en: "Hover, checked, selected, colour and ring changes", zh: "悬停、选中、颜色与焦点环的变化" }],
  ["--duration-press", { en: "The 0.98 press scale", zh: "按下时的 0.98 缩放" }],
  ["--duration-enter", { en: "An overlay appearing; a panel opening on its height", zh: "浮层出现；面板按高度展开" }],
  ["--duration-exit", { en: "The same overlay leaving, quicker than it came", zh: "同一浮层离开，比出现更快" }],
  ["--duration-toast", { en: "A toast moving in its stack (Sonner's budget)", zh: "提示条在堆叠中移动（沿用 Sonner）" }],
  ["--duration-drawer-enter", { en: "The drawer settling, on --ease-drawer", zh: "抽屉落定，使用 --ease-drawer" }],
  ["--duration-drawer-exit", { en: "The drawer leaving, scaled by the swipe", zh: "抽屉离开，随滑动力度缩短" }],
] as const

const PATTERNS: { id: string; demo: string; title: L; body: L }[] = [
  {
    id: "presence",
    demo: "motion-list",
    title: { en: "Presence and layout", zh: "进出与布局" },
    body: {
      en: (
        <>
          <code>MotionList</code> and <code>MotionItem</code>: a leaving row fades on <code>effects.fast</code> while the rows around it close the gap on <code>spatial.default</code>; a new row fades in where it lands; a row that moves slides there. The session list block uses them, and pinning a session sends it to Pinned through a shared <code>layoutId</code>. Remove a row and add one before it has gone: the list takes the new state from where it is.
        </>
      ),
      zh: (
        <>
          <code>MotionList</code> 和 <code>MotionItem</code>：离开的行按 <code>effects.fast</code> 淡出，周围的行按 <code>spatial.default</code> 合拢；新行在落点淡入；移动的行滑到新位置。会话列表区块用的就是它们，置顶一个会话时，它借共享的 <code>layoutId</code> 移到“已置顶”。删掉一行、在它消失前再加一行：列表从当前位置接着走向新状态。
        </>
      ),
    },
  },
  {
    id: "attachments",
    demo: "motion-attachments",
    title: { en: "Attachments", zh: "附件" },
    body: {
      en: <>AttachmentGroup animates its keyed children itself: remove one and the rest close up.</>,
      zh: <>AttachmentGroup 自己为带 key 的子项做动画：移除一个，其余的随即合拢。</>,
    },
  },
  {
    id: "suggestions",
    demo: "motion-suggestions",
    title: { en: "Suggestions", zh: "建议" },
    body: {
      en: <>A suggestion that was sent leaves the row the same way.</>,
      zh: <>发出去的建议以同样的方式离开这一行。</>,
    },
  },
  {
    id: "plan",
    demo: "motion-plan",
    title: { en: "Plan steps", zh: "计划步骤" },
    body: {
      en: <>When the agent revises its plan, a step lands between two others and the steps below slide down; a reorder slides every step to its new place.</>,
      zh: <>智能体修改计划时，新步骤落在两步之间，下面的步骤向下滑开；重排时每一步都滑到新位置。</>,
    },
  },
  {
    id: "indicator",
    demo: "motion-tabs",
    title: { en: "Shared indicator", zh: "共享指示条" },
    body: {
      en: (
        <>
          The line tabs&apos; indicator is one element that slides to the active tab: a CSS transition on <code>--ease-spring-spatial-fast</code>, not a <code>layoutId</code>. A tab change usually starts loading the next view, and a CSS transition keeps running while that work blocks the main thread; a <code>motion</code> shared layout would not. Recorded side by side, <code>--ease-out</code> covered 83% of a 300px move in its first frame, which reads as a jump; the spring covered 60% and visibly travelled. The segmented control has no thumb: arrow keys change it as often as clicks, and a thumb travelling on every key press is motion on a frequent keyboard action.
        </>
      ),
      zh: (
        <>
          线形标签的指示条是同一个元素滑向当前标签：用 <code>--ease-spring-spatial-fast</code> 的 CSS 过渡，而不是 <code>layoutId</code>。切换标签通常会开始加载下一个视图，CSS 过渡在主线程忙时照样运行，<code>motion</code> 的共享布局动画则不行。并排录制时，<code>--ease-out</code> 在第一帧就走完了 300px 位移的 83%，看起来像跳过去；弹簧只走了 60%，能看出移动。分段控件没有滑块：它用方向键切换和点击一样频繁，每按一次键滑块就移动一次，就是在高频键盘操作上加了动效。
        </>
      ),
    },
  },
  {
    id: "streaming",
    demo: "motion-streaming",
    title: { en: "Streaming message", zh: "流式消息" },
    body: {
      en: (
        <>
          A message added after the conversation has painted rises 8px on <code>spatial.default</code> and fades in on <code>effects.default</code>, once. The rise runs on the row&apos;s children, so the scroller, which measures rows to anchor turns, never sees it, and a new row renders in full on its first frame instead of at the <code>content-visibility</code> placeholder. The reply then grows with nothing above it moving.
        </>
      ),
      zh: (
        <>
          对话绘制完成后新加入的消息上移 8px（<code>spatial.default</code>）并淡入（<code>effects.default</code>），只发生一次。上移作用在行的子元素上，所以靠测量行来锚定对话轮次的滚动容器察觉不到它；新行的第一帧按真实高度渲染，而不是 <code>content-visibility</code> 的占位高度。之后回复不断变长，上面的内容一动不动。
        </>
      ),
    },
  },
  {
    id: "gesture",
    demo: "motion-drawer",
    title: { en: "Gesture", zh: "手势" },
    body: {
      en: (
        <>
          The drawer follows the finger, and on release Base UI measures the swipe: a flick closes it, a slow drag settles back on <code>--ease-drawer</code> over a time scaled by the swipe&apos;s strength. That is what a spring with release velocity would do, so the drawer stays on Base UI and CSS; rebuilding it on <code>motion</code>&apos;s drag would duplicate its snap points, nested stack and focus handling.
        </>
      ),
      zh: (
        <>
          抽屉跟随手指移动；松手时 Base UI 会测量这次滑动：快速一甩就关闭，慢慢拖则按 <code>--ease-drawer</code> 回弹，时长随滑动力度缩放。这正是带释放速度的弹簧会做的事，所以抽屉仍由 Base UI 和 CSS 实现；改用 <code>motion</code> 的拖拽会重复实现它的吸附点、嵌套堆叠和焦点处理。
        </>
      ),
    },
  },
  {
    id: "number",
    demo: "motion-number",
    title: { en: "Number", zh: "数字" },
    body: {
      en: (
        <>
          AnimatedNumber counts on <code>effects.default</code>. Press a second button mid-count: it turns toward the new value from its current speed instead of starting over.
        </>
      ),
      zh: (
        <>
          AnimatedNumber 按 <code>effects.default</code> 滚动。在滚动中途再按一个按钮：它会带着当前速度转向新值，而不是从头开始。
        </>
      ),
    },
  },
]

function readVar(name: string) {
  if (typeof window === "undefined") return ""
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

function H2({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="font-heading mt-12 scroll-mt-20 text-lg font-semibold">
      {children}
    </h2>
  )
}

export function MotionPage() {
  const { lang } = usePrefs()
  const zh = lang === "zh"
  const [, setReady] = React.useState(false)
  // The settle times come from the style sheet, so the table shows what the CSS really holds.
  React.useEffect(() => setReady(true), [])

  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-10 md:px-6" data-page="motion">
      <h1 className="font-heading text-3xl font-semibold tracking-tight">{zh ? "动效" : "Motion"}</h1>
      <p className="text-muted-foreground mt-2 max-w-2xl">
        {zh
          ? "产品界面里的动效是“效率型”的（Carbon 的说法）：快、安静，只为让人知道发生了什么。会移动的东西走弹簧，响应点击的东西走缓动曲线。弹簧取自 Material 3 的动效物理参数，一份数据同时生成 CSS 变量和 motion 预设。"
          : "Motion in product UI is productive (Carbon's term): quick, quiet, there to keep the person oriented. What travels runs on a spring; what answers a click runs on the curve. The springs are Material 3's motion physics, and one table generates both the CSS tokens and the motion presets."}
      </p>

      <H2 id="springs">{zh ? "弹簧" : "Springs"}</H2>
      <p className="text-muted-foreground mt-1 max-w-2xl text-sm">
        {zh ? (
          <>
            <code>spatial</code> 负责位置和尺寸，<code>effects</code> 负责透明度和颜色，<code>expressive</code> 只用于落地页。每个弹簧在 CSS 里是一个 <code>linear()</code> 缓动加一个时长，在 JS 里是 <code>spring.&lt;族&gt;.&lt;速度&gt;</code>。
          </>
        ) : (
          <>
            <code>spatial</code> moves and resizes, <code>effects</code> fades and recolours, <code>expressive</code> is for landing pages. Each spring is a <code>linear()</code> easing and a duration in CSS, and <code>spring.&lt;family&gt;.&lt;speed&gt;</code> in JS.
          </>
        )}
      </p>
      <div className="mt-4 overflow-x-auto rounded-xl border">
        <table className="w-full text-left text-sm" data-motion-table>
          <thead className="text-muted-foreground border-b text-xs">
            <tr>
              <th className="px-3 py-2 font-medium">{zh ? "CSS 变量 / JS 预设" : "CSS token / JS preset"}</th>
              <th className="px-3 py-2 font-medium tabular-nums">{zh ? "刚度" : "Stiffness"}</th>
              <th className="px-3 py-2 font-medium">ζ</th>
              <th className="px-3 py-2 font-medium">{zh ? "motion 阻尼" : "motion damping"}</th>
              <th className="px-3 py-2 font-medium">{zh ? "稳定时间" : "Settles"}</th>
              <th className="px-3 py-2 font-medium">{zh ? "用途" : "Use"}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {SPRINGS.map(([family, speed, ratio, use]) => {
              const p = spring[family][speed]
              return (
                <tr key={`${family}-${speed}`}>
                  <td className="px-3 py-2">
                    <code className="block font-mono text-xs">--ease-spring-{family}-{speed}</code>
                    <code className="text-muted-foreground block font-mono text-xs">spring.{family}.{speed}</code>
                  </td>
                  <td className="px-3 py-2 tabular-nums">{p.stiffness}</td>
                  <td className="px-3 py-2 tabular-nums">{ratio}</td>
                  <td className="px-3 py-2 tabular-nums">{p.damping}</td>
                  <td className="px-3 py-2 tabular-nums">{readVar(`--duration-spring-${family}-${speed}`)}</td>
                  <td className="text-muted-foreground px-3 py-2">{use[lang]}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <H2 id="visualiser">{zh ? "弹簧可视化" : "Spring visualiser"}</H2>
      <p className="text-muted-foreground mt-1 max-w-2xl text-sm">
        {zh
          ? "同一个弹簧的两种实现并排运行：上面是 CSS linear() 变量，中间是 motion 的物理弹簧，下面是 --ease-out 作对比。运动途中再按一次，可以看到两者都从当前位置折返。"
          : "The same spring two ways, side by side: the CSS linear() token, motion's physical spring, and --ease-out for comparison. Press again mid-move: both turn back from where they are."}
      </p>
      <div className="mt-4">
        <ComponentPreview name="motion-spring" />
      </div>

      <H2 id="curve">{zh ? "缓动曲线与时长" : "Curve and durations"}</H2>
      <p className="text-muted-foreground mt-1 max-w-2xl text-sm">
        {zh ? (
          <>
            从静止释放的弹簧起步速度为零：在 3% 的时间点只走了 2.5%，而 <code>--ease-out</code> 已走了 14%。浮层、按下和状态变化是对一次点击的回应，最先几帧最要紧，所以它们保留 <code>--ease-out</code>（<code>cubic-bezier(0.23, 1, 0.32, 1)</code>）和下面的时长。录制对比：同一个浮层在第一帧的不透明度，<code>--ease-out</code> 为 0.48，弹簧为 0.25。
          </>
        ) : (
          <>
            A spring released from rest starts at zero speed: 2.5% of the way at 3% of its time, where <code>--ease-out</code> has covered 14%. Overlays, presses and state changes answer a click, and the first frames are what counts, so they keep <code>--ease-out</code> (<code>cubic-bezier(0.23, 1, 0.32, 1)</code>) and the durations below. Recorded: the same popover&apos;s opacity one frame in was 0.48 on <code>--ease-out</code> and 0.25 on the spring.
          </>
        )}
      </p>
      <div className="mt-4 divide-y rounded-xl border text-sm">
        {DURATIONS.map(([name, use]) => (
          <div key={name} className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-baseline sm:gap-6">
            <code className="w-56 shrink-0 font-mono text-xs">{name}</code>
            <span className="w-16 shrink-0 tabular-nums">{readVar(name)}</span>
            <span className="text-muted-foreground">{use[lang]}</span>
          </div>
        ))}
      </div>

      <H2 id="css-or-motion">{zh ? "用 CSS 还是 motion" : "CSS or motion"}</H2>
      <div className="text-muted-foreground mt-1 max-w-2xl space-y-2 text-sm">
        {zh ? (
          <>
            <p>默认用 CSS（过渡、<code>@starting-style</code>、Base UI 的 starting/ending 样式、关键帧）。只有下面三种情况才用 <code>motion</code>：</p>
            <ol className="list-decimal space-y-1 ps-5">
              <li>元素离开 React 树前要先播放离场动画（进出）；</li>
              <li>插入、删除、重排时元素要滑过去而不是跳过去（<code>layout</code>）；</li>
              <li>手势松开时要把速度交给弹簧。</li>
            </ol>
            <p>
              <code>motion</code> 只通过 <code>LazyMotion</code> 加载，按需选用最小的功能集，渲染 <code>m.*</code> 组件，只出现在需要它的组件里。只引入 Button 的应用不会带上它。
            </p>
          </>
        ) : (
          <>
            <p>Use CSS (a transition, <code>@starting-style</code>, Base UI&apos;s starting and ending styles, a keyframe) unless the motion needs one of these, then use <code>motion</code>:</p>
            <ol className="list-decimal space-y-1 ps-5">
              <li>an element that leaves the React tree and must animate out first (presence);</li>
              <li>an insert, removal or reorder that should slide instead of jump (<code>layout</code>);</li>
              <li>a gesture that hands its release velocity to a spring.</li>
            </ol>
            <p>
              <code>motion</code> loads only through <code>LazyMotion</code> with the smallest feature set that does the job, renders <code>m.*</code> components, and lives only in the components that need it. An app that imports only Button ships none of it.
            </p>
          </>
        )}
      </div>

      <H2 id="patterns">{zh ? "模式" : "Patterns"}</H2>
      <p className="text-muted-foreground mt-1 max-w-2xl text-sm">
        {zh
          ? "每个模式都遵循 prefers-reduced-motion（变为瞬时变化），并且可以在中途打断。"
          : "Every pattern follows prefers-reduced-motion (it becomes an instant change) and can be interrupted midway."}
      </p>
      {PATTERNS.map((p) => (
        <section key={p.id} className="mt-8">
          <h3 id={p.id} className="font-heading scroll-mt-20 font-semibold">
            {p.title[lang]}
          </h3>
          <p className="text-muted-foreground mt-1 max-w-2xl text-sm">{p.body[lang]}</p>
          <div className="mt-4">
            <ComponentPreview name={p.demo} />
          </div>
        </section>
      ))}
    </div>
  )
}
