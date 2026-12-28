/**
 * The user's consent to what an Agent's hooks run (PRFC-0058).
 *
 * An Agent is GUARDED from the first time this server reads its hooks while a package with
 * `consent: true` is among them. What is in `agent_state/hooks/` at that moment goes on running;
 * from then on a context runs only what is kept here, in web.db, and never what is in the folder:
 * an Agent writes there with the same tools as anywhere else. A folder that differs becomes a
 * proposal, like one made through the API, and the version agreed to keeps running until the user
 * has decided. A version the user declines is taken out of the folder again. The switch that turns
 * an Agent's hooks off (`hooks.enabled` in `system_config.yaml`) is kept the same way, under a name
 * no package can have; a change to it that the user did not make is put back in the file at once.
 *
 * The scripts run from a copy beside `agent_state` (`<agent dir>/agreed_hooks/<package>/<hash>`),
 * checked against the kept content before every run and put back when it differs. The copy is for
 * Node to load from, not a place of trust.
 *
 * Only a person decides. The routes check that (auth's requirePerson); this service takes the
 * user's id as given. It is no boundary against a process that runs as the server's own account
 * outside the sandbox: that one can write web.db.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  agentDir,
  assertSafeSkillFile,
  hooksDir,
  isIconFileName,
  readHooksEnabled,
  removeHook,
  replaceSkillDirectory,
  writeHooksEnabled,
} from "@prismshadow/penguin-core";
import type { HostedHook } from "@prismshadow/penguin-core";
import { Component, Interface, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { Paths } from "@prismshadow/penguin-library-http/host-ports";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { ProjectEvents } from "@prismshadow/penguin-library-project";
import type { Clock } from "@prismshadow/penguin-library-sys";
import {
  filesOf,
  hashOf,
  manifestOf,
  readPackage,
  settingsFor,
  touchesOf,
  unshowable,
} from "./hook-content.js";
import type { HookContent } from "./hook-content.js";
import type { HookConsentView, HookProposalItem, HookProposalStatus } from "./types.js";

/** How many proposals of one Agent may wait at a time; more would bury the ones that matter. */
const MAX_WAITING = 10;
/** How many decided proposals the page lists. */
const DECIDED_SHOWN = 10;

interface AgreedPackage {
  /** null = agreed to be gone; kept for `previous`. */
  content: HookContent | null;
  /** What the last decision replaced; absent when there is nothing to go back to. */
  previous?: HookContent | null;
  /** The files an undo took back, by hash: a Task that still has them runs them no more. */
  undone?: string;
  by: string | null;
  at: string;
}

interface Guard {
  guarded: boolean;
  packages: Record<string, AgreedPackage>;
}

interface ProposalRow {
  id: string;
  package: string;
  sessionId: string | null;
  baseHash: string;
  hash: string;
  content: HookContent | null;
  says: { title: string; why: string };
  found: boolean;
  status: HookProposalStatus;
  createdAt: string;
  decidedAt: string | null;
}

export interface HookProposalInput {
  package: string;
  /** The whole new content of the package's files; absent = they stay. null = remove the package. */
  files?: Record<string, string> | null;
  settings?: Record<string, number>;
  title: string;
  why: string;
  sessionId?: string;
}

@Interface()
export abstract class HookConsent {
  /** Core's seam: the packages a context of the Agent runs, or null for an Agent that is not guarded. */
  abstract hostedHooks(agent: { projectId: string; agentId: string }): Promise<HostedHook[] | null>;
  abstract view(projectId: string, agentId: string): Promise<HookConsentView>;
  abstract propose(projectId: string, agentId: string, input: HookProposalInput): Promise<string>;
  /** `shown` and `base` are the hashes of what the user was looking at. */
  abstract accept(
    projectId: string,
    agentId: string,
    id: string,
    shown: { hash: string; base: string },
    by: string,
  ): Promise<void>;
  abstract decline(projectId: string, agentId: string, id: string, by: string): Promise<void>;
  abstract undo(
    projectId: string,
    agentId: string,
    name: string,
    current: string,
    by: string,
  ): Promise<void>;
  abstract changeSettings(
    projectId: string,
    agentId: string,
    name: string,
    settings: Record<string, unknown>,
    by: string,
  ): Promise<void>;
  abstract setGuarded(projectId: string, agentId: string, on: boolean, by: string): Promise<void>;
  /** After the user installed, imported or removed packages themselves: what is in the folder is what they chose. */
  abstract agreeToFolder(
    projectId: string,
    agentId: string,
    names: readonly string[],
    by: string,
  ): Promise<void>;
  /**
   * The Agent's settings were written with this value of its hook switch: `by` a person, whose
   * choice it is, or (null) by a program, whose change waits for the user.
   */
  abstract switched(
    projectId: string,
    agentId: string,
    on: boolean,
    by: string | null,
  ): Promise<void>;
  /**
   * A new Agent takes this id: nothing agreed to for an earlier one counts for it. One that a
   * program made in the place of a guarded Agent stays guarded, so all its hooks wait: deleting
   * the Agent and importing it again is no way round the user.
   */
  abstract forget(projectId: string, agentId: string, byPerson: boolean): void;
  /** The same for a whole Project that is being deleted, and for whatever takes its id later. */
  abstract deleteProject(projectId: string, byPerson: boolean): void;
}

/** The switch among the packages: its content is the one setting `enabled`, 0 or 1. */
const SWITCH = "hooks.enabled";
const switchAt = (on: boolean): HookContent => ({ files: {}, settings: { enabled: on ? 1 : 0 } });

const conflict = (code: string, message: string) => new HttpError(409, code, message);

const filesHash = (content: HookContent) => hashOf({ ...content, settings: {} });

@Component({ name: "HookConsentService" })
export class HookConsentService implements HookConsent {
  @Use() private readonly db!: Db;
  @Use() private readonly paths!: Paths;
  @Use() private readonly clock!: Clock;
  @Use() private readonly projectEvents!: ProjectEvents;

  async hostedHooks(agent: { projectId: string; agentId: string }): Promise<HostedHook[] | null> {
    const { projectId, agentId } = agent;
    const guard = await this.look(projectId, agentId);
    if (guard === null) return null;
    if (!isOn(guard)) return [];
    const hooks: HostedHook[] = [];
    for (const [name, agreed] of Object.entries(guard.packages)) {
      if (agreed.content === null) continue;
      const { content } = agreed;
      const files = filesHash(content);
      const dir = path.join(this.runDir(projectId, agentId, name), files.slice(0, 16));
      const manifest = manifestOf(name, content, dir);
      if (manifest === null) continue;
      hooks.push({
        ...manifest,
        dir,
        files: content.files,
        beforeRun: async () => {
          const now = this.guard(projectId, agentId)?.packages[name];
          if (now?.content === null || now?.undone === files) {
            throw new Error("the user took this hook back; it runs no more");
          }
          // What runs is `files`, so a copy that cannot be put right (a program keeps writing to
          // it) does not keep a hook from running.
          await this.putBack(dir, content).catch(() => undefined);
          return { settings: this.settingsNow(projectId, agentId, name) };
        },
      });
    }
    return hooks.sort((a, b) => a.name.localeCompare(b.name));
  }

  async view(projectId: string, agentId: string): Promise<HookConsentView> {
    const guard = await this.look(projectId, agentId);
    if (guard === null) return { guarded: false, proposals: [], packages: [] };
    const rows = this.db
      .prepare(
        `SELECT * FROM hook_proposals WHERE project_id = ? AND agent_id = ? AND status != 'replaced'
         ORDER BY status != 'pending', COALESCE(decided_at, created_at) DESC, rowid DESC LIMIT ?`,
      )
      .all(projectId, agentId, MAX_WAITING + DECIDED_SHOWN)
      .map((row) => rowOf(row as Record<string, unknown>));
    const packages = await Promise.all(
      packagesOf(guard).map(async ([name, agreed]) => {
        const manifest = agreed.content === null ? null : this.manifest(name, agreed.content);
        const folder = await this.folder(projectId, agentId, name);
        const values = agreed.content?.settings ?? {};
        return {
          name,
          hash: hashOf(agreed.content),
          installed: agreed.content !== null,
          changedAt: agreed.at,
          canUndo: agreed.previous !== undefined,
          // The folder holds something else than what runs, and it cannot be put to the user.
          ...(folder.problem !== undefined ? { problem: folder.problem } : {}),
          settings: Object.entries(manifest?.settings ?? {}).map(([key, declared]) => ({
            name: key,
            ...declared,
            value: values[key] ?? declared.default,
          })),
        };
      }),
    );
    return {
      guarded: true,
      proposals: rows.map((row) => this.item(row, guard)),
      packages: packages.sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  async propose(projectId: string, agentId: string, input: HookProposalInput): Promise<string> {
    const guard = await this.look(projectId, agentId);
    if (guard === null) {
      throw conflict("hook_consent_off", "This Agent's hooks do not take the user's consent.");
    }
    const { package: name } = input;
    const base = guard.packages[name]?.content ?? null;
    let content: HookContent | null = null;
    if (input.files !== null) {
      if (input.files === undefined && base === null) {
        throw new HttpError(400, "bad_request", `There is no hook package ${name} to change.`);
      }
      try {
        for (const rel of Object.keys(input.files ?? {})) assertSafeSkillFile(rel);
      } catch (err) {
        throw new HttpError(400, "bad_request", (err as Error).message);
      }
      const kept = base ?? { files: {}, settings: {} };
      const next = input.files === undefined ? kept : { files: input.files, settings: {} };
      const manifest = this.manifest(name, next);
      if (manifest === null) {
        throw new HttpError(400, "bad_request", "files must hold a hooks.json that is an object.");
      }
      const commands = [...manifest.stop, ...manifest.pre_tool_use, ...manifest.user_prompt];
      const missing = commands.find(
        (cmd) => next.files[path.posix.normalize(cmd.command)] === undefined,
      );
      if (commands.length === 0 || missing !== undefined) {
        throw new HttpError(400, "bad_request", "hooks.json must name scripts that are in files.");
      }
      const settings = settingsFor(manifest, { ...kept.settings, ...input.settings });
      content = { ...next, settings };
      const problem = input.files === undefined ? null : unshowable(content);
      if (problem !== null) throw new HttpError(400, "not_showable", `Refused: ${problem}.`);
    }
    if (hashOf(content) === hashOf(base)) {
      throw conflict("no_change", "That is what already runs.");
    }
    if (this.known(projectId, agentId, name, hashOf(base), hashOf(content))) {
      throw conflict(
        "hook_proposed_before",
        "That waits for the user already, or they declined it.",
      );
    }
    return this.add(projectId, agentId, {
      package: name,
      base,
      content,
      says: { title: input.title, why: input.why },
      sessionId: input.sessionId ?? null,
      found: false,
    });
  }

  async accept(
    projectId: string,
    agentId: string,
    id: string,
    shown: { hash: string; base: string },
    by: string,
  ): Promise<void> {
    const row = this.waiting(projectId, agentId, id);
    const guard = this.guard(projectId, agentId);
    const now = guard === null ? null : agreedIn(guard, row.package);
    // Three witnesses of one content: what the row was stored as, what it holds, what was on screen.
    if (hashOf(row.content) !== row.hash || shown.hash !== row.hash) {
      throw conflict("hook_proposal_changed", "The proposal is not the one that was shown.");
    }
    if (hashOf(now) !== row.baseHash || shown.base !== row.baseHash) {
      throw conflict("hook_changed_since", "The hook has changed since this was proposed.");
    }
    if (guard === null) throw conflict("hook_consent_off", "Consent is off for this Agent.");
    this.decided(id, "accepted", by);
    await this.agree(projectId, agentId, row.package, row.content, by);
  }

  async decline(projectId: string, agentId: string, id: string, by: string): Promise<void> {
    const row = this.waiting(projectId, agentId, id);
    this.decided(id, "declined", by);
    if (row.found && row.package !== SWITCH) {
      const agreed = this.guard(projectId, agentId)?.packages[row.package]?.content ?? null;
      await this.writeFolder(projectId, agentId, row.package, agreed);
    }
    this.changed(projectId, agentId);
  }

  async undo(
    projectId: string,
    agentId: string,
    name: string,
    current: string,
    by: string,
  ): Promise<void> {
    const agreed = this.guard(projectId, agentId)?.packages[name];
    if (agreed?.previous === undefined) {
      throw conflict("nothing_to_undo", `There is nothing to undo for ${name}.`);
    }
    if (hashOf(agreed.content) !== current) {
      throw conflict("hook_changed_since", "The hook has changed since the page was read.");
    }
    await this.agree(projectId, agentId, name, agreed.previous, by, true);
  }

  async changeSettings(
    projectId: string,
    agentId: string,
    name: string,
    settings: Record<string, unknown>,
    by: string,
  ): Promise<void> {
    const content = (await this.look(projectId, agentId))?.packages[name]?.content;
    if (content === null || content === undefined) {
      throw new HttpError(404, "not_found", `Hook package is not installed: ${name}`);
    }
    const next = settingsFor(this.manifest(name, content), { ...content.settings, ...settings });
    await this.agree(projectId, agentId, name, { ...content, settings: next }, by);
  }

  async setGuarded(projectId: string, agentId: string, on: boolean, by: string): Promise<void> {
    const guard = this.guard(projectId, agentId);
    if ((guard?.guarded ?? false) === on) return;
    // Turned on, the folder is what runs already; turned off, the folder is what runs from now on.
    const packages = on ? await this.baseline(projectId, agentId, by) : (guard?.packages ?? {});
    this.save(projectId, agentId, { guarded: on, packages });
    this.db
      .prepare(
        "UPDATE hook_proposals SET status = 'replaced' WHERE project_id = ? AND agent_id = ? AND status = 'pending'",
      )
      .run(projectId, agentId);
    this.changed(projectId, agentId);
  }

  async agreeToFolder(
    projectId: string,
    agentId: string,
    names: readonly string[],
    by: string,
  ): Promise<void> {
    for (const name of names) {
      // The first package that asks for consent brings the Agent under it here.
      if ((await this.look(projectId, agentId)) === null) return;
      const { content, problem } = await this.folder(projectId, agentId, name, true);
      if (problem !== undefined) continue;
      if (content === null && !this.guard(projectId, agentId)?.packages[name]?.content) continue;
      await this.agree(projectId, agentId, name, content, by);
    }
  }

  async switched(
    projectId: string,
    agentId: string,
    on: boolean,
    by: string | null,
  ): Promise<void> {
    const guard = by === null ? null : this.guard(projectId, agentId);
    if (by === null || guard?.guarded !== true) {
      await this.look(projectId, agentId);
    } else if (isOn(guard) !== on) {
      await this.agree(projectId, agentId, SWITCH, switchAt(on), by);
    }
  }

  forget(projectId: string, agentId: string, byPerson: boolean): void {
    const guarded = this.guard(projectId, agentId)?.guarded === true;
    for (const table of ["hook_consent", "hook_proposals"]) {
      this.db
        .prepare(`DELETE FROM ${table} WHERE project_id = ? AND agent_id = ?`)
        .run(projectId, agentId);
    }
    if (guarded && !byPerson) this.save(projectId, agentId, { guarded: true, packages: {} });
  }

  deleteProject(projectId: string, byPerson: boolean): void {
    this.db.prepare("DELETE FROM hook_proposals WHERE project_id = ?").run(projectId);
    this.db
      .prepare(
        byPerson
          ? "DELETE FROM hook_consent WHERE project_id = ?"
          : "UPDATE hook_consent SET packages = '{}' WHERE project_id = ?",
      )
      .run(projectId);
  }

  // ---- the guard

  private guard(projectId: string, agentId: string): Guard | null {
    const row = this.db
      .prepare("SELECT guarded, packages FROM hook_consent WHERE project_id = ? AND agent_id = ?")
      .get(projectId, agentId);
    if (row === undefined) return null;
    return {
      guarded: row.guarded === 1,
      packages: JSON.parse(row.packages as string) as Guard["packages"],
    };
  }

  private save(projectId: string, agentId: string, guard: Guard): void {
    this.db
      .prepare(
        `INSERT INTO hook_consent (project_id, agent_id, guarded, packages) VALUES (?, ?, ?, ?)
         ON CONFLICT(project_id, agent_id) DO UPDATE SET guarded = excluded.guarded, packages = excluded.packages`,
      )
      .run(projectId, agentId, guard.guarded ? 1 : 0, JSON.stringify(guard.packages));
  }

  /**
   * The guard of an Agent as it stands, after a look at its folder: one with a package that asks
   * for consent comes under it, and what differs from what runs becomes a proposal. Null when the
   * Agent is not guarded.
   */
  private async look(projectId: string, agentId: string): Promise<Guard | null> {
    const guard = this.guard(projectId, agentId);
    if (guard?.guarded === false) return null;
    if (guard === null) {
      const packages = await this.baseline(projectId, agentId, null);
      const asks = Object.entries(packages).some(
        ([name, { content }]) => content !== null && this.manifest(name, content)?.consent,
      );
      if (!asks) return null;
      // Another look may have got here first: its baseline is the older one, so it stands.
      const first = this.guard(projectId, agentId);
      if (first !== null) return first.guarded ? first : null;
      this.save(projectId, agentId, { guarded: true, packages });
      return { guarded: true, packages };
    }
    await this.lookAtSwitch(projectId, agentId);
    const names = new Set([
      ...packagesOf(guard).map(([name]) => name),
      ...(await this.folders(projectId, agentId)),
    ]);
    for (const name of names) {
      const { content, problem } = await this.folder(projectId, agentId, name);
      if (problem !== undefined) continue;
      // Read again: the user may have decided while the folder was being read.
      const agreed = this.guard(projectId, agentId)?.packages[name]?.content ?? null;
      const found =
        content === null
          ? null
          : {
              ...content,
              settings: settingsFor(this.manifest(name, content), agreed?.settings ?? {}),
            };
      if (hashOf(found) === hashOf(agreed)) continue;
      if (this.known(projectId, agentId, name, hashOf(agreed), hashOf(found))) continue;
      this.add(projectId, agentId, {
        package: name,
        base: agreed,
        content: found,
        says: { title: "", why: "" },
        sessionId: null,
        found: true,
      });
    }
    return this.guard(projectId, agentId);
  }

  /** A switch in the file that is not the one agreed to: the file is put back, and the user is asked. */
  private async lookAtSwitch(projectId: string, agentId: string): Promise<void> {
    const { root } = this.paths;
    // A file that cannot be read opens no context, so there is nothing to decide.
    const found = await readHooksEnabled(root, projectId, agentId).catch(() => null);
    const guard = this.guard(projectId, agentId);
    if (found === null || guard === null || found === isOn(guard)) return;
    await writeHooksEnabled(root, projectId, agentId, isOn(guard));
    const base = switchAt(isOn(guard));
    const content = switchAt(found);
    if (this.known(projectId, agentId, SWITCH, hashOf(base), hashOf(content))) return;
    const says = { title: "", why: "" };
    const made = { package: SWITCH, base, content, says, sessionId: null, found: true };
    this.add(projectId, agentId, made);
  }

  /** Everything in the folder as agreed to: what an Agent ran before it was guarded. */
  private async baseline(
    projectId: string,
    agentId: string,
    by: string | null,
  ): Promise<Record<string, AgreedPackage>> {
    const on = await readHooksEnabled(this.paths.root, projectId, agentId).catch(() => true);
    const packages: Record<string, AgreedPackage> = on
      ? {}
      : { [SWITCH]: { content: switchAt(false), by, at: this.now() } };
    for (const name of await this.folders(projectId, agentId)) {
      const { content } = await this.folder(projectId, agentId, name, true);
      if (content === null) continue;
      const settings = settingsFor(this.manifest(name, content), {});
      packages[name] = { content: { ...content, settings }, by, at: this.now() };
    }
    return packages;
  }

  private async folders(projectId: string, agentId: string): Promise<string[]> {
    const entries = await fs
      .readdir(hooksDir(this.paths.root, projectId, agentId), { withFileTypes: true })
      .catch(() => []);
    return entries
      .filter((e) => e.isDirectory() && /^[A-Za-z0-9_-]+$/.test(e.name))
      .map((e) => e.name);
  }

  /** What a package's folder holds: null when it is no hook package, `problem` when it cannot be put to the user. */
  private async folder(
    projectId: string,
    agentId: string,
    name: string,
    chosenByUser = false,
  ): Promise<{ content: HookContent | null; problem?: string }> {
    const dir = path.join(hooksDir(this.paths.root, projectId, agentId), name);
    let content: HookContent;
    try {
      content = await readPackage(dir);
    } catch (err) {
      const gone = (err as NodeJS.ErrnoException).code === "ENOENT";
      return gone ? { content: null } : { content: null, problem: (err as Error).message };
    }
    if (this.manifest(name, content) === null) return { content: null };
    if (chosenByUser) return { content };
    const agreed = this.guard(projectId, agentId)?.packages[name]?.content;
    const same =
      agreed !== null &&
      agreed !== undefined &&
      hashOf({ ...content, settings: agreed.settings }) === hashOf(agreed);
    const problem = same ? null : unshowable(content);
    return problem === null ? { content } : { content, problem };
  }

  private manifest(name: string, content: HookContent) {
    return manifestOf(name, content, path.resolve("/", name));
  }

  private runDir(projectId: string, agentId: string, name: string): string {
    return path.join(agentDir(this.paths.root, projectId, agentId), "agreed_hooks", name);
  }

  /** The run copies being written, so that two scripts of one package do not write it at once. */
  private readonly writing = new Map<string, Promise<void>>();

  /** Makes the run copy hold exactly `content`; one that does already is left alone. */
  private putBack(dir: string, content: HookContent): Promise<void> {
    const running =
      this.writing.get(dir) ??
      replaceSkillDirectory(dir, filesOf(content)).finally(() => this.writing.delete(dir));
    this.writing.set(dir, running);
    return running;
  }

  private settingsNow(projectId: string, agentId: string, name: string): Record<string, number> {
    return this.guard(projectId, agentId)?.packages[name]?.content?.settings ?? {};
  }

  /** Makes `content` what runs, and puts it in the folder, where the page, exports and versions read it. */
  private async agree(
    projectId: string,
    agentId: string,
    name: string,
    content: HookContent | null,
    by: string,
    undoes = false,
  ): Promise<void> {
    const guard = this.guard(projectId, agentId);
    if (guard === null) return;
    const before = agreedIn(guard, name);
    const settings = settingsFor(content === null ? null : this.manifest(name, content), {
      ...before?.settings,
      ...content?.settings,
    });
    const next = content === null || name === SWITCH ? content : { ...content, settings };
    guard.packages[name] = {
      content: next,
      ...(!undoes && hashOf(before) !== hashOf(next) ? { previous: before } : {}),
      ...(undoes && before !== null && (next === null || filesHash(before) !== filesHash(next))
        ? { undone: filesHash(before) }
        : {}),
      by,
      at: this.now(),
    };
    this.save(projectId, agentId, guard);
    // Every other proposal for the package was made against what has just been replaced.
    this.db
      .prepare(
        "UPDATE hook_proposals SET status = 'replaced' WHERE project_id = ? AND agent_id = ? AND package = ? AND status = 'pending'",
      )
      .run(projectId, agentId, name);
    await this.writeFolder(projectId, agentId, name, next);
    await fs.rm(this.runDir(projectId, agentId, name), { recursive: true, force: true });
    this.changed(projectId, agentId);
  }

  /** Puts `content` into the package's folder, whose icon stays; null removes the folder. */
  private async writeFolder(
    projectId: string,
    agentId: string,
    name: string,
    content: HookContent | null,
  ): Promise<void> {
    const { root } = this.paths;
    if (name === SWITCH) {
      await writeHooksEnabled(root, projectId, agentId, content?.settings.enabled !== 0);
      return;
    }
    if (content === null) {
      await removeHook(root, projectId, agentId, name);
      return;
    }
    const dir = path.join(hooksDir(root, projectId, agentId), name);
    const icons = (await fs.readdir(dir).catch(() => [])).filter(isIconFileName);
    const kept = icons.map(async (icon): Promise<[string, Uint8Array]> => [
      icon,
      await fs.readFile(path.join(dir, icon)),
    ]);
    await replaceSkillDirectory(dir, [...filesOf(content), ...(await Promise.all(kept))]);
  }

  // ---- proposals

  private add(
    projectId: string,
    agentId: string,
    made: Omit<ProposalRow, "id" | "baseHash" | "hash" | "status" | "createdAt" | "decidedAt"> & {
      base: HookContent | null;
    },
  ): string {
    // One question per package at a time: a later version takes the place of the one still waiting.
    this.db
      .prepare(
        "UPDATE hook_proposals SET status = 'replaced' WHERE project_id = ? AND agent_id = ? AND package = ? AND status = 'pending'",
      )
      .run(projectId, agentId, made.package);
    const waiting = this.db
      .prepare(
        "SELECT COUNT(*) AS n FROM hook_proposals WHERE project_id = ? AND agent_id = ? AND status = 'pending'",
      )
      .get(projectId, agentId)?.n as number;
    if (waiting >= MAX_WAITING) {
      if (made.found) return "";
      throw conflict("too_many_proposals", "Too many proposals are waiting for the user already.");
    }
    const id = randomBytes(12).toString("base64url");
    this.db
      .prepare(
        `INSERT INTO hook_proposals (id, project_id, agent_id, package, session_id, base_hash, hash, content, says, found, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        projectId,
        agentId,
        made.package,
        made.sessionId,
        hashOf(made.base),
        hashOf(made.content),
        JSON.stringify(made.content),
        JSON.stringify(made.says),
        made.found ? 1 : 0,
        this.now(),
      );
    this.changed(projectId, agentId);
    return id;
  }

  /** Whether this change is waiting, or the user has said no to it already. */
  private known(
    projectId: string,
    agentId: string,
    name: string,
    base: string,
    hash: string,
  ): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 FROM hook_proposals WHERE project_id = ? AND agent_id = ? AND package = ? AND base_hash = ? AND hash = ?
           AND status IN ('pending', 'declined')`,
      )
      .get(projectId, agentId, name, base, hash);
    return row !== undefined;
  }

  private waiting(projectId: string, agentId: string, id: string): ProposalRow {
    const row = this.db
      .prepare("SELECT * FROM hook_proposals WHERE id = ? AND project_id = ? AND agent_id = ?")
      .get(id, projectId, agentId);
    if (row === undefined) throw new HttpError(404, "not_found", "There is no such proposal.");
    const proposal = rowOf(row as Record<string, unknown>);
    if (proposal.status !== "pending") {
      throw conflict("hook_proposal_decided", "This proposal is no longer waiting.");
    }
    return proposal;
  }

  private decided(id: string, status: "accepted" | "declined", by: string): void {
    this.db
      .prepare("UPDATE hook_proposals SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?")
      .run(status, by, this.now(), id);
  }

  private item(row: ProposalRow, guard: Guard): HookProposalItem {
    const base = row.status === "pending" ? (guard.packages[row.package]?.content ?? null) : null;
    const manifest = row.content === null ? null : this.manifest(row.package, row.content);
    const before = base?.files ?? {};
    const after = row.content?.files ?? {};
    const paths = [...new Set([...Object.keys(after), ...Object.keys(before)])].sort();
    return {
      id: row.id,
      package: row.package,
      kind: kindOf(row),
      says: row.says,
      found: row.found,
      hash: row.hash,
      baseHash: row.baseHash,
      runs: {
        stop: (manifest?.stop.length ?? 0) > 0,
        preToolUse: (manifest?.pre_tool_use.length ?? 0) > 0,
        userPrompt: (manifest?.user_prompt.length ?? 0) > 0,
      },
      touches: row.content === null ? [] : touchesOf(row.content, manifest),
      files: paths.map((file) => ({
        path: file,
        ...(before[file] !== undefined ? { before: before[file] } : {}),
        ...(after[file] !== undefined ? { after: after[file] } : {}),
      })),
      settings: Object.entries(manifest?.settings ?? {}).flatMap(([name, { title, titleZh }]) => {
        const to = row.content?.settings[name];
        const from = base?.settings[name];
        if (to === undefined || to === from) return [];
        return [
          {
            name,
            title,
            ...(titleZh !== undefined ? { titleZh } : {}),
            to,
            ...(from !== undefined ? { from } : {}),
          },
        ];
      }),
      ...(row.sessionId !== null ? { sessionId: row.sessionId } : {}),
      status: row.status,
      createdAt: row.createdAt,
      ...(row.decidedAt !== null ? { decidedAt: row.decidedAt } : {}),
    };
  }

  private now(): string {
    return this.clock.now().toISOString();
  }

  private changed(projectId: string, agentId: string): void {
    this.projectEvents.notifyProjectUsers(projectId, {
      type: "hook_consent_changed",
      projectId,
      agentId,
    });
  }
}

/** What is agreed to under a name; the switch is on until somebody turned it off. */
const agreedIn = (guard: Guard, name: string): HookContent | null =>
  guard.packages[name]?.content ?? (name === SWITCH ? switchAt(true) : null);
const isOn = (guard: Guard) => agreedIn(guard, SWITCH)?.settings.enabled !== 0;
const packagesOf = (guard: Guard) =>
  Object.entries(guard.packages).filter(([name]) => name !== SWITCH);

function kindOf(row: ProposalRow): HookProposalItem["kind"] {
  if (row.package === SWITCH) return row.content?.settings.enabled === 0 ? "off" : "on";
  return row.content === null ? "remove" : row.baseHash === "" ? "add" : "change";
}

function rowOf(r: Record<string, unknown>): ProposalRow {
  return {
    id: r.id as string,
    package: r.package as string,
    sessionId: (r.session_id as string | null) ?? null,
    baseHash: r.base_hash as string,
    hash: r.hash as string,
    content: JSON.parse(r.content as string) as HookContent | null,
    says: JSON.parse(r.says as string) as ProposalRow["says"],
    found: r.found === 1,
    status: r.status as HookProposalStatus,
    createdAt: r.created_at as string,
    decidedAt: (r.decided_at as string | null) ?? null,
  };
}
