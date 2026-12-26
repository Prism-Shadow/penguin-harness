/** Model pricing promotions, off-peak schedules, and provider auth tokens tables. */
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import { CreateTable, type DbSchema } from "@prismshadow/penguin-library-db";

export const MODEL_SCHEMA: DbSchema = [
  new CreateTable(`
CREATE TABLE IF NOT EXISTS model_promotions (
  project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
  provider   TEXT NOT NULL,
  model_id   TEXT NOT NULL,
  discount   REAL NOT NULL CHECK (discount > 0 AND discount < 1),  -- fraction off the row's list price: billed = list * (1 - discount)
  updated_at TEXT NOT NULL,
  PRIMARY KEY (project_id, provider, model_id)
);`),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS model_off_peak (
  project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
  provider   TEXT NOT NULL,
  model_id   TEXT NOT NULL,
  schedule   TEXT NOT NULL,  -- JSON { rate, utcOffsetMinutes, peakDays, peakHours }
  updated_at TEXT NOT NULL,
  PRIMARY KEY (project_id, provider, model_id)
);`),
  new CreateTable(`
CREATE TABLE IF NOT EXISTS model_provider_auth_tokens (
  project_id              TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
  provider                TEXT NOT NULL,
  refresh_token           TEXT NOT NULL,
  access_token_expires_at TEXT,
  updated_at              TEXT NOT NULL,
  PRIMARY KEY (project_id, provider)
);`),
];

@Component({
  contributes: {
    "DbModule.schemas": [{ id: "model.schema" }],
  },
})
export class ModelSchema {
  @Bind("model.schema") readonly schema: DbSchema = MODEL_SCHEMA;
}
