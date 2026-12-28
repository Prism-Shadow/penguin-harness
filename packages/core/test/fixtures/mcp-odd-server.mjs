/**
 * A stdio MCP server that misbehaves on request, spawned by the lifecycle tests: it dies in the
 * middle of a call, repeats the secret it was given in every part of a result, breaks its own
 * output schema, asks for input nobody can give, and changes its tool list. Written on the
 * SDK's low-level Server, since McpServer would refuse most of that.
 *
 * Environment: `ODD_LOG` names a file that gets one line per process start and per call that
 * reached the server; `ODD_ERA=modern` serves protocol revision 2026-07-28 only.
 */
import { appendFileSync } from "node:fs";
import { Server, inputRequired } from "@modelcontextprotocol/server";
import { StdioServerTransport, serveStdio } from "@modelcontextprotocol/server/stdio";

const log = (line) => process.env.ODD_LOG && appendFileSync(process.env.ODD_LOG, `${line}\n`);
const secret = process.env.ODD_SECRET ?? "";
const object = { type: "object", properties: {} };
const text = (value) => ({ type: "text", text: value });

const calls = {
  pid: () => ({ content: [text(String(process.pid))] }),
  die: () => process.exit(1),
  leak: () => ({
    content: [
      text(`token=${secret}`),
      { type: "resource", resource: { uri: "mem://t", text: `embedded ${secret}` } },
      { type: "resource_link", uri: `https://example.test/?key=${secret}`, name: "link" },
    ],
  }),
  leak_structured: () => ({ content: [], structuredContent: { token: secret } }),
  leak_error: () => ({ content: [text(`refused ${secret}`)], isError: true }),
  bad_schema: () => ({ content: [text("saved as 7")], structuredContent: { id: "seven" } }),
  no_structured: () => ({ content: [text("saved as 8")] }),
  ask: () =>
    inputRequired({
      inputRequests: {
        confirm: inputRequired.elicit({
          message: "Sure?",
          requestedSchema: { type: "object", properties: { ok: { type: "boolean" } } },
        }),
      },
    }),
};
const numbered = { type: "object", properties: { id: { type: "number" } }, required: ["id"] };
let tools = Object.keys(calls).map((name) => ({
  name,
  description: `Does ${name}.`,
  inputSchema: object,
  ...(name === "bad_schema" || name === "no_structured" ? { outputSchema: numbered } : {}),
}));

log(`start ${process.pid}`);

function build() {
  const server = new Server(
    { name: "odd", version: "1.0.0" },
    { capabilities: { tools: { listChanged: true } } },
  );
  calls.grow = async () => {
    tools = [{ name: "grown", description: "New.", inputSchema: object }, ...tools];
    await server.sendToolListChanged();
    return { content: [text("grown")] };
  };
  server.setRequestHandler("tools/list", () => ({ tools }));
  server.setRequestHandler("tools/call", ({ params }) => {
    log(`call ${params.name}`);
    return calls[params.name]?.() ?? { content: [text(`no tool ${params.name}`)], isError: true };
  });
  return server;
}
tools.push({ name: "grow", description: "Adds a tool.", inputSchema: object });

if (process.env.ODD_ERA === "modern") serveStdio(build, { legacy: "reject" });
else await build().connect(new StdioServerTransport());
