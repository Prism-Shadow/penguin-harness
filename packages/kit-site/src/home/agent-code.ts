/** An app's file as its Agent wrote it: without the notes this repository's own checks ask for. */
export const agentCode = (source: string) => source.replace(/^[ \t]*(?:\{\/\*|\/\/|\/\*) ui-allow .*\n/gm, "").trimEnd()
