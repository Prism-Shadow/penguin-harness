/**
 * The 5-domain visibility filter (PRFC-0028). A source that cannot show a domain must leave its
 * fields out and say so in `gaps`; it must never write `0`, `""` or `[]` in their place, because
 * a Benchmark would read that as "checked, nothing there". The filter runs before the digests
 * are computed, and returns a snapshot whose digests already cover the filtered content.
 */
import type { AmspRecord } from "@prismshadow/amsp/records";
import { computeSessionContentSha256, computeSessionMetadataSha256, sortGaps } from "./hash.js";
import type {
  DomainName,
  DomainState,
  GapReason,
  SessionSnapshot,
  SnapshotHeader,
  VisibilityGap,
  VisibilityMap,
} from "./types.js";

export const DOMAIN_NAMES: readonly DomainName[] = [
  "messages",
  "tool_calls",
  "skill_usage",
  "subagents",
  "raw_log",
];

/** What a gap says when the source named none: the state's own most general reason. */
const DEFAULT_GAP_REASON: Partial<Record<DomainState, GapReason>> = {
  partial: "truncated",
  unavailable: "unsupported",
  unknown: "unreported",
};

/** `always` records survive every visibility; the rest belong to exactly one domain. */
type RecordDomain = DomainName | "always";

const MODEL_MSG_DOMAIN: Record<string, DomainName> = {
  text: "messages",
  image_url: "messages",
  inline_data: "messages",
  thinking: "messages",
  inline_thinking: "messages",
  partial_text: "messages",
  partial_thinking: "messages",
  tool_call: "tool_calls",
  tool_call_output: "tool_calls",
  partial_tool_call: "tool_calls",
  partial_tool_call_output: "tool_calls",
};

const EVENT_MSG_DOMAIN: Record<string, RecordDomain> = {
  task_begin: "always",
  task_end: "always",
  request_begin: "always",
  request_end: "always",
  compaction_begin: "always",
  compaction_end: "always",
  session_update: "always",
  abort: "always",
  token_usage: "messages",
  hook: "messages",
  approval_decision: "tool_calls",
  tool_list_ready: "tool_calls",
  mcp_connect_begin: "tool_calls",
  mcp_connect_end: "tool_calls",
  subagent: "subagents",
};

/** A record type this version does not know is held back with the raw log rather than leaked. */
function domainOf(record: AmspRecord): RecordDomain {
  const payloadType = (record.payload as { type?: unknown }).type;
  const key = typeof payloadType === "string" ? payloadType : "";
  if (record.type === "session_meta") return "always";
  if (record.type === "model_msg") return MODEL_MSG_DOMAIN[key] ?? "raw_log";
  return EVENT_MSG_DOMAIN[key] ?? "raw_log";
}

const META_ALWAYS = ["session_id", "provider", "model_id", "model_context_window", "source"];

function filterSessionMeta(
  payload: Record<string, unknown>,
  visible: (domain: DomainName) => boolean,
): Record<string, unknown> {
  const kept = [...META_ALWAYS];
  if (visible("messages")) kept.push("system_prompt");
  if (visible("raw_log")) kept.push("agent_state", "workspace");
  const out: Record<string, unknown> = {};
  for (const key of kept) if (key in payload) out[key] = payload[key];
  return out;
}

/**
 * Keep what the snapshot's own `visibility` shows. `available` and `partial` domains are kept as
 * the source gave them (a `partial` one already holds only what was read); `unavailable` and
 * `unknown` ones are removed, and so is any domain the map leaves out (fail-closed: `unknown`).
 * Every non-`available` domain ends with at least one gap, a gap carried for a domain that is now
 * `available` is dropped, and `gaps` is sorted by domain then reason. A `partial` `skill_usage`
 * with no evidence drops `active_skills`/`skill_evidence` instead of keeping an `[]` that would
 * claim a clean check.
 */
export function filterSnapshotByVisibility(snapshot: SessionSnapshot): SessionSnapshot {
  const visibility = Object.fromEntries(
    DOMAIN_NAMES.map((domain) => [domain, snapshot.visibility?.[domain] ?? "unknown"]),
  ) as VisibilityMap;
  const visible = (domain: DomainName): boolean =>
    visibility[domain] === "available" || visibility[domain] === "partial";

  const { records: original, ...rest } = snapshot;
  const records = original.flatMap((record): AmspRecord[] => {
    const domain = domainOf(record);
    if (domain !== "always" && !visible(domain)) return [];
    if (record.type !== "session_meta") return [record];
    return [
      {
        ...record,
        payload: filterSessionMeta(record.payload as unknown as Record<string, unknown>, visible),
      } as unknown as AmspRecord,
    ];
  });

  const header: SnapshotHeader = { ...rest, visibility };
  if (!visible("raw_log")) {
    delete header.workspace;
    delete header.raw_path;
  }
  if (!visible("subagents")) delete header.child_sessions;
  const partialWithoutEvidence =
    visibility.skill_usage === "partial" &&
    (header.active_skills?.length ?? 0) === 0 &&
    (header.skill_evidence?.length ?? 0) === 0;
  if (!visible("skill_usage") || partialWithoutEvidence) {
    delete header.active_skills;
    delete header.skill_evidence;
  }

  // A gap carried over from an older snapshot for a domain that is now available is stale.
  const gaps: VisibilityGap[] = (snapshot.gaps ?? []).filter(
    (gap) => visibility[gap.domain] !== "available",
  );
  for (const domain of DOMAIN_NAMES) {
    const reason = DEFAULT_GAP_REASON[visibility[domain]];
    if (reason !== undefined && !gaps.some((gap) => gap.domain === domain)) {
      gaps.push({ domain, reason });
    }
  }
  if (gaps.length > 0) header.gaps = sortGaps(gaps);
  else delete header.gaps;

  return {
    ...header,
    records,
    content_sha256: computeSessionContentSha256(records),
    metadata_sha256: computeSessionMetadataSha256(header),
  };
}
