/**
 * Reading the user's PATH before the `penguin` command is added to it (src/win-user-path.ts). The
 * value is written back with one entry more, so what is read must be the PATH itself.
 *
 * - Given a PATH with Chinese folders and %VAR% entries, it reads back exactly as stored. With
 *   the real reg.exe (Windows only, under a throwaway key removed afterwards), and through a
 *   stand-in for its output everywhere.
 * - Given a PATH an older version already damaged, it reads back as stored, so an app that is on
 *   it is still found there.
 * - Given a user with no PATH of their own, there is no value.
 * - Given a program that failed, a value of another type or one with a line break in it, the read
 *   fails, so nothing is written.
 */
import { execFileSync } from "node:child_process";
import { afterAll, describe, expect, it } from "vitest";
import { readWindowsUserPath } from "../src/win-user-path.js";
import type { RunProgram } from "../src/win-user-path.js";

const STORED = "D:\\软件\\bin;C:\\Users\\张三\\Python;%USERPROFILE%\\go\\bin";

const prints =
  (...values: string[]): RunProgram =>
  async () => ({
    stdout: ["", "HKEY_CURRENT_USER\\Environment", ...values, "", ""].join("\r\n"),
  });
const temp = "    TEMP    REG_EXPAND_SZ    %USERPROFILE%\\Temp";
const pathValue = (value: string) => `    Path    REG_EXPAND_SZ    ${value}`;

describe("reading the user PATH", () => {
  it.each([
    ["stored", STORED],
    ["damaged by an older version", "D:\\\uFFFD\uFFFD\\bin;C:\\Penguin\\bin"],
  ])("answers with the value as it is %s", async (_, value) => {
    const read = await readWindowsUserPath(prints(temp, pathValue(value), temp));
    expect(read).toEqual({ ok: true, value });
    expect(await readWindowsUserPath(prints(pathValue(value)))).toEqual({ ok: true, value });
  });

  it("answers with no value for a user who has none", async () => {
    expect(await readWindowsUserPath(prints(temp))).toEqual({ ok: true, value: null });
  });

  it.each<[string, RunProgram]>([
    ["the program failed", () => Promise.reject(Object.assign(new Error("failed"), { code: 1 }))],
    ["nothing was printed", async () => ({ stdout: "" })],
    ["the value has another type", prints("    Path    REG_MULTI_SZ    C:\\a\\0C:\\b", temp)],
    ["the value goes on after a line break", prints(pathValue("C:\\a"), "C:\\b", temp)],
  ])("fails when %s", async (_, run) => {
    expect(await readWindowsUserPath(run)).toMatchObject({ ok: false });
  });
});

describe.runIf(process.platform === "win32")("with the real reg.exe", () => {
  const key = `HKCU\\Software\\PenguinHarnessTest-${process.pid}`;
  const reg = (...args: string[]) =>
    execFileSync("reg", args, { stdio: "ignore", windowsHide: true });

  afterAll(() => reg("delete", key, "/f"));

  it("reads Chinese folders and %VAR% entries back exactly, and no value where there is none", async () => {
    // A key that is not there is a failed read, not a user without a PATH.
    expect(await readWindowsUserPath(undefined, key)).toMatchObject({ ok: false });
    reg("add", key, "/v", "TEMP", "/d", "x", "/f");
    expect(await readWindowsUserPath(undefined, key)).toEqual({ ok: true, value: null });
    reg("add", key, "/v", "Path", "/t", "REG_EXPAND_SZ", "/d", STORED, "/f");
    expect(await readWindowsUserPath(undefined, key)).toEqual({ ok: true, value: STORED });
  });
});
