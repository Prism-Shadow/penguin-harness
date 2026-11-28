/**
 * Quickstart snippets and deployment topology metadata for `/rsi-api`: the local bind base URL
 * (`http://127.0.0.1:7364/api/rsi/v1`), real `curl` sequence (`GET /info`, `POST /traces/push`,
 * `POST /skills/push`), a realistic JSON response excerpt, and a zero-dependency TypeScript thin
 * Adapter skeleton.
 */

export const RSI_BASE_URL = "http://127.0.0.1:7364/api/rsi/v1";

export const RSI_CURL_FLOW = `# 1. Probe adapter capabilities
curl -sS ${RSI_BASE_URL}/info \\
  -H "Authorization: Bearer $RSI_CONTROL_TOKEN"

# 2. Push a versioned SessionSnapshot to RSI receiver
curl -sS -X POST ${RSI_BASE_URL}/traces/push \\
  -H "Authorization: Bearer $RSI_INGEST_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{
    "mode": "snapshot",
    "snapshot": {
      "session_id": "ses_20261127_codex_01",
      "source_id": "codex-dev-laptop",
      "harness_type": "codex",
      "status": "completed",
      "revision": 12,
      "started_at": "2026-11-27T10:12:00Z",
      "updated_at": "2026-11-27T10:14:42Z",
      "content_sha256": "a3f19c8e...",
      "metadata_sha256": "7b204d1f...",
      "visibility": {
        "messages": "available",
        "tool_calls": "available",
        "skill_usage": "available",
        "subagents": "available",
        "raw_log": "available"
      },
      "records": []
    }
  }'

# 3. Write back a verified SkillBundle (merge mode + VerificationProof)
curl -sS -X POST ${RSI_BASE_URL}/skills/push \\
  -H "Authorization: Bearer $RSI_CONTROL_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{
    "mode": "merge",
    "request_id": "req_20261127_001",
    "rollout_stage": "canary",
    "backup_before_write": true,
    "base_hashes": { "review-helper": "dc13b8f4..." },
    "skills": [{ "name": "review-helper", "kind": "skill", "content_sha256": "9bc35cd5...", "files": [] }],
    "verification": { "proof_version": "1", "gate_decision": "approved", "proof_sha256": "85a28ed4..." }
  }'`;

export const RSI_CURL_RESPONSE = `{
  "info": {
    "protocol_version": "v1",
    "source_id": "codex-dev-laptop",
    "harness_type": "codex",
    "access_level": "white_box",
    "connection_modes": ["push", "pull"]
  },
  "traces_push": {
    "accepted": "stored",
    "stored_revision": 12,
    "content_sha256": "a3f19c8e..."
  },
  "skills_push": {
    "backup_id": "bk_20261127_01",
    "applied": ["review-helper"],
    "skipped": [],
    "conflicts": [],
    "bundle_hashes": { "review-helper": "9bc35cd5..." },
    "trust_state": "active"
  }
}`;

export const RSI_TS_ADAPTER = `import { createServer } from "node:http";

// Zero-dependency thin Adapter skeleton exposing /api/rsi/v1
const BASE = "/api/rsi/v1";

function json(res: any, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

export function startRsiAdapter(port = 7364) {
  return createServer(async (req, res) => {
    if (!req.headers.authorization?.startsWith("Bearer ")) {
      return json(res, 401, { error: { code: "unauthorized", phase: "common", retryable: false } });
    }
    const url = new URL(req.url ?? "/", "http://127.0.0.1");

    if (req.method === "GET" && url.pathname === \`\${BASE}/info\`) {
      return json(res, 200, {
        protocol_version: "v1",
        source_id: "codex-dev-laptop",
        harness_type: "codex",
        connection_modes: ["push", "pull"],
        access_level: "white_box",
      });
    }

    if (req.method === "POST" && url.pathname === \`\${BASE}/skills/push\`) {
      // 1. Validate SkillBundle sha256  2. Verify 8-step Proof  3. Idempotency request_id
      // 4. Check base_hashes optimistic lock  5. Backup dir -> atomic rename
      return json(res, 200, {
        backup_id: "bk_20261127_01",
        applied: ["review-helper"],
        trust_state: "active",
      });
    }

    return json(res, 404, { error: { code: "invalid_request", phase: "common", retryable: false } });
  }).listen(port, "127.0.0.1");
}`;

export type TopologyId = "bidirectional" | "outbound_only";

export interface RsiTopologySpec {
  id: TopologyId;
  connectionModes: readonly ("push" | "pull")[];
  bindAddress: string;
}

export const RSI_TOPOLOGIES: readonly RsiTopologySpec[] = [
  { id: "bidirectional", connectionModes: ["push", "pull"], bindAddress: "127.0.0.1:7364" },
  { id: "outbound_only", connectionModes: ["push"], bindAddress: "outbound HTTPS / SSH tunnel" },
];
