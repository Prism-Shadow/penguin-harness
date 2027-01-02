import { libraryVitestConfig } from "../../vitest.shared.js";

// test/tarball-extract-close.test.ts calls vi.mock; keep this package isolated.
export default libraryVitestConfig({ isolate: true });
