/**
 * The same checkout as a server: `packages/server/dist` in a process of its own on the lab's data
 * root, driven over HTTP and read through its event stream, the way the Web App and the CLI do.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { scriptPrompt } from "./scripted-model.mjs";

const SESSIONS = "/api/projects/default_project/agents/default_agent/sessions";

/** Clock ticks a second in /proc/<pid>/stat: 100 on every Linux this runs on. */
const TICKS = 100;

/** Starts the lab's server and waits until it answers. */
export async function openServer(lab) {
  const portFile = path.join(lab.root, "..", "port");
  const child = spawn(process.execPath, [path.join(lab.tree, "packages/server/dist/index.js")], {
    env: { ...process.env, PENGUIN_HOME: lab.root, PORT: "0", PENGUIN_PORT_FILE: portFile },
    stdio: ["ignore", "ignore", "inherit"],
  });
  // However this process ends, the server does not outlive it.
  process.on("exit", () => child.kill("SIGKILL"));
  let port = "";
  for (let i = 0; port === "" && child.exitCode === null && i < 600; i++) {
    await sleep(100);
    port = await fs.readFile(portFile, "utf8").then(
      (text) => text.trim(),
      () => "",
    );
  }
  const token = (await fs.readFile(path.join(lab.root, "api-token"), "utf8")).trim();
  // Not 127.0.0.1: that name serves workspace previews, never the API.
  const base = `http://localhost:${port}`;
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const post = async (url, body) => {
    const answer = await fetch(base + url, { method: "POST", headers, body: JSON.stringify(body) });
    if (!answer.ok) throw new Error(`POST ${url}: ${answer.status} ${await answer.text()}`);
    return answer.json();
  };

  return {
    async createSession() {
      const { session } = await post(SESSIONS, {
        workspace: lab.workspaceDir,
        approvalMode: "allow-all",
        client: "cli",
      });
      return session.sessionId;
    },
    startTask: (sessionId, steps) =>
      post(`/api/sessions/${sessionId}/tasks`, {
        input: [{ type: "text", text: scriptPrompt(steps) }],
      }),
    /**
     * Follows a Session's stream; `onFrame` sees each frame's event name and data, as text. The
     * promise settles when `onFrame` answers true.
     */
    async follow(sessionId, onFrame, onOpen = () => {}) {
      const answer = await fetch(`${base}/api/sessions/${sessionId}/stream`, { headers });
      onOpen();
      const decoder = new TextDecoder();
      let rest = "";
      for await (const bytes of answer.body) {
        rest += decoder.decode(bytes, { stream: true });
        const frames = rest.split("\n\n");
        rest = frames.pop();
        for (const frame of frames) {
          const event = frame.match(/^event: ?(.*)$/m)?.[1] ?? "record";
          // Leaving the loop closes the stream.
          if (onFrame(event, frame)) return;
        }
      }
    },
    /** The server process's CPU time so far, in ms. */
    async cpu() {
      const stat = await fs.readFile(`/proc/${child.pid}/stat`, "utf8");
      const [user, system] = stat
        .slice(stat.lastIndexOf(")") + 2)
        .split(" ")
        .slice(11, 13);
      return ((Number(user) + Number(system)) * 1000) / TICKS;
    },
    async memoryMb() {
      const status = await fs.readFile(`/proc/${child.pid}/status`, "utf8");
      return Number(status.match(/^VmRSS:\s+(\d+)/m)[1]) / 1024;
    },
    async close() {
      const gone = new Promise((resolve) => child.on("exit", resolve));
      child.kill("SIGTERM");
      await Promise.race([gone, sleep(5000).then(() => child.kill("SIGKILL"))]);
    },
  };
}
