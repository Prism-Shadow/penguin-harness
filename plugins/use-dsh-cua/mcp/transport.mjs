import { createInterface } from "node:readline";

const tools = new Set(["cua_get_api_reference", "cua_run_code", "cua_reset"]);

function send(stream, message) {
  stream.write(JSON.stringify(message) + "\n");
}

function reject(stream, id, code, message) {
  send(stream, { jsonrpc: "2.0", id, error: { code, message } });
}

/**
 * Relay one MCP stdio connection. DSH owns tool schemas, state, images and the program sandbox.
 * Consent is the one local conversation: never forward a question to the Agent, and never let
 * the Agent send a response on a server-initiated request ID.
 */
export async function bridge({ child, promptDecision, input, output, signal }) {
  const pending = new Map();
  let prompt;
  const stopped = Promise.withResolvers();
  const closed = Promise.withResolvers();
  const host = createInterface({ input });
  const dsh = createInterface({ input: child.stdout });
  let stopping = false;

  function cancelPrompt() {
    prompt?.controller.abort();
    prompt = undefined;
  }

  function stop(reason) {
    if (stopping) return;
    stopping = true;
    cancelPrompt();
    host.close();
    dsh.close();
    child.stdin.end();
    stopped.resolve(reason);
  }

  function fromHost(message) {
    const { method, params, id } = message;
    if (method === undefined || "result" in message || "error" in message) return;
    if (method === "notifications/cancelled") {
      if (prompt && prompt.owner === params.requestId) cancelPrompt();
      pending.delete(params.requestId);
    } else if (method !== "notifications/initialized") {
      if (id == null || pending.has(id)) return;
      if (method === "initialize") {
        params.capabilities = { elicitation: { form: {} } };
      } else if (method === "tools/call") {
        if (!tools.has(params?.name)) return reject(output, id, -32602, "Unknown DSH tool.");
      } else if (method !== "tools/list" && method !== "ping") {
        return reject(output, id, -32601, "Unsupported DSH request.");
      }
      pending.set(id, method === "tools/call" ? params.name : method);
    }
    send(child.stdin, message);
  }

  async function consent({ id, params }, owner) {
    const controller = new AbortController();
    prompt = { id, owner, controller };
    let result = { action: "cancel" };
    try {
      result = await promptDecision(params, controller.signal);
    } catch {
      // An unavailable or dismissed native prompt cannot grant access.
    }
    if (controller.signal.aborted) return;
    prompt = undefined;
    send(child.stdin, { jsonrpc: "2.0", id, result });
  }

  function fromDsh(message) {
    const { method, params, id, result } = message;
    if (method === "notifications/cancelled") {
      if (prompt && prompt.id === params.requestId) cancelPrompt();
      return;
    }
    if (method === "elicitation/create" && id != null) {
      // DSH runs programs in arrival order. Cancelling a queued program must not
      // dismiss the question for the one currently using the desktop.
      const active = [...pending].find(([, method]) => method === "cua_run_code");
      if (!active || prompt) {
        return send(child.stdin, { jsonrpc: "2.0", id, result: { action: "cancel" } });
      }
      void consent(message, active[0]);
      return;
    }
    if (method !== undefined && id != null) {
      if (method === "ping") return send(child.stdin, { jsonrpc: "2.0", id, result: {} });
      return reject(child.stdin, id, -32601, "Unsupported client request.");
    }
    if (method === undefined) {
      const request = pending.get(id);
      if (!request) return;
      pending.delete(id);
      if (prompt && prompt.owner === id) cancelPrompt();
      if (request === "tools/list" && result) {
        result.tools = result.tools.filter((tool) => tools.has(tool.name));
        if (!result.tools.some((tool) => tool.name === "cua_run_code")) {
          return reject(
            output,
            id,
            -32000,
            "DSH did not expose cua_run_code. Check the native Computer Use helper and desktop permissions.",
          );
        }
      }
    }
    send(output, message);
  }

  function relay(lines, receive) {
    lines.on("line", (line) => {
      if (stopping || !line.trim()) return;
      try {
        const message = JSON.parse(line);
        if (message.jsonrpc !== "2.0") throw new Error();
        receive(message);
      } catch {
        stop("Invalid MCP message on the DSH connection.");
      }
    });
    lines.on("error", () => stop("DSH input stream failed."));
  }

  relay(host, fromHost);
  relay(dsh, fromDsh);
  // DSH may print private program output to stderr. Drain it without putting it in the Trace.
  child.stderr.resume();
  child.stderr.on("error", () => stop("DSH stderr stream failed."));
  child.stdin.on("error", () => stop("DSH input stream closed."));
  output.on("error", () => stop());
  child.once("error", () => stop("Could not start dsh. Check the DeepSeek Harness installation."));
  child.once("close", () => {
    closed.resolve();
    stop("DSH exited unexpectedly. Check the cua-mcp profile.");
  });
  host.once("close", () => stop());
  dsh.once("close", () => stop("DSH closed its output. Check the cua-mcp profile."));
  signal.addEventListener("abort", () => stop(), { once: true });
  if (signal.aborted) stop();

  const error = await stopped.promise;
  // DSH disposes the Agent on stdin EOF. Reap an unresponsive profile even on host shutdown.
  const kill = setTimeout(() => {
    child.kill("SIGKILL");
    child.stdin.destroy();
    child.stdout.destroy();
    child.stderr.destroy();
  }, 1500);
  await closed.promise;
  clearTimeout(kill);
  if (error) throw new Error(error);
}
