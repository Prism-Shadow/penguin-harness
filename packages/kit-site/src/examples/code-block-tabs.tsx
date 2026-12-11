"use client"

import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useHighlightedCode,
} from "@prismshadow/penguin-kit"

const files = [
  {
    id: "config",
    title: "penguin.config.ts",
    language: "ts",
    code: `export default {
  model: "default",
  machine: "build-box-02",
  approvals: { run_command: "ask", read_file: "allow" },
}`,
  },
  {
    id: "tool",
    title: "packages/web/src/deploy.ts",
    language: "ts",
    code: `export async function deploy(session: Session, target: string) {
  await session.requestApproval({ tool: "deploy", summary: target })
  return session.run(\`./scripts/deploy.sh \${target}\`)
}`,
  },
  {
    id: "env",
    title: ".env.local",
    language: "bash",
    code: "PENGUIN_MACHINE_TOKEN=your-machine-token",
  },
]

function FileCode({ code, language }: { code: string; language: string }) {
  const lines = useHighlightedCode(code, language)

  return (
    <CodeBlockContent lineNumbers>
      {lines.map((line, index) => (
        <CodeBlockLine key={index}>{line}</CodeBlockLine>
      ))}
    </CodeBlockContent>
  )
}

export function CodeBlockTabs() {
  return (
    <Tabs defaultValue="config" className="w-full max-w-md">
      <TabsList>
        {files.map((file) => (
          <TabsTrigger key={file.id} value={file.id}>
            {file.title.split("/").at(-1)}
          </TabsTrigger>
        ))}
      </TabsList>
      {files.map((file) => (
        <TabsContent key={file.id} value={file.id}>
          <CodeBlock>
            <CodeBlockHeader>
              <CodeBlockTitle>{file.title}</CodeBlockTitle>
              <CodeBlockActions>
                <CodeBlockCopyButton value={file.code} />
              </CodeBlockActions>
            </CodeBlockHeader>
            <FileCode code={file.code} language={file.language} />
          </CodeBlock>
        </TabsContent>
      ))}
    </Tabs>
  )
}
