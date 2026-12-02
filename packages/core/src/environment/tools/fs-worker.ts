/**
 * The file tools' sandboxed helper: a Node process the Session's sandbox confines exactly
 * as it confines a command, serving the {@link FsPort} primitives over one JSON line per
 * request on stdin and one per answer on stdout (binary as base64). Every file-system
 * effect of read_file, edit_file and write_file happens inside it when a Session is
 * confined, so the backend that bounds the Session's commands bounds its file tools too —
 * one policy, one enforcer, and nothing for the harness to re-implement.
 *
 * A tiny `-e` bootstrap reads the helper's program as the first newline-delimited frame on
 * stdin, so argv stays ~330 characters on every platform (including Base64-encoded WSL jobs)
 * and no file has to be shipped beside any bundle that inlines core; it uses only builtin
 * modules and syntax an older Node in a sandbox distro understands. One helper serves a Session,
 * started at its first confined
 * file operation and kept for the next ones; it is started over when the confiner's answer
 * changes (the policy was edited), after a crash, and once all in-flight operations settle
 * after an abort.
 *
 * Paths cross as the host spells them. Inside a Linux distro serving a Windows host (the
 * WSL backend), a drive path is mapped to its `/mnt/<drive>` spelling on the way in and
 * back on the way out, and a `\\wsl.localhost\<distro>` path maps only when `<distro>`
 * matches `WSL_DISTRO_NAME` (canonicalizing mounted `/mnt/<drive>` targets to drive paths).
 */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import readline from "node:readline";
import type { ConfinedSpawn } from "../../interfaces/index.js";
import type { FsDirent, FsFetchResult, FsStat, ToolFs } from "./fs-port.js";

/**
 * The helper's program (CommonJS, builtin modules only — the same shape a hook script
 * has). Ops answer with JSON-serializable results; buffers travel base64. Windows drive
 * and matching WSL distro paths are mapped for a Linux distro and unmapped in answers that
 * carry paths.
 */
export const FS_WORKER_SOURCE = String.raw`
const { randomBytes } = require("node:crypto");
const { constants: fsConstants } = require("node:fs");
const fs = require("node:fs/promises");
const path = require("node:path");
const linux = process.platform !== "win32";
const hasNoFollow = "O_NOFOLLOW" in fsConstants && fsConstants.O_NOFOLLOW !== 0;
const hasODir = "O_DIRECTORY" in fsConstants && fsConstants.O_DIRECTORY !== 0;
const linuxOPath = process.platform === "linux" && (process.arch === "x64" || process.arch === "arm64") ? 0o10000000 : 0;
const dirFlags = fsConstants.O_RDONLY | (hasODir ? fsConstants.O_DIRECTORY : 0) | (hasNoFollow ? fsConstants.O_NOFOLLOW : 0);
const dirPathFlags = linuxOPath ? (linuxOPath | (hasODir ? fsConstants.O_DIRECTORY : 0) | (hasNoFollow ? fsConstants.O_NOFOLLOW : 0)) : 0;
const wslDistro = (process.env.WSL_DISTRO_NAME || "").trim();
const DRIVE = /^(?:\\\\\?[\\/])?([A-Za-z]):(?:[\\/](.*))?$/;
const WSL_UNC = /^(?:\\\\\?[\\/]UNC[\\/]|\\\\|\/\/)(?:wsl\.localhost|wsl\$)[\\/]([^\\/]+)(?:[\\/](.*))?$/i;
const WRITE_CHUNK = 256 * 1024;
function abortErr() {
  return Object.assign(new Error("The operation was aborted"), { name: "AbortError", code: "ABORT_ERR" });
}
function eloopAt(p) {
  return Object.assign(new Error('Too many levels of symbolic links: "' + p + '"'), { code: "ELOOP" });
}
function enotdirAt(p) {
  return Object.assign(new Error("ENOTDIR: not a directory, '" + p + "'"), { code: "ENOTDIR" });
}
function crossDistroErr(p) {
  const detail = wslDistro
    ? 'targets another distro and is not reachable in "' + wslDistro + '"'
    : "is not reachable without an active WSL distro";
  return Object.assign(new Error('WSL path "' + p + '" ' + detail), { code: "EACCES" });
}
function toLocal(p) {
  if (!linux) return p;
  const wsl = WSL_UNC.exec(p);
  if (wsl) {
    if (!wslDistro || wsl[1].toLowerCase() !== wslDistro.toLowerCase()) throw crossDistroErr(p);
    const rest = (wsl[2] || "").split(/[\\/]+/).filter(Boolean);
    return "/" + rest.join("/");
  }
  const m = DRIVE.exec(p);
  if (!m) return p;
  const rest = (m[2] || "").split(/[\\/]+/).filter(Boolean);
  return ["/mnt/" + m[1].toLowerCase()].concat(rest).join("/");
}
function fromLocal(p, like) {
  if (!linux) return p;
  const wsl = WSL_UNC.exec(like);
  const driveLike = DRIVE.test(like);
  if (driveLike || wsl) {
    const m = /^\/mnt\/([a-z])(?:\/(.*))?$/.exec(p);
    if (m) {
      return m[1].toUpperCase() + ":\\" + (m[2] || "").split("/").join("\\");
    }
    if (wslDistro && p.startsWith("/") && (!wsl || wsl[1].toLowerCase() === wslDistro.toLowerCase())) {
      const suffix = p.slice(1).split("/").filter(Boolean).join("\\");
      const distroName = wsl ? wsl[1] : wslDistro;
      return "\\\\wsl.localhost\\" + distroName + (suffix ? "\\" + suffix : "");
    }
  }
  return p;
}
function matchesForbidden(dev, ino, forbidden) {
  if (!Array.isArray(forbidden) || forbidden.length === 0) return false;
  if (dev === 0 && ino === 0) return false;
  return forbidden.some((id) => id && id.dev === dev && id.ino === ino);
}
function mismatchesExpected(dev, ino, expected) {
  if (!expected) return false;
  if (expected.dev === 0 && expected.ino === 0) return true;
  if (typeof dev !== "number" || typeof ino !== "number") return true;
  if (dev === 0 && ino === 0) return true;
  return dev !== expected.dev || ino !== expected.ino;
}
async function openForRead(localPath, rawPath, noFollow, expectedRealPath, expectedIdentity, forbiddenIdentities) {
  const hasForbidden = Array.isArray(forbiddenIdentities) && forbiddenIdentities.length > 0;
  if (!noFollow && !expectedRealPath && !expectedIdentity && !hasForbidden) return fs.open(localPath, "r");
  const before = !hasNoFollow && noFollow ? await fs.lstat(localPath) : null;
  if (before && before.isSymbolicLink()) throw eloopAt(rawPath);
  const fh = hasNoFollow && noFollow
    ? await fs.open(localPath, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW)
    : await fs.open(localPath, "r");
  try {
    const needStat = Boolean(before || expectedRealPath || expectedIdentity || hasForbidden);
    const fdStat = needStat ? await fh.stat() : null;
    if (before && fdStat) {
      if (before.dev !== fdStat.dev || before.ino !== fdStat.ino) throw eloopAt(rawPath);
    }
    if (fdStat && mismatchesExpected(fdStat.dev, fdStat.ino, expectedIdentity)) {
      throw eloopAt(rawPath);
    }
    if (fdStat && matchesForbidden(fdStat.dev, fdStat.ino, forbiddenIdentities)) {
      throw eloopAt(rawPath);
    }
    if (expectedRealPath && fdStat) {
      const expectedLocal = toLocal(expectedRealPath);
      const postReal = await fs.realpath(localPath);
      const postStat = await fs.lstat(postReal);
      if (
        postReal !== expectedLocal ||
        postStat.isSymbolicLink() ||
        postStat.dev !== fdStat.dev ||
        postStat.ino !== fdStat.ino
      ) {
        throw eloopAt(rawPath);
      }
    }
    return fh;
  } catch (err) {
    await fh.close().catch(() => undefined);
    throw err;
  }
}
async function assertStageOwned(stagePath, stageDev, stageIno, hasIdentity, rawTarget) {
  if (!hasIdentity || (stageDev === 0 && stageIno === 0)) throw eloopAt(rawTarget);
  const lst = await fs.lstat(stagePath);
  if (lst.isSymbolicLink() || !lst.isFile()) throw eloopAt(rawTarget);
  if (lst.dev !== stageDev || lst.ino !== stageIno) {
    throw eloopAt(rawTarget);
  }
}
async function unlinkIfOwned(stagePath, stageDev, stageIno, hasIdentity, beforeUnlink) {
  if (!hasIdentity || (stageDev === 0 && stageIno === 0)) return false;
  try {
    const lst = await fs.lstat(stagePath);
    if (lst.isSymbolicLink() || !lst.isFile()) return false;
    if (lst.dev !== stageDev || lst.ino !== stageIno) return false;
    if (beforeUnlink) await beforeUnlink();
    await fs.unlink(stagePath);
    return true;
  } catch {
    return false;
  }
}
async function rmdirIfOwned(dirPath, dirDev, dirIno, hasIdentity) {
  if (!hasIdentity || (dirDev === 0 && dirIno === 0)) return false;
  try {
    const lst = await fs.lstat(dirPath);
    if (lst.isSymbolicLink() || !lst.isDirectory()) return false;
    if (lst.dev !== dirDev || lst.ino !== dirIno) return false;
    await fs.rmdir(dirPath);
    return true;
  } catch {
    return false;
  }
}
async function openDirHandle(targetDir) {
  if (!hasODir) return null;
  if (dirPathFlags) {
    try {
      return await fs.open(targetDir, dirPathFlags);
    } catch (err) {
      const code = err && err.code;
      if (code === "ELOOP" || code === "ENOTDIR" || code === "ENOENT") throw err;
    }
  }
  try {
    return await fs.open(targetDir, dirFlags);
  } catch (err) {
    const code = err && err.code;
    if (code === "EACCES" || code === "EPERM") return null;
    throw err;
  }
}
async function resolveAnchor(dirFh, dev, ino) {
  if (process.platform === "linux" && dirFh) {
    const procPath = "/proc/self/fd/" + dirFh.fd;
    try {
      const pst = await fs.lstat(procPath + "/.");
      if (pst.isDirectory() && pst.dev === dev && pst.ino === ino) return procPath;
    } catch {
      return null;
    }
  }
  if (process.platform === "darwin" && (dev !== 0 || ino !== 0)) {
    const volPath = "/.vol/" + dev + "/" + ino;
    try {
      const vst = await fs.lstat(volPath);
      if (vst.isDirectory() && vst.dev === dev && vst.ino === ino) return volPath;
    } catch {
      return null;
    }
  }
  return null;
}
async function buildBound(rawTarget, expectedDir, dirFh, dev, ino) {
  const anchor = await resolveAnchor(dirFh, dev, ino);
  const verify = async (destParent) => {
    const lst = await fs.lstat(expectedDir);
    if (lst.isSymbolicLink() || !lst.isDirectory()) throw eloopAt(rawTarget);
    if ((dev !== 0 || ino !== 0) && (lst.dev !== dev || lst.ino !== ino)) throw eloopAt(rawTarget);
    if ((await fs.realpath(expectedDir)) !== expectedDir) throw eloopAt(rawTarget);
    if (destParent && destParent !== expectedDir) {
      if ((await fs.realpath(destParent)) !== expectedDir) throw eloopAt(rawTarget);
    }
  };
  return {
    realPath: expectedDir,
    anchor,
    childPath(name) {
      return anchor ? anchor + "/" + name : path.join(expectedDir, name);
    },
    verify,
    async openChild(seg) {
      const candidate = path.join(expectedDir, seg);
      if (anchor) {
        const anchorChild = anchor + "/" + seg;
        const anchorLst = await fs.lstat(anchorChild);
        if (anchorLst.isSymbolicLink() || !anchorLst.isDirectory()) throw eloopAt(rawTarget);
        const childFh = await openDirHandle(anchorChild);
        try {
          if (childFh) {
            const childSt = await childFh.stat();
            if (!childSt.isDirectory() || childSt.dev !== anchorLst.dev || childSt.ino !== anchorLst.ino) {
              throw eloopAt(rawTarget);
            }
          }
          await verify();
          const pathLst = await fs.lstat(candidate);
          if (
            pathLst.isSymbolicLink() ||
            !pathLst.isDirectory() ||
            pathLst.dev !== anchorLst.dev ||
            pathLst.ino !== anchorLst.ino
          ) {
            throw eloopAt(rawTarget);
          }
          const nextReal = await fs.realpath(candidate);
          if (path.dirname(nextReal) !== expectedDir) throw eloopAt(rawTarget);
          const realLst = await fs.lstat(nextReal);
          if (realLst.dev !== anchorLst.dev || realLst.ino !== anchorLst.ino) throw eloopAt(rawTarget);
          return await buildBound(rawTarget, nextReal, childFh, anchorLst.dev, anchorLst.ino);
        } catch (err) {
          if (childFh) await childFh.close().catch(() => undefined);
          throw err;
        }
      }
      await verify();
      const childLst = await fs.lstat(candidate);
      if (childLst.isSymbolicLink() || !childLst.isDirectory()) throw eloopAt(rawTarget);
      const nextReal = await fs.realpath(candidate);
      if (nextReal !== candidate) {
        const realLst = await fs.lstat(nextReal);
        const sameInode =
          (childLst.dev !== 0 || childLst.ino !== 0) &&
          realLst.dev === childLst.dev &&
          realLst.ino === childLst.ino;
        if (!sameInode || path.dirname(nextReal) !== expectedDir) throw eloopAt(rawTarget);
      }
      return bindDir(rawTarget, nextReal, { dev: childLst.dev, ino: childLst.ino });
    },
    async locateOwnedSubdir(tmpDirName, stageDirDev, stageDirIno) {
      if (stageDirDev === 0 && stageDirIno === 0) return null;
      if (anchor) {
        const cand = anchor + "/" + tmpDirName;
        try {
          const st = await fs.lstat(cand);
          if (!st.isSymbolicLink() && st.isDirectory() && st.dev === stageDirDev && st.ino === stageDirIno) {
            return cand;
          }
        } catch {
          return null;
        }
        return null;
      }
      const tryDir = async (dirCand) => {
        try {
          const dLst = await fs.lstat(dirCand);
          if (dLst.isSymbolicLink() || !dLst.isDirectory()) return null;
          if ((dev !== 0 || ino !== 0) && (dLst.dev !== dev || dLst.ino !== ino)) return null;
          const sub = path.join(dirCand, tmpDirName);
          const sLst = await fs.lstat(sub);
          if (!sLst.isSymbolicLink() && sLst.isDirectory() && sLst.dev === stageDirDev && sLst.ino === stageDirIno) {
            return sub;
          }
          return null;
        } catch {
          return null;
        }
      };
      const direct = await tryDir(expectedDir);
      if (direct !== null) return direct;
      if (dev === 0 && ino === 0) return null;
      const parentOfDir = path.dirname(expectedDir);
      if (parentOfDir === expectedDir) return null;
      try {
        for (const sib of await fs.readdir(parentOfDir)) {
          const hit = await tryDir(path.join(parentOfDir, sib));
          if (hit !== null) return hit;
        }
      } catch {}
      return null;
    },
    async close() {
      if (dirFh) {
        const fh = dirFh;
        dirFh = null;
        await fh.close().catch(() => undefined);
      }
    },
  };
}
async function bindDir(rawTarget, expectedDir, expectedIdentity) {
  const initialLst = await fs.lstat(expectedDir);
  if (initialLst.isSymbolicLink() || !initialLst.isDirectory()) throw eloopAt(rawTarget);
  if (mismatchesExpected(initialLst.dev, initialLst.ino, expectedIdentity)) throw eloopAt(rawTarget);
  const dirFh = await openDirHandle(expectedDir);
  if (dirFh) {
    try {
      const fdSt = await dirFh.stat();
      if (!fdSt.isDirectory() || fdSt.dev !== initialLst.dev || fdSt.ino !== initialLst.ino) {
        throw eloopAt(rawTarget);
      }
    } catch (err) {
      await dirFh.close().catch(() => undefined);
      throw err;
    }
  }
  try {
    if ((await fs.realpath(expectedDir)) !== expectedDir) throw eloopAt(rawTarget);
    return await buildBound(rawTarget, expectedDir, dirFh, initialLst.dev, initialLst.ino);
  } catch (err) {
    if (dirFh) await dirFh.close().catch(() => undefined);
    if (err && err.code === "ELOOP") throw err;
    throw eloopAt(rawTarget);
  }
}
async function prepareBoundParent(rawTarget, dest, expectedParentRealPath, verifiedAncestorRealPath, verifiedAncestorIdentity, missingParentSegments, signal) {
  const destParent = path.dirname(dest);
  if (verifiedAncestorRealPath) {
    let current = await bindDir(rawTarget, toLocal(verifiedAncestorRealPath), verifiedAncestorIdentity);
    try {
      const segs = Array.isArray(missingParentSegments) ? missingParentSegments : [];
      for (const seg of segs) {
        if (signal && signal.aborted) throw abortErr();
        await current.verify();
        try {
          await fs.mkdir(current.childPath(seg));
        } catch (err) {
          if (!err || err.code !== "EEXIST") throw err;
        }
        const nextBound = await current.openChild(seg);
        await current.close();
        current = nextBound;
      }
      if (expectedParentRealPath && current.realPath !== toLocal(expectedParentRealPath)) {
        throw eloopAt(rawTarget);
      }
      await current.verify(destParent);
      return current;
    } catch (err) {
      await current.close();
      throw err;
    }
  }
  if (expectedParentRealPath) {
    const bound = await bindDir(rawTarget, toLocal(expectedParentRealPath), verifiedAncestorIdentity);
    try {
      await bound.verify(destParent);
      return bound;
    } catch (err) {
      await bound.close();
      throw err;
    }
  }
  return null;
}
function splitNative(rest) {
  return (linux ? rest.split(/\/+/) : rest.split(/[\\/]+/)).filter(Boolean);
}
function appendNative(base, seg) {
  if (!base) return seg;
  if (!linux) {
    if (base.endsWith("\\") || base.endsWith("/") || /^[A-Za-z]:$/.test(base)) return base + seg;
    return base + "\\" + seg;
  }
  return base.endsWith("/") ? base + seg : base + "/" + seg;
}
async function resolveAllLinks(localTarget, rawTarget) {
  const start = path.isAbsolute(localTarget) ? localTarget : appendNative(process.cwd(), localTarget);
  const parsed = path.parse(start);
  let root = parsed.root;
  let cur = root;
  const queue = splitNative(start.slice(root.length));
  let hops = 0;
  while (queue.length > 0) {
    const seg = queue.shift();
    if (seg === ".") continue;
    if (seg === "..") {
      if (cur !== root) {
        const st = await fs.lstat(cur);
        if (!st.isDirectory()) throw enotdirAt(cur);
      }
      cur = cur === root ? root : path.dirname(cur);
      if (cur.length < root.length) cur = root;
      continue;
    }
    const nextCur = appendNative(cur, seg);
    let link;
    try {
      link = await fs.readlink(nextCur);
    } catch {
      cur = nextCur;
      continue;
    }
    hops += 1;
    if (hops > 40) throw eloopAt(rawTarget);
    if (path.isAbsolute(link)) {
      const lp = path.parse(link);
      root = lp.root;
      cur = root;
      queue.unshift(...splitNative(link.slice(root.length)));
    } else if (!linux && (link.startsWith("\\") || link.startsWith("/"))) {
      const driveRoot = (/^[A-Za-z]:[\\/]/.exec(root) || [])[0] || root;
      cur = driveRoot;
      queue.unshift(...splitNative(link.slice(1)));
    } else {
      const rel = !linux ? link.replace(/^[A-Za-z]:/, "") : link;
      queue.unshift(...splitNative(rel));
    }
  }
  return cur;
}
function matchedStoreEntry(name) {
  const withoutDrive = name.replace(/^[A-Za-z]:/, "");
  const norm = withoutDrive.split(":")[0].replace(/[. ]+$/u, "").toLowerCase();
  if (norm === ".vault.toml" || norm === ".project_config.toml") return norm;
  if (norm.startsWith("..vault.toml.tmp-")) return ".vault.toml";
  if (norm.startsWith("..project_config.toml.tmp-")) return ".project_config.toml";
  return null;
}
async function writeAtomic(target, rawTarget, content, mode, followSymlinks, expectedParentRealPath, verifiedAncestorRealPath, verifiedAncestorIdentity, missingParentSegments, pauseAtStage, reqId, signal) {
  if (signal && signal.aborted) throw abortErr();
  const dest = followSymlinks ? await resolveAllLinks(target, rawTarget) : target;
  const destParent = path.dirname(dest);
  const boundParent = await prepareBoundParent(rawTarget, dest, expectedParentRealPath, verifiedAncestorRealPath, verifiedAncestorIdentity, missingParentSegments, signal);
  const baseName = path.basename(dest);
  const tmpDirName = "." + baseName + ".tmp-" + process.pid + "-" + randomBytes(8).toString("hex");
  const rawStageDir = boundParent ? boundParent.childPath(tmpDirName) : path.join(destParent, tmpDirName);
  const finalDest = boundParent ? boundParent.childPath(baseName) : dest;
  let stageDirDev = 0;
  let stageDirIno = 0;
  let hasDirIdentity = false;
  let stageDirFh = null;
  let stageDirAnchor = null;
  let fh = null;
  let committed = false;
  let stageDev = 0;
  let stageIno = 0;
  let hasFileIdentity = false;
  let stageFilePath = "";
  try {
    if (signal && signal.aborted) throw abortErr();
    if (boundParent && !boundParent.anchor) await boundParent.verify(destParent);
    await fs.mkdir(rawStageDir, { mode: 0o700 });
    const dirLst = await fs.lstat(rawStageDir);
    if (dirLst.isSymbolicLink() || !dirLst.isDirectory()) throw eloopAt(rawTarget);
    stageDirDev = dirLst.dev;
    stageDirIno = dirLst.ino;
    hasDirIdentity = stageDirDev !== 0 || stageDirIno !== 0;
    if (!hasDirIdentity) throw eloopAt(rawTarget);
    stageDirFh = await openDirHandle(rawStageDir);
    if (stageDirFh) {
      const fdSt = await stageDirFh.stat();
      if (!fdSt.isDirectory() || fdSt.dev !== stageDirDev || fdSt.ino !== stageDirIno) {
        throw eloopAt(rawTarget);
      }
    }
    stageDirAnchor = await resolveAnchor(stageDirFh, stageDirDev, stageDirIno);
    if (linux) {
      await fs.chmod(stageDirAnchor || rawStageDir, 0o700 | (dirLst.mode & 0o2000));
    }
    if (boundParent && !boundParent.anchor) await boundParent.verify(destParent);
    stageFilePath = stageDirAnchor ? stageDirAnchor + "/stage" : path.join(rawStageDir, "stage");
    if (signal && signal.aborted) throw abortErr();
    fh = await fs.open(stageFilePath, "wx", mode);
    const st = await fh.stat();
    stageDev = st.dev;
    stageIno = st.ino;
    hasFileIdentity = stageDev !== 0 || stageIno !== 0;
    if (!hasFileIdentity) throw eloopAt(rawTarget);
    await assertStageOwned(stageFilePath, stageDev, stageIno, true, rawTarget);
    let offset = 0;
    while (offset < content.byteLength) {
      if (signal && signal.aborted) throw abortErr();
      const len = Math.min(WRITE_CHUNK, content.byteLength - offset);
      const { bytesWritten } = await fh.write(content, offset, len);
      if (bytesWritten <= 0) throw new Error("failed to write bytes to temporary file");
      offset += bytesWritten;
    }
    if (signal && signal.aborted) throw abortErr();
    if (mode !== undefined && linux) {
      await fh.chmod(mode);
    }
    await fh.sync();
    if (pauseAtStage) {
      await new Promise((resolve, reject) => {
        if (signal && signal.aborted) {
          reject(abortErr());
          return;
        }
        const onAbort = () => {
          stageWaiters.delete(reqId);
          reject(abortErr());
        };
        stageWaiters.set(reqId, () => {
          if (signal) signal.removeEventListener("abort", onAbort);
          resolve();
        });
        if (signal) signal.addEventListener("abort", onAbort, { once: true });
        out({ id: reqId, stageReady: true });
      });
    }
    if (boundParent) await boundParent.verify(destParent);
    if (signal && signal.aborted) throw abortErr();
    if (!stageDirAnchor) {
      const checkDir = await fs.lstat(rawStageDir);
      if (
        checkDir.isSymbolicLink() ||
        !checkDir.isDirectory() ||
        checkDir.dev !== stageDirDev ||
        checkDir.ino !== stageDirIno
      ) {
        throw eloopAt(rawTarget);
      }
    }
    await assertStageOwned(stageFilePath, stageDev, stageIno, hasFileIdentity, rawTarget);
    if (!linux && fh) {
      const openFh = fh;
      fh = null;
      await openFh.close();
    }
    await fs.rename(stageFilePath, finalDest);
    committed = true;
  } finally {
    const closeWin32BeforeUnlink = !linux
      ? async () => {
          if (fh) {
            const openFh = fh;
            fh = null;
            await openFh.close().catch(() => undefined);
          }
        }
      : undefined;
    if (!committed && hasFileIdentity) {
      if (stageDirAnchor) {
        await unlinkIfOwned(stageDirAnchor + "/stage", stageDev, stageIno, true, closeWin32BeforeUnlink);
      } else {
        const locDir = boundParent
          ? await boundParent.locateOwnedSubdir(tmpDirName, stageDirDev, stageDirIno)
          : rawStageDir;
        if (locDir && hasDirIdentity) {
          const dLst = await fs.lstat(locDir).catch(() => null);
          if (
            dLst &&
            !dLst.isSymbolicLink() &&
            dLst.isDirectory() &&
            dLst.dev === stageDirDev &&
            dLst.ino === stageDirIno
          ) {
            await unlinkIfOwned(path.join(locDir, "stage"), stageDev, stageIno, true, closeWin32BeforeUnlink);
          }
        }
      }
    }
    if (fh) {
      await fh.close().catch(() => undefined);
      fh = null;
    }
    if (stageDirFh) await stageDirFh.close().catch(() => undefined);
    if (hasDirIdentity) {
      const locDir = boundParent
        ? await boundParent.locateOwnedSubdir(tmpDirName, stageDirDev, stageDirIno)
        : null;
      await rmdirIfOwned(locDir || rawStageDir, stageDirDev, stageDirIno, true);
    }
    if (boundParent) await boundParent.close();
  }
}
const ops = {
  async stat({ p, noFollow, expectedRealPath, expectedIdentity, forbiddenIdentities }) {
    const lp = toLocal(p);
    const s = noFollow ? await fs.lstat(lp) : await fs.stat(lp);
    if (noFollow && s.isSymbolicLink()) throw eloopAt(p);
    if (mismatchesExpected(s.dev, s.ino, expectedIdentity)) throw eloopAt(p);
    if (matchesForbidden(s.dev, s.ino, forbiddenIdentities)) throw eloopAt(p);
    if (expectedRealPath && (await fs.realpath(lp)) !== toLocal(expectedRealPath)) {
      throw eloopAt(p);
    }
    return { isFile: s.isFile(), isDirectory: s.isDirectory(), size: s.size, mode: s.mode, dev: s.dev, ino: s.ino, nlink: s.nlink };
  },
  async readFile({ p, noFollow, expectedRealPath, expectedIdentity, forbiddenIdentities }) {
    const hasForbidden = Array.isArray(forbiddenIdentities) && forbiddenIdentities.length > 0;
    if (!noFollow && !expectedRealPath && !expectedIdentity && !hasForbidden) return (await fs.readFile(toLocal(p))).toString("base64");
    const fh = await openForRead(toLocal(p), p, noFollow === true, expectedRealPath, expectedIdentity, forbiddenIdentities);
    try {
      return (await fh.readFile()).toString("base64");
    } finally {
      await fh.close();
    }
  },
  async readRange({ p, position, length, noFollow, expectedRealPath, expectedIdentity, forbiddenIdentities }) {
    const fh = await openForRead(toLocal(p), p, noFollow === true, expectedRealPath, expectedIdentity, forbiddenIdentities);
    try {
      const buf = Buffer.alloc(length);
      const { bytesRead } = await fh.read(buf, 0, length, position);
      return buf.subarray(0, bytesRead).toString("base64");
    } finally {
      await fh.close();
    }
  },
  async readdir({ p }, signal) {
    if (signal && signal.aborted) throw abortErr();
    const entries = await fs.readdir(toLocal(p), { withFileTypes: true });
    if (signal && signal.aborted) throw abortErr();
    return entries.map((e) => ({ name: e.name, isFile: e.isFile(), isDirectory: e.isDirectory() }));
  },
  async findSecretInode({ p, dev, ino }, signal) {
    const rootDir = toLocal(p);
    const visited = new Set();
    let frontier = [rootDir];
    while (frontier.length > 0) {
      if (signal && signal.aborted) throw abortErr();
      const batch = frontier.splice(0, 16).filter((d) => {
        if (visited.has(d)) return false;
        visited.add(d);
        return true;
      });
      if (batch.length === 0) continue;
      const results = await Promise.all(
        batch.map(async (dir) => {
          if (signal && signal.aborted) throw abortErr();
          let entries;
          try {
            entries = await fs.readdir(dir, { withFileTypes: true });
          } catch (err) {
            const code = err && err.code;
            if (code === "ENOENT" || code === "ENOTDIR") return { hit: null, subdirs: [] };
            throw err;
          }
          const subdirs = [];
          for (const entry of entries) {
            if (signal && signal.aborted) throw abortErr();
            const storeHit = matchedStoreEntry(entry.name);
            if (storeHit !== null) {
              const cand = path.join(dir, entry.name);
              try {
                const st = await fs.lstat(cand);
                if (st.isFile() && st.dev === dev && st.ino === ino) {
                  return { hit: storeHit, subdirs: [] };
                }
                if (st.isDirectory()) {
                  const stageSt = await fs.lstat(path.join(cand, "stage"));
                  if (stageSt.isFile() && stageSt.dev === dev && stageSt.ino === ino) {
                    return { hit: storeHit, subdirs: [] };
                  }
                }
              } catch (err) {
                const code = err && err.code;
                if (code !== "ENOENT" && code !== "ENOTDIR" && code !== "ELOOP") throw err;
              }
              continue;
            }
            if (entry.isDirectory()) subdirs.push(path.join(dir, entry.name));
          }
          return { hit: null, subdirs };
        }),
      );
      for (const r of results) {
        if (r.hit !== null) return r.hit;
        for (const sub of r.subdirs) frontier.push(sub);
      }
    }
    return null;
  },
  async realpath({ p }) {
    return fromLocal(await fs.realpath(toLocal(p)), p);
  },
  async readlink({ p }) {
    return fromLocal(await fs.readlink(toLocal(p)), p);
  },
  async mkdir({ p }) {
    await fs.mkdir(toLocal(p), { recursive: true });
  },
  async writeFileAtomic({ p, content, mode, followSymlinks, expectedParentRealPath, verifiedAncestorRealPath, verifiedAncestorIdentity, missingParentSegments, pauseAtStage }, signal, reqId) {
    await writeAtomic(
      toLocal(p),
      p,
      Buffer.from(content, "base64"),
      mode,
      followSymlinks === true,
      expectedParentRealPath,
      verifiedAncestorRealPath,
      verifiedAncestorIdentity,
      missingParentSegments,
      pauseAtStage === true,
      reqId,
      signal,
    );
  },
  async fetch({ url, maxBytes }, signal) {
    const res = await fetch(url, signal ? { signal } : {});
    const declared = Number(res.headers.get("content-length") || "");
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw Object.assign(new Error("response body of " + declared + " bytes exceeds the limit"), { code: "ETOOBIG", size: declared });
    }
    const bytes = Buffer.from(await res.arrayBuffer());
    if (signal && signal.aborted) throw abortErr();
    if (bytes.length > maxBytes) {
      throw Object.assign(new Error("response body of " + bytes.length + " bytes exceeds the limit"), { code: "ETOOBIG", size: bytes.length });
    }
    return { ok: res.ok, status: res.status, contentType: res.headers.get("content-type"), bytes: bytes.toString("base64") };
  },
};
const out = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
const controllers = new Map();
const stageWaiters = new Map();
let stdinEnded = false;
function maybeExitAfterDrain() {
  if (stdinEnded && controllers.size === 0) process.exit(0);
}
function onLine(line) {
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    return;
  }
  if (req.op === "cancel") {
    const ac = controllers.get(req.id);
    if (ac) ac.abort();
    return;
  }
  if (req.op === "continueStage") {
    const resume = stageWaiters.get(req.id);
    if (resume) {
      stageWaiters.delete(req.id);
      resume();
    }
    return;
  }
  const op = ops[req.op];
  if (!op) {
    out({ id: req.id, ok: false, error: { code: "ENOSYS", message: "unknown op " + req.op } });
    maybeExitAfterDrain();
    return;
  }
  const ac = new AbortController();
  controllers.set(req.id, ac);
  op(req.args || {}, ac.signal, req.id).then(
    (result) => {
      controllers.delete(req.id);
      stageWaiters.delete(req.id);
      out({ id: req.id, ok: true, result: result === undefined ? null : result });
      maybeExitAfterDrain();
    },
    (err) => {
      controllers.delete(req.id);
      stageWaiters.delete(req.id);
      out({
        id: req.id,
        ok: false,
        error: {
          name: err && err.name,
          code: err && err.code,
          message: err && err.message ? err.message : String(err),
          size: err && err.size,
        },
      });
      maybeExitAfterDrain();
    },
  );
}
const pendingChunks = [];
function pushChunk(chunk) {
  if (!chunk) return;
  let rest = chunk;
  for (;;) {
    const nl = rest.indexOf("\n");
    if (nl < 0) {
      if (rest) pendingChunks.push(rest);
      return;
    }
    pendingChunks.push(rest.slice(0, nl));
    const line = pendingChunks.join("");
    pendingChunks.length = 0;
    rest = rest.slice(nl + 1);
    if (line) onLine(line);
  }
}
if (typeof __init === "string" && __init.length > 0) {
  pushChunk(__init);
}
process.stdin.on("data", pushChunk);
process.stdin.on("end", () => {
  stdinEnded = true;
  if (pendingChunks.length > 0) {
    const rem = pendingChunks.join("");
    pendingChunks.length = 0;
    if (rem) onLine(rem);
  }
  maybeExitAfterDrain();
});
`;

/**
 * Tiny bootstrap passed via `node -e` so `fsWorkerArgv()` stays ~330 characters on every
 * platform (well inside Windows's 32,767-char `CreateProcessW` limit even after `sandbox-wsl`
 * wraps the job in Base64). `SandboxedFsHost` sends `JSON.stringify(FS_WORKER_SOURCE)` as the
 * first newline-delimited frame on `stdin` before any request frame.
 */
export const FS_WORKER_BOOTSTRAP =
  'const q=[],e=()=>process.exit(0);process.stdin.setEncoding("utf8").on("end",e).on("data",function f(c){const i=c.indexOf("\\n");if(i<0){q.push(c);return}q.push(c.slice(0,i));process.stdin.removeListener("data",f);process.stdin.removeListener("end",e);new Function("require","__init",JSON.parse(q.join("")))(require,c.slice(i+1))});';

/** The argv the helper is spawned as, before the confiner rewrites it. */
export function fsWorkerArgv(): string[] {
  return [process.execPath, "-e", FS_WORKER_BOOTSTRAP];
}

interface Pending {
  op: string;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  onStageReady?: () => Promise<void> | void;
  stageError?: Error;
  aborted?: boolean;
  killTimer?: ReturnType<typeof setTimeout>;
}

/** One running helper: the confiner's answer it was started from, its process and the requests in flight. */
interface Worker {
  key: string;
  child: ChildProcess;
  pending: Map<number, Pending>;
  /** In-flight `writeFileAtomic` request ids whose worker-side `finally` cleanup has not replied yet. */
  pendingWriteCleanup: Set<number>;
  exited: boolean;
  stdinClosed: boolean;
  retireWhenIdle: boolean;
  disposeCeilingTimer?: ReturnType<typeof setTimeout>;
}

/** Grace window for a cancelled non-write op (e.g. stalled fetch) before force-killing an idle worker. */
const READ_CANCEL_GRACE_MS = 100;

/** Caller wait ceiling for a cancelled `writeFileAtomic`; the worker keeps draining until `settle`. */
const WRITE_CANCEL_CEILING_MS = 10_000;

/**
 * The Session's helper, started on demand and kept until `dispose`. `portFor` answers a
 * port over the helper the confiner's answer describes, starting one when none runs or the
 * running one was started from a different answer.
 */
export class SandboxedFsHost {
  private worker: Worker | null = null;
  private readonly retiringWorkers = new Set<Worker>();
  private nextId = 1;
  private disposed = false;

  constructor(private readonly spawnWorker: (spawn: ConfinedSpawn) => ChildProcess = start) {}

  /** A port over a helper started from `confined` (the confiner's answer for the helper argv). */
  portFor(confined: ConfinedSpawn): ToolFs {
    const key = JSON.stringify([confined.argv, confined.env ?? null]);
    const request = (
      op: string,
      args: Record<string, unknown>,
      signal?: AbortSignal,
      onStageReady?: () => Promise<void> | void,
    ) => this.request(key, confined, op, args, signal, onStageReady);
    const buffer = async (
      op: string,
      args: Record<string, unknown>,
      signal?: AbortSignal,
    ): Promise<Buffer> => Buffer.from((await request(op, args, signal)) as string, "base64");
    return {
      sandboxed: true,
      stat: (p, opts) =>
        request(
          "stat",
          {
            p,
            ...(opts?.noFollow ? { noFollow: true } : {}),
            ...(opts?.expectedRealPath !== undefined
              ? { expectedRealPath: opts.expectedRealPath }
              : {}),
            ...(opts?.expectedIdentity !== undefined
              ? { expectedIdentity: opts.expectedIdentity }
              : {}),
            ...(opts?.forbiddenIdentities && opts.forbiddenIdentities.length > 0
              ? { forbiddenIdentities: opts.forbiddenIdentities }
              : {}),
          },
          opts?.signal,
        ) as Promise<FsStat>,
      readFile: (p, opts) =>
        buffer(
          "readFile",
          {
            p,
            ...(opts?.noFollow ? { noFollow: true } : {}),
            ...(opts?.expectedRealPath !== undefined
              ? { expectedRealPath: opts.expectedRealPath }
              : {}),
            ...(opts?.expectedIdentity !== undefined
              ? { expectedIdentity: opts.expectedIdentity }
              : {}),
            ...(opts?.forbiddenIdentities && opts.forbiddenIdentities.length > 0
              ? { forbiddenIdentities: opts.forbiddenIdentities }
              : {}),
          },
          opts?.signal,
        ),
      readRange: (p, position, length, opts) =>
        buffer(
          "readRange",
          {
            p,
            position,
            length,
            ...(opts?.noFollow ? { noFollow: true } : {}),
            ...(opts?.expectedRealPath !== undefined
              ? { expectedRealPath: opts.expectedRealPath }
              : {}),
            ...(opts?.expectedIdentity !== undefined
              ? { expectedIdentity: opts.expectedIdentity }
              : {}),
            ...(opts?.forbiddenIdentities && opts.forbiddenIdentities.length > 0
              ? { forbiddenIdentities: opts.forbiddenIdentities }
              : {}),
          },
          opts?.signal,
        ),
      readdir: (p, signal) => request("readdir", { p }, signal) as Promise<FsDirent[]>,
      realpath: (p, signal) => request("realpath", { p }, signal) as Promise<string>,
      readlink: (p, signal) => request("readlink", { p }, signal) as Promise<string>,
      findHardlinkedSecretStore: (workspaceRoot, dev, ino, signal) =>
        request("findSecretInode", { p: workspaceRoot, dev, ino }, signal) as Promise<
          string | null
        >,
      mkdir: async (p, signal) => {
        await request("mkdir", { p }, signal);
      },
      writeFileAtomic: async (p, content, opts) => {
        await request(
          "writeFileAtomic",
          {
            p,
            content: content.toString("base64"),
            ...(opts.mode !== undefined ? { mode: opts.mode } : {}),
            ...(opts.followSymlinks !== undefined ? { followSymlinks: opts.followSymlinks } : {}),
            ...(opts.expectedParentRealPath !== undefined
              ? { expectedParentRealPath: opts.expectedParentRealPath }
              : {}),
            ...(opts.verifiedAncestorRealPath !== undefined
              ? { verifiedAncestorRealPath: opts.verifiedAncestorRealPath }
              : {}),
            ...(opts.verifiedAncestorIdentity !== undefined
              ? { verifiedAncestorIdentity: opts.verifiedAncestorIdentity }
              : {}),
            ...(opts.missingParentSegments !== undefined
              ? { missingParentSegments: opts.missingParentSegments }
              : {}),
            ...(opts.onStageReady !== undefined ? { pauseAtStage: true } : {}),
          },
          opts.signal,
          opts.onStageReady,
        );
      },
      fetch: async (url, opts) => {
        const answer = (await request("fetch", { url, maxBytes: opts.maxBytes }, opts.signal)) as {
          ok: boolean;
          status: number;
          contentType: string | null;
          bytes: string;
        };
        return { ...answer, bytes: Buffer.from(answer.bytes, "base64") } satisfies FsFetchResult;
      },
    };
  }

  /** Whether a helper is running right now (for tests and diagnostics). */
  get running(): boolean {
    return this.worker !== null && !this.worker.exited;
  }

  /** Stops the helper; any in-flight `writeFileAtomic` cleanup drains its stage removal first. */
  dispose(): void {
    this.disposed = true;
    this.stop(new Error("the file helper was disposed"));
  }

  private isWorkerDrainable(worker: Worker): boolean {
    return worker.pending.size === 0 && worker.pendingWriteCleanup.size === 0;
  }

  private retireWorker(worker: Worker): void {
    worker.retireWhenIdle = true;
    if (this.worker === worker) this.worker = null;
    if (this.isWorkerDrainable(worker)) {
      this.stopWorker(worker, abortError());
      return;
    }
    this.retiringWorkers.add(worker);
  }

  private writeWorkerStdin(worker: Worker, frame: string, cb?: (err?: Error | null) => void): void {
    if (worker.exited || worker.stdinClosed || !worker.child.stdin) {
      cb?.(new Error("the file helper stdin is closed"));
      return;
    }
    worker.child.stdin.write(frame, cb);
  }

  private armWriteCleanupCeiling(worker: Worker, id: number, fallbackReject: Error): void {
    const entry = worker.pending.get(id);
    if (!entry || entry.killTimer !== undefined) return;
    entry.killTimer = setTimeout(() => {
      const stillPending = worker.pending.get(id);
      if (!stillPending) return;
      worker.pending.delete(id);
      // Keep `id` in `pendingWriteCleanup` so the worker finishes `unlink` + `rmdir` before exit.
      this.retireWorker(worker);
      stillPending.reject(stillPending.stageError ?? fallbackReject);
    }, WRITE_CANCEL_CEILING_MS);
    entry.killTimer.unref?.();
  }

  private request(
    key: string,
    confined: ConfinedSpawn,
    op: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
    onStageReady?: () => Promise<void> | void,
  ): Promise<unknown> {
    if (this.disposed) return Promise.reject(new Error("the file helper was disposed"));
    if (signal?.aborted) return Promise.reject(abortError());
    const worker = this.ensure(key, confined);
    const id = this.nextId++;
    if (op === "writeFileAtomic") worker.pendingWriteCleanup.add(id);
    return new Promise<unknown>((resolve, reject) => {
      const onAbort = (): void => {
        const entry = worker.pending.get(id);
        if (!entry || entry.aborted) return;
        entry.aborted = true;
        worker.retireWhenIdle = true;
        this.writeWorkerStdin(worker, `${JSON.stringify({ id, op: "cancel" })}\n`);
        if (entry.op === "writeFileAtomic") {
          this.armWriteCleanupCeiling(worker, id, abortError());
          return;
        }
        entry.killTimer = setTimeout(() => {
          const stillPending = worker.pending.get(id);
          if (!stillPending) return;
          worker.pending.delete(id);
          const hasActiveSibling =
            worker.pendingWriteCleanup.size > 0 ||
            [...worker.pending.values()].some((p) => !p.aborted);
          if (!hasActiveSibling) {
            this.stopWorker(worker, abortError());
          } else {
            this.retireWorker(worker);
          }
          stillPending.reject(abortError());
        }, READ_CANCEL_GRACE_MS);
        entry.killTimer.unref?.();
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      worker.pending.set(id, {
        op,
        ...(onStageReady !== undefined ? { onStageReady } : {}),
        resolve: (value) => {
          signal?.removeEventListener("abort", onAbort);
          resolve(value);
        },
        reject: (err) => {
          signal?.removeEventListener("abort", onAbort);
          reject(err);
        },
      });
      this.writeWorkerStdin(worker, `${JSON.stringify({ id, op, args })}\n`, (err) => {
        if (err && !this.disposed) {
          this.settle(worker, id, { ok: false, error: { message: err.message } });
        }
      });
    });
  }

  /** The running helper for `key`, or a fresh one — the previous one, started from another answer, exited, or retiring once drained, is stopped or detached to drain. */
  private ensure(key: string, confined: ConfinedSpawn): Worker {
    if (this.worker !== null) {
      if (this.worker.exited) {
        this.worker = null;
      } else if (this.worker.key !== key) {
        if (this.isWorkerDrainable(this.worker)) {
          this.stopWorker(this.worker, new Error("the file helper was restarted"));
        } else {
          this.retireWorker(this.worker);
        }
      } else if (this.worker.retireWhenIdle && this.isWorkerDrainable(this.worker)) {
        this.stopWorker(this.worker, new Error("the file helper was restarted"));
      }
    }
    if (this.worker !== null) return this.worker;
    const child = this.spawnWorker(confined);
    const worker: Worker = {
      key,
      child,
      pending: new Map(),
      pendingWriteCleanup: new Set(),
      exited: false,
      stdinClosed: false,
      retireWhenIdle: false,
    };
    let stderr = "";
    child.stderr?.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-2048);
    });
    readline.createInterface({ input: child.stdout!, terminal: false }).on("line", (line) => {
      let msg: {
        id?: number;
        ok?: boolean;
        stageReady?: boolean;
        result?: unknown;
        error?: WireError;
      };
      try {
        msg = JSON.parse(line) as typeof msg;
      } catch {
        return;
      }
      if (typeof msg.id !== "number") return;
      if (msg.stageReady === true) {
        const id = msg.id;
        const pending = worker.pending.get(id);
        if (!pending) return;
        Promise.resolve()
          .then(() => pending.onStageReady?.())
          .then(
            () => {
              if (
                !worker.exited &&
                !worker.stdinClosed &&
                !pending.aborted &&
                pending.stageError === undefined
              ) {
                this.writeWorkerStdin(worker, `${JSON.stringify({ id, op: "continueStage" })}\n`);
              }
            },
            (err: unknown) => {
              pending.stageError = err instanceof Error ? err : new Error(String(err));
              worker.retireWhenIdle = true;
              if (!worker.exited && !worker.stdinClosed && !pending.aborted) {
                this.writeWorkerStdin(worker, `${JSON.stringify({ id, op: "cancel" })}\n`);
              }
              this.armWriteCleanupCeiling(worker, id, pending.stageError);
            },
          );
        return;
      }
      this.settle(worker, msg.id, msg);
    });
    const onGone = (reason: string): void => {
      if (worker.exited) return;
      worker.exited = true;
      worker.stdinClosed = true;
      if (worker.disposeCeilingTimer !== undefined) {
        clearTimeout(worker.disposeCeilingTimer);
        worker.disposeCeilingTimer = undefined;
      }
      this.retiringWorkers.delete(worker);
      worker.pendingWriteCleanup.clear();
      const tail = stderr.trim();
      const err = new Error(tail ? `${reason}: ${tail}` : reason);
      for (const p of worker.pending.values()) {
        if (p.killTimer !== undefined) clearTimeout(p.killTimer);
        p.reject(p.stageError ?? (p.aborted ? abortError() : err));
      }
      worker.pending.clear();
      if (this.worker === worker) this.worker = null;
    };
    child.on("error", (err) => onGone(`sandbox: the file helper could not start (${err.message})`));
    child.on("close", (code, signal) =>
      onGone(`sandbox: the file helper exited (${signal ?? `code ${code}`})`),
    );
    child.stdin?.on("error", () => {
      // A helper that died mid-write closes the pipe; `close` above reports it.
    });
    // Bootstrap frame: stream the helper program over stdin so argv stays tiny on Windows/WSL.
    this.writeWorkerStdin(worker, `${JSON.stringify(FS_WORKER_SOURCE)}\n`);
    this.worker = worker;
    return worker;
  }

  /** Answers one request from the helper's reply. */
  private settle(
    worker: Worker,
    id: number,
    msg: { ok?: boolean; result?: unknown; error?: WireError },
  ): void {
    worker.pendingWriteCleanup.delete(id);
    const pending = worker.pending.get(id);
    if (!pending) {
      if (worker.retireWhenIdle && this.isWorkerDrainable(worker)) {
        this.stopWorker(worker, abortError());
      }
      return;
    }
    worker.pending.delete(id);
    if (pending.killTimer !== undefined) clearTimeout(pending.killTimer);
    if (worker.retireWhenIdle && this.isWorkerDrainable(worker)) {
      this.stopWorker(worker, abortError());
    }
    if (pending.stageError !== undefined) {
      pending.reject(pending.stageError);
      return;
    }
    if (pending.aborted) {
      pending.reject(abortError());
      return;
    }
    if (msg.ok) {
      pending.resolve(msg.result);
      return;
    }
    const error = msg.error ?? {};
    if (error.name === "AbortError") {
      pending.reject(abortError());
      return;
    }
    pending.reject(
      Object.assign(new Error(error.message ?? "the file helper failed"), {
        ...(error.name !== undefined && error.name !== null ? { name: error.name } : {}),
        ...(error.code !== undefined && error.code !== null ? { code: error.code } : {}),
        ...(error.size !== undefined && error.size !== null ? { size: error.size } : {}),
      }),
    );
  }

  private stopWorker(worker: Worker, reason: Error): void {
    if (this.worker === worker) this.worker = null;
    if (worker.disposeCeilingTimer !== undefined) {
      clearTimeout(worker.disposeCeilingTimer);
      worker.disposeCeilingTimer = undefined;
    }
    this.retiringWorkers.delete(worker);
    worker.pendingWriteCleanup.clear();
    worker.stdinClosed = true;
    if (!worker.exited) {
      worker.exited = true;
      worker.child.kill("SIGKILL");
    }
    for (const p of worker.pending.values()) {
      if (p.killTimer !== undefined) clearTimeout(p.killTimer);
      p.reject(p.stageError ?? (p.aborted ? abortError() : reason));
    }
    worker.pending.clear();
  }

  private drainOrStopWorkerOnDispose(worker: Worker, reason: Error): void {
    if (this.worker === worker) this.worker = null;
    for (const p of worker.pending.values()) {
      if (p.killTimer !== undefined) clearTimeout(p.killTimer);
      p.reject(p.stageError ?? (p.aborted ? abortError() : reason));
    }
    worker.pending.clear();

    if (worker.exited || worker.pendingWriteCleanup.size === 0) {
      this.stopWorker(worker, reason);
      return;
    }

    worker.retireWhenIdle = true;
    this.retiringWorkers.add(worker);
    if (!worker.stdinClosed) {
      worker.stdinClosed = true;
      const cancelBatch = [...worker.pendingWriteCleanup]
        .map((id) => `${JSON.stringify({ id, op: "cancel" })}\n`)
        .join("");
      worker.child.stdin?.end(cancelBatch);
    }
    worker.child.unref?.();
    if (worker.disposeCeilingTimer === undefined) {
      worker.disposeCeilingTimer = setTimeout(() => {
        this.stopWorker(worker, reason);
      }, WRITE_CANCEL_CEILING_MS);
      worker.disposeCeilingTimer.unref?.();
    }
  }

  /** Stops the helper and any draining helpers once each, letting active stage cleanups unlink first. */
  private stop(reason: Error): void {
    const targets = new Set<Worker>(this.retiringWorkers);
    if (this.worker !== null) {
      targets.add(this.worker);
    }
    for (const worker of targets) {
      this.drainOrStopWorkerOnDispose(worker, reason);
    }
  }
}

interface WireError {
  name?: string | null;
  code?: string | null;
  message?: string;
  size?: number | null;
}

function abortError(): Error {
  return Object.assign(new Error("aborted"), { name: "AbortError" });
}

/** Spawns the helper from the confiner's answer: the runner's entries over an environment that runs the desktop app's binary as Node. */
function start(confined: ConfinedSpawn): ChildProcess {
  const [program, ...args] = confined.argv;
  if (program === undefined) throw new Error("sandbox: the confiner returned an empty argv");
  return spawn(program, args, {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", ...confined.env },
  });
}
