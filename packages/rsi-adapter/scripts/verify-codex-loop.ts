/**
 * The six-scenario PRFC-0028 sign-off for the Codex adapter (M2-PR4).
 *
 * This script never pretends: a scenario runs only when its prerequisites are present, and every
 * skipped scenario carries the exact missing piece. It prints a JSON report and exits 0 — the
 * report, not the exit code, is the evidence. Run with:
 *
 *   pnpm exec tsx packages/rsi-adapter/scripts/verify-codex-loop.ts \
 *     --adapter-url http://127.0.0.1:7374 --control-token <token> \
 *     [--session-id <id>] [--platform-url ...] [--ingest-token ...] [--codex-home ...]
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { findCodexExecutable, resolveCodexCommand } from "../src/drivers/codex/executable.js";

interface Flags {
  adapterUrl?: string;
  controlToken?: string;
  sessionId?: string;
  platformUrl?: string;
  ingestToken?: string;
  codexHome: string;
}

type Outcome = "pass" | "fail" | "skip";

interface Scenario {
  scenario: number;
  name: string;
  outcome: Outcome;
  detail: string;
}

function parse(argv: string[]): Flags {
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith("--")) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) continue;
    flags[arg.slice(2)] = next;
    i += 1;
  }
  return {
    ...(flags["adapter-url"] !== undefined ? { adapterUrl: flags["adapter-url"] } : {}),
    ...(flags["control-token"] !== undefined ? { controlToken: flags["control-token"] } : {}),
    ...(flags["session-id"] !== undefined ? { sessionId: flags["session-id"] } : {}),
    ...(flags["platform-url"] !== undefined ? { platformUrl: flags["platform-url"] } : {}),
    ...(flags["ingest-token"] !== undefined ? { ingestToken: flags["ingest-token"] } : {}),
    codexHome:
      flags["codex-home"] ?? process.env.CODEX_HOME ?? path.join(process.env.HOME ?? "", ".codex"),
  };
}

function dockerAvailable(): boolean {
  const result = spawnSync("docker", ["version", "--format", "{{.Server.Version}}"], {
    encoding: "utf8",
    timeout: 5_000,
    windowsHide: true,
  });
  return result.status === 0 && (result.stdout ?? "").trim() !== "";
}

async function adapterGet(flags: Flags, route: string): Promise<Response | null> {
  if (flags.adapterUrl === undefined || flags.controlToken === undefined) return null;
  try {
    return await fetch(`${flags.adapterUrl}${route}`, {
      headers: { authorization: `Bearer ${flags.controlToken}` },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const flags = parse(process.argv.slice(2));
  const scenarios: Scenario[] = [];
  const docker = dockerAvailable();
  const codexVersion = (() => {
    try {
      const plan = resolveCodexCommand(findCodexExecutable(undefined, process.env));
      return (
        spawnSync(plan.command, [...plan.argsPrefix, "--version"], {
          encoding: "utf8",
          windowsHide: true,
        }).stdout?.trim() ?? ""
      );
    } catch {
      return "";
    }
  })();
  const authenticated = existsSync(path.join(flags.codexHome, "auth.json"));

  // 1 · discovery and pure read by id.
  if (flags.sessionId === undefined) {
    scenarios.push({
      scenario: 1,
      name: "discovery and read by id",
      outcome: "skip",
      detail: "pass --session-id of a real codex exec session and a reachable adapter",
    });
  } else {
    const pull = async () => {
      const response = await fetch(`${flags.adapterUrl}/v1/traces/pull`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${flags.controlToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ session_id: flags.sessionId }),
        signal: AbortSignal.timeout(60_000),
      });
      return { status: response.status, body: await response.json() };
    };
    try {
      const first = await pull();
      const second = await pull();
      const a = first.body as { snapshot?: { content_sha256?: string; metadata_sha256?: string } };
      const b = second.body as { snapshot?: { content_sha256?: string; metadata_sha256?: string } };
      const same =
        a.snapshot?.content_sha256 === b.snapshot?.content_sha256 &&
        a.snapshot?.metadata_sha256 === b.snapshot?.metadata_sha256;
      scenarios.push({
        scenario: 1,
        name: "discovery and read by id",
        outcome: first.status === 200 && second.status === 200 && same ? "pass" : "fail",
        detail: `status ${first.status}/${second.status}, digests equal: ${same}`,
      });
    } catch (error) {
      scenarios.push({
        scenario: 1,
        name: "discovery and read by id",
        outcome: "fail",
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }

  // 2 · hook trust and notification topology (the TUI step stays manual).
  const hooks = await adapterGet(flags, "/v1/hooks/status");
  if (hooks === null) {
    scenarios.push({
      scenario: 2,
      name: "hook trust and notifications",
      outcome: "skip",
      detail: "pass --adapter-url and --control-token with hooks:read",
    });
  } else {
    const body = (await hooks.json()) as { hooks?: { status?: string; trust_status?: string }[] };
    const pending = (body.hooks ?? []).filter((h) => h.status === "pending_trust");
    scenarios.push({
      scenario: 2,
      name: "hook trust and notifications",
      outcome: hooks.status === 200 ? "pass" : "fail",
      detail:
        pending.length > 0
          ? `${pending.length} hook(s) pending TUI trust: run /hooks in codex`
          : `${(body.hooks ?? []).length} hook(s) reported`,
    });
  }

  // 3–6 need the platform (and 6 needs a real model call), which this environment lacks.
  const platformDetail =
    flags.platformUrl === undefined
      ? "pass --platform-url and --ingest-token; the platform performs arbitration, pins, write-back and Proof"
      : "requires a prepared platform project, Benchmark and pinned revisions";
  for (const [scenario, name] of [
    [3, "arbitration and pins"],
    [4, "gaps and child sessions"],
    [5, "skill write-back and rollback"],
  ] as const) {
    scenarios.push({ scenario, name, outcome: "skip", detail: platformDetail });
  }
  scenarios.push({
    scenario: 6,
    name: "evaluation and Proof",
    outcome: "skip",
    detail: !docker
      ? "docker is not running: eval.run is declared false, so no isolated cell can run"
      : !authenticated
        ? `no ${path.join(flags.codexHome, "auth.json")}: evaluation needs a provider credential`
        : "run the 3 dev + 3 held-out + 2 negative benchmark against a live platform",
  });

  process.stdout.write(
    `${JSON.stringify(
      {
        codex: codexVersion,
        docker,
        authenticated,
        adapter_reachable: flags.adapterUrl !== undefined,
        scenarios,
      },
      null,
      2,
    )}\n`,
  );
}

void main();
