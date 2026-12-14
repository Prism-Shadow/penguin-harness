/**
 * The install's secrets counted by kind, for the backup dialog's word on what a restore without
 * them leaves to type in again. Read off the places the measurement lists (`secretPlaces`, written
 * by the archive's secret table — secret-locations.ts, toml-secrets.ts and the walk's vault and SSH
 * password files), so the kinds follow that table: a new kind of place joins here with it.
 */
import type { BackupSecretKinds } from "../types.js";

/** Counts `places` by kind; a place no kind claims (an unreadable file noted there) is not counted. */
export function secretKindsOf(places: readonly string[]): BackupSecretKinds {
  const kinds: BackupSecretKinds = {
    modelKeys: 0,
    modelSignIns: 0,
    vaults: 0,
    bots: 0,
    sshPasswords: 0,
    pluginSettings: 0,
  };
  for (const place of places) {
    if (place.endsWith(".vault.toml")) kinds.vaults += 1;
    else if (place.startsWith("machines/ssh-passwords/")) kinds.sshPasswords += 1;
    else if (place.startsWith("messaging bot ")) kinds.bots += 1;
    else if (place.startsWith("model sign-in ")) kinds.modelSignIns += 1;
    else if (place.startsWith("plugin settings ")) kinds.pluginSettings += 1;
    else if (/\.project_config\.toml: .*api_key$/.test(place)) kinds.modelKeys += 1;
  }
  return kinds;
}
