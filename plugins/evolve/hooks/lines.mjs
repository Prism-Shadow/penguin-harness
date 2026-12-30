// A limit on how many lines a program may have is no wish for longer ones. Whoever has to keep to it
// while he adds something can pack several statements into one line, and then nobody can read or
// change them. So the longest line of a program may not grow much either.
import path from "node:path";
import { listFiles, readText } from "./files.mjs";

const PROGRAM = /\.(py|[cm]?[jt]sx?|sh|rb|go|rs|java|kt|swift|c|cc|cpp|cs|php|lua|sql|awk|html)$/i;
/** Whether a file is a program somebody reads and changes, by its name. */
export const isProgram = (file) => PROGRAM.test(file);

/** Whether there is a program among the files of a folder. */
export const hasProgram = (dir) => listFiles(dir).some(isProgram);

/** A line this long is still one that can be read, whatever the program had before. */
const READABLE = 160;

/** The longest line of the programs in a folder, and how many are too long to be read. */
function linesOf(dir) {
  let found = { length: 0 };
  let long = 0;
  for (const file of listFiles(dir).filter(isProgram))
    (readText(path.join(dir, file)) ?? "").split(/\r?\n/).forEach((text, i) => {
      const { length } = [...text];
      if (length > READABLE) long += 1;
      if (length > found.length) found = { file, line: i + 1, length };
    });
  return { ...found, long };
}

/** Of a program made from the one in `start`: how long its longest line may be, and how many may be too long to read. */
export function lineRoom(start) {
  const { length, long } = linesOf(start);
  return { longest: Math.max(READABLE, length), long, readable: READABLE };
}

/** What is wrong with the lines of a program, or null. */
export function packed(files, start) {
  const [{ file, line, length, long }, most] = [linesOf(files), lineRoom(start)];
  const errors = [
    ...(length > most.longest
      ? [
          `files/${file}, line ${line} has ${length} characters, and no line may have more than ${most.longest}`,
        ]
      : []),
    ...(long > most.long
      ? [
          `${long} lines have more than ${READABLE} characters, and in the program you started from it is ${most.long}`,
        ]
      : []),
  ];
  return errors.length === 0
    ? null
    : `${errors.join("; ")}. A limit the user set on the number of lines is not met by packing more into each. Give every statement a line of its own again; keep the work that can be read inside the limit, and leave the rest undone`;
}
