/**
 * Pure-TS validator for JSON data definitions emitted by `gen-ifaces` (primitives, literals,
 * unions, intersections, arrays, tuples, and strict-key objects).
 *
 * Used on the hot path by `checkTree()` (slot contributions) and `bootModules()` (parked module
 * contexts) so booting a module tree never loads `arktype` unless a definition uses arktype-only
 * DSL expressions (e.g. regexes, numeric bounds, custom keywords).
 */
import type { Json } from "./json.js";
import { isJsonObject } from "./json.js";

type Def = Json;

const isOp = (d: Def, op: string): d is [Def, string, Def] =>
  Array.isArray(d) && d.length === 3 && d[1] === op;
const isArrayForm = (d: Def): d is [Def, "[]"] =>
  Array.isArray(d) && d.length === 2 && d[1] === "[]";
const isTuple = (d: Def): d is Def[] =>
  Array.isArray(d) && !isArrayForm(d) && !isOp(d, "|") && !isOp(d, "&");

function splitUnion(s: string): string[] | null {
  if (/[()[\]{}<>]/.test(s.replace(/'[^']*'/g, "").replace(/"[^"]*"/g, ""))) return null;
  const parts = s.split("|").map((p) => p.trim());
  return parts.length > 1 ? parts : null;
}

function arrayElem(s: string): string | null {
  const m = /^(.*)\[\]$/.exec(s.trim());
  if (m === null) return null;
  const inner = m[1]!.trim();
  return inner.length > 0 && splitUnion(inner) === null ? inner : null;
}

function parseStringLiteral(s: string): string | null {
  if (s.length < 2) return null;
  const q = s[0];
  if (q !== "'" && q !== '"') return null;
  if (s[s.length - 1] !== q) return null;
  const inner = s.slice(1, -1);
  if (inner.includes("\\") || inner.includes(q)) return null;
  return inner;
}

function parseNumberLiteral(s: string): number | null {
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const PRIMITIVES = new Set([
  "unknown",
  "never",
  "string",
  "number",
  "boolean",
  "null",
  "undefined",
  "bigint",
  "symbol",
  "object",
]);

function mergeObjectIntersection(def: Def): Record<string, Def> | null {
  const parts: Array<Record<string, Def>> = [];
  const collect = (d: Def): boolean => {
    if (isOp(d, "&")) return collect(d[0]) && collect(d[2]);
    if (!isJsonObject(d)) return false;
    parts.push(d);
    return true;
  };
  if (!collect(def)) return null;
  const out: Record<string, Def> = {};
  const keys = new Map<string, { def: Def; optional: boolean }>();
  for (const part of parts) {
    for (const [k, v] of Object.entries(part)) {
      if (k === "[string]") {
        out["[string]"] = "[string]" in out ? [out["[string]"]!, "&", v!] : v!;
        continue;
      }
      const optional = k.endsWith("?");
      const name = optional ? k.slice(0, -1) : k;
      const existing = keys.get(name);
      keys.set(
        name,
        existing === undefined
          ? { def: v!, optional }
          : { def: [existing.def, "&", v!], optional: existing.optional && optional },
      );
    }
  }
  for (const [name, { def: d, optional }] of keys) out[optional ? `${name}?` : name] = d;
  return out;
}

/**
 * Returns `true` iff `def` is 100% covered by {@link validateDataDef} without falling back to
 * `arktype`. Unrecognized or malformed arktype strings return `false` so callers route them to
 * `arktype` immediately.
 */
export function canFastValidate(def: Def): boolean {
  if (typeof def === "string") {
    const s = def.trim();
    if (PRIMITIVES.has(s) || s === "true" || s === "false") return true;
    if (parseStringLiteral(s) !== null || parseNumberLiteral(s) !== null) return true;
    const elem = arrayElem(s);
    if (elem !== null) return canFastValidate(elem);
    const union = splitUnion(s);
    if (union !== null) return union.every((part) => canFastValidate(part));
    return false;
  }
  if (isArrayForm(def)) return canFastValidate(def[0]);
  if (isOp(def, "|") || isOp(def, "&")) return canFastValidate(def[0]) && canFastValidate(def[2]);
  if (isTuple(def)) return def.every((item) => canFastValidate(item));
  if (isJsonObject(def)) {
    for (const [k, v] of Object.entries(def)) {
      if (k.startsWith("[") && k !== "[string]") return false;
      if (!canFastValidate(v!)) return false;
    }
    return true;
  }
  return false;
}

/**
 * Validates `value` against `def` with strict undeclared-key rejection on objects.
 * Returns `null` when valid, or a human-readable error message when invalid.
 * Callers must check {@link canFastValidate}(def) first.
 */
export function validateDataDef(def: Def, value: unknown, path = "$"): string | null {
  if (typeof def === "string") {
    const s = def.trim();
    if (s === "unknown") return null;
    if (s === "never") return `${path}: expected never`;
    if (s === "string") return typeof value === "string" ? null : `${path}: must be a string`;
    if (s === "number")
      return typeof value === "number" && !Number.isNaN(value) ? null : `${path}: must be a number`;
    if (s === "boolean") return typeof value === "boolean" ? null : `${path}: must be a boolean`;
    if (s === "null") return value === null ? null : `${path}: must be null`;
    if (s === "undefined") return value === undefined ? null : `${path}: must be undefined`;
    if (s === "bigint") return typeof value === "bigint" ? null : `${path}: must be a bigint`;
    if (s === "symbol") return typeof value === "symbol" ? null : `${path}: must be a symbol`;
    if (s === "object")
      return value !== null && (typeof value === "object" || typeof value === "function")
        ? null
        : `${path}: must be an object`;
    if (s === "true") return value === true ? null : `${path}: must be true`;
    if (s === "false") return value === false ? null : `${path}: must be false`;
    const strLit = parseStringLiteral(s);
    if (strLit !== null) return value === strLit ? null : `${path}: must be ${s}`;
    const numLit = parseNumberLiteral(s);
    if (numLit !== null) return value === numLit ? null : `${path}: must be ${s}`;
    const elem = arrayElem(s);
    if (elem !== null) {
      if (!Array.isArray(value)) return `${path}: must be an array`;
      for (let i = 0; i < value.length; i++) {
        const err = validateDataDef(elem, value[i], `${path}[${i}]`);
        if (err !== null) return err;
      }
      return null;
    }
    const union = splitUnion(s);
    if (union !== null) {
      for (const arm of union) {
        if (validateDataDef(arm, value, path) === null) return null;
      }
      return `${path}: must match ${s}`;
    }
    return `${path}: unsupported schema '${s}'`;
  }

  if (isArrayForm(def)) {
    if (!Array.isArray(value)) return `${path}: must be an array`;
    for (let i = 0; i < value.length; i++) {
      const err = validateDataDef(def[0], value[i], `${path}[${i}]`);
      if (err !== null) return err;
    }
    return null;
  }

  if (isOp(def, "|")) {
    if (validateDataDef(def[0], value, path) === null) return null;
    if (validateDataDef(def[2], value, path) === null) return null;
    return `${path}: did not match any union branch`;
  }

  if (isOp(def, "&")) {
    const merged = mergeObjectIntersection(def);
    if (merged !== null) return validateDataDef(merged, value, path);
    const e1 = validateDataDef(def[0], value, path);
    if (e1 !== null) return e1;
    return validateDataDef(def[2], value, path);
  }

  if (isTuple(def)) {
    if (!Array.isArray(value) || value.length !== def.length) {
      return `${path}: must be a tuple of length ${def.length}`;
    }
    for (let i = 0; i < def.length; i++) {
      const err = validateDataDef(def[i]!, value[i], `${path}[${i}]`);
      if (err !== null) return err;
    }
    return null;
  }

  if (isJsonObject(def)) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return `${path}: must be an object`;
    }
    const obj = value as Record<string, unknown>;
    const indexDef = def["[string]"];
    const knownKeys = new Set<string>();
    for (const [rawKey, propDef] of Object.entries(def)) {
      if (rawKey === "[string]") continue;
      const optional = rawKey.endsWith("?");
      const key = optional ? rawKey.slice(0, -1) : rawKey;
      knownKeys.add(key);
      if (!(key in obj)) {
        if (!optional) return `${path}.${key}: missing required property`;
        continue;
      }
      const val = obj[key];
      if (val === undefined && optional) continue;
      const err = validateDataDef(propDef!, val, `${path}.${key}`);
      if (err !== null) return err;
    }
    for (const key of Object.keys(obj)) {
      if (knownKeys.has(key)) continue;
      if (indexDef === undefined) {
        return `${path}.${key}: undeclared key must be removed`;
      }
      const err = validateDataDef(indexDef, obj[key], `${path}.${key}`);
      if (err !== null) return err;
    }
    return null;
  }

  return `${path}: unsupported schema definition`;
}
