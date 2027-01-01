// tsx show.ts <out.ppm> [seed]: a sheet of camera pictures, four of each kind, to look at.
import { writeFileSync } from "node:fs";
import { HEIGHT, KINDS, sceneOf, shoot, WIDTH } from "../../src/cases/plates/picture";

const [out = "sheet.ppm", seed = "1"] = process.argv.slice(2);
const COLS = 4;
const sheet = Buffer.alloc(WIDTH * COLS * HEIGHT * KINDS.length * 3);
const t = performance.now();
KINDS.forEach((kind, row) => {
  for (let col = 0; col < COLS; col++) {
    const shot = shoot(sceneOf(kind, Number(seed) * 1000 + row * 10 + col));
    shot.draw(HEIGHT);
    for (let y = 0; y < HEIGHT; y++)
      for (let x = 0; x < WIDTH; x++)
        for (let c = 0; c < 3; c++)
          sheet[((row * HEIGHT + y) * WIDTH * COLS + col * WIDTH + x) * 3 + c] =
            255 * Math.min(1, shot.rgb[(y * WIDTH + x) * 3 + c]!) ** (1 / 1.6);
  }
});
console.log(((performance.now() - t) / (COLS * KINDS.length)).toFixed(1), "ms a picture");
writeFileSync(
  out,
  Buffer.concat([Buffer.from(`P6 ${WIDTH * COLS} ${HEIGHT * KINDS.length} 255\n`), sheet]),
);
