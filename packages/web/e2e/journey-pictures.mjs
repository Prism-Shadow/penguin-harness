/**
 * The pictures of journey-chat-robot.spec: the photo a person sends, and what the scripted image
 * model (mock-llm.mjs) draws. Both are made here, so the spec can compare what reaches the chat
 * with what the model returned, byte for byte.
 */
import { crc32, deflateSync } from "node:zlib";

const WIDTH = 320;
const HEIGHT = 240;

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** An RGB PNG whose pixel at (x, y) is `paint(x, y)`. */
function png(paint) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(WIDTH, 0);
  header.writeUInt32BE(HEIGHT, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc(HEIGHT * (1 + WIDTH * 3));
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) rows.set(paint(x, y), y * (1 + WIDTH * 3) + 1 + x * 3);
  }
  return Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A disc over a hill: the sun of the photo, the moon of the drawing made from it. */
const scene = (sky, disc, hill) =>
  png((x, y) => {
    if (y > 170 + 25 * Math.sin(x / 50)) return hill;
    return (x - 230) ** 2 + (y - 70) ** 2 < 900 ? disc : sky;
  });

/** What the person photographs. */
export const PHOTO = scene([150, 205, 240], [255, 215, 90], [95, 160, 90]);
/** What the image model makes from a reference picture. */
export const NIGHT = scene([22, 28, 62], [235, 235, 215], [28, 52, 48]);
/** What the image model makes from words alone. */
export const SUNRISE = scene([250, 180, 140], [255, 240, 170], [120, 90, 95]);

/** A PNG's size, read from its header. */
export const pngSize = (data) => ({ width: data.readUInt32BE(16), height: data.readUInt32BE(20) });
