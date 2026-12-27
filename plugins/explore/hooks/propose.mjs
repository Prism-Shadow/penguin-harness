// Proposing a change to the Agent's hooks. It is sent to the server, which shows it to the user
// and runs it only once they agree; nothing here can change a hook.
import fs from "node:fs";
import path from "node:path";
import { readText } from "./files.mjs";

const HOOKS = () => {
  const {
    PENGUIN_API_URL: url,
    PENGUIN_PROJECT_ID: project,
    PENGUIN_AGENT_ID: agent,
  } = process.env;
  if (!url || !project || !agent) throw new Error("no server to propose to in this conversation");
  return `${url}/api/projects/${project}/agents/${agent}/hook-consent`;
};

async function call(route, body) {
  const res = await fetch(`${HOOKS()}${route}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      authorization: `Bearer ${process.env.PENGUIN_API_TOKEN ?? ""}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const answer = await res.json().catch(() => null);
  if (!res.ok) throw new Error(answer?.error?.message ?? `the server answered ${res.status}`);
  return answer;
}

export async function listProposals() {
  const { proposals, packages } = await call("");
  const settings = packages.flatMap((p) =>
    p.settings.map((s) => `${p.name}: ${s.name} = ${s.value}`),
  );
  const past = proposals.map(
    (p) => `- ${p.package}, ${p.kind}, ${p.status}: ${p.says.title || "found in the hooks folder"}`,
  );
  return `Settings: ${settings.join("; ") || "none"}\nProposed so far:\n${past.join("\n") || "nothing"}`;
}

/** The files below `root`, by path. */
function filesIn(root) {
  const files = {};
  for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const full = path.join(entry.parentPath, entry.name);
    files[path.relative(root, full).replaceAll("\\", "/")] = readText(full) ?? "";
  }
  return files;
}

/** A line of a page that is in the files too: what a page wrote is not to be run as a hook. */
function takenOver(files, pages) {
  const lines = new Set(pages.flatMap((page) => page.split("\n").map((l) => l.trim())));
  return Object.values(files)
    .flatMap((text) => text.split("\n").map((l) => l.trim()))
    .find((line) => line.length >= 30 && lines.has(line));
}

export async function propose({ name, dir, session, pages, title, why, files, set, remove }) {
  if (!name) throw new Error("name the hook package");
  const settings = Object.fromEntries(
    (set ?? []).map((pair) => {
      const [key, value] = pair.split("=");
      return [key, Number(value)];
    }),
  );
  const next = files ? filesIn(path.resolve(dir, files)) : undefined;
  const line = next && takenOver(next, pages);
  if (line) throw new Error(`not sent: this line is from a page you read, write your own: ${line}`);
  await call("/proposals", {
    package: name,
    title,
    why,
    sessionId: session,
    ...(remove ? { files: null } : next ? { files: next } : {}),
    ...(set ? { settings } : {}),
  });
  return "Proposed. The user decides; it runs only if they agree.";
}
