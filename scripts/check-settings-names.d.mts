type Names = Record<"en" | "zh", string[]>;

export declare const PAGES: Names;
export declare const RETIRED: Names;
export declare const RETIRED_WORDS: Names;
export declare const ALLOWED: { file: string; text: string }[];

/** What a line says wrong, each as the words found. */
export declare function faultsOf(line: string): string[];
/** Every fault in the repository, and every allowance nothing needs. */
export declare function check(): string[];
export declare function withoutComments(code: string): string;
