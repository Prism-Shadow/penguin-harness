import {
  CodeEditor,
  Diff,
  DiffContent,
  DiffHeader,
  DiffStat,
  DiffTitle,
  ClampedText,
  ClampedTextContent,
  ClampedTextTrigger,
  HtmlPreview,
  HtmlPreviewContent,
  HtmlPreviewHeader,
  HtmlPreviewTitle,
  HtmlPreviewToggle,
  LogView,
  LogViewContent,
  LogViewHeader,
  LogViewTitle,
  Markdown,
  QRCode,
  Video,
  VideoControls,
  VideoMedia,
} from "@prismshadow/penguin-kit"

import { Section, type StressMeta, StressPage, useStress } from "../site/stress"

export const meta: StressMeta = {
  title: { en: "Content", zh: "内容" },
  covers: [
    "typography",
    "markdown",
    "citation",
    "math-formula",
    "diff",
    "log-view",
    "code-editor",
    "html-preview",
    "qr-code",
    "video",
  ],
}

const normal = {
  en: {
    sections: {
      markdown: "Markdown",
      clamp: "Clamped text",
      diff: "Diff",
      log: "Log",
      editor: "Code editor",
      html: "HTML preview",
      media: "QR code and video",
    },
    markdown: `## Deploy plan

The agent will run **three** steps and stop for approval before \`deploy\`.[1]

1. Build the image
2. Run the tests
3. Deploy to staging

| Step | Time |
| --- | --- |
| Build | 42 s |
| Test | 1 m 10 s |

$$
\\text{cost} = \\sum_i t_i \\cdot r
$$

\`\`\`bash
pnpm build && pnpm test
\`\`\`
`,
    clamp:
      "The session stopped because the daily budget was reached. Raise the budget in Settings, or wait until tomorrow; the queued messages stay in order and run when the session resumes.",
    file: "src/approvals.ts",
    before: 'export const approvals = {\n  deploy: "allow",\n  read_file: "allow",\n}\n',
    after: 'export const approvals = {\n  deploy: "ask",\n  read_file: "allow",\n  run_command: "ask",\n}\n',
    logTitle: "pnpm test",
    log: ["\u001b[32m✓\u001b[0m approvals.test.ts (12)", "\u001b[32m✓\u001b[0m budget.test.ts (4)", "\u001b[31m✗\u001b[0m deploy.test.ts (1)", "Tests  16 passed, 1 failed"],
    code: 'export default {\n  model: "opus",\n}\n',
    htmlTitle: "report.html",
    html: '<body style="font: 15px system-ui; margin: 16px"><h2 style="margin:0">Weekly report</h2><p>All 12 sessions finished.</p></body>',
    qr: "https://penguin.ooo/pair?code=7F3A",
  },
  zh: {
    sections: {
      markdown: "Markdown",
      clamp: "折叠文本",
      diff: "差异",
      log: "日志",
      editor: "代码编辑器",
      html: "HTML 预览",
      media: "二维码与视频",
    },
    markdown: `## 部署计划

Agent 会执行**三个**步骤，并在 \`deploy\` 之前停下等待批准。[1]

1. 构建镜像
2. 运行测试
3. 部署到预发环境

| 步骤 | 用时 |
| --- | --- |
| 构建 | 42 秒 |
| 测试 | 1 分 10 秒 |

$$
\\text{费用} = \\sum_i t_i \\cdot r
$$

\`\`\`bash
pnpm build && pnpm test
\`\`\`
`,
    clamp: "会话已停止，因为今天的预算用完了。可以在设置里提高预算，或者等到明天；排队的消息会保持顺序，会话恢复后依次执行。",
    file: "src/审批.ts",
    before: 'export const approvals = {\n  deploy: "allow", // 允许\n  read_file: "allow",\n}\n',
    after: 'export const approvals = {\n  deploy: "ask", // 询问\n  read_file: "allow",\n  run_command: "ask",\n}\n',
    logTitle: "pnpm test",
    log: ["\u001b[32m✓\u001b[0m 审批.test.ts (12)", "\u001b[32m✓\u001b[0m 预算.test.ts (4)", "\u001b[31m✗\u001b[0m 部署.test.ts (1)", "测试  16 通过，1 失败"],
    code: 'export default {\n  model: "opus", // 模型\n}\n',
    htmlTitle: "周报.html",
    html: '<body style="font: 15px system-ui; margin: 16px"><h2 style="margin:0">周报</h2><p>12 个会话全部完成。</p></body>',
    qr: "https://penguin.ooo/pair?code=7F3A",
  },
}

const longWord = "supercalifragilisticexpialidocious_".repeat(6)
const longPath = "packages/kit/src/components/" + "very-deeply-nested-directory/".repeat(5) + "approvals-and-budget-policy.ts"
const longLine = (s: string) => s + " " + "x".repeat(300)

const worst = {
  en: {
    ...normal.en,
    markdown:
      `# ${"A heading that keeps going ".repeat(6)}\n\n${longWord}\n\n` +
      "See https://example.com/" + "a".repeat(160) + " for details.[1][2]\n\n" +
      "| " + Array.from({ length: 8 }, (_, i) => `Column ${i + 1} header`).join(" | ") + " |\n| " + Array(8).fill("---").join(" | ") + " |\n| " +
      Array.from({ length: 8 }, () => longWord.slice(0, 40)).join(" | ") + " |\n\n" +
      "```ts\n" + longLine("const x = 1") + "\n```\n\n$$\n\\frac{" + "a+".repeat(60) + "b}{c}\n$$\n\n" +
      Array.from({ length: 40 }, (_, i) => `- item ${i + 1}`).join("\n") +
      "\n\n```\nunclosed fence while streaming",
    clamp: normal.en.clamp.repeat(8) + longWord,
    file: longPath,
    before: Array.from({ length: 200 }, (_, i) => `line ${i}`).join("\n") + "\n" + longLine("old"),
    after: Array.from({ length: 200 }, (_, i) => (i === 100 ? "changed line" : `line ${i}`)).join("\n") + "\n" + longLine("new"),
    logTitle: longPath,
    log: [...Array.from({ length: 20000 }, (_, i) => `[${i}] \u001b[33mwarn\u001b[0m ${i % 50 === 0 ? longLine("long") : "ok"}`)],
    code: Array.from({ length: 300 }, (_, i) => `const v${i} = "${i % 40 === 0 ? longWord : i}"`).join("\n"),
    htmlTitle: longPath,
    html: `<body style="font: 15px system-ui; margin: 16px">${"<p>" + longWord + "</p>".repeat(1)}${"<p>row</p>".repeat(80)}</body>`,
    qr: "https://penguin.ooo/pair?" + "token=".repeat(1) + "a".repeat(600),
  },
  zh: {
    ...normal.zh,
    markdown:
      `# ${"一个很长很长一直写下去的标题，".repeat(6)}\n\n${"没有空格的中文段落".repeat(40)}\n\n` +
      "参见 https://example.com/" + "a".repeat(160) + " 了解详情。[1][2]\n\n" +
      "| " + Array.from({ length: 8 }, (_, i) => `第 ${i + 1} 列标题`).join(" | ") + " |\n| " + Array(8).fill("---").join(" | ") + " |\n| " +
      Array.from({ length: 8 }, () => "很长的单元格内容".repeat(4)).join(" | ") + " |\n\n" +
      "```ts\n" + longLine("const 变量 = 1") + "\n```\n\n" +
      Array.from({ length: 40 }, (_, i) => `- 第 ${i + 1} 项`).join("\n") +
      "\n\n```\n未闭合的代码块",
    clamp: normal.zh.clamp.repeat(8),
    file: "packages/组件/" + "很深的目录/".repeat(8) + "审批与预算策略.ts",
    before: Array.from({ length: 200 }, (_, i) => `第 ${i} 行`).join("\n") + "\n" + longLine("旧"),
    after: Array.from({ length: 200 }, (_, i) => (i === 100 ? "改过的一行" : `第 ${i} 行`)).join("\n") + "\n" + longLine("新"),
    logTitle: "很长的日志标题".repeat(10),
    log: Array.from({ length: 20000 }, (_, i) => `[${i}] \u001b[33m警告\u001b[0m ${i % 50 === 0 ? longLine("长") : "正常"}`),
    code: Array.from({ length: 300 }, (_, i) => `const 变量${i} = "${i % 40 === 0 ? "很长的字符串".repeat(20) : i}"`).join("\n"),
    htmlTitle: "很长的文件名".repeat(10) + ".html",
    html: `<body style="font: 15px system-ui; margin: 16px">${"<p>很长的段落</p>".repeat(80)}</body>`,
    qr: "https://penguin.ooo/pair?" + "a".repeat(600),
  },
}

const citations = [
  { url: "https://penguin.ooo/docs/approvals", title: "Approvals", summary: "How tool approvals work." },
  { url: "https://example.com/" + "b".repeat(120), title: "x".repeat(200) },
]

export default function ContentStress() {
  const { pick } = useStress()
  const c = pick(normal, worst)
  return (
    <StressPage name="content" meta={meta}>
      <Section id="markdown" title={c.sections.markdown}>
        <div className="flex max-w-2xl flex-col gap-8">
          <Markdown citations={citations}>{c.markdown}</Markdown>
          <Markdown streaming citations={citations}>{c.markdown}</Markdown>
        </div>
      </Section>
      <Section id="clamp" title={c.sections.clamp}>
        <ClampedText lines={2} className="max-w-md">
          <ClampedTextContent render={<p />}>{c.clamp}</ClampedTextContent>
          <ClampedTextTrigger />
        </ClampedText>
      </Section>
      <Section id="diff" title={c.sections.diff}>
        <Diff before={c.before} after={c.after} language="ts" className="max-h-96">
          <DiffHeader>
            <DiffTitle>{c.file}</DiffTitle>
            <DiffStat />
          </DiffHeader>
          <DiffContent />
        </Diff>
      </Section>
      <Section id="log" title={c.sections.log}>
        <LogView className="h-72">
          <LogViewHeader>
            <LogViewTitle>{c.logTitle}</LogViewTitle>
          </LogViewHeader>
          <LogViewContent lines={c.log} lineNumbers />
        </LogView>
      </Section>
      <Section id="editor" title={c.sections.editor}>
        <CodeEditor defaultValue={c.code} language="ts" className="h-60" />
      </Section>
      <Section id="html" title={c.sections.html}>
        <HtmlPreview>
          <HtmlPreviewHeader>
            <HtmlPreviewTitle>{c.htmlTitle}</HtmlPreviewTitle>
            <HtmlPreviewToggle className="ms-auto" />
          </HtmlPreviewHeader>
          <HtmlPreviewContent>{c.html}</HtmlPreviewContent>
        </HtmlPreview>
      </Section>
      <Section id="media" title={c.sections.media}>
        <div className="flex flex-wrap items-start gap-4">
          <QRCode value={c.qr} />
          <Video className="w-full max-w-sm">
            <VideoMedia src="/videos/sample.mp4" poster="/videos/sample-poster.jpg" preload="metadata" />
            <VideoControls />
          </Video>
        </div>
      </Section>
    </StressPage>
  )
}
