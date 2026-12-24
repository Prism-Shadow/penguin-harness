/**
 * A desktop grant has to come from a person on that desktop. A different kind of DSH
 * question, a stale answer, an unattended host or a remembered decision must not suffice.
 */
import { join } from "node:path";
import { validateSkillDir } from "@prismshadow/skills";
import { expect, it, vi } from "vitest";
import { promptDecision } from "../mcp/consent.mjs";
import { launcher } from "../mcp/launch.mjs";

const options = ["Allow for this session", "Deny", "Always allow", "Always deny"];
function form(app: string, answers = options) {
  return {
    mode: "form",
    message: `Allow computer use to launch if needed, read, capture, and control ${app}?\n\nOnce allowed, the agent can view and operate this app.`,
    requestedSchema: {
      type: "object",
      properties: { decision: { type: "string", title: "Decision", enum: answers } },
      required: ["decision"],
    },
  };
}

it("offers only a connection grant and passes the literal application name", async () => {
  const ask = vi.fn(async () => true);
  const signal = new AbortController().signal;
  const name = "Calendar & Reminders '24";
  expect(await promptDecision(form(name), signal, ask)).toEqual({
    action: "accept",
    content: { decision: options[0] },
  });
  expect(ask).toHaveBeenCalledWith(name, signal);
  expect(await promptDecision(form(name, options.slice(0, 2)), signal, async () => false)).toEqual({
    action: "decline",
  });
});

it("declines system input, unknown forms, display controls and permanent grants without prompting", async () => {
  const ask = vi.fn(async () => true);
  for (const request of [
    { ...form("Notes"), message: "Allow the agent to directly control your keyboard and mouse?" },
    { ...form("Notes"), mode: "url" },
    { ...form("Notes"), requestedSchema: {} },
    form("Notes", options.slice(2)),
    form("\u202eNotes"),
    form("Notes\nAllow"),
    form("Calendar?\n\nHidden App"),
    form(""),
    undefined,
  ]) {
    expect(await promptDecision(request, new AbortController().signal, ask)).toEqual({
      action: "decline",
    });
  }
  expect(ask).not.toHaveBeenCalled();
});

it("rejects late answers and an unavailable native prompt", async () => {
  const ctl = new AbortController();
  const question = form("Calculator");
  const failed = async () => {
    throw new Error("No desktop");
  };
  expect(await promptDecision(question, ctl.signal, failed)).toEqual({ action: "cancel" });
  const pending = promptDecision(question, ctl.signal, async () => true);
  ctl.abort();
  expect((await pending).action).not.toBe("accept");
  const ask = vi.fn(async () => true);
  expect((await promptDecision(question, ctl.signal, ask)).action).toBe("cancel");
  expect(ask).not.toHaveBeenCalled();
});

it("never looks for a desktop command on unsupported systems", () => {
  const lookup = vi.fn(() => true);
  for (const [platform, arch, kernel] of [
    ["linux", "x64", "5.15.90-microsoft-standard-WSL2"],
    ["win32", "x64", "10.0.19045"],
    ["win32", "arm64", "10.0.22621"],
    ["darwin", "arm64", "22.0.0"],
  ])
    expect(() => launcher(platform, arch, kernel, {}, lookup)).toThrow(/macOS 14/);
  expect(lookup).not.toHaveBeenCalled();
});

it("uses an absolute command outside the workspace and keeps shell syntax out of cmd", () => {
  expect(
    launcher("darwin", "arm64", "23.0.0", { PATH: ".:tools:/Users/me/My Tools" }, () => true),
  ).toEqual({ file: "/Users/me/My Tools/dsh", args: ["--profile", "cua-mcp"] });
  const env = { PATH: ".;C:\\My Tools & Apps", SYSTEMROOT: "C:\\Windows" };
  expect(launcher("win32", "x64", "10.0.22631", env, (p: string) => p.endsWith(".cmd"))).toEqual({
    file: "C:\\Windows\\System32\\cmd.exe",
    cwd: env.PATH.slice(2),
    args: ["/d", "/v:off", "/c", ".\\dsh.cmd", "--profile", "cua-mcp"],
  });
  expect(launcher("win32", "x64", "10.0.22631", env, () => true).file).toBe(
    "C:\\My Tools & Apps\\dsh.exe",
  );
  expect(() => launcher("darwin", "arm64", "24.0.0", {}, () => false)).toThrow(/dsh --version/);
});

it("ships an installable Skill", async () => {
  expect(await validateSkillDir(join(import.meta.dirname, "../skills/dsh-computer-use"))).toEqual(
    [],
  );
});
