/**
 * How many tokens a text takes of a model's context. Models have their own tokenizers, so this is one
 * measure for comparing texts, not what a given model is charged. Only the build and tests load it.
 */
import { countTokens as count } from "gpt-tokenizer/encoding/o200k_base";

export const ENCODING = "o200k_base";

/** What looks like a control token (`<|endoftext|>`) is counted as the text it is. */
export const countTokens = (text: string): number => count(text, { disallowedSpecial: new Set() });
