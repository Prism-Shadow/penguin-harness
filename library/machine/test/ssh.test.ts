/** Host-entry validation and command argument boundaries, without running SSH. */
import { describe, expect, it } from "vitest";
import { scpArgs, sessionArgs, sshArgs } from "../src/commands.js";
import { validateHostEntry } from "../src/ssh-config.js";

const host = { alias: "build-box", hostName: "build-box.example.net", user: "build-user" };

describe("SSH host validation", () => {
  it.each(["alias", "hostName", "user"] as const)("rejects a leading dash in %s", (field) => {
    expect(validateHostEntry({ ...host, [field]: "-dash" })).toEqual({ field, why: "invalid" });
  });

  it("accepts internal dashes in host fields and leaves identity file validation unchanged", () => {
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
