/**
 * What a backup of the data root would hold, measured when the backup dialog opens: the bytes by
 * part of the install (the logs among them, which the dialog adds only when they are included),
 * how many Projects, Agents and conversations, the Workspaces outside the data root that the data
 * names with their sizes, the secrets by kind, and the room where the backup would be saved.
 *
 * It walks the whole data root, so dialogs opened at the same time share one walk.
 */
import {
  measureBackup,
  measureOutsideWorkspaces,
  type BackupLayout,
  type PluginSecretFields,
} from "../archive/index.js";
import type { BackupMeasureResponse, BackupStatus } from "../types.js";
import { freeBytesAt } from "./folders.js";
import { secretKindsOf } from "./secret-kinds.js";

export type BackupMeasurement = Omit<BackupMeasureResponse, keyof BackupStatus>;

export interface BackupMeasurerDeps {
  layout: BackupLayout;
  dbPath: string;
  pluginSecretFields: PluginSecretFields;
}

export class BackupMeasurer {
  private inFlight: Promise<Omit<BackupMeasurement, "freeBytes">> | null = null;

  constructor(private readonly deps: BackupMeasurerDeps) {}

  async measure(folder: string): Promise<BackupMeasurement> {
    this.inFlight ??= this.walk().finally(() => {
      this.inFlight = null;
    });
    const [measured, freeBytes] = await Promise.all([this.inFlight, freeBytesAt(folder)]);
    return { ...measured, freeBytes };
  }

  private async walk(): Promise<Omit<BackupMeasurement, "freeBytes">> {
    const m = await measureBackup(this.deps.layout, this.deps.dbPath, {
      includeLogs: true,
      pluginSecretFields: this.deps.pluginSecretFields,
    });
    return {
      parts: m.parts,
      counts: { projects: m.projects, agents: m.agents, sessions: m.sessions },
      outside: await measureOutsideWorkspaces(m.workspaces),
      secrets: secretKindsOf(m.secretPlaces),
    };
  }
}
