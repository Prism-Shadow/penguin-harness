/**
 * Agent listing helpers the resource commands and the session commands share: the agents
 * summary (one entry per agent of the project) and the per-agent session listing.
 * DTO shapes come from this package's api types.
 */
import type { AgentSummary, AgentsResponse, SessionInfo, SessionsResponse } from "../api/types.js";
import type { ServerClient } from "@prismshadow/penguin-library-cli/client";

const enc = encodeURIComponent;

export async function listAgents(client: ServerClient, projectId: string): Promise<AgentSummary[]> {
  const res = await client.request<AgentsResponse>("GET", `/api/projects/${enc(projectId)}/agents`);
  return res.agents;
}

const TZ_TOKEN_SOURCE =
  "(?:(?:GMT|UTC)\\s*([+-]\\d{2}(?::?\\d{2})?)|([+-]\\d{2}(?::?\\d{2})?)|(Z|UTC|GMT))";
const TIME_TOKEN_SOURCE = "(\\d{1,2}):(\\d{2})(?::(\\d{2})(?:\\.(\\d+))?)?";

const YMD_INSTANT_RE = new RegExp(
  `^([+-]?\\d{4,6})([-/.])(\\d{1,2})\\2(\\d{1,2})(?:(?:T|\\s+)${TIME_TOKEN_SOURCE})?(?:\\s*${TZ_TOKEN_SOURCE})?$`,
  "i",
);
const MDY_INSTANT_RE = new RegExp(
  `^(\\d{1,2})([-/.])(\\d{1,2})\\2(\\d{4})(?:\\s+${TIME_TOKEN_SOURCE})?(?:\\s*${TZ_TOKEN_SOURCE})?$`,
  "i",
);
const DMY_TEXT_RE = new RegExp(
  `^(\\d{1,2})[\\s-]+([a-z]{3,})\\.?[\\s-]+(\\d{4})(?:\\s+${TIME_TOKEN_SOURCE})?(?:\\s*${TZ_TOKEN_SOURCE})?$`,
  "i",
);
const MDY_TEXT_RE = new RegExp(
  `^([a-z]{3,})\\.?\\s+(\\d{1,2})(?:,\\s*|\\s+)(\\d{4})(?:\\s+${TIME_TOKEN_SOURCE})?(?:\\s*${TZ_TOKEN_SOURCE})?$`,
  "i",
);
const CTIME_TEXT_RE = new RegExp(
  `^([a-z]{3,})\\.?\\s+(\\d{1,2})\\s+${TIME_TOKEN_SOURCE}\\s+(\\d{4})(?:\\s*${TZ_TOKEN_SOURCE})?$`,
  "i",
);

const MONTH_INDEX: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

interface ParsedInstant {
  epochMs: number;
  secMs: number;
  subSec: string;
}

const parsedRowCache = new WeakMap<object, { raw: string; parsed: ParsedInstant | null }>();

function stripTrailingZeros(digits: string): string {
  let end = digits.length;
  while (end > 0 && digits.charCodeAt(end - 1) === 0x30) {
    end -= 1;
  }
  return end === digits.length ? digits : digits.slice(0, end);
}

function normalizeTz(
  gmtOffset: string | undefined,
  bareOffset: string | undefined,
  utcWord: string | undefined,
  defaultTz: string,
): string | null {
  if (utcWord !== undefined) return "Z";
  const offset = gmtOffset ?? bareOffset;
  if (offset === undefined) return defaultTz;
  const sign = offset[0]!;
  const digits = offset.slice(1).replace(":", "");
  const tzHour = Number(digits.slice(0, 2));
  const tzMin = digits.length === 4 ? Number(digits.slice(2, 4)) : 0;
  if (tzHour > 23 || tzMin > 59) return null;
  return `${sign}${String(tzHour).padStart(2, "0")}:${String(tzMin).padStart(2, "0")}`;
}

function formatIsoYear(year: number): string {
  if (year < 0) return `-${String(-year).padStart(6, "0")}`;
  if (year > 9999) return `+${String(year).padStart(6, "0")}`;
  return String(year).padStart(4, "0");
}

function compareCodePointsDesc(a: string, b: string): number {
  if (a === b) return 0;
  let i = 0;
  while (i < a.length && i < b.length) {
    const ca = a.codePointAt(i)!;
    const cb = b.codePointAt(i)!;
    if (ca !== cb) return ca > cb ? -1 : 1;
    i += ca > 0xffff ? 2 : 1;
  }
  return a.length > b.length ? -1 : 1;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return day <= (leap ? 29 : 28);
  }
  const maxDay = month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
  return day <= maxDay;
}

function buildValidatedInstant(args: {
  year: number;
  month: number;
  day: number;
  hhStr?: string;
  mmStr?: string;
  ssStr?: string;
  frac?: string;
  gmtOffset?: string;
  bareOffset?: string;
  utcWord?: string;
  defaultTz: string;
}): ParsedInstant | null {
  const {
    year,
    month,
    day,
    hhStr = "00",
    mmStr = "00",
    ssStr = "00",
    frac = "",
    gmtOffset,
    bareOffset,
    utcWord,
    defaultTz,
  } = args;
  if (!Number.isInteger(year) || !isValidCalendarDate(year, month, day)) return null;
  const hour = Number(hhStr);
  const minute = Number(mmStr);
  const second = Number(ssStr);
  const subSec = stripTrailingZeros(frac);
  if (
    minute > 59 ||
    second > 59 ||
    hour > 24 ||
    (hour === 24 && (minute !== 0 || second !== 0 || subSec !== ""))
  ) {
    return null;
  }
  const tz = normalizeTz(gmtOffset, bareOffset, utcWord, defaultTz);
  if (tz === null) return null;
  const ms3 = frac.slice(0, 3).padEnd(3, "0");
  const isoPrefix = `${formatIsoYear(year)}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}`;
  const secMs = Date.parse(`${isoPrefix}.000${tz}`);
  const epochMs = Date.parse(`${isoPrefix}.${ms3}${tz}`);
  if (Number.isFinite(secMs) && Number.isFinite(epochMs)) {
    return { epochMs, secMs, subSec };
  }
  return null;
}

function parseActivityInstant(raw: string): ParsedInstant | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;

  const ymd = YMD_INSTANT_RE.exec(trimmed);
  if (ymd !== null) {
    const [, yStr, sep, mStr, dStr, hhStr, mmStr, ssStr, frac, gmtOff, bareOff, utcWord] = ymd;
    // Standard ISO `YYYY-MM-DD` date-only defaults to UTC (`Z`); slash/dot or wall-clock times without an offset use local time.
    if (sep === "-" && (mStr!.length !== 2 || dStr!.length !== 2)) return null;
    const defaultTz = sep === "-" && hhStr === undefined ? "Z" : "";
    return buildValidatedInstant({
      year: Number(yStr),
      month: Number(mStr),
      day: Number(dStr),
      hhStr,
      mmStr,
      ssStr,
      frac,
      gmtOffset: gmtOff,
      bareOffset: bareOff,
      utcWord,
      defaultTz,
    });
  }

  const mdy = MDY_INSTANT_RE.exec(trimmed);
  if (mdy !== null) {
    const [, mStr, , dStr, yStr, hhStr, mmStr, ssStr, frac, gmtOff, bareOff, utcWord] = mdy;
    return buildValidatedInstant({
      year: Number(yStr),
      month: Number(mStr),
      day: Number(dStr),
      hhStr,
      mmStr,
      ssStr,
      frac,
      gmtOffset: gmtOff,
      bareOffset: bareOff,
      utcWord,
      defaultTz: "",
    });
  }

  let withoutZone = trimmed;
  if (withoutZone.endsWith(")")) {
    const openIdx = withoutZone.lastIndexOf("(");
    if (openIdx > 0 && !withoutZone.slice(openIdx + 1, -1).includes(")")) {
      withoutZone = withoutZone.slice(0, openIdx).trimEnd();
    }
  }
  const cleaned = withoutZone.replace(
    /^(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?),?\s+/i,
    "",
  );

  const dmyText = DMY_TEXT_RE.exec(cleaned);
  if (dmyText !== null) {
    const [, dStr, monStr, yStr, hhStr, mmStr, ssStr, frac, gmtOff, bareOff, utcWord] = dmyText;
    const month = MONTH_INDEX[monStr!.toLowerCase()];
    if (month === undefined) return null;
    return buildValidatedInstant({
      year: Number(yStr),
      month,
      day: Number(dStr),
      hhStr,
      mmStr,
      ssStr,
      frac,
      gmtOffset: gmtOff,
      bareOffset: bareOff,
      utcWord,
      defaultTz: "",
    });
  }

  const mdyText = MDY_TEXT_RE.exec(cleaned);
  if (mdyText !== null) {
    const [, monStr, dStr, yStr, hhStr, mmStr, ssStr, frac, gmtOff, bareOff, utcWord] = mdyText;
    const month = MONTH_INDEX[monStr!.toLowerCase()];
    if (month === undefined) return null;
    return buildValidatedInstant({
      year: Number(yStr),
      month,
      day: Number(dStr),
      hhStr,
      mmStr,
      ssStr,
      frac,
      gmtOffset: gmtOff,
      bareOffset: bareOff,
      utcWord,
      defaultTz: "",
    });
  }

  const ctime = CTIME_TEXT_RE.exec(cleaned);
  if (ctime !== null) {
    const [, monStr, dStr, hhStr, mmStr, ssStr, frac, yStr, gmtOff, bareOff, utcWord] = ctime;
    const month = MONTH_INDEX[monStr!.toLowerCase()];
    if (month === undefined) return null;
    return buildValidatedInstant({
      year: Number(yStr),
      month,
      day: Number(dStr),
      hhStr,
      mmStr,
      ssStr,
      frac,
      gmtOffset: gmtOff,
      bareOffset: bareOff,
      utcWord,
      defaultTz: "",
    });
  }

  return null;
}

function cachedInstantOf(row: Pick<SessionInfo, "lastActiveAt">): ParsedInstant | null {
  const hit = parsedRowCache.get(row);
  if (hit !== undefined && hit.raw === row.lastActiveAt) return hit.parsed;
  const parsed = parseActivityInstant(row.lastActiveAt);
  parsedRowCache.set(row, { raw: row.lastActiveAt, parsed });
  return parsed;
}

/** Parses a session timestamp (including short offsets and minute-precision ISO stamps) into epoch ms, or `NaN` when invalid. */
export function parseSessionTimestampMs(raw: string): number {
  return parseActivityInstant(raw)?.epochMs ?? Number.NaN;
}

/**
 * Activity order shared across the CLI (`lastActiveAt` descending by full-precision instant —
 * preserving sub-millisecond fractional digits on imported timestamps and ranking valid dates
 * ahead of malformed strings — with ties broken by `sessionId` descending by Unicode code point).
 */
export function compareSessionActivityDesc(
  a: Pick<SessionInfo, "lastActiveAt" | "sessionId">,
  b: Pick<SessionInfo, "lastActiveAt" | "sessionId">,
): number {
  if (a.lastActiveAt !== b.lastActiveAt) {
    const pa = cachedInstantOf(a);
    const pb = cachedInstantOf(b);
    if (pa !== null && pb !== null) {
      if (pa.secMs !== pb.secMs) return pa.secMs > pb.secMs ? -1 : 1;
      if (pa.subSec !== pb.subSec) return pa.subSec > pb.subSec ? -1 : 1;
    } else if (pa !== null || pb !== null) {
      return pa !== null ? -1 : 1;
    } else {
      return compareCodePointsDesc(a.lastActiveAt, b.lastActiveAt);
    }
  }
  return compareCodePointsDesc(a.sessionId, b.sessionId);
}

/**
 * Lists an agent's user-facing sessions (active and archived), ordered most-recently-active
 * first. Internal `subagent` and `company` sessions belong to neither list category and are
 * excluded by default so `session ls`, `chat --resume`, bare `session log` / `input`, and
 * `session rename`'s latest-session fallback never surface or auto-select them;
 * `includeInternal` retains every row so `session ls` can detect shorthand collisions against
 * hidden sessions too.
 */
export async function listAgentSessions(
  client: ServerClient,
  projectId: string,
  agentId: string,
  opts?: { includeInternal?: boolean },
): Promise<SessionInfo[]> {
  const res = await client.request<SessionsResponse>(
    "GET",
    `/api/projects/${enc(projectId)}/agents/${enc(agentId)}/sessions?order=activity`,
    undefined,
  );
  const valid = res.sessions.filter((s) => s.sessionId !== "." && s.sessionId !== "..");
  for (const s of valid) {
    client.bindSessionProject(s.sessionId, projectId);
  }
  const sessions =
    opts?.includeInternal === true
      ? valid
      : valid.filter((s) => s.source !== "subagent" && s.source !== "company");
  return [...sessions].sort(compareSessionActivityDesc);
}
