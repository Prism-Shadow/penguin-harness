#!/usr/bin/env node
// Asks an app's handler as its page does, one request after the other, and prints each answer:
//   node call.mjs <agent_id> <workbench_id> GET records POST records '{"name":""}'
// It finds the server, the address and the sign-in by itself and prints none of them.
const [agentId, workbenchId, ...rest] = process.argv.slice(2);
const {
  PENGUIN_API_URL: base,
  PENGUIN_API_TOKEN: token,
  PENGUIN_PROJECT_ID: project,
} = process.env;
const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
if (!base || !token || !project || !workbenchId || !METHODS.has(rest[0]) || !rest[1]) {
  console.error(
    "Usage: node call.mjs <agent_id> <workbench_id> <METHOD> <path> [<json>] [<METHOD> <path> [<json>] …], inside a PenguinHarness Session. <path> is what the page writes after ../api/, such as records?month=12.",
  );
  process.exit(2);
}
const { default: http } = await import(base.startsWith("https:") ? "node:https" : "node:http");
const root = `/api/projects/${encodeURIComponent(project)}/agents/${encodeURIComponent(agentId)}/workbenches/${encodeURIComponent(workbenchId)}/api/`;
const LONGEST = 1500;

/** Straight to the server of this Session: a proxy of the shell must not take the request. */
const ask = (method, route, body) =>
  new Promise((resolve, reject) => {
    const request = http.request(
      new URL(root + route.replace(/^(\.\.)?\/*(api\/)?/, ""), base),
      {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        timeout: 60_000,
      },
      (response) => {
        const parts = [];
        response.on("data", (part) => parts.push(part));
        response.on("end", () =>
          resolve({ status: response.statusCode, text: Buffer.concat(parts).toString("utf8") }),
        );
        response.on("error", reject);
      },
    );
    request.on("timeout", () => request.destroy(new Error("no answer in 60 seconds")));
    request.on("error", reject);
    request.end(body);
  });

let failed = false;
while (rest.length > 0) {
  const [method, route] = rest.splice(0, 2);
  if (!METHODS.has(method) || !route) {
    console.error(`${method} is no method. Put the JSON of a request right after its path.`);
    process.exit(2);
  }
  const body = rest.length > 0 && !METHODS.has(rest[0]) ? rest.shift() : undefined;
  try {
    const { status, text } = await ask(method, route, body);
    console.log(
      `${method} ${route} → ${status} ${text.length > LONGEST ? `${text.slice(0, LONGEST)}… (${text.length} characters)` : text}`,
    );
    if (status >= 500) failed = true;
  } catch (e) {
    console.log(`${method} ${route} → no answer: ${e.message.replaceAll(token, "[redacted]")}`);
    failed = true;
  }
}
process.exitCode = failed ? 1 : 0;
