/**
 * Each library's staged entry carries an HttpError class of its own (tsup.library.ts), so an error
 * that crosses from one to another, or to the server, is no `instanceof` the reader's.
 *
 * - Given an HttpError of another copy of the module, `isHttpError` knows it.
 * - No server code of a library, and none of the server, asks for one with `instanceof`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import { HttpError, isHttpError } from "../src/errors.js";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

it("knows another copy's HttpError by its brand", async () => {
  vi.resetModules();
  const other = await import("../src/errors.js");
  const err = new other.HttpError(404, "not_found", "Gone.");
  expect(err).not.toBeInstanceOf(HttpError);
  expect(isHttpError(err)).toBe(true);
});

it("is asked for by its brand in every library and in the server", () => {
  const libraries = fs.readdirSync(path.join(ROOT, "library")).map((name) => `library/${name}/src`);
  const asking = [...libraries, "packages/server/src"].flatMap((dir) => {
    if (!fs.existsSync(path.join(ROOT, dir))) return [];
    return fs
      .readdirSync(path.join(ROOT, dir), { recursive: true, encoding: "utf8" })
      .map((file) => `${dir}/${file.replaceAll("\\", "/")}`)
      .filter((file) => file.endsWith(".ts") && !file.startsWith(`${dir}/web/`))
      .filter((file) =>
        /instanceof HttpError\b/.test(fs.readFileSync(path.join(ROOT, file), "utf8")),
      );
  });
  expect(asking).toEqual([]);
});
