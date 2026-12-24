// A limit on how many lines a program may have is no wish for longer ones. Whoever has to keep to it
// while he adds something can pack several statements into one line, and then nobody can read or
// change them. So the longest line of a program may not grow much either.
import path from "node:path";
import { listFiles, readText } from "./files.mjs";

const PROGRAM = /\.(py|[cm]?[jt]sx?|sh|rb|go|rs|java|kt|swift|c|cc|cpp|cs|php|lua|sql|awk|html)$/i;
/** Whether a file is a program somebody reads and changes, by its name. */
export const isProgram = (file) => PROGRAM.test(file);

/** A line this long is still one that can be read, whatever the program had before. */
const READABLE = 160;

function longest(dir) {
  let found = { length: 0 };
  for (const file of listFiles(dir).filter(isProgram))
    (readText(path.join(dir, file)) ?? "").split(/\r?\n/).forEach((text, i) => {
      const { length } = [...text];
      if (length > found.length) found = { file, line: i + 1, length };
    });
  return found;
}

/** How long the longest line may be of a program that is made from the one in `start`. */
export const lineRoom = (start) => Math.max(READABLE, longest(start).length);

/** What is wrong with the lines of a program, or null. */
export function packed(files, start) {
  const [{ file, line, length }, most] = [longest(files), lineRoom(start)];
  return length <= most
    ? null
    : `files/${file}, line ${line} has ${length} characters, and no line may have more than ${most}. A limit the user set on the number of lines is not met by packing more into each. Give every statement a line of its own again, and win the room by saying the same with less code`;
}
