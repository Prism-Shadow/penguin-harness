/**
 * Skips fsync barriers (`flush: true` / `fh.sync()`) on ephemeral temp-root tests while preserving
 * full write-temp + chmod + atomic rename semantics.
 */
(globalThis as Record<symbol, unknown>)[Symbol.for("penguin.test.skipFsync")] = true;
