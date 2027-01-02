/**
 * Publishing the spell-check dictionaries (scripts/publish-spellcheck-dictionaries-to-oss.sh),
 * against an ossutil stand-in that keeps the bucket in a directory and a curl that reads it:
 * - Every file lands under releases/spellcheck-dictionaries/, the list of the Electron release
 *   after all the others; a second run stores nothing again.
 * - A file already published with other bytes stops the run, and stays as it was.
 * - A file that does not match the list is refused before anything is stored.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../publish-spellcheck-dictionaries-to-oss.sh",
);
const LIST = "electron-1.2.3.sha256";

/** `cp` from the bucket and `api put-object` into it, over $BUCKET_DIR; each put is logged. */
const OSSUTIL = `#!/bin/sh
if [ "$1" = cp ]; then exec cp "$BUCKET_DIR/\${2#oss://*/}" "$3"; fi
while [ $# -gt 0 ]; do
  case "$1" in --key) key="$2" ;; --body) body="\${2#file://}" ;; esac
  shift
done
[ ! -e "$BUCKET_DIR/$key" ] || exit 1
mkdir -p "$(dirname "$BUCKET_DIR/$key")"
echo "$key" >> "$BUCKET_DIR/puts"
exec cp "$body" "$BUCKET_DIR/$key"
`;
const CURL = `#!/bin/sh
for url; do :; done
exec cat "$BUCKET_DIR/\${url#https://bucket.example/}"
`;

function setUp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-dictionaries-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (file, body, mode) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), body, { mode });
  };
  write("bin/ossutil", OSSUTIL, 0o755);
  write("bin/curl", CURL, 0o755);
  write("files/en-us-10-1.bdic", "words");
  write("files/source/abc/NOTICE.txt", "whose words");
  const sum = createHash("sha256").update("words").digest("hex");
  write(`files/${LIST}`, `${sum}  en-us-10-1.bdic\n`);
  fs.mkdirSync(path.join(dir, "bucket"));
  const at = (name) => path.join(dir, "bucket/releases/spellcheck-dictionaries", name);
  return {
    write,
    at,
    puts: () => {
      const log = path.join(dir, "bucket/puts");
      if (!fs.existsSync(log)) return [];
      return fs
        .readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .map((key) => key.replace("releases/spellcheck-dictionaries/", ""));
    },
    publish: () =>
      spawnSync("sh", [SCRIPT, path.join(dir, "files")], {
        encoding: "utf8",
        env: {
          PATH: `${path.join(dir, "bin")}:${process.env.PATH}`,
          TMPDIR: dir,
          BUCKET_DIR: path.join(dir, "bucket"),
          OSS_BUCKET: "bucket",
          OSS_REGION: "region",
          OSS_ENDPOINT: "https://oss.example",
          OSS_PUBLIC_BASE_URL: "https://bucket.example",
        },
      }),
  };
}

it("publishes every file, the list last, and stores nothing twice", (t) => {
  const s = setUp(t);
  const first = s.publish();
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(s.puts(), ["en-us-10-1.bdic", "source/abc/NOTICE.txt", LIST]);
  assert.equal(fs.readFileSync(s.at("en-us-10-1.bdic"), "utf8"), "words");

  assert.equal(s.publish().status, 0);
  assert.equal(s.puts().length, 3);
});

it("stops at a file already published with other bytes, and leaves it", (t) => {
  const s = setUp(t);
  s.write("bucket/releases/spellcheck-dictionaries/en-us-10-1.bdic", "other words");
  assert.notEqual(s.publish().status, 0);
  assert.equal(fs.readFileSync(s.at("en-us-10-1.bdic"), "utf8"), "other words");
  assert.deepEqual(s.puts(), []);
});

it("refuses a file that is not the one in the list before storing any", (t) => {
  const s = setUp(t);
  s.write("files/en-us-10-1.bdic", "damaged");
  assert.notEqual(s.publish().status, 0);
  assert.deepEqual(s.puts(), []);
});
