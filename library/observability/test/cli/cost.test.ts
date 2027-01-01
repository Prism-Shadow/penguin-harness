/**
 * penguin cost displays the usage response in two forms:
 * - In a summary, a charge below a tenth of a cent reads <$0.001 and a partially priced total
 *   keeps its +.
 * - In a grouped table, tiny charges stay legible alongside zero, regular, and unpriced rows,
 *   with at most three decimals.
 * - Given --days, day resolution is delegated to the server, same-zone bare runs stay quiet, and
 *   flag conflicts or servers that ignore days fail cleanly without writing partial JSON.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import type { UsageResponse } from "../../src/observability.js";
import { registerCostCommand } from "../../src/cli/cost.js";
import type { CostMessages } from "../../src/cli/cost.js";
import { costEn } from "../../src/cli/cost.messages.js";
import { jsonResponse, stubFetch } from "../helpers/fetch.js";

/**
 * The English bundle these tests hand the command: the cost group is the real English one
 * (it is what the assertions read); everything beside it is a placeholder the rendering
 * paths never open — `--server http://localhost` is a loopback explicit URL, which the
 * connection resolver answers without a word of the client group.
 */
const en: CostMessages = {
  ...costEn,
  language: "en",
  common: { projectId: "project id", agentId: "agent id", json: "json", server: "server" },
  error: (message) => `[error] ${message}`,
  client: {
    invalidServerUrl: (value) => `invalid server url: ${value}`,
    remoteNeedsToken: (url) => `remote server needs a token: ${url}`,
    noServer: () => "no server running",
    autoStartUnavailable: () => "auto-start unavailable",
    autoStartFailed: (logPath) => `auto-start failed, see ${logPath}`,
    autoStarted: (url, logPath) => `auto-started ${url}, log at ${logPath}`,
    serverStarting: (url) => `waiting for ${url} to start`,
    noToken: (url, tokenPath) => `no token for ${url}, see ${tokenPath}`,
    authFailed: (url) => `authentication failed for ${url}`,
    httpError: (status, code, message) => `http error ${status} ${code} ${message}`,
    noDefaultModel: () => "no default model",
    modelCredentialMissing: () => "no api key",
    sessionNotFound: (ref, projectId) => `no session ${ref} in ${projectId}`,
    sessionAmbiguous: (ref, candidates) => `session ${ref} is ambiguous: ${candidates.join(", ")}`,
    streamLost: (detail) => `stream lost: ${detail}`,
    streamResynced: () => "stream resynced",
    timeoutInvalid: (value) => `invalid timeout: ${value}`,
    stillRunning: (shortId) => `still running: ${shortId}`,
    callerDefaultsFailed: (sessionId) => `caller defaults failed: ${sessionId}`,
    latestSession: (sessionId) => `latest session: ${sessionId}`,
    noSessionsYet: (agentId, projectId) => `no sessions yet for ${agentId} in ${projectId}`,
  },
};

function bucket(overrides: Partial<UsageResponse["summary"]["today"]> = {}) {
  return {
    cacheRead: 0,
    cacheWrite: 0,
    output: 0,
    total: 100,
    requests: 1,
    toolRequests: 0,
    toolCost: null,
    cost: 0,
    hasUncosted: false,
    ...overrides,
  };
}

const usagePayload: UsageResponse = {
  summary: {
    today: bucket({ cost: 0.0000123 }),
    last7d: bucket({ cost: 0.00045678, hasUncosted: true }),
    total: bucket({ cost: 0.001 }),
  },
  groupBy: "model",
  groups: [
    { key: "m-tiny", ...bucket({ total: 10, cost: 0.00000005 }) },
    { key: "m-zero", ...bucket({ total: 0, requests: 0 }) },
    { key: "m-zero-uncosted", ...bucket({ total: 50, hasUncosted: true }) },
    { key: "m-regular", ...bucket({ total: 2048, requests: 4, cost: 1.25 }) },
    { key: "m-unpriced", ...bucket({ total: 500, requests: 2, cost: null, hasUncosted: true }) },
  ],
  granularity: "day",
  series: [],
  byAgentSeries: [],
  byModelSeries: [],
  agentIds: [],
  models: [],
  tools: [],
  errors: { total: 0, unexpected: 0, topCode: null, recent: [], rows: 0 },
};
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function runCost(
  args: string[],
  payload: UsageResponse = usagePayload,
  onQuery?: (q: URLSearchParams) => void,
): Promise<{ stdout: string; stderr: string; code: number }> {
  vi.stubEnv("PENGUIN_API_TOKEN", "test-token");
  stubFetch(({ url, method }) => {
    const parsed = new URL(url);
    if (method !== "GET" || parsed.pathname !== "/api/projects/test/usage") {
      throw new Error(`Unexpected request: ${method} ${url}`);
    }
    onQuery?.(parsed.searchParams);
    return jsonResponse(payload);
  });
  const previousExitCode = process.exitCode;
  process.exitCode = undefined;
  let stdout = "";
  let stderr = "";
  const outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  const errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  try {
    const root = new Command().exitOverride();
    const costCmd = root.command("cost");
    registerCostCommand(costCmd, en);
    await root.parseAsync(
      ["cost", ...args, "--server", "http://localhost", "--project-id", "test"],
      { from: "user" },
    );
    return { stdout, stderr, code: Number(process.exitCode ?? 0) };
  } finally {
    process.exitCode = previousExitCode;
    outSpy.mockRestore();
    errSpy.mockRestore();
  }
}

describe("penguin cost formatting", () => {
  it("shows a sub-tenth-cent non-zero cost as <$0.001 in the summary card, never as zero", async () => {
    const res = await runCost([]);
    expect(res.code).toBe(0);
    expect(res.stderr).toBe("");
    expect(res.stdout).toMatch(/today\s+100\s+1\s+<\$0\.001\s/);
    expect(res.stdout).not.toMatch(/\$0(?![.\d])/);
    expect(res.stdout).toMatch(/last 7 days\s+100\s+1\s+<\$0\.001\+/);
    expect(res.stdout).toMatch(/total\s+100\s+1\s+\$0\.001\s/);
  });

  it("keeps a tiny charge legible beside zero, regular, and unpriced rows, at most three decimals", async () => {
    const res = await runCost(["--by", "model"]);
    expect(res.code).toBe(0);
    expect(res.stderr).toBe("");
    expect(res.stdout).toMatch(/m-tiny\s+10\s+1\s+<\$0\.001\s/);
    expect(res.stdout).toMatch(/m-zero\s+0\s+0\s+\$0\s/);
    expect(res.stdout).toMatch(/m-zero-uncosted\s+50\s+1\s+\$0\+/);
    expect(res.stdout).toMatch(/m-regular\s+2k\s+4\s+\$1\.25\s/);
    expect(res.stdout).toMatch(/m-unpriced\s+500\s+2\s+-/);
    expect(res.stdout).not.toMatch(/\$\d+\.\d{4}/);
  });

  it("delegates --days to the server, hides same-zone noise on bare runs, and rejects old servers or flag conflicts", async () => {
    const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const bareSameZone = await runCost([], { ...usagePayload, serverTimeZone: localTz });
    expect(bareSameZone.stdout).not.toContain("Server time zone:");

    let daysParam: string | null = null;
    const withDays = await runCost(
      ["--days", "1"],
      {
        ...usagePayload,
        serverTimeZone: "Pacific/Kiritimati",
        from: "2026-12-26",
        to: "2026-12-26",
      },
      (q) => {
        daysParam = q.get("days");
      },
    );
    expect(withDays.code).toBe(0);
    expect(daysParam).toBe("1");
    expect(withDays.stdout).toContain(
      "Server time zone: Pacific/Kiritimati (2026-12-26..2026-12-26)",
    );

    const conflict = await runCost(["--days", "1", "--from", "2026-12-25", "--to", "2026-12-26"]);
    expect(conflict.code).toBe(1);
    const oldServer = await runCost(["--days", "1", "--json"], usagePayload);
    expect(oldServer.code).toBe(1);
    expect(oldServer.stdout).toBe("");
  });
});
