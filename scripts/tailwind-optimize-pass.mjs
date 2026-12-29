/** One pass of tailwind-optimize.mjs: `{ css, options }` on stdin, `{ code, map }` on stdout. */
import { createRequire } from "node:module";
import { text } from "node:stream/consumers";

// optimize() prints its warnings with console.log; stdout is the answer's.
console.log = console.error;
const { optimize } = createRequire(import.meta.url)(process.argv[2]);
const { css, options } = JSON.parse(await text(process.stdin));
const { code, map } = optimize(css, options);
process.stdout.write(JSON.stringify({ code, map }));
