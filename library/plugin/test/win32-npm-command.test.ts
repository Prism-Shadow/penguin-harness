/**
 * Windows PATH npm resolution and `cmd.exe` shim escaping:
 * - Standard Node.js installs resolve directly to sibling `node.exe` + `npm-cli.js` (no shell).
 * - Direct `.exe` / `.com` shims run directly without `cmd.exe`.
 * - Batch `.cmd` shims run through `cmd.exe /d /s /c` with `windowsVerbatimArguments: true` and
 *   double-escaped cmd metacharacters so `^`, `>`, `<`, `|`, `&`, `%`, and `"` survive untouched.
 */
import { describe, expect, it } from "vitest";
import { buildNpmSpawn, escapeWinCmdArg, resolveWindowsPathNpm } from "../src/install.js";

describe("Windows npm command resolution and cmd.exe escaping", () => {
  it("resolves a standard Node.js Windows install to sibling node.exe and npm-cli.js", () => {
    const existing = new Set([
      "C:\\Program Files\\nodejs\\node.exe",
      "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js",
    ]);
    const cmd = resolveWindowsPathNpm("C:\\Program Files\\nodejs\\npm.cmd", (p) => existing.has(p));
    expect(cmd).toEqual({
      label: "npm on PATH (C:\\Program Files\\nodejs\\npm.cmd)",
      file: "C:\\Program Files\\nodejs\\node.exe",
      argv: ["C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js"],
    });
    const spec = buildNpmSpawn(cmd, ["install", "pkg@^1.2.3"]);
    expect(spec).toEqual({
      file: "C:\\Program Files\\nodejs\\node.exe",
      argv: [
        "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js",
        "install",
        "pkg@^1.2.3",
      ],
      windowsVerbatimArguments: false,
    });
  });

  it("invokes .exe npm shims directly without cmd.exe", () => {
    const cmd = resolveWindowsPathNpm("C:\\Users\\Alice\\scoop\\shims\\npm.exe", () => false);
    expect(cmd.useCmdShim).toBeUndefined();
    const spec = buildNpmSpawn(cmd, ["install", "pkg@>=1.0.0"]);
    expect(spec).toEqual({
      file: "C:\\Users\\Alice\\scoop\\shims\\npm.exe",
      argv: ["install", "pkg@>=1.0.0"],
      windowsVerbatimArguments: false,
    });
  });

  it("wraps .cmd shims in escaped cmd.exe /d /s /c with windowsVerbatimArguments", () => {
    const cmd = resolveWindowsPathNpm("C:\\custom\\npm.cmd", () => false);
    expect(cmd.useCmdShim).toBe(true);
    const args = [
      "install",
      "pkg@^1.2.3",
      "pkg@>=1.0.0",
      "https://host/pkg.tgz?token=abc&v=1",
      "C:\\Users\\Alice\\My Folder\\",
    ];
    const spec = buildNpmSpawn(cmd, args, "C:\\Windows\\System32\\cmd.exe");
    expect(spec.file).toBe("C:\\Windows\\System32\\cmd.exe");
    expect(spec.windowsVerbatimArguments).toBe(true);
    expect(spec.argv.slice(0, 3)).toEqual(["/d", "/s", "/c"]);
    expect(spec.argv).toHaveLength(4);
    expect(spec.argv[3]).toBe(`"npm ${args.map(escapeWinCmdArg).join(" ")}"`);
    // Metacharacters are double-escaped for outer cmd.exe and inner .cmd %* expansion.
    expect(escapeWinCmdArg("pkg@^1.2.3")).toBe('^^^"pkg@^^^^1.2.3^^^"');
    expect(escapeWinCmdArg("https://host/pkg.tgz?token=abc&v=1")).toContain("^^^&");
    expect(escapeWinCmdArg("pkg@>=1.0.0")).toContain("^^^>");
    expect(escapeWinCmdArg("C:\\My Folder\\")).toBe('^^^"C:\\My Folder\\\\^^^"');
  });
});
