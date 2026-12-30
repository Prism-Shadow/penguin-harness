/** The database holds tokens as they are, so its files are readable by this account alone. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { openDatabase } from "../src/index.js";

it.skipIf(process.platform === "win32")("closes a database that others could read", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-db-mode-"));
  const file = path.join(dir, "web.db");
  try {
    fs.writeFileSync(file, "", { mode: 0o644 });
    const db = openDatabase(file);
    db.exec("CREATE TABLE t (x TEXT)");
    const modes = fs.readdirSync(dir).map((name) => fs.statSync(path.join(dir, name)).mode & 0o777);
    db.close();
    expect(new Set(modes)).toEqual(new Set([0o600]));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
