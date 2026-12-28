// Folders and files: the Workspace as it was, the versions of a result, and putting the better one
// where the first one lies.
import fs from "node:fs";
import path from "node:path";
import { listFiles, readText, sha256, writeText } from "./files.mjs";

/** The most that is copied. A larger Workspace gets no run: its work could not be tried apart. */
const [MOST_FILES, MOST_BYTES] = [3000, 60 * 1024 * 1024];
/** What running a program leaves behind is no part of a result. */
const LEFTOVER = /(^|\/)(__pycache__|\.pytest_cache)\/|\.pyc$/;

const hashOf = (file) => {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  return stat?.isFile() ? sha256(fs.readFileSync(file)) : null;
};
export function copyFiles(from, to, files = listFiles(from)) {
  fs.mkdirSync(to, { recursive: true });
  for (const rel of files) {
    if (!fs.lstatSync(path.join(from, rel)).isFile()) continue;
    fs.mkdirSync(path.dirname(path.join(to, rel)), { recursive: true });
    fs.copyFileSync(path.join(from, rel), path.join(to, rel));
  }
}

/** Copies the Workspace; false when it is too large for that. */
export function keepWorkspace(from, to) {
  const files = listFiles(from);
  const bytes = () => files.reduce((sum, rel) => sum + fs.lstatSync(path.join(from, rel)).size, 0);
  if (files.length > MOST_FILES || bytes() > MOST_BYTES) return false;
  copyFiles(from, to, files);
  return true;
}

/** The files in `dir` that are new or other than in `origin`. */
export const changedFiles = (dir, origin) =>
  listFiles(dir).filter((rel) => {
    const hash = LEFTOVER.test(rel) ? null : hashOf(path.join(dir, rel));
    return hash !== null && hash !== hashOf(path.join(origin, rel));
  });

/** Keeps a version of the result: the words for the user, and the files that came with them. */
export function keepVersion(to, { answer, dir, origin }) {
  writeText(path.join(to, "answer.md"), `${answer.trim()}\n`);
  copyFiles(dir, path.join(to, "files"), changedFiles(dir, origin));
}
export const filesOf = (version) => listFiles(path.join(version, "files"));
export const answerOf = (version) => (readText(path.join(version, "answer.md")) ?? "").trim();
const plain = (text) => text.replace(/\s+/g, "");
export const sameVersion = (a, b) =>
  plain(answerOf(a)) === plain(answerOf(b)) &&
  filesOf(a).join() === filesOf(b).join() &&
  filesOf(a).every((f) => hashOf(path.join(a, "files", f)) === hashOf(path.join(b, "files", f)));

/** A folder to try a version in: the Workspace as it was, with the version's files on top. */
export function layOut(to, version, origin) {
  copyFiles(origin, to);
  copyFiles(path.join(version, "files"), to);
}

/** Characters without white space, for whoever judges whether something is short. */
export const sizeOf = (version) =>
  [answerOf(version), ...filesOf(version).map((f) => readText(path.join(version, "files", f)))]
    .map((text) => plain(text).length)
    .reduce((a, b) => a + b, 0);

/**
 * Puts the files of the better version where those of the first one lie. When one of them is not as
 * the first version left it, the user has been at it: then all go into a folder of their own.
 */
export function deliver(workspace, { first, final, origin }, folder) {
  const files = filesOf(final);
  const left = (rel) => hashOf(path.join(first, "files", rel)) ?? hashOf(path.join(origin, rel));
  const edited = files.some((rel) => hashOf(path.join(workspace, rel)) !== left(rel));
  copyFiles(path.join(final, "files"), edited ? path.join(workspace, folder) : workspace, files);
  return { files, ...(edited ? { folder } : {}) };
}
