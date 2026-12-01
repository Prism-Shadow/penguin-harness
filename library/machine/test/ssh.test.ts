/**
 * Host-entry validation and command argument boundaries, without running SSH.
 * Colons are refused in aliases but accepted in IPv6 host names; quotes and shell
 * metacharacters are refused in host names and users. A domain-qualified username
 * with a backslash is accepted.
 */
import { describe, expect, it } from "vitest";
import { scpArgs, sessionArgs, sshArgs } from "../src/commands.js";
import { validateHostEntry } from "../src/ssh-config.js";

const host = { alias: "build-box", hostName: "build-box.example.net", user: "build-user" };

describe("SSH host validation", () => {
  it.each(["=", "team@build-box", "foo/bar"])("rejects invalid alias %j", (alias) => {
    expect(validateHostEntry({ ...host, alias })).toEqual({ field: "alias", why: "invalid" });
  });

  it.each(["*", "{a,b}"])("rejects glob syntax in host names and users: %s", (value) => {
    expect(validateHostEntry({ ...host, hostName: value })).toEqual({
      field: "hostName",
      why: "invalid",
    });
    expect(validateHostEntry({ ...host, user: value })).toEqual({ field: "user", why: "invalid" });
  });

  it("accepts safe aliases and usernames", () => {
    expect(validateHostEntry({ ...host, alias: "build+lab" })).toBeNull();
    expect(validateHostEntry({ ...host, user: "team@build-box" })).toBeNull();
  });

  it.each(["fe80::1%eth0", "host%h", "host%%"])(
    "rejects percent tokens in host name %j",
    (hostName) => {
      expect(validateHostEntry({ ...host, hostName })).toEqual({
        field: "hostName",
        why: "invalid",
      });
    },
  );

  it.each(["alias", "hostName", "user"] as const)("rejects a leading dash in %s", (field) => {
    expect(validateHostEntry({ ...host, [field]: "-dash" })).toEqual({ field, why: "invalid" });
  });

  it("rejects colons in aliases but accepts IPv6 host names", () => {
    expect(validateHostEntry({ ...host, alias: "build:box" })).toEqual({
      field: "alias",
      why: "invalid",
    });
    expect(validateHostEntry({ ...host, hostName: "::1" })).toBeNull();
    expect(validateHostEntry({ ...host, hostName: "2001:db8::1" })).toBeNull();
  });

  it("accepts a domain-qualified username but not a backslash in a host name", () => {
    expect(validateHostEntry({ ...host, user: "DOMAIN\\alice" })).toBeNull();
    expect(validateHostEntry({ ...host, hostName: "build\\box" })).toEqual({
      field: "hostName",
      why: "invalid",
    });
  });

  it.each(["-oProxyCommand=id", "alice;id", "alice{id}", "\\alice"])(
    "rejects invalid username %j",
    (user) => {
      expect(validateHostEntry({ ...host, user })).toEqual({ field: "user", why: "invalid" });
    },
  );

  it.each(Array.from(`"';&|\`$<>()`))("rejects %j in host names and users", (character) => {
    expect(validateHostEntry({ ...host, hostName: `host${character}name` })).toEqual({
      field: "hostName",
      why: "invalid",
    });
    expect(validateHostEntry({ ...host, user: `build${character}user` })).toEqual({
      field: "user",
      why: "invalid",
    });
  });

  it.each(["~/.ssh/id_ed25519", "${HOME}/.ssh/id_ed25519", "C:\\Users\\alice\\.ssh\\id_ed25519"])(
    "accepts identity file path %s",
    (identityFile) => {
      expect(validateHostEntry({ ...host, identityFile })).toBeNull();
    },
  );

  it.each([" ", "\n", "\0", "\x1f", "\x7f", "#", '"', "'"])(
    "rejects %j in identity file paths",
    (character) => {
      expect(validateHostEntry({ ...host, identityFile: `key${character}file` })).toEqual({
        field: "identityFile",
        why: "invalid",
      });
    },
  );

  it("rejects an identity file beginning with an equals sign", () => {
    expect(validateHostEntry({ ...host, identityFile: "=key" })).toEqual({
      field: "identityFile",
      why: "invalid",
    });
  });

  it("accepts internal dashes in host fields and allows a leading dash in an identity file", () => {
    expect(validateHostEntry({ ...host, identityFile: "-key" })).toBeNull();
  });
});

describe("SSH command arguments", () => {
  it("ends option parsing before the SSH destination and command", () => {
    expect(sshArgs(host, "true").slice(-3)).toEqual(["--", "build-box", "true"]);
  });

  it("ends option parsing before both SCP operands", () => {
    expect(scpArgs(host, ["/tmp/local"], "/tmp/remote").slice(-3)).toEqual([
      "--",
      "/tmp/local",
      "build-box:/tmp/remote",
    ]);
  });

  it("ends option parsing before the SSH session destination and shell", () => {
    expect(sessionArgs(host, 49152).slice(-3)).toEqual(["--", "build-box", "sh"]);
  });
});
