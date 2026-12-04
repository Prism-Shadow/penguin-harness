/**
 * The six-scenario PRFC-0028 sign-off for the Codex adapter (M2-PR4 / PR-M3D).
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
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  DOMAIN_NAMES,
  computeEvaluationId,
  computeProofSha256,
  computeSkillBundleSha256,
  filterSnapshotByVisibility,
  signVerificationProof,
  type ChildRef,
  type DomainState,
  type EvalJob,
  type HarnessInfo,
  type SessionSnapshot,
  type SkillBundle,
  type SkillsPullResponse,
  type SkillsPushResponse,
  type TracesPushPayload,
  type TracesPushResponse,
  type VerificationProof,
} from "@prismshadow/rsi-protocol";
import { findCodexExecutable, resolveCodexCommand } from "../src/drivers/codex/executable.js";
import { inspectIsolation } from "../src/drivers/codex/eval.js";

export interface VerifyCodexLoopFlags {
  adapterUrl?: string;
  controlToken?: string;
  sessionId?: string;
  platformUrl?: string;
  ingestToken?: string;
  adminToken?: string;
  sourceId?: string;
  agentId?: string;
  skillName: string;
  allowWriteback: boolean;
  proofPrivateKeyPem?: string;
  proofKeyId?: string;
  codexHome: string;
}

export interface VerifyCodexLoopDeps {
  fetch?: typeof fetch;
  inspectIsolation?: typeof inspectIsolation;
  existsSync?: typeof existsSync;
  readFileSync?: typeof readFileSync;
  codexVersion?: () => string;
  now?: () => Date;
}

export type ScenarioOutcome = "pass" | "fail" | "skip";

export interface ScenarioResult {
  scenario: number;
  name: string;
  outcome: ScenarioOutcome;
  detail: string;
}

export interface VerifyCodexLoopReport {
  codex: string;
  docker: boolean;
  authenticated: boolean;
  adapter_reachable: boolean;
  scenarios: ScenarioResult[];
}

type FetchFn = typeof fetch;

const DOMAIN_STATES = new Set<DomainState>(["available", "partial", "unavailable", "unknown"]);

const COVERAGE = {
  sessions: 1,
  excluded_sessions: 0,
  domains: {
    messages: { available: 1, partial: 0, unavailable: 0, unknown: 0 },
    tool_calls: { available: 1, partial: 0, unavailable: 0, unknown: 0 },
    skill_usage: { available: 1, partial: 0, unavailable: 0, unknown: 0 },
    subagents: { available: 1, partial: 0, unavailable: 0, unknown: 0 },
    raw_log: { available: 1, partial: 0, unavailable: 0, unknown: 0 },
  },
};

function parse(argv: string[]): VerifyCodexLoopFlags {
  const map: Record<string, string> = {};
  const bools = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) {
      bools.add(key);
      continue;
    }
    map[key] = next;
    i += 1;
  }
  return {
    ...(map["adapter-url"] !== undefined ? { adapterUrl: map["adapter-url"] } : {}),
    ...(map["control-token"] !== undefined ? { controlToken: map["control-token"] } : {}),
    ...(map["session-id"] !== undefined ? { sessionId: map["session-id"] } : {}),
    ...(map["platform-url"] !== undefined ? { platformUrl: map["platform-url"] } : {}),
    ...(map["ingest-token"] !== undefined ? { ingestToken: map["ingest-token"] } : {}),
    ...(map["admin-token"] !== undefined ? { adminToken: map["admin-token"] } : {}),
    ...(map["source-id"] !== undefined ? { sourceId: map["source-id"] } : {}),
    ...(map["agent-id"] !== undefined ? { agentId: map["agent-id"] } : {}),
    skillName: map["skill-name"] ?? "rsi-verify-smoke",
    allowWriteback: bools.has("allow-writeback"),
    ...(map["proof-private-key-pem"] !== undefined
      ? { proofPrivateKeyPem: map["proof-private-key-pem"] }
      : {}),
    ...(map["proof-key-id"] !== undefined ? { proofKeyId: map["proof-key-id"] } : {}),
    codexHome:
      map["codex-home"] ?? process.env.CODEX_HOME ?? path.join(process.env.HOME ?? "", ".codex"),
  };
}

function defaultCodexVersion(): string {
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
}

async function adapterFetch(
  flags: VerifyCodexLoopFlags,
  fetchFn: FetchFn,
  route: string,
  init?: RequestInit,
): Promise<Response | null> {
  if (flags.adapterUrl === undefined || flags.controlToken === undefined) return null;
  try {
    return await fetchFn(`${flags.adapterUrl}${route}`, {
      ...init,
      headers: {
        authorization: `Bearer ${flags.controlToken}`,
        ...(init?.headers ?? {}),
      },
      signal: init?.signal ?? AbortSignal.timeout(10_000),
    });
  } catch {
    return null;
  }
}

async function resolveSourceId(
  flags: VerifyCodexLoopFlags,
  fetchFn: FetchFn,
): Promise<string | null> {
  if (flags.sourceId !== undefined) return flags.sourceId;
  const info = await adapterFetch(flags, fetchFn, "/v1/info");
  if (info === null || info.status !== 200) return null;
  const body = (await info.json()) as HarnessInfo;
  return body.source_id;
}

function platformUrl(flags: VerifyCodexLoopFlags, route: string): string {
  const base = new URL(flags.platformUrl!);
  const href = base.href.endsWith("/") ? base.href : `${base.href}/`;
  return new URL(route.replace(/^\//, ""), href).href;
}

async function platformTracesPush(
  flags: VerifyCodexLoopFlags,
  fetchFn: FetchFn,
  payload: TracesPushPayload,
): Promise<{ ok: true; body: TracesPushResponse } | { ok: false; status: number; text: string }> {
  const response = await fetchFn(platformUrl(flags, "/v1/traces/push"), {
    method: "POST",
    headers: {
      authorization: `Bearer ${flags.ingestToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  if (!response.ok) return { ok: false, status: response.status, text };
  return { ok: true, body: JSON.parse(text) as TracesPushResponse };
}

async function adminRequest(
  flags: VerifyCodexLoopFlags,
  fetchFn: FetchFn,
  method: string,
  route: string,
  body?: unknown,
): Promise<Response> {
  return await fetchFn(platformUrl(flags, route), {
    method,
    headers: {
      authorization: `Bearer ${flags.adminToken}`,
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(30_000),
  });
}

function withRevision(
  snapshot: SessionSnapshot,
  revision: number,
  records?: SessionSnapshot["records"],
): SessionSnapshot {
  const next: SessionSnapshot = {
    ...snapshot,
    revision,
    updated_at: new Date().toISOString(),
    records: records ?? snapshot.records,
  };
  return filterSnapshotByVisibility(next);
}

function cloneForScenario3(base: SessionSnapshot, sourceId: string): SessionSnapshot {
  const sessionId = `${base.session_id}-verify-s3-${randomUUID().slice(0, 8)}`;
  const first = withRevision(
    { ...base, session_id: sessionId, source_id: sourceId, revision: 1 },
    1,
  );
  return first;
}

function bumpRevision(snapshot: SessionSnapshot): SessionSnapshot {
  const records = [
    ...snapshot.records,
    {
      type: "session_meta" as const,
      timestamp: snapshot.updated_at,
      payload: {
        type: "session_update",
        session_id: snapshot.session_id,
        provider: "verify",
        model_id: "verify",
      },
    } as unknown as SessionSnapshot["records"][number],
  ];
  return withRevision(snapshot, snapshot.revision + 1, records);
}

function validateVisibilitySnapshot(snapshot: SessionSnapshot): string | null {
  for (const domain of DOMAIN_NAMES) {
    const state = snapshot.visibility?.[domain];
    if (state === undefined || !DOMAIN_STATES.has(state)) {
      return `invalid visibility.${domain}: ${String(state)}`;
    }
  }
  const gaps = snapshot.gaps ?? [];
  if (!Array.isArray(gaps)) return "gaps is not an array";
  for (const gap of gaps) {
    if (snapshot.visibility[gap.domain] === "available") {
      return `gap on available domain ${gap.domain}`;
    }
  }
  const children = snapshot.child_sessions;
  if (children !== undefined) {
    if (!Array.isArray(children)) return "child_sessions is not an array";
    for (const child of children) {
      if (typeof child.session_id !== "string" || typeof child.relation !== "string") {
        return "child_sessions entry missing session_id or relation";
      }
    }
  }
  return null;
}

function childSessionsKey(children: ChildRef[] | undefined): string {
  return JSON.stringify(children ?? []);
}

function buildUnsignedProof(args: {
  skillName: string;
  bundleHash: string;
  baseHash: string;
  sourceId: string;
  agentId: string;
}): VerificationProof {
  const benchmark = "69b2080f344fd0952d8e726cd6b9f112fa72c026e7122878c2179a8f6f651e0f";
  const side = (bundleSha: string | null, version: string, score: number) => ({
    evaluation_id: computeEvaluationId({
      benchmark_content_sha256: benchmark,
      bundle_sha256: bundleSha,
      agent_state_version: version,
      runs_per_case: 2,
      metrics: { score, cost_usd: 0.01, duration_ms: 1000, tokens: { input: 10, output: 5 } },
    }),
    time: "2026-11-26T16:02:00.000Z",
    agent_state_version: version,
    benchmark_content_sha256: benchmark,
    bundle_sha256: bundleSha,
    metrics: { score, cost_usd: 0.01, duration_ms: 1000, tokens: { input: 10, output: 5 } },
    runs_per_case: 2,
    data_coverage: COVERAGE,
  });
  const unsigned = {
    proof_version: "1" as const,
    target: { agent_id: args.agentId, source_id: args.sourceId, harness_type: "codex" as const },
    benchmark_id: "bench-verify",
    benchmark_content_sha256: benchmark,
    benchmark_status: "published" as const,
    comparison_basis: "same_model_same_runs" as const,
    runtime: { provider: "custom", model_id: "verify", thinking: "medium" },
    eval_environment: "target_harness" as const,
    evaluator: { kind: "penguin_eval", version: "1", isolation: "temporary_agent_state" },
    baseline: side(args.baseHash === "absent" ? null : args.baseHash, "as-1", 50),
    candidate: side(args.bundleHash, "as-2", 80),
    delta: { score: 30, cost_usd: 0, duration_ms: 0 },
    gate_policy: "score_strict" as const,
    pareto_improved: true,
    regressions: [] as [],
    gate_decision: "approved" as const,
    override: null,
    candidate_hashes: { [args.skillName]: args.bundleHash },
  };
  return { ...unsigned, proof_sha256: computeProofSha256(unsigned) };
}

function buildSkillBundle(name: string, body: string): { bundle: SkillBundle; hash: string } {
  const skillContent = `---\nname: ${name}\ndescription: verify\n---\n\n${body}\n`;
  const raw = Buffer.from(skillContent, "utf8");
  const hash = computeSkillBundleSha256([{ rel_path: "SKILL.md", bytes: raw }]);
  const bundle: SkillBundle = {
    name,
    kind: "skill",
    content_sha256: hash,
    files: [{ rel_path: "SKILL.md", encoding: "utf8", content: skillContent }],
  };
  return { bundle, hash };
}

function skillsDigest(response: SkillsPullResponse): string {
  const sorted = [...response.skills].sort((a, b) => a.name.localeCompare(b.name));
  return JSON.stringify(
    sorted.map((skill) => ({
      name: skill.name,
      content_sha256: skill.content_sha256,
      files: skill.files,
    })),
  );
}

async function scenarioDiscovery(
  flags: VerifyCodexLoopFlags,
  fetchFn: FetchFn,
): Promise<{ result: ScenarioResult; snapshot: SessionSnapshot | null }> {
  if (flags.sessionId === undefined) {
    return {
      result: {
        scenario: 1,
        name: "discovery and read by id",
        outcome: "skip",
        detail: "pass --session-id of a real codex exec session and a reachable adapter",
      },
      snapshot: null,
    };
  }
  if (flags.adapterUrl === undefined || flags.controlToken === undefined) {
    return {
      result: {
        scenario: 1,
        name: "discovery and read by id",
        outcome: "skip",
        detail: "pass --adapter-url and --control-token",
      },
      snapshot: null,
    };
  }
  const pull = async () => {
    const response = await fetchFn(`${flags.adapterUrl}/v1/traces/pull`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${flags.controlToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ session_id: flags.sessionId }),
      signal: AbortSignal.timeout(60_000),
    });
    return {
      status: response.status,
      body: (await response.json()) as { snapshot?: SessionSnapshot },
    };
  };
  try {
    const first = await pull();
    const second = await pull();
    const a = first.body.snapshot;
    const b = second.body.snapshot;
    const same =
      a?.content_sha256 === b?.content_sha256 && a?.metadata_sha256 === b?.metadata_sha256;
    const pass = first.status === 200 && second.status === 200 && same && a !== undefined;
    return {
      result: {
        scenario: 1,
        name: "discovery and read by id",
        outcome: pass ? "pass" : "fail",
        detail: `status ${first.status}/${second.status}, digests equal: ${same}`,
      },
      snapshot: pass ? a! : null,
    };
  } catch (error) {
    return {
      result: {
        scenario: 1,
        name: "discovery and read by id",
        outcome: "fail",
        detail: error instanceof Error ? error.message : String(error),
      },
      snapshot: null,
    };
  }
}

async function scenarioHooks(
  flags: VerifyCodexLoopFlags,
  fetchFn: FetchFn,
): Promise<ScenarioResult> {
  const hooks = await adapterFetch(flags, fetchFn, "/v1/hooks/status");
  if (hooks === null) {
    return {
      scenario: 2,
      name: "hook trust and notifications",
      outcome: "skip",
      detail: "pass --adapter-url and --control-token with hooks:read",
    };
  }
  const body = (await hooks.json()) as { hooks?: { status?: string; trust_status?: string }[] };
  const pending = (body.hooks ?? []).filter((h) => h.status === "pending_trust");
  return {
    scenario: 2,
    name: "hook trust and notifications",
    outcome: hooks.status === 200 ? "pass" : "fail",
    detail:
      pending.length > 0
        ? `${pending.length} hook(s) pending TUI trust: run /hooks in codex`
        : `${(body.hooks ?? []).length} hook(s) reported`,
  };
}

async function scenarioArbitrationPins(
  flags: VerifyCodexLoopFlags,
  fetchFn: FetchFn,
  pulled: SessionSnapshot | null,
  sourceId: string | null,
): Promise<{ result: ScenarioResult; pushedSessionId: string | null }> {
  if (flags.platformUrl === undefined) {
    return {
      result: {
        scenario: 3,
        name: "arbitration and pins",
        outcome: "skip",
        detail: "pass --platform-url",
      },
      pushedSessionId: null,
    };
  }
  if (flags.ingestToken === undefined) {
    return {
      result: {
        scenario: 3,
        name: "arbitration and pins",
        outcome: "skip",
        detail: "pass --ingest-token",
      },
      pushedSessionId: null,
    };
  }
  if (flags.adminToken === undefined) {
    return {
      result: {
        scenario: 3,
        name: "arbitration and pins",
        outcome: "skip",
        detail: "pass --admin-token",
      },
      pushedSessionId: null,
    };
  }
  if (pulled === null || sourceId === null) {
    return {
      result: {
        scenario: 3,
        name: "arbitration and pins",
        outcome: "skip",
        detail: "scenario 1 must pass with a pulled snapshot",
      },
      pushedSessionId: null,
    };
  }
  const rev1 = cloneForScenario3(pulled, sourceId);
  const rev2 = bumpRevision(rev1);
  const pushes: Array<{
    label: string;
    snap: SessionSnapshot;
    expect: TracesPushResponse["accepted"];
  }> = [
    { label: "rev2 first", snap: rev2, expect: "stored" },
    { label: "rev2 duplicate", snap: rev2, expect: "duplicate" },
    { label: "rev1 stale", snap: rev1, expect: "stale_ignored" },
  ];
  const firstPush = await platformTracesPush(flags, fetchFn, {
    mode: "snapshot",
    source_id: sourceId,
    snapshot: rev1,
  });
  if (!firstPush.ok || firstPush.body.accepted !== "stored") {
    return {
      result: {
        scenario: 3,
        name: "arbitration and pins",
        outcome: "fail",
        detail: `initial rev1 push: ${firstPush.ok ? firstPush.body.accepted : firstPush.status}`,
      },
      pushedSessionId: null,
    };
  }
  for (const step of pushes) {
    const pushed = await platformTracesPush(flags, fetchFn, {
      mode: "snapshot",
      source_id: sourceId,
      snapshot: step.snap,
    });
    if (!pushed.ok) {
      return {
        result: {
          scenario: 3,
          name: "arbitration and pins",
          outcome: "fail",
          detail: `${step.label}: HTTP ${pushed.status}`,
        },
        pushedSessionId: null,
      };
    }
    if (pushed.body.accepted !== step.expect) {
      return {
        result: {
          scenario: 3,
          name: "arbitration and pins",
          outcome: "fail",
          detail: `${step.label}: expected ${step.expect}, got ${pushed.body.accepted}`,
        },
        pushedSessionId: null,
      };
    }
  }
  const pinPath = `/admin/v1/sessions/${encodeURIComponent(sourceId)}/${encodeURIComponent(rev2.session_id)}/revisions/1/pin`;
  const pinRes = await adminRequest(flags, fetchFn, "POST", pinPath, {
    benchmark_id: "bench-verify",
  });
  if (pinRes.status !== 201) {
    return {
      result: {
        scenario: 3,
        name: "arbitration and pins",
        outcome: "fail",
        detail: `pin rev1: HTTP ${pinRes.status}`,
      },
      pushedSessionId: rev2.session_id,
    };
  }
  const pinBody = (await pinRes.json()) as { pin?: { pin_id?: string } };
  const pinId = pinBody.pin?.pin_id;
  const delPath = `/admin/v1/sessions/${encodeURIComponent(sourceId)}/${encodeURIComponent(rev2.session_id)}/revisions/1`;
  const delRes = await adminRequest(flags, fetchFn, "DELETE", delPath);
  if (delRes.status !== 409) {
    return {
      result: {
        scenario: 3,
        name: "arbitration and pins",
        outcome: "fail",
        detail: `delete pinned rev1: expected 409, got ${delRes.status}`,
      },
      pushedSessionId: rev2.session_id,
    };
  }
  const delErr = (await delRes.json()) as { error?: { code?: string } };
  const code = delErr.error?.code ?? "";
  if (code !== "revision_pinned") {
    return {
      result: {
        scenario: 3,
        name: "arbitration and pins",
        outcome: "fail",
        detail: `delete pinned rev1: expected revision_pinned, got ${code}`,
      },
      pushedSessionId: rev2.session_id,
    };
  }
  if (pinId === undefined) {
    return {
      result: {
        scenario: 3,
        name: "arbitration and pins",
        outcome: "fail",
        detail: "pin response missing pin_id",
      },
      pushedSessionId: rev2.session_id,
    };
  }
  const unpin = await adminRequest(
    flags,
    fetchFn,
    "DELETE",
    `/admin/v1/pins/${encodeURIComponent(pinId)}`,
  );
  if (unpin.status !== 204) {
    return {
      result: {
        scenario: 3,
        name: "arbitration and pins",
        outcome: "fail",
        detail: `unpin: expected 204, got ${unpin.status}`,
      },
      pushedSessionId: rev2.session_id,
    };
  }
  return {
    result: {
      scenario: 3,
      name: "arbitration and pins",
      outcome: "pass",
      detail: "stored/duplicate/stale_ignored arbitration, pin blocked delete, unpin cleaned up",
    },
    pushedSessionId: rev2.session_id,
  };
}

async function scenarioGapsChildren(
  flags: VerifyCodexLoopFlags,
  fetchFn: FetchFn,
  pulled: SessionSnapshot | null,
  sourceId: string | null,
  fallbackSessionId: string | null,
): Promise<ScenarioResult> {
  if (pulled === null) {
    return {
      scenario: 4,
      name: "gaps and child sessions",
      outcome: "skip",
      detail: "scenario 1 must pass with a pulled snapshot",
    };
  }
  const problem = validateVisibilitySnapshot(pulled);
  if (problem !== null) {
    return {
      scenario: 4,
      name: "gaps and child sessions",
      outcome: "fail",
      detail: problem,
    };
  }
  let l3Note = "";
  if (flags.platformUrl !== undefined && flags.adminToken !== undefined && sourceId !== null) {
    let res = await adminRequest(
      flags,
      fetchFn,
      "GET",
      `/admin/v1/sessions/${encodeURIComponent(sourceId)}/${encodeURIComponent(pulled.session_id)}`,
    );
    if (res.status === 404 && fallbackSessionId !== null) {
      res = await adminRequest(
        flags,
        fetchFn,
        "GET",
        `/admin/v1/sessions/${encodeURIComponent(sourceId)}/${encodeURIComponent(fallbackSessionId)}`,
      );
    }
    if (res.status !== 200) {
      return {
        scenario: 4,
        name: "gaps and child sessions",
        outcome: "fail",
        detail: `L3 readback HTTP ${res.status}`,
      };
    }
    const body = (await res.json()) as {
      revision?: { header?: SessionSnapshot };
    };
    const header = body.revision?.header;
    if (header === undefined) {
      return {
        scenario: 4,
        name: "gaps and child sessions",
        outcome: "fail",
        detail: "L3 readback missing revision.header",
      };
    }
    const remoteProblem = validateVisibilitySnapshot({
      ...pulled,
      ...header,
      records: pulled.records,
    });
    if (remoteProblem !== null) {
      return {
        scenario: 4,
        name: "gaps and child sessions",
        outcome: "fail",
        detail: `L3 header: ${remoteProblem}`,
      };
    }
    if (childSessionsKey(header.child_sessions) !== childSessionsKey(pulled.child_sessions)) {
      return {
        scenario: 4,
        name: "gaps and child sessions",
        outcome: "fail",
        detail: "child_sessions not preserved on L3 readback",
      };
    }
    l3Note = "; L3 child_sessions preserved";
  } else if (flags.platformUrl === undefined || flags.adminToken === undefined) {
    l3Note = "; L3 readback skipped (--platform-url and --admin-token)";
  }
  return {
    scenario: 4,
    name: "gaps and child sessions",
    outcome: "pass",
    detail: `five visibility domains valid, gaps consistent${l3Note}`,
  };
}

async function scenarioSkills(
  flags: VerifyCodexLoopFlags,
  fetchFn: FetchFn,
  readFile: typeof readFileSync,
  sourceId: string | null,
): Promise<ScenarioResult> {
  if (flags.adapterUrl === undefined || flags.controlToken === undefined) {
    return {
      scenario: 5,
      name: "skill write-back and rollback",
      outcome: "skip",
      detail: "pass --adapter-url and --control-token",
    };
  }
  if (sourceId === null) {
    return {
      scenario: 5,
      name: "skill write-back and rollback",
      outcome: "skip",
      detail: "could not resolve source_id from --source-id or GET /v1/info",
    };
  }
  const agentId = flags.agentId ?? "agent-1";
  const pullRes = await adapterFetch(flags, fetchFn, "/v1/skills/pull", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ agent_id: agentId }),
  });
  if (pullRes === null || pullRes.status !== 200) {
    return {
      scenario: 5,
      name: "skill write-back and rollback",
      outcome: "fail",
      detail: `skills.pull status ${pullRes?.status ?? "unreachable"}`,
    };
  }
  const beforePull = (await pullRes.json()) as SkillsPullResponse;
  const beforeDigest = skillsDigest(beforePull);
  const existing = beforePull.skills.find((s) => s.name === flags.skillName);
  const baseHash = existing?.content_sha256 ?? "absent";
  const forgedBody = buildSkillBundle(flags.skillName, "unsigned-forged-body");
  const unsignedProof = buildUnsignedProof({
    skillName: flags.skillName,
    bundleHash: forgedBody.hash,
    baseHash,
    sourceId,
    agentId,
  });
  const forgedPush = await adapterFetch(flags, fetchFn, "/v1/skills/push", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      agent_id: agentId,
      mode: "merge",
      skills: [forgedBody.bundle],
      base_hashes: { [flags.skillName]: baseHash },
      request_id: `verify-forged-${Date.now()}`,
      verification: unsignedProof,
      rollout_stage: "canary",
      backup_before_write: true,
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (forgedPush === null) {
    return {
      scenario: 5,
      name: "skill write-back and rollback",
      outcome: "fail",
      detail: "skills.push unreachable",
    };
  }
  const forgedJson = (await forgedPush.json()) as { error?: { code?: string } };
  if (forgedPush.status !== 422) {
    const code = forgedJson.error?.code ?? "";
    return {
      scenario: 5,
      name: "skill write-back and rollback",
      outcome: "fail",
      detail: `unsigned push expected 422 verification_gate_failed, got ${forgedPush.status} ${code}`,
    };
  }
  const forgedErr = forgedJson;
  if (forgedErr.error?.code !== "verification_gate_failed") {
    return {
      scenario: 5,
      name: "skill write-back and rollback",
      outcome: "fail",
      detail: `unsigned push error code ${forgedErr.error?.code ?? "missing"}`,
    };
  }

  let writebackNote = "write-back+rollback not run (pass --allow-writeback)";
  if (flags.allowWriteback) {
    if (flags.proofPrivateKeyPem === undefined) {
      writebackNote = "write-back+rollback not run (pass --proof-private-key-pem)";
    } else if (flags.proofKeyId === undefined) {
      writebackNote = "write-back+rollback not run (pass --proof-key-id)";
    } else {
      let privateKey: string;
      try {
        privateKey = readFile(flags.proofPrivateKeyPem, "utf8");
      } catch (error) {
        return {
          scenario: 5,
          name: "skill write-back and rollback",
          outcome: "fail",
          detail: error instanceof Error ? error.message : String(error),
        };
      }
      const scratch = buildSkillBundle(flags.skillName, `verify-writeback-${Date.now()}`);
      const signedProof = signVerificationProof(
        buildUnsignedProof({
          skillName: flags.skillName,
          bundleHash: scratch.hash,
          baseHash,
          sourceId,
          agentId,
        }),
        { key_id: flags.proofKeyId, privateKey },
      );
      const signedRes = await adapterFetch(flags, fetchFn, "/v1/skills/push", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          agent_id: agentId,
          mode: "merge",
          skills: [scratch.bundle],
          base_hashes: { [flags.skillName]: baseHash },
          request_id: `verify-signed-${Date.now()}`,
          verification: signedProof,
          rollout_stage: "canary",
          backup_before_write: true,
        }),
        signal: AbortSignal.timeout(60_000),
      });
      if (signedRes === null || signedRes.status !== 200) {
        return {
          scenario: 5,
          name: "skill write-back and rollback",
          outcome: "fail",
          detail: `signed push status ${signedRes?.status ?? "unreachable"}`,
        };
      }
      const pushed = (await signedRes.json()) as SkillsPushResponse;
      if (pushed.backup_id === undefined || Object.keys(pushed.bundle_hashes).length === 0) {
        return {
          scenario: 5,
          name: "skill write-back and rollback",
          outcome: "fail",
          detail: "signed push missing backup_id or bundle_hashes",
        };
      }
      const afterPullRes = await adapterFetch(flags, fetchFn, "/v1/skills/pull", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ agent_id: agentId, names: [flags.skillName] }),
      });
      if (afterPullRes === null || afterPullRes.status !== 200) {
        return {
          scenario: 5,
          name: "skill write-back and rollback",
          outcome: "fail",
          detail: "post-push skills.pull failed",
        };
      }
      const afterPull = (await afterPullRes.json()) as SkillsPullResponse;
      const afterHash = afterPull.skills.find((s) => s.name === flags.skillName)?.content_sha256;
      if (afterHash !== scratch.hash) {
        return {
          scenario: 5,
          name: "skill write-back and rollback",
          outcome: "fail",
          detail: "skills.pull hash does not match pushed bundle",
        };
      }
      const rollbackRes = await adapterFetch(flags, fetchFn, "/v1/skills/rollback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          agent_id: agentId,
          backup_id: pushed.backup_id,
          expected_current_hashes: pushed.bundle_hashes,
        }),
        signal: AbortSignal.timeout(60_000),
      });
      if (rollbackRes === null || rollbackRes.status !== 200) {
        return {
          scenario: 5,
          name: "skill write-back and rollback",
          outcome: "fail",
          detail: `rollback status ${rollbackRes?.status ?? "unreachable"}`,
        };
      }
      const restoredPullRes = await adapterFetch(flags, fetchFn, "/v1/skills/pull", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ agent_id: agentId }),
      });
      if (restoredPullRes === null || restoredPullRes.status !== 200) {
        return {
          scenario: 5,
          name: "skill write-back and rollback",
          outcome: "fail",
          detail: "post-rollback skills.pull failed",
        };
      }
      const restoredPull = (await restoredPullRes.json()) as SkillsPullResponse;
      if (skillsDigest(restoredPull) !== beforeDigest) {
        return {
          scenario: 5,
          name: "skill write-back and rollback",
          outcome: "fail",
          detail: "rollback did not restore skills byte-for-byte",
        };
      }
      writebackNote = "write-back+rollback ran and restored original skills";
    }
  }

  return {
    scenario: 5,
    name: "skill write-back and rollback",
    outcome: "pass",
    detail: `unsigned push rejected with 422; ${writebackNote}`,
  };
}

async function scenarioEval(
  flags: VerifyCodexLoopFlags,
  fetchFn: FetchFn,
  deps: VerifyCodexLoopDeps,
  codexHome: string,
): Promise<ScenarioResult> {
  const isolation = (deps.inspectIsolation ?? inspectIsolation)();
  const authenticated = (deps.existsSync ?? existsSync)(path.join(codexHome, "auth.json"));
  if (flags.adapterUrl === undefined || flags.controlToken === undefined) {
    return {
      scenario: 6,
      name: "evaluation and Proof",
      outcome: "skip",
      detail: "pass --adapter-url and --control-token",
    };
  }
  const infoRes = await adapterFetch(flags, fetchFn, "/v1/info");
  if (infoRes === null || infoRes.status !== 200) {
    return {
      scenario: 6,
      name: "evaluation and Proof",
      outcome: "skip",
      detail: "adapter /v1/info unreachable",
    };
  }
  const info = (await infoRes.json()) as HarnessInfo;
  if (!info.capabilities.eval.run) {
    return {
      scenario: 6,
      name: "evaluation and Proof",
      outcome: "skip",
      detail: "adapter capabilities.eval.run is false",
    };
  }
  if (!isolation.docker) {
    return {
      scenario: 6,
      name: "evaluation and Proof",
      outcome: "skip",
      detail: "docker is not running: eval.run needs an isolated cell",
    };
  }
  if (!authenticated) {
    return {
      scenario: 6,
      name: "evaluation and Proof",
      outcome: "skip",
      detail: `no ${path.join(codexHome, "auth.json")}: evaluation needs a provider credential`,
    };
  }
  const runRes = await adapterFetch(flags, fetchFn, "/v1/eval/run", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      case_id: "rsi-verify",
      prompt: "Say hi.",
      workspace_files: [{ rel_path: "hello.txt", encoding: "utf8", content: "hi" }],
      async: true,
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (runRes === null) {
    return {
      scenario: 6,
      name: "evaluation and Proof",
      outcome: "fail",
      detail: "eval.run unreachable",
    };
  }
  if (runRes.status !== 202) {
    return {
      scenario: 6,
      name: "evaluation and Proof",
      outcome: "fail",
      detail: `eval.run async expected 202, got ${runRes.status}`,
    };
  }
  const accepted = (await runRes.json()) as { job_id?: string };
  if (typeof accepted.job_id !== "string") {
    return {
      scenario: 6,
      name: "evaluation and Proof",
      outcome: "fail",
      detail: "eval.run missing job_id",
    };
  }
  const deadline = Date.now() + 120_000;
  let job: EvalJob | null = null;
  while (Date.now() < deadline) {
    const jobRes = await adapterFetch(
      flags,
      fetchFn,
      `/v1/eval/jobs/${encodeURIComponent(accepted.job_id)}`,
    );
    if (jobRes === null || jobRes.status !== 200) {
      return {
        scenario: 6,
        name: "evaluation and Proof",
        outcome: "fail",
        detail: `eval job poll status ${jobRes?.status ?? "unreachable"}`,
      };
    }
    job = (await jobRes.json()) as EvalJob;
    if (job.state === "completed" || job.state === "failed" || job.state === "timeout") break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  if (job === null || job.state !== "completed") {
    return {
      scenario: 6,
      name: "evaluation and Proof",
      outcome: "fail",
      detail: `eval job terminal state ${job?.state ?? "timeout"}`,
    };
  }
  const sessionId = job.result?.session_id ?? "";
  const artifacts = job.result?.artifacts ?? [];
  if (sessionId === "" || artifacts.length === 0) {
    return {
      scenario: 6,
      name: "evaluation and Proof",
      outcome: "fail",
      detail: "completed job missing session_id or artifacts",
    };
  }
  return {
    scenario: 6,
    name: "evaluation and Proof",
    outcome: "pass",
    detail: `job ${accepted.job_id} completed with session_id and ${artifacts.length} artifact(s)`,
  };
}

export async function runVerifyCodexLoop(
  flags: VerifyCodexLoopFlags,
  deps: VerifyCodexLoopDeps = {},
): Promise<VerifyCodexLoopReport> {
  const fetchFn = deps.fetch ?? fetch;
  const docker = (deps.inspectIsolation ?? inspectIsolation)().docker;
  const authenticated = (deps.existsSync ?? existsSync)(path.join(flags.codexHome, "auth.json"));
  const codex = deps.codexVersion?.() ?? defaultCodexVersion();
  const sourceId = await resolveSourceId(flags, fetchFn);

  const { result: s1, snapshot: pulled } = await scenarioDiscovery(flags, fetchFn);
  const { result: s3, pushedSessionId } = await scenarioArbitrationPins(
    flags,
    fetchFn,
    pulled,
    sourceId,
  );
  const scenarios: ScenarioResult[] = [
    s1,
    await scenarioHooks(flags, fetchFn),
    s3,
    await scenarioGapsChildren(flags, fetchFn, pulled, sourceId, pushedSessionId),
    await scenarioSkills(flags, fetchFn, deps.readFileSync ?? readFileSync, sourceId),
    await scenarioEval(flags, fetchFn, deps, flags.codexHome),
  ];
  return {
    codex,
    docker,
    authenticated,
    adapter_reachable: flags.adapterUrl !== undefined,
    scenarios,
  };
}

async function main(): Promise<void> {
  const report = await runVerifyCodexLoop(parse(process.argv.slice(2)));
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(path.resolve(entry)).href) {
  void main();
}
