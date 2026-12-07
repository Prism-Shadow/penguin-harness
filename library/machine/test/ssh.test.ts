/**
 * Host-entry validation and SSH/SCP command argument boundaries, without running SSH.
 */
import { describe, expect, it } from "vitest";
import { scpArgs, sessionArgs, sshArgs } from "../src/commands.js";
import { validateHostEntry } from "../src/ssh-config.js";

const host = { alias: "build-box", hostName: "build-box.example.net", user: "build-user" };

describe("SSH host validation", () => {
  it("accepts safe aliases, IPv6 host names, domain usernames, and identity paths", () => {
    for (const override of [
      { alias: "build+lab" },
      { alias: "café" },
      { alias: "cafe\u0301" },
      { alias: "किरण" },
      { hostName: "::1" },
      { hostName: "2001:db8::1" },
      { user: "team@build-box" },
      { user: "DOMAIN\\alice" },
      { identityFile: "~/.ssh/id_ed25519" },
      { identityFile: "${HOME}/.ssh/id_ed25519" },
      { identityFile: "C:\\Users\\alice\\.ssh\\id_ed25519" },
      { identityFile: "-key" },
    ]) {
      expect(validateHostEntry({ ...host, ...override }), JSON.stringify(override)).toBeNull();
    }
  });

  it("rejects unsafe tokens, leading dashes, percent expansion, colons in aliases, and shell metacharacters", () => {
    const cases: Array<[keyof typeof host | "identityFile", string[]]> = [
      ["alias", ["=", "team@build-box", "foo/bar", "build:box", "-dash"]],
      [
        "hostName",
        [
          "*",
          "{a,b}",
          "fe80::1%eth0",
          "host%h",
          "host%%",
          "-dash",
          "build\\box",
          'a"b',
          "a;b",
          "a$b",
        ],
      ],
      ["user", ["*", "{a,b}", "-dash", "-oProxyCommand=id", "alice;id", "\\alice", "a'b", "a`b"]],
      [
        "identityFile",
        ["=key", "key file", "key\nfile", "key\0file", "key#file", 'key"file', "key'file"],
      ],
    ];
    for (const [field, values] of cases) {
      for (const value of values) {
        expect(
          validateHostEntry({ ...host, [field]: value }),
          `${field}=${JSON.stringify(value)}`,
        ).toEqual({
          field,
          why: "invalid",
        });
      }
    }
  });
});

describe("SSH command arguments", () => {
  it("terminates option parsing with -- before destination operands", () => {
    expect(sshArgs(host, "true").slice(-3)).toEqual(["--", "build-box", "true"]);
    expect(scpArgs(host, ["/tmp/local"], "/tmp/remote").slice(-3)).toEqual([
      "--",
      "/tmp/local",
      "build-box:/tmp/remote",
    ]);
    expect(sessionArgs(host, 49152).slice(-3)).toEqual(["--", "build-box", "sh"]);
  });
});
