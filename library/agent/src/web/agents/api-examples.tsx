/** How to call an Agent's API: curl and the SDK, and what to paste to an Agent that writes the caller. */
import {
  Button,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockLine,
  CopyButton,
  InsetGroup,
  InsetGroupLabel,
  useHighlightedCode,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import { S } from "@prismshadow/penguin-web/internal";
export const AGENT_API_DOCS_URL = "https://penguin.ooo/docs/agent-api";

/** The public API's root on the server this page was served from. */
export function agentApiBaseUrl(origin: string): string {
  return `${origin}/api/amsp/v1`;
}

/** How the API names an Agent: the Project and the Agent, qualified. */
export function agentApiRef(projectId: string, agentId: string): string {
  return `${projectId}/${agentId}`;
}

/** A curl call and an SDK call against this Agent, with the key left as an environment variable. */
export function agentApiExamples(baseUrl: string, agentRef: string): { curl: string; sdk: string } {
  const curl = [
    `curl -N ${baseUrl}/agents/${agentRef}/runs \\`,
    `  -H "Authorization: Bearer $PENGUIN_AGENT_KEY" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{"input":"Hello"}'`,
  ].join("\n");
  const sdk = [
    `import { AgentClient } from "@prismshadow/amsp";`,
    ``,
    `const client = new AgentClient({`,
    `  baseUrl: "${baseUrl}",`,
    `  agent: "${agentRef}",`,
    `  apiKey: process.env.PENGUIN_AGENT_KEY,`,
    `});`,
    ``,
    `// The Session's records as they stream; run() returns the result alone.`,
    `const run = client.stream({ input: "Hello" });`,
    `for await (const record of run) {`,
    `  const p = record.payload;`,
    `  if ("type" in p && p.type === "partial_text") process.stdout.write(p.text);`,
    `}`,
    `const { text, sessionId } = await run.result();`,
  ].join("\n");
  return { curl, sdk };
}

/** One example, highlighted, with a copy button; the tab over it names its language. */
function ExampleCode({ code, language }: { code: string; language: string }) {
  const lines = useHighlightedCode(code, language);
  return (
    <CodeBlock data-language={language}>
      <CodeBlockActions>
        <CodeBlockCopyButton value={code} />
      </CodeBlockActions>
      <CodeBlockContent>
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

/** The code is boxes of its own: no card around them. */
export function ApiExamples({ baseUrl, agentRef }: { baseUrl: string; agentRef: string }) {
  const examples = agentApiExamples(baseUrl, agentRef);
  return (
    <InsetGroup>
      <InsetGroupLabel>{S.agent.apiExamples}</InsetGroupLabel>
      <div className="flex flex-col gap-3">
        <Tabs defaultValue="bash">
          <TabsList>
            <TabsTrigger value="bash">bash</TabsTrigger>
            <TabsTrigger value="typescript">TypeScript</TabsTrigger>
          </TabsList>
          <TabsContent value="bash">
            <ExampleCode language="bash" code={examples.curl} />
          </TabsContent>
          <TabsContent value="typescript">
            <ExampleCode language="typescript" code={examples.sdk} />
          </TabsContent>
        </Tabs>
        <div className="flex flex-wrap gap-2">
          <CopyButton
            variant="outline"
            size="sm"
            value={() => S.agent.apiAgentPrompt(AGENT_API_DOCS_URL, baseUrl, agentRef)}
          >
            {S.agent.apiCopyAgentPrompt}
          </CopyButton>
          <Button
            variant="ghost"
            size="sm"
            nativeButton={false}
            render={<a href={AGENT_API_DOCS_URL} target="_blank" rel="noopener noreferrer" />}
          >
            {S.agent.apiReadDocs}
          </Button>
        </div>
      </div>
    </InsetGroup>
  );
}
