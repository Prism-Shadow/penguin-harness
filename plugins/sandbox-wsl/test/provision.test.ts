/**
 * Where the provisioning script gets the distro's packages. The script really runs, in sh, with
 * its /etc under a temporary directory and stand-ins for apt-get and apk that know which
 * addresses can be reached.
 *
 * - Given no mirror is set and the official archive answers, only the official archive is asked.
 * - Given no mirror is set and it does not, the packages come from the TUNA mirror, and the
 *   distro's own sources still name the official archive afterwards.
 * - Given a mirror is set, it is the only address asked, whether it answers or not.
 * - Given no address answers, provisioning fails.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { provisionScript } from "../src/index.js";

const TUNA = "mirrors.tuna.tsinghua.edu.cn";
/** Each base: its official hosts, and the file that names them in the distro. */
const BASES = {
  ubuntu: {
    official: ["archive.ubuntu.com", "security.ubuntu.com"],
    sources: "apt/sources.list.d/ubuntu.sources",
    before: "URIs: http://archive.ubuntu.com/ubuntu/\nURIs: http://security.ubuntu.com/ubuntu/\n",
  },
  "ubuntu (arm64)": {
    official: ["ports.ubuntu.com"],
    sources: "apt/sources.list.d/ubuntu.sources",
    before: "URIs: http://ports.ubuntu.com/ubuntu-ports/\n",
  },
  alpine: {
    official: ["dl-cdn.alpinelinux.org"],
    sources: "apk/repositories",
    before: "",
  },
} as const;
const NAMES = Object.keys(BASES) as (keyof typeof BASES)[];

/**
 * apt-get and apk as the script uses them: the hosts in effect are logged at each install, which
 * succeeds when all of them can be reached. apt-get's `update` reports success either way, as
 * the real one does.
 */
const MANAGER = `#!/bin/sh
sources="$SOURCES"
command=
for arg in "$@"; do
  case "$arg" in
    Dir::Etc::sourceparts=*) sources="\${arg#*=}/ubuntu.sources" ;;
    update | install | add) [ -n "$command" ] || command="$arg" ;;
  esac
done
[ "$command:\${0##*/}" = "update:apt-get" ] && exit 0
hosts=$(sed -n 's|.*https\\{0,1\\}://\\([^/]*\\)/.*|\\1|p' "$sources" | sort -u)
[ "$command" = update ] || echo $hosts >> "$ASKED"
for host in $hosts; do
  case " $REACHABLE " in *" $host "*) ;; *) exit 1 ;; esac
done
`;

/** The distro's sed edits in place with a bare `-i`; the one of macOS wants a suffix after it. */
const MACOS_SED = `#!/bin/sh
[ "$1" = -i ] && shift && exec /usr/bin/sed -i '' "$@"
exec /usr/bin/sed "$@"
`;

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-provision-"));
  fs.mkdirSync(path.join(dir, "bin"));
  for (const name of ["apt-get", "apk"]) {
    fs.writeFileSync(path.join(dir, "bin", name), MANAGER, { mode: 0o755 });
  }
  for (const name of ["id", "bwrap", "rg"]) {
    fs.writeFileSync(path.join(dir, "bin", name), "#!/bin/sh\n", { mode: 0o755 });
  }
  if (process.platform === "darwin") {
    fs.writeFileSync(path.join(dir, "bin", "sed"), MACOS_SED, { mode: 0o755 });
  }
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function provision(name: keyof typeof BASES, mirror: string, reachable: readonly string[]) {
  const { sources, before } = BASES[name];
  const etc = path.join(dir, "etc");
  const file = path.join(etc, sources);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, before);
  fs.writeFileSync(path.join(etc, "alpine-release"), "3.25.1\n");
  const asked = path.join(dir, "asked");
  fs.writeFileSync(asked, "");
  const base = name === "alpine" ? "alpine" : "ubuntu";
  const run = spawnSync("sh", ["-s"], {
    input: provisionScript(base, mirror, ["git"]).replaceAll("/etc/", `${etc}/`),
    encoding: "utf8",
    env: {
      PATH: `${path.join(dir, "bin")}:${process.env.PATH}`,
      SOURCES: file,
      ASKED: asked,
      REACHABLE: reachable.join(" "),
    },
  });
  const attempts = fs.readFileSync(asked, "utf8").split("\n").filter(Boolean);
  return {
    ok: run.status === 0 && run.stdout.includes("PENGUIN-PROVISIONED"),
    attempts,
    sourcesAfter: fs.readFileSync(file, "utf8"),
  };
}

// The script is for the distro's own sh.
describe.skipIf(process.platform === "win32")("the distro's packages", () => {
  it.each(NAMES)("come from the official archive of %s when it answers", (name) => {
    const { official } = BASES[name];
    const got = provision(name, "", [...official, TUNA]);
    expect(got.ok).toBe(true);
    expect(got.attempts).toEqual([official.join(" ")]);
  });

  it.each(NAMES)("come from TUNA when the official archive of %s does not", (name) => {
    const { official } = BASES[name];
    const got = provision(name, "", [TUNA]);
    expect(got.ok).toBe(true);
    expect(got.attempts.at(-1)).toBe(TUNA);
    for (const host of official) expect(got.sourcesAfter).toContain(host);
    expect(got.sourcesAfter).not.toContain(TUNA);
  });

  it.each(["ubuntu", "alpine"] as const)("come only from the mirror set for %s", (name) => {
    const mirror = `http://mirror.example/${name}`;
    const all = [...BASES[name].official, TUNA];
    const got = provision(name, mirror, [...all, "mirror.example"]);
    expect(got.ok).toBe(true);
    expect(got.attempts).toEqual(["mirror.example"]);
    expect(provision(name, mirror, all).ok).toBe(false);
  });

  it.each(NAMES)("fail to install when no address of %s answers", (name) => {
    expect(provision(name, "", []).ok).toBe(false);
  });
});
