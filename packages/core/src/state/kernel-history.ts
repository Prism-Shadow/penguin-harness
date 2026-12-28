/**
 * Agent config kernel versions: which generation of the built-in defaults a stored
 * `system_config.yaml` is based on, and the per-tab hash record that lets the kernel update
 * (see kernel-update.ts) tell "still the old default" apart from "customized by the user".
 *
 * A kernel version is a date string (`YYYY-MM-DD`). It advances **manually** and only when
 * the built-in defaults change substantively: the pinned-hash test in
 * `core/test/kernel-version.test.ts` recomputes every tab hash and fails the build whenever
 * `defaultSystemConfig()` drifts from `KERNEL_HISTORY.current` — the failure message names
 * the tabs that moved and spells out the edit each one needs. Several changes on the same day
 * may reuse that day's version rather than taking a new one.
 *
 * The user's own edits never move a config between generations: matching is purely by value
 * hash, and a tab that matches no recorded default is conservatively treated as customized.
 */
import { createHash } from "node:crypto";

/**
 * The current kernel version — the generation stamp `defaultSystemConfig()` carries in
 * `kernel_version`, so newly created (and default-restored) configs record which generation
 * of defaults they materialized. The pinned-hash test fails the build whenever the defaults
 * change without it moving. (The reverse — moving it with no default change — is inert rather
 * than an error: nothing is keyed by version, so there is no table to fall out of sync with.)
 */
export const KERNEL_VERSION = "2026-12-28";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * The value a config carries at a dotted path, or `undefined` when any segment is missing or
 * is not a plain object (a hand-edited `tools:` with no value parses as null and reads as
 * missing here, exactly as it does on the write side).
 */
export function valueAtPath(root: unknown, path: readonly string[]): unknown {
  let current: unknown = root;
  for (const segment of path) {
    if (!isPlainObject(current)) return undefined;
    current = current[segment];
  }
  return current;
}

/**
 * The unit of kernel management: one **settings tab** of the Web App's Agent settings page
 * (`library/agent/src/web/agents/agent-settings-page.tsx`), and the config paths it owns. A tab is
 * matched, advanced and kept **whole** — the granularity is deliberately coarse, so a user who
 * edits one field of a tab keeps that entire tab until they restore defaults.
 *
 * Two things the page shows are absent on purpose:
 *
 * - `overview` holds name / description / the Agent State version — identity and user data the
 *   kernel never writes, alongside the Kernel section itself.
 * - the tools tab also hosts `tools.mcpServers`, which is user data; only `tools.builtin` is
 *   kernel-managed, so an MCP Server the user configured survives even a wholesale advance.
 *
 * The order is the page's own tab order, so a reported `advanced` / `kept` list reads in the
 * order the tabs appear.
 */
export const KERNEL_TABS = {
  prompt: ["system_prompt"],
  runtime: ["max_turns", "model", "compaction"],
  tools: ["tools.builtin"],
  skills: ["skills"],
  memory: ["memory"],
  vault: ["vault"],
  schedules: ["schedules"],
} as const satisfies Readonly<Record<string, readonly string[]>>;

/** A kernel-managed settings tab. */
export type KernelTab = keyof typeof KERNEL_TABS;

/** Every kernel-managed tab, in the settings page's tab order. */
export const KERNEL_TAB_KEYS = Object.keys(KERNEL_TABS) as readonly KernelTab[];

/**
 * Canonical JSON: object keys sorted recursively (arrays keep order, `undefined` properties
 * dropped), so the hash is insensitive to key order — a YAML round-trip or a hand edit that
 * only reorders keys still counts as the same value.
 */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  if (isPlainObject(value)) {
    const parts = Object.keys(value)
      .sort()
      .filter((key) => value[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`);
    return `{${parts.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** sha256 hex of a value's canonical JSON — the unit of comparison for kernel matching. */
export function hashKernelValue(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");
}

/**
 * A tab's hash over a config: sha256 of `{ ownedPath: value }` across the paths the tab owns
 * that the config actually carries — so an extra key the user added anywhere inside the tab
 * changes it, and the tab is then kept rather than overwritten.
 *
 * `null` when the config carries none of them: the tab is **absent** (a config predating the
 * section, or one that never had it), and a kernel update materializes it from the defaults.
 */
export function kernelTabHash(config: unknown, tab: KernelTab): string | null {
  const owned: Record<string, unknown> = {};
  let present = false;
  for (const path of KERNEL_TABS[tab]) {
    const value = valueAtPath(config, path.split("."));
    if (value === undefined) continue;
    owned[path] = value;
    present = true;
  }
  return present ? hashKernelValue(owned) : null;
}

/** `{ tab: sha256 }` over a config's kernel-managed tabs; a tab the config lacks is omitted. */
export function computeKernelTabHashes(config: unknown): Partial<Record<KernelTab, string>> {
  const hashes: Partial<Record<KernelTab, string>> = {};
  for (const tab of KERNEL_TAB_KEYS) {
    const hash = kernelTabHash(config, tab);
    if (hash !== null) hashes[tab] = hash;
  }
  return hashes;
}

/** A `YYYY-MM-DD` stamp as one comparable day number (month and day may be unpadded), or null when it is no date. */
function stampDay(stamp: string): number | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(stamp);
  return m === null ? null : Number(m[1]) * 10_000 + Number(m[2]) * 100 + Number(m[3]);
}

/**
 * Whether a stored kernel stamp is behind the current one: a missing stamp (every config
 * from before the mechanism) always counts as outdated; dates compare as dates, so a stamp
 * from a *newer* build (e.g. after a downgrade) does not, and an unpadded month or day cannot
 * sort out of order. A stamp that is no date keeps the plain string comparison it always had.
 */
export function isKernelOutdated(kernelVersion: string | null | undefined): boolean {
  if (typeof kernelVersion !== "string") return true;
  const stored = stampDay(kernelVersion);
  const current = stampDay(KERNEL_VERSION);
  if (stored !== null && current !== null) return stored < current;
  return kernelVersion < KERNEL_VERSION;
}

/**
 * Each tab's hash under today's built-in defaults — the **drift anchor**. The pinned-hash
 * test compares this against `computeKernelTabHashes(defaultSystemConfig())` and fails the
 * build on any difference, which is the mechanical definition of "the defaults changed
 * substantively, bump the kernel". A kernel update never consults it as history: a stored tab
 * equal to the current default short-circuits before any lookup.
 *
 * **Advancing the kernel** — what the pinned-hash test asks for when a default changes, and
 * the whole of the appending workflow. Set `KERNEL_VERSION` to today's date (a second change
 * the same day reuses it), then, per tab the test names, with the hashes from
 * `computeKernelTabHashes(defaultSystemConfig())`: append the tab's **old** hash here to the
 * end of its `KERNEL_SUPERSEDED_TAB_HASHES` entry (creating the entry if this is its first
 * change), then write the new hash in. Then add a line to the generation list below saying
 * what moved. Never edit a hash already superseded: it is a frozen record of what shipped.
 *
 * The generations behind the record, oldest first (the dates are kernel versions; matching is
 * purely by hash, so a stored date never has to line up with anything):
 *
 * - `2026-08-10` — the generation *before* the prompt-injection toggles (PR #257): no `vault`
 *   / `skills` / `schedules` sections, and the default template carried the hardcoded legacy
 *   # Vault / # Skills sections instead of the `{{VAULT}}` / `{{SKILLS}}` / `{{SCHEDULES}}`
 *   placeholders. The date is a retroactive label (configs of that era carry no stamp). This
 *   is where the record starts; anything older cannot be reconstructed at all — those tabs
 *   match no recorded hash and are conservatively kept, with restore-default-config as the
 *   recourse. Only the prompt tab has a hash here: the three missing sections are absent
 *   rather than superseded, and the runtime / tools / memory tabs still shipped what the
 *   toggles generation shipped.
 * - `2026-08-11` — the toggles generation: the `vault` / `skills` / `schedules` sections
 *   appeared and `system_prompt` took the placeholder template (prompt tab).
 * - `2026-08-18` — `run_subagent` gained the optional `thinking_level` argument (issue #306):
 *   the tools tab moved.
 * - `2026-08-19` — the `max` thinking level joined the ladder, widening `run_subagent`'s
 *   `thinking_level` enum: the tools tab moved again.
 * - `2026-08-20` — the seeded `compaction.max_context_length` rose to 256000, with the
 *   per-model `context_window` cap as its backstop: the runtime tab moved.
 * - `2026-08-21` — background execution: `exec_command` / `run_subagent` gained
 *   `run_in_background`, `input_command`'s empty-poll default became 120000ms, and the
 *   `kill_command` / `kill_subagent` tools joined the set, moving the tools tab; alongside
 *   them the memory prompt was reworded to name when a fact is worth saving (PR #397), moving
 *   the memory tab.
 * - `2026-08-24` — the kill notion left: `kill_command` folded into `input_command` as its
 *   `kill` parameter, `kill_subagent` was removed outright (a subagent session is never
 *   destroyed — `input_subagent` resumes a released id), and `input_subagent` gained `abort`
 *   and now returns the subagent's latest reply: the tools tab moved.
 * - `2026-08-26` — the schedules prompt's default target became the Session the
 *   model is already in (`session_id` taken from the Environment section) instead of a fresh
 *   Session per trigger, alongside the hygiene line that bounds a self-directed recurring task
 *   and the carve-outs from the new default (an open-ended reminder keeps no `end_at`, work
 *   that must outlive the conversation takes the new-Session form, and a subagent omits the
 *   field): the schedules tab moved.
 * - `2026-09-01` — `model.timeoutMs` rose to 300000: the value is the idle budget between
 *   upstream events, and a model that keeps its reasoning off the wire spends its whole
 *   thinking phase inside the wait for the first one, which 120000 cut short. The runtime tab
 *   moved.
 * - `2026-09-03` — the default system prompt's # File system section gained a
 *   search-scope rule: searches run from `CWD` down, never `find /` and never across the
 *   user's home or the whole filesystem, and a path that does not resolve is narrowed by
 *   reasoning about the project's layout instead of by widening the root. The prompt tab
 *   moved.
 * - `2026-09-10` — image reading folded into `read_file`: the `read_image` /
 *   `describe_image` entries left the set, `read_file` gained the optional `prompt` argument,
 *   an image-aware description and a 60000 timeout, and `input_command`'s timeout aligned
 *   with `exec_command` at 120000 (its empty-poll default became 110000): the tools tab
 *   moved.
 * - `2026-09-11` — the default system prompt gained its guardrails against loops
 *   and unverified deliverables ("cannot resolve" means the same error after three different
 *   fixes, ambiguity is asked about only after the files were checked, names are never
 *   guessed, independent tool calls go out together, commands run non-interactively,
 *   verification uses the project's own commands, a PLAN.md step is verified before the next,
 *   a web app is scaffolded by CLI and fetched before it is presented), a new # Output section
 *   between # Constraints and # Stop rules (lead with the outcome, plain words rather than
 *   tool names, files named by backticked workspace-relative path — moved here from # File
 *   system — links never in code formatting, a final answer that stands on its own, a
 *   one-sentence refusal), one specific question with options, and doing the work rather than
 *   pasting it. The prompt tab moved.
 * - `2026-10-10` — `read_file`'s description stopped naming `prompt`: assembly now hands that
 *   argument to text-only models only (see selectBuiltinToolsForModel), so the description
 *   leaves it to its own schema entry. The tools tab moved.
 * - `2026-10-11` — the # System markers section explains the `[request_error]` line
 *   that closes a `[turn_retried]` or `[turn_aborted]` block after a failed request: read the
 *   quoted error before carrying on, change course if it names something fixable. The prompt
 *   tab moved.
 * - `2026-10-14` — the prompt avoids repeating code from generated files, separates
 *   framework reuse from the React preference, and drops the redundant library-availability
 *   clause. The prompt tab moved.
 * - `2026-10-19` — `model.timeoutMs` rose to 600000: some relays consume a model's
 *   thinking stream upstream and send nothing until the answer starts, so the whole thinking
 *   phase lands in the wait for the first event again, and 300000 cut long ones short. The
 *   runtime tab moved.
 * - `2026-11-09` — `# Tool use` gains the go-ahead rule: hard-to-undo and
 *   outward-facing actions need the user's go-ahead in this conversation unless authorized
 *   durably; a yes covers only its own step; look before destroying. The prompt tab moved.
 * - `2026-11-10` — the memory prompt names the scripts a fact keeps and gained its
 *   **Scripts:** paragraph: a program the model would otherwise rewrite sits in a folder named
 *   after the fact it serves, any number of files, listed with relative links in that fact's own
 *   body and never in `MEMORY.md`, run through its interpreter by absolute path, and read before
 *   running one this Session did not write. The memory tab moved.
 * - `2026-11-11` — compaction hands files to the next context: the new
 *   `compaction.max_rounds` (8) caps the tool rounds the harness allows a summarize compaction,
 *   counted by the harness, and the default compaction prompt asks for a summary in fixed
 *   sections, with hand-off files under the Session's scratchpad (`{{SCRATCHPAD_DIR}}`), each
 *   under a new name, written in the same reply when it can, aiming at about three tool rounds
 *   and naming no limit. The runtime tab moved. Never released; only dev builds carry it.
 * - `2026-11-12` — the compaction's texts are configuration: `compaction.reminder`
 *   (the line after each tool round) and `compaction.handoff_note` (the note a context opens
 *   with when no summary could be had) joined the section, and the prompt no longer says the
 *   harness lists the tool calls it ran under the summary. The runtime tab moved.
 * - `2026-11-23` — the subagent tools describe addressing an authorized child
 *   Session by its full ID or an unambiguous suffix. The tools tab moved.
 * - `2026-11-25` — `# Suggested workflows` asks the agent, before coding in a git
 *   repository, to check whether it is behind its remote and stop to ask the user whether to
 *   update to the latest commit before making changes. The prompt tab moved.
 * - `2026-11-26` — `# Success criteria`, `# Stop rules` and `# Tool use` refine
 *   deliverable verification, low-cost failure narrowing, early candidate saving, unattended
 *   Debian installs, independent services and background command completion. The prompt tab moved.
 * - `2026-12-10` — the seeded `model.max_tokens` rose from 32000 to 128000, with the
 *   model's own output limit and the (assumed) window as its per-request clamps (issue #2122).
 *   The runtime tab moved.
 * - `2026-12-18` — long work goes to the background: `# Tool use` gains the rule
 *   that anything likely to take more than a minute or two starts with `run_in_background`,
 *   the agent keeps working or answers the user instead of polling to wait, ends the turn with
 *   a status when only waiting is left (a subagent waits for its own background work instead),
 *   and keeps foreground `run_subagent` for short subtasks; the command and subagent tool
 *   descriptions say which calls report their completion on their own, and `input_subagent`
 *   describes messaging a subagent as fire-and-forget (a prompted call returns once delivered,
 *   `yield_time_ms` governs empty polls only). `# Suggested workflows` makes related follow-up work
 *   continue the existing subagent and only independent work start a new one, and
 *   `run_subagent` says every call creates a new session, pointing to `input_subagent`.
 *   `run_subagent.yield_time_ms` defaults to 60000 (was 300000), and a round still running at
 *   that deadline continues in the background and reports on its own. The prompt and tools
 *   tabs moved. The runtime tab also returned to a 32000-token output ceiling. A second change
 *   the same day reused the version: `# Tool use` points at `penguin session subagents` to see
 *   which subagents are still running, and the first 2026-12-18 prompt hash joined the
 *   superseded list so agents created on it advance.
 * - `2026-12-25` — new Agents omitted `compaction.max_context_length` alone (PRFC-0045), for a
 *   threshold derived from the active model's window. The runtime tab moved.
 * - `2026-12-28` (current) — `defaultSystemConfig()` omits `compaction` altogether, so newly
 *   created Agents inherit the Project's `[compaction]` defaults and the automatic model-derived
 *   threshold (PRFC-0045 / PRFC-0046). Update kernel deletes legacy seeded `compaction` blocks on
 *   untouched Runtime tabs while preserving customized Runtime tabs whole. The runtime tab moved.
 */
export const KERNEL_DEFAULT_TAB_HASHES: Readonly<Record<KernelTab, string>> = {
  prompt: "c6612a40e89b1ee04c0c7bf642f29c29e2c4833176af34ac6136d1ca8b1f3740",
  runtime: "1194cc3ff9789f17b5743be5bee9376fb55d443462017af8b7e2f0ce51e722e3",
  tools: "8b84950d95905f162cb9cd8c2829710954a920184db618b92eb337eba0a7a98d",
  skills: "7e343aa692e5eaeadfc8add6bb375fb50ac33ef81ebe460490fc219b0f3d707f",
  memory: "a9614cd7bd07f576edbcfc311c32c2fa40a57807a26e069a90c3e526dac272b6",
  vault: "19bd36a6d4ab442b66583c423450602b817990a9a79bafa21c9b6137fb6b47d8",
  schedules: "c722922eca13a83400d92924e4d1aa8b09964b4081261be81e5149f0eae1119d",
};

/**
 * Per tab, the hashes *earlier* kernels shipped, oldest first, the current default excluded.
 * **The only hashes that can decide anything**: a stored tab hitting one is an old default the
 * user never edited, so the whole tab advances instead of being kept.
 *
 * These are literals, **frozen once written** — they must keep matching what old
 * `system_config.yaml` files actually contain even as the defaults evolve, exactly like the
 * LEGACY_* template constants in default-config.ts. A tab whose defaults never changed does
 * not appear here; nor does one that simply did not exist yet, since a config predating a
 * section carries no such tab at all and is materialized on absence rather than matched.
 */
export type KernelSupersededTabHashes = Readonly<Partial<Record<KernelTab, readonly string[]>>>;

export const KERNEL_SUPERSEDED_TAB_HASHES: KernelSupersededTabHashes = {
  prompt: [
    "99b8babb72d95c636a2c2893b657ac9c92d60c270a2e04e346b35b1fb720c932", // the pre-toggles template, with the hardcoded # Vault / # Skills sections (before #257)
    "048198c37b8d7840352c225fdfcb15baf2679973c6eab4bf400d492daf6ce254", // the toggles template, before the # File system search-scope rule
    "f9576833f73192d69c962bf21bd2049d0c8f5389ba4b9700ca9bd95ea545d3b0", // the search-scope template, before the 2026-09-11 guardrails and interaction rules
    "9b2b54a241c7b8ac92faf7177d6f42c9c87b54f2e6d89411b37c53e5061ca515", // the guardrails template, before # System markers explained the [request_error] line
    "07392a2f034d869c4e1d42a1668378d267dca68a10a84605441d9c2afb4d038e", // before concise file delivery and separate framework guidance
    "c1ce239d2ef23ef533b5f00d3ed453e98bd7eb66ac8af9916fd0a5281455effb", // before the go-ahead rule in # Tool use
    "3ab519fe2fb0394ffe061eb239d70dfbd21fa27e413f25cebaf73e9b307d0077", // before the git-freshness check in # Suggested workflows
    "9b5d45852b04fe8a7edbd6a32692215a23b21ea4599bd3af756ba24c857a2595", // before the deliverable-verification and tool-execution refinements
    "737cebfe1ff5a46dc7dd5670713285f09b10741f9f6fa4e42f90b569e41f180b", // before long work went to the background
    "9d05db7e26d911925cce56094293ca63b6d553dde32d6f0294b2368b38ce726f", // 2026-12-18 as first shipped, before # Tool use named `penguin session subagents`
  ],
  runtime: [
    "808ae1d1b544f46daff4f59f1e62357b89a61f60803061e86b10635616e0102c", // compaction.max_context_length was 128000, before the rise to 256000
    "c952d44ecdd6790e17f02bc1b5056118b56ec7f0987dc2cbe950f6051fddbd20", // model.timeoutMs was 120000, before the rise to 300000
    "5dfea06a5e801950c24f44f5527e62435ae4facc311a6587e53aa69983ab0346", // model.timeoutMs was 300000, before the rise to 600000
    "83cffc520d74ff6b307a1371b8e770a1986436ef0632e9f5146fec1a3dc67134", // the compaction prompt before hand-off files and harness-counted rounds, no `max_rounds`
    "25fc6f157b7de4999b70efe3419eff984a7c4c1a650ecd8c140d51d7fea8788f", // dev builds only: `max_rounds` and hand-off files, before `reminder` and `handoff_note`
    "ea473894e946ef747bcf43b7d1fe4167a1e0007f5d71bd1dc9659ce41393d692", // model.max_tokens was 128000, before the return to 32000
    "9ab165938ad24e6f4471495826c0fcf941fbf706fad1d598eefe5deee80f5045", // seeded `compaction` block (256000 / summarize / prompt / reminder / handoff_note), before PRFC-0046 omitted it so Project defaults apply
    "92c6b8547f37e2adcf19e3a138e3053ee22a51aba8d23f05dccae29e970bada4", // the same block without `max_context_length` (PRFC-0045)
  ],
  tools: [
    "238440586ad2e075bde04948cf8dc9876301da538aafeb8926cd9c6a5738081b", // before run_subagent's `thinking_level` (#306)
    "c719f2fe8a25bc5c644a4e1a78d26cf960dd0561efc453614af2e395000ed4de", // before `max` joined the ladder
    "074248073c5fe89537ff257cc5d5662159288fc79ede7703eded6b440b4e38e9", // before background execution and the kill tools
    "8bbd336ff1f3fc283c4e11e54d43dd2bfe4ba2458577bf9eb3b6e3d7be4f3cde", // before the kill tools folded into the input tools
    "c24bcf47b1377e9da4dcfb69a1f7240dcdbfff2d420df5db0a5eaec2b7d4087d", // before the image tools folded into read_file
    "a5e067fe58899be651c3c0541f587b2d5999030dc3008a39737a8fe21f5f7a23", // read_file's description named `prompt`, before the argument went text-only
    "3ee93edff7292412e9b0bbaff6cc64ee53127299450e6738fbd2e7448e148d5b", // before using the child Session ID as its address
    "8a5bc6ee7233d992aa09448e71533234b306daa637d2018d9a5785b950d743cc", // before the tools said which background work reports on its own
  ],
  memory: [
    "c28acdda755552967cd0c99ba4ced407eddfa843b3dce228a965da4674676dc7", // before #397 named when a fact is worth saving
    "53d190390829cc0132bb12e468a6891f2e0576ec0c4022a9b4a5d9233666900d", // before the scripts paragraph
  ],
  // The schedules prompt before a scheduled task defaulted to the current Session.
  schedules: ["79123643abd445c8540696c3e4395d9582cfa662bed2e5f879dd859fa09715f2"],
};

/**
 * Whether a stored tab hash is a *superseded* default — an old built-in tab the user never
 * edited, which a kernel update rewrites from the current defaults. The current default is
 * deliberately not a match: the update has already short-circuited on it by the time it asks.
 */
export function isSupersededTab(
  tab: KernelTab,
  hash: string,
  superseded: KernelSupersededTabHashes = KERNEL_SUPERSEDED_TAB_HASHES,
): boolean {
  return superseded[tab]?.includes(hash) ?? false;
}
