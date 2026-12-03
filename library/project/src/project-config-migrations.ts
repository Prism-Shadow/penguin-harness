/**
 * The one-time migrations a `.project_config.toml` goes through in the server's read path only
 * (ProjectConfigService.readTable, and the startup sweep that runs it once per Project), after
 * core's own (migrateProjectConfigTable): the ones that need the built-in catalog, which core's
 * loader does not run, so a file read by the CLI or the SDK alone is not migrated by them.
 * Temporary, like core's: each names its removal.
 */
import {
  THINKING_LEVELS_BACKFILLED_KEY,
  effectiveConnection,
  parseProviderTable,
  providerConnectionShape,
} from "@prismshadow/penguin-core";
import type { ThinkingLevelName } from "@prismshadow/penguin-core/interfaces";
import { POSITIVE_THINKING_LEVELS } from "@prismshadow/penguin-core/interfaces";
import {
  PENGUIN_GO_BASE_URL,
  PENGUIN_GO_PROVIDER_ID,
} from "@prismshadow/penguin-library-model/model-catalog/catalog";
import {
  CLIENT_PROTOCOLS,
  protocolThinkingLevels,
  routedClientType,
} from "@prismshadow/penguin-library-model/model-catalog/client-protocols";
import { catalogThinkingLevelsFor } from "@prismshadow/penguin-library-model/model-catalog/seed";

/** A TOML table: a plain object, not an array. */
function isTable(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Go-owned connection URLs, including stored routes from before the MMSP switch. The
 * `token.penguin.ooo` origin and the `/api`, `/api/v1beta` and `/api/anthropic` paths are those
 * pre-MMSP routes, recognized only so they can be migrated: removed with the migration at the
 * 0.3.0 release preparation (see migratePenguinGoRoutes). The server's trusted Go origin
 * (`PENGUIN_GO_ORIGIN`) counts as Go's too.
 */
export function isPenguinGoEndpoint(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    const origins = ["https://go.penguin.ooo", "https://token.penguin.ooo"];
    if (process.env.PENGUIN_GO_ORIGIN) origins.push(new URL(process.env.PENGUIN_GO_ORIGIN).origin);
    return (
      origins.includes(url.origin) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      ["/api", "/api/v1", "/api/v1beta", "/api/anthropic"].includes(
        url.pathname.replace(/\/+$/, ""),
      )
    );
  } catch {
    return false;
  }
}

/**
 * Switches Go-managed routes (the group's and the rows' that point at a Penguin Go endpoint) to
 * MMSP, without network discovery. Other fields, other groups and user-redirected endpoints are
 * preserved.
 *
 * Two callers. Without `endpoint` it is a one-time migration of routes stored before the MMSP
 * switch (`google-genai` / `deepseek-official` on `token.penguin.ooo/api`), run in the server's
 * read path (ProjectConfigService.readTable) on every load — the server's alone since the
 * catalog left core, so a file read by the SDK alone is not migrated. With `endpoint`,
 * authorization and catalog sync apply the platform's MMSP endpoint, which also refreshes a
 * route that is already MMSP.
 *
 * Removal: at the 0.3.0 release preparation, by whoever prepares it, together with core's
 * migrateLegacyClientTypes (same release-notes condition). Takes out the no-`endpoint` call in
 * ProjectConfigService.readTable and the `endpoint === undefined` branch below, the pre-MMSP
 * origin and paths in isPenguinGoEndpoint, and the migration cases in server
 * `penguin-go-mmsp.test.ts` ("Penguin Go stored projects"); see
 * changelog/0.2.15/2026-10-12-backward-compatibility.md and
 * changelog/0.2.17/2026-10-15-backward-compatibility.md. The `endpoint` path stays.
 */
export function migratePenguinGoRoutes(table: Record<string, unknown>, endpoint?: string): number {
  if (!Array.isArray(table.models)) return 0;
  const providers = isTable(table.providers) ? table.providers : {};
  const groupValue = providers[PENGUIN_GO_PROVIDER_ID];
  const group = isTable(groupValue) ? groupValue : {};
  const nextRoute = (base: unknown, client: unknown): string | undefined => {
    if (!isPenguinGoEndpoint(base)) return undefined;
    if (
      endpoint === undefined &&
      client === "mmsp" &&
      new URL(base).pathname.replace(/\/+$/, "") === "/api/v1"
    )
      return undefined;
    return endpoint ?? PENGUIN_GO_BASE_URL;
  };
  const groupRoute = nextRoute(group.base_url, group.client_type);
  let updated = 0;
  const models = table.models.map((value) => {
    if (!isTable(value) || value.provider !== PENGUIN_GO_PROVIDER_ID) return value;
    const base = value.base_url ?? group.base_url;
    const target = nextRoute(base, value.client_type ?? group.client_type);
    if (
      target !== undefined &&
      ((value.client_type ?? group.client_type) !== "mmsp" || base !== target)
    ) {
      updated++;
      return { ...value, client_type: "mmsp", base_url: target };
    }
    if (
      groupRoute !== undefined &&
      !isPenguinGoEndpoint(base) &&
      value.client_type === undefined &&
      group.client_type !== undefined &&
      group.client_type !== "mmsp"
    ) {
      return { ...value, client_type: group.client_type };
    }
    return value;
  });
  if (groupRoute !== undefined && (group.client_type !== "mmsp" || group.base_url !== groupRoute)) {
    table.providers = {
      ...providers,
      [PENGUIN_GO_PROVIDER_ID]: { ...group, client_type: "mmsp", base_url: groupRoute },
    };
    if (updated === 0) updated = 1;
  }
  if (updated > 0) table.models = models;
  return updated;
}

/**
 * Generic chat clients that put a thinking level on the wire before PRFC-0040: every model on
 * them was offered all five positive tiers and sent `"medium"` unless told otherwise. The
 * official vendor clients sent one too (clamped by the client itself) and are handled from
 * CLIENT_PROTOCOLS; `openai-chat` sent none, and the non-chat clients never carried one.
 */
const LEGACY_THINKING_CLIENTS: ReadonlySet<string> = new Set([
  "openai-responses",
  "ant-messages",
  "google-genai",
  "mmsp",
  "openai-chat-vllm-adapter",
]);

/** The levels a row behaved as having before PRFC-0040, or `[]` where it sent no thinking level. */
function legacyThinkingLevels(routed: string | null): ThinkingLevelName[] {
  if (routed === null) return [];
  if (LEGACY_THINKING_CLIENTS.has(routed)) return [...POSITIVE_THINKING_LEVELS];
  if (routed.endsWith("-official")) return [...(CLIENT_PROTOCOLS[routed]?.thinkingLevels ?? [])];
  return [];
}

/**
 * Writes `thinking_levels` onto the `[[models]]` rows of a file from before PRFC-0040, so no
 * model loses the thinking it had when the opt-in `[]` default for relays took effect. A row that
 * already stores `thinking_levels` (any value, `[]` included) is left alone. For the rest:
 *
 * - a catalog preset still on its catalog route gets the catalog's levels (what Restore defaults
 *   writes), stored only where they differ from the protocol baseline;
 * - any other row whose protocol baseline is `[]` but whose client sent a thinking level before
 *   gets that behavior back (legacyThinkingLevels): all five positive tiers on the generic chat
 *   clients and the vLLM adapter, the client's own clamped set on an official client at a custom
 *   `base_url`. `openai-chat` rows and non-chat rows keep `[]`: nothing was sent for them before.
 *
 * Runs once per file: it stamps `thinking_levels_backfilled = true` at the top level, and a file
 * carrying the stamp is never touched again, so a row added or cleared afterwards keeps the
 * opt-in default. ProjectConfigService.writeRaw stamps every file it writes (new Projects
 * included), and core's typed loader carries the key through, so a CLI write does not re-arm it.
 * Returns whether the table changed (a file with nothing to backfill still gains the stamp).
 *
 * Removal: at the 0.3.0 release preparation, by whoever prepares it, together with
 * migratePenguinGoRoutes' no-`endpoint` path (same condition: the release notes tell users to
 * open each Project once on 0.2.x first). Takes out this function, its call in
 * ProjectConfigService.readTable, the stamp in ProjectConfigService.writeRaw, core's
 * THINKING_LEVELS_BACKFILLED_KEY passthrough, and the server `thinking-levels-backfill.test.ts`
 * suite; see changelog/unreleased/2026-12-03-backward-compatibility.md. A leftover stamp in a
 * file is harmless after removal (core's loader then drops it on the next typed write).
 */
export function migrateThinkingLevels(table: Record<string, unknown>): boolean {
  if (table[THINKING_LEVELS_BACKFILLED_KEY] === true) return false;
  const groups = parseProviderTable(table.providers) ?? {};
  if (Array.isArray(table.models)) {
    table.models = table.models.map((value) => {
      if (!isTable(value) || value.thinking_levels !== undefined) return value;
      if (typeof value.provider !== "string" || typeof value.model_id !== "string") return value;
      const eff = effectiveConnection(
        {
          provider: value.provider,
          modelId: value.model_id,
          ...(typeof value.client_type === "string" ? { clientType: value.client_type } : {}),
          ...(typeof value.base_url === "string" ? { baseUrl: value.base_url } : {}),
        },
        providerConnectionShape(groups[value.provider]),
      );
      const baseline = protocolThinkingLevels(value.model_id, eff.clientType, eff.baseUrl);
      const catalog = catalogThinkingLevelsFor(
        value.provider,
        value.model_id,
        eff.clientType,
        eff.baseUrl,
      );
      const levels =
        catalog ??
        (baseline.length > 0
          ? baseline
          : legacyThinkingLevels(routedClientType(value.model_id, eff.clientType ?? null)));
      if (sameLevels(levels, baseline)) return value;
      return { ...value, thinking_levels: levels };
    });
  }
  table[THINKING_LEVELS_BACKFILLED_KEY] = true;
  return true;
}

function sameLevels(a: readonly ThinkingLevelName[], b: readonly ThinkingLevelName[]): boolean {
  return a.length === b.length && a.every((level, i) => level === b[i]);
}
