/**
 * The file system of an unconfined Session, for one tool call. Its operations run in this
 * process, on the tools' share of the file threads. While none of those threads comes back,
 * they run in the Session's own helper process: a helper can be killed, so a disk that does not
 * answer holds up the calls that use it and nobody else's, however many Sessions use it.
 */
import { onFileThread } from "./file-threads.js";
import { localFs, type FsPort, type ToolFs } from "./fs-port.js";

/** `helper` answers a port over the Session's helper, which starts with its first operation. */
export function hostFs(helper: () => FsPort, signal?: AbortSignal): ToolFs {
  const local = localFs(signal);
  const run = <T>(operation: (fs: FsPort) => Promise<T>): Promise<T> =>
    onFileThread(
      () => operation(local),
      () => operation(helper()),
      signal,
    );
  const realpath = (target: string): Promise<string> => run((fs) => fs.realpath(target));
  return {
    sandboxed: false,
    stat: (target) => run((fs) => fs.stat(target)),
    readFile: (target) => run((fs) => fs.readFile(target)),
    readRange: (target, position, length) => run((fs) => fs.readRange(target, position, length)),
    readdir: (target) => run((fs) => fs.readdir(target)),
    realpath,
    hostRealpath: realpath,
    readlink: (target) => run((fs) => fs.readlink(target)),
    mkdir: (target) => run((fs) => fs.mkdir(target)),
    writeFileAtomic: (target, content, opts) =>
      run((fs) => fs.writeFileAtomic(target, content, opts)),
    fetch: local.fetch,
  };
}
