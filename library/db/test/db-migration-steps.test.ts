/**
 * What each migration changes, from the database the release or line before it left: the
 * 0.2.4 → 0.2.7 messaging tables, the goal_state drop (the one contract), the user profile's
 * columns, the channels table recreation, the queues and model tables, and the repairs for
 * roots the numbered era left behind. The ledger itself is pinned in db-migrations.test.ts.
 */
import { describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { MIGRATIONS, appliedMigrations, migrate, rollbackTo } from "../src/migrations/index.js";
import {
  columns,
  hasTable,
  namesAfter,
  open024,
  open029,
  openAgentStateHandover,
  openChannels,
  openDeskNotices,
  openFresh,
  openMachinesColumns,
  openOrgCaches,
  openPreProfile,
  openPromotions,
  PORT_FORWARDS_V1_DDL,
  record,
  shape,
  stampThrough,
} from "./db-migrations-fixtures.js";

describe("0.2.4 → current", () => {
  /** The whole point: an older runtime's database becomes what a current build creates. */
  it("brings a 0.2.4 database to the shape a fresh one is created with", () => {
    const old = open024();
    const fresh = openFresh();
    try {
      expect(shape(old)).not.toBe(shape(fresh));
      migrate(old);
      expect(shape(old)).toBe(shape(fresh));
    } finally {
      old.close();
      fresh.close();
    }
  });

  it("the messaging table it creates is writable, which is what the boot needed", () => {
    const db = open024();
    try {
      migrate(db);
      db.exec(
        "INSERT INTO messaging_bindings (session_id, channel, account_id, config_json, created_at, updated_at)" +
          " VALUES ('s1', 'telegram', 'a1', '{}', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
      );
      expect(db.prepare("SELECT COUNT(*) AS n FROM messaging_bindings").get()).toEqual({ n: 1 });
    } finally {
      db.close();
    }
  });

  it("leaves existing rows alone", () => {
    const db = open024();
    try {
      db.exec(
        "INSERT INTO users (user_id, password_hash, is_admin, created_at) VALUES ('admin', 'h', 1, '2026-01-01T00:00:00Z')",
      );
      migrate(db);
      expect(db.prepare("SELECT user_id FROM users").all()).toEqual([{ user_id: "admin" }]);
    } finally {
      db.close();
    }
  });
});

describe("0.2.9 → current: 2026-09-02-drop-goal-state", () => {
  it("drops the table and its index, and a database that never had them migrates the same", () => {
    const db = open029();
    const fresh = openFresh();
    try {
      expect(migrate(db).applied).toEqual(namesAfter("2026-08-31-messaging-delivery-flags"));
      expect(shape(db)).toBe(shape(fresh));
      // IF EXISTS: a database this build created has no goal_state to drop.
      stampThrough(fresh, "2026-08-31-messaging-delivery-flags");
      expect(migrate(fresh).applied).toEqual(namesAfter("2026-08-31-messaging-delivery-flags"));
    } finally {
      db.close();
      fresh.close();
    }
  });

  it("is a contract: the only migration a hot push leaves pending", () => {
    expect(MIGRATIONS.filter((m) => !m.swapSafe).map((m) => m.name)).toEqual([
      "2026-09-02-drop-goal-state",
    ]);
  });

  it("down recreates the 0.2.9 table empty, with its index", () => {
    const db = open029();
    try {
      db.exec(
        "INSERT INTO goal_state (session_id, project_id, agent_id, objective, status, budget, created_at, updated_at)" +
          " VALUES ('s1', 'p1', 'a1', 'ship it', 'complete', -1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
      );
      const before = shape(db);
      migrate(db);
      rollbackTo(db, "2026-08-31-messaging-delivery-flags");
      expect(shape(db)).toBe(before);
      expect(db.prepare("SELECT COUNT(*) AS n FROM goal_state").get()).toEqual({ n: 0 });
    } finally {
      db.close();
    }
  });
});

describe("pre-profile → current: 2026-09-14-user-profile", () => {
  it("adds both columns, and a database that already has them migrates the same", () => {
    const db = openPreProfile();
    const fresh = openFresh();
    try {
      expect(columns(db, "users")).not.toContain("display_name");
      expect(migrate(db).applied).toEqual(namesAfter("2026-09-04-machines"));
      expect(columns(db, "users")).toEqual(expect.arrayContaining(["display_name", "avatar"]));
      expect(shape(db)).toBe(shape(fresh));
      // The declarative track already added both on a database this build created: the
      // migration finds its work done, adds nothing twice, and is recorded anyway.
      stampThrough(fresh, "2026-09-04-machines");
      expect(migrate(fresh).applied).toEqual(namesAfter("2026-09-04-machines"));
      expect(columns(fresh, "users").filter((c) => c === "avatar")).toEqual(["avatar"]);
    } finally {
      db.close();
      fresh.close();
    }
  });

  it("down removes both columns, taking every nickname and avatar with them", () => {
    const db = openPreProfile();
    try {
      db.exec(
        "INSERT INTO users (user_id, password_hash, is_admin, created_at) VALUES ('bob', 'h', 0, '2026-01-01T00:00:00Z')",
      );
      const before = shape(db);
      migrate(db);
      db.exec("UPDATE users SET display_name = 'Bob', avatar = 'data:image/png;base64,AAAA'");
      rollbackTo(db, "2026-09-04-machines");
      expect(shape(db)).toBe(before);
      expect(columns(db, "users")).not.toContain("display_name");
      // The account itself survives; only what the two columns held is gone.
      expect(db.prepare("SELECT user_id FROM users").all()).toEqual([{ user_id: "bob" }]);
    } finally {
      db.close();
    }
  });
});

describe("2026-09-16-company-mode-org-caches → current: 2026-09-16-company-mode-channels", () => {
  it("renames both chat tables and puts channel_id in their primary keys, recreating them empty", () => {
    const db = openOrgCaches();
    const fresh = openFresh();
    try {
      db.exec(
        "INSERT INTO org_chat_reads (project_id, org_id, user_id, last_read_id)" +
          " VALUES ('p1', 'acme', 'alice', 'msg-2026-09-01-00-00-00-00000000')",
      );
      expect(shape(db)).not.toBe(shape(fresh));
      expect(migrate(db).applied).toEqual(namesAfter("2026-09-16-company-mode-org-caches"));
      expect(shape(db)).toBe(shape(fresh));
      expect(hasTable(db, "org_chat_reads")).toBe(false);
      expect(db.prepare("SELECT COUNT(*) AS n FROM org_channel_reads").get()).toEqual({ n: 0 });
    } finally {
      db.close();
      fresh.close();
    }
  });

  it("org-caches run again after it does not bring the chat tables back", () => {
    const db = openFresh();
    try {
      migrate(db);
      MIGRATIONS.find((m) => m.name === "2026-09-16-company-mode-org-caches")!.up(db);
      expect(hasTable(db, "org_chat_state")).toBe(false);
      expect(hasTable(db, "org_chat_reads")).toBe(false);
    } finally {
      db.close();
    }
  });

  it("down puts the old tables and the single-chat shape back, empty", () => {
    const db = openOrgCaches();
    const at = openOrgCaches();
    try {
      migrate(db);
      rollbackTo(db, "2026-09-16-company-mode-org-caches");
      expect(appliedMigrations(db).at(-1)).toBe("2026-09-16-company-mode-org-caches");
      expect(shape(db)).toBe(shape(at));
      expect(db.prepare("SELECT COUNT(*) AS n FROM org_chat_state").get()).toEqual({ n: 0 });
    } finally {
      db.close();
      at.close();
    }
  });
});

describe("2026-09-16-company-mode-channels → current: 2026-09-16-company-mode-desk-notices", () => {
  it("adds the queue a ticket change is delivered through, writable and indexed", () => {
    const db = openChannels();
    const fresh = openFresh();
    try {
      expect(migrate(db).applied).toEqual(namesAfter("2026-09-16-company-mode-channels"));
      expect(shape(db)).toBe(shape(fresh));
      db.exec(
        "INSERT INTO org_desk_notices (project_id, org_id, agent_id, ticket_id, change, at)" +
          " VALUES ('p1', 'acme', 'acme_hr', '2026-09-08-site', 'assigned', '2026-09-08T01:00:00Z')",
      );
      expect(db.prepare("SELECT seq FROM org_desk_notices").all()).toEqual([{ seq: 1 }]);
    } finally {
      db.close();
      fresh.close();
    }
  });

  it("down drops the queue with the notices nobody has been told about yet", () => {
    const db = openChannels();
    const at = openChannels();
    try {
      migrate(db);
      rollbackTo(db, "2026-09-16-company-mode-channels");
      expect(shape(db)).toBe(shape(at));
    } finally {
      db.close();
      at.close();
    }
  });
});

describe("2026-09-16-company-mode-desk-notices → current: 2026-09-17-model-promotions and 2026-09-21-model-provider-auth-tokens", () => {
  it("creates both model tables, on the swap path too, and their downs drop them again", () => {
    const db = openDeskNotices();
    try {
      expect(migrate(db, { swapPath: true }).applied).toEqual(
        namesAfter("2026-09-16-company-mode-desk-notices"),
      );
      expect(hasTable(db, "model_promotions")).toBe(true);
      expect(hasTable(db, "model_provider_auth_tokens")).toBe(true);
      rollbackTo(db, "2026-09-16-company-mode-desk-notices");
      expect(hasTable(db, "model_promotions")).toBe(false);
      expect(hasTable(db, "model_provider_auth_tokens")).toBe(false);
    } finally {
      db.close();
    }
  });

  it("the refresh-token table is writable", () => {
    const db = openPromotions();
    try {
      expect(migrate(db).applied).toEqual(namesAfter("2026-09-17-model-promotions"));
      db.exec(`
        INSERT INTO users (user_id, password_hash, is_admin, created_at) VALUES ('owner', 'hash', 1, '2026-09-20T00:00:00.000Z');
        INSERT INTO projects (project_id, owner_user_id, created_at) VALUES ('p1', 'owner', '2026-09-20T00:00:00.000Z');
        INSERT INTO model_provider_auth_tokens (project_id, provider, refresh_token, access_token_expires_at, updated_at)
          VALUES ('p1', 'modelscope', 'refresh', '2026-09-20T00:00:00.000Z', '2026-09-20T00:00:00.000Z');
      `);
      expect(db.prepare("SELECT refresh_token FROM model_provider_auth_tokens").all()).toEqual([
        { refresh_token: "refresh" },
      ]);
    } finally {
      db.close();
    }
  });
});

describe("a machines table from before the 2026-09-04-machines migration: 2026-09-23-machines-columns", () => {
  /** The machines table as the machines line created it before release: forwards, no session, no platform. */
  const ADOPTED_MACHINES_DDL = `
    CREATE TABLE machines (
      address      TEXT PRIMARY KEY,
      machine_id   TEXT,
      version      TEXT,
      installed_at TEXT,
      forward_port INTEGER,
      forward_pid  INTEGER,
      remote_port  INTEGER
    );
  `;

  it("is kept as it stands by machines, and gains the columns the row writes", () => {
    const db = open029();
    try {
      db.exec(ADOPTED_MACHINES_DDL);
      // open029 records through 2026-08-31-messaging-delivery-flags; the goal drop ran too.
      record(db, ["2026-09-02-drop-goal-state"]);
      expect(migrate(db).applied).toEqual(namesAfter("2026-09-02-drop-goal-state"));
      expect(columns(db, "machines")).toEqual(expect.arrayContaining(["session_pid", "platform"]));
      db.prepare(
        "INSERT INTO machines (address, machine_id, version, installed_at, session_pid, remote_port, platform) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ).run("ssh:nas", null, "9.9.9", "2026-09-04T00:00:00.000Z", 42, 7364, "linux");
      expect(migrate(db).applied).toEqual([]);
    } finally {
      db.close();
    }
  });
});

describe("2026-09-23-machines-columns → current: 2026-10-04-browser-extensions", () => {
  it("creates the pairings table, which holds one row per token and cascades with its user", () => {
    const db = openMachinesColumns();
    try {
      expect(migrate(db, { swapPath: true }).applied).toEqual([
        "2026-10-04-browser-extensions",
        "2026-10-10-agent-api",
        "port-forwards-legacy-shape",
        "port-forwards",
        "port-forwards-adoption",
        "port-forwards-direction",
        "2026-10-12-messaging-conversations",
        "2026-10-12-sessions-kept-at",
        "2026-10-14-agent-api-session-settings",
        "2026-10-14-agent-api-concurrency",
        "2026-10-16-machines-adopted-at",
        "2026-09-23-model-tables-adoption",
        "machine-definitions",
        "company-mode-desk-mentions",
        "error-records-context",
        "2026-10-26-user-drafts",
        "2026-11-19-usage-records-purpose",
        "2026-11-19-plugin-module-requests",
        "2026-11-19-plugin-module-preinstalls",
        "2026-11-26-project-data-migrations",
        "2026-12-14-model-off-peak",
        "2026-12-09-usage-records-modalities",
      ]);
      db.exec("PRAGMA foreign_keys = ON");
      db.exec(
        "INSERT INTO users (user_id, password_hash, is_admin, created_at)" +
          " VALUES ('alice', 'hash', 0, '2026-10-02T00:00:00.000Z')",
      );
      const insert = (id: string, hash: string) =>
        db
          .prepare(
            "INSERT INTO browser_extensions (extension_id, user_id, token_hash, name, version, created_at)" +
              " VALUES (?, 'alice', ?, 'Chrome 130 on Linux', '0.2.13', '2026-10-02T00:00:00.000Z')",
          )
          .run(id, hash);
      insert("e1", "h1");
      // A token hash names one pairing.
      expect(() => insert("e2", "h1")).toThrow(/UNIQUE/);
      db.exec("DELETE FROM users WHERE user_id = 'alice'");
      expect(db.prepare("SELECT COUNT(*) AS n FROM browser_extensions").get()).toEqual({ n: 0 });
    } finally {
      db.close();
    }
  });

  it("down drops the pairings, and a second up recreates the table empty", () => {
    const db = openMachinesColumns();
    try {
      migrate(db);
      rollbackTo(db, "2026-09-23-machines-columns");
      expect(appliedMigrations(db).at(-1)).toBe("2026-09-23-machines-columns");
      expect(hasTable(db, "browser_extensions")).toBe(false);
      migrate(db);
      expect(hasTable(db, "browser_extensions")).toBe(true);
    } finally {
      db.close();
    }
  });
});

describe("a sessions table from before the sidebar mark: 2026-10-12-sessions-kept-at", () => {
  /** A root through 2026-10-12-messaging-conversations whose sessions table has no `kept_at` column. */
  function openPreKeptAt(): DatabaseSync {
    const db = openFresh();
    db.exec("ALTER TABLE sessions DROP COLUMN kept_at");
    stampThrough(db, "2026-10-12-messaging-conversations");
    return db;
  }

  const insertSession = (db: DatabaseSync) =>
    db.exec(
      "INSERT INTO sessions (session_id, project_id, agent_id, provider, model_id, workspace, created_at)" +
        " VALUES ('s1', 'p1', 'coder', 'openai', 'gpt', '/w', '2026-10-11T00:00:00.000Z')",
    );

  it("adds the mark while a pushed platform boots, leaving every existing Session unmarked", () => {
    const db = openPreKeptAt();
    try {
      insertSession(db);
      expect(migrate(db, { swapPath: true }).applied).toEqual([
        "2026-10-12-sessions-kept-at",
        "2026-10-14-agent-api-session-settings",
        "2026-10-14-agent-api-concurrency",
        "2026-10-16-machines-adopted-at",
        "2026-09-23-model-tables-adoption",
        "machine-definitions",
        "company-mode-desk-mentions",
        "error-records-context",
        "2026-10-26-user-drafts",
        "2026-11-19-usage-records-purpose",
        "2026-11-19-plugin-module-requests",
        "2026-11-19-plugin-module-preinstalls",
        "2026-11-26-project-data-migrations",
        "2026-12-14-model-off-peak",
        "2026-12-09-usage-records-modalities",
      ]);
      expect(db.prepare("SELECT session_id, kept_at FROM sessions").all()).toEqual([
        { session_id: "s1", kept_at: null },
      ]);
    } finally {
      db.close();
    }
  });

  it("down keeps the column and the marks in it, so a kept Session stays kept", () => {
    const db = openPreKeptAt();
    try {
      insertSession(db);
      migrate(db);
      db.exec("UPDATE sessions SET kept_at = '2026-10-11T01:00:00.000Z'");
      rollbackTo(db, "2026-10-12-messaging-conversations");
      expect(db.prepare("SELECT kept_at FROM sessions").get()).toEqual({
        kept_at: "2026-10-11T01:00:00.000Z",
      });
    } finally {
      db.close();
    }
  });
});

describe("an agent_api table from before the session settings: 2026-10-14-agent-api-session-settings", () => {
  /** A root whose line declared everything through 2026-10-12-sessions-kept-at, but not the four steps that followed it. */
  function openPreSessionSettings(): DatabaseSync {
    const db = openFresh();
    for (const column of [
      "provider",
      "model_id",
      "thinking_level",
      "workspace",
      "max_concurrent_runs",
    ]) {
      db.exec(`ALTER TABLE agent_api DROP COLUMN ${column}`);
    }
    stampThrough(db, "2026-10-12-sessions-kept-at");
    return db;
  }

  it("preserves exposure, approvals and keys while adding defaults, and keeps later choices on re-open", () => {
    const db = openPreSessionSettings();
    try {
      db.exec(
        "INSERT INTO users (user_id, password_hash, is_admin, created_at) VALUES ('owner', 'hash', 0, 'now')",
      );
      db.exec("INSERT INTO agent_api VALUES ('p', 'a', 1, 1, 'read-only', 'now')");
      db.exec(
        "INSERT INTO agent_api_keys VALUES ('key', 'p', 'a', 'hash', 'prefix', 'ci', 'owner', 'now', NULL)",
      );
      expect(migrate(db, { swapPath: true }).applied).toEqual([
        "2026-10-14-agent-api-session-settings",
        "2026-10-14-agent-api-concurrency",
        "2026-10-16-machines-adopted-at",
        "2026-09-23-model-tables-adoption",
        "machine-definitions",
        "company-mode-desk-mentions",
        "error-records-context",
        "2026-10-26-user-drafts",
        "2026-11-19-usage-records-purpose",
        "2026-11-19-plugin-module-requests",
        "2026-11-19-plugin-module-preinstalls",
        "2026-11-26-project-data-migrations",
        "2026-12-14-model-off-peak",
        "2026-12-09-usage-records-modalities",
      ]);
      expect(db.prepare("SELECT * FROM agent_api").get()).toMatchObject({
        enabled: 1,
        open: 1,
        approval_mode: "read-only",
        provider: null,
        model_id: null,
        thinking_level: null,
        workspace: null,
        max_concurrent_runs: 4,
      });
      expect(db.prepare("SELECT token_hash FROM agent_api_keys").get()).toEqual({
        token_hash: "hash",
      });
      db.exec(
        "UPDATE agent_api SET provider = 'custom', model_id = 'chosen', thinking_level = 'high', workspace = '/work'",
      );
      migrate(db);
      expect(
        db.prepare("SELECT provider, model_id, thinking_level, workspace FROM agent_api").get(),
      ).toEqual({
        provider: "custom",
        model_id: "chosen",
        thinking_level: "high",
        workspace: "/work",
      });
    } finally {
      db.close();
    }
  });
});

// Given a database that already has session settings, the concurrency upgrade preserves them
// and its key, starts with the old limit, and retains a changed limit across repeated startup.
describe("an agent_api table from before the concurrency limit: 2026-10-14-agent-api-concurrency", () => {
  /** A root whose line declared 2026-10-14-agent-api-session-settings, but not the three steps that followed it. */
  function openPreConcurrency(): DatabaseSync {
    const db = openFresh();
    db.exec("ALTER TABLE agent_api DROP COLUMN max_concurrent_runs");
    stampThrough(db, "2026-10-14-agent-api-session-settings");
    return db;
  }

  it("preserves session settings and keys while adding the concurrency limit", () => {
    const db = openPreConcurrency();
    try {
      db.exec(
        "INSERT INTO users (user_id, password_hash, is_admin, created_at) VALUES ('owner', 'hash', 0, 'now')",
      );
      db.exec(
        "INSERT INTO agent_api (project_id, agent_id, enabled, open, approval_mode, provider, model_id, thinking_level, workspace, updated_at)" +
          " VALUES ('p', 'a', 1, 1, 'read-only', 'custom', 'chosen', 'high', '/work', 'now')",
      );
      db.exec(
        "INSERT INTO agent_api_keys VALUES ('key', 'p', 'a', 'hash', 'prefix', 'ci', 'owner', 'now', NULL)",
      );
      expect(migrate(db, { swapPath: true }).applied).toEqual([
        "2026-10-14-agent-api-concurrency",
        "2026-10-16-machines-adopted-at",
        "2026-09-23-model-tables-adoption",
        "machine-definitions",
        "company-mode-desk-mentions",
        "error-records-context",
        "2026-10-26-user-drafts",
        "2026-11-19-usage-records-purpose",
        "2026-11-19-plugin-module-requests",
        "2026-11-19-plugin-module-preinstalls",
        "2026-11-26-project-data-migrations",
        "2026-12-14-model-off-peak",
        "2026-12-09-usage-records-modalities",
      ]);
      expect(db.prepare("SELECT * FROM agent_api").get()).toMatchObject({
        enabled: 1,
        open: 1,
        approval_mode: "read-only",
        provider: "custom",
        model_id: "chosen",
        thinking_level: "high",
        workspace: "/work",
        max_concurrent_runs: 4,
      });
      expect(db.prepare("SELECT token_hash FROM agent_api_keys").get()).toEqual({
        token_hash: "hash",
      });
      db.exec("UPDATE agent_api SET max_concurrent_runs = 9");
      migrate(db);
      expect(db.prepare("SELECT max_concurrent_runs FROM agent_api").get()).toEqual({
        max_concurrent_runs: 9,
      });
    } finally {
      db.close();
    }
  });
});

// Given a database that already has the concurrency limit, the adoption-time upgrade leaves
// machines adopted before it without a time, and keeps a written time on rollback.
describe("a machines table from before the adoption times: 2026-10-16-machines-adopted-at", () => {
  /** A root whose line declared 2026-10-14-agent-api-concurrency, but not the two steps that followed it. */
  function openPreAdoption(): DatabaseSync {
    const db = openFresh();
    db.exec("ALTER TABLE machines DROP COLUMN adopted_at");
    stampThrough(db, "2026-10-14-agent-api-concurrency");
    return db;
  }

  const insertMachine = (db: DatabaseSync) =>
    db.exec(
      "INSERT INTO machines (address, machine_id, version, installed_at) VALUES ('ssh:nas', 'm1', '0.2.16', '2026-10-14T00:00:00.000Z')",
    );

  it("adds the adoption time while a pushed platform boots, leaving a machine adopted before it without one", () => {
    const db = openPreAdoption();
    try {
      insertMachine(db);
      expect(migrate(db, { swapPath: true }).applied).toEqual([
        "2026-10-16-machines-adopted-at",
        "2026-09-23-model-tables-adoption",
        "machine-definitions",
        "company-mode-desk-mentions",
        "error-records-context",
        "2026-10-26-user-drafts",
        "2026-11-19-usage-records-purpose",
        "2026-11-19-plugin-module-requests",
        "2026-11-19-plugin-module-preinstalls",
        "2026-11-26-project-data-migrations",
        "2026-12-14-model-off-peak",
        "2026-12-09-usage-records-modalities",
      ]);
      expect(db.prepare("SELECT address, adopted_at FROM machines").all()).toEqual([
        { address: "ssh:nas", adopted_at: null },
      ]);
    } finally {
      db.close();
    }
  });

  it("down keeps the column and the times in it", () => {
    const db = openPreAdoption();
    try {
      insertMachine(db);
      migrate(db);
      db.exec("UPDATE machines SET adopted_at = '2026-10-15T00:00:00.000Z'");
      rollbackTo(db, "2026-10-14-agent-api-concurrency");
      expect(db.prepare("SELECT adopted_at FROM machines").get()).toEqual({
        adopted_at: "2026-10-15T00:00:00.000Z",
      });
    } finally {
      db.close();
    }
  });
});

// Given a database from before the account's drafts, the upgrade adds the drafts and background
// tables on the swap path, both go with their user, and down takes them away again.
describe("a database from before the account's drafts: 2026-10-26-user-drafts", () => {
  /** A root whose line declared everything through 2026-09-23-model-tables-adoption. */
  function openPreUserDrafts(): DatabaseSync {
    const db = openFresh();
    db.exec(`
      DROP INDEX idx_user_drafts_project;
      DROP INDEX idx_user_drafts_session;
      DROP TABLE user_drafts;
      DROP TABLE user_background_images;
    `);
    stampThrough(db, "2026-09-23-model-tables-adoption");
    return db;
  }

  it("adds both tables while a pushed platform boots, and they go with their user", () => {
    const db = openPreUserDrafts();
    try {
      expect(migrate(db, { swapPath: true }).applied).toEqual([
        "2026-10-26-user-drafts",
        "2026-11-19-usage-records-purpose",
        "2026-11-19-plugin-module-requests",
        "2026-11-19-plugin-module-preinstalls",
        "2026-11-26-project-data-migrations",
        "2026-12-14-model-off-peak",
        "2026-12-09-usage-records-modalities",
      ]);
      db.exec("PRAGMA foreign_keys = ON");
      db.exec(
        "INSERT INTO users (user_id, password_hash, is_admin, created_at) VALUES ('ann', 'hash', 0, 'now')",
      );
      db.exec(
        "INSERT INTO user_drafts (user_id, draft_key, session_id, project_id, value_json, updated_at)" +
          ` VALUES ('ann', 'session:s1', 's1', NULL, '{"text":"x"}', 'now')`,
      );
      db.exec(
        "INSERT INTO user_background_images (user_id, image, image_id, updated_at)" +
          " VALUES ('ann', 'data:image/png;base64,AA==', 'id', 'now')",
      );
      db.exec("DELETE FROM users WHERE user_id = 'ann'");
      expect(db.prepare("SELECT COUNT(*) AS n FROM user_drafts").get()).toEqual({ n: 0 });
      expect(db.prepare("SELECT COUNT(*) AS n FROM user_background_images").get()).toEqual({
        n: 0,
      });
    } finally {
      db.close();
    }
  });

  it("down drops both tables, and a second up recreates them", () => {
    const db = openPreUserDrafts();
    try {
      migrate(db);
      const after = shape(db);
      rollbackTo(db, "2026-09-23-model-tables-adoption");
      expect(hasTable(db, "user_drafts")).toBe(false);
      expect(hasTable(db, "user_background_images")).toBe(false);
      migrate(db);
      expect(shape(db)).toBe(after);
    } finally {
      db.close();
    }
  });
});

// Given a usage table from before requests outside a chat turn were recorded, the upgrade adds
// their purpose while a pushed platform boots, every existing row reads as a chat turn's, and down
// keeps the column with the purposes recorded since.
describe("a usage table from before the purpose column: 2026-11-19-usage-records-purpose", () => {
  /** A root through 2026-10-26-user-drafts whose usage_records table has no `purpose` column. */
  function openPrePurpose(): DatabaseSync {
    const db = openFresh();
    db.exec("ALTER TABLE usage_records DROP COLUMN purpose");
    stampThrough(db, "2026-10-26-user-drafts");
    return db;
  }

  const insertUsage = (db: DatabaseSync) =>
    db.exec(
      "INSERT INTO usage_records (ts, date, project_id, agent_id, session_id, provider, model_id," +
        " cache_read, cache_write, output, total)" +
        " VALUES ('2026-11-19T00:00:00.000Z', '2026-11-19', 'p1', 'coder', 's1', 'openai', 'gpt', 1, 2, 3, 6)",
    );

  it("adds the column while a pushed platform boots, leaving every existing row a chat turn's", () => {
    const db = openPrePurpose();
    try {
      insertUsage(db);
      expect(migrate(db, { swapPath: true }).applied).toEqual([
        "2026-11-19-usage-records-purpose",
        "2026-11-19-plugin-module-requests",
        "2026-11-19-plugin-module-preinstalls",
        "2026-11-26-project-data-migrations",
        "2026-12-14-model-off-peak",
        "2026-12-09-usage-records-modalities",
      ]);
      expect(db.prepare("SELECT session_id, purpose FROM usage_records").all()).toEqual([
        { session_id: "s1", purpose: null },
      ]);
    } finally {
      db.close();
    }
  });

  it("down keeps the column and the purposes in it", () => {
    const db = openPrePurpose();
    try {
      insertUsage(db);
      migrate(db);
      db.exec("UPDATE usage_records SET purpose = 'acme-tools:t2i'");
      rollbackTo(db, "2026-10-26-user-drafts");
      expect(db.prepare("SELECT purpose FROM usage_records").get()).toEqual({
        purpose: "acme-tools:t2i",
      });
    } finally {
      db.close();
    }
  });
});

// Given a usage table from before the modality split, the upgrade adds the column while a pushed
// platform boots, every existing row stays all text (NULL), and down keeps the splits recorded since.
describe("a usage table from before the modality split: 2026-12-09-usage-records-modalities", () => {
  /** A root through 2026-12-14-model-off-peak whose usage_records table has no `modalities` column. */
  function openPreModalities(): DatabaseSync {
    const db = openFresh();
    db.exec("ALTER TABLE usage_records DROP COLUMN modalities");
    stampThrough(db, "2026-12-14-model-off-peak");
    return db;
  }

  const insertUsage = (db: DatabaseSync) =>
    db.exec(
      "INSERT INTO usage_records (ts, date, project_id, agent_id, session_id, provider, model_id," +
        " cache_read, cache_write, output, total)" +
        " VALUES ('2026-12-09T00:00:00.000Z', '2026-12-09', 'p1', 'coder', 's1', 'openai', 'gpt', 1, 2, 3, 6)",
    );

  it("adds the column while a pushed platform boots, leaving every existing row all text", () => {
    const db = openPreModalities();
    try {
      insertUsage(db);
      expect(migrate(db, { swapPath: true }).applied).toEqual([
        "2026-12-09-usage-records-modalities",
      ]);
      expect(db.prepare("SELECT session_id, modalities FROM usage_records").all()).toEqual([
        { session_id: "s1", modalities: null },
      ]);
    } finally {
      db.close();
    }
  });

  it("down keeps the column and the splits in it", () => {
    const db = openPreModalities();
    try {
      insertUsage(db);
      migrate(db);
      db.exec(`UPDATE usage_records SET modalities = '{"output":{"image":3}}'`);
      rollbackTo(db, "2026-12-14-model-off-peak");
      expect(db.prepare("SELECT modalities FROM usage_records").get()).toEqual({
        modalities: '{"output":{"image":3}}',
      });
    } finally {
      db.close();
    }
  });
});

// Given a database from before the module requests, the upgrade adds their table on the swap
// path, a request outlives its Project with no Project named, and down takes the table away.
describe("a database from before the module requests: 2026-11-19-plugin-module-requests", () => {
  /** A root whose line declared everything through 2026-11-19-usage-records-purpose. */
  function openPreModuleRequests(): DatabaseSync {
    const db = openFresh();
    db.exec("DROP TABLE plugin_module_requests;");
    stampThrough(db, "2026-11-19-usage-records-purpose");
    return db;
  }

  it("adds the table while a pushed platform boots, and a request outlives its Project", () => {
    const db = openPreModuleRequests();
    try {
      expect(migrate(db, { swapPath: true }).applied).toEqual([
        "2026-11-19-plugin-module-requests",
        "2026-11-19-plugin-module-preinstalls",
        "2026-11-26-project-data-migrations",
        "2026-12-14-model-off-peak",
        "2026-12-09-usage-records-modalities",
      ]);
      db.exec("PRAGMA foreign_keys = ON");
      db.exec(
        "INSERT INTO users (user_id, password_hash, is_admin, created_at) VALUES ('ann', 'hash', 0, 'now')",
      );
      db.exec(
        "INSERT INTO projects (project_id, owner_user_id, created_at) VALUES ('p1', 'ann', 'now')",
      );
      db.exec(
        "INSERT INTO plugin_module_requests (package, plugin, project_id, agent_id, requested_by, requested_at)" +
          " VALUES ('@acme/x', 'x', 'p1', 'a1', 'ann', 'now')",
      );
      db.exec("DELETE FROM projects WHERE project_id = 'p1'");
      expect(db.prepare("SELECT package, project_id FROM plugin_module_requests").all()).toEqual([
        { package: "@acme/x", project_id: null },
      ]);
    } finally {
      db.close();
    }
  });

  it("down drops the table, and a second up recreates it", () => {
    const db = openPreModuleRequests();
    try {
      migrate(db);
      const after = shape(db);
      rollbackTo(db, "2026-11-19-usage-records-purpose");
      expect(hasTable(db, "plugin_module_requests")).toBe(false);
      migrate(db);
      expect(shape(db)).toBe(after);
    } finally {
      db.close();
    }
  });
});

// Given a database from before the preinstall record, the upgrade adds its table on the swap
// path, a second record of one package for one Project is refused by its key, and down takes
// the table away.
describe("a database from before the preinstall record: 2026-11-19-plugin-module-preinstalls", () => {
  /** A root whose line declared everything through 2026-11-19-plugin-module-requests. */
  function openPrePreinstalls(): DatabaseSync {
    const db = openFresh();
    db.exec("DROP TABLE plugin_module_preinstalls;");
    stampThrough(db, "2026-11-19-plugin-module-requests");
    return db;
  }

  it("adds the table while a pushed platform boots, one row per package and Project", () => {
    const db = openPrePreinstalls();
    try {
      expect(migrate(db, { swapPath: true }).applied).toEqual([
        "2026-11-19-plugin-module-preinstalls",
        "2026-11-26-project-data-migrations",
        "2026-12-14-model-off-peak",
        "2026-12-09-usage-records-modalities",
      ]);
      const record = db.prepare(
        "INSERT OR IGNORE INTO plugin_module_preinstalls (package, project_id, listed_at) VALUES (?, ?, ?)",
      );
      expect(Number(record.run("@acme/x", "p1", "first").changes)).toBe(1);
      expect(Number(record.run("@acme/x", "p1", "second").changes)).toBe(0);
      expect(Number(record.run("@acme/x", "p2", "second").changes)).toBe(1);
      expect(
        db.prepare("SELECT project_id, listed_at FROM plugin_module_preinstalls ORDER BY 1").all(),
      ).toEqual([
        { project_id: "p1", listed_at: "first" },
        { project_id: "p2", listed_at: "second" },
      ]);
    } finally {
      db.close();
    }
  });

  it("down drops the table, and a second up recreates it", () => {
    const db = openPrePreinstalls();
    try {
      migrate(db);
      const after = shape(db);
      rollbackTo(db, "2026-11-19-plugin-module-requests");
      expect(hasTable(db, "plugin_module_preinstalls")).toBe(false);
      migrate(db);
      expect(shape(db)).toBe(after);
    } finally {
      db.close();
    }
  });
});

// Given a database from before the record of a Project's one-time file migrations, the upgrade
// adds its table on the swap path, a migration begins once per Project and stays unfinished
// until it is marked so, and down takes the table away.
describe("a database from before the project data migrations record: 2026-11-26-project-data-migrations", () => {
  /** A root whose line declared everything through 2026-11-19-plugin-module-preinstalls. */
  function openPreProjectDataMigrations(): DatabaseSync {
    const db = openFresh();
    db.exec("DROP TABLE project_data_migrations;");
    stampThrough(db, "2026-11-19-plugin-module-preinstalls");
    return db;
  }

  it("adds the table while a pushed platform boots, one row per migration and Project", () => {
    const db = openPreProjectDataMigrations();
    try {
      expect(migrate(db, { swapPath: true }).applied).toEqual([
        "2026-11-26-project-data-migrations",
        "2026-12-14-model-off-peak",
        "2026-12-09-usage-records-modalities",
      ]);
      const begin = db.prepare(
        "INSERT OR IGNORE INTO project_data_migrations (name, project_id, begun_at) VALUES (?, ?, ?)",
      );
      expect(Number(begin.run("m1", "p1", "first").changes)).toBe(1);
      expect(Number(begin.run("m1", "p1", "second").changes)).toBe(0);
      expect(Number(begin.run("m1", "p2", "second").changes)).toBe(1);
      db.prepare(
        "UPDATE project_data_migrations SET finished_at = ? WHERE name = ? AND project_id = ?",
      ).run("done", "m1", "p2");
      expect(
        db
          .prepare(
            "SELECT project_id, begun_at, finished_at FROM project_data_migrations ORDER BY 1",
          )
          .all(),
      ).toEqual([
        { project_id: "p1", begun_at: "first", finished_at: null },
        { project_id: "p2", begun_at: "second", finished_at: "done" },
      ]);
    } finally {
      db.close();
    }
  });

  it("down drops the table, and a second up recreates it", () => {
    const db = openPreProjectDataMigrations();
    try {
      migrate(db);
      const after = shape(db);
      rollbackTo(db, "2026-11-19-plugin-module-preinstalls");
      expect(hasTable(db, "project_data_migrations")).toBe(false);
      migrate(db);
      expect(shape(db)).toBe(after);
    } finally {
      db.close();
    }
  });
});

// Given a database from before platform off-peak schedules, the upgrade adds their table on the
// swap path, a row goes with its Project, and down takes the table away again.
describe("a database from before platform off-peak schedules: 2026-12-14-model-off-peak", () => {
  /**
   * A root whose line declared everything through 2026-11-26-project-data-migrations: it has
   * neither the off-peak table nor the later usage_records `modalities` column.
   */
  function openPreModelOffPeak(): DatabaseSync {
    const db = openFresh();
    db.exec("DROP TABLE model_off_peak;");
    db.exec("ALTER TABLE usage_records DROP COLUMN modalities");
    stampThrough(db, "2026-11-26-project-data-migrations");
    return db;
  }

  it("adds the table while a pushed platform boots, and a Project's rows go with it", () => {
    const db = openPreModelOffPeak();
    try {
      expect(migrate(db, { swapPath: true }).applied).toEqual([
        "2026-12-14-model-off-peak",
        "2026-12-09-usage-records-modalities",
      ]);
      db.exec("PRAGMA foreign_keys = ON");
      db.exec(
        "INSERT INTO users (user_id, password_hash, is_admin, created_at)" +
          " VALUES ('alice', 'hash', 0, '2026-12-14T00:00:00.000Z');" +
          " INSERT INTO projects (project_id, owner_user_id, created_at)" +
          " VALUES ('p1', 'alice', '2026-12-14T00:00:00.000Z');",
      );
      db.prepare(
        "INSERT INTO model_off_peak (project_id, provider, model_id, schedule, updated_at) VALUES (?, ?, ?, ?, ?)",
      ).run("p1", "penguin-go", "deepseek-flash", "{}", "2026-12-14T00:00:00.000Z");
      db.exec("DELETE FROM projects WHERE project_id = 'p1'");
      expect(db.prepare("SELECT * FROM model_off_peak").all()).toEqual([]);
    } finally {
      db.close();
    }
  });

  it("down drops the table, and a second up recreates it", () => {
    const db = openPreModelOffPeak();
    try {
      migrate(db);
      const after = shape(db);
      rollbackTo(db, "2026-11-26-project-data-migrations");
      expect(hasTable(db, "model_off_peak")).toBe(false);
      migrate(db);
      expect(shape(db)).toBe(after);
    } finally {
      db.close();
    }
  });
});

describe("numbered roots other lines stamped: adopted whole", () => {
  it("a root the chain stamped 16 before its restack gets both model tables back, on the swap path", () => {
    const db = openFresh();
    try {
      db.exec(
        "DROP TABLE model_promotions; DROP TABLE model_provider_auth_tokens; PRAGMA user_version = 16;",
      );
      migrate(db, { swapPath: true });
      expect(db.prepare("SELECT * FROM model_promotions").all()).toEqual([]);
      expect(db.prepare("SELECT * FROM model_provider_auth_tokens").all()).toEqual([]);
    } finally {
      db.close();
    }
  });

  it("a root the closed #797 line stamped 13 gets port_forwards back, on the swap path", () => {
    const db = openFresh();
    try {
      db.exec("DROP TABLE port_forwards; PRAGMA user_version = 13;");
      expect(() => db.prepare("SELECT * from port_forwards").all()).toThrow(/no such table/);
      migrate(db, { swapPath: true });
      expect(db.prepare("SELECT * FROM port_forwards").all()).toEqual([]);
      expect(columns(db, "port_forwards")).toContain("direction");
    } finally {
      db.close();
    }
  });
});

describe("the first form of port_forwards → current: port-forwards-direction", () => {
  /** A root that ran port-forwards in its first form and has a forward saved. */
  function openFirstForm(): DatabaseSync {
    const db = openFresh();
    db.exec("DROP INDEX IF EXISTS idx_port_forwards_local_in; DROP TABLE port_forwards;");
    db.exec(PORT_FORWARDS_V1_DDL);
    db.prepare(
      "INSERT INTO port_forwards (id, machine_id, workspace, remote_port, local_port, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run("f1", "m1", "/home/dev/site", 3000, 3000, "2026-09-21T00:00:00.000Z");
    stampThrough(db, "port-forwards-adoption");
    return db;
  }
  const insertNew = (
    db: DatabaseSync,
    id: string,
    ws: string,
    dir: string,
    rp: number,
    lp: number,
  ) =>
    db
      .prepare(
        "INSERT INTO port_forwards (id, machine_id, workspace, direction, remote_port, local_port, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(id, "m1", ws, dir, rp, lp, "2026-09-21T00:00:00.000Z");
  const insertOld = (db: DatabaseSync, id: string, ws: string, rp: number, lp: number) =>
    db
      .prepare(
        "INSERT INTO port_forwards (id, machine_id, workspace, remote_port, local_port, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(id, "m1", ws, rp, lp, "2026-09-21T00:00:00.000Z");

  it("gives the table its direction on the swap path, keeps the forward as `in`, and takes an `out` sharing its port", () => {
    const db = openFirstForm();
    try {
      migrate(db, { swapPath: true });
      expect(columns(db, "port_forwards")).toContain("direction");
      expect(db.prepare("SELECT id, direction, local_port FROM port_forwards").all()).toEqual([
        { id: "f1", direction: "in", local_port: 3000 },
      ]);
      insertNew(db, "f2", "/home/dev/site", "out", 5432, 3000);
      // What a predecessor rolled back to would still write: no direction named.
      insertOld(db, "f3", "/home/dev/other", 8080, 8080);
      expect(db.prepare("SELECT direction FROM port_forwards WHERE id = 'f3'").get()).toEqual({
        direction: "in",
      });
      expect(() => insertOld(db, "f4", "/home/dev/third", 9000, 3000)).toThrow(/UNIQUE/);
    } finally {
      db.close();
    }
  });

  it("brings a table port-forwards-adoption created — the same first form — to the current shape too", () => {
    const db = openFresh();
    try {
      db.exec("DROP TABLE port_forwards");
      stampThrough(db, "port-forwards");
      migrate(db, { swapPath: true });
      expect(columns(db, "port_forwards")).toContain("direction");
      insertNew(db, "f1", "/home/dev/site", "out", 5432, 5432);
    } finally {
      db.close();
    }
  });

  it("leaves a table that already has the column alone", () => {
    const db = openFresh();
    try {
      stampThrough(db, "port-forwards-adoption");
      const before = shape(db);
      migrate(db);
      expect(shape(db)).toBe(before);
    } finally {
      db.close();
    }
  });

  it("down puts the first form back, without the `out` forwards it cannot hold", () => {
    const db = openFirstForm();
    try {
      migrate(db);
      insertNew(db, "f2", "/home/dev/site", "out", 5432, 3000);
      rollbackTo(db, "port-forwards-adoption");
      expect(columns(db, "port_forwards")).not.toContain("direction");
      expect(db.prepare("SELECT id FROM port_forwards").all()).toEqual([{ id: "f1" }]);
    } finally {
      db.close();
    }
  });
});

describe("a numbered root with the first form of port_forwards: port-forwards-legacy-shape", () => {
  const row = (db: DatabaseSync) =>
    db.prepare("SELECT id, direction, remote_port, local_port FROM port_forwards").all();
  const indexes = (db: DatabaseSync) =>
    (
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'port_forwards' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .all() as { name: string }[]
    ).map((i) => i.name);

  it("adopts the agent-state hand-over build's root on the swap path: direction added, the forward kept as `in`", () => {
    const db = openAgentStateHandover();
    const fresh = openFresh();
    try {
      expect(columns(db, "port_forwards")).not.toContain("direction");
      const r = migrate(db, { swapPath: true });
      expect(r.adopted).toBe(true);
      expect(r.applied).toContain("port-forwards-legacy-shape");
      expect(r.applied.indexOf("port-forwards-legacy-shape")).toBe(
        r.applied.indexOf("port-forwards") - 1,
      );
      expect(row(db)).toEqual([{ id: "f1", direction: "in", remote_port: 3000, local_port: 3000 }]);
      expect(indexes(db)).toEqual(["idx_port_forwards_local_in", "idx_port_forwards_machine"]);
      // The shape port-forwards-direction rebuilds to: a fresh table's columns, with
      // `direction` defaulting to 'in' so a predecessor rolled back to still writes.
      expect(columns(db, "port_forwards").sort()).toEqual(columns(fresh, "port_forwards").sort());
      // The numbered stamp is left as that build wrote it.
      expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 14 });
    } finally {
      db.close();
      fresh.close();
    }
  });

  it("a second run is a no-op", () => {
    const db = openAgentStateHandover();
    try {
      migrate(db, { swapPath: true });
      const before = { shape: shape(db), rows: row(db), ledger: appliedMigrations(db) };
      // drop-goal-state is the contract a swap path leaves for the runtime's own open.
      expect(migrate(db, { swapPath: true })).toEqual({
        adopted: false,
        applied: [],
        deferred: ["2026-09-02-drop-goal-state"],
      });
      expect({ shape: shape(db), rows: row(db), ledger: appliedMigrations(db) }).toEqual(before);
    } finally {
      db.close();
    }
  });

  it("a fresh database ends in the same shape, and a root that ran everything else runs it last as a no-op", () => {
    const db = openFresh();
    const fresh = openFresh();
    try {
      migrate(db);
      expect(shape(db)).toBe(shape(fresh));
      db.exec("DELETE FROM schema_migrations WHERE name = 'port-forwards-legacy-shape'");
      const before = shape(db);
      expect(migrate(db).applied).toEqual(["port-forwards-legacy-shape"]);
      expect(shape(db)).toBe(before);
      expect(appliedMigrations(db).at(-1)).toBe("port-forwards-legacy-shape");
    } finally {
      db.close();
      fresh.close();
    }
  });

  it("is declared immediately before port-forwards", () => {
    const names = MIGRATIONS.map((m) => m.name);
    expect(names.indexOf("port-forwards-legacy-shape")).toBe(names.indexOf("port-forwards") - 1);
  });
});

describe("model-tables-adoption → current: machine-definitions", () => {
  /** A root through model-tables-adoption: today's declaration less the table, a machines row as an ssh machine has it. */
  function openPreDefinitions(): DatabaseSync {
    const db = openFresh();
    db.exec("DROP TABLE IF EXISTS machine_definitions;");
    stampThrough(db, "model-tables-adoption");
    db.exec(
      "INSERT INTO machines (address, machine_id, version, installed_at, session_pid, remote_port, platform)" +
        " VALUES ('ssh:nas', 'tXIvjrl0pgKa5_dD', '0.2.13', '2026-09-01T00:00:00.000Z', 4242, 7364, 'linux')",
    );
    return db;
  }
  const machines = (db: DatabaseSync) => db.prepare("SELECT * FROM machines").all();

  it("creates the definitions table on the swap path, leaving every machines row as it was", () => {
    const db = openPreDefinitions();
    try {
      const before = machines(db);
      expect(migrate(db, { swapPath: true }).applied).toEqual(namesAfter("model-tables-adoption"));
      expect(columns(db, "machine_definitions")).toEqual([
        "address",
        "kind",
        "name",
        "spec",
        "created_at",
      ]);
      expect(machines(db)).toEqual(before);
      expect(MIGRATIONS.find((m) => m.name === "machine-definitions")?.swapSafe).toBe(true);
    } finally {
      db.close();
    }
  });

  it("is repeatable: a table already there is left alone, rows and all", () => {
    const db = openPreDefinitions();
    try {
      db.exec(
        "CREATE TABLE machine_definitions (address TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, spec TEXT NOT NULL, created_at TEXT NOT NULL)",
      );
      db.exec(
        "INSERT INTO machine_definitions VALUES ('docker:cuda', 'docker', 'cuda', '{}', '2026-09-27T00:00:00.000Z')",
      );
      migrate(db);
      expect(db.prepare("SELECT address FROM machine_definitions").all()).toEqual([
        { address: "docker:cuda" },
      ]);
      rollbackTo(db, "model-tables-adoption");
      expect(columns(db, "machine_definitions")).toEqual([]);
      expect(machines(db)).toHaveLength(1);
    } finally {
      db.close();
    }
  });
});

describe("machine-definitions → current: company-mode-desk-mentions", () => {
  /** A root through machine-definitions: everything the current declaration has but the desk-mention queue. */
  function openPreMentions(): DatabaseSync {
    const db = openFresh();
    db.exec("DROP TABLE IF EXISTS org_desk_mentions");
    stampThrough(db, "machine-definitions");
    return db;
  }
  const insert = (db: DatabaseSync, messageId: string) =>
    db
      .prepare(
        "INSERT OR IGNORE INTO org_desk_mentions (project_id, org_id, agent_id, channel_id, date, message_id, hop) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run("p1", "acme", "acme_hr", "default_channel", "2026-09-29", messageId, 0);

  it("adds the queue on the swap path, and a mention is queued once however often it is scanned", () => {
    const db = openPreMentions();
    const fresh = openFresh();
    try {
      expect(migrate(db, { swapPath: true }).applied).toEqual(namesAfter("machine-definitions"));
      expect(shape(db)).toBe(shape(fresh));
      insert(db, "msg-2026-09-29-04-26-21-00000000");
      insert(db, "msg-2026-09-29-04-26-21-00000000");
      insert(db, "msg-2026-09-29-04-26-26-00000000");
      expect(db.prepare("SELECT message_id FROM org_desk_mentions ORDER BY seq").all()).toEqual([
        { message_id: "msg-2026-09-29-04-26-21-00000000" },
        { message_id: "msg-2026-09-29-04-26-26-00000000" },
      ]);
    } finally {
      db.close();
      fresh.close();
    }
  });

  it("down drops the queue with the mentions not delivered yet", () => {
    const db = openPreMentions();
    const before = openPreMentions();
    try {
      migrate(db);
      insert(db, "msg-2026-09-29-04-26-21-00000000");
      rollbackTo(db, "machine-definitions");
      expect(appliedMigrations(db).at(-1)).toBe("machine-definitions");
      expect(shape(db)).toBe(shape(before));
    } finally {
      db.close();
      before.close();
    }
  });
});
