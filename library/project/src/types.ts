/**
 * Browser-safe wire DTOs for `@prismshadow/penguin-library-project`.
 */
import type { SkippedPaths } from "@prismshadow/penguin-library-http/types";
import type {
  ProjectRole,
  ProjectSummary,
} from "@prismshadow/penguin-library-session/contract";
import type { TraceFileInfo } from "@prismshadow/penguin-library-trace/types";

export type { ProjectRole, ProjectSummary };

/**
 * What a command-policy hit does: `deny` refuses the call outright; `ask` puts it to a person
 * whatever the approval mode (deny-all still denies).
 */
export type CommandPolicyActionDto = "deny" | "ask";

/**
 * One rule of the sandbox command policy — plain project-editable data. The factory rules
 * are seeded into new projects and carry no special status thereafter: every rule can be
 * edited, disabled, or deleted.
 */
export interface CommandPolicyRuleDto {
  name: string;
  /** JavaScript regex source, matched against the whitespace-normalized command. */
  pattern: string;
  /** What the rule catches (free text). */
  description?: string;
  /** Per-rule switch, effective value (defaults on). */
  enabled: boolean;
  /** What a hit does; absent = `deny` (served only for an `ask` rule, as it is stored). */
  action?: CommandPolicyActionDto;
  /**
   * Read-only, served only for a stored rule whose pattern this server's engine cannot
   * compile: the engine's reason. Such a rule is skipped when commands are matched, so the
   * settings page marks it; a PUT ignores the field (and refuses the pattern).
   */
  patternError?: string;
}

/**
 * Per-Project sandbox command policy: rules for shell commands, evaluated ahead of the
 * approval mode while the policy is switched on (a `deny` hit is refused and an `ask` hit is put
 * to a person even under allow-all). Serves as the GET response and the PUT response.
 */
export interface CommandPolicyDto {
  /** Effective master switch: a stored `false` and an absent key are off, a value that is no boolean is on. */
  enabled: boolean;
  /** The effective rule list — the factory set when the project predates seeding and has none stored. */
  rules: CommandPolicyRuleDto[];
  /** The factory set, served for the settings UI's "restore defaults". */
  defaultRules: CommandPolicyRuleDto[];
  /**
   * What the file holds that could not be read, absent when all of it could: the switch as
   * written (the policy is on), a `rules` that is no list (the factory set applies), and the
   * rules without a pattern (they guard nothing). The next PUT writes the block anew.
   */
  unread?: { enabled?: string; rules?: string; noPattern?: string[] };
}

export interface MemberInfo {
  userId: string;
  role: ProjectRole;
  createdAt: string;
}

export interface SessionTracesResponse {
  files: TraceFileInfo[];
}

/** The members answer the member list and the add response carry. */
export interface MembersResponse {
  members: MemberInfo[];
}

export interface MemberAddRequest {
  /** Username of the user being granted access (owner invites by username). */
  userId: string;
}

export interface MemberAddResponse {
  member: MemberInfo;
}

/** The projects answer the list and the create/update responses carry. */
export interface ProjectsResponse {
  projects: ProjectSummary[];
}

export interface ProjectCreateRequest {
  /**
   * Semantic id, specified by the creator: `^[a-z][a-z0-9_-]{1,63}$`, immutable after creation.
   * Non-admins must prefix it with `<username>-` (the web input locks the prefix segment);
   * admins are unrestricted.
   */
  projectId: string;
  /** Display name; defaults to projectId. */
  name?: string;
}

export interface ProjectCreateResponse {
  project: ProjectSummary;
}

export interface ProjectUpdateRequest {
  /** New display name. The projectId itself is immutable — only this label can change. */
  name: string;
}

export interface ProjectUpdateResponse {
  project: ProjectSummary;
}

/**
 * DELETE /api/projects/:projectId when the deletion left files on disk (200; 204 when it left
 * nothing). The Project is deleted either way; what is named here are the entries of its folder
 * the operating system would not let the server remove, each with the OS's code.
 */
export type ProjectDeleteResponse = SkippedPaths;
