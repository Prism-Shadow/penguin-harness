/**
 * Scenarios:
 * - Given files of two types, then their icons differ, and two files of one type share theirs.
 * - Given a path with folders, or an extension in capitals, then the file's own type decides.
 * - Given a file known by its whole name, then it has its type's icon, variants included.
 * - Given a name that tells nothing (no extension, an unknown one, a dotfile), then it is a plain file.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FileTypeIcon } from "../src";

const icon = (path: string) => renderToStaticMarkup(createElement(FileTypeIcon, { path }));

describe("FileTypeIcon", () => {
  it("tells types apart and draws one type the same", () => {
    expect(icon("a.ts")).not.toBe(icon("a.py"));
    expect(icon("a.csv")).not.toBe(icon("a.png"));
    expect(icon("a.ts")).toBe(icon("b.ts"));
  });

  it("goes by the file, not its folders or the case of its extension", () => {
    expect(icon("docs.md/app.ts")).toBe(icon("app.ts"));
    expect(icon("C:\\work\\app.ts")).toBe(icon("app.ts"));
    expect(icon("LOGO.PNG")).toBe(icon("logo.png"));
  });

  it("knows files that go by their whole name", () => {
    expect(icon("deploy/Dockerfile")).not.toBe(icon("LICENSE"));
    expect(icon("Dockerfile.dev")).toBe(icon("Dockerfile"));
    expect(icon(".env.local")).toBe(icon("config.yaml"));
  });

  it("draws a plain file for a name that tells nothing", () => {
    expect(icon("data.xyz")).toBe(icon("LICENSE"));
    expect(icon("src.ts/notes")).toBe(icon("LICENSE"));
    expect(icon(".ts")).toBe(icon("LICENSE"));
  });
});
